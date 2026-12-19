// The helper's stdio contract: the config frame's refusals, the status frame, the plaintext
// relay, and how the stream ends (RFC 8446 §6.1: exit 0 clean, 3 truncated).
import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import tls from 'node:tls';
import { HELPER, Pki, frame, listen, runHelper } from './support.js';
import { execFileSync } from 'node:child_process';

const pki = new Pki();
const root = pki.ca('root');
const panel = pki.issue(root, 'panel', { san: 'DNS:panel.test,IP:127.0.0.1' });
const clients = pki.ca('clients');
const agent = pki.issue(clients, 'agent', {});
const identity = { kind: 'pem', certChain: agent.cert, key: agent.key };

/** A TLS server; `onSecure(socket)` runs once a client is connected and verified. */
function server(onSecure, options = {}) {
  return listen(
    tls.createServer(
      {
        cert: panel.cert,
        key: panel.key,
        ca: clients.cert,
        requestCert: true,
        rejectUnauthorized: true,
        ALPNProtocols: ['h2', 'http/1.1'],
        ...options,
      },
      (socket) => {
        socket.on('error', () => {});
        onSecure(socket);
      },
    ),
  );
}

const config = (port, extra = {}) =>
  frame({ port, serverName: 'panel.test', anchors: [root.cert], identity, ...extra });

test('--version prints the protocol and the version', () => {
  assert.match(
    execFileSync(HELPER, ['--version']).toString(),
    /^lamaste-tls 1 \d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?\n$/,
  );
});

test('an unknown verb is a usage error', () => {
  assert.throws(
    () => execFileSync(HELPER, ['nope'], { stdio: 'pipe' }),
    (e) => e.status === 64,
  );
});

test('echo: plaintext both ways, the peer verified the client, ALPN reported, exit 0', async () => {
  let peer = null;
  const s = await server((socket) => {
    peer = socket.getPeerCertificate().subject?.CN;
    socket.pipe(socket);
  });
  const result = await runHelper(config(s.address().port, { alpn: ['h2', 'http/1.1'] }), {
    afterOk: (child) => {
      child.stdin.write('hello ');
      setTimeout(() => child.stdin.end('world'), 50);
    },
  });
  assert.deepEqual(result.status, { v: 1, ok: true, protocol: 'TLSv1.3', alpn: 'h2' });
  assert.equal(result.stdout.toString(), 'hello world');
  assert.equal(result.code, 0);
  assert.equal(peer, 'agent');
});

// The server answers only once it has read the client's first bytes. Node 22's server, ending the
// connection while its TLS 1.3 session tickets were still being written, put no close_notify on
// the wire (Node logged it as sent; OpenSSL's s_client also saw a bare EOF). By the time it has
// read from the client, the tickets have long gone out.
test('the peer closing with close_notify ends cleanly, after its data', async () => {
  const s = await server((socket) => socket.once('data', () => socket.end('bye')));
  const result = await runHelper(config(s.address().port), {
    afterOk: (child) => child.stdin.write('go'),
  });
  assert.equal(result.stdout.toString(), 'bye');
  assert.equal(result.code, 0);
});

test('the peer closing TCP without close_notify is truncation: exit 3', async () => {
  const s = await server((socket) =>
    socket.once('data', () => socket.write('partial', () => socket.destroy())),
  );
  const result = await runHelper(config(s.address().port), {
    afterOk: (child) => child.stdin.write('go'),
  });
  assert.equal(result.stdout.toString(), 'partial');
  assert.equal(result.code, 3);
});

test('our close_notify, then the peer closing TCP without one, ends cleanly', async () => {
  // The TLS layer runs over a TCP socket the test holds, so the close is TCP's alone: no
  // close_notify can come from the server.
  let sawClose = false;
  const s = await listen(
    net.createServer((raw) => {
      const socket = new tls.TLSSocket(raw, {
        isServer: true,
        secureContext: tls.createSecureContext({
          cert: panel.cert,
          key: panel.key,
          ca: clients.cert,
        }),
        requestCert: true,
        rejectUnauthorized: true,
      });
      socket.on('error', () => {});
      socket.on('data', () => socket.write('bye'));
      socket.on('end', () => {
        sawClose = true;
        raw.destroy();
      });
    }),
  );
  const result = await runHelper(config(s.address().port), {
    afterOk: (child) => {
      child.stdin.write('go');
      child.stdout.on('data', () => child.stdin.end());
    },
  });
  assert.equal(sawClose, true, 'the server received our close_notify');
  assert.equal(result.stdout.toString(), 'bye');
  assert.equal(result.code, 0);
});

