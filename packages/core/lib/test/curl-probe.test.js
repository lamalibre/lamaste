/**
 * Whether a curl verifies the server inside the TLS handshake is watched,
 * not read from its version: the shared verdict cases (also read by the
 * desktop app's curl_tls.rs), stand-in curls that present their
 * certificate, exit otherwise or never connect, the verdicts kept on disk,
 * and the curl of this machine — which CI states the expected verdict of
 * per runner (`LAMASTE_EXPECT_CURL_PROBE`: `pass` or `refuse`).
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  lutimesSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import tls from 'node:tls';
import {
  CURL_UPSTREAM_FIX,
  CURL_VERDICT_TTL_MS,
  CurlTlsRefusedError,
  assertCurlVerifiesInHandshake,
  assertNoCurlCertificateOption,
  curlCertificateOption,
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

/**
 * The probe's budget in the tests that assert an outcome other than a
 * timeout: only a guard against a hang. A failure the test expects has the
 * lowest priority (`failure ?? ended ?? incomplete`), so under a loaded
 * runner a short budget (the probe's default 10 s for the listener's start,
 * curl and the listener's close) could run out first and report a timeout
 * instead. Tests of the timeout path keep short budgets.
 */
const NO_HANG_MS = 60_000;

test('curlProbeVerdict: the shared cases', () => {
  assert.ok(CASES.length >= 10);
  for (const { name, outcomes, problem } of CASES) {
    assert.equal(curlProbeVerdict(outcomes), problem, name);
  }
});

const CERTIFICATE_ARGS_CASES = JSON.parse(
  readFileSync(new URL('./fixtures/curl-certificate-args-cases.json', import.meta.url), 'utf8'),
).cases;

test('curlCertificateOption: the shared cases', () => {
  assert.ok(CERTIFICATE_ARGS_CASES.length >= 20);
  for (const { args, option } of CERTIFICATE_ARGS_CASES) {
    assert.equal(curlCertificateOption(args), option, JSON.stringify(args));
  }
});

test('assertNoCurlCertificateOption names the option, never its value', () => {
  assert.doesNotThrow(() => assertNoCurlCertificateOption(['-s', 'http://127.0.0.1:1/']));
  assert.throws(
    () => assertNoCurlCertificateOption(['--cert=client.p12:hunter2']),
    (error) => /--cert refused/.test(error.message) && !error.message.includes('hunter2'),
  );
});

/** The listener's own lines in a test trace, marked with this nonce. */
const NONCE = '0123456789abcdef0123456789abcdef';
const mark = (what) => `LAMASTE-PROBE ${NONCE} ${what}`;
const read = (lines) => readProbeTrace(lines.join('\n'), NONCE);
/** One connection's handshake as the listener traces it, up to its flight's end. */
const flight = (id, { alpn = true } = {}) => [
  mark(`CONNECTION ${id}`),
  'Received TLS Record',
  '    ClientHello, Length=224',
  ...(alpn
    ? [
        '        extension_type=application_layer_protocol_negotiation(16), length=14',
        '          h2',
        '          http/1.1',
        mark('HELLO'),
      ]
    : []),
  'Sent TLS Record',
  '    Certificate, Length=742',
  '      certificate_list, length=739',
  'Sent TLS Record',
  '  Inner Content Type = Handshake (22)',
  '    Finished, Length=48',
];
const presents = [
  'Received TLS Record',
  '    Certificate, Length=744',
  '      certificate_list, length=741',
];
const presentsNone = [
  'Received TLS Record',
  '    Certificate, Length=3',
  '      certificate_list, length=0',
];

/**
 * `lines` as OpenSSL up to 3.1 prints them: `Received Record` where 3.2 on print `Received TLS
 * Record` (ssl/t1_trce.c); nothing else this parser reads differs between the two.
 */
const openssl30 = (lines) =>
  lines.map((line) => line.replace(/^(Sent|Received) TLS Record$/, '$1 Record'));

test('readProbeTrace: the same verdicts from the record header of OpenSSL up to 3.1', () => {
  const cases = [
    [...flight(1), ...presentsNone, mark('ENDED 1')],
    [...flight(1), ...presents, mark('ENDED 1')],
    [...flight(1, { alpn: false }), ...presentsNone, mark('ENDED 1')],
    flight(1),
    [...flight(1).slice(0, 8), mark('ENDED 1')],
    [...flight(1), mark('ENDED 1'), ...flight(2).slice(1)],
  ];
  for (const lines of cases) {
    assert.notDeepEqual(openssl30(lines), lines);
    assert.deepEqual(read(openssl30(lines)), read(lines));
  }
  assert.equal(
    read(openssl30([...flight(1), ...presents, mark('ENDED 1')])).certificatePresented,
    true,
  );
  // A header OpenSSL never prints is no record.
  assert.equal(read(['Received DTLS Record', '    ClientHello, Length=224']).handshakeSeen, false);
  assert.equal(read(['Received  Record', '    ClientHello, Length=224']).handshakeSeen, false);
});

