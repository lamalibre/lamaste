/**
 * Canary, not a check: does Node's TLS client show its certificate to a
 * server it cannot verify, before its own after-handshake check refuses
 * the connection? Node verifies the server only after the handshake, so
 * over TLS 1.2 it does (the client Certificate precedes the server's
 * Finished). Over TLS 1.3 it was measured not to (Node 22.23, 0 of 20) —
 * the client's last flight, which carries the Certificate, seems never to
 * be flushed once the check destroys the socket — but nothing promises
 * that, and Lamaste relies on it nowhere (the tickets and identity SDKs
 * document the exposure as a known residual; issue #21 tracks a client
 * that verifies inside the handshake).
 *
 * This test reports, per Node version and protocol, what a listener with
 * OpenSSL's protocol trace saw, so a change between Node releases shows in
 * CI's log. It never fails on what it observes; it fails only when the
 * listener itself did not run, since then it observed nothing.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import tls from 'node:tls';
import { readProbeTrace } from '../dist/index.js';

const dir = mkdtempSync(path.join(tmpdir(), 'node-canary-'));

function selfSigned(name) {
  const key = path.join(dir, `${name}.key`);
  const cert = path.join(dir, `${name}.pem`);
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:P-256',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '1',
      '-subj',
      `/CN=canary ${name}`,
    ],
    { stdio: 'ignore' },
  );
  return { cert: readFileSync(cert, 'utf8'), key: readFileSync(key, 'utf8') };
}

const server = selfSigned('server');
const anchor = selfSigned('anchor');
const client = selfSigned('client');

const LISTENER = `
const tls = require('node:tls');
let input = '';
process.stdin.on('data', (c) => {
  input += c;
  const nl = input.indexOf('\\n');
  if (nl === -1 || globalThis.started) return;
  globalThis.started = true;
  const { cert, key, protocol } = JSON.parse(input.slice(0, nl));
  const server = tls.createServer({
    cert, key, requestCert: true, rejectUnauthorized: false, enableTrace: true,
    minVersion: protocol, maxVersion: protocol,
  }, (socket) => { socket.on('error', () => {}); socket.end(); });
  server.on('tlsClientError', () => {});
  server.listen(0, '127.0.0.1', () => process.stdout.write('PORT ' + server.address().port + '\\n'));
});
process.stdin.on('end', () => process.exit(0));
`;

async function observe(protocol) {
  const listener = spawn(process.execPath, ['-e', LISTENER], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  let trace = '';
  listener.stderr.on('data', (c) => (trace += c));
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the listener did not start')), 10_000);
    listener.stdout.on('data', (c) => {
      out += c;
      const match = /PORT (\d+)/.exec(out);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    listener.stdin.write(`${JSON.stringify({ ...server, protocol })}\n`);
  });
  const refused = await new Promise((resolve) => {
    const socket = tls.connect({
      host: '127.0.0.1',
      port,
      servername: 'localhost',
      ca: anchor.cert,
      cert: client.cert,
      key: client.key,
      rejectUnauthorized: true,
      minVersion: protocol,
      maxVersion: protocol,
    });
    socket.on('secureConnect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => resolve(true));
  });
  await new Promise((r) => setTimeout(r, 200));
  listener.stdin.end();
  await new Promise((r) => listener.once('exit', r));
  return { refused, ...readProbeTrace(trace) };
}

for (const protocol of ['TLSv1.2', 'TLSv1.3']) {
  test(`canary: Node ${process.version} (OpenSSL ${process.versions.openssl}) over ${protocol}`, async (t) => {
    const seen = await observe(protocol);
    assert.ok(seen.handshakeSeen, 'the listener saw no handshake: nothing was observed');
    t.diagnostic(
      `node-client-cert canary: node ${process.version}, ${protocol}: client certificate ` +
        `${seen.certificatePresented ? 'SHOWN' : 'not shown'} to a server it could not verify ` +
        `(connection ${seen.refused ? 'refused' : 'NOT refused'})`,
    );
  });
}
