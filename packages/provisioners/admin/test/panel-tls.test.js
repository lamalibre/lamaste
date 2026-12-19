/**
 * create-lamaste-admin verifies the panel before anything is sent: a panel's
 * domain by the system's CAs, a panel's IP address by its own certificate,
 * fetched through its key pin, as the only anchor — inside the TLS
 * handshake, never `-k` — over core's transport (the `lamaste-tls` helper
 * when it is verified here, else curl behind its probe; both run where they
 * can). A refused helper or a missing pin refuses before anything connects.
 * Run by hand it reads the key the panel presents, for the operator to
 * compare with `lamaste-server panel-pin`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execa } from 'execa';

import { CurlTlsRefusedError, chooseTlsTransport, probeCurl } from '@lamalibre/lamaste';
import {
  fetchPanelKeyPin,
  normalizePin,
  openPanelCalls,
  panelNeedsPin,
  requiredPanelPin,
} from '../src/panel-tls.js';

const PIN = '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';

/** What the probe refuses this curl with, or null. */
const CURL_REFUSAL = (await probeCurl('curl')).refusal;

/** `chooseTlsTransport` overrides that leave curl as the only transport. */
const CURL_ONLY = {
  locate: async () => ({ status: 'absent', reason: 'package', detail: 'the tests take curl' }),
  warn: () => {},
};

