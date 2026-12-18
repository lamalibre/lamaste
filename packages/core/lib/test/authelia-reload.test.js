/**
 * How the panel learns that Authelia loaded the users.yml it wrote: the
 * lines Authelia logs for a reload and for a failed one (core
 * server/authelia-reload.ts; the root helper lamaste-priv carries the same
 * patterns, held to the same case table by create-lamaste's tests).
 *
 * The lines are Authelia's — pinned against verbatim copies of the code
 * that writes them, at the release Lamaste pins (fixtures/authelia-<pin>/,
 * see its SOURCES.md). Bumping AUTHELIA_RELEASE without refreshing them
 * fails here: a release that logs a reload differently would leave every
 * change of users.yml unconfirmed.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  AUTHELIA_LOG_FILE,
  AUTHELIA_RELOAD_WAIT_MAX_MS,
  AUTHELIA_USERS,
  AUTHELIA_USERS_RELOADED_MESSAGE,
  AUTHELIA_USERS_RELOAD_COOLDOWN_MS,
  AUTHELIA_USERS_RELOAD_FAILED_MESSAGE,
  autheliaLogOffset,
  classifyAutheliaLogLine,
  ensureUsersFileWatched,
  usersFileWatched,
  waitForAutheliaReload,
} from '../dist/server/index.js';
import { AUTHELIA_RELEASE } from '../dist/index.js';

const PINNED = AUTHELIA_RELEASE.version;
const fixture = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const upstream = (file) => readFile(fixture(`authelia-${PINNED}/${file}`), 'utf-8');
const readJson = async (name) => JSON.parse(await readFile(fixture(name), 'utf-8'));

test('the pinned Authelia logs a users.yml reload, and a failed one, as the panel matches them', async () => {
  const watcher = await upstream('internal/service/file_watcher.go');
  const handleEvent = watcher.slice(watcher.indexOf('func (service *FileWatcher) handleEvent('));
  assert.ok(handleEvent.length > 0, 'handleEvent is where the pinned release reloads users.yml');
  // Both outcomes carry the event's file and operation as fields.
  assert.match(
    handleEvent,
    /log := service\.log\.WithFields\(map\[string\]any\{logFieldFile: event\.Name, logFieldOP: event\.Op\}\)/,
  );
  // A replaced file (the panel writes users.yml by rename: a Create) reloads it.
  assert.match(handleEvent, /event\.Op&fsnotify\.Create == fsnotify\.Create:/);
  assert.ok(handleEvent.includes(`log.Info("${AUTHELIA_USERS_RELOADED_MESSAGE}")`));
  assert.ok(
    handleEvent.includes(`log.WithError(err).Error("${AUTHELIA_USERS_RELOAD_FAILED_MESSAGE}")`),
  );
  // The watcher's own fields: service=watcher watcher=<name>, and users.yml's is "users".
  assert.match(watcher, /NewFileWatcher\("users", config\.AuthenticationBackend\.File\.Path/);
  const consts = await upstream('internal/service/const.go');
  assert.match(consts, /logFieldService\s+= "service"/);
  assert.match(consts, /logFieldFile\s+= "file"/);
  assert.match(consts, /logFieldOP\s+= "op"/);
  assert.match(consts, /serviceTypeWatcher = "watcher"/);
});

test("the pinned Authelia drops a change within its cooldown — the panel's constant", async () => {
  const provider = await upstream('internal/authentication/file_user_provider.go');
  assert.match(
    provider,
    /if now\.Before\(p\.timeoutReload\) \{\n\t\treturn false, &errReload\{err: ErrWatcherCooldown\}/,
  );
  assert.match(provider, /p\.timeoutReload = now\.Add\(time\.Second \/ 2\)/);
  assert.equal(AUTHELIA_USERS_RELOAD_COOLDOWN_MS, 500);
  // A failed load sets no cooldown: the panel's next write of the file is reloaded.
  assert.match(
    provider,
    /default:\n\t\treturn false, &errReload\{err: fmt\.Errorf\("failed to reload: %w", err\), critical: true\}/,
  );
});

test('lines seen on a relay running the pinned Authelia read as a reload and a failed one', async () => {
  const seen = await readJson(`authelia-${PINNED}-users-reload.json`);
  assert.equal(seen.authelia, PINNED);
  assert.equal(classifyAutheliaLogLine(seen.logged.reloaded), 'reloaded');
  assert.equal(classifyAutheliaLogLine(seen.logged.failed), 'failed');
  assert.ok(seen.logged.reloaded.includes(` file=${AUTHELIA_USERS} `));
});

test("the log's lines read as the case table says — whole lines only", async () => {
  const { cases } = await readJson('authelia-reload-line-cases.json');
  assert.ok(cases.length >= 20);
  for (const c of cases) assert.equal(classifyAutheliaLogLine(c.line), c.is, c.why);
});

/** A configuration holding users.yml as Lamaste needs, logging where the panel reads. */
function heldConfig() {
  return {
    log: { level: 'info', file_path: AUTHELIA_LOG_FILE },
    authentication_backend: {
      file: { path: AUTHELIA_USERS, watch: true },
      refresh_interval: 'always',
      password_change: { disable: true },
      password_reset: { disable: true },
    },
  };
}

