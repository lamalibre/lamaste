// P12s built here, DER by hand, for what `openssl pkcs12 -export` cannot write: PBES2 with each
// PRF, the bags in another order, several keys. The helper must accept what this Node accepts
// (never narrower) and, given a file, present the certificate that matches the first key.
import assert from 'node:assert/strict';
import {
  X509Certificate,
  createCipheriv,
  createPrivateKey,
  generateKeyPairSync,
  getHashes,
  pbkdf2Sync,
  randomBytes,
} from 'node:crypto';
import test from 'node:test';
import tls from 'node:tls';
import { Pki, frame, listen, runHelper } from './support.js';

const pki = new Pki();
const root = pki.ca('root');
const panel = pki.issue(root, 'panel', { san: 'DNS:panel.test' });
const clients = pki.ca('clients');
const agent = pki.issue(clients, 'agent', {});
const PASSWORD = 'p12 pässword';

// DER.
function tlv(tag, ...parts) {
  const body = Buffer.concat(parts);
  let length;
  if (body.length < 0x80) length = Buffer.from([body.length]);
  else {
    const bytes = [];
    for (let n = body.length; n > 0; n >>= 8) bytes.unshift(n & 0xff);
    length = Buffer.from([0x80 | bytes.length, ...bytes]);
  }
  return Buffer.concat([Buffer.from([tag]), length, body]);
}
const seq = (...parts) => tlv(0x30, ...parts);
const octets = (bytes) => tlv(0x04, bytes);
const explicit0 = (...parts) => tlv(0xa0, ...parts);
const NULL = Buffer.from([0x05, 0x00]);
function integer(n) {
  const bytes = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v % 256);
  if (bytes.length === 0 || bytes[0] & 0x80) bytes.unshift(0);
  return tlv(0x02, Buffer.from(bytes));
}
function oid(dotted) {
  const [a, b, ...rest] = dotted.split('.').map(Number);
  const out = [40 * a + b];
  for (const arc of rest) {
    const groups = [];
    let v = arc;
    do {
      groups.unshift(v & 0x7f);
      v = Math.floor(v / 128);
    } while (v > 0);
    out.push(...groups.map((g, i) => (i < groups.length - 1 ? g | 0x80 : g)));
  }
  return tlv(0x06, Buffer.from(out));
}

const PRFS = {
  sha1: '1.2.840.113549.2.7',
  sha224: '1.2.840.113549.2.8',
  sha256: '1.2.840.113549.2.9',
  sha384: '1.2.840.113549.2.10',
  sha512: '1.2.840.113549.2.11',
  'sha512-224': '1.2.840.113549.2.12',
  'sha512-256': '1.2.840.113549.2.13',
  'sha3-224': '2.16.840.1.101.3.4.2.13',
  'sha3-256': '2.16.840.1.101.3.4.2.14',
  'sha3-384': '2.16.840.1.101.3.4.2.15',
  'sha3-512': '2.16.840.1.101.3.4.2.16',
  md5: '1.2.840.113549.2.6',
  sm3: '1.2.156.10197.1.401.3.1',
};

