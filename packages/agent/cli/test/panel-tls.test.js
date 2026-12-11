/**
 * How the agent verifies its panel before presenting its client certificate:
 * a panel at its IP address only with its own certificate as curl's CA
 * (never `-k`), one at its domain with the system's CAs, and an agent set up
 * before 5.0 — a pin, no certificate — migrated by fetching the certificate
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
import { PanelCertificateError, runWithPanelCurlTls } from '@lamalibre/lamaste/agent';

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
    // Already stored and still presented: read again, nothing written.
    const again = await ensurePanelCertificate('a1', migrated, {
      update,
      fetchCertificate: async () => migrated.panelServerCertificate,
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

/** The panel's certificate issued again with the same key: the pin still holds. */
function reissued(name) {
  const cert = path.join(dir, `${name}.pem`);
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-days',
      '3',
      '-key',
      path.join(dir, 'panel.key'),
      '-out',
      cert,
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'ignore' },
  );
  return readFileSync(cert, 'utf8');
}

/** A stand-in for curl: exit 60 unless its only CA is `accepted`. */
function curlAccepting(accepted, calls) {
  return async (args) => {
    const ca = readFileSync(args[args.indexOf('--cacert') + 1], 'utf8');
    calls.push(ca);
    if (ca !== accepted) {
      throw Object.assign(new Error('curl: (60) SSL certificate problem'), { exitCode: 60 });
    }
    return 'answered';
  };
}

test('a panel re-issued with the same key: fetched through the pin, the call retried once', async () => {
  const url = 'https://203.0.113.7:9301/api/health';
  if (
    await refusedOnThisCurl(() =>
      runWithPanelCurlTls(url, { panelServerPubkeySha256: PIN }, dir, async () => {}),
    )
  )
    return;
  const renewed = reissued('renewed');
  assert.equal(panelKeyPinOf(renewed), PIN);
  const calls = [];
  const fetchedFrom = [];
  const source = { panelServerPubkeySha256: PIN, panelServerCertificate: panel.cert };
  const answer = await runWithPanelCurlTls(url, source, dir, curlAccepting(renewed, calls), {
    fetchCertificate: async (origin, pin) => {
      fetchedFrom.push([origin, pin]);
      return renewed;
    },
  });
  assert.equal(answer, 'answered');
  assert.deepEqual(calls, [panel.cert, renewed]);
  assert.deepEqual(fetchedFrom, [['https://203.0.113.7:9301', PIN]]);
  // The process keeps the re-issued certificate: the next call uses it first.
  const next = [];
  await runWithPanelCurlTls(url, source, dir, curlAccepting(renewed, next), {
    fetchCertificate: () => assert.fail('fetched again'),
  });
  assert.deepEqual(next, [renewed]);
});

test('a certificate the pin admits that still does not verify is refused with the remedy', async () => {
  const url = 'https://203.0.113.7:9302/api/health';
  if (
    await refusedOnThisCurl(() =>
      runWithPanelCurlTls(url, { panelServerPubkeySha256: PIN }, dir, async () => {}),
    )
  )
    return;
  const source = { panelServerPubkeySha256: PIN, panelServerCertificate: panel.cert };
  // The panel presents the stored certificate: nothing to retry with.
  const calls = [];
  await assert.rejects(
    runWithPanelCurlTls(url, source, dir, curlAccepting('none', calls), {
      fetchCertificate: async () => panel.cert,
    }),
    (err) =>
      err instanceof PanelCertificateError &&
      /does not verify/.test(err.message) &&
      /lamaste-agent panel reset-pin/.test(err.message),
  );
  assert.equal(calls.length, 1);
  // Re-issued, but refused again: one retry, then the same refusal.
  const again = [];
  await assert.rejects(
    runWithPanelCurlTls('https://203.0.113.7:9303/', source, dir, curlAccepting('none', again), {
      fetchCertificate: async () => reissued('renewed-twice'),
    }),
    (err) => err instanceof PanelCertificateError && /does not verify/.test(err.message),
  );
  assert.equal(again.length, 2);
});

test('exit 60 from a panel presenting another key: refused naming reset-pin, nothing retried', async () => {
  const url = 'https://203.0.113.7:9304/api/health';
  if (
    await refusedOnThisCurl(() =>
      runWithPanelCurlTls(url, { panelServerPubkeySha256: PIN }, dir, async () => {}),
    )
  )
    return;
  const source = { panelServerPubkeySha256: PIN, panelServerCertificate: panel.cert };
  const calls = [];
  await assert.rejects(
    runWithPanelCurlTls(url, source, dir, curlAccepting('none', calls), {
      fetchCertificate: async () => {
        throw new Error(
          'presented a different TLS key than the one pinned (`lamaste-agent panel reset-pin`)',
        );
      },
    }),
    (err) =>
      err instanceof PanelCertificateError &&
      /reading the one it presents now failed/.test(err.message) &&
      /reset-pin/.test(err.message),
  );
  assert.equal(calls.length, 1);
  // Another failure than verification is passed on as it is.
  const other = Object.assign(new Error('curl: (7) refused'), { exitCode: 7 });
  await assert.rejects(
    runWithPanelCurlTls(
      url,
      source,
      dir,
      async () => {
        throw other;
      },
      {
        fetchCertificate: () => assert.fail('fetched'),
      },
    ),
    (err) => err === other,
  );
});

test('converge stores a re-issued certificate, and keeps the stored one when the panel cannot be read', async () => {
  const panelUrl = 'https://203.0.113.7:9305';
  const renewed = reissued('renewed-converge');
  const writes = [];
  const update = async (_label, mutate) => {
    const current = { panelUrl, panelServerPubkeySha256: PIN, panelServerCertificate: panel.cert };
    mutate(current);
    writes.push(current.panelServerCertificate);
    return current;
  };
  const config = { panelUrl, panelServerPubkeySha256: PIN, panelServerCertificate: panel.cert };
  const result = await ensurePanelCertificate('a1', config, {
    update,
    fetchCertificate: async () => renewed,
  });
  assert.equal(result.panelServerCertificate, renewed);
  assert.deepEqual(writes, [renewed]);
  const kept = await ensurePanelCertificate('a1', config, {
    update,
    fetchCertificate: async () => {
      throw new Error('unreachable');
    },
  });
  assert.equal(kept, config);
  assert.equal(writes.length, 1);
});