// The listener's traces as OpenSSL 3.0 (Node 20.20.2) and 3.6 printed them, a TLS 1.3 client
// presenting its certificate and one presenting none (nonce NONCE).
for (const openssl of ['3.0', '3.6']) {
  test(`readProbeTrace: a trace OpenSSL ${openssl} printed`, () => {
    const trace = (name) =>
      readProbeTrace(
        readFileSync(
          new URL(`./fixtures/probe-traces/openssl-${openssl}-${name}.txt`, import.meta.url),
          'utf8',
        ),
        NONCE,
      );
    const whole = { handshakeSeen: true, complete: true, forged: false };
    assert.deepEqual(trace('no-certificate'), { ...whole, certificatePresented: false });
    assert.deepEqual(trace('certificate'), { ...whole, certificatePresented: true });
  });
}

test('readProbeTrace: a ClientHello and a non-empty certificate_list, received only', () => {
  assert.deepEqual(read([...flight(1), ...presentsNone, mark('ENDED 1')]), {
    handshakeSeen: true,
    certificatePresented: false,
    complete: true,
    forged: false,
  });
  assert.deepEqual(read([...flight(1), ...presents, mark('ENDED 1')]), {
    handshakeSeen: true,
    certificatePresented: true,
    complete: true,
    forged: false,
  });
  assert.deepEqual(read([]), {
    handshakeSeen: false,
    certificatePresented: false,
    complete: false,
    forged: false,
  });
});

test("readProbeTrace: complete only when every connection's trace is whole", () => {
  const complete = (lines) => read(lines).complete;
  // Cut off after the listener's flight: the connection's end is not in it.
  assert.equal(complete(flight(1)), false);
  // The listener's line that the connection ended comes after all it read.
  assert.equal(complete([...flight(1), mark('ENDED 1')]), true);
  assert.equal(complete([...flight(1, { alpn: false }), ...presentsNone, mark('ENDED 1')]), true);
  // A connection that ended before the listener sent its Certificate shows nothing.
  assert.equal(complete([...flight(1).slice(0, 8), mark('ENDED 1')]), false);
  // Every connection counts: the first truncated, the second whole.
  assert.equal(
    complete([...flight(1), mark('CONNECTION 2'), ...flight(2).slice(1), mark('ENDED 2')]),
    false,
  );
  // ... and the other way round.
  assert.equal(complete([...flight(1), mark('ENDED 1'), ...flight(2)]), false);
  // Both whole.
  assert.equal(
    complete([...flight(1), mark('ENDED 1'), ...flight(2), ...presentsNone, mark('ENDED 2')]),
    true,
  );
  // A handshake no accepted connection accounts for is never complete.
  assert.equal(complete([...flight(1), mark('ENDED 1'), ...flight(2).slice(1)]), false);
  // A HelloRetryRequest: a second ClientHello on the same connection.
  const retry = [
    mark('CONNECTION 1'),
    'Received TLS Record',
    '    ClientHello, Length=224',
    'Sent TLS Record',
    '    ServerHello, Length=88',
    ...flight(1).slice(2),
    mark('ENDED 1'),
  ];
  assert.equal(complete(retry), true);
  // The client's Finished or an alert does not stand for the connection's end.
  assert.equal(
    complete([
      ...flight(1),
      'Received TLS Record',
      '    Level=fatal(2), description=unknown CA(48)',
    ]),
    false,
  );
  // Lines marked with another nonce are not the listener's.
  assert.equal(
    complete([...flight(1), 'LAMASTE-PROBE ffffffffffffffffffffffffffffffff ENDED 1']),
    false,
  );
  assert.equal(complete([...flight(1), 'LAMASTE-PROBE: CONNECTION ENDED']), false);
});

