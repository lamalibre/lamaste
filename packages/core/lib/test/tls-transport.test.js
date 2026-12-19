/**
 * Core's transport selection (`chooseTlsTransport`: the helper when verified, curl behind the
 * probe when it is absent or the identity is a keychain one, a refusal when it is refused, and
 * never curl after a refusal) and the request over curl (`tlsRequest`: the identity in a 0600
 * config file, the body on stdin, the anchors and pin, any HTTP status returned, an untrusted
 * server told from a wrong pin). The request through the helper is tested with the helper built:
 * packages/tls/client/test/core-transport.test.js.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { TlsHelperError } from '@lamalibre/lamaste-tls';
import {
  CurlCallError,
  KEYCHAIN_CURL,
  checkTlsTransports,
  chooseTlsTransport,
  curlCommand,
  isUntrustedServerError,
  panelKeyPinOf,
  resetTlsTransportWarnings,
  resolveCurlBinary,
  tlsRequest,
} from '../dist/index.js';
import {
  authenticatedPanelCurlTls,
  panelRequest,
  panelJson,
  PanelHttpError,
  runWithPanelCurlTls,
} from '../dist/agent/index.js';

const VERIFIED = {
  status: 'verified',
  path: '/nonexistent/lamaste-tls',
  digest: '0'.repeat(64),
  version: '5.0.0',
  protocol: 1,
  platform: 'linux-x64',
  installPath: '/nonexistent/bin/lamaste-tls',
};

function selection(verdict, identity) {
  const calls = { curl: 0, curlNames: [], warnings: [] };
  const options = {
    identity,
    stateDir: '/nonexistent',
    locate: async () => verdict,
    verifyCurl: async (name) => {
      calls.curl += 1;
      calls.curlNames.push(name);
      const file = name.includes('/') ? name : `/usr/local/bin/${name}`;
      return { path: file, command: (args) => curlCommand(file, args) };
    },
    warn: (message) => calls.warnings.push(message),
  };
  return { calls, choose: () => chooseTlsTransport(options) };
}

test('a verified helper carries a P12 identity; curl is not even checked', async () => {
  const { calls, choose } = selection(VERIFIED, 'p12');
  const transport = await choose();
  assert.equal(transport.kind, 'helper');
  assert.equal(transport.helper, VERIFIED);
  assert.equal(calls.curl, 0);
  assert.deepEqual(calls.warnings, []);
});

test('a refused helper refuses the call, and no path reaches curl, a keychain identity included', async () => {
  for (const reason of ['version', 'digest', 'protocol']) {
    for (const identity of ['p12', 'keychain']) {
      const { calls, choose } = selection({ status: 'refused', reason, detail: 'test' }, identity);
      await assert.rejects(choose(), (err) => {
        assert.ok(err instanceof TlsHelperError);
        assert.equal(err.lamasteTlsCode, 'refused');
        assert.equal(err.reason, reason);
        assert.match(err.message, /tls-check/);
        return true;
      });
      assert.equal(calls.curl, 0, `${reason} ${identity}`);
      assert.deepEqual(calls.warnings, []);
    }
  }
});

test('the deprecated curl paths refuse a refused helper before anything connects', async () => {
  // A curl on the PATH that leaves a mark if anything runs it — the probe included.
  const dir = mkdtempSync(path.join(tmpdir(), 'lamaste-deprecated-curl-'));
  const mark = path.join(dir, 'curl-ran');
  writeFileSync(path.join(dir, 'curl'), `#!/bin/sh\ntouch '${mark}'\nexit 1\n`, { mode: 0o755 });
  // An IP panel with a pin and no stored certificate: panelTrust would fetch the certificate
  // through the pin, anonymously. The listener counts every connection made to it.
  let connections = 0;
  const listener = net.createServer((socket) => {
    connections += 1;
    socket.destroy();
  });
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const url = `https://127.0.0.1:${listener.address().port}`;
  const source = { panelServerPubkeySha256: `${'A'.repeat(43)}=` };
  const savedPath = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${savedPath}`;
  try {
    for (const reason of ['version', 'digest', 'protocol']) {
      const locate = async () => ({ status: 'refused', reason, detail: 'test' });
      const isRefused = (err) => {
        assert.ok(err instanceof TlsHelperError);
        assert.equal(err.lamasteTlsCode, 'refused');
        assert.equal(err.reason, reason);
        return true;
      };
      await assert.rejects(authenticatedPanelCurlTls(url, source, dir, { locate }), isRefused);
      let ran = false;
      await assert.rejects(
        runWithPanelCurlTls(
          url,
          source,
          dir,
          async () => {
            ran = true;
          },
          { locate },
        ),
        isRefused,
      );
      assert.equal(ran, false, reason);
    }
    assert.equal(existsSync(mark), false, 'curl ran');
    assert.equal(connections, 0, 'a connection was made to the panel');
  } finally {
    process.env.PATH = savedPath;
    listener.close();
  }
});

test('an absent helper takes curl behind the probe, with one warning per reason and process', async () => {
  resetTlsTransportWarnings();
  const absent = { status: 'absent', reason: 'package', detail: 'not installed' };
  const first = selection(absent, 'p12');
  const transport = await first.choose();
  assert.equal(transport.kind, 'curl');
  assert.deepEqual(transport.why, { kind: 'absent', reason: 'package', detail: 'not installed' });
  assert.equal(first.calls.curl, 1);
  assert.equal(first.calls.warnings.length, 1);
  assert.match(first.calls.warnings[0], /absent \(package: not installed\).*tls-check/);
  const again = selection(absent, 'p12');
  await again.choose();
  assert.deepEqual(again.calls.warnings, [], 'warned once per process');
  const other = selection({ status: 'absent', reason: 'cache', detail: 'read-only home' }, 'p12');
  await other.choose();
  assert.equal(other.calls.warnings.length, 1, 'another reason warns again');
});

test('a curl the probe refuses is refused on the absent path too', async () => {
  const { choose } = selection({ status: 'absent', reason: 'platform', detail: 'x' }, 'p12');
  const refusing = {
    identity: 'p12',
    stateDir: '/nonexistent',
    locate: async () => ({ status: 'absent', reason: 'platform', detail: 'x' }),
    verifyCurl: async () => {
      throw new Error('curl refused by the probe');
    },
    warn: () => {},
  };
  await assert.rejects(chooseTlsTransport(refusing), /refused by the probe/);
  assert.equal((await choose()).kind, 'curl');
});

test('a keychain identity takes curl without a warning while the helper is verified or absent', async () => {
  for (const verdict of [VERIFIED, { status: 'absent', reason: 'exec', detail: 'noexec' }]) {
    resetTlsTransportWarnings();
    const { calls, choose } = selection(verdict, 'keychain');
    const transport = await choose();
    assert.equal(transport.kind, 'curl');
    assert.deepEqual(transport.why, { kind: 'keychain' });
    assert.equal(calls.curl, 1);
    assert.deepEqual(calls.warnings, []);
    // macOS's own curl, the one the key's access list admits — never the PATH's — probed and run.
    assert.deepEqual(calls.curlNames, [KEYCHAIN_CURL]);
    assert.equal(KEYCHAIN_CURL, '/usr/bin/curl');
    assert.equal(transport.curl.path, '/usr/bin/curl');
    assert.equal(transport.curl.command(['-V']).file, '/usr/bin/curl');
  }
  // A P12 identity on the absent path takes the curl on the PATH.
  resetTlsTransportWarnings();
  const p12 = selection({ status: 'absent', reason: 'exec', detail: 'noexec' }, 'p12');
  await p12.choose();
  assert.deepEqual(p12.calls.curlNames, ['curl']);
});

// --- the request over curl ---------------------------------------------------------------

function openssl(args, cwd) {
  execFileSync('openssl', args, { cwd, stdio: 'ignore' });
}

/** A CA, a server certificate for 127.0.0.1 it issued, and a client P12 it issued. */
function certificates() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tls-transport-'));
  openssl(
    [
      'req',
      '-x509',
      '-nodes',
      '-days',
      '2',
      '-newkey',
      'rsa:2048',
      '-keyout',
      'ca.key',
      '-out',
      'ca.pem',
      '-subj',
      `/CN=Test CA ${path.basename(dir)}`,
    ],
    dir,
  );
  const leaf = (name, subject, ext) => {
    openssl(
      [
        'req',
        '-new',
        '-nodes',
        '-newkey',
        'rsa:2048',
        '-keyout',
        `${name}.key`,
        '-out',
        `${name}.csr`,
        '-subj',
        subject,
      ],
      dir,
    );
    writeExt(dir, name, ext);
    openssl(
      [
        'x509',
        '-req',
        '-in',
        `${name}.csr`,
        '-CA',
        'ca.pem',
        '-CAkey',
        'ca.key',
        '-CAcreateserial',
        '-days',
        '2',
        '-out',
        `${name}.pem`,
        '-extfile',
        `${name}.ext`,
      ],
      dir,
    );
  };
  leaf('server', '/CN=127.0.0.1', 'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n');
  leaf('client', '/CN=agent:test', 'extendedKeyUsage=clientAuth\n');
  // A panel at its IP address as lamaste-server reaches it: certified for a public address,
  // listening on loopback.
  leaf(
    'public',
    '/CN=203.0.113.10',
    'subjectAltName=IP:203.0.113.10\nextendedKeyUsage=serverAuth\n',
  );
  // A password curl's config quoting must carry: a quote, a backslash, a colon.
  const password = 'p"a\\s:s';
  openssl(
    [
      'pkcs12',
      '-export',
      '-inkey',
      'client.key',
      '-in',
      'client.pem',
      '-out',
      'client.p12',
      '-passout',
      `pass:${password}`,
      '-keypbe',
      'AES-256-CBC',
      '-certpbe',
      'AES-256-CBC',
      '-macalg',
      'sha256',
    ],
    dir,
  );
  const read = (f) => readFileSync(path.join(dir, f), 'utf8');
  return {
    dir,
    ca: read('ca.pem'),
    server: { key: read('server.key'), cert: read('server.pem') },
    public: { key: read('public.key'), cert: read('public.pem') },
    p12: { path: path.join(dir, 'client.p12'), password },
  };
}

