'use strict';
// EC keys with explicit curve parameters (as LibreSSL writes them from `-newkey ec`; RFC 5480
// forbids the form in certificates) in an anchor or a server certificate.
//
// `node explicit-curve.cjs check` proves, on the Node that runs it, that Node's own client refuses
// every such chain and accepts the same chain with named curves, so the helper's refusal of them
// is no narrowing. CI runs it on every Node of the engines range, as the P12 verdicts. The chains
// are made with OpenSSL 3 or later (`LAMASTE_TLS_TEST_OPENSSL`, else the one on PATH) in a scratch
// directory, so no key is committed. `test/explicit-curve.test.js` uses the same chains against
// the helper.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');

/** Root and server certificate: named or explicit parameters for each. */
const CASES = [
  { name: 'named root, named server', root: false, leaf: false },
  { name: 'explicit root, explicit server', root: true, leaf: true },
  { name: 'explicit root, named server', root: true, leaf: false },
  { name: 'named root, explicit server', root: false, leaf: true },
];

const SERVER_NAME = 'panel.example.test';

function opensslPath() {
  const bin = process.env.LAMASTE_TLS_TEST_OPENSSL || 'openssl';
  const version = execFileSync(bin, ['version'], { encoding: 'utf8' }).trim();
  const major = Number((/^OpenSSL (\d+)\./.exec(version) || [])[1] || 0);
  if (major < 3) throw new Error(`${bin} is ${version}: OpenSSL 3 or later is needed`);
  return bin;
}

function ecKey(openssl, dir, name, explicit) {
  execFileSync(openssl, [
    'genpkey',
    '-algorithm',
    'EC',
    '-pkeyopt',
    'ec_paramgen_curve:P-256',
    '-pkeyopt',
    `ec_param_enc:${explicit ? 'explicit' : 'named_curve'}`,
    '-out',
    path.join(dir, `${name}.key`),
  ]);
}

/** One case's chain, as PEM: `{ rootCert, leafCert, leafKey }`. */
function makeChain(testCase, openssl = opensslPath()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lamaste-tls-explicit-'));
  try {
    const run = (args) =>
      execFileSync(openssl, args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    ecKey(openssl, dir, 'root', testCase.root);
    run([
      'req',
      '-x509',
      '-key',
      'root.key',
      '-subj',
      '/CN=root',
      '-days',
      '3650',
      '-sha256',
      '-addext',
      'basicConstraints=critical,CA:TRUE',
      '-addext',
      'keyUsage=critical,keyCertSign',
      '-out',
      'root.pem',
    ]);
    ecKey(openssl, dir, 'leaf', testCase.leaf);
    run(['req', '-new', '-key', 'leaf.key', '-subj', `/CN=${SERVER_NAME}`, '-out', 'leaf.csr']);
    fs.writeFileSync(
      path.join(dir, 'leaf.ext'),
      `basicConstraints=critical,CA:FALSE\nsubjectAltName=DNS:${SERVER_NAME}\n`,
    );
    run([
      'x509',
      '-req',
      '-in',
      'leaf.csr',
      '-CA',
      'root.pem',
      '-CAkey',
      'root.key',
      '-set_serial',
      '2',
      '-days',
      '3650',
      '-sha256',
      '-extfile',
      'leaf.ext',
      '-out',
      'leaf.pem',
    ]);
    const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
    return { rootCert: read('root.pem'), leafCert: read('leaf.pem'), leafKey: read('leaf.key') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Whether Node's client accepts the chain: `'ok'`, or the error's code and message. A refusal of
 * explicit parameters is the client's own chain verification
 * (`X509_V_ERR_EC_KEY_EXPLICIT_PARAMS`, whose reason `EXPLICIT_CLIENT_REFUSAL` matches); a
 * server that could not sign would end the handshake with an alert or a reset instead.
 */
function nodeVerdict(chain) {
  return new Promise((resolve) => {
    let server;
    try {
      server = tls.createServer({ key: chain.leafKey, cert: chain.leafCert }, (socket) => {
        socket.on('error', () => {});
        socket.end();
      });
    } catch (error) {
      resolve(`server: ${error.code || error.message}`);
      return;
    }
    server.listen(0, '127.0.0.1', () => {
      const client = tls.connect(
        {
          host: '127.0.0.1',
          port: server.address().port,
          ca: chain.rootCert,
          servername: SERVER_NAME,
        },
        () => {
          client.destroy();
          server.close();
          resolve('ok');
        },
      );
      client.on('error', (error) => {
        server.close();
        resolve(`${error.code}: ${error.message}`);
      });
    });
  });
}

const EXPLICIT_CLIENT_REFUSAL = /: Certificate public key has explicit ECC parameters$/;

module.exports = {
  CASES,
  EXPLICIT_CLIENT_REFUSAL,
  SERVER_NAME,
  makeChain,
  nodeVerdict,
  opensslPath,
};

if (require.main === module && process.argv[2] === 'check') {
  (async () => {
    const openssl = opensslPath();
    let failed = false;
    for (const testCase of CASES) {
      const verdict = await nodeVerdict(makeChain(testCase, openssl));
      const named = !testCase.root && !testCase.leaf;
      const pass = named ? verdict === 'ok' : EXPLICIT_CLIENT_REFUSAL.test(verdict);
      console.log(`${process.version} ${testCase.name}: ${verdict}${pass ? '' : ' (unexpected)'}`);
      if (!pass) failed = true;
    }
    if (failed) process.exit(1);
  })();
}
