// Core's transport (@lamalibre/lamaste `chooseTlsTransport`, `/agent` `panelRequest`) on the
// genuine helper: the agent's calls to its panel as lamaste-agent, lamaste-agentd and
// create-lamaste-agent make them (tls-client-helper-design.md, Delivery 5). Needs the built
// core library and this package with the binary in its platform package (CI's tls-helper job).
//
// - a panel at its IP: its own certificate as the only anchor, and the pin;
// - the same panel re-issued with the same key: fetched through the pin, the call retried;
// - a panel at its domain: the system's trust, as curl names it (CURL_CA_BUNDLE);
// - the client certificate reaches only a panel the helper verified.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { Pki, listen, pinOf, scratch } from './support.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CORE = path.resolve(here, '../../../core/lib/dist');
const OPENSSL = process.env.LAMASTE_TLS_TEST_OPENSSL || 'openssl';

const { checkTlsTransports, chooseTlsTransport, resetTlsTransportWarnings, tlsRequest } =
  await import(path.join(CORE, 'index.js'));
const { panelJson, panelRequest } = await import(path.join(CORE, 'agent', 'index.js'));

const pki = new Pki();
const ca = pki.ca('root');
const panel = pki.installerIp('ip-panel', '127.0.0.1');
const publicPanel = pki.installerIp('public-panel', '203.0.113.10');
const domainPanel = pki.issue(ca, 'domain-panel', { san: 'DNS:localhost' });
pki.issue(ca, 'client', { eku: 'clientAuth' });
execFileSync(OPENSSL, [
  'pkcs12',
  '-export',
  '-in',
  pki.file('client.pem'),
  '-inkey',
  pki.file('client.key'),
  '-out',
  pki.file('client.p12'),
  '-passout',
  'pass:pw',
]);
const stateDir = scratch();

/** The IP panel's certificate made again with its key, as a renewal on the relay does. */
function reissuedPanel() {
  execFileSync(
    OPENSSL,
    [
      'req',
      '-x509',
      '-days',
      '30',
      '-key',
      'ip-panel.key',
      '-subj',
      '/CN=127.0.0.1/O=Lamaste',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-out',
      'ip-panel-again.pem',
    ],
    { cwd: pki.dir, stdio: 'ignore' },
  );
  return pki.read('ip-panel-again.pem');
}

