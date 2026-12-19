// The client against the real helper (tls-client-helper-design.md, test 2's Node half): undici at
// the lowest and the highest version the peer range admits, over a server that checks the
// client's certificate; keep-alive, a streamed upload, a named target, `runRequest`, and the
// helper ending with the Node process that ran it.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import https from 'node:https';
import { Readable } from 'node:stream';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';

import { helperConnector } from '../dist/connector.js';
import { connectThroughHelper } from '../dist/connect.js';
import { locateTlsHelper } from '../dist/locate.js';
import { runRequest } from '../dist/request.js';
import { TlsHelperError } from '../dist/errors.js';
import { CLIENT_ROOT, Pki, alive, layout, listen, scratch } from './support.js';

const require = createRequire(import.meta.url);
const UNDICI = {
  lowest: require('undici-lowest'),
  highest: require('undici'),
};
assert.equal(require('undici-lowest/package.json').version, '7.8.0');

const pki = new Pki();
const ca = pki.ca('root');
const server = pki.issue(ca, 'server', { san: 'DNS:localhost,IP:127.0.0.1,IP:::1' });
const client = pki.issue(ca, 'client', { eku: 'clientAuth' });
const stranger = pki.ca('stranger');

const { options: located } = layout();
const verdict = await locateTlsHelper(located);
assert.equal(verdict.status, 'verified', verdict.detail);
const helper = verdict;

const trust = { anchors: ca.cert };
const identity = { kind: 'pem', certChain: client.cert, key: client.key };

/** An HTTPS server that requires a client certificate from `ca` and echoes what it got. */
async function echoServer() {
  const connections = new Set();
  const srv = https.createServer(
    {
      key: server.key,
      cert: server.cert,
      ca: ca.cert,
      requestCert: true,
      rejectUnauthorized: true,
    },
    (request, response) => {
      let bytes = 0;
      request.on('data', (chunk) => (bytes += chunk.length));
      request.on('end', () => {
        const peer = request.socket.getPeerCertificate();
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify({
            method: request.method,
            url: request.url,
            bytes,
            client: peer.subject?.CN ?? null,
            connection: connections.size,
          }),
        );
      });
    },
  );
  srv.on('secureConnection', (socket) => {
    connections.add(socket);
    socket.on('close', () => connections.delete(socket));
  });
  srv.connectionCount = () => connections.size;
  await listen(srv);
  return srv;
}

for (const [which, undici] of Object.entries(UNDICI)) {
  test(`undici ${which}: keep-alive over one helper, a streamed upload, the client certificate`, async () => {
    const srv = await echoServer();
    const { port } = srv.address();
    let opened = 0;
    const connect = helperConnector({ trust, identity, helper });
    // One Client is one connection at a time (an Agent's pool may open a second while the first
    // finishes its response, with Node's own TLS as well): a reconnect would show here.
    const agent = new undici.Client(`https://127.0.0.1:${port}`, {
      connect: (target, callback) => {
        opened++;
        connect(target, callback);
      },
    });
    try {
      for (let i = 0; i < 3; i++) {
        const response = await undici.request(`https://127.0.0.1:${port}/get/${i}`, {
          dispatcher: agent,
        });
        const body = await response.body.json();
        assert.equal(response.statusCode, 200);
        assert.deepEqual([body.method, body.url, body.client], ['GET', `/get/${i}`, 'client']);
      }
      assert.equal(opened, 1, 'keep-alive reuses the one connection');
      assert.equal(srv.connectionCount(), 1);

      const size = 3 * 1024 * 1024 + 17;
      let sent = 0;
      const upload = new Readable({
        read() {
          if (sent >= size) return this.push(null);
          const chunk = Buffer.alloc(Math.min(64 * 1024, size - sent), 0x61);
          sent += chunk.length;
          this.push(chunk);
        },
      });
      const response = await undici.request(`https://127.0.0.1:${port}/upload`, {
        method: 'PUT',
        body: upload,
        dispatcher: agent,
      });
      const body = await response.body.json();
      assert.deepEqual([body.method, body.bytes], ['PUT', size]);
      assert.equal(opened, 1);
    } finally {
      await agent.close();
    }
  });

  test(`undici ${which}: a named target (localhost) is resolved here and verified by name`, async () => {
    const srv = await echoServer();
    const { port } = srv.address();
    const agent = new undici.Agent({ connect: helperConnector({ trust, identity, helper }) });
    try {
      const response = await undici.request(`https://localhost:${port}/named`, {
        dispatcher: agent,
      });
      assert.equal((await response.body.json()).client, 'client');
    } finally {
      await agent.close();
    }
  });

  test(`undici ${which}: a server the anchors do not vouch for is refused before the certificate goes out`, async () => {
    const srv = await echoServer();
    const { port } = srv.address();
    const agent = new undici.Agent({
      connect: helperConnector({ trust: { anchors: stranger.cert }, identity, helper }),
    });
    try {
      const error = await undici.request(`https://127.0.0.1:${port}/`, { dispatcher: agent }).then(
        () => assert.fail('the request succeeded'),
        (e) => e,
      );
      assert.ok(error instanceof TlsHelperError, String(error));
      assert.equal(error.lamasteTlsCode, 'untrusted');
      assert.equal(srv.connectionCount(), 0);
    } finally {
      await agent.close();
    }
  });
}

