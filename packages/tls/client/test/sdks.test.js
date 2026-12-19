// The tickets and identity SDKs' dispatchers as installed: each SDK, @lamalibre/lamaste-tls and
// undici copied into a scratch node_modules with the platform package verified, missing (absent)
// or tampered (refused), and called from a child process as the SDKs document it — `ca` = the
// panel's own certificate for a panel at its IP, `ca` = tls.rootCertificates for one at its domain
// (tls-client-helper-design.md, test 3: the SDKs' dispatchers; _Which transport a call uses_).
//
// Each child runs with the real home: the SDKs take no locate options, so the private copy goes
// where an installed SDK puts it.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { cpSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { HELPER, PLATFORM, Pki, listen, scratch } from './support.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '../../../..');
const OPENSSL = process.env.LAMASTE_TLS_TEST_OPENSSL || 'openssl';
const SDKS = [
  {
    dir: 'packages/sdks/tickets',
    name: '@lamalibre/lamaste-tickets',
    create: 'createTicketDispatcher',
  },
  {
    dir: 'packages/sdks/identity',
    name: '@lamalibre/lamaste-identity',
    create: 'createIdentityDispatcher',
  },
];

/** A scratch install of `sdk` with the helper `verified`, `absent` or `refused`. */
function install(sdk, helper) {
  const root = realpathSync(scratch());
  const scope = path.join(root, 'node_modules', '@lamalibre');
  mkdirSync(scope, { recursive: true });
  const copy = (from, to, files) => {
    mkdirSync(to, { recursive: true });
    for (const file of files)
      cpSync(path.join(from, file), path.join(to, file), { recursive: true });
  };
  copy(path.join(REPO, sdk.dir), path.join(scope, sdk.name.slice('@lamalibre/'.length)), [
    'package.json',
    'dist',
  ]);
  const client = path.join(REPO, 'packages/tls/client');
  copy(client, path.join(scope, 'lamaste-tls'), ['package.json', 'dist', 'digests.json']);
  symlinkSync(
    realpathSync(path.join(REPO, 'node_modules/undici')),
    path.join(root, 'node_modules/undici'),
  );
  if (helper !== 'absent') {
    const platform = path.join(scope, `lamaste-tls-${PLATFORM}`);
    copy(path.join(REPO, 'packages/tls/platforms', PLATFORM), platform, ['package.json']);
    mkdirSync(path.join(platform, 'bin'));
    const bytes = readFileSync(HELPER);
    writeFileSync(
      path.join(platform, 'bin', 'lamaste-tls'),
      helper === 'refused' ? Buffer.concat([bytes, Buffer.from([0])]) : bytes,
      { mode: 0o755 },
    );
  }
  return {
    root,
    entry: path.join(scope, sdk.name.slice('@lamalibre/'.length), 'dist', 'index.js'),
  };
}

/**
 * Runs `create(options)` and one request in a child, as an installed SDK runs. `options` is
 * JSON, except `ca: 'tls.rootCertificates'` and `extraCa`, added to the public roots.
 */
async function call({ root, entry }, create, options, port) {
  const script = `
    import tls from 'node:tls';
    import { createRequire } from 'node:module';
    const { ${create} } = await import(${JSON.stringify(entry)});
    const { request } = createRequire(${JSON.stringify(path.join(root, 'package.json'))})('undici');
    const options = ${JSON.stringify(options)};
    if (options.ca === 'tls.rootCertificates') options.ca = [...tls.rootCertificates, ...(options.extraCa ?? [])];
    delete options.extraCa;
    let dispatcher;
    const out = {};
    try {
      dispatcher = await ${create}(options);
      out.client = dispatcher.lamasteTlsClient;
      out.absent = dispatcher.lamasteTlsAbsent;
      const response = await request('https://127.0.0.1:${port}/', { dispatcher });
      out.status = response.statusCode;
      await response.body.dump();
    } catch (error) {
      out.error = { code: error.code ?? null, lamasteTlsCode: error.lamasteTlsCode ?? null, reason: error.reason ?? null, message: error.message };
    } finally {
      await dispatcher?.close();
    }
    process.stdout.write(JSON.stringify(out));
  `;
  // Asynchronously: the panel stand-ins answer from this process's event loop.
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--input-type=module', '-e', script],
    {
      encoding: 'utf8',
    },
  );
  return JSON.parse(stdout);
}

const pki = new Pki();
const ca = pki.ca('root');
const panel = pki.installerIp('ip-panel', '127.0.0.1');
// A panel at its domain sends its chain, as Let's Encrypt's do.
execFileSync(
  OPENSSL,
  [
    'req',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:P-256',
    '-nodes',
    '-subj',
    '/CN=inter',
  ].concat(['-keyout', 'inter.key', '-out', 'inter.csr']),
  { cwd: pki.dir, stdio: 'ignore' },
);
writeFileSync(
  pki.file('inter.ext'),
  'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n',
);
execFileSync(
  OPENSSL,
  [
    'x509',
    '-req',
    '-in',
    'inter.csr',
    '-CA',
    'root.pem',
    '-CAkey',
    'root.key',
    '-CAcreateserial',
  ].concat(['-days', '30', '-extfile', 'inter.ext', '-out', 'inter.pem']),
  { cwd: pki.dir, stdio: 'ignore' },
);
const inter = { cert: pki.read('inter.pem'), key: pki.read('inter.key'), name: 'inter' };
const domainLeaf = pki.issue(inter, 'domain-panel', { san: 'IP:127.0.0.1' });
const domainPanel = { cert: domainLeaf.cert + inter.cert, key: domainLeaf.key };
const client = pki.issue(ca, 'client', { eku: 'clientAuth' });
writeFileSync(pki.file('client.p12.pem'), client.cert);
writeFileSync(pki.file('client.p12.key'), client.key);
execFileSync(
  OPENSSL,
  ['pkcs12', '-export', '-in', pki.file('client.p12.pem')].concat([
    '-inkey',
    pki.file('client.p12.key'),
    '-out',
    pki.file('client.p12'),
    '-passout',
    'pass:pw',
  ]),
);

