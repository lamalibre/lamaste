// Shared by the helper's Node tests: the binary, certificates made with OpenSSL, the config
// frame, running the helper, and the curl probe's listener with its trace.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, createPublicKey, randomBytes, X509Certificate } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach } from 'node:test';
import { fileURLToPath } from 'node:url';
// The probe's listener and trace reader, as the curl probe uses them (built core).
import { LISTENER, readProbeTrace } from '../../../core/lib/dist/curl-probe.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The helper under test: `LAMASTE_TLS_HELPER`, else the crate's release build. */
// Absolute: the helper is spawned with `/` as its working directory.
export const HELPER = path.resolve(
  process.env.LAMASTE_TLS_HELPER ?? path.join(here, '..', 'target', 'release', 'lamaste-tls'),
);

// Everything a test opens (servers, their connections, listener processes) is torn down after
// it, whether it passed or failed: one left open would keep the test file from ever ending.
const openResources = new Set();
afterEach(async () => {
  const closers = [...openResources];
  openResources.clear();
  await Promise.all(closers.map((close) => close()));
});

/** Listens on an ephemeral loopback port; the server and its connections close after the test. */
export async function listen(server, host = '127.0.0.1') {
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  openResources.add(
    () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  );
  return server;
}
assert.ok(
  existsSync(HELPER),
  `no helper at ${HELPER}: build it (cargo build --release --locked) or set LAMASTE_TLS_HELPER`,
);

const scratchRoot = mkdtempSync(path.join(tmpdir(), 'lamaste-tls-test-'));
process.on('exit', () => rmSync(scratchRoot, { recursive: true, force: true }));
let scratchCount = 0;

/** A scratch directory, removed with the others when the process exits. */
export function scratch() {
  const dir = path.join(scratchRoot, String(++scratchCount));
  mkdirSync(dir, { mode: 0o700 });
  return dir;
}

/**
 * The OpenSSL the tests make their certificates with: `LAMASTE_TLS_TEST_OPENSSL`, else the one on
 * PATH. It must be OpenSSL 3 or later, or the cases would test the tool's quirks instead of what
 * they name, each refused by the helper and by Node alike:
 * - OpenSSL 1.1.1 (the macOS Intel runner's `/usr/local/bin/openssl`) writes basicConstraints
 *   twice on a root made with `req -x509 -addext basicConstraints=…`, as its configuration
 *   already adds the extension (`row_3_a_root_with_a_duplicated_extension_is_untrusted`);
 * - LibreSSL (macOS's `/usr/bin/openssl`) writes EC keys and certificates with explicit curve
 *   parameters, which RFC 5480 forbids (`test/explicit-curve.test.js`).
 */
export const OPENSSL = process.env.LAMASTE_TLS_TEST_OPENSSL || 'openssl';
const opensslVersion = execFileSync(OPENSSL, ['version'], { encoding: 'utf8' }).trim();
assert.ok(
  Number(/^OpenSSL (\d+)\./.exec(opensslVersion)?.[1] ?? 0) >= 3,
  `${OPENSSL} is ${opensslVersion}: the tests need OpenSSL 3 or later (set LAMASTE_TLS_TEST_OPENSSL)`,
);

function openssl(args, cwd) {
  return execFileSync(OPENSSL, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
}

/** Certificates for the tests, made with `OPENSSL`. */
export class Pki {
  constructor() {
    this.dir = scratch();
    this.serial = 1;
  }

  file(name) {
    return path.join(this.dir, name);
  }

  read(name) {
    return readFileSync(this.file(name), 'utf8');
  }

  /** A self-signed CA. */
  ca(name) {
    openssl(
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:P-256',
        '-nodes',
        '-days',
        '3650',
        '-subj',
        `/CN=${name}`,
        '-keyout',
        `${name}.key`,
        '-out',
        `${name}.pem`,
        '-addext',
        'basicConstraints=critical,CA:TRUE',
        '-addext',
        'keyUsage=critical,keyCertSign',
      ],
      this.dir,
    );
    return { cert: this.read(`${name}.pem`), key: this.read(`${name}.key`), name };
  }

  /**
   * A certificate issued by `ca` (`openssl ca`, so that the validity can lie in the past).
   * `san` is an OpenSSL subjectAltName value.
   */
  issue(ca, name, { san, start = null, end = null, eku = null } = {}) {
    const ext = [`[e]`, `basicConstraints=critical,CA:FALSE`];
    if (san) ext.push(`subjectAltName=${san}`);
    if (eku) ext.push(`extendedKeyUsage=${eku}`);
    writeFileSync(this.file(`${name}.ext`), `${ext.join('\n')}\n`);
    writeFileSync(
      this.file(`${name}.cnf`),
      [
        '[ca]',
        'default_ca=d',
        '[d]',
        `database=${name}.index`,
        'new_certs_dir=.',
        `serial=${name}.serial`,
        'default_md=sha256',
        'policy=p',
        'unique_subject=no',
        '[p]',
        'commonName=supplied',
        '',
      ].join('\n'),
    );
    writeFileSync(this.file(`${name}.index`), '');
    writeFileSync(this.file(`${name}.serial`), `${String(this.serial++).padStart(2, '0')}\n`);
    openssl(
      [
        'req',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:P-256',
        '-nodes',
        '-subj',
        `/CN=${name}`,
        '-keyout',
        `${name}.key`,
        '-out',
        `${name}.csr`,
      ],
      this.dir,
    );
    const validity = start && end ? ['-startdate', start, '-enddate', end] : ['-days', '3650'];
    openssl(
      [
        'ca',
        '-batch',
        '-notext',
        '-config',
        `${name}.cnf`,
        '-cert',
        `${ca.name}.pem`,
        '-keyfile',
        `${ca.name}.key`,
        '-in',
        `${name}.csr`,
        '-out',
        `${name}.pem`,
        '-extfile',
        `${name}.ext`,
        '-extensions',
        'e',
        ...validity,
      ],
      this.dir,
    );
    return { cert: this.read(`${name}.pem`), key: this.read(`${name}.key`), name };
  }

  /** Exactly as create-lamaste makes the IP panel's certificate (`tasks/nginx.js`): `CA:TRUE`. */
  installerIp(name, ip) {
    openssl(
      [
        'req',
        '-x509',
        '-nodes',
        '-days',
        '3650',
        '-newkey',
        'rsa:2048',
        '-subj',
        `/CN=${ip}/O=Lamaste`,
        '-addext',
        `subjectAltName=IP:${ip}`,
        '-keyout',
        `${name}.key`,
        '-out',
        `${name}.pem`,
      ],
      this.dir,
    );
    return { cert: this.read(`${name}.pem`), key: this.read(`${name}.key`), name };
  }
}

