/**
 * The CLI's panel client: a JSON content type only together with a body
 * (a body-less DELETE with the header made Fastify answer 400 and
 * `registry-credential clear`, `tunnels delete`, `sites delete` never ran),
 * and a non-2xx answer surfaces as an error carrying the panel's message.
 * Every call that reaches a listener runs over each transport this install
 * has (`transports.js`): curl behind its probe, and the `lamaste-tls` helper
 * when it is verified here. Nothing secret is a process argument, which
 * other local users can read: curl reads the body on stdin and the P12
 * password from a 0600 config file, the helper both on stdin, and the
 * request's private directory is gone afterwards — also when the CLI is
 * interrupted. The panel is verified against its own certificate: a
 * listener on its port that cannot present it receives no request and not
 * even the client certificate — read from the listener's own TLS trace, so
 * a certificate presented in a handshake that then failed counts too — and
 * nothing is ever run with `-k`. A curl that verifies the panel only after
 * the handshake (`CURL_REFUSAL`) is refused before it runs: on such a curl
 * the curl runs of the tests that expect an answer expect that refusal.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa, execaSync } from 'execa';
import { CurlCallError, CurlTlsRefusedError, resetCurlTlsVerdicts } from '@lamalibre/lamaste';
import {
  FORWARD_SECRET_CIPHERS,
  panelTlsRequest,
  parsePanelAnswer,
  sendPanelRequest,
  transportFailure,
  withRequestDir,
} from '../src/panel-api.js';
import { readPanelIdentity } from '../src/panel-identity.js';
import { standInPanel } from './stand-in-panel.js';
import { traceListener } from './trace-listener.js';
import { TRANSPORTS } from './transports.js';
import { PANEL_ADDRESS, makeTlsFixtures } from './tls-fixtures.js';

const identity = {
  certPath: '/pki/self-signed.pem',
  certificate: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n',
  pin: 'A'.repeat(43) + '=',
  address: PANEL_ADDRESS,
  port: 9292,
};
const base = { identity };
const TOKEN = 'feria_tok_0123456789abcdefSECRET';
const P12_PASSWORD = 'p12-pa"ss\\word-SECRET';

/**
 * On a transport the CLI refuses (a curl its probe refuses): `call` is
 * refused with the documented error and nothing reached `panel`. Returns
 * true then, for the test to stop there.
 */
async function refusedOn(transport, call, panel) {
  if (transport.refusal === null) return false;
  await assert.rejects(call(), (err) => {
    assert.ok(err instanceof CurlTlsRefusedError, err.message);
    assert.equal(err.message, transport.refusal);
    return true;
  });
  if (panel) {
    assert.deepEqual(panel.seen, [], 'no request reached the panel');
    assert.deepEqual(panel.handshakes, [], 'no handshake: no client certificate');
  }
  return true;
}

/** @type {Awaited<ReturnType<typeof makeTlsFixtures>>} */
let tls;
before(async () => {
  tls = await makeTlsFixtures(P12_PASSWORD);
});
after(async () => {
  await tls?.cleanup();
});

test('a request without a body carries no content type and no body', () => {
  const request = panelTlsRequest({ ...base, method: 'DELETE', path: '/api/registry-credential' });
  assert.equal(request.body, null);
  assert.deepEqual(request.headers, { Accept: 'application/json' });
  assert.equal(request.method, 'DELETE');
  assert.equal(request.url, `https://${PANEL_ADDRESS}:9292/api/registry-credential`);
  assert.ok(!('identity' in request), 'the identity is added only when the call is made');
});

test('a path with a dot segment is refused before any transport could resolve it to another route', () => {
  for (const path of ['/api/domains/../activate', '/api/domains/./x', '/api/users/..']) {
    assert.throws(
      () => panelTlsRequest({ ...base, method: 'DELETE', path }),
      /may not have a "\." or "\.\." segment/,
      path,
    );
  }
  // A query value is no path segment.
  panelTlsRequest({ ...base, method: 'GET', path: '/api/sites/x/files?path=../etc' });
});

