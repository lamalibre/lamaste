// The `code` a failure carries through the SDKs' connector is the one Node's own TLS client gives
// for the same condition (tls-client-helper-design.md, _Mapping to today's errors_). Each case
// runs through both clients over undici; the codes must match, except the one divergence the
// table documents. The cases must exercise every entry of NODE_ERROR_CODES: the table is what this
// test derived, nothing written beside it.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import https from 'node:https';
import net from 'node:net';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

import { NODE_ERROR_CODES, nodeCompatibleConnector } from '../dist/dispatcher.js';
import { locateTlsHelper } from '../dist/locate.js';
import { Pki, layout, listen } from './support.js';

const require = createRequire(import.meta.url);
const undici = require('undici');
const OPENSSL = process.env.LAMASTE_TLS_TEST_OPENSSL || 'openssl';

const { options: located } = layout();
const helper = await locateTlsHelper(located);
assert.equal(helper.status, 'verified', helper.detail);

const pki = new Pki();
const ca = pki.ca('root');
const client = pki.issue(ca, 'client', { eku: 'clientAuth' });
const good = pki.issue(ca, 'good', { san: 'IP:127.0.0.1' });
const strangerCa = pki.ca('stranger');

/** An intermediate CA issued by `root`, so a server can send a chain. */
function intermediate(root, name) {
  const run = (args) => execFileSync(OPENSSL, args, { cwd: pki.dir, stdio: 'ignore' });
  run(
    ['req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes'].concat([
      '-subj',
      `/CN=${name}`,
      '-keyout',
      `${name}.key`,
      '-out',
      `${name}.csr`,
    ]),
  );
  writeFileSync(
    pki.file(`${name}.ext`),
    'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n',
  );
  run(
    [
      'x509',
      '-req',
      '-in',
      `${name}.csr`,
      '-CA',
      `${root.name}.pem`,
      '-CAkey',
      `${root.name}.key`,
    ].concat(['-CAcreateserial', '-days', '30', '-extfile', `${name}.ext`, '-out', `${name}.pem`]),
  );
  return { cert: pki.read(`${name}.pem`), key: pki.read(`${name}.key`), name };
}
const strangerInter = intermediate(strangerCa, 'stranger-inter');
const chainLeaf = pki.issue(strangerInter, 'chain-leaf', { san: 'IP:127.0.0.1' });

function p12(password) {
  const file = pki.file(`client-${password}.p12`);
  writeFileSync(pki.file('client-p12.pem'), client.cert);
  writeFileSync(pki.file('client-p12.key'), client.key);
  execFileSync(
    OPENSSL,
    ['pkcs12', '-export', '-in', pki.file('client-p12.pem')].concat([
      '-inkey',
      pki.file('client-p12.key'),
      '-out',
      file,
      '-passout',
      `pass:${password}`,
    ]),
  );
  return readFileSync(file);
}

async function tlsServer(identity, extra = {}) {
  const server = https.createServer(
    { ...identity, requestCert: true, rejectUnauthorized: false, ...extra },
    (_, response) => response.end('ok'),
  );
  server.on('tlsClientError', () => {});
  await listen(server);
  return { port: server.address().port, close: () => server.close() };
}

