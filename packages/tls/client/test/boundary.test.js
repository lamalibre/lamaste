// Failures at the process boundary (tls-client-helper-design.md): each row of the table, with a
// stand-in helper that misbehaves in that way. The Node process dying is in integration.test.js,
// against the real helper.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmodSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import test from 'node:test';

import { connectWith, openHelperStream } from '../dist/connect.js';
import { TlsHelperError } from '../dist/errors.js';
import { alive, layout, scratch, standIn } from './support.js';
import { locateTlsHelper } from '../dist/locate.js';

const FRAME = () => {
  const body = Buffer.from('{"v":1}');
  const framed = Buffer.alloc(4 + body.length);
  framed.writeUInt32BE(body.length);
  body.copy(framed, 4);
  return framed;
};

const OK = { v: 1, ok: true, protocol: 'TLSv1.3', alpn: 'http/1.1' };

async function refusal(promise) {
  const error = await promise.then(
    () => assert.fail('the connection was opened'),
    (e) => e,
  );
  assert.ok(error instanceof TlsHelperError, String(error));
  return error;
}

async function readAll(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}

test('the frame reaches the helper, and is zero-filled once written', async () => {
  const helper = standIn(`
    const { config } = await frame();
    await writeStatus(${JSON.stringify(OK)});
    await out(JSON.stringify(config));
    process.exit(0);
  `);
  const frame = FRAME();
  const socket = await openHelperStream(helper, frame, 5000);
  assert.equal(await readAll(socket), '{"v":1}');
  assert.ok(frame.every((byte) => byte === 0));
  assert.equal(socket.alpnProtocol, 'http/1.1');
  assert.equal(socket.lamasteTls.protocol, 'TLSv1.3');
});

test('no status in time: SIGKILL, helper_timeout', async () => {
  const helper = standIn(`await frame(); setInterval(() => {}, 1000);`);
  const started = Date.now();
  const error = await refusal(openHelperStream(helper, FRAME(), 500));
  assert.equal(error.lamasteTlsCode, 'helper_timeout');
  assert.ok(Date.now() - started < 5000);
});

test('EOF before a whole status, or an exit before ok: helper_exit with the exit', async () => {
  const partial = standIn(
    `await frame(); await out(Buffer.from([0, 0, 0, 40, 123])); process.exit(1);`,
  );
  const error = await refusal(openHelperStream(partial, FRAME(), 5000));
  assert.equal(error.lamasteTlsCode, 'helper_exit');
  assert.equal(error.exitCode, 1);

  const exits = standIn(`process.exit(7);`);
  const exited = await refusal(openHelperStream(exits, FRAME(), 5000));
  assert.equal(exited.lamasteTlsCode, 'helper_exit');
  assert.equal(exited.exitCode, 7);

  const killed = standIn(`await frame(); process.kill(process.pid, 'SIGTERM');`);
  const signalled = await refusal(openHelperStream(killed, FRAME(), 5000));
  assert.equal(signalled.lamasteTlsCode, 'helper_exit');
  assert.equal(signalled.signal, 'SIGTERM');
});

test('a status over 4 KiB, not JSON, with unknown keys or codes: SIGKILL, helper_protocol', async () => {
  const cases = {
    'over 4 KiB': `await out(Buffer.from([0, 0, 0x13, 0x88]));`,
    'not JSON': `const b = Buffer.from('not json'); const p = Buffer.alloc(4); p.writeUInt32BE(b.length); await out(Buffer.concat([p, b]));`,
    'an unknown key': `await writeStatus({ ...${JSON.stringify(OK)}, extra: 1 });`,
    'an unknown code': `await writeStatus({ v: 1, ok: false, code: 'other' });`,
    'an unknown reason': `await writeStatus({ v: 1, ok: false, code: 'untrusted', reason: 'other' });`,
    'errno on another code': `await writeStatus({ v: 1, ok: false, code: 'tls', errno: 'EIO' });`,
    'another version': `await writeStatus({ ...${JSON.stringify(OK)}, v: 2 });`,
  };
  for (const [name, body] of Object.entries(cases)) {
    const helper = standIn(`await frame(); ${body} setInterval(() => {}, 1000);`);
    const error = await refusal(openHelperStream(helper, FRAME(), 5000));
    assert.equal(error.lamasteTlsCode, 'helper_protocol', name);
  }
});

