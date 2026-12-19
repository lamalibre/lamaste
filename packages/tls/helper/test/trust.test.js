// `system` trust: exactly the files and hashed directories Node passes (curl's), nothing else.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import tls from 'node:tls';
import { Pki, frame, runHelper, scratch } from './support.js';

const pki = new Pki();
const root = pki.ca('root');
const other = pki.ca('other');
const panel = pki.issue(root, 'panel', { san: 'DNS:panel.test' });
const dir = scratch();

function listen() {
  return new Promise((resolve) => {
    const s = tls.createServer({ cert: panel.cert, key: panel.key }, (socket) => {
      socket.on('error', () => {});
      socket.end();
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}

async function connectWith(system) {
  const s = await listen();
  const result = await runHelper(
    frame({ port: s.address().port, serverName: 'panel.test', system }),
    { afterOk: () => {} },
  );
  s.close();
  return result.status;
}

const bundle = path.join(dir, 'bundle.pem');
writeFileSync(bundle, `${other.cert}\n# a comment between blocks\n${root.cert}`);
const otherOnly = path.join(dir, 'other.pem');
writeFileSync(otherOnly, other.cert);
const hashed = path.join(dir, 'certs');
mkdirSync(hashed);
const hash = execFileSync('openssl', ['x509', '-hash', '-noout'], { input: root.cert })
  .toString()
  .trim();

test('a bundle file holding the anchor', async () => {
  assert.equal((await connectWith({ files: [bundle] })).ok, true);
});

test('a bundle without it: untrusted', async () => {
  assert.deepEqual(await connectWith({ files: [otherOnly] }), {
    v: 1,
    ok: false,
    code: 'untrusted',
    reason: 'unknown_issuer',
  });
});

test('a hashed directory: only names OpenSSL would look up count', async () => {
  writeFileSync(path.join(hashed, 'root.pem'), root.cert);
  assert.equal((await connectWith({ files: [otherOnly], dirs: [hashed] })).code, 'untrusted');
  writeFileSync(path.join(hashed, `${hash}.0`), root.cert);
  assert.equal((await connectWith({ files: [otherOnly], dirs: [hashed] })).ok, true);
});

test('a missing directory is ignored, as by OpenSSL', async () => {
  assert.equal((await connectWith({ files: [bundle], dirs: [path.join(dir, 'none')] })).ok, true);
});

test('an unreadable file is config/trust_file', async () => {
  assert.deepEqual(await connectWith({ files: [path.join(dir, 'missing.pem')] }), {
    v: 1,
    ok: false,
    code: 'config',
    reason: 'trust_file',
  });
});

test('no certificate at all is config/trust_empty', async () => {
  const empty = path.join(dir, 'empty.pem');
  writeFileSync(empty, '');
  assert.deepEqual(await connectWith({ files: [empty] }), {
    v: 1,
    ok: false,
    code: 'config',
    reason: 'trust_empty',
  });
});

test('the environment is not read: SSL_CERT_FILE does not widen trust', async () => {
  const s = await listen();
  const result = await runHelper(
    frame({ port: s.address().port, serverName: 'panel.test', system: { files: [otherOnly] } }),
    {
      afterOk: () => {},
      env: { SSL_CERT_FILE: bundle, SSL_CERT_DIR: hashed, CURL_CA_BUNDLE: bundle },
    },
  );
  s.close();
  assert.equal(result.status.code, 'untrusted');
});