/** The transports to run real calls over: curl, and the helper where it is verified. */
const TRANSPORTS = [{ name: 'curl', choose: CURL_ONLY, refusal: CURL_REFUSAL }];
{
  const dir = await mkdtemp(path.join(tmpdir(), 'lamaste-admin-transport-'));
  try {
    const transport = await chooseTlsTransport({ identity: 'p12', stateDir: dir, warn: () => {} });
    if (transport.kind === 'helper') TRANSPORTS.push({ name: 'helper', choose: {}, refusal: null });
  } catch {
    // A refused helper: curl alone.
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  // CI's tls-helper job: the helper must be there, never silently curl alone.
  if (process.env.LAMASTE_REQUIRE_HELPER_TRANSPORT === '1' && TRANSPORTS.length < 2) {
    throw new Error('LAMASTE_REQUIRE_HELPER_TRANSPORT=1, but no verified lamaste-tls helper');
  }
}

/** A transport that records the requests instead of making them. */
function recorded(answer = { status: 200, body: Buffer.from('{"ok":true}') }) {
  const sent = [];
  return {
    sent,
    deps: {
      choose: {
        ...CURL_ONLY,
        verifyCurl: async () => ({ path: '/usr/bin/curl', command: () => ({}) }),
      },
      request: async (transport, request, stateDir) => {
        sent.push({ transport: transport.kind, request, stateDir });
        return answer;
      },
    },
  };
}

test('a domain is verified by the system CAs, an IP address by its own certificate and pin', async () => {
  assert.equal(panelNeedsPin('https://panel.example.com'), false);
  assert.equal(panelNeedsPin('https://203.0.113.7:9292'), true);
  assert.equal(panelNeedsPin('https://[2001:db8::1]:9292'), true);
  assert.throws(() => panelNeedsPin('http://203.0.113.7:9292'), /https/);

  const fetched = [];
  const fetchCertificate = async (origin, pin) => {
    fetched.push([origin, pin]);
    return 'PANEL CERTIFICATE PEM';
  };
  const domain = recorded();
  const atDomain = await openPanelCalls('https://panel.example.com', undefined, '/state', {
    ...domain.deps,
    fetchCertificate,
  });
  assert.deepEqual(atDomain.trust, {}, "the system's CAs, nothing fetched");
  assert.deepEqual(fetched, []);

  const ip = recorded();
  const atIp = await openPanelCalls('https://203.0.113.7:9292', `sha256//${PIN}`, '/state', {
    ...ip.deps,
    fetchCertificate,
  });
  assert.deepEqual(fetched, [['https://203.0.113.7:9292', PIN]]);
  assert.deepEqual(atIp.trust, { anchorsPem: 'PANEL CERTIFICATE PEM', pinSha256: PIN });
  const admin = { p12Path: '/admin.p12', p12Password: 'pw' };
  assert.deepEqual(
    await atIp.json(admin, { method: 'POST', path: '/api/x', json: { csr: 'C' }, timeoutMs: 9 }),
    { ok: true },
  );
  const [{ request, stateDir }] = ip.sent;
  assert.equal(stateDir, '/state');
  assert.equal(request.url, 'https://203.0.113.7:9292/api/x');
  assert.equal(request.method, 'POST');
  assert.equal(request.body, '{"csr":"C"}');
  assert.equal(request.headers['Content-Type'], 'application/json');
  assert.deepEqual(request.identity, { kind: 'p12', path: '/admin.p12', password: 'pw' });
  assert.deepEqual(request.trust, atIp.trust);
  assert.equal(request.timeoutMs, 9);
  await atIp.json(admin, { path: '/api/health' });
  assert.equal(ip.sent[1].request.body, null);
  assert.equal(ip.sent[1].request.headers['Content-Type'], undefined, 'no body, no content type');
});

test("an answer that is not 2xx is an error naming the status and the panel's error", async () => {
  const refused = recorded({ status: 409, body: Buffer.from('{"error":"already\\nbound"}') });
  const calls = await openPanelCalls('https://panel.example.com', undefined, '/s', refused.deps);
  await assert.rejects(
    calls.json({ p12Path: '/a', p12Password: 'b' }, { path: '/api/certs/admin/auth-mode' }),
    /^Error: GET \/api\/certs\/admin\/auth-mode: the panel answered HTTP 409: already bound$/,
  );
  const empty = recorded({ status: 204, body: Buffer.alloc(0) });
  const none = await openPanelCalls('https://panel.example.com', undefined, '/s', empty.deps);
  assert.equal(await none.json({ p12Path: '/a', p12Password: 'b' }, { path: '/x' }), null);
});

test('an IP panel without a valid pin, or a refused helper, is refused before anything connects', async () => {
  const fail = () => assert.fail('nothing is fetched');
  const choose = { locate: () => assert.fail('no transport is chosen without a valid pin') };
  await assert.rejects(
    openPanelCalls('https://203.0.113.7:9292', undefined, tmpdir(), {
      fetchCertificate: fail,
      choose,
    }),
    /reached at its IP address: its TLS key pin is required \(--panel-pin\)/,
  );
  for (const bad of ['', 'abc', 'sha256//abc', `sha1//${PIN}`, `${PIN}x`]) {
    await assert.rejects(
      openPanelCalls('https://203.0.113.7:9292', bad, tmpdir(), { fetchCertificate: fail, choose }),
      /pin/,
      bad,
    );
  }
  assert.equal(normalizePin(` sha256//${PIN} `), PIN);
  assert.equal(requiredPanelPin('https://panel.example.com', undefined), null);

  // A refused helper refuses every identity: no certificate is fetched, no curl taken.
  await assert.rejects(
    openPanelCalls('https://203.0.113.7:9292', `sha256//${PIN}`, tmpdir(), {
      fetchCertificate: fail,
      choose: {
        locate: async () => ({ status: 'refused', reason: 'digest', detail: 'a test refusal' }),
        verifyCurl: () => assert.fail('no curl is taken'),
      },
    }),
    (err) => err.code === 'ERR_LAMASTE_TLS' && err.lamasteTlsCode === 'refused',
  );
});

/** A self-signed IP panel and an admin P12, made with openssl in `dir`. */
async function panelAndAdmin(dir) {
  const run = (args) => execa('openssl', args, { cwd: dir });
  const selfSigned = (name, subject, ext) =>
    run([
      'req',
      '-x509',
      '-nodes',
      '-days',
      '2',
      '-newkey',
      'rsa:2048',
      '-keyout',
      `${name}.key`,
      '-out',
      `${name}.pem`,
      '-subj',
      subject,
      '-addext',
      ext,
    ]);
  await selfSigned('panel', '/CN=127.0.0.1/O=Lamaste', 'subjectAltName=IP:127.0.0.1');
  await selfSigned('admin', '/CN=admin/O=Lamaste', 'extendedKeyUsage=clientAuth');
  await run([
    'pkcs12',
    '-export',
    '-inkey',
    'admin.key',
    '-in',
    'admin.pem',
    '-out',
    'admin.p12',
    '-passout',
    'pass:pw',
    '-keypbe',
    'AES-256-CBC',
    '-certpbe',
    'AES-256-CBC',
    '-macalg',
    'sha256',
  ]);
  return {
    cert: await readFile(path.join(dir, 'panel.pem')),
    key: await readFile(path.join(dir, 'panel.key')),
    admin: { p12Path: path.join(dir, 'admin.p12'), p12Password: 'pw' },
  };
}

for (const transport of TRANSPORTS) {
  test(`${transport.name}: an IP panel is called with the admin certificate, verified by its pin`, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'lamaste-admin-call-'));
    const state = await mkdtemp(path.join(tmpdir(), 'lamaste-admin-state-'));
    const seen = [];
    let server;
    try {
      const made = await panelAndAdmin(dir);
      server = https.createServer(
        {
          cert: made.cert,
          key: made.key,
          requestCert: true,
          rejectUnauthorized: false,
          // A Node on OpenSSL 4 lists signature algorithms macOS's curl (LibreSSL) cannot decode.
          sigalgs: 'ecdsa_secp256r1_sha256:rsa_pss_rsae_sha256:rsa_pkcs1_sha256:ed25519',
        },
        (req, res) => {
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', () => {
            seen.push({ url: req.url, body, cn: req.socket.getPeerCertificate()?.subject?.CN });
            res.setHeader('Content-Type', 'application/json');
            res.end('{"adminAuthMode":"p12"}');
          });
        },
      );
      server.on('tlsClientError', () => {});
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const panelUrl = `https://127.0.0.1:${server.address().port}`;
      const pin = await fetchPanelKeyPin(panelUrl);
      const open = () => openPanelCalls(panelUrl, pin, state, { choose: transport.choose });
      if (transport.refusal !== null) {
        await assert.rejects(open(), (err) => err instanceof CurlTlsRefusedError);
        return;
      }
      const calls = await open();
      assert.equal(calls.transport.kind, transport.name);
      assert.deepEqual(
        await calls.json(made.admin, { method: 'POST', path: '/api/y', json: { csr: 'C' } }),
        { adminAuthMode: 'p12' },
      );
      assert.deepEqual(seen, [{ url: '/api/y', body: '{"csr":"C"}', cn: 'admin' }]);
      // Another key's pin: its certificate is not fetched through it, nothing is sent.
      await assert.rejects(openPanelCalls(panelUrl, PIN, state, { choose: transport.choose }));
      assert.equal(seen.length, 1);
    } finally {
      server?.close();
      await rm(dir, { recursive: true, force: true });
      await rm(state, { recursive: true, force: true });
    }
  });
}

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
