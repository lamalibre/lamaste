// The config frame the client writes, and the trust store it names for `system: true`.

import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import test from 'node:test';

import {
  anchorsFromPem,
  curlSystemTrust,
  encodeFrame,
  frameTimeouts,
  resolveAddresses,
} from '../dist/frame.js';
import { Pki } from './support.js';

const pki = new Pki();
const a = pki.ca('a');
const b = pki.ca('b');
const der = (pem) => new X509Certificate(pem).raw.toString('base64');

const decode = (framed) => {
  assert.equal(framed.readUInt32BE(0), framed.length - 4);
  return JSON.parse(framed.subarray(4).toString('utf8'));
};

test('anchors: every CERTIFICATE block of every entry, as DER', () => {
  assert.deepEqual(anchorsFromPem(a.cert), [der(a.cert)]);
  assert.deepEqual(anchorsFromPem([a.cert, Buffer.from(b.cert)]), [der(a.cert), der(b.cert)]);
  assert.deepEqual(anchorsFromPem(`${a.cert}\n${b.cert}`), [der(a.cert), der(b.cert)]);
  const trusted = a.cert.replace(/CERTIFICATE/g, 'TRUSTED CERTIFICATE');
  assert.deepEqual(anchorsFromPem(trusted), [der(a.cert)]);
  assert.throws(() => anchorsFromPem('not a certificate'), TypeError);
  assert.throws(() => anchorsFromPem([a.cert, a.key]), TypeError);
});

test("system trust: curl's own files and the variables curl reads", () => {
  assert.deepEqual(curlSystemTrust({}, 'linux'), {
    files: ['/etc/ssl/certs/ca-certificates.crt'],
    dirs: ['/etc/ssl/certs'],
  });
  assert.deepEqual(curlSystemTrust({}, 'darwin'), { files: ['/etc/ssl/cert.pem'], dirs: [] });
  assert.deepEqual(
    curlSystemTrust({ CURL_CA_BUNDLE: '/c', SSL_CERT_FILE: '/s', SSL_CERT_DIR: '/d' }, 'linux'),
    { files: ['/c'], dirs: ['/d'] },
  );
  assert.deepEqual(curlSystemTrust({ SSL_CERT_FILE: '/s', SSL_CERT_DIR: '/d' }, 'darwin'), {
    files: ['/s'],
    dirs: ['/d'],
  });
  assert.deepEqual(curlSystemTrust({ CURL_CA_BUNDLE: '', SSL_CERT_DIR: '' }, 'linux'), {
    files: ['/etc/ssl/certs/ca-certificates.crt'],
    dirs: ['/etc/ssl/certs'],
  });
});

test('the frame: v1, the addresses, the identity, http/1.1 and the default deadlines', () => {
  const frame = decode(
    encodeFrame({
      addresses: ['127.0.0.1', '::1'],
      port: 9292,
      serverName: 'panel.example.com',
      trust: { anchors: a.cert, pinSha256: 'x'.repeat(44) },
      identity: { kind: 'p12', data: Buffer.from([1, 2, 3]), password: 'secret' },
    }),
  );
  assert.deepEqual(frame, {
    v: 1,
    connect: { addresses: ['127.0.0.1', '::1'], port: 9292 },
    serverName: 'panel.example.com',
    trust: { anchors: [der(a.cert)], pinSha256: 'x'.repeat(44) },
    identity: { kind: 'p12', data: 'AQID', password: 'secret' },
    alpn: ['http/1.1'],
    timeoutsMs: { connect: 10000, handshake: 10000 },
  });
  const none = decode(
    encodeFrame({
      addresses: ['10.0.0.1'],
      port: 443,
      serverName: '10.0.0.1',
      trust: { system: { files: ['/f'], dirs: [] } },
      alpn: [],
      timeouts: { connect: 1, handshake: 300000 },
    }),
  );
  assert.deepEqual(none.identity, { kind: 'none' });
  assert.deepEqual(none.trust, { system: { files: ['/f'], dirs: [] } });
  assert.deepEqual(none.alpn, []);
  assert.deepEqual(none.timeoutsMs, { connect: 1, handshake: 300000 });
});

test('deadlines outside 1 ms – 5 min are refused before anything runs', () => {
  for (const bad of [0, -1, 1.5, 300001, Number.NaN]) {
    assert.throws(() => frameTimeouts({ timeouts: { connect: bad } }), RangeError, String(bad));
    assert.throws(() => frameTimeouts({ timeouts: { handshake: bad } }), RangeError, String(bad));
  }
});

test('addresses: a literal as it is, brackets dropped, a name through the resolver', async () => {
  assert.deepEqual(await resolveAddresses('192.0.2.1'), ['192.0.2.1']);
  assert.deepEqual(await resolveAddresses('[::1]'), ['::1']);
  const local = await resolveAddresses('localhost');
  assert.ok(local.length >= 1 && local.length <= 8);
  assert.ok(
    local.every((address) => address === '127.0.0.1' || address === '::1'),
    local.join(),
  );
  await assert.rejects(
    resolveAddresses('nonexistent.invalid'),
    (error) => error.code === 'ENOTFOUND',
  );
});
