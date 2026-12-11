/**
 * How the agent verifies its panel before presenting its client certificate:
 * a panel at its IP address only with its own certificate as curl's CA
 * (never `-k`), one at its domain with the system's CAs, and an agent set up
 * before 4.17 — a pin, no certificate — migrated by fetching the certificate
 * through the pin on a connection that presents none.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import {
  CurlTlsRefusedError,
  curlClientCertificateRefusal,
  panelKeyPinOf,
} from '@lamalibre/lamaste';
import { authenticatedTlsArgs, ensurePanelCertificate } from '../src/lib/panel-api.js';

function selfSigned(dir, name) {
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
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'ignore' },
  );
  return { key: readFileSync(key), cert: readFileSync(cert, 'utf8') };
}

const dir = mkdtempSync(path.join(tmpdir(), 'agent-panel-tls-'));
const panel = selfSigned(dir, 'panel');
const other = selfSigned(dir, 'other');
const PIN = panelKeyPinOf(panel.cert);

/**
 * On a curl that verifies only after the handshake (core
 * `curlClientCertificateRefusal`), no TLS arguments are given at all: the
 * call is refused with the documented error.
 */
const CURL_REFUSAL = curlClientCertificateRefusal(
  execFileSync('curl', ['-V'], { encoding: 'utf8' }),
);
async function refusedOnThisCurl(call) {
  if (CURL_REFUSAL === null) return false;
  await assert.rejects(
    call(),
    (err) => err instanceof CurlTlsRefusedError && err.message === CURL_REFUSAL,
  );
  return true;
}

test('a domain panel: the system CAs and the pin, never -k', async () => {
  if (await refusedOnThisCurl(() => authenticatedTlsArgs('https://panel.example.com/', {}))) return;
  const { args, cleanup } = await authenticatedTlsArgs('https://panel.example.com/api/health', {
    panelServerPubkeySha256: PIN,
  });
  assert.deepEqual(args, ['--pinnedpubkey', `sha256//${PIN}`]);
  await cleanup();
  const none = await authenticatedTlsArgs('https://panel.example.com/api/health', {});
  assert.deepEqual(none.args, []);
});

test('an IP panel: its own certificate as the only CA, in a 0600 file removed afterwards', async () => {
  const ip = { panelServerPubkeySha256: PIN, panelServerCertificate: panel.cert };
  if (await refusedOnThisCurl(() => authenticatedTlsArgs('https://203.0.113.7:9292/', ip))) return;
  const { args, cleanup } = await authenticatedTlsArgs('https://203.0.113.7:9292/api/health', {
    panelServerPubkeySha256: PIN,
    panelServerCertificate: panel.cert,
  });
  assert.ok(!args.includes('-k'));
  const caPath = args[args.indexOf('--cacert') + 1];
  assert.equal(readFileSync(caPath, 'utf8'), panel.cert);
  assert.equal((await stat(caPath)).mode & 0o777, 0o600);
  assert.deepEqual(args.slice(-2), ['--pinnedpubkey', `sha256//${PIN}`]);
  await cleanup();
  await assert.rejects(stat(caPath), { code: 'ENOENT' });
});

test('an IP panel without a pin is never called with the client certificate', async () => {
  if (await refusedOnThisCurl(() => authenticatedTlsArgs('https://203.0.113.7:9292/', {}))) return;
  await assert.rejects(
    authenticatedTlsArgs('https://203.0.113.7:9292/api/health', {}),
    /lamaste-agent panel reset-pin/,
  );
});

test('migration: a pinned agent without the certificate fetches it through the pin, presenting none', async () => {
  const presented = [];
  const server = tls.createServer(
    { cert: panel.cert, key: panel.key, requestCert: true, rejectUnauthorized: false },
    (socket) => {
      presented.push(socket.getPeerCertificate()?.subject ?? null);
      socket.end();
    },
  );
  server.on('tlsClientError', () => {});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const panelUrl = `https://127.0.0.1:${server.address().port}`;
  try {
    const stored = [];
    const update = async (_label, mutate) => {
      const current = { panelUrl, panelServerPubkeySha256: PIN };
      mutate(current);
      stored.push(current.panelServerCertificate);
      return current;
    };
    const migrated = await ensurePanelCertificate(
      'a1',
      { panelUrl, panelServerPubkeySha256: PIN },
      { update },
    );
    assert.equal(panelKeyPinOf(migrated.panelServerCertificate), PIN);
    assert.equal(stored.length, 1);
    // Already stored: nothing fetched or written again.
    const again = await ensurePanelCertificate('a1', migrated, {
      update,
      fetchCertificate: () => assert.fail('fetched again'),
    });
    assert.equal(again, migrated);
    assert.equal(stored.length, 1);
    // A stored certificate whose key lost the pin (after reset-pin) is replaced.
    await ensurePanelCertificate(
      'a1',
      { panelUrl, panelServerPubkeySha256: PIN, panelServerCertificate: other.cert },
      { update },
    );
    assert.equal(stored.length, 2);
    // A listener holding another key gets nothing stored.
    await assert.rejects(
      ensurePanelCertificate(
        'a1',
        { panelUrl, panelServerPubkeySha256: panelKeyPinOf(other.cert) },
        { update },
      ),
      /different TLS key than the one pinned/,
    );
    assert.equal(stored.length, 2);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(
      presented.every((subject) => !subject || Object.keys(subject).length === 0),
      'no client certificate was presented',
    );
  } finally {
    server.close();
  }
});

test('migration: a pin changed meanwhile keeps the fetched certificate out', async () => {
  const result = await ensurePanelCertificate(
    'a1',
    { panelUrl: 'https://203.0.113.7:9292', panelServerPubkeySha256: PIN },
    {
      fetchCertificate: async () => panel.cert,
      update: async (_label, mutate) => {
        const current = { panelServerPubkeySha256: 'b3RoZXI=' };
        mutate(current);
        return current;
      },
    },
  );
  assert.equal(result.panelServerCertificate, undefined);
});

test('migration: a domain panel or an agent with no pin needs none', async () => {
  const fail = () => assert.fail('nothing to fetch');
  const domain = { panelUrl: 'https://panel.example.com', panelServerPubkeySha256: PIN };
  assert.equal(
    await ensurePanelCertificate('a1', domain, { fetchCertificate: fail, update: fail }),
    domain,
  );
  const noPin = { panelUrl: 'https://203.0.113.7:9292' };
  assert.equal(
    await ensurePanelCertificate('a1', noPin, { fetchCertificate: fail, update: fail }),
    noPin,
  );
});