/** A panel stand-in: the client certificate of each completed handshake, and the requests. */
async function panelServer(identity, host = '127.0.0.1') {
  const certificates = [];
  const requests = [];
  const hosts = [];
  const server = https.createServer(
    { ...identity, requestCert: true, rejectUnauthorized: false },
    (request, response) => {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => {
        requests.push({ method: request.method, url: request.url, body });
        hosts.push(request.headers.host);
        response.setHeader('Content-Type', 'application/json');
        response.end(
          JSON.stringify({ ok: true, seen: request.socket.getPeerCertificate()?.subject?.CN }),
        );
      });
    },
  );
  server.on('secureConnection', (socket) =>
    certificates.push(socket.getPeerCertificate()?.subject?.CN ?? null),
  );
  server.on('tlsClientError', () => {});
  await listen(server, host);
  return {
    port: server.address().port,
    certificates,
    requests,
    hosts,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const identity = { authMethod: 'p12', p12Path: pki.file('client.p12'), p12Password: 'pw' };

/** No `absent` warning may be written: every call here takes the helper. */
const warnings = [];
process.on('warning', (warning) => {
  if (warning.code === 'LAMASTE_TLS_HELPER_ABSENT') warnings.push(warning.message);
});

test('the helper is chosen for a P12 identity on this install', async () => {
  resetTlsTransportWarnings();
  const transport = await chooseTlsTransport({ identity: 'p12', stateDir });
  assert.equal(transport.kind, 'helper');
  assert.equal(transport.helper.status, 'verified');
});

test('tls-check on this install: the helper verified, its sandbox level read from the binary', async () => {
  // `platform: 'linux'` asks the binary on every runner: Landlock's level on Linux, `unsupported`
  // elsewhere — what matters is that the verb answers.
  const report = await checkTlsTransports({ workDir: stateDir, platform: 'linux' });
  assert.equal(report.helper.status, 'verified');
  assert.deepEqual(report.p12, { transport: 'helper' });
  if (process.platform === 'linux')
    assert.ok(['full', 'partial', 'none'].includes(report.sandbox), report.sandbox);
  else assert.equal(report.sandbox, 'unsupported');
});

test('a panel at its IP: verified by its certificate and pin, the body sent, the answer read', async () => {
  const server = await panelServer(panel);
  try {
    const panelUrl = `https://127.0.0.1:${server.port}`;
    const config = {
      ...identity,
      panelUrl,
      panelServerPubkeySha256: pinOf(panel.cert),
      panelServerCertificate: panel.cert,
    };
    const answer = await panelJson(
      config,
      { method: 'POST', url: `${panelUrl}/api/x`, json: { a: 1 } },
      stateDir,
    );
    assert.deepEqual(answer, { ok: true, seen: 'client' });
    assert.deepEqual(server.requests, [{ method: 'POST', url: '/api/x', body: '{"a":1}' }]);
    // Another key than the pinned one: nothing is presented.
    const wrong = { ...config, panelServerPubkeySha256: pinOf(ca.cert) };
    const before = server.certificates.length;
    await assert.rejects(panelRequest(wrong, { url: `${panelUrl}/api/x` }, stateDir));
    assert.equal(server.certificates.length, before, 'no certificate presented to it');
  } finally {
    await server.close();
  }
});

test('lamaste-server: dialled on loopback, verified for the public address it names', async () => {
  const server = await panelServer(publicPanel);
  try {
    const transport = await chooseTlsTransport({ identity: 'p12', stateDir });
    assert.equal(transport.kind, 'helper');
    const request = {
      url: `https://203.0.113.10:${server.port}/api/x`,
      connectAddress: '127.0.0.1',
      trust: { anchorsPem: publicPanel.cert, pinSha256: pinOf(publicPanel.cert) },
      identity: { kind: 'p12', path: identity.p12Path, password: identity.p12Password },
    };
    const answer = await tlsRequest(transport, request, stateDir);
    assert.equal(answer.status, 200);
    assert.deepEqual(JSON.parse(answer.body.toString()), { ok: true, seen: 'client' });
    assert.deepEqual(server.hosts, [`203.0.113.10:${server.port}`]);
    // Verified for the address it was dialled at instead: refused, nothing presented.
    const before = server.certificates.length;
    await assert.rejects(
      tlsRequest(
        transport,
        { ...request, url: `https://127.0.0.1:${server.port}/api/x`, connectAddress: undefined },
        stateDir,
      ),
    );
    assert.equal(server.certificates.length, before, 'no certificate presented to it');
  } finally {
    await server.close();
  }
});

test('a panel re-issued with the same key: fetched through the pin, the call retried once', async () => {
  const again = reissuedPanel();
  assert.equal(pinOf(again), pinOf(panel.cert));
  const server = await panelServer({ cert: again, key: panel.key });
  try {
    const panelUrl = `https://127.0.0.1:${server.port}`;
    const response = await panelRequest(
      {
        ...identity,
        panelUrl,
        panelServerPubkeySha256: pinOf(panel.cert),
        panelServerCertificate: panel.cert,
      },
      { url: `${panelUrl}/api/health` },
      stateDir,
    );
    assert.equal(response.status, 200);
    // The stored certificate was refused before the client certificate went out; the one
    // fetched through the pin carried the call.
    assert.deepEqual(server.certificates, ['client']);
    assert.equal(server.requests.length, 1);
  } finally {
    await server.close();
  }
});

test('a panel at its domain: the system trust as curl names it, never the panel certificate', async () => {
  const server = await panelServer(domainPanel, '::');
  const bundle = path.join(scratch(), 'bundle.pem');
  writeFileSync(bundle, ca.cert);
  const saved = process.env.CURL_CA_BUNDLE;
  try {
    const panelUrl = `https://localhost:${server.port}`;
    process.env.CURL_CA_BUNDLE = bundle;
    const response = await panelRequest(
      { ...identity, panelUrl },
      { url: `${panelUrl}/` },
      stateDir,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(server.certificates, ['client']);
    // A bundle that does not hold the panel's CA: refused before the certificate goes out.
    writeFileSync(bundle, panel.cert);
    await assert.rejects(
      panelRequest({ ...identity, panelUrl }, { url: `${panelUrl}/` }, stateDir),
    );
    assert.deepEqual(server.certificates, ['client']);
  } finally {
    if (saved === undefined) delete process.env.CURL_CA_BUNDLE;
    else process.env.CURL_CA_BUNDLE = saved;
    await server.close();
  }
  assert.deepEqual(warnings, []);
});
