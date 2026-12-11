/**
 * Whether a curl verifies the server inside the TLS handshake is watched,
 * not read from its version: the shared verdict cases (also read by the
 * desktop app's curl_tls.rs), stand-in curls that present their
 * certificate, exit otherwise or never connect, the verdicts kept on disk,
 * and the curl of this machine — which CI states the expected verdict of
 * per runner (`LAMASTE_EXPECT_CURL_PROBE`: `pass` or `refuse`).
 */

import assert from 'node:assert/strict';
import {
  appendFileSync,
  chmodSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CURL_UPSTREAM_FIX,
  CURL_VERDICT_TTL_MS,
  CurlTlsRefusedError,
  assertCurlVerifiesInHandshake,
  curlCommand,
  curlProbeVerdict,
  parseCurlVersion,
  probeCurl,
  readProbeTrace,
  resetCurlTlsVerdicts,
  sharedObjectsOfMaps,
} from '../dist/index.js';
import { LISTENER, probeCurlWithListener } from '../dist/curl-probe.js';

const CASES = JSON.parse(
  readFileSync(new URL('./fixtures/curl-probe-cases.json', import.meta.url), 'utf8'),
).cases;

test('curlProbeVerdict: the shared cases', () => {
  assert.ok(CASES.length >= 10);
  for (const { name, outcomes, problem } of CASES) {
    assert.equal(curlProbeVerdict(outcomes), problem, name);
  }
});

test('readProbeTrace: a ClientHello and a non-empty certificate_list, received only', () => {
  const trace = [
    'Received TLS Record',
    '    ClientHello, Length=224',
    'Sent TLS Record',
    '      certificate_list, length=739',
    'Received TLS Record',
    '      certificate_list, length=0',
  ].join('\n');
  assert.deepEqual(readProbeTrace(trace), {
    handshakeSeen: true,
    certificatePresented: false,
    complete: false,
  });
  assert.deepEqual(
    readProbeTrace(`${trace}\nReceived TLS Record\n      certificate_list, length=741\n`),
    { handshakeSeen: true, certificatePresented: true, complete: false },
  );
  assert.deepEqual(readProbeTrace(''), {
    handshakeSeen: false,
    certificatePresented: false,
    complete: false,
  });
});

test("readProbeTrace: complete only once the client's answer follows the listener's Certificate", () => {
  const sent = [
    'Received TLS Record',
    '    ClientHello, Length=224',
    'Sent TLS Record',
    '    Certificate, Length=742',
    '      certificate_list, length=739',
    'Sent TLS Record',
    '  Inner Content Type = Handshake (22)',
    '    Finished, Length=48',
  ];
  const complete = (lines) => readProbeTrace(lines.join('\n')).complete;
  // Cut off after the listener's flight: nothing is known of the client's.
  assert.equal(complete(sent), false);
  // A curl that refuses the listener answers with an alert.
  assert.equal(
    complete([
      ...sent,
      'Received TLS Record',
      '  Inner Content Type = Alert (21)',
      '    Level=fatal(2), description=unknown CA(48)',
    ]),
    true,
  );
  // A curl that went on sends its Finished, after any certificate of its.
  assert.equal(
    complete([
      ...sent,
      'Received TLS Record',
      '    Certificate, Length=3',
      '      certificate_list, length=0',
      'Received TLS Record',
      '    Finished, Length=48',
    ]),
    true,
  );
  // A client that closed without a word: the listener's line that the connection ended.
  assert.equal(complete([...sent, 'LAMASTE-PROBE: CONNECTION ENDED']), true);
  // Only the last connection counts: a new ClientHello starts again.
  assert.equal(complete([...sent, 'LAMASTE-PROBE: CONNECTION ENDED', ...sent.slice(0, 2)]), false);
  // The listener's own Finished, or an alert before its Certificate, is not the client's answer.
  assert.equal(
    complete([
      'Received TLS Record',
      '    ClientHello, Length=224',
      'Received TLS Record',
      '    Level=fatal(2), description=protocol version(70)',
    ]),
    false,
  );
});

test('parseCurlVersion names the TLS backends, for the refusal message only', () => {
  const info = parseCurlVersion(
    'curl 8.7.1 (x86_64-apple-darwin25.0) libcurl/8.7.1 (SecureTransport) LibreSSL/3.3.6 zlib/1.2.12',
  );
  assert.deepEqual(info.libcurl, [8, 7, 1]);
  assert.deepEqual(info.backends, [
    { name: 'SecureTransport', selected: false },
    { name: 'LibreSSL/3.3.6', selected: true },
  ]);
});