test('the panel is verified against its own certificate and key, reached on loopback', () => {
  const request = panelTlsRequest({ ...base, method: 'GET', path: '/api/tunnels' });
  assert.deepEqual(request.trust, { anchorsPem: identity.certificate, pinSha256: identity.pin });
  // The certificate names the public address; the call never leaves the machine.
  assert.equal(request.url, `https://${PANEL_ADDRESS}:9292/api/tunnels`);
  assert.equal(request.connectAddress, '127.0.0.1');
  // Forward-secret TLS 1.2 suites only for curl: the server proves its key
  // before the client presents its certificate (the helper offers TLS 1.3 only).
  assert.equal(request.curlCiphers, FORWARD_SECRET_CIPHERS);
  assert.ok(FORWARD_SECRET_CIPHERS.split(':').every((suite) => suite.startsWith('ECDHE+')));
  assert.equal(request.timeoutMs, 30000);
});

test('a body is sent as JSON with its content type', () => {
  const body = { registryUrl: 'https://feria.example.com', auth: { kind: 'token', token: TOKEN } };
  const request = panelTlsRequest({ ...base, method: 'PUT', path: '/api/x', body, timeoutMs: 5 });
  assert.equal(request.body, JSON.stringify(body));
  assert.equal(request.headers['Content-Type'], 'application/json');
  assert.equal(request.timeoutMs, 5);
});

test("a request's directory is private (0700) and removed after success and failure", async () => {
  const listeners = () => [process.listenerCount('SIGINT'), process.listenerCount('SIGTERM')];
  const before = listeners();
  let seen;
  const result = await withRequestDir(async (dir) => {
    seen = dir;
    assert.equal(path.dirname(dir), tmpdir());
    assert.match(path.basename(dir), /^lamalibre-lamaste-panel-/);
    assert.equal((await stat(dir)).mode & 0o777, 0o700);
    // Signal handlers guard the directory while the request runs ...
    assert.deepEqual(listeners(), [before[0] + 1, before[1] + 1]);
    return 'done';
  });
  assert.equal(result, 'done');
  await assert.rejects(stat(seen), { code: 'ENOENT' });
  // ... and are gone with it.
  assert.deepEqual(listeners(), before);

  await assert.rejects(
    withRequestDir(async (dir) => {
      seen = dir;
      throw new Error('the call failed');
    }),
    /the call failed/,
  );
  await assert.rejects(stat(seen), { code: 'ENOENT' });
  assert.deepEqual(listeners(), before);
});

const panelApiUrl = new URL('../src/panel-api.js', import.meta.url).href;

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`${signal} during a request removes its private directory and still ends the CLI by ${signal}`, async () => {
    // A CLI process in the middle of a request: curl's config file exists
    // and the panel has not answered yet.
    const script = `
      import { writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      import { withRequestDir } from ${JSON.stringify(panelApiUrl)};
      await withRequestDir(async (dir) => {
        const configPath = join(dir, 'curl.conf');
        writeFileSync(configPath, 'pass = "SECRET"\\n', { flag: 'wx', mode: 0o600 });
        process.stdout.write(configPath + '\\n');
        await new Promise((resolve) => setTimeout(resolve, 60_000));
      });
    `;
    const child = execa(process.execPath, ['--input-type=module', '-e', script], {
      reject: false,
      cwd: path.dirname(fileURLToPath(import.meta.url)),
    });
    const configPath = await new Promise((resolve, reject) => {
      let out = '';
      child.stdout.on('data', (chunk) => {
        out += chunk;
        if (out.includes('\n')) resolve(out.trim());
      });
      child.once('exit', () => reject(new Error('the CLI process ended before its request')));
    });
    assert.equal((await stat(configPath)).mode & 0o777, 0o600);
    child.kill(signal);
    const result = await child;
    assert.equal(result.signal, signal, 'the process ends by the signal, as without the handlers');
    await assert.rejects(stat(path.dirname(configPath)), { code: 'ENOENT' });
  });
}

/** The requests' private directories present in the temporary directory. */
async function requestDirs() {
  return (await readdir(tmpdir())).filter((name) => name.startsWith('lamalibre-lamaste-panel-'));
}

/** The admin certificate, as the CLI presents it. */
const admin = () => ({ p12Path: tls.p12Path, p12Password: P12_PASSWORD });

