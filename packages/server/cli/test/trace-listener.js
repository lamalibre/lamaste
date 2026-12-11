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
  const child = spawn(process.execPath, [
    '-e',
    SERVER,
    tlsIdentity.certPath,
    tlsIdentity.keyPath,
    JSON.stringify(tlsOptions),
  ]);
  let out = '';
  let trace = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr.on('data', (chunk) => (trace += chunk));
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
      // Let the child flush the trace of a handshake that just ended.
      await new Promise((resolve) => setTimeout(resolve, 200));
      return traceShowsClientCertificate(trace);
    },
    /** The protocols of the handshakes it took part in, as the listener negotiated them. */
    async negotiatedProtocols() {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return [...out.matchAll(/PROTOCOL (\S+)/g)].map((m) => m[1]);
    },
    /** Whether any application data reached it. */
    dataReceived: () => out.includes('DATA'),
    close() {
      child.kill();
    },
  };
}