test("a failure status carries the helper's code, reason and errno", async () => {
  const untrusted = standIn(
    `await frame(); await writeStatus({ v: 1, ok: false, code: 'untrusted', reason: 'unknown_issuer' }); process.exit(1);`,
  );
  const error = await refusal(openHelperStream(untrusted, FRAME(), 5000));
  assert.deepEqual([error.lamasteTlsCode, error.reason], ['untrusted', 'unknown_issuer']);
  assert.equal(error.code, 'ERR_LAMASTE_TLS');

  const refusedConnect = standIn(
    `await frame(); await writeStatus({ v: 1, ok: false, code: 'connect', errno: 'ECONNREFUSED' }); process.exit(1);`,
  );
  const connect = await refusal(openHelperStream(refusedConnect, FRAME(), 5000));
  assert.deepEqual([connect.lamasteTlsCode, connect.errno], ['connect', 'ECONNREFUSED']);
});

test('stdout ends after ok: the stream ends on exit 0, is destroyed truncated otherwise', async () => {
  const clean = standIn(
    `await frame(); await writeStatus(${JSON.stringify(OK)}); await out('done'); process.exit(0);`,
  );
  assert.equal(await readAll(await openHelperStream(clean, FRAME(), 5000)), 'done');

  const cut = standIn(
    `await frame(); await writeStatus(${JSON.stringify(OK)}); await out('partial'); process.exit(3);`,
  );
  const socket = await openHelperStream(cut, FRAME(), 5000);
  const error = await readAll(socket).then(
    () => assert.fail('a truncated stream ended cleanly'),
    (e) => e,
  );
  assert.equal(error.lamasteTlsCode, 'truncated');
  assert.equal(error.exitCode, 3);
});

test('bytes the helper sends with its status are not lost', async () => {
  const helper = standIn(`
    await frame();
    const body = Buffer.from(JSON.stringify(${JSON.stringify(OK)}));
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(body.length);
    await out(Buffer.concat([prefix, body, Buffer.from('early bytes')]));
    process.exit(0);
  `);
  assert.equal(await readAll(await openHelperStream(helper, FRAME(), 5000)), 'early bytes');
});

test("a failed stdin write (EPIPE) destroys the stream with the helper's exit", async () => {
  const helper = standIn(`
    await frame();
    await writeStatus(${JSON.stringify(OK)});
    process.stdin.destroy();
    setTimeout(() => process.exit(5), 300);
  `);
  const socket = await openHelperStream(helper, FRAME(), 5000);
  socket.on('data', () => {});
  socket.write(Buffer.alloc(4 * 1024 * 1024));
  const [error] = await once(socket, 'error');
  assert.ok(error instanceof TlsHelperError);
  assert.equal(error.lamasteTlsCode, 'helper_exit');
  assert.equal(error.exitCode, 5);
});

