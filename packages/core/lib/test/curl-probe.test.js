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
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CURL_UPSTREAM_FIX,
  CurlTlsRefusedError,
  assertCurlVerifiesInHandshake,
  curlProbeVerdict,
  parseCurlVersion,
  probeCurl,
  readProbeTrace,
  resetCurlTlsVerdicts,
} from '../dist/index.js';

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
  assert.deepEqual(readProbeTrace(trace), { handshakeSeen: true, certificatePresented: false });
  assert.deepEqual(
    readProbeTrace(`${trace}\nReceived TLS Record\n      certificate_list, length=741\n`),
    { handshakeSeen: true, certificatePresented: true },
  );
  assert.deepEqual(readProbeTrace(''), { handshakeSeen: false, certificatePresented: false });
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
 * A stand-in curl (Node): `-V` answers `first`; a probe call counts itself
 * in `<file>.calls` and then
 * - `leaky`: presents its certificate without verifying the server, exits 60;
 * - `strict`: verifies, presenting nothing, exits 60;
 * - `exit35`: verifies, presenting nothing, exits 35;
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
fs.appendFileSync(${JSON.stringify(`${file}.calls`)}, 'x');
const mode = ${JSON.stringify(mode)};
if (mode === 'never') process.exit(60);
const get = (flag) => args[args.indexOf(flag) + 1];
const url = new URL(args[args.length - 1]);
const leaky = mode === 'leaky';
const socket = tls.connect({
  host: url.hostname,
  port: Number(url.port),
  ca: fs.readFileSync(get('--cacert')),
  rejectUnauthorized: !leaky,
  ...(leaky ? { cert: fs.readFileSync(get('--cert')), key: fs.readFileSync(get('--key')) } : {}),
});
socket.on('secureConnect', () => { socket.end(); setTimeout(() => process.exit(leaky ? 60 : 0), 50); });
socket.on('error', () => process.exit(mode === 'exit35' ? 35 : 60));
`,
  );
  chmodSync(file, 0o755);
  return file;
}
const callsOf = (file) => {
  try {
    return readFileSync(`${file}.calls`, 'utf8').length;
  } catch {
    return 0;
  }
};

test('probeCurl: a curl that presents its certificate is refused, naming the fix', async () => {
  const result = await probeCurl(standInCurl('leaky'));
  assert.equal(result.problem, 'certificate_presented');
  for (const outcome of result.outcomes) {
    assert.equal(outcome.handshakeSeen, true);
    assert.equal(outcome.certificatePresented, true, outcome.protocol);
  }
  assert.match(result.refusal, /curl 8\.18\.0, OpenSSL\/3\.5\.5/);
  assert.match(result.refusal, /presented a client certificate to a server it could not verify/);
  assert.ok(result.refusal.includes(CURL_UPSTREAM_FIX.firstRelease));
  assert.ok(result.refusal.includes(CURL_UPSTREAM_FIX.commit.slice(0, 7)));
  assert.match(result.refusal, /lamaste-agent curl-check/);
});

test('probeCurl: a curl that verifies passes; one that exits otherwise or never connects is refused', async () => {
  const strict = await probeCurl(standInCurl('strict'));
  assert.equal(strict.problem, null, JSON.stringify(strict.outcomes));
  assert.equal(strict.refusal, null);
  assert.equal((await probeCurl(standInCurl('exit35'))).problem, 'unexpected_exit');
  assert.equal((await probeCurl(standInCurl('never'))).problem, 'no_handshake');
  const missing = await probeCurl(path.join(dir, 'no-such-curl'));
  assert.equal(missing.problem, 'probe_failed');
  assert.match(missing.refusal, /Could not establish/);
});

test('verdicts are kept per binary: in memory, and on disk (0600) only when definite', async () => {
  const state = mkdtempSync(path.join(tmpdir(), 'curl-verdicts-'));
  const file = path.join(state, 'curl-verdicts.json');
  resetCurlTlsVerdicts();
  const leaky = standInCurl('leaky');
  await assert.rejects(
    assertCurlVerifiesInHandshake(leaky, { stateDir: state }),
    (err) => err instanceof CurlTlsRefusedError && err.code === 'curl_verifies_after_handshake',
  );
  assert.equal(callsOf(leaky), 2);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  // Another process (memory forgotten): the kept verdict, no probe.
  resetCurlTlsVerdicts();
  await assert.rejects(
    assertCurlVerifiesInHandshake(leaky, { stateDir: state }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(leaky), 2);
  // The same binary changed (mtime, size): probed again.
  appendFileSync(leaky, '\n// changed\n');
  resetCurlTlsVerdicts();
  await assert.rejects(
    assertCurlVerifiesInHandshake(leaky, { stateDir: state }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(leaky), 4);

  const strict = standInCurl('strict');
  await assertCurlVerifiesInHandshake(strict, { stateDir: state });
  resetCurlTlsVerdicts();
  await assertCurlVerifiesInHandshake(strict, { stateDir: state });
  assert.equal(callsOf(strict), 2);

  // Not definite: refused in this process, probed again by the next.
  const never = standInCurl('never');
  await assert.rejects(
    assertCurlVerifiesInHandshake(never, { stateDir: state }),
    CurlTlsRefusedError,
  );
  resetCurlTlsVerdicts();
  await assert.rejects(
    assertCurlVerifiesInHandshake(never, { stateDir: state }),
    CurlTlsRefusedError,
  );
  assert.equal(callsOf(never), 4);
  const kept = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(kept.v, 1);
  assert.equal(Object.keys(kept.entries).length, 3);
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