const dir = mkdtempSync(path.join(tmpdir(), 'curl-probe-'));

/**
 * A stand-in curl (Node): `-V` answers `first`; every other call records
 * its arguments in `<file>.calls` (one JSON line each). A call without
 * `--cacert` (reading the shared objects, Linux) connects and waits. A
 * probe call then
 * - `leaky`: presents its certificate without verifying the server;
 * - `strict`: verifies the server first and presents its certificate only
 *   to a server it verified (a second connection), exits 60 otherwise;
 * - `exit35`: as strict, but exits 35 where strict exits 60;
 * - `leaky13`: presents its certificate without verifying over TLS 1.3,
 *   and behaves as strict over TLS 1.2 (a first TLS 1.3-only connection
 *   fails there);
 * - `never`: exits 60 without connecting.
 */
function standInCurl(mode, first = 'curl 8.18.0 (x) libcurl/8.18.0 OpenSSL/3.5.5') {
  const file = path.join(dir, `curl-${mode}-${Math.random().toString(16).slice(2)}`);
  writeFileSync(
    file,
    `#!${process.execPath}
const fs = require('node:fs');
const tls = require('node:tls');
const args = process.argv.slice(2);
if (args[0] === '-V') { console.log(${JSON.stringify(first)}); process.exit(0); }
fs.appendFileSync(${JSON.stringify(`${file}.calls`)}, JSON.stringify(args) + '\\n');
const mode = ${JSON.stringify(mode)};
if (mode === 'never') process.exit(60);
const url = new URL(args[args.length - 1]);
if (!args.includes('--cacert')) {
  require('node:net').connect(Number(url.port), url.hostname).on('error', () => process.exit(7));
  setTimeout(() => process.exit(28), 20000);
  return;
}
const get = (flag) => args[args.indexOf(flag) + 1];
const ca = fs.readFileSync(get('--cacert'));
const identity = { cert: fs.readFileSync(get('--cert')), key: fs.readFileSync(get('--key')) };
const connect = (options, done) => {
  const socket = tls.connect({ host: url.hostname, port: Number(url.port), ca, ...options });
  socket.on('secureConnect', () => { socket.end(); setTimeout(() => done(true), 50); });
  socket.on('error', () => done(false));
};
const strictly = () =>
  connect({ rejectUnauthorized: true }, (verified) => {
    if (!verified) process.exit(mode === 'exit35' ? 35 : 60);
    connect({ rejectUnauthorized: true, ...identity }, () => process.exit(0));
  });
if (mode === 'leaky') {
  connect({ rejectUnauthorized: false, ...identity }, () => process.exit(60));
} else if (mode === 'leaky13') {
  connect(
    { rejectUnauthorized: false, minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', ...identity },
    (connected) => (connected ? process.exit(60) : strictly()),
  );
} else {
  strictly();
}
`,
  );
  chmodSync(file, 0o755);
  return file;
}
/** The arguments of each call a stand-in recorded. */
const argsOf = (file) => {
  try {
    return readFileSync(`${file}.calls`, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
};
const callsOf = (file) => argsOf(file).length;
/** curl calls in one probe: two verify runs, two control runs, and (Linux) one reading its shared objects. */
const PER_PROBE = process.platform === 'linux' ? 5 : 4;

test('probeCurl: a curl that presents its certificate is refused, naming the fix', async () => {
  const result = await probeCurl(standInCurl('leaky'));
  assert.equal(result.problem, 'certificate_presented');
  for (const outcome of result.outcomes) {
    assert.equal(outcome.handshakeSeen, true);
    assert.equal(outcome.certificatePresented, true, `${outcome.kind} ${outcome.protocol}`);
  }
  assert.match(result.refusal, /curl 8\.18\.0, OpenSSL\/3\.5\.5/);
  assert.match(result.refusal, /presented a client certificate to a server it could not verify/);
  assert.ok(result.refusal.includes(CURL_UPSTREAM_FIX.firstRelease));
  assert.ok(result.refusal.includes(CURL_UPSTREAM_FIX.commit.slice(0, 7)));
  assert.match(result.refusal, /lamaste-agent curl-check/);
});

test('probeCurl: a curl that verifies passes, and its control runs saw it present', async () => {
  const strict = await probeCurl(standInCurl('strict'));
  assert.equal(strict.problem, null, JSON.stringify(strict.outcomes));
  assert.equal(strict.refusal, null);
  const kinds = strict.outcomes.map((o) => `${o.kind} ${o.protocol} ${o.certificatePresented}`);
  assert.deepEqual(kinds, [
    'verify TLSv1.2 false',
    'verify TLSv1.3 false',
    'control TLSv1.2 true',
    'control TLSv1.3 true',
  ]);
  if (process.platform === 'linux') assert.ok(strict.libraries.length > 0);
  else assert.deepEqual(strict.libraries, []);
});

test(
  'the control run sees every certificate presented, with many probes at once',
  { timeout: 180_000 },
  async () => {
    // Many listeners tracing at once, read by one busy process: a trace
    // read through a pipe lost the writes that found it full. Both ways:
    // the control run refused a curl that verifies (seen on CI runners),
    // and a verify run could miss the certificate a leaky curl presented
    // while its control run saw one — a pass. Every leaky curl is refused.
    const strict = Array.from({ length: 24 }, () => standInCurl('strict'));
    const leaky = Array.from({ length: 24 }, () => standInCurl('leaky'));
    // Slowness is not what this checks: a generous timeout, so only a lost
    // trace line can fail it.
    const results = await Promise.all(
      [...strict, ...leaky].map((curl) => probeCurl(curl, { timeoutMs: 60_000 })),
    );
    results.forEach((result, i) => {
      const expected = i < strict.length ? null : 'certificate_presented';
      assert.equal(result.problem, expected, `probe ${i}: ${JSON.stringify(result.outcomes)}`);
      for (const outcome of result.outcomes) {
        assert.equal(outcome.failure, null, `probe ${i}: ${JSON.stringify(outcome)}`);
        assert.equal(
          outcome.certificatePresented,
          outcome.kind === 'control' || i >= strict.length,
          `probe ${i}: ${JSON.stringify(outcome)}`,
        );
      }
    });
  },
);

/** The probe's listener for each run, changed for the runs `when` names. */
function listenerFor(when, change) {
  return (kind, protocol) => (when(kind, protocol) ? change(LISTENER) : LISTENER);
}
const isVerify13 = (kind, protocol) => kind === 'verify' && protocol === 'TLSv1.3';

test('a listener that dies before the client answered: the run fails, never passes', async () => {
  const leaky13 = standInCurl('leaky13');
  // With listeners that live, the curl is seen presenting its certificate.
  assert.equal((await probeCurl(leaky13)).problem, 'certificate_presented');
  // The TLS 1.3 verify listener kills itself once it has derived its keys:
  // after its flight, before it reads the client's Certificate. Its trace
  // shows a handshake, no certificate, and curl exits 60. Judged by the
  // trace alone that run would pass, and with it the curl.
  const dies = listenerFor(isVerify13, (source) =>
    source.replace(
      "server.on('tlsClientError', ended);",
      "server.on('tlsClientError', ended); server.on('keylog', () => process.kill(process.pid, 'SIGKILL'));",
    ),
  );
  const result = await probeCurlWithListener(leaky13, { timeoutMs: 10_000, listenerFor: dies });
  assert.equal(result.problem, 'probe_failed', JSON.stringify(result.outcomes));
  const run = result.outcomes.find((o) => isVerify13(o.kind, o.protocol));
  assert.equal(run.certificatePresented, false);
  assert.match(run.failure, /the listener ended with SIGKILL before finishing/);
});

test('a listener that exits other than 0 is a failed run, even after a whole handshake', async () => {
  const strict = standInCurl('strict');
  const exits1 = listenerFor(isVerify13, (source) =>
    source.replace('server.close(() => process.exit(0));', 'server.close(() => process.exit(1));'),
  );
  const result = await probeCurlWithListener(strict, { timeoutMs: 10_000, listenerFor: exits1 });
  assert.equal(result.problem, 'probe_failed', JSON.stringify(result.outcomes));
  assert.match(
    result.outcomes.find((o) => isVerify13(o.kind, o.protocol)).failure,
    /the listener ended with exit 1 before finishing/,
  );
});

test("a trace that stops before the client's answer is a failed run", async () => {
  // The listener's trace goes to /dev/null from its first connection's keys
  // on: the run ends as it should, but its trace shows nothing after the
  // listener's own flight.
  const strict = standInCurl('strict');
  const truncates = listenerFor(isVerify13, (source) =>
    source.replace(
      "server.on('tlsClientError', ended);",
      "server.on('tlsClientError', ended); server.once('keylog', () => { const fs = require('node:fs'); fs.closeSync(2); fs.openSync('/dev/null', 'w'); });",
    ),
  );
  const result = await probeCurlWithListener(strict, { timeoutMs: 10_000, listenerFor: truncates });
  assert.equal(result.problem, 'probe_failed', JSON.stringify(result.outcomes));
  assert.match(
    result.outcomes.find((o) => isVerify13(o.kind, o.protocol)).failure,
    /does not reach the client's answer/,
  );
});

test('probeCurl: a curl that exits otherwise or never connects is refused', async () => {
  assert.equal((await probeCurl(standInCurl('exit35'))).problem, 'unexpected_exit');
  // Linux reads the shared objects first: a curl that never connects fails there.
  assert.equal(
    (await probeCurl(standInCurl('never'))).problem,
    process.platform === 'linux' ? 'probe_failed' : 'no_handshake',
  );
  const missing = await probeCurl(path.join(dir, 'no-such-curl'));
  assert.equal(missing.problem, 'probe_failed');
  assert.match(missing.refusal, /Could not establish/);
});

test('every probe call runs curl with -q first: no .curlrc applies', async () => {
  const strict = standInCurl('strict');
  await probeCurl(strict);
  const calls = argsOf(strict);
  assert.equal(calls.length, PER_PROBE);
  for (const args of calls) assert.equal(args[0], '-q', JSON.stringify(args));
});

test('curlCommand / VerifiedCurl: the resolved path, -q first', async () => {
  resetCurlTlsVerdicts();
  const strict = standInCurl('strict');
  const verified = await assertCurlVerifiesInHandshake(strict);
  assert.equal(verified.path, realpathSync(strict));
  assert.deepEqual(verified.command(['-s', 'https://x/']), {
    file: realpathSync(strict),
    args: ['-q', '-s', 'https://x/'],
  });
  assert.deepEqual(curlCommand('/usr/bin/curl', ['-K', 'f']), {
    file: '/usr/bin/curl',
    args: ['-q', '-K', 'f'],
  });
});

test('the PATH is resolved on every call: a different curl first on it is probed', async () => {
  resetCurlTlsVerdicts();
  const binA = mkdtempSync(path.join(tmpdir(), 'curl-path-a-'));
  const binB = mkdtempSync(path.join(tmpdir(), 'curl-path-b-'));
  const strict = standInCurl('strict');
  const leaky = standInCurl('leaky');
  symlinkSync(strict, path.join(binA, 'curl'));
  symlinkSync(leaky, path.join(binB, 'curl'));
  const saved = process.env.PATH;
  try {
    process.env.PATH = `${binA}${path.delimiter}${saved}`;
    assert.equal((await assertCurlVerifiesInHandshake()).path, realpathSync(strict));
    process.env.PATH = `${binB}${path.delimiter}${saved}`;
    await assert.rejects(assertCurlVerifiesInHandshake(), CurlTlsRefusedError);
  } finally {
    process.env.PATH = saved;
  }
});

test('verdicts are kept per binary: rechecked on every call, on disk (0600) only when definite', async () => {
  const state = mkdtempSync(path.join(tmpdir(), 'curl-verdicts-'));
  const file = path.join(state, 'curl-verdicts.json');
  resetCurlTlsVerdicts();
  const leaky = standInCurl('leaky');
  await assert.rejects(
    assertCurlVerifiesInHandshake(leaky, { stateDir: state }),
    (err) => err instanceof CurlTlsRefusedError && err.code === 'curl_verifies_after_handshake',
  );
  assert.equal(callsOf(leaky), PER_PROBE);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  // This process again: the verdict in memory, no probe.
  await assert.rejects(
    assertCurlVerifiesInHandshake(leaky, { stateDir: state }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(leaky), PER_PROBE);
  // Another process (memory forgotten): the kept verdict, no probe.
  resetCurlTlsVerdicts();
  await assert.rejects(
    assertCurlVerifiesInHandshake(leaky, { stateDir: state }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(leaky), PER_PROBE);
  // The same binary changed (mtime, size), memory kept: rechecked, probed again.
  appendFileSync(leaky, '\n// changed\n');
  await assert.rejects(
    assertCurlVerifiesInHandshake(leaky, { stateDir: state }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(leaky), 2 * PER_PROBE);

  const strict = standInCurl('strict');
  await assertCurlVerifiesInHandshake(strict, { stateDir: state });
  resetCurlTlsVerdicts();
  await assertCurlVerifiesInHandshake(strict, { stateDir: state });
  assert.equal(callsOf(strict), PER_PROBE);

  // Not definite: refused in this process (for the TTL), probed again by the next.
  const never = standInCurl('never');
  await assert.rejects(
    assertCurlVerifiesInHandshake(never, { stateDir: state }),
    CurlTlsRefusedError,
  );
  const neverCalls = callsOf(never);
  await assert.rejects(
    assertCurlVerifiesInHandshake(never, { stateDir: state }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(never), neverCalls);
  resetCurlTlsVerdicts();
  await assert.rejects(
    assertCurlVerifiesInHandshake(never, { stateDir: state }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(never), 2 * neverCalls);
  const kept = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(kept.v, 1);
  assert.equal(Object.keys(kept.entries).length, 3);
});

test('a kept verdict is trusted for an hour, and only from a file of this user no one else writes', async () => {
  const state = mkdtempSync(path.join(tmpdir(), 'curl-verdicts-'));
  const file = path.join(state, 'curl-verdicts.json');
  resetCurlTlsVerdicts();
  const strict = standInCurl('strict');
  await assertCurlVerifiesInHandshake(strict, { stateDir: state });
  assert.equal(callsOf(strict), PER_PROBE);
  assert.equal(CURL_VERDICT_TTL_MS, 60 * 60 * 1000);

  // Older than the TTL: probed again.
  const kept = JSON.parse(readFileSync(file, 'utf8'));
  for (const entry of Object.values(kept.entries)) entry.checkedAt -= CURL_VERDICT_TTL_MS + 1000;
  writeFileSync(file, JSON.stringify(kept), { mode: 0o600 });
  resetCurlTlsVerdicts();
  await assertCurlVerifiesInHandshake(strict, { stateDir: state });
  assert.equal(callsOf(strict), 2 * PER_PROBE);

  // A kept file others may write is not read.
  resetCurlTlsVerdicts();
  chmodSync(file, 0o620);
  await assertCurlVerifiesInHandshake(strict, { stateDir: state });
  assert.equal(callsOf(strict), 3 * PER_PROBE);
});

test('sharedObjectsOfMaps: the mapped shared objects, once each', () => {
  const maps = [
    '55d0c000-55d0d000 r--p 00000000 08:01 1234 /usr/bin/curl',
    '7f00a000-7f00b000 r-xp 00000000 08:01 2222 /usr/lib/x86_64-linux-gnu/libcurl.so.4.8.0',
    '7f00b000-7f00c000 r--p 00001000 08:01 2222 /usr/lib/x86_64-linux-gnu/libcurl.so.4.8.0',
    '7f00c000-7f00d000 r-xp 00000000 08:01 3333 /usr/lib/x86_64-linux-gnu/libssl.so.3',
    '7f00d000-7f00e000 r-xp 00000000 08:01 4444 /usr/lib/x86_64-linux-gnu/libcrypto.so.3 (deleted)',
    '7f00e000-7f00f000 rw-p 00000000 00:00 0 ',
    '7ffd0000-7ffd1000 rw-p 00000000 00:00 0 [stack]',
    '7f00f000-7f010000 r--p 00000000 08:01 5555 /usr/lib/locale/C.utf8/LC_CTYPE',
  ].join('\n');
  assert.deepEqual(sharedObjectsOfMaps(maps), [
    '/usr/lib/x86_64-linux-gnu/libcrypto.so.3',
    '/usr/lib/x86_64-linux-gnu/libcurl.so.4.8.0',
    '/usr/lib/x86_64-linux-gnu/libssl.so.3',
  ]);
});

test("this machine's curl: the verdict CI expects of this runner", async (t) => {
  const result = await probeCurl('curl');
  const expected = process.env.LAMASTE_EXPECT_CURL_PROBE;
  t.diagnostic(
    `curl probe: ${result.curlPath} ${result.version.split('\n', 1)[0]} → ${result.problem ?? 'verifies in the handshake'}`,
  );
  if (expected === 'pass') assert.equal(result.problem, null, result.refusal ?? '');
  else if (expected === 'refuse') assert.equal(result.problem, 'certificate_presented');
  else assert.ok(expected === undefined, 'LAMASTE_EXPECT_CURL_PROBE is pass or refuse');
});
