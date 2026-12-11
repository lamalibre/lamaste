import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import test from 'node:test';
import tls from 'node:tls';
import {
  CurlTlsRefusedError,
  assertCurlVerifiesInHandshake,
  curlClientCertificateRefusal,
  fetchPanelCertificate,
  isIpPanelUrl,
  panelKeyPinOf,
  parseCurlVersion,
  resetCurlTlsVerdicts,
} from '../dist/index.js';

const CASES = JSON.parse(
  readFileSync(new URL('./fixtures/curl-tls-cases.json', import.meta.url), 'utf8'),
).cases;

test('curlClientCertificateRefusal: the shared cases (in range, out of range, other backends)', () => {
  for (const { name, first, refused } of CASES) {
    const refusal = curlClientCertificateRefusal(`${first}\nRelease-Date: 2026-01-01\n`);
    assert.equal(refusal !== null, refused, name);
    if (refused && parseCurlVersion(first).libcurl !== null) {
      assert.match(refusal, /only after the TLS handshake/, name);
      assert.match(refusal, /Install curl 8\.24\.0 or later/, name);
    }
  }
});

test('parseCurlVersion reads the version and marks non-default backends', () => {
  const info = parseCurlVersion(
    'curl 8.7.1 (x86_64-apple-darwin25.0) libcurl/8.7.1 (SecureTransport) LibreSSL/3.3.6 zlib/1.2.12',
  );
  assert.deepEqual(info.libcurl, [8, 7, 1]);
  assert.deepEqual(info.backends.slice(0, 2), [
    { name: 'SecureTransport', selected: false },
    { name: 'LibreSSL', selected: true },
  ]);
});

function fakeCurl(dir, firstLine, exitCode = 0) {
  const file = path.join(dir, `curl-${Math.random().toString(16).slice(2)}`);
  writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' '${firstLine}'\nexit ${exitCode}\n`);
  chmodSync(file, 0o755);
  return file;
}

test('assertCurlVerifiesInHandshake refuses an affected curl, a curl it cannot run, and passes another', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'curl-tls-'));
  resetCurlTlsVerdicts();
  await assert.rejects(
    assertCurlVerifiesInHandshake(fakeCurl(dir, 'curl 8.18.0 (x) libcurl/8.18.0 OpenSSL/3.5.5')),
    (err) => err instanceof CurlTlsRefusedError && err.code === 'curl_verifies_after_handshake',
  );
  await assertCurlVerifiesInHandshake(
    fakeCurl(dir, 'curl 8.24.0 (x) libcurl/8.24.0 OpenSSL/3.6.0'),
  );
  await assert.rejects(
    assertCurlVerifiesInHandshake(fakeCurl(dir, 'nonsense', 1)),
    CurlTlsRefusedError,
  );
  await assert.rejects(
    assertCurlVerifiesInHandshake(path.join(dir, 'missing')),
    CurlTlsRefusedError,
  );
});

function selfSigned(dir, name, subject, san) {
  const key = path.join(dir, `${name}.key`);
  const cert = path.join(dir, `${name}.pem`);
  execFileSync(
    'openssl',
    [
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
      subject,
      ...(san ? ['-addext', `subjectAltName=${san}`] : []),
    ],
    { stdio: 'ignore' },
  );
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

test('fetchPanelCertificate returns the pinned certificate, refuses another key, and presents no certificate', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'panel-tls-'));
  const panel = selfSigned(dir, 'panel', '/CN=203.0.113.7', 'IP:203.0.113.7');
  const other = selfSigned(dir, 'other', '/CN=203.0.113.7', 'IP:203.0.113.7');
  const presented = [];
  const server = tls.createServer(
    { ...panel, requestCert: true, rejectUnauthorized: false },
    (s) => {
      presented.push(s.getPeerCertificate()?.subject?.CN ?? null);
      s.end();
    },
  );
  server.on('tlsClientError', () => {});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `https://127.0.0.1:${server.address().port}`;
  try {
    const pin = panelKeyPinOf(panel.cert.toString());
    const pem = await fetchPanelCertificate(url, `sha256//${pin}`);
    assert.equal(panelKeyPinOf(pem), pin);
    await assert.rejects(
      fetchPanelCertificate(url, panelKeyPinOf(other.cert.toString())),
      /different TLS key than the one pinned/,
    );
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(
      presented.every((cn) => cn === null || cn === undefined),
      'no client certificate',
    );
  } finally {
    server.close();
  }
});

test('isIpPanelUrl tells an IP panel from a domain one', () => {
  assert.equal(isIpPanelUrl('https://203.0.113.7:9292'), true);
  assert.equal(isIpPanelUrl('https://[2001:db8::1]:9292'), true);
  assert.equal(isIpPanelUrl('https://panel.example.com'), false);
});