for (const transport of TRANSPORTS) {
  const send = (request) => sendPanelRequest(request, { choose: transport.choose });

  test(`${transport.name}: the registry token reaches the verified panel; no command line shows it or the password`, async () => {
    const before = await requestDirs();
    const panel = await standInPanel(tls.panel, () => ({
      status: 200,
      body: '{"configured":true,"owner":"admin"}',
    }));
    try {
      const body = {
        registryUrl: 'https://feria.example.com',
        auth: { kind: 'token', token: TOKEN },
      };
      const call = () =>
        send({
          identity: panel.identity,
          method: 'PUT',
          path: '/api/registry-credential',
          body,
          ...admin(),
        });
      if (await refusedOn(transport, call, panel)) return;
      assert.deepEqual(await call(), { configured: true, owner: 'admin' });

      assert.equal(panel.seen.length, 1);
      const [request] = panel.seen;
      assert.equal(request.method, 'PUT');
      assert.equal(request.url, '/api/registry-credential');
      assert.equal(request.headers['content-type'], 'application/json');
      // The certificate's address, though the call went to loopback.
      assert.equal(request.headers.host, `${PANEL_ADDRESS}:${panel.identity.port}`);
      assert.equal(request.body, JSON.stringify(body));
      // The admin client certificate authenticated the request.
      assert.deepEqual(panel.handshakes, [{ clientCertificate: 'admin' }]);
      // Where `ps` is available, the live curl process is in it — without the
      // token or the password. The helper's command line names no address.
      if (request.commandLines !== null) {
        if (transport.name === 'curl') {
          // The verified binary, by its absolute path, with -q first (no .curlrc).
          assert.ok(request.commandLines.some((line) => /^\/\S*\/curl -q /.test(line)));
        }
        for (const line of request.commandLines) {
          assert.ok(!line.includes(TOKEN), 'the token is not on the command line');
          assert.ok(!line.includes('SECRET'), 'no secret is on the command line');
        }
      }
    } finally {
      panel.server.close();
    }
    assert.deepEqual(await requestDirs(), before, 'the private directory is removed');
  });

  test(`${transport.name}: a body-less request sends no body and no content type; a refusal keeps its message`, async () => {
    const panel = await standInPanel(tls.panel, (req) =>
      req.method === 'DELETE'
        ? { status: 200, body: '{"configured":false,"removed":true}' }
        : { status: 409, body: '{"error":"nope","details":"why"}' },
    );
    try {
      const options = { identity: panel.identity, ...admin() };
      const del = () => send({ ...options, method: 'DELETE', path: '/api/registry-credential' });
      if (await refusedOn(transport, del, panel)) return;
      assert.deepEqual(await del(), { configured: false, removed: true });
      assert.equal(panel.seen[0].body, '');
      assert.equal(panel.seen[0].headers['content-type'], undefined);

      await assert.rejects(
        send({ ...options, method: 'POST', path: '/api/tunnels', body: { port: 3000 } }),
        (err) => {
          assert.equal(err.statusCode, 409);
          assert.equal(err.message, 'POST /api/tunnels failed (HTTP 409): nope: why');
          return true;
        },
      );
      assert.equal(panel.seen[1].body, '{"port":3000}');
    } finally {
      panel.server.close();
    }
  });

  /**
   * Make one request with the registry token to a listener that is not the
   * panel (it presents `presented`, or the panel's certificate with
   * `tlsOptions` the CLI must refuse) and expect it refused before anything
   * reached it: no application data, and no client certificate in any
   * handshake — read from the listener's TLS trace. On a curl the CLI
   * refuses, the refusal comes first; the listener must still have received
   * nothing.
   */
  const expectRefusedBefore = async (presented, tlsOptions = {}) => {
    const listener = await traceListener(presented, tlsOptions);
    try {
      await assert.rejects(
        send({
          identity: { ...(await readPanelIdentity(tls.panel.certPath)), port: listener.port },
          method: 'PUT',
          path: '/api/registry-credential',
          body: { auth: { kind: 'token', token: TOKEN } },
          ...admin(),
        }),
        (err) => {
          if (transport.refusal !== null) {
            assert.equal(err.message, transport.refusal);
          } else {
            assert.ok(
              err.message.startsWith(
                `The listener on 127.0.0.1:${listener.port} did not prove it is the panel: ` +
                  `it must present ${tls.panel.certPath}. Nothing was sent to it.`,
              ),
              err.message,
            );
          }
          assert.ok(!err.message.includes(TOKEN));
          return true;
        },
      );
      assert.equal(
        await listener.clientCertificatePresented(),
        false,
        'no client certificate reached it, in any handshake',
      );
      assert.equal(listener.dataReceived(), false, 'no request reached it');
    } finally {
      listener.close();
    }
  };

  test(`${transport.name}: a listener on the panel's port without the panel's key gets no request and no client certificate`, async () => {
    // Someone else's listener on the port nginx does not hold, with a
    // certificate for the same address.
    await expectRefusedBefore(tls.impostor);
    // And one whose certificate names someone else entirely.
    await expectRefusedBefore(tls.named);
  });

  test(`${transport.name}: a listener offering only RSA key exchange never gets the client certificate`, async () => {
    // The panel's certificate is public. Over TLS 1.2 with RSA key exchange a
    // client presents its certificate before the server has proved it holds
    // the key, so a listener presenting the panel's certificate could collect
    // the admin certificate from the handshake. curl offers forward-secret
    // suites only, the helper TLS 1.3 only — here even the real key gets no
    // handshake that way.
    await expectRefusedBefore(tls.panel, {
      maxVersion: 'TLSv1.2',
      ciphers: 'AES128-GCM-SHA256:AES256-GCM-SHA384',
    });
  });

  test(`${transport.name}: the panel certificate for another address is refused too`, async () => {
    // The right key alone is not enough: the certificate must name the
    // address the CLI asked for, as create-lamaste issues it.
    const panel = await standInPanel(tls.panel);
    try {
      await assert.rejects(
        send({
          identity: { ...panel.identity, address: '198.51.100.9' },
          method: 'GET',
          path: '/api/tunnels',
          ...admin(),
        }),
        transport.refusal === null ? /did not prove it is the panel/ : CurlTlsRefusedError,
      );
      assert.deepEqual(panel.seen, []);
      if (transport.name === 'helper') {
        // The helper checks the name inside the handshake. curl checks it only
        // afterwards — but whoever completed that handshake holds the panel's
        // own key, the only one the request trusts.
        assert.deepEqual(panel.handshakes, [], 'no handshake completed: no client certificate');
      }
    } finally {
      panel.server.close();
    }
  });

  test(`${transport.name}: nothing listening is reported as such`, async () => {
    const probe = net.createServer();
    probe.listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const { port } = probe.address();
    await new Promise((resolve) => probe.close(resolve));
    await assert.rejects(
      send({
        identity: { ...(await readPanelIdentity(tls.panel.certPath)), port },
        method: 'GET',
        path: '/api/tunnels',
        ...admin(),
      }),
      (err) => {
        if (transport.refusal !== null) {
          assert.equal(err.message, transport.refusal);
          return true;
        }
        assert.ok(
          err.message.startsWith(`Nothing listens on 127.0.0.1:${port} — is nginx running?`),
          err.message,
        );
        return true;
      },
    );
  });
}