test('runRequest: one request with a body, its answer, and a response cap', async () => {
  const srv = await echoServer();
  const { port } = srv.address();
  const response = await runRequest({
    url: `https://127.0.0.1:${port}/api/thing?x=1`,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ hello: 'world' }),
    trust,
    identity,
    helper,
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers['content-type'], 'application/json');
  const body = JSON.parse(response.body.toString());
  assert.deepEqual(
    [body.method, body.url, body.bytes, body.client],
    ['POST', '/api/thing?x=1', 17, 'client'],
  );

  await assert.rejects(
    runRequest({ url: `https://127.0.0.1:${port}/`, trust, identity, helper, maxResponseBytes: 8 }),
    RangeError,
  );
  await assert.rejects(runRequest({ url: `http://127.0.0.1:${port}/`, trust, helper }), TypeError);
});

test('runRequest: a domain panel whose CA is in SSL_CERT_FILE only (system trust)', async () => {
  const srv = await echoServer();
  const { port } = srv.address();
  const dir = scratch();
  const bundle = path.join(dir, 'bundle.pem');
  writeFileSync(bundle, ca.cert);
  const saved = {
    CURL_CA_BUNDLE: process.env.CURL_CA_BUNDLE,
    SSL_CERT_FILE: process.env.SSL_CERT_FILE,
    SSL_CERT_DIR: process.env.SSL_CERT_DIR,
  };
  delete process.env.CURL_CA_BUNDLE;
  process.env.SSL_CERT_FILE = bundle;
  process.env.SSL_CERT_DIR = dir;
  try {
    const response = await runRequest({
      url: `https://localhost:${port}/system`,
      trust: { system: true },
      identity,
      helper,
    });
    assert.equal(JSON.parse(response.body.toString()).client, 'client');
    process.env.SSL_CERT_FILE = path.join(dir, 'empty.pem');
    writeFileSync(process.env.SSL_CERT_FILE, '');
    const error = await runRequest({
      url: `https://localhost:${port}/`,
      trust: { system: true },
      identity,
      helper,
    }).then(
      () => assert.fail('trusted without the CA'),
      (e) => e,
    );
    assert.ok(error instanceof TlsHelperError, String(error));
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('connectThroughHelper: the session the helper negotiated', async () => {
  const srv = await echoServer();
  const { port } = srv.address();
  const socket = await connectThroughHelper({ host: '127.0.0.1', port, trust, identity, helper });
  try {
    assert.equal(socket.lamasteTls.protocol, 'TLSv1.3');
    assert.equal(socket.alpnProtocol, 'http/1.1');
    assert.equal(socket.authorized, true);
  } finally {
    socket.destroy();
  }
});

test('the helper ends when the Node process that ran it is killed', async () => {
  const srv = await echoServer();
  const { port } = srv.address();
  const script = `
    import { connectThroughHelper } from ${JSON.stringify(`${CLIENT_ROOT}/dist/connect.js`)};
    const socket = await connectThroughHelper(${JSON.stringify({ host: '127.0.0.1', port, trust, identity, helper })});
    process.stdout.write(String(socket.helperPid) + '\\n');
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const pid = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('\n')) resolve(Number(out.trim()));
    });
    child.on('exit', () => reject(new Error('the child exited before connecting')));
  });
  assert.ok(alive(pid));
  child.kill('SIGKILL');
  for (let i = 0; i < 250 && alive(pid); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(alive(pid), false, 'the helper outlived its parent');
});
