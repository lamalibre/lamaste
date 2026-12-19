// The behavioural test: a listener that records any client certificate it is shown must record
// none whenever the helper does not trust it, and must record one in the control runs, where the
// helper trusts it (else the listener could not have seen one, and the test proves nothing).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Pki, frame, pinOf, runHelper, startListener } from './support.js';

const RUNS = Number(process.env.LAMASTE_TLS_RUNS ?? 20);
const pki = new Pki();
const root = pki.ca('root');
const stranger = pki.ca('stranger');
const clientCa = pki.ca('clients');
const client = pki.issue(clientCa, 'agent', {});
const identity = { kind: 'pem', certChain: client.cert, key: client.key };
const panel = pki.issue(root, 'panel', { san: 'DNS:panel.test,IP:127.0.0.1' });
const expired = pki.issue(root, 'expired', {
  san: 'DNS:panel.test',
  start: '20200101000000Z',
  end: '20210101000000Z',
});
const ip = pki.installerIp('ip', '127.0.0.1');
const otherIp = pki.installerIp('other-ip', '127.0.0.1');

/** Runs the helper `RUNS` times against one listener and returns the listener's trace. */
async function against(server, protocol, config, expected) {
  const listener = await startListener(server, protocol);
  for (let run = 0; run < RUNS; run++) {
    const result = await runHelper(frame({ ...config, port: listener.port }));
    if (expected === 'ok') {
      assert.equal(result.status?.ok, true, JSON.stringify(result.status));
      assert.equal(result.status.protocol, protocol);
      assert.equal(result.code, 0);
    } else {
      assert.deepEqual(result.status, { v: 1, ok: false, ...expected });
      assert.equal(result.code, 1);
    }
  }
  return listener.finish();
}

function refused(trace) {
  assert.equal(trace.handshakeSeen, true, 'the listener saw the handshake');
  assert.equal(trace.certificatePresented, false, 'no client certificate was presented');
}

test('control: a domain listener the helper trusts is shown the certificate', async () => {
  const trace = await against(
    panel,
    'TLSv1.3',
    { serverName: 'panel.test', anchors: [root.cert], identity },
    'ok',
  );
  assert.equal(
    trace.certificatePresented,
    true,
    'probe_failed: the listener could not see a certificate',
  );
});

test('control: the installer-shaped IP listener, its certificate the only anchor, with its pin', async () => {
  const trace = await against(
    ip,
    'TLSv1.3',
    { anchors: [ip.cert], pin: pinOf(ip.cert), identity },
    'ok',
  );
  assert.equal(
    trace.certificatePresented,
    true,
    'probe_failed: the listener could not see a certificate',
  );
});

test('a CA the helper does not know: untrusted, nothing presented', async () => {
  const trace = await against(
    panel,
    'TLSv1.3',
    { serverName: 'panel.test', anchors: [stranger.cert], identity },
    { code: 'untrusted', reason: 'unknown_issuer' },
  );
  refused(trace);
  assert.equal(trace.complete, true);
});

test('a known CA whose key fails the pin: pin, nothing presented', async () => {
  const trace = await against(
    panel,
    'TLSv1.3',
    { serverName: 'panel.test', anchors: [root.cert], pin: pinOf(ip.cert), identity },
    { code: 'pin' },
  );
  refused(trace);
  assert.equal(trace.complete, true);
});

test('a name that does not match: name, nothing presented', async () => {
  const trace = await against(
    panel,
    'TLSv1.3',
    { serverName: 'other.test', anchors: [root.cert], identity },
    { code: 'name' },
  );
  refused(trace);
  assert.equal(trace.complete, true);
});

test('an expired certificate: expired, nothing presented', async () => {
  const trace = await against(
    expired,
    'TLSv1.3',
    { serverName: 'panel.test', anchors: [root.cert], identity },
    { code: 'expired', reason: 'expired' },
  );
  refused(trace);
  assert.equal(trace.complete, true);
});

test('an IP listener that is no anchor and chains to none: untrusted, nothing presented', async () => {
  const trace = await against(
    ip,
    'TLSv1.3',
    { anchors: [otherIp.cert], identity },
    { code: 'untrusted', reason: 'self_signed' },
  );
  refused(trace);
  assert.equal(trace.complete, true);
});

test('an IP listener whose key fails the pin: pin, nothing presented', async () => {
  const trace = await against(
    ip,
    'TLSv1.3',
    { anchors: [ip.cert], pin: pinOf(otherIp.cert), identity },
    { code: 'pin' },
  );
  refused(trace);
  assert.equal(trace.complete, true);
});

test('a TLS 1.2-only listener the helper would trust: tls, nothing presented', async () => {
  const trace = await against(
    panel,
    'TLSv1.2',
    { serverName: 'panel.test', anchors: [root.cert], identity },
    { code: 'tls', reason: 'protocol_version' },
  );
  refused(trace);
});

test('without an identity, TLS 1.2 is allowed', async () => {
  const trace = await against(
    panel,
    'TLSv1.2',
    { serverName: 'panel.test', anchors: [root.cert] },
    'ok',
  );
  assert.equal(trace.certificatePresented, false);
});