test('a refused helper refuses the call before anything connects', async () => {
  const panel = await standInPanel(tls.panel);
  try {
    await assert.rejects(
      sendPanelRequest(
        { identity: panel.identity, method: 'GET', path: '/api/tunnels', ...admin() },
        {
          choose: {
            locate: async () => ({ status: 'refused', reason: 'digest', detail: 'a test refusal' }),
            verifyCurl: async () => assert.fail('no curl is taken when the helper is refused'),
          },
        },
      ),
      (err) => err.code === 'ERR_LAMASTE_TLS' && err.lamasteTlsCode === 'refused',
    );
    assert.deepEqual(panel.seen, []);
    assert.deepEqual(panel.handshakes, []);
  } finally {
    panel.server.close();
  }
});

test('a curl that presents its certificate before verifying is never run with the admin certificate', async () => {
  // A stand-in curl that presents its client certificate to a server it
  // cannot verify (what curl 8.17–8.23 with OpenSSL does) and records how it
  // is called: with the helper absent, the CLI probes it, refuses with the
  // documented error, and never runs it against the panel.
  const dir = await mkdtemp(path.join(tmpdir(), 'lamaste-cli-fake-curl-'));
  const log = path.join(dir, 'calls');
  const fake = path.join(dir, 'curl');
  await writeFile(
    fake,
    `#!${process.execPath}
const fs = require('node:fs');
const tls = require('node:tls');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
if (args[0] === '-V') { console.log('curl 8.18.0 (x86_64-pc-linux-gnu) libcurl/8.18.0 OpenSSL/3.5.5 zlib/1.3.1'); process.exit(0); }
const url = new URL(args[args.length - 1]);
if (!args.includes('--cert')) {
  // Reading its shared objects (Linux): connect and wait.
  require('node:net').connect(Number(url.port), url.hostname).on('error', () => process.exit(7));
  setTimeout(() => process.exit(28), 20000);
  return;
}
const get = (flag) => args[args.indexOf(flag) + 1];
const socket = tls.connect({ host: url.hostname, port: Number(url.port), rejectUnauthorized: false,
  cert: fs.readFileSync(get('--cert')), key: fs.readFileSync(get('--key')) });
socket.on('secureConnect', () => { socket.end(); setTimeout(() => process.exit(60), 50); });
socket.on('error', () => process.exit(60));
`,
    { mode: 0o755 },
  );
  const script = `
    import { sendPanelRequest } from ${JSON.stringify(panelApiUrl)};
    const choose = {
      locate: async () => ({ status: 'absent', reason: 'package', detail: 'test' }),
      warn: () => {},
    };
    try {
      await sendPanelRequest({ identity: { certPath: '/nonexistent.pem', certificate: 'x',
        pin: ${JSON.stringify('A'.repeat(43) + '=')}, address: '203.0.113.7', port: 9 },
        method: 'GET', path: '/api/tunnels', p12Path: '/nonexistent.p12', p12Password: 'x' },
        { choose });
      console.log('ANSWERED');
    } catch (err) { console.log(JSON.stringify({ name: err.name, code: err.code, message: err.message })); }
  `;
  try {
    const result = await execa(process.execPath, ['--input-type=module', '-e', script], {
      cwd: path.dirname(fileURLToPath(import.meta.url)),
      env: { PATH: `${dir}:${process.env.PATH}` },
    });
    const refused = JSON.parse(result.stdout.trim());
    assert.equal(refused.name, 'CurlTlsRefusedError');
    assert.equal(refused.code, 'curl_verifies_after_handshake');
    assert.match(refused.message, /curl 8\.18\.0, OpenSSL\/3\.5\.5/);
    assert.match(refused.message, /presented a client certificate to a server it could not verify/);
    assert.match(refused.message, /curl 8\.24\.0 or later/);
    const calls = (await readFile(log, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.deepEqual(calls[0], ['-V']);
    assert.equal(
      calls.length,
      1 + (process.platform === 'linux' ? 5 : 4),
      'its version, then (Linux) its shared objects, a verify and a control run per protocol',
    );
    for (const call of calls.slice(1)) {
      assert.equal(call[0], '-q', 'no .curlrc');
      assert.match(call[call.length - 1], /^https:\/\/127\.0\.0\.1:\d+\/$/);
      assert.ok(!call.includes('-K'), 'never with the admin certificate');
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
    resetCurlTlsVerdicts();
  }
});

test("a failed call says what failed in the panel's terms, never a command line", () => {
  const request = { p12Path: '/pki/client.p12', timeoutMs: 30000 };
  const id = { certPath: '/pki/self-signed.pem', port: 9292 };
  const curlRun = (exitCode, stderr = '') => new CurlCallError(exitCode, null, stderr);
  const helperRun = (lamasteTlsCode, errno) =>
    Object.assign(new Error(`the helper: ${lamasteTlsCode}`), {
      code: 'ERR_LAMASTE_TLS',
      lamasteTlsCode,
      errno,
    });
  const notThePanel = /^The listener on 127\.0\.0\.1:9292 did not prove it is the panel/;

  const untrusted = transportFailure(
    curlRun(
      60,
      'curl: (60) SSL certificate problem: self signed certificate\nMore details here: …',
    ),
    id,
    request,
  );
  assert.match(untrusted.message, notThePanel);
  assert.match(untrusted.message, /\(More details here: …\)$/);
  assert.equal(untrusted.curlExitCode, 60);
  assert.match(transportFailure(curlRun(7), id, request).message, /^Nothing listens/);
  assert.match(
    transportFailure(curlRun(58, 'curl: (58) could not load PEM client certificate'), id, request)
      .message,
    /^The admin client certificate \/pki\/client\.p12 could not be used \(curl: \(58\)/,
  );
  assert.equal(
    transportFailure(curlRun(28), id, request).message,
    'The panel did not answer within 30 s',
  );
  assert.equal(transportFailure(curlRun(3), id, request).message, 'curl failed (exit 3)');

  for (const code of ['untrusted', 'pin', 'name', 'expired', 'tls']) {
    const err = transportFailure(helperRun(code), id, request);
    assert.match(err.message, notThePanel, code);
    assert.equal(err.tlsCode, code);
  }
  assert.match(
    transportFailure(helperRun('connect', 'ECONNREFUSED'), id, request).message,
    /^Nothing listens on 127\.0\.0\.1:9292/,
  );
  assert.equal(
    transportFailure(helperRun('connect', 'EHOSTUNREACH'), id, request).message,
    'Could not connect to 127.0.0.1:9292 (EHOSTUNREACH)',
  );
  assert.match(
    transportFailure(helperRun('identity'), id, request).message,
    /^The admin client certificate \/pki\/client\.p12 could not be used$/,
  );
  for (const code of ['timeout', 'helper_timeout']) {
    assert.equal(
      transportFailure(helperRun(code), id, request).message,
      'The panel did not answer within 30 s',
    );
  }
  const timedOut = Object.assign(new Error('aborted'), { name: 'TimeoutError' });
  assert.equal(
    transportFailure(timedOut, id, request).message,
    'The panel did not answer within 30 s',
  );
  // A refusal of the transport, and anything else, is left as it is.
  const refused = helperRun('refused');
  assert.equal(transportFailure(refused, id, request), refused);
  const other = new RangeError('the response body is larger than 16 bytes');
  assert.equal(transportFailure(other, id, request), other);
});

/** The panel's answer `text`, then its status on a line of its own. */
function answerOf(raw, method, path) {
  const split = raw.lastIndexOf('\n');
  return parsePanelAnswer(Number(raw.slice(split + 1)), raw.slice(0, split), method, path);
}

test('a 2xx answer resolves to the JSON body; an empty 2xx body is {}', () => {
  assert.deepEqual(answerOf('{"configured":false,"removed":true}\n200', 'DELETE', '/x'), {
    configured: false,
    removed: true,
  });
  assert.deepEqual(answerOf('\n204', 'DELETE', '/x'), {});
});

test("a non-2xx answer throws with the panel's error and details", () => {
  assert.throws(
    () =>
      answerOf(
        '{"error":"Body cannot be empty when content-type is set to \'application/json\'"}\n400',
        'DELETE',
        '/api/registry-credential',
      ),
    (err) => {
      assert.equal(err.statusCode, 400);
      assert.match(
        err.message,
        /DELETE \/api\/registry-credential failed \(HTTP 400\): Body cannot be empty/,
      );
      return true;
    },
  );
  assert.throws(
    () => answerOf('{"error":"nope","details":"why"}\n409', 'POST', '/p'),
    /HTTP 409\): nope: why/,
  );
  // A non-JSON error body (nginx HTML, say) is still reported.
  assert.throws(
    () => answerOf('<html>502</html>\n502', 'GET', '/p'),
    /HTTP 502\): <html>502<\/html>/,
  );
});

test('a refusal keeps its code, reasons and operation id for the caller to act on', () => {
  assert.throws(
    () =>
      answerOf(
        JSON.stringify({
          error: 'Agent "vm1" cannot host plugin "fx": The app host helper is not enabled',
          code: 'agent_not_eligible',
          reasons: ['The app host helper is not enabled on the agent', 42],
        }) + '\n409',
        'POST',
        '/api/plugins/fx/hosting',
      ),
    (err) => {
      assert.equal(err.statusCode, 409);
      assert.equal(err.code, 'agent_not_eligible');
      assert.deepEqual(err.reasons, ['The app host helper is not enabled on the agent']);
      assert.equal(err.operationId, undefined);
      return true;
    },
  );
  assert.throws(
    () =>
      answerOf(
        '{"error":"Plugin \\"fx\\" has an operation in progress","operationId":"op-1"}\n409',
        'DELETE',
        '/api/plugins/fx',
      ),
    (err) => {
      assert.equal(err.operationId, 'op-1');
      assert.equal(err.code, undefined);
      assert.equal(err.reasons, undefined);
      return true;
    },
  );
});

test('a failed validation names what to correct, not just that it failed', () => {
  assert.throws(
    () =>
      answerOf(
        JSON.stringify({
          error: 'Validation failed',
          details: {
            issues: [
              {
                path: ['durationMinutes'],
                message: 'A push-install window is open 5 to 480 minutes',
              },
            ],
          },
        }) + '\n400',
        'POST',
        '/api/plugins/push-install/enable/vm1',
      ),
    /HTTP 400\): Validation failed: durationMinutes: A push-install window is open 5 to 480 minutes$/,
  );
  // Details that are neither a string nor issues are left out, never "[object Object]".
  assert.throws(
    () => answerOf('{"error":"Internal server error","details":{"x":1}}\n500', 'GET', '/p'),
    /HTTP 500\): Internal server error$/,
  );
});