function writeExt(dir, name, text) {
  execFileSync('sh', ['-c', `printf '%s' "$1" > "$2"`, 'sh', text, path.join(dir, `${name}.ext`)]);
}

async function standIn(certs, handler) {
  const seen = [];
  const server = https.createServer(
    {
      ...certs.server,
      ca: certs.ca,
      requestCert: true,
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
      // A Node on OpenSSL 4 lists signature algorithms in its CertificateRequest that macOS's
      // curl (LibreSSL 3.3) cannot decode; a panel is nginx, whose list it can.
      sigalgs: 'ecdsa_secp256r1_sha256:rsa_pss_rsae_sha256:rsa_pkcs1_sha256:ed25519',
    },
    (req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        seen.push({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: Buffer.concat(chunks).toString('utf8'),
          client: req.socket.getPeerCertificate()?.subject?.CN ?? null,
        });
        handler(req, res);
      });
    },
  );
  server.on('tlsClientError', () => {});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, seen, url: `https://127.0.0.1:${server.address().port}` };
}

async function curlTransport() {
  const file = await resolveCurlBinary('curl');
  return {
    kind: 'curl',
    curl: { path: file, command: (args) => curlCommand(file, args) },
    why: { kind: 'absent', reason: 'package', detail: 'test' },
  };
}