test('bytes written right after the frame reach the peer', async () => {
  const s = await server((socket) => socket.on('data', (d) => socket.end(d)));
  const body = Buffer.from(JSON.stringify(config(s.address().port)));
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(body.length);
  const { spawn } = await import('node:child_process');
  const child = spawn(HELPER, ['connect'], {
    env: {},
    cwd: '/',
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  child.stdin.on('error', () => {});
  // One write: the frame and what follows it arrive together.
  child.stdin.end(Buffer.concat([prefix, body, Buffer.from('early')]));
  const { out, code } = await new Promise((resolve) => {
    let data = Buffer.alloc(0);
    child.stdout.on('data', (c) => (data = Buffer.concat([data, c])));
    child.on('close', (code) => resolve({ out: data, code }));
  });
  const length = out.readUInt32BE(0);
  assert.equal(JSON.parse(out.subarray(4, 4 + length).toString()).ok, true);
  assert.equal(out.subarray(4 + length).toString(), 'early');
  assert.equal(code, 0);
});

test('a frame body cut short is config', async () => {
  const body = Buffer.from(JSON.stringify(config(1)));
  const cut = body.subarray(0, body.length - 10);
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(body.length);
  const { spawn } = await import('node:child_process');
  const child = spawn(HELPER, ['connect'], {
    env: {},
    cwd: '/',
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  child.stdin.on('error', () => {});
  child.stdin.end(Buffer.concat([prefix, cut]));
  const { out, code } = await new Promise((resolve) => {
    let data = Buffer.alloc(0);
    child.stdout.on('data', (c) => (data = Buffer.concat([data, c])));
    child.on('close', (code) => resolve({ out: data, code }));
  });
  assert.deepEqual(JSON.parse(out.subarray(4).toString()), { v: 1, ok: false, code: 'config' });
  assert.equal(code, 1);
});

test('a refused connection is connect with its errno', async () => {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  const result = await runHelper(config(port));
  assert.deepEqual(result.status, { v: 1, ok: false, code: 'connect', errno: 'ECONNREFUSED' });
  assert.equal(result.code, 1);
});

test('a server that never answers the handshake is timeout', async () => {
  // Accepts and never answers; the connection is closed after the test.
  const s = await listen(net.createServer());
  const result = await runHelper(
    config(s.address().port, { timeouts: { connect: 2000, handshake: 300 } }),
  );
  assert.deepEqual(result.status, { v: 1, ok: false, code: 'timeout' });
});

test('the addresses are tried in order within one connect budget', async () => {
  // The server listens on 127.0.0.1 only: ::1 refuses, and the helper goes on to the next.
  const s = await server((socket) => socket.end());
  const result = await runHelper(config(s.address().port, { addresses: ['::1', '127.0.0.1'] }), {
    afterOk: () => {},
  });
  assert.equal(result.status?.ok, true, JSON.stringify(result.status));
});

for (const [what, bytes] of [
  ['not JSON', Buffer.from('{')],
  [
    'an unknown field',
    Buffer.from(JSON.stringify({ ...frame({ port: 1, anchors: [root.cert] }), extra: 1 })),
  ],
  [
    'an unknown field in identity none',
    Buffer.from(
      JSON.stringify({
        ...frame({ port: 1, anchors: [root.cert] }),
        identity: { kind: 'none', x: 1 },
      }),
    ),
  ],
  [
    'both anchors and system',
    Buffer.from(
      JSON.stringify({
        ...frame({ port: 1, anchors: [root.cert] }),
        trust: { anchors: [], system: { files: ['/x'] } },
      }),
    ),
  ],
  [
    'protocol 2',
    Buffer.from(JSON.stringify({ ...frame({ port: 1, anchors: [root.cert] }), v: 2 })),
  ],
  [
    'an anchor that is not a certificate',
    Buffer.from(
      JSON.stringify({ ...frame({ port: 1, anchors: [root.cert] }), trust: { anchors: ['AAAA'] } }),
    ),
  ],
]) {
  test(`a frame with ${what} is config`, async () => {
    const result = await runHelper(bytes);
    assert.deepEqual(result.status, { v: 1, ok: false, code: 'config' });
    assert.equal(result.code, 1);
  });
}

test('a length prefix past 2 MiB is config, without reading the body', async () => {
  const { spawn } = await import('node:child_process');
  const child = spawn(HELPER, ['connect'], { env: {}, stdio: ['pipe', 'pipe', 'ignore'] });
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(2 * 1024 * 1024 + 1);
  child.stdin.on('error', () => {});
  child.stdin.write(prefix);
  const out = await new Promise((resolve) => {
    let data = Buffer.alloc(0);
    child.stdout.on('data', (c) => (data = Buffer.concat([data, c])));
    child.on('close', () => resolve(data));
  });
  assert.deepEqual(JSON.parse(out.subarray(4).toString()), { v: 1, ok: false, code: 'config' });
});