test('a refused brand keeps its field errors as a list, a refused image its reason', () => {
  assert.throws(
    () =>
      answerOf(
        JSON.stringify({
          error: 'The brand fields are not valid',
          code: 'invalid_branding',
          errors: [
            { field: 'accent', message: 'must be a colour as #rrggbb (lower case)' },
            { field: '', message: 'must be an object' },
            { field: 7, message: 'dropped: not a field name' },
            'dropped: not an entry',
          ],
        }) + '\n400',
        'PUT',
        '/api/domains/codelama.com.tr/branding',
      ),
    (err) => {
      assert.equal(err.code, 'invalid_branding');
      assert.deepEqual(err.errors, [
        { field: 'accent', message: 'must be a colour as #rrggbb (lower case)' },
        { field: '', message: 'must be an object' },
      ]);
      assert.equal(err.reason, undefined);
      return true;
    },
  );
  assert.throws(
    () =>
      answerOf(
        '{"error":"The logo must be a PNG (no SVG, no JPEG)","code":"invalid_image","reason":"not_png"}\n400',
        'PUT',
        '/api/domains/codelama.com.tr/branding/logo',
      ),
    (err) => {
      assert.equal(err.reason, 'not_png');
      assert.equal(err.errors, undefined);
      return true;
    },
  );
  // A reason that is not a string, and an errors list with nothing of the shape, are left out.
  assert.throws(
    () => answerOf('{"error":"x","reason":7,"errors":[1,"two"]}\n400', 'PUT', '/p'),
    (err) => {
      assert.equal(err.reason, undefined);
      assert.equal(err.errors, undefined);
      return true;
    },
  );
});