/** A PKCS#8 key encrypted with PBES2: PBKDF2 with `prf`, AES-256-CBC. */
function shrouded(keyPem, prf) {
  const plain = createPrivateKey(keyPem).export({ type: 'pkcs8', format: 'der' });
  const salt = randomBytes(16);
  const iv = randomBytes(16);
  const iterations = 2048;
  const key = pbkdf2Sync(Buffer.from(PASSWORD, 'utf8'), salt, iterations, 32, prf);
  const cipher = createCipheriv('aes-256-cbc', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const algorithm = seq(
    oid('1.2.840.113549.1.5.13'),
    seq(
      seq(
        oid('1.2.840.113549.1.5.12'),
        seq(octets(salt), integer(iterations), seq(oid(PRFS[prf]), NULL)),
      ),
      seq(oid('2.16.840.1.101.3.4.1.42'), octets(iv)),
    ),
  );
  return seq(algorithm, octets(encrypted));
}
const keyBag = (keyPem, prf = 'sha256') =>
  seq(oid('1.2.840.113549.1.12.10.1.2'), explicit0(shrouded(keyPem, prf)));
const certBag = (pem) =>
  seq(
    oid('1.2.840.113549.1.12.10.1.3'),
    explicit0(seq(oid('1.2.840.113549.1.9.22.1'), explicit0(octets(new X509Certificate(pem).raw)))),
  );
const data = (bytes) => seq(oid('1.2.840.113549.1.7.1'), explicit0(octets(bytes)));
/** A PFX without a MAC; each argument is one SafeContents (a list of bags). */
const pfx = (...safeContents) =>
  seq(integer(3), data(seq(...safeContents.map((bags) => data(seq(...bags))))));

function nodeAccepts(p12) {
  try {
    tls.createSecureContext({ pfx: p12, passphrase: PASSWORD });
    return true;
  } catch {
    return false;
  }
}

/** Connects with the P12 to a server that requires a client certificate; resolves the outcome. */
async function present(p12) {
  let peer = null;
  const s = await listen(
    tls.createServer(
      {
        cert: panel.cert,
        key: panel.key,
        ca: clients.cert,
        requestCert: true,
        rejectUnauthorized: true,
      },
      (socket) => {
        peer = socket.getPeerCertificate().subject?.CN ?? null;
        socket.on('error', () => {});
        socket.end();
      },
    ),
  );
  const result = await runHelper(
    frame({
      port: s.address().port,
      serverName: 'panel.test',
      anchors: [root.cert],
      identity: { kind: 'p12', data: p12.toString('base64'), password: PASSWORD },
    }),
    { afterOk: () => {} },
  );
  return { status: result.status, peer };
}

const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
  type: 'pkcs8',
  format: 'pem',
});

test('PBES2 with each PRF: never narrower than this Node, and SHA-1/SHA-2 always accepted', async () => {
  const hashes = new Set(getHashes());
  for (const prf of Object.keys(PRFS)) {
    if (!hashes.has(prf)) continue; // This Node cannot make it.
    const p12 = pfx([keyBag(agent.key, prf)], [certBag(agent.cert)]);
    const node = nodeAccepts(p12);
    const { status, peer } = await present(p12);
    if (/^sha(1|224|256|384|512)/.test(prf)) assert.equal(node, true, `Node accepts ${prf}`);
    if (node) {
      assert.equal(status?.ok, true, `${prf}: ${JSON.stringify(status)}`);
      assert.equal(peer, 'agent', prf);
    }
  }
});

test('certificates before the key, and the chain in reverse: the certificate matching the key is presented', async () => {
  for (const p12 of [
    pfx([certBag(agent.cert)], [keyBag(agent.key)]),
    pfx([certBag(clients.cert), certBag(agent.cert), keyBag(agent.key)]),
    pfx([keyBag(agent.key)], [certBag(clients.cert)], [certBag(agent.cert)]),
  ]) {
    assert.equal(nodeAccepts(p12), true);
    const { status, peer } = await present(p12);
    assert.equal(status?.ok, true, JSON.stringify(status));
    assert.equal(peer, 'agent');
  }
});

test('several keys: the first one counts, as OpenSSL takes it', async () => {
  // The matching key first, another after it: accepted, the agent's certificate presented.
  const first = pfx([keyBag(agent.key), keyBag(other)], [certBag(agent.cert)]);
  assert.equal(nodeAccepts(first), true);
  const accepted = await present(first);
  assert.equal(accepted.status?.ok, true, JSON.stringify(accepted.status));
  assert.equal(accepted.peer, 'agent');

  // Another key first: no certificate matches it, so neither Node nor the helper uses the file.
  const second = pfx([keyBag(other), keyBag(agent.key)], [certBag(agent.cert)]);
  assert.equal(nodeAccepts(second), false);
  const refused = await present(second);
  assert.deepEqual(refused.status, { v: 1, ok: false, code: 'identity', reason: 'key_mismatch' });
  assert.equal(refused.peer, null);
});