const pemCerts = { certPath: pki.file('client.pem'), keyPath: pki.file('client.key') };
const p12Certs = { p12Path: pki.file('client.p12'), p12Password: 'pw' };

/** A panel stand-in presenting `identity`; records the client certificates that reached it. */
async function panelServer(identity) {
  const seen = [];
  const connections = [];
  const server = https.createServer(
    { ...identity, requestCert: true, rejectUnauthorized: false },
    (request, response) => {
      seen.push(request.socket.getPeerCertificate()?.subject?.CN ?? null);
      response.end('{}');
    },
  );
  server.on('secureConnection', (socket) => connections.push(socket));
  server.on('tlsClientError', () => {});
  await listen(server);
  return { port: server.address().port, seen, connections, close: () => server.close() };
}

for (const sdk of SDKS) {
  test(`${sdk.name}: the helper verified — both documented ca forms, PEM and P12, through the helper`, async () => {
    const entry = install(sdk, 'verified');
    const ipPanel = await panelServer(panel);
    const atDomain = await panelServer(domainPanel);
    try {
      for (const certs of [pemCerts, p12Certs]) {
        for (const tlsClient of [undefined, 'helper']) {
          const options = { certs, ca: panel.cert, ...(tlsClient ? { tlsClient } : {}) };
          const result = await call(entry, sdk.create, options, ipPanel.port);
          assert.deepEqual(result, { client: 'helper', absent: null, status: 200 });
        }
      }
      assert.deepEqual(ipPanel.seen, ['client', 'client', 'client', 'client']);

      // The documented domain call: the public roots, here with the test CA beside them (the
      // whole set fits the anchor budget); with the public roots alone, refused, as Node refuses.
      const withRoots = await call(
        entry,
        sdk.create,
        { certs: pemCerts, ca: 'tls.rootCertificates', extraCa: [ca.cert] },
        atDomain.port,
      );
      assert.deepEqual(withRoots, { client: 'helper', absent: null, status: 200 });
      // Node's code for a server sending its chain (node-errors.test.js has the case).
      const rootsAlone = await call(
        entry,
        sdk.create,
        { certs: pemCerts, ca: 'tls.rootCertificates' },
        atDomain.port,
      );
      assert.deepEqual(
        [rootsAlone.error.code, rootsAlone.error.lamasteTlsCode, rootsAlone.error.reason],
        ['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'untrusted', 'unknown_issuer'],
      );
      assert.deepEqual(atDomain.seen, ['client'], 'the refused connection showed nothing');
    } finally {
      ipPanel.close();
      atDomain.close();
    }
  });

  test(`${sdk.name}: the helper absent — 'auto' takes Node's client and says why, 'helper' throws`, async () => {
    const entry = install(sdk, 'absent');
    const ipPanel = await panelServer(panel);
    try {
      for (const certs of [pemCerts, p12Certs]) {
        const auto = await call(entry, sdk.create, { certs, ca: panel.cert }, ipPanel.port);
        assert.equal(auto.client, 'node');
        assert.equal(auto.absent.reason, 'package');
        assert.equal(auto.status, 200);
      }
      const required = await call(
        entry,
        sdk.create,
        { certs: pemCerts, ca: panel.cert, tlsClient: 'helper' },
        ipPanel.port,
      );
      assert.deepEqual(
        [required.error.code, required.error.lamasteTlsCode, required.error.reason],
        ['ERR_LAMASTE_TLS', 'absent', 'package'],
      );
      assert.deepEqual(ipPanel.seen, ['client', 'client']);
    } finally {
      ipPanel.close();
    }
  });

  test(`${sdk.name}: the helper refused — both modes throw, and nothing connects`, async () => {
    const entry = install(sdk, 'refused');
    const server = await panelServer(panel);
    try {
      for (const tlsClient of [undefined, 'helper']) {
        const result = await call(
          entry,
          sdk.create,
          { certs: pemCerts, ca: panel.cert, ...(tlsClient ? { tlsClient } : {}) },
          server.port,
        );
        assert.deepEqual(
          [result.error.code, result.error.lamasteTlsCode, result.error.reason],
          ['ERR_LAMASTE_TLS', 'refused', 'digest'],
        );
      }
      assert.deepEqual(server.seen, []);
      assert.equal(server.connections.length, 0);
    } finally {
      server.close();
    }
  });

  test(`${sdk.name}: an unknown tlsClient is a caller's mistake`, async () => {
    const entry = install(sdk, 'verified');
    const result = await call(
      entry,
      sdk.create,
      { certs: pemCerts, ca: panel.cert, tlsClient: 'curl' },
      1,
    );
    assert.match(result.error.message, /tlsClient must be 'auto' or 'helper'/);
  });
}