test('readProbeTrace: lines a client writes through its protocol names count for nothing', () => {
  // OpenSSL prints the names a ClientHello offers as they are: one with
  // line breaks writes lines of any shape into the trace.
  const injected = [
    'Received TLS Record',
    '      certificate_list, length=741',
    'Sent TLS Record',
    '      certificate_list, length=739',
    'Received TLS Record',
    '    Finished, Length=12',
    'LAMASTE-PROBE: CONNECTION ENDED',
    mark('ENDED 1').replace(NONCE, 'f'.repeat(32)),
  ];
  const hello = (names, after) => [
    mark('CONNECTION 1'),
    'Received TLS Record',
    '    ClientHello, Length=512',
    '        extension_type=application_layer_protocol_negotiation(16), length=84',
    `          ${names[0]}`,
    ...names.slice(1),
    ...after,
  ];
  // Node 20.4 on: the body is skipped up to the listener's line that the
  // ClientHello was read, and a name with a control character is marked.
  const marked = read([
    ...hello(['x', ...injected], [mark('FORGED'), mark('HELLO')]),
    'Sent TLS Record',
    '    Alert, Length=2',
  ]);
  assert.deepEqual(marked, {
    handshakeSeen: true,
    certificatePresented: false,
    complete: false,
    forged: true,
  });
  // Without the FORGED line, the injected lines still count for nothing:
  // the connection never ended, and no certificate was seen.
  assert.deepEqual(read(hello(['x', ...injected], [mark('HELLO')])), {
    handshakeSeen: true,
    certificatePresented: false,
    complete: false,
    forged: false,
  });
  // Without the listener's line that the ClientHello was read, its body
  // never ends: nothing after it counts, and the handshake is never
  // complete, whatever its connection's end says.
  assert.deepEqual(read([...hello(['x', ...injected], []), mark('ENDED 1')]), {
    handshakeSeen: true,
    certificatePresented: false,
    complete: false,
    forged: false,
  });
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
 * - `blind`: as `never` in the probe's runs (exits 60 without a handshake),
 *   but connects to Linux's shared-object read like any curl.
 * - `hold`: connects to the listener through a process that holds the
 *   connection open, sending nothing, for 15 s, and exits 0 itself.
 * - `forged`: offers protocol names with line breaks in them, writing
 *   lines of its own into the listener's trace, and presents no certificate.
 * - `lock<N>`: as strict, and once only (a `<file>.locked` marker), as its
 *   Nth probe run ends, makes the probe's working directory read-only
 *   (0500): the next run's own files cannot be written. `<mode>+lock<N>`:
 *   `<mode>`'s behaviour, and the same lock.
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
const lockAt = /(?:^|\\+)lock(\\d+)$/.exec(${JSON.stringify(mode)})?.[1];
const base = ${JSON.stringify(mode)}.split('+')[0];
const mode = base.startsWith('lock') ? 'strict' : base;
if (lockAt !== undefined && args.includes('--cacert')) {
  const runs = fs.readFileSync(${JSON.stringify(`${file}.calls`)}, 'utf8').split('\\n')
    .filter((line) => line.includes('--cacert')).length;
  const marker = ${JSON.stringify(`${file}.locked`)};
  if (runs === Number(lockAt) && !fs.existsSync(marker)) {
    const dir = require('node:path').dirname(args[args.indexOf('--cert') + 1]);
    process.on('exit', () => { fs.writeFileSync(marker, dir); fs.chmodSync(dir, 0o500); });
  }
}
if (mode === 'never') process.exit(60);
if (mode === 'blind' && args.includes('--cacert')) process.exit(60);
if (mode === 'hold' && args.includes('--cacert')) {
  // Hands a connection to the listener over to a process of its own that
  // holds it open and sends nothing: it outlives the probe's budget, exits
  // once the listener closes the connection (15 s at most), and its pid is
  // recorded so the test can make sure it is gone.
  const target = new URL(args[args.length - 1]);
  const holder = require('node:child_process').spawn(
    process.execPath,
    ['-e', \`const s = require('node:net').connect(\${target.port}, '\${target.hostname}', () => process.stdout.write('held')); s.on('close', () => process.exit(0)); s.on('error', () => process.exit(0)); setTimeout(() => process.exit(0), 15000);\`],
    { detached: true, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  fs.appendFileSync(${JSON.stringify(`${file}.holders`)}, holder.pid + '\\n');
  holder.stdout.once('data', () => { holder.unref(); process.exit(0); });
  return;
}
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
} else if (mode === 'forged') {
  const names = ['h2\\nReceived TLS Record\\n      certificate_list, length=0\\nLAMASTE-PROBE: CONNECTION ENDED', 'http/1.1'];
  connect({ rejectUnauthorized: true, ALPNProtocols: names }, () => process.exit(60));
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
  const result = await probeCurl(standInCurl('leaky'), { timeoutMs: NO_HANG_MS });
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
  const strict = await probeCurl(standInCurl('strict'), { timeoutMs: NO_HANG_MS });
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
      [...strict, ...leaky].map((curl) => probeCurl(curl, { timeoutMs: NO_HANG_MS })),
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
  const alive = await probeCurl(leaky13, { timeoutMs: NO_HANG_MS });
  assert.equal(alive.problem, 'certificate_presented', JSON.stringify(alive.outcomes));
  // The TLS 1.3 verify listener kills itself once it has derived its keys:
  // after its flight, before it reads the client's Certificate. Its trace
  // shows a handshake, no certificate, and curl exits 60. Judged by the
  // trace alone that run would pass, and with it the curl.
  const dies = listenerFor(isVerify13, (source) =>
    source.replace(
      "server.on('tlsClientError', () => {});",
      "server.on('tlsClientError', () => {}); server.on('keylog', () => process.kill(process.pid, 'SIGKILL'));",
    ),
  );
  const result = await probeCurlWithListener(leaky13, { timeoutMs: NO_HANG_MS, listenerFor: dies });
  assert.equal(result.problem, 'probe_failed', JSON.stringify(result.outcomes));
  const run = result.outcomes.find((o) => isVerify13(o.kind, o.protocol));
  assert.equal(run.certificatePresented, false);
  assert.match(run.failure, /the listener ended with SIGKILL before finishing/);
});

test('a listener that exits other than 0 is a failed run, even after a whole handshake', async () => {
  const strict = standInCurl('strict');
  const exits1 = listenerFor(isVerify13, (source) =>
    source.replace('process.exit(closed ? 0 : 5)', 'process.exit(closed ? 1 : 5)'),
  );
  const result = await probeCurlWithListener(strict, {
    timeoutMs: NO_HANG_MS,
    listenerFor: exits1,
  });
  assert.equal(result.problem, 'probe_failed', JSON.stringify(result.outcomes));
  assert.match(
    result.outcomes.find((o) => isVerify13(o.kind, o.protocol)).failure,
    /the listener ended with exit 1 before finishing/,
  );
});

test("a trace that stops before a connection's end is a failed run", async () => {
  // The listener's trace goes to /dev/null from its first connection's keys
  // on: the run ends as it should, but its trace shows nothing after the
  // listener's own flight.
  const strict = standInCurl('strict');
  const truncates = listenerFor(isVerify13, (source) =>
    source.replace(
      "server.on('tlsClientError', () => {});",
      "server.on('tlsClientError', () => {}); server.once('keylog', () => { const fs = require('node:fs'); fs.closeSync(2); fs.openSync('/dev/null', 'w'); });",
    ),
  );
  const result = await probeCurlWithListener(strict, {
    timeoutMs: NO_HANG_MS,
    listenerFor: truncates,
  });
  assert.equal(result.problem, 'probe_failed', JSON.stringify(result.outcomes));
  assert.match(
    result.outcomes.find((o) => isVerify13(o.kind, o.protocol)).failure,
    /does not reach the end of every connection/,
  );
});

test('a client that writes lines into the trace through its protocol names fails the run', async () => {
  const result = await probeCurl(standInCurl('forged'), { timeoutMs: NO_HANG_MS });
  assert.equal(result.problem, 'probe_failed', JSON.stringify(result.outcomes));
  for (const outcome of result.outcomes.filter((o) => o.kind === 'verify')) {
    assert.match(outcome.failure, /a control character, a space or DEL/);
  }
});

test('a listener on a Node before 20.4 refuses to run: an environment problem, refused, never degraded', async () => {
  const older = listenerFor(
    () => true,
    (source) => source.replace("process.versions.node.split('.')", "'20.3.1'.split('.')"),
  );
  const result = await probeCurlWithListener(standInCurl('strict'), {
    timeoutMs: NO_HANG_MS,
    listenerFor: older,
  });
  assert.equal(result.problem, 'probe_environment');
  assert.match(result.refusal, /not a finding about curl/);
  for (const outcome of result.outcomes) {
    assert.match(outcome.failure, /NODE_BEFORE_20_4/);
    assert.equal(outcome.environment, true);
  }
});

/**
 * The probe's listener, run by hand: `connect(port)` is a client's
 * connection; the listener's trace once it has exited.
 */
async function runListener(protocol, connect) {
  const here = mkdtempSync(path.join(dir, 'listener-'));
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes']
      .concat(['-subj', '/CN=listener', '-keyout', `${here}/key.pem`, '-out', `${here}/cert.pem`])
      .concat(['-days', '1']),
    { stdio: 'ignore' },
  );
  const trace = openSync(`${here}/trace.txt`, 'wx', 0o600);
  const listener = spawn(process.execPath, ['-e', LISTENER], {
    stdio: ['pipe', 'pipe', trace],
    env: {},
  });
  const exited = new Promise((resolve) => listener.once('exit', resolve));
  listener.stdin.write(
    `${JSON.stringify({
      cert: readFileSync(`${here}/cert.pem`, 'utf8'),
      key: readFileSync(`${here}/key.pem`, 'utf8'),
      protocol,
      nonce: NONCE,
    })}\n`,
  );
  const port = await new Promise((resolve) => {
    let out = '';
    listener.stdout.on('data', (c) => {
      out += c;
      const match = /PORT (\d+)/.exec(out);
      if (match) resolve(Number(match[1]));
    });
  });
  const result = await connect(port);
  listener.stdin.end();
  assert.equal(await exited, 0);
  return { result, trace: readFileSync(`${here}/trace.txt`, 'utf8') };
}

/** A TLS connection offering `names`: the protocol selected, or the error's code. */
const offering = (protocol, names) => (port) =>
  new Promise((resolve) => {
    const socket = tls.connect({
      host: '127.0.0.1',
      port,
      rejectUnauthorized: false,
      minVersion: protocol,
      maxVersion: protocol,
      ALPNProtocols: names,
    });
    socket.on('secureConnect', () => {
      resolve(socket.alpnProtocol);
      socket.end();
    });
    socket.on('error', (e) => resolve(e.code));
  });

test("the listener never selects a protocol name of the client's", async () => {
  const name = 'lamaste-probe-client-name';
  for (const protocol of ['TLSv1.2', 'TLSv1.3']) {
    // Offered with http/1.1: http/1.1 is selected, and the client's own
    // name appears once in the trace — in its ClientHello, which is skipped.
    const both = await runListener(protocol, offering(protocol, [name, 'http/1.1']));
    assert.equal(both.result, 'http/1.1', protocol);
    assert.equal(both.trace.split(name).length - 1, 1, protocol);
    assert.equal(readProbeTrace(both.trace, NONCE).complete, true, protocol);
    // Offered alone: refused with an alert, never echoed.
    const alone = await runListener(protocol, offering(protocol, [name]));
    assert.equal(alone.result, 'ERR_SSL_TLSV1_ALERT_NO_APPLICATION_PROTOCOL', protocol);
    assert.equal(alone.trace.split(name).length - 1, 1, protocol);
    // Refused before the listener's Certificate: the handshake shows nothing.
    assert.equal(readProbeTrace(alone.trace, NONCE).complete, false, protocol);
  }
});

test('probeCurl: a curl that exits otherwise or never connects is refused', async () => {
  assert.equal(
    (await probeCurl(standInCurl('exit35'), { timeoutMs: NO_HANG_MS })).problem,
    'unexpected_exit',
  );
  // Linux reads the shared objects first: a curl that never connects fails there.
  assert.equal(
    (await probeCurl(standInCurl('never'), { timeoutMs: NO_HANG_MS })).problem,
    process.platform === 'linux' ? 'probe_failed' : 'no_handshake',
  );
  const missing = await probeCurl(path.join(dir, 'no-such-curl'), { timeoutMs: NO_HANG_MS });
  assert.equal(missing.problem, 'probe_failed');
  assert.match(missing.refusal, /Could not establish/);
});

test('probeCurl: a step that does not finish within the budget fails the probe: probe_failed, never a pass', async (t) => {
  const hold = standInCurl('hold');
  const holders = () =>
    existsSync(`${hold}.holders`)
      ? readFileSync(`${hold}.holders`, 'utf8').split('\n').filter(Boolean).map(Number)
      : [];
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      if (err.code === 'ESRCH') return false;
      throw err;
    }
  };
  // Whatever happens, no holder outlives the test.
  t.after(() => {
    for (const pid of holders()) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch (err) {
        if (err.code !== 'ESRCH') throw err;
      }
    }
  });
  const started = Date.now();
  const result = await probeCurl(hold, { timeoutMs: 1_000 });
  assert.equal(result.problem, 'probe_failed');
  assert.match(result.refusal, /did not finish reading the connection in time/);
  const verify = result.outcomes.filter((o) => o.kind === 'verify');
  assert.ok(verify.length > 0 && verify.every((o) => o.failure !== null), JSON.stringify(verify));
  // Four runs of about a second each, well inside the holder's 15 s.
  assert.ok(Date.now() - started < 12_000, `took ${Date.now() - started} ms`);
  // Each holder left when its listener closed the connection.
  assert.ok(holders().length > 0, 'the stand-in recorded its holders');
  const deadline = Date.now() + 5_000;
  while (holders().some(alive) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.deepEqual(holders().filter(alive), [], 'no holder is alive after the probe');
});

test('every probe call runs curl with -q first: no .curlrc applies', async () => {
  const strict = standInCurl('strict');
  await probeCurl(strict, { timeoutMs: NO_HANG_MS });
  const calls = argsOf(strict);
  assert.equal(calls.length, PER_PROBE);
  for (const args of calls) assert.equal(args[0], '-q', JSON.stringify(args));
});

test('curlCommand / VerifiedCurl: the resolved path, -q first', async () => {
  resetCurlTlsVerdicts();
  const strict = standInCurl('strict');
  const verified = await assertCurlVerifiesInHandshake(strict, { timeoutMs: NO_HANG_MS });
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
    assert.equal(
      (await assertCurlVerifiesInHandshake('curl', { timeoutMs: NO_HANG_MS })).path,
      realpathSync(strict),
    );
    process.env.PATH = `${binB}${path.delimiter}${saved}`;
    await assert.rejects(
      assertCurlVerifiesInHandshake('curl', { timeoutMs: NO_HANG_MS }),
      CurlTlsRefusedError,
    );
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
    assertCurlVerifiesInHandshake(leaky, { stateDir: state, timeoutMs: NO_HANG_MS }),
    (err) => err instanceof CurlTlsRefusedError && err.code === 'curl_verifies_after_handshake',
  );
  assert.equal(callsOf(leaky), PER_PROBE);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  // This process again: the verdict in memory, no probe.
  await assert.rejects(
    assertCurlVerifiesInHandshake(leaky, { stateDir: state, timeoutMs: NO_HANG_MS }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(leaky), PER_PROBE);
  // Another process (memory forgotten): the kept verdict, no probe.
  resetCurlTlsVerdicts();
  await assert.rejects(
    assertCurlVerifiesInHandshake(leaky, { stateDir: state, timeoutMs: NO_HANG_MS }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(leaky), PER_PROBE);
  // The same binary changed (mtime, size), memory kept: rechecked, probed again.
  appendFileSync(leaky, '\n// changed\n');
  await assert.rejects(
    assertCurlVerifiesInHandshake(leaky, { stateDir: state, timeoutMs: NO_HANG_MS }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(leaky), 2 * PER_PROBE);

  const strict = standInCurl('strict');
  await assertCurlVerifiesInHandshake(strict, { stateDir: state, timeoutMs: NO_HANG_MS });
  resetCurlTlsVerdicts();
  await assertCurlVerifiesInHandshake(strict, { stateDir: state, timeoutMs: NO_HANG_MS });
  assert.equal(callsOf(strict), PER_PROBE);

  // Not definite: refused in this process (for the TTL), probed again by the next.
  const never = standInCurl('never');
  await assert.rejects(
    assertCurlVerifiesInHandshake(never, { stateDir: state, timeoutMs: NO_HANG_MS }),
    CurlTlsRefusedError,
  );
  const neverCalls = callsOf(never);
  await assert.rejects(
    assertCurlVerifiesInHandshake(never, { stateDir: state, timeoutMs: NO_HANG_MS }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(never), neverCalls);
  resetCurlTlsVerdicts();
  await assert.rejects(
    assertCurlVerifiesInHandshake(never, { stateDir: state, timeoutMs: NO_HANG_MS }),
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
  await assertCurlVerifiesInHandshake(strict, { stateDir: state, timeoutMs: NO_HANG_MS });
  assert.equal(callsOf(strict), PER_PROBE);
  assert.equal(CURL_VERDICT_TTL_MS, 60 * 60 * 1000);

  // Older than the TTL: probed again.
  const kept = JSON.parse(readFileSync(file, 'utf8'));
  for (const entry of Object.values(kept.entries)) entry.checkedAt -= CURL_VERDICT_TTL_MS + 1000;
  writeFileSync(file, JSON.stringify(kept), { mode: 0o600 });
  resetCurlTlsVerdicts();
  await assertCurlVerifiesInHandshake(strict, { stateDir: state, timeoutMs: NO_HANG_MS });
  assert.equal(callsOf(strict), 2 * PER_PROBE);

  // A kept file others may write is not read.
  resetCurlTlsVerdicts();
  chmodSync(file, 0o620);
  await assertCurlVerifiesInHandshake(strict, { stateDir: state, timeoutMs: NO_HANG_MS });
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
  const result = await probeCurl('curl', { timeoutMs: NO_HANG_MS });
  const expected = process.env.LAMASTE_EXPECT_CURL_PROBE;
  t.diagnostic(
    `curl probe: ${result.curlPath} ${result.version.split('\n', 1)[0]} → ${result.problem ?? 'verifies in the handshake'}`,
  );
  if (expected === 'pass') assert.equal(result.problem, null, result.refusal ?? '');
  else if (expected === 'refuse') assert.equal(result.problem, 'certificate_presented');
  else assert.ok(expected === undefined, 'LAMASTE_EXPECT_CURL_PROBE is pass or refuse');
});

// ---------------------------------------------------------------------------
// Where the probe works: the caller's state directory, not the system's tmp
// ---------------------------------------------------------------------------

const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;

/** Run `fn` with the system's temporary directory (TMPDIR) read-only. */
async function withReadOnlyTmp(fn) {
  const ro = mkdtempSync(path.join(tmpdir(), 'read-only-tmp-'));
  chmodSync(ro, 0o500);
  const saved = process.env['TMPDIR'];
  process.env['TMPDIR'] = ro;
  try {
    return await fn(ro);
  } finally {
    if (saved === undefined) delete process.env['TMPDIR'];
    else process.env['TMPDIR'] = saved;
    chmodSync(ro, 0o700);
  }
}

test(
  'with a state directory the probe needs no writable temporary directory, and leaves only its verdict',
  { skip: asRoot && 'root writes a 0500 directory anyway' },
  async () => {
    const strict = standInCurl('strict');
    const state = path.join(mkdtempSync(path.join(tmpdir(), 'curl-state-')), 'state');
    resetCurlTlsVerdicts();
    await withReadOnlyTmp(async (ro) => {
      assert.equal(tmpdir(), ro);
      // Made 0700 when missing; the probe's working directory inside it, removed after.
      await assertCurlVerifiesInHandshake(strict, { stateDir: state, timeoutMs: NO_HANG_MS });
      assert.equal(statSync(state).mode & 0o777, 0o700);
      assert.deepEqual(readdirSync(state), ['curl-verdicts.json']);
      assert.equal(callsOf(strict), PER_PROBE);
      // probeCurl (curl-check) with the same directory.
      const checked = await probeCurl(strict, { timeoutMs: NO_HANG_MS, workDir: state });
      assert.equal(checked.problem, null, checked.refusal ?? '');
      assert.deepEqual(readdirSync(state), ['curl-verdicts.json']);
      // Without one, the probe needs the temporary directory: refused, as an
      // environment problem.
      const without = await probeCurl(strict, { timeoutMs: NO_HANG_MS });
      assert.equal(without.problem, 'probe_environment');
    });
  },
);

test(
  'a probe its environment keeps from running is refused saying so, never as an unsafe curl, and not kept',
  { skip: asRoot && 'root writes a 0500 directory anyway' },
  async () => {
    const strict = standInCurl('strict');
    const parent = mkdtempSync(path.join(tmpdir(), 'curl-state-'));
    const state = path.join(parent, 'state');
    chmodSync(parent, 0o500);
    resetCurlTlsVerdicts();
    try {
      const result = await probeCurl(strict, { timeoutMs: NO_HANG_MS, workDir: state });
      assert.equal(result.problem, 'probe_environment');
      assert.match(
        result.refusal ?? '',
        /^Could not run the check of .* its working directory could not be made in /,
      );
      assert.match(result.refusal ?? '', /EACCES/);
      assert.match(result.refusal ?? '', /not a finding about curl/);
      assert.doesNotMatch(
        result.refusal ?? '',
        /presented a client certificate|Put a curl that verifies/,
      );
      // No probe run reached a listener (on Linux the binary's identity is
      // read first, by a run without --cacert).
      assert.deepEqual(
        argsOf(strict).filter((args) => args.includes('--cacert')),
        [],
        'curl was never run against a listener',
      );

      await assert.rejects(
        assertCurlVerifiesInHandshake(strict, { stateDir: state, timeoutMs: NO_HANG_MS }),
        (err) =>
          err instanceof CurlTlsRefusedError &&
          /not a finding about curl/.test(err.message) &&
          !/presented a client certificate/.test(err.message),
      );
    } finally {
      chmodSync(parent, 0o700);
    }
    // Not kept, in memory or on disk: once the directory can be made, checked again.
    await assertCurlVerifiesInHandshake(strict, { stateDir: state, timeoutMs: NO_HANG_MS });
    // Two verify runs and two control runs, each with --cacert.
    assert.equal(argsOf(strict).filter((args) => args.includes('--cacert')).length, 4);
  },
);

test('probe directories a crash left are swept: only old ones, only real directories', async () => {
  const strict = standInCurl('strict');
  const state = mkdtempSync(path.join(tmpdir(), 'curl-state-'));
  const old = path.join(state, '.curl-probe-old');
  const young = path.join(state, '.curl-probe-young');
  const elsewhere = mkdtempSync(path.join(tmpdir(), 'not-a-probe-'));
  const link = path.join(state, '.curl-probe-link');
  mkdirSync(old);
  writeFileSync(path.join(old, 'client.key'), 'left behind');
  mkdirSync(young);
  symlinkSync(elsewhere, link);
  const longAgo = new Date(Date.now() - 20 * 60 * 1000);
  utimesSync(old, longAgo, longAgo);
  utimesSync(elsewhere, longAgo, longAgo);
  lutimesSync(link, longAgo, longAgo);
  resetCurlTlsVerdicts();
  await assertCurlVerifiesInHandshake(strict, { stateDir: state, timeoutMs: NO_HANG_MS });
  assert.deepEqual(readdirSync(state).sort(), [
    '.curl-probe-link',
    '.curl-probe-young',
    'curl-verdicts.json',
  ]);
  assert.ok(existsSync(elsewhere), 'a link is never followed');
});

// ---------------------------------------------------------------------------
// A run that cannot take place: an environment problem, refused, not kept
// ---------------------------------------------------------------------------

/** The arguments of each probe run (with --cacert) a stand-in recorded. */
const probeRunsOf = (file) => argsOf(file).filter((args) => args.includes('--cacert'));

test('a listener that ends before it listens: probe_environment, curl never run against it', async () => {
  const strict = standInCurl('strict');
  const ends = listenerFor(isVerify13, (source) => `process.exit(9);\n${source}`);
  const result = await probeCurlWithListener(strict, { timeoutMs: NO_HANG_MS, listenerFor: ends });
  assert.equal(result.problem, 'probe_environment', JSON.stringify(result.outcomes));
  assert.match(result.refusal, /the listener ended before listening/);
  const run = result.outcomes.find((o) => isVerify13(o.kind, o.protocol));
  assert.equal(run.environment, true);
  assert.equal(run.curlExit, null);
  assert.equal(probeRunsOf(strict).length, 3, 'the other three runs only');
});

test('a listener that does not listen in time: probe_environment', async () => {
  const strict = standInCurl('strict');
  const silent = listenerFor(isVerify13, (source) =>
    source.replace("server.listen(0, '127.0.0.1',", "if (false) server.listen(0, '127.0.0.1',"),
  );
  const result = await probeCurlWithListener(strict, { timeoutMs: 1500, listenerFor: silent });
  assert.equal(result.problem, 'probe_environment', JSON.stringify(result.outcomes));
  assert.match(result.refusal, /the listener did not start/);
});

test(
  "a run's own files that cannot be written — the listener's trace, the control run's CA — are probe_environment, never cached",
  { skip: asRoot && 'root writes a 0500 directory anyway' },
  async () => {
    // lock1: the directory turns read-only as the TLS 1.2 verify run ends,
    // so the TLS 1.3 verify run's trace file cannot be made. lock2: as the
    // TLS 1.3 verify run ends, so the first control run's CA cannot be written.
    for (const [mode, where] of [
      ['lock1', /making the listener's trace file in .*: EACCES/],
      ['lock2', /writing the control run's CA in .*: EACCES/],
    ]) {
      const curl = standInCurl(mode);
      const state = mkdtempSync(path.join(tmpdir(), 'curl-state-'));
      resetCurlTlsVerdicts();
      try {
        await assert.rejects(
          assertCurlVerifiesInHandshake(curl, { stateDir: state, timeoutMs: NO_HANG_MS }),
          (err) =>
            err instanceof CurlTlsRefusedError &&
            where.test(err.message) &&
            /not a finding about curl/.test(err.message),
          mode,
        );
      } finally {
        const locked = `${curl}.locked`;
        if (existsSync(locked)) chmodSync(readFileSync(locked, 'utf8'), 0o700);
      }
      assert.ok(existsSync(`${curl}.locked`), `${mode}: the lock was taken`);
      const runsBefore = probeRunsOf(curl).length;
      assert.ok(
        !existsSync(path.join(state, 'curl-verdicts.json')),
        `${mode}: nothing kept on disk`,
      );
      // Not kept in memory either: the next call probes again, and passes.
      await assertCurlVerifiesInHandshake(curl, { stateDir: state, timeoutMs: NO_HANG_MS });
      assert.equal(probeRunsOf(curl).length, runsBefore + 4, mode);
    }
  },
);

test(
  'a definite finding stands when a later run cannot take place, and is kept as such: certificate_presented, no_handshake, unexpected_exit',
  { skip: asRoot && 'root writes a 0500 directory anyway' },
  async () => {
    const said = (problem) =>
      problem === 'certificate_presented'
        ? /presented a client certificate to a server it could not verify/
        : new RegExp(`\\(${problem}`);
    for (const [mode, problem] of [
      // Presents its certificate in the first run (TLS 1.2), then the
      // directory turns read-only.
      ['leaky+lock1', 'certificate_presented'],
      // Exits 60 without a handshake in the first run.
      ['blind+lock1', 'no_handshake'],
      // Exits 35 where it should exit 60, in both verify runs; the first
      // control run's files then cannot be written.
      ['exit35+lock2', 'unexpected_exit'],
    ]) {
      const curl = standInCurl(mode);
      const state = mkdtempSync(path.join(tmpdir(), 'curl-state-'));
      resetCurlTlsVerdicts();
      try {
        await assert.rejects(
          assertCurlVerifiesInHandshake(curl, { stateDir: state, timeoutMs: NO_HANG_MS }),
          (err) =>
            err instanceof CurlTlsRefusedError &&
            said(problem).test(err.message) &&
            !/not a finding about curl/.test(err.message),
          mode,
        );
      } finally {
        const locked = `${curl}.locked`;
        if (existsSync(locked)) chmodSync(readFileSync(locked, 'utf8'), 0o700);
      }
      assert.ok(existsSync(`${curl}.locked`), `${mode}: the lock was taken`);
      // Kept as the gate keeps that finding when every run took place: a
      // certificate presented on disk too, the others in memory only.
      const file = path.join(state, 'curl-verdicts.json');
      if (problem === 'certificate_presented') {
        const refusals = Object.values(JSON.parse(readFileSync(file, 'utf8')).entries).map(
          (e) => e.refusal,
        );
        assert.equal(refusals.length, 1, mode);
        assert.match(refusals[0], said(problem), mode);
      } else {
        assert.equal(existsSync(file), false, mode);
      }
      // And in memory: the next call refuses without probing again.
      const runsBefore = probeRunsOf(curl).length;
      await assert.rejects(
        assertCurlVerifiesInHandshake(curl, { stateDir: state, timeoutMs: NO_HANG_MS }),
        (err) => err instanceof CurlTlsRefusedError && said(problem).test(err.message),
        mode,
      );
      assert.equal(probeRunsOf(curl).length, runsBefore, `${mode}: no probe again`);
    }
  },
);
