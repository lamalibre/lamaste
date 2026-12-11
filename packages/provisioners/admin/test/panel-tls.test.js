/**
 * create-lamaste-admin verifies the panel before anything is sent: a panel's
 * domain by its CA, a panel's IP address by its own certificate, fetched
 * through its key pin, as the only CA — inside the TLS handshake, never `-k`;
 * and run by hand it reads the key the panel presents, for the operator to
 * compare with `lamaste-server panel-pin`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execa } from 'execa';

import { CurlTlsRefusedError, curlClientCertificateRefusal } from '@lamalibre/lamaste';
import { fetchPanelKeyPin, normalizePin, panelNeedsPin, panelTlsArgs } from '../src/panel-tls.js';

const PIN = '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';

/** On a curl that verifies only after the handshake, every call is refused before it runs. */
const CURL_REFUSAL = curlClientCertificateRefusal((await execa('curl', ['-V'])).stdout);
async function refusedOnThisCurl(call) {
  if (CURL_REFUSAL === null) return false;
  await assert.rejects(
    call(),
    (err) => err instanceof CurlTlsRefusedError && err.message === CURL_REFUSAL,
  );
  return true;
}

test('a domain is verified by its CA, an IP address by its own certificate as the only CA', async () => {
  assert.equal(panelNeedsPin('https://panel.example.com'), false);
  assert.equal(panelNeedsPin('https://203.0.113.7:9292'), true);
  assert.equal(panelNeedsPin('https://[2001:db8::1]:9292'), true);
  assert.throws(() => panelNeedsPin('http://203.0.113.7:9292'), /https/);

  const dir = await mkdtemp(path.join(tmpdir(), 'lamaste-admin-ca-'));
  try {
    if (await refusedOnThisCurl(() => panelTlsArgs('https://panel.example.com', undefined, dir))) {
      return;
    }
    assert.deepEqual((await panelTlsArgs('https://panel.example.com', undefined, dir)).args, []);
    const fetched = [];
    const fetchCertificate = async (origin, pin) => {
      fetched.push([origin, pin]);
      return 'PANEL CERTIFICATE PEM';
    };
    const { args, cleanup } = await panelTlsArgs(
      'https://203.0.113.7:9292',
      `sha256//${PIN}`,
      dir,
      {
        fetchCertificate,
      },
    );
    assert.ok(!args.includes('-k'), 'never -k');
    assert.deepEqual(fetched, [['https://203.0.113.7:9292', PIN]]);
    const caPath = args[args.indexOf('--cacert') + 1];
    assert.equal(await readFile(caPath, 'utf8'), 'PANEL CERTIFICATE PEM');
    assert.equal((await stat(caPath)).mode & 0o777, 0o600);
    assert.deepEqual(args.slice(-2), ['--pinnedpubkey', `sha256//${PIN}`]);
    await cleanup();
    await assert.rejects(stat(caPath), { code: 'ENOENT' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an IP panel without a valid pin is refused, never reached with -k', async () => {
  const fail = () => assert.fail('nothing is fetched without a valid pin');
  if (
    await refusedOnThisCurl(() => panelTlsArgs('https://203.0.113.7:9292', undefined, tmpdir()))
  ) {
    return;
  }
  await assert.rejects(
    panelTlsArgs('https://203.0.113.7:9292', undefined, tmpdir(), { fetchCertificate: fail }),
    /reached at its IP address: its TLS key pin is required \(--panel-pin\)/,
  );
  for (const bad of ['', 'abc', 'sha256//abc', `sha1//${PIN}`, `${PIN}x`]) {
    await assert.rejects(
      panelTlsArgs('https://203.0.113.7:9292', bad, tmpdir(), { fetchCertificate: fail }),
      /pin/,
      bad,
    );
  }
  assert.equal(normalizePin(` sha256//${PIN} `), PIN);
});

test('run by hand, it reads the key the panel presents as openssl computes its pin', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'lamaste-admin-pin-'));
  try {
    const cert = path.join(dir, 'self-signed.pem');
    const key = path.join(dir, 'self-signed-key.pem');
    await execa('openssl', [
      'req',
      '-x509',
      '-nodes',
      '-days',
      '2',
      '-newkey',
      'rsa:2048',
      '-keyout',
      key,
      '-out',
      cert,
      '-subj',
      '/CN=127.0.0.1/O=Lamaste',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ]);
    const { stdout: expected } = await execa('sh', [
      '-c',
      'openssl x509 -pubkey -noout -in "$1" | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64 -A',
      'sh',
      cert,
    ]);
    let requests = 0;
    const server = https.createServer(
      { cert: await readFile(cert), key: await readFile(key) },
      (_req, res) => {
        requests += 1;
        res.end('{}');
      },
    );
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const pin = await fetchPanelKeyPin(`https://127.0.0.1:${server.address().port}`);
      assert.equal(pin, expected.trim());
      assert.equal(requests, 0, 'reading the key sends no request');
    } finally {
      server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