test("a refused settings change keeps each field's message, the revision and the hosting", () => {
  assert.throws(
    () =>
      answerOf(
        JSON.stringify({
          error: 'Invalid settings',
          errors: {
            retries: 'Must be at most 10',
            _: 'The body carries only revision, values and secrets',
            'not a key': 'dropped: not a key a setting can have',
            __proto__x: 'dropped too',
            region: { message: 'dropped: not a string' },
          },
        }) + '\n400',
        'PUT',
        '/api/plugins/fx/settings',
      ),
    (err) => {
      assert.equal(err.statusCode, 400);
      assert.equal(err.message, 'PUT /api/plugins/fx/settings failed (HTTP 400): Invalid settings');
      assert.deepEqual(err.errors, {
        retries: 'Must be at most 10',
        _: 'The body carries only revision, values and secrets',
      });
      assert.equal(err.revision, undefined);
      assert.equal(err.hosting, undefined);
      return true;
    },
  );
  assert.throws(
    () =>
      answerOf(
        '{"error":"The settings changed","code":"revision_mismatch","revision":7}\n409',
        'PUT',
        '/api/plugins/fx/settings',
      ),
    (err) => {
      assert.equal(err.code, 'revision_mismatch');
      assert.equal(err.revision, 7);
      assert.equal(err.errors, undefined);
      return true;
    },
  );
  const hosting = { agentLabel: 'vm1', phase: 'active', state: 'down', reason: 'tunnel' };
  assert.throws(
    () =>
      answerOf(
        JSON.stringify({ error: 'offline', code: 'hosting_offline', hosting }) + '\n503',
        'PUT',
        '/api/plugins/fx/settings',
      ),
    (err) => {
      assert.equal(err.code, 'hosting_offline');
      assert.deepEqual(err.hosting, hosting);
      return true;
    },
  );
  // Not hosted at all: the hosting is null, and still carried.
  assert.throws(
    () =>
      answerOf('{"error":"not hosted","code":"hosting_offline","hosting":null}\n503', 'PUT', '/p'),
    (err) => err.hosting === null,
  );
  // Errors with nothing usable, a negative revision and a non-object hosting are left out.
  assert.throws(
    () =>
      answerOf(
        '{"error":"x","errors":{"bad key":"m"},"revision":-1,"hosting":"vm1"}\n409',
        'PUT',
        '/p',
      ),
    (err) =>
      err.errors === undefined && err.revision === undefined && !Object.hasOwn(err, 'hosting'),
  );
});