test('users.yml is held as Lamaste needs only while Authelia logs its reloads where the panel reads them', () => {
  assert.equal(AUTHELIA_LOG_FILE, '/var/log/authelia/authelia.log');
  assert.equal(usersFileWatched(heldConfig()), true);
  for (const level of ['debug', 'trace', undefined]) {
    const c = heldConfig();
    c.log.level = level;
    assert.equal(usersFileWatched(c), true, String(level));
  }
  const text = heldConfig();
  text.log.format = 'text';
  assert.equal(usersFileWatched(text), true);
  for (const [why, change] of [
    ['no log section', (c) => delete c.log],
    ['the log elsewhere', (c) => (c.log.file_path = '/tmp/authelia.log')],
    ['no log file (stdout)', (c) => delete c.log.file_path],
    ['warn: reloads unlogged', (c) => (c.log.level = 'warn')],
    ['error: reloads unlogged', (c) => (c.log.level = 'error')],
    ['JSON lines', (c) => (c.log.format = 'json')],
  ]) {
    const c = heldConfig();
    change(c);
    assert.equal(usersFileWatched(c), false, why);
    ensureUsersFileWatched(c);
    assert.equal(usersFileWatched(c), true, why);
    assert.equal(c.log.file_path, AUTHELIA_LOG_FILE, why);
  }
  // A finer level is kept; another setting of the section is kept.
  const debug = heldConfig();
  debug.log = { level: 'debug', keep_stdout: true };
  ensureUsersFileWatched(debug);
  assert.deepEqual(debug.log, { level: 'debug', keep_stdout: true, file_path: AUTHELIA_LOG_FILE });
});

/** An exec that records its calls and answers `stdout`. */
function fakeExec(stdout) {
  const calls = [];
  const exec = async (file, args, options) => {
    calls.push({ file, args, options });
    return { stdout, stderr: '', exitCode: 0 };
  };
  return { exec, calls };
}

test('autheliaLogOffset asks the helper, and takes nothing but a decimal answer', async () => {
  const ok = fakeExec('4096\n');
  assert.equal(await autheliaLogOffset(ok.exec), 4096);
  assert.deepEqual(ok.calls[0].args, ['/usr/local/sbin/lamaste-priv', 'authelia-reload', 'offset']);
  assert.equal(ok.calls[0].file, 'sudo');
  for (const bad of ['', '-1', '01', 'x', '12 13', '1e3']) {
    await assert.rejects(
      autheliaLogOffset(fakeExec(bad).exec),
      /something else/,
      JSON.stringify(bad),
    );
  }
});

test('waitForAutheliaReload passes a bounded wait, and reads only the three answers', async () => {
  const ok = fakeExec('reloaded 5120\n');
  assert.deepEqual(await waitForAutheliaReload(4096, 1500, ok.exec), {
    outcome: 'reloaded',
    offset: 5120,
  });
  assert.deepEqual(ok.calls[0].args, [
    '/usr/local/sbin/lamaste-priv',
    'authelia-reload',
    'wait',
    '4096',
    '1500',
  ]);
  assert.ok(ok.calls[0].options.timeout > 1500);
  assert.deepEqual(await waitForAutheliaReload(0, 10, fakeExec('failed 77').exec), {
    outcome: 'failed',
    offset: 77,
  });
  assert.deepEqual(await waitForAutheliaReload(0, 10, fakeExec('timeout 0').exec), {
    outcome: 'timeout',
    offset: 0,
  });
  for (const bad of ['', 'reloaded', 'reloaded x', 'ok 1', 'reloaded 1 2', 'time="…" level=info']) {
    await assert.rejects(
      waitForAutheliaReload(0, 10, fakeExec(bad).exec),
      /something else/,
      JSON.stringify(bad),
    );
  }
  for (const [offset, wait] of [
    [-1, 10],
    [1.5, 10],
    [0, 0],
    [0, AUTHELIA_RELOAD_WAIT_MAX_MS + 1],
    [0, 2.5],
  ]) {
    await assert.rejects(waitForAutheliaReload(offset, wait, fakeExec('reloaded 1').exec));
  }
});
