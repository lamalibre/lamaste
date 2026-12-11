/**
 * The mTLS dispatcher always verifies the panel: `ca` is required, the old
 * `rejectUnauthorized` option is refused, TLS 1.3 only. A listener whose
 * certificate `ca` does not vouch for gets no request.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { request } from 'undici';
import { createIdentityDispatcher } from '../dist/index.js';

let dir;
let panel;
let other;
let client;

function selfSigned(name, subject) {
  const key = path.join(dir, `${name}.key`);
  const cert = path.join(dir, `${name}.pem`);
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-nodes',
      '-days',
      '2',
      '-newkey',
      'rsa:2048',
      '-keyout',
      key,
      '-out',
      cert,
      '-subj',
      subject,
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'ignore' },
  );
  return { certPath: cert, keyPath: key, cert: readFileSync(cert), key: readFileSync(key) };
}

before(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'lamaste-sdk-tls-'));
  panel = selfSigned('panel', '/CN=127.0.0.1');
  other = selfSigned('other', '/CN=127.0.0.1');
  client = selfSigned('client', '/CN=agent:a1');
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** A panel stand-in presenting `identity`; records the requests that reach it. */
async function listener(identity, options = {}) {
  const seen = [];
  const server = https.createServer(
    {
      cert: identity.cert,
      key: identity.key,
      requestCert: true,
      rejectUnauthorized: false,
      ...options,
    },
    (req, res) => {
      seen.push({ url: req.url, client: req.socket.getPeerCertificate()?.subject?.CN ?? null });
      res.setHeader('content-type', 'application/json');
      res.end('{}');
    },
  );
  server.on('tlsClientError', () => {});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { seen, server, url: `https://127.0.0.1:${server.address().port}/api/health` };
}

const certs = () => ({ certPath: client.certPath, keyPath: client.keyPath });

test('ca is required; the old rejectUnauthorized option is refused', async () => {
  await assert.rejects(createIdentityDispatcher({ certs: certs() }), /`ca` is required/);
  await assert.rejects(createIdentityDispatcher({ certs: certs(), ca: [] }), /`ca` is required/);
  await assert.rejects(createIdentityDispatcher({ certs: certs(), ca: '' }), /`ca` is required/);
  await assert.rejects(
    createIdentityDispatcher({ certs: certs(), ca: panel.cert, rejectUnauthorized: false }),
    /no longer an option/,
  );
});

test('the panel its ca vouches for is reached with the client certificate', async () => {
  const stand = await listener(panel);
  const dispatcher = await createIdentityDispatcher({ certs: certs(), ca: panel.cert });
  try {
    const res = await request(stand.url, { dispatcher });
    assert.equal(res.statusCode, 200);
    await res.body.dump();
    assert.deepEqual(stand.seen, [{ url: '/api/health', client: 'agent:a1' }]);
  } finally {
    await dispatcher.close();
    stand.server.close();
  }
});

test('a listener with another certificate gets no request', async () => {
  const stand = await listener(other);
  const dispatcher = await createIdentityDispatcher({ certs: certs(), ca: panel.cert });
  try {
    await assert.rejects(request(stand.url, { dispatcher }));
    assert.deepEqual(stand.seen, []);
  } finally {
    await dispatcher.close();
    stand.server.close();
  }
});

test('a panel offering only TLS 1.2 is refused', async () => {
  const stand = await listener(panel, { maxVersion: 'TLSv1.2' });
  const dispatcher = await createIdentityDispatcher({ certs: certs(), ca: panel.cert });
  try {
    await assert.rejects(request(stand.url, { dispatcher }));
    assert.deepEqual(stand.seen, []);
  } finally {
    await dispatcher.close();
    stand.server.close();
  }
});