test('destroying the stream kills the helper', async () => {
  const helper = standIn(
    `await frame(); await writeStatus(${JSON.stringify(OK)}); setInterval(() => {}, 1000);`,
  );
  const socket = await openHelperStream(helper, FRAME(), 5000);
  const pid = socket.helperPid;
  assert.ok(alive(pid));
  socket.destroy();
  await once(socket, 'close');
  for (let i = 0; i < 50 && alive(pid); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(alive(pid), false);
});

test('an idle stream emits timeout as a socket does', async () => {
  const helper = standIn(
    `await frame(); await writeStatus(${JSON.stringify(OK)}); setInterval(() => {}, 1000);`,
  );
  const socket = await openHelperStream(helper, FRAME(), 5000);
  socket.setTimeout(100);
  await once(socket, 'timeout');
  socket.destroy();
});

test('stderr: read up to 1 KiB, fixed codes only, the rest discarded', async () => {
  const helper = standIn(`
    await new Promise((r) => process.stderr.write('landlock_unavailable\\nNot A Code\\n', r));
    await new Promise((r) => process.stderr.write('x'.repeat(64 * 1024), r));
    await frame();
    await writeStatus(${JSON.stringify(OK)});
    process.exit(0);
  `);
  const socket = await openHelperStream(helper, FRAME(), 5000);
  await readAll(socket);
  assert.deepEqual(socket.lamasteTls.diagnostics, ['landlock_unavailable']);
});

test('a copy pruned between verification and spawn is written again, once', async () => {
  const { options } = layout();
  const verified = await locateTlsHelper(options);
  assert.equal(verified.status, 'verified');
  const calls = [];
  const locate = async (request) => {
    calls.push(request);
    if (calls.length === 1) {
      rmSync(verified.path);
      return verified;
    }
    return locateTlsHelper({ ...options, ...request });
  };
  // The helper itself refuses this connection (nothing listens): what matters is that it ran.
  const error = await connectWith(locate, {
    host: '127.0.0.1',
    port: 9,
    trust: { system: { files: ['/nonexistent'], dirs: [] } },
    timeouts: { connect: 2000, handshake: 2000 },
  }).then(
    () => assert.fail('connected'),
    (e) => e,
  );
  assert.deepEqual(calls, [{}, { force: true }]);
  assert.ok(error instanceof TlsHelperError, String(error));
  assert.notEqual(error.lamasteTlsCode, 'absent');
});

test('after a failure status the helper is killed, not left running', async () => {
  const helper = standIn(`
    await frame();
    await writeStatus({ v: 1, ok: false, code: 'pin' });
    process.stdout.write(String(process.pid) + '\\n');
    setInterval(() => {}, 1000);
  `);
  const error = await refusal(openHelperStream(helper, FRAME(), 5000));
  assert.equal(error.lamasteTlsCode, 'pin');
  // The stand-in is the only child left of this test: find it by its script path.
  const { execFileSync } = await import('node:child_process');
  let running = true;
  for (let i = 0; i < 100 && running; i++) {
    try {
      execFileSync('pgrep', ['-f', helper]);
      await new Promise((r) => setTimeout(r, 20));
    } catch {
      running = false;
    }
  }
  assert.equal(running, false, 'the helper outlived its failure status');
});

test('a copy the system will not run: absent:exec, or refused:protocol for ENOEXEC', async () => {
  const notExecutable = standIn('');
  chmodSync(notExecutable, 0o644);
  const denied = await refusal(openHelperStream(notExecutable, FRAME(), 5000));
  assert.deepEqual(
    [denied.lamasteTlsCode, denied.reason, denied.errno],
    ['absent', 'exec', 'EACCES'],
  );
  assert.deepEqual([denied.helper.status, denied.helper.reason], ['absent', 'exec']);

  const garbage = path.join(scratch(), 'garbage');
  writeFileSync(garbage, randomBytes(4096), { mode: 0o755 });
  const unknown = await refusal(openHelperStream(garbage, FRAME(), 5000));
  if (process.platform === 'linux') {
    // libuv starts children with execvp, which on ENOEXEC runs the file through /bin/sh: the
    // shell fails on it, so the stream ends before a status. (Locating it, step 6's --version
    // gives no valid answer either: refused:protocol.)
    assert.equal(unknown.lamasteTlsCode, 'helper_exit');
  } else {
    assert.deepEqual([unknown.lamasteTlsCode, unknown.reason], ['refused', 'protocol']);
    assert.deepEqual([unknown.helper.status, unknown.helper.reason], ['refused', 'protocol']);
  }
});

test('a given helper whose copy is gone: absent:exec, with the verdict', async () => {
  const { options } = layout();
  const verified = await locateTlsHelper(options);
  assert.equal(verified.status, 'verified');
  rmSync(verified.path);
  const error = await refusal(
    connectWith(locateTlsHelper, {
      host: '127.0.0.1',
      port: 9,
      trust: { system: { files: ['/nonexistent'], dirs: [] } },
      helper: verified,
    }),
  );
  assert.deepEqual([error.lamasteTlsCode, error.reason], ['absent', 'exec']);
  assert.equal(error.helper.installPath, verified.installPath);
});