test('tlsRequest over curl: the identity from a config file, the body on stdin, any status', async () => {
  const certs = certificates();
  const panel = await standIn(certs, (req, res) => {
    res.writeHead(req.url === '/missing' ? 404 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.url === '/missing' ? { error: 'not\nhere' } : { ok: true }));
  });
  const stateDir = mkdtempSync(path.join(tmpdir(), 'tls-transport-state-'));
  try {
    const transport = await curlTransport();
    const trust = { anchorsPem: certs.ca, pinSha256: panelKeyPinOf(certs.server.cert) };
    const identity = { kind: 'p12', ...certs.p12 };
    const answer = await tlsRequest(
      transport,
      {
        url: `${panel.url}/api/x?y=1`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test': 'one' },
        body: '{"secret":"never in argv"}',
        trust,
        identity,
      },
      stateDir,
    );
    assert.equal(answer.status, 200);
    assert.deepEqual(JSON.parse(answer.body.toString()), { ok: true });
    const [first] = panel.seen;
    assert.equal(first.method, 'POST');
    assert.equal(first.url, '/api/x?y=1');
    assert.equal(first.body, '{"secret":"never in argv"}');
    assert.equal(first.headers['x-test'], 'one');
    assert.equal(first.client, 'agent:test');

    const missing = await tlsRequest(
      transport,
      { url: `${panel.url}/missing`, trust, identity },
      stateDir,
    );
    assert.equal(missing.status, 404, 'an error status is an answer, not a failure');
    const answered = (status, body) => ({
      choose: async () => transport,
      request: async () => ({ status, body: Buffer.from(body) }),
    });
    const agent = { panelUrl: 'https://panel.example.com', p12Path: '/x', p12Password: 'y' };
    await assert.rejects(
      panelJson(
        agent,
        { url: 'https://panel.example.com/missing' },
        stateDir,
        answered(404, JSON.stringify({ error: 'not\nhere' })),
      ),
      (err) =>
        err instanceof PanelHttpError &&
        err.status === 404 &&
        /HTTP 404: not here$/.test(err.message),
    );
    assert.deepEqual(
      await panelJson(
        agent,
        { url: 'https://panel.example.com/x', json: { a: 1 } },
        stateDir,
        answered(200, '{"b":2}'),
      ),
      { b: 2 },
    );
    assert.equal(
      await panelJson(agent, { url: 'https://panel.example.com/x' }, stateDir, answered(204, '')),
      null,
    );
    assert.deepEqual(
      readdirSync(stateDir).filter((f) => f.startsWith('.curl-config-')),
      [],
      'config and CA files removed',
    );
  } finally {
    panel.server.close();
  }
});

