/**
 * A listener that reports every client certificate presented to it — also
 * one presented in a handshake that then fails. It runs in a child process
 * with OpenSSL's protocol trace on (`enableTrace`), and the trace's
 * received `Certificate` messages are read: a non-empty
 * `certificate_list` is a client certificate, whatever the handshake did
 * next. A handshake event alone would miss a client that sends its
 * certificate and then aborts. Not a test file itself.
 */

import { spawn } from 'node:child_process';
import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SERVER = `
const tls = require('node:tls');
const fs = require('node:fs');
const [certPath, keyPath, options] = process.argv.slice(1);
const server = tls.createServer({
  cert: fs.readFileSync(certPath),
  key: fs.readFileSync(keyPath),
  requestCert: true,
  rejectUnauthorized: false,
  enableTrace: true,
  ...JSON.parse(options),
}, (socket) => {
  process.stdout.write('PROTOCOL ' + socket.getProtocol() + '\\n');
  socket.on('data', () => process.stdout.write('DATA\\n'));
  socket.on('error', () => {});
});
server.on('tlsClientError', (err, socket) => {
  const protocol = socket && socket.getProtocol();
  if (protocol) process.stdout.write('PROTOCOL ' + protocol + '\\n');
});
// SETTLE on stdin is answered SETTLED once no connection it accepted is
// still open, by the server's own count: only then has it read, and
// traced, all its clients sent.
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  if (line !== 'SETTLE') return;
  const check = () =>
    server.getConnections((err, count) => {
      if (!err && count === 0) process.stdout.write('SETTLED\\n');
      else setTimeout(check, 10);
    });
  check();
});
server.listen(0, '127.0.0.1', () => process.stdout.write('PORT ' + server.address().port + '\\n'));
`;

/**
 * Whether an OpenSSL trace shows a client certificate received: a
 * `certificate_list` of non-zero length inside a received record.
 *
 * @param {string} trace
 * @returns {boolean}
 */
export function traceShowsClientCertificate(trace) {
  let received = false;
  for (const line of trace.split('\n')) {
    if (/^Received\b.*Record/.test(line)) received = true;
    else if (/^Sent\b.*Record/.test(line)) received = false;
    else if (received) {
      const match = /certificate_list, length=(\d+)/.exec(line);
      if (match && Number(match[1]) > 0) return true;
    }
  }
  return false;
}

/**
 * @param {{ certPath: string, keyPath: string }} tlsIdentity  what it presents
 * @param {import('node:tls').TlsOptions} [tlsOptions]  JSON-serialisable options (protocol, suites)
 */
export async function traceListener(tlsIdentity, tlsOptions = {}) {
  // OpenSSL writes the trace to stderr with plain write(2), and Node makes
  // a stderr pipe non-blocking once it serves a connection: a reader that
  // falls behind loses lines (EAGAIN). A regular file loses none.
  const dir = await mkdtemp(path.join(tmpdir(), 'trace-listener-'));
  const tracePath = path.join(dir, 'trace.txt');
  const traceFile = await open(tracePath, 'wx', 0o600);
  let child;
  try {
    child = spawn(
      process.execPath,
      ['-e', SERVER, tlsIdentity.certPath, tlsIdentity.keyPath, JSON.stringify(tlsOptions)],
      { stdio: ['pipe', 'pipe', traceFile.fd] },
    );
  } finally {
    await traceFile.close();
  }
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  let asked = 0;
  /**
   * Wait until no connection the listener accepted is open: then it has
   * read, and traced, everything its clients sent. A client whose
   * handshake completed was accepted before it could finish, so the
   * listener counts it.
   */
  const settled = async () => {
    asked += 1;
    const wanted = asked;
    child.stdin.write('SETTLE\n');
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.stdout.off('data', check);
        reject(new Error('the trace listener did not see its connections close'));
      }, 10_000);
      function check() {
        if ((out.match(/^SETTLED$/gm) ?? []).length >= wanted) {
          clearTimeout(timer);
          child.stdout.off('data', check);
          resolve();
        }
      }
      child.stdout.on('data', check);
      check();
    });
  };
  const port = await new Promise((resolve, reject) => {
    const check = () => {
      const match = /PORT (\d+)/.exec(out);
      if (match) resolve(Number(match[1]));
    };
    child.stdout.on('data', check);
    child.once('exit', () => reject(new Error('the trace listener ended before listening')));
  });
  return {
    port,
    /** Whether a client certificate reached it, in any handshake so far. */
    async clientCertificatePresented() {
      await settled();
      return traceShowsClientCertificate(await readFile(tracePath, 'utf8'));
    },
    /** The protocols of the handshakes it took part in, as the listener negotiated them. */
    async negotiatedProtocols() {
      await settled();
      return [...out.matchAll(/PROTOCOL (\S+)/g)].map((m) => m[1]);
    },
    /** Whether any application data reached it. */
    dataReceived: () => out.includes('DATA'),
    close() {
      child.kill();
      rm(dir, { recursive: true, force: true }).catch(() => {});
    },
  };
}