for (const [version, flag] of [
  ['TLSv1.2', '-tls1_2'],
  ['TLSv1.3', '-tls1_3'],
]) {
  test(`the trace listener sees a certificate presented over ${version}, and none when none is`, async () => {
    // openssl s_client presents its certificate whatever it thinks of the
    // server (it reports a failed verification and goes on). The capture the
    // tests above rely on must see that — over TLS 1.3 too, where the
    // client's Certificate message is encrypted — and must not see one that
    // was never sent.
    const client = await makeClientPem();
    const dir = await mkdtemp(path.join(tmpdir(), 'trace-self-check-'));
    try {
      await writeFile(path.join(dir, 'client.pem'), client.cert, { mode: 0o600 });
      await writeFile(path.join(dir, 'client.key'), client.key, { mode: 0o600 });
      for (const presenting of [true, false]) {
        const listener = await traceListener(tls.impostor, {
          minVersion: version,
          maxVersion: version,
        });
        try {
          await execa(
            'openssl',
            [
              's_client',
              flag,
              '-connect',
              `127.0.0.1:${listener.port}`,
              '-CAfile',
              tls.panel.certPath,
              ...(presenting
                ? ['-cert', path.join(dir, 'client.pem'), '-key', path.join(dir, 'client.key')]
                : []),
            ],
            { input: '', reject: false, timeout: 10_000 },
          );
          // The listener's own side, not s_client's text (whose summary
          // lines differ between OpenSSL releases).
          assert.deepEqual(await listener.negotiatedProtocols(), [version]);
          assert.equal(
            await listener.clientCertificatePresented(),
            presenting,
            `${version}, ${presenting ? 'presenting' : 'presenting none'}`,
          );
        } finally {
          listener.close();
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

/** The admin client certificate and key as PEM (the fixtures keep them in the P12). */
async function makeClientPem() {
  const out = await execa(
    'openssl',
    ['pkcs12', '-in', tls.p12Path, '-nodes', '-passin', 'stdin', ...legacyFlag()],
    { input: `${P12_PASSWORD}\n` },
  );
  const cert = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(out.stdout)?.[0];
  const key = /-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA )?PRIVATE KEY-----/.exec(
    out.stdout,
  )?.[0];
  assert.ok(cert && key, 'the P12 holds the certificate and key');
  return { cert, key };
}

/** OpenSSL 3 and later need -legacy for the fixtures' SHA-1/3DES P12; LibreSSL has no such flag. */
function legacyFlag() {
  return /^OpenSSL [3-9]/.test(execaSyncVersion()) ? ['-legacy'] : [];
}

function execaSyncVersion() {
  return execaSync('openssl', ['version']).stdout;
}