test('tlsRequest over curl: connectAddress dials loopback, verifies and names the URL host', async () => {
  const certs = certificates();
  const panel = await standIn({ ...certs, server: certs.public }, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  const stateDir = mkdtempSync(path.join(tmpdir(), 'tls-transport-state-'));
  try {
    const transport = await curlTransport();
    const port = panel.server.address().port;
    const identity = { kind: 'p12', ...certs.p12 };
    const trust = { anchorsPem: certs.ca, pinSha256: panelKeyPinOf(certs.public.cert) };
    const answer = await tlsRequest(
      transport,
      {
        url: `https://203.0.113.10:${port}/api/z`,
        connectAddress: '127.0.0.1',
        curlCiphers: 'ECDHE+AESGCM:ECDHE+CHACHA20',
        trust,
        identity,
      },
      stateDir,
    );
    assert.equal(answer.status, 200);
    assert.equal(panel.seen[0].headers.host, `203.0.113.10:${port}`);
    assert.equal(panel.seen[0].client, 'agent:test');

    // The certificate names 203.0.113.10, not the address dialled: refused, nothing presented.
    await assert.rejects(
      tlsRequest(transport, { url: `${panel.url}/api/z`, trust, identity }, stateDir),
      (err) => err instanceof CurlCallError,
    );
    assert.equal(panel.seen.length, 1);

    for (const bad of [{ connectAddress: 'localhost' }, { curlCiphers: 'ALL --cert x' }]) {
      await assert.rejects(
        tlsRequest(
          transport,
          { url: `https://203.0.113.10:${port}/`, trust, identity, ...bad },
          stateDir,
        ),
        TypeError,
      );
    }
  } finally {
    panel.server.close();
  }
});

test('tlsRequest over curl: an untrusted server is told from a wrong pin, and nothing is presented to either', async () => {
  const certs = certificates();
  const other = certificates();
  const panel = await standIn(certs, (_req, res) => res.end('{}'));
  const stateDir = mkdtempSync(path.join(tmpdir(), 'tls-transport-state-'));
  try {
    const transport = await curlTransport();
    const identity = { kind: 'p12', ...certs.p12 };
    const untrusted = await tlsRequest(
      transport,
      { url: panel.url, trust: { anchorsPem: other.ca }, identity },
      stateDir,
    ).catch((err) => err);
    assert.ok(untrusted instanceof CurlCallError, String(untrusted));
    assert.equal(untrusted.exitCode, 60, untrusted.stderr);
    assert.equal(isUntrustedServerError(untrusted), true);
    const wrongPin = await tlsRequest(
      transport,
      {
        url: panel.url,
        trust: { anchorsPem: certs.ca, pinSha256: panelKeyPinOf(other.server.cert) },
        identity,
      },
      stateDir,
    ).catch((err) => err);
    assert.ok(wrongPin instanceof CurlCallError, String(wrongPin));
    assert.equal(isUntrustedServerError(wrongPin), false);
    assert.deepEqual(panel.seen, [], 'no request completed');
    assert.equal(isUntrustedServerError(new TlsHelperError('untrusted', 'x')), true);
    assert.equal(isUntrustedServerError(new TlsHelperError('pin', 'x')), false);
  } finally {
    panel.server.close();
  }
});

test('tlsRequest refuses what would reach curl or the helper malformed', async () => {
  const transport = await curlTransport();
  const base = { trust: {}, identity: { kind: 'p12', path: '/x', password: 'y' } };
  await assert.rejects(
    tlsRequest(transport, { ...base, url: 'http://127.0.0.1/' }, '/x'),
    /non-HTTPS/,
  );
  await assert.rejects(
    tlsRequest(
      transport,
      { ...base, url: 'https://127.0.0.1/', headers: { 'X-A': 'b\r\nX-B: c' } },
      '/x',
    ),
    /Invalid request header/,
  );
  await assert.rejects(
    tlsRequest(transport, { ...base, url: 'https://127.0.0.1/', method: 'GET /x' }, '/x'),
    /Invalid method/,
  );
  await assert.rejects(
    tlsRequest(
      transport,
      { ...base, url: 'https://127.0.0.1/', trust: { pinSha256: 'abc' } },
      '/x',
    ),
    /pinSha256/,
  );
});

function reissued(certs) {
  openssl(
    [
      'x509',
      '-req',
      '-in',
      'server.csr',
      '-CA',
      'ca.pem',
      '-CAkey',
      'ca.key',
      '-CAcreateserial',
      '-days',
      '3',
      '-out',
      'server-again.pem',
      '-extfile',
      'server.ext',
    ],
    certs.dir,
  );
  return readFileSync(path.join(certs.dir, 'server-again.pem'), 'utf8');
}

test("panelRequest follows an IP panel's certificate re-issued with the same key, on either transport's refusal", async () => {
  const certs = certificates();
  const pin = panelKeyPinOf(certs.server.cert);
  const again = reissued(certs);
  assert.equal(panelKeyPinOf(again), pin);
  const refusals = [
    new TlsHelperError('untrusted', 'x'),
    new CurlCallError(60, null, 'curl: (60) SSL certificate problem'),
  ];
  for (const [i, refusal] of refusals.entries()) {
    const origin = `https://192.0.2.${10 + i}:9292`;
    const config = {
      panelUrl: origin,
      p12Path: '/x',
      p12Password: 'y',
      panelServerPubkeySha256: pin,
      panelServerCertificate: certs.server.cert,
    };
    const deps = (current) => {
      const anchors = [];
      return {
        anchors,
        choose: async () => ({ kind: 'helper', helper: VERIFIED }),
        fetchCertificate: async (o, p) => {
          assert.equal(o, origin);
          assert.equal(p, pin);
          return current;
        },
        request: async (_t, request) => {
          anchors.push(request.trust.anchorsPem);
          assert.equal(request.trust.pinSha256, pin);
          if (request.trust.anchorsPem === certs.server.cert) throw refusal;
          return { status: 200, body: Buffer.from('{}') };
        },
      };
    };
    // The same certificate, whatever its layout: no re-issue, refused naming the remedy.
    const same = deps(certs.server.cert.replace(/\n/g, '\r\n'));
    await assert.rejects(
      panelRequest(config, { url: `${origin}/api/health` }, '/nonexistent', same),
      /does not verify.*reset-pin/s,
    );
    assert.equal(same.anchors.length, 1);
    // Re-issued with the pinned key: retried once with it.
    const renewed = deps(again);
    const answer = await panelRequest(
      config,
      { url: `${origin}/api/health` },
      '/nonexistent',
      renewed,
    );
    assert.equal(answer.status, 200);
    assert.deepEqual(renewed.anchors, [certs.server.cert, again]);
  }
});

test('panelRequest does not follow a wrong pin or a domain panel', async () => {
  for (const [url, refusal] of [
    ['https://192.0.2.30:9292', new TlsHelperError('pin', 'x')],
    ['https://panel.example.com', new TlsHelperError('untrusted', 'x')],
  ]) {
    let calls = 0;
    const certs = certificates();
    await assert.rejects(
      panelRequest(
        {
          panelUrl: url,
          p12Path: '/x',
          p12Password: 'y',
          panelServerPubkeySha256: panelKeyPinOf(certs.server.cert),
          panelServerCertificate: certs.server.cert,
        },
        { url: `${url}/api/health` },
        '/nonexistent',
        {
          choose: async () => ({ kind: 'helper', helper: VERIFIED }),
          fetchCertificate: async () => assert.fail('no certificate is fetched'),
          request: async () => {
            calls += 1;
            throw refusal;
          },
        },
      ),
      (err) => err === refusal,
    );
    assert.equal(calls, 1);
  }
});

function probeAnswer(refusal) {
  return async (curl, { workDir }) => {
    assert.equal(workDir, '/state');
    return {
      curlPath: `/usr/bin/${curl}`,
      version: 'curl 8.0.0',
      outcomes: [],
      libraries: [],
      problem: refusal === null ? null : 'not-in-handshake',
      refusal,
    };
  };
}

test('checkTlsTransports: what each identity would take, with no call made', async () => {
  const check = (
    helper,
    { refusal = null, platform = 'darwin', nodeVersion = '22.13.0', sandbox } = {},
  ) =>
    checkTlsTransports({
      workDir: '/state',
      locate: async () => helper,
      probe: probeAnswer(refusal),
      platform,
      nodeVersion,
      ...(sandbox ? { sandbox } : {}),
    });

  const verified = await check(VERIFIED);
  assert.deepEqual(verified.p12, { transport: 'helper' });
  assert.deepEqual(verified.keychain, { transport: 'curl', why: { kind: 'keychain' } });
  assert.equal(verified.sandbox, null, 'no sandbox report off Linux');

  const linux = await check(VERIFIED, {
    platform: 'linux',
    sandbox: async (h) => (assert.equal(h, VERIFIED), 'partial'),
  });
  assert.equal(linux.sandbox, 'partial');
  const broken = await check(VERIFIED, {
    platform: 'linux',
    sandbox: async () => {
      throw new Error('no answer');
    },
  });
  assert.deepEqual(broken.sandbox, { error: 'no answer' });

  const oldNode = await check(VERIFIED, { nodeVersion: '20.18.0' });
  assert.equal(oldNode.p12.transport, 'curl');
  assert.equal(oldNode.p12.why.reason, 'node');

  const absent = { status: 'absent', reason: 'package', detail: 'not installed' };
  assert.deepEqual((await check(absent)).p12, {
    transport: 'curl',
    why: { kind: 'absent', reason: 'package', detail: 'not installed' },
  });
  const noCurl = await check(absent, { refusal: 'curl verifies too late' });
  assert.deepEqual(noCurl.p12, {
    transport: 'none',
    reason: 'curl-refused',
    detail: 'curl verifies too late',
  });
  assert.equal(noCurl.keychain.reason, 'curl-refused');

  // The PATH's curl is another file than macOS's: the keychain decision probes /usr/bin/curl.
  const probed = [];
  const split = await checkTlsTransports({
    workDir: '/state',
    curl: '/opt/homebrew/bin/curl',
    locate: async () => absent,
    probe: async (curl, { workDir }) => {
      probed.push(curl);
      return {
        curlPath: curl,
        version: 'curl 8.0.0',
        outcomes: [],
        libraries: [],
        problem: curl === KEYCHAIN_CURL ? 'not-in-handshake' : null,
        refusal: curl === KEYCHAIN_CURL ? 'macOS curl verifies too late' : null,
        workDir,
      };
    },
    platform: 'darwin',
    nodeVersion: '22.13.0',
  });
  assert.deepEqual(probed, ['/opt/homebrew/bin/curl', KEYCHAIN_CURL]);
  assert.equal(split.curl.curlPath, '/opt/homebrew/bin/curl');
  assert.equal(split.keychainCurl.curlPath, KEYCHAIN_CURL);
  assert.equal(split.p12.transport, 'curl');
  assert.deepEqual(split.keychain, {
    transport: 'none',
    reason: 'curl-refused',
    detail: 'macOS curl verifies too late',
  });
  // The same file: probed once.
  assert.equal(verified.keychainCurl, verified.curl);

  for (const reason of ['version', 'digest', 'protocol']) {
    const refused = await check({ status: 'refused', reason, detail: 'x' });
    for (const identity of ['p12', 'keychain']) {
      assert.equal(refused[identity].transport, 'none');
      assert.equal(refused[identity].reason, 'helper-refused');
      assert.match(refused[identity].detail, new RegExp(`refused:${reason}`));
    }
  }
});