async function tcpServer(onConnection) {
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    onConnection(socket);
  });
  await listen(server);
  return {
    port: server.address().port,
    close: () => {
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
}

const pem = { cert: client.cert, key: client.key };

/** Each failing case: the server, and the client's credentials (PEM by default). */
const CASES = [
  {
    name: 'an issuer the anchors do not hold, the certificate alone',
    serve: () =>
      tlsServer({
        cert: pki.issue(strangerCa, 'alone', { san: 'IP:127.0.0.1' }).cert,
        key: pki.read('alone.key'),
      }),
    divergence: { node: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' },
  },
  {
    name: 'an issuer the anchors do not hold, with its chain',
    serve: () => tlsServer({ cert: chainLeaf.cert + strangerInter.cert, key: chainLeaf.key }),
  },
  {
    name: 'a self-signed certificate that is not an anchor',
    serve: () => tlsServer(pki.installerIp('self-signed', '127.0.0.1')),
  },
  {
    name: 'a self-signed root in the chain',
    serve: () =>
      tlsServer({
        cert: chainLeaf.cert + strangerInter.cert + strangerCa.cert,
        key: chainLeaf.key,
      }),
  },
  {
    name: 'a certificate for another name',
    serve: () => tlsServer(pki.issue(ca, 'other-name', { san: 'DNS:other.example' })),
  },
  {
    name: 'an expired certificate',
    serve: () =>
      tlsServer(
        pki.issue(ca, 'expired', {
          san: 'IP:127.0.0.1',
          start: '20200101000000Z',
          end: '20210101000000Z',
        }),
      ),
  },
  {
    name: 'a certificate not yet valid',
    serve: () =>
      tlsServer(
        pki.issue(ca, 'future', {
          san: 'IP:127.0.0.1',
          start: '20400101000000Z',
          end: '20410101000000Z',
        }),
      ),
  },
  {
    name: 'a certificate for client authentication only',
    serve: () =>
      tlsServer(pki.issue(ca, 'client-only', { san: 'IP:127.0.0.1', eku: 'clientAuth' })),
  },
  {
    name: 'a server offering TLS 1.2 only',
    serve: () => tlsServer(good, { maxVersion: 'TLSv1.2' }),
  },
  {
    name: 'a refused connection',
    serve: async () => {
      const probe = await tcpServer(() => {});
      probe.close();
      return { port: probe.port, close: () => {} };
    },
  },
  {
    // Ended (FIN) once the ClientHello arrived; the socket stays open, so no reset follows.
    name: 'a connection ended before the handshake',
    serve: () => tcpServer((socket) => socket.once('data', () => socket.end())),
  },
  {
    // Reset (RST) once the ClientHello arrived.
    name: 'a connection reset before the handshake',
    serve: () => tcpServer((socket) => socket.once('data', () => socket.resetAndDestroy())),
  },
  {
    name: 'a server that never answers',
    serve: () => tcpServer(() => {}),
  },
  {
    name: 'a PEM key that is not the certificate’s',
    serve: () => tlsServer(good),
    credentials: { cert: client.cert, key: good.key },
  },
  {
    name: 'a P12 with a wrong password',
    serve: () => tlsServer(good),
    credentials: { pfx: p12('right'), passphrase: 'wrong' },
  },
  {
    name: 'a P12 that is not one',
    serve: () => tlsServer(good),
    credentials: { pfx: Buffer.from('not a PKCS#12 file at all'), passphrase: 'x' },
  },
];

async function failure(dispatcher, port) {
  try {
    const response = await undici.request(`https://127.0.0.1:${port}/`, { dispatcher });
    await response.body.dump();
  } catch (error) {
    return error;
  }
  assert.fail('the request succeeded');
}

const seen = new Set();

for (const testCase of CASES) {
  test(`the same code through both clients: ${testCase.name}`, async () => {
    const server = await testCase.serve();
    const credentials = testCase.credentials ?? pem;
    const identity = credentials.pfx
      ? { kind: 'p12', data: credentials.pfx, password: credentials.passphrase }
      : { kind: 'pem', certChain: credentials.cert, key: credentials.key };
    const node = new undici.Agent({
      connect: { ca: ca.cert, ...credentials, rejectUnauthorized: true, minVersion: 'TLSv1.3' },
    });
    const viaHelper = new undici.Agent({
      connect: nodeCompatibleConnector({ ca: ca.cert, identity, helper }),
    });
    try {
      const fromNode = await failure(node, server.port);
      const fromHelper = await failure(viaHelper, server.port);
      assert.ok(
        fromHelper.lamasteTlsCode,
        `the helper path failed outside the helper: ${fromHelper}`,
      );
      seen.add(
        fromHelper.lamasteTlsCode === 'connect'
          ? 'connect'
          : `${fromHelper.lamasteTlsCode}:${fromHelper.reason ?? ''}`,
      );
      if (testCase.divergence) {
        assert.equal(fromNode.code, testCase.divergence.node);
        assert.equal(fromHelper.code, NODE_ERROR_CODES['untrusted:unknown_issuer']);
      } else {
        assert.equal(fromHelper.code, fromNode.code, `${fromHelper.message} / ${fromNode.message}`);
      }
    } finally {
      await node.close();
      await viaHelper.close();
      server.close();
    }
  });
}

test('every entry of the table is a case above', () => {
  const keyed = new Set(
    [...seen].map((key) => (key in NODE_ERROR_CODES ? key : key.replace(/:$/, ''))),
  );
  for (const key of Object.keys(NODE_ERROR_CODES)) {
    assert.ok(keyed.has(key), `${key} is in NODE_ERROR_CODES but no case produced it`);
  }
  assert.ok(seen.has('connect'));
});
