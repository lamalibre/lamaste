// macOS keychain identities: the certificate comes from the keychain and the key signs there,
// imported non-extractable (`-x`) as create-lamaste-agent imports an agent's.
//
// It adds a throw-away keychain to the user's search list for the run (restored after), so it
// runs only where asked: LAMASTE_TLS_KEYCHAIN_TEST=1, as CI sets on its disposable macOS runners.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import tls from 'node:tls';
import { OPENSSL, Pki, frame, listen, runHelper, scratch } from './support.js';

const enabled = process.platform === 'darwin' && process.env.LAMASTE_TLS_KEYCHAIN_TEST === '1';

test(
  'a keychain identity signs the handshake; a missing or ambiguous label is identity',
  { skip: !enabled && 'macOS with LAMASTE_TLS_KEYCHAIN_TEST=1 only' },
  async (t) => {
    const pki = new Pki();
    const root = pki.ca('root');
    const panel = pki.issue(root, 'panel', { san: 'DNS:panel.test' });
    const clients = pki.ca('clients');
    pki.issue(clients, 'agent', {});
    const label = `Lamaste TLS Test (${randomBytes(4).toString('hex')})`;
    const dir = scratch();
    const keychain = path.join(dir, 'test.keychain-db');
    const keychainPassword = randomBytes(16).toString('hex');
    const p12Password = randomBytes(16).toString('hex');
    const p12 = path.join(dir, 'agent.p12');
    const security = (...args) =>
      execFileSync('security', args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();

    execFileSync(OPENSSL, [
      'pkcs12',
      '-export',
      '-keypbe',
      'PBE-SHA1-3DES',
      '-certpbe',
      'PBE-SHA1-3DES',
      '-macalg',
      'sha1',
      '-in',
      pki.file('agent.pem'),
      '-inkey',
      pki.file('agent.key'),
      '-name',
      label,
      '-out',
      p12,
      '-passout',
      `pass:${p12Password}`,
    ]);
    const original = security('list-keychains', '-d', 'user')
      .split('\n')
      .map((l) => l.trim().replace(/^"|"$/g, ''))
      .filter(Boolean);
    security('create-keychain', '-p', keychainPassword, keychain);
    t.after(() => {
      security('list-keychains', '-d', 'user', '-s', ...original);
      security('delete-keychain', keychain);
    });
    security('set-keychain-settings', keychain);
    security('unlock-keychain', '-p', keychainPassword, keychain);
    security('list-keychains', '-d', 'user', '-s', keychain, ...original);
    security('import', p12, '-k', keychain, '-x', '-A', '-P', p12Password);
    security(
      'set-key-partition-list',
      '-S',
      'apple-tool:,apple:,unsigned:',
      '-s',
      '-k',
      keychainPassword,
      keychain,
    );

    let peer = null;
    const server = await listen(
      tls.createServer(
        {
          cert: panel.cert,
          key: panel.key,
          ca: clients.cert,
          requestCert: true,
          rejectUnauthorized: true,
        },
        (socket) => {
          peer = socket.getPeerCertificate().subject?.CN;
          socket.on('error', () => {});
          socket.end();
        },
      ),
    );
    const port = server.address().port;

    const ok = await runHelper(
      frame({
        port,
        serverName: 'panel.test',
        anchors: [root.cert],
        identity: { kind: 'keychain', label },
      }),
      { afterOk: () => {} },
    );
    assert.equal(ok.status?.ok, true, JSON.stringify(ok.status));
    assert.equal(peer, 'agent');

    // The label is the name the P12 carried (the private key's label), matched exactly: not a
    // longer one, not a prefix, not the certificate's own label (its subject, `agent`).
    for (const other of [`${label} missing`, 'Lamaste TLS Test', 'agent']) {
      const missing = await runHelper(
        frame({
          port,
          serverName: 'panel.test',
          anchors: [root.cert],
          identity: { kind: 'keychain', label: other },
        }),
      );
      assert.deepEqual(
        missing.status,
        { v: 1, ok: false, code: 'identity', reason: 'keychain_not_found' },
        other,
      );
    }

    const attempt = (name) =>
      runHelper(
        frame({
          port,
          serverName: 'panel.test',
          anchors: [root.cert],
          identity: { kind: 'keychain', label: name },
        }),
      );
    const ambiguous = { v: 1, ok: false, code: 'identity', reason: 'keychain_ambiguous' };

    // Two identities, each its own key, under one label: neither is picked.
    const twice = `${label} twice`;
    for (const name of ['first', 'second']) {
      pki.issue(clients, name, {});
      const file = path.join(dir, `${name}.p12`);
      exportP12(pki.file(`${name}.pem`), pki.file(`${name}.key`), twice, file, p12Password);
      security('import', file, '-k', keychain, '-x', '-A', '-P', p12Password);
    }
    assert.deepEqual((await attempt(twice)).status, ambiguous);

    // One key with a second certificate (a renewal kept beside the old one): the label now names
    // two identities.
    execFileSync(
      OPENSSL,
      [
        'x509',
        '-req',
        '-in',
        'agent.csr',
        '-CA',
        'clients.pem',
        '-CAkey',
        'clients.key',
        '-set_serial',
        '99',
        '-days',
        '30',
        '-sha256',
        '-out',
        'agent-renewed.pem',
      ],
      { cwd: pki.dir, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    security('import', pki.file('agent-renewed.pem'), '-k', keychain);
    assert.deepEqual((await attempt(label)).status, ambiguous);
  },
);

function exportP12(cert, key, name, out, password) {
  execFileSync(OPENSSL, [
    'pkcs12',
    '-export',
    '-keypbe',
    'PBE-SHA1-3DES',
    '-certpbe',
    'PBE-SHA1-3DES',
    '-macalg',
    'sha1',
    '-in',
    cert,
    '-inkey',
    key,
    '-name',
    name,
    '-out',
    out,
    '-passout',
    `pass:${password}`,
  ]);
}

test(
  'a P12 macOS writes (security export): the helper accepts it exactly when Node does',
  { skip: !enabled && 'macOS with LAMASTE_TLS_KEYCHAIN_TEST=1 only' },
  async (t) => {
    const pki = new Pki();
    const root = pki.ca('root');
    pki.issue(root, 'agent', {});
    const dir = scratch();
    const keychain = path.join(dir, 'export.keychain-db');
    const keychainPassword = randomBytes(16).toString('hex');
    const password = randomBytes(16).toString('hex');
    const imported = path.join(dir, 'in.p12');
    const exported = path.join(dir, 'out.p12');
    const security = (...args) =>
      execFileSync('security', args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
    execFileSync(OPENSSL, [
      'pkcs12',
      '-export',
      '-keypbe',
      'PBE-SHA1-3DES',
      '-certpbe',
      'PBE-SHA1-3DES',
      '-macalg',
      'sha1',
      '-in',
      pki.file('agent.pem'),
      '-inkey',
      pki.file('agent.key'),
      '-name',
      'export test',
      '-out',
      imported,
      '-passout',
      `pass:${password}`,
    ]);
    security('create-keychain', '-p', keychainPassword, keychain);
    t.after(() => security('delete-keychain', keychain));
    security('set-keychain-settings', keychain);
    security('unlock-keychain', '-p', keychainPassword, keychain);
    // Extractable this time (no -x), so that it can be exported again.
    security('import', imported, '-k', keychain, '-A', '-P', password);
    security(
      'export',
      '-k',
      keychain,
      '-t',
      'identities',
      '-f',
      'pkcs12',
      '-P',
      password,
      '-o',
      exported,
    );

    const pfx = readFileSync(exported);
    let nodeAccepts = true;
    try {
      tls.createSecureContext({ pfx, passphrase: password });
    } catch {
      nodeAccepts = false;
    }
    const port = await closedPort();
    const result = await runHelper(
      frame({
        port,
        anchors: [root.cert],
        identity: { kind: 'p12', data: pfx.toString('base64'), password },
      }),
    );
    assert.equal(
      result.status?.code,
      nodeAccepts ? 'connect' : 'identity',
      JSON.stringify(result.status),
    );
  },
);

async function closedPort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
}
