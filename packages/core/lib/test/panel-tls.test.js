import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import test from 'node:test';
import tls from 'node:tls';
import { fetchPanelCertificate, isIpPanelUrl, panelKeyPinOf } from '../dist/index.js';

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