/** DER of a PEM certificate, base64. */
export function derBase64(pem) {
  return new X509Certificate(pem).raw.toString('base64');
}

/** The SPKI SHA-256 of a certificate, base64, as agents pin it. */
export function pinOf(pem) {
  const spki = createPublicKey(pem).export({ type: 'spki', format: 'der' });
  return createHash('sha256').update(spki).digest('base64');
}

/** A config frame. */
export function frame({
  port,
  serverName = '127.0.0.1',
  anchors,
  system,
  pin,
  identity = { kind: 'none' },
  addresses = ['127.0.0.1'],
  alpn = ['http/1.1'],
  timeouts = { connect: 5000, handshake: 5000 },
}) {
  const trust = system ? { system } : { anchors: anchors.map(derBase64) };
  if (pin) trust.pinSha256 = pin;
  return {
    v: 1,
    connect: { addresses, port },
    serverName,
    trust,
    identity,
    alpn,
    timeoutsMs: timeouts,
  };
}

/**
 * Runs `lamaste-tls connect` with `config` (an object, or raw bytes for the frame). Resolves with
 * the status frame, the exit code, what came on stdout after the status, and stderr.
 * `afterOk(child)` decides what to do with stdin once `ok` arrives (default: end it).
 */
export function runHelper(
  config,
  { afterOk = (child) => child.stdin.end(), timeoutMs = 20000, env = {} } = {},
) {
  return new Promise((resolve, reject) => {
    const child = spawn(HELPER, ['connect'], { env, cwd: '/', stdio: ['pipe', 'pipe', 'pipe'] });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    let stdout = Buffer.alloc(0);
    let stderr = '';
    let status = null;
    child.stdout.on('data', (chunk) => {
      stdout = Buffer.concat([stdout, chunk]);
      if (status === null && stdout.length >= 4) {
        const length = stdout.readUInt32BE(0);
        if (stdout.length >= 4 + length) {
          status = JSON.parse(stdout.subarray(4, 4 + length).toString('utf8'));
          stdout = stdout.subarray(4 + length);
          if (status.ok) afterOk(child);
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ status, code, signal, stdout, stderr });
    });
    const body = Buffer.isBuffer(config) ? config : Buffer.from(JSON.stringify(config));
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(body.length);
    child.stdin.write(Buffer.concat([prefix, body]));
    if (Buffer.isBuffer(config) && config.endInput) child.stdin.end();
  });
}

/**
 * Starts the curl probe's listener with `cert`/`key` at one protocol. Resolves with its port and
 * a `finish()` that closes it and reads its trace.
 */
export async function startListener({ cert, key }, protocol = 'TLSv1.3') {
  const dir = scratch();
  const nonce = randomBytes(16).toString('hex');
  const tracePath = path.join(dir, 'trace.txt');
  const traceFd = openSync(tracePath, 'wx', 0o600);
  const listener = spawn(process.execPath, ['-e', LISTENER], { stdio: ['pipe', 'pipe', traceFd] });
  closeSync(traceFd);
  const exited = new Promise((resolve) => listener.on('exit', (code) => resolve(code)));
  openResources.add(async () => {
    if (listener.exitCode === null && listener.signalCode === null) {
      listener.kill('SIGKILL');
      await exited;
    }
  });
  listener.stdin.write(`${JSON.stringify({ cert, key, nonce, protocol })}\n`);
  const port = await new Promise((resolve, reject) => {
    let out = '';
    listener.stdout.on('data', (chunk) => {
      out += chunk;
      const match = /PORT (\d+)\n/.exec(out);
      if (match) resolve(Number(match[1]));
      if (out.startsWith('ERROR')) reject(new Error(out));
    });
    listener.on('exit', () => reject(new Error(`listener exited: ${out}`)));
  });
  return {
    port,
    async finish() {
      listener.stdin.end();
      const code = await exited;
      assert.equal(code, 0, 'the listener saw every connection end');
      return readProbeTrace(readFileSync(tracePath, 'utf8'), nonce);
    },
  };
}
