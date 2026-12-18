/**
 * Authelia's log rotation (src/lib/authelia-logrotate.js): by copy and
 * truncate, so the panel keeps reading Authelia's reload lines in the same
 * file; never a second rule for the log (logrotate would refuse its whole
 * configuration) — whether one exists is logrotate's own dry run's answer —
 * and a rule that renames it reported.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  AUTHELIA_LOGROTATE_NAME,
  debugOutputCoversAutheliaLog,
  renderAutheliaLogrotate,
  ruleCopiesAndTruncates,
} from '../src/lib/authelia-logrotate.js';

const LOG = '/var/log/authelia/authelia.log';

/**
 * A stand-in for `logrotate -d -s <state> <file>`: what logrotate would
 * print for the file, by the rules `covers` says it holds (logrotate's own
 * glob matching is the point — the test only says its outcome).
 */
function fakeLogrotate(covers, calls = []) {
  return async (args) => {
    calls.push(args);
    assert.equal(args[0], '-d', 'a dry run only');
    assert.equal(args[1], '-s', 'never the system state file');
    const file = args[3];
    const considered = covers.has(path.basename(file)) ? LOG : '/var/log/nginx/access.log';
    return {
      exitCode: 0,
      all: `reading config file ${file}\nHandling 1 logs\n\nrotating pattern: x  after 1 days\nconsidering log ${considered}\n  log does not need rotating\n`,
    };
  };
}

test('the rule copies and truncates the fixed log, bounded, as Authelia’s account', () => {
  const rule = renderAutheliaLogrotate({ user: 'lamaste-authelia', group: 'lamaste-authelia' });
  assert.match(rule, /^\/var\/log\/authelia\/authelia\.log \{$/m);
  for (const line of [
    'copytruncate',
    'rotate 14',
    'maxsize 50M',
    'su lamaste-authelia lamaste-authelia',
  ]) {
    assert.ok(
      rule.split('\n').some((l) => l.trim() === line),
      line,
    );
  }
  assert.equal(/^\s*create\b/m.test(rule), false, 'never create: that renames');
  assert.equal(ruleCopiesAndTruncates(rule), true);
  assert.equal(ruleCopiesAndTruncates('/x {\n # copytruncate\n daily\n}\n'), false);
});

test('whether a rule rotates the log is logrotate’s answer, read from its dry run', () => {
  assert.equal(debugOutputCoversAutheliaLog(`considering log ${LOG}\n`), true);
  assert.equal(debugOutputCoversAutheliaLog(`  considering log ${LOG}\n`), true);
  assert.equal(debugOutputCoversAutheliaLog(`considering log ${LOG}.1\n`), false);
  assert.equal(debugOutputCoversAutheliaLog('considering log /var/log/nginx/access.log\n'), false);
  assert.equal(debugOutputCoversAutheliaLog(`error: ${LOG}: nothing\n`), false);
});

test('installed once and idempotent; another copytruncate rule kept; a renaming one reported; never through a link', async () => {
  const { ensureAutheliaLogrotate } = await import('../src/lib/authelia-logrotate.js');
  const dir = await mkdtemp(path.join(tmpdir(), 'logrotate-'));
  try {
    const owner = {
      user: 'lamaste-authelia',
      group: 'lamaste-authelia',
      dir,
      // root in the installer; the test's own account here
      fileOwner: { uid: process.getuid(), gid: process.getgid() },
    };
    const covers = new Set();
    const calls = [];
    owner.run = fakeLogrotate(covers, calls);
    await writeFile(path.join(dir, 'nginx'), '/var/log/nginx/*.log {\n daily\n}\n');
    assert.deepEqual(await ensureAutheliaLogrotate(owner), { changed: true });
    const file = path.join(dir, AUTHELIA_LOGROTATE_NAME);
    assert.equal((await stat(file)).mode & 0o777, 0o644);
    assert.deepEqual(await ensureAutheliaLogrotate(owner), { changed: false });
    // Each other file asked alone; ours never.
    assert.ok(calls.every((args) => path.basename(args[3]) !== AUTHELIA_LOGROTATE_NAME));
    assert.ok(calls.some((args) => args[3] === path.join(dir, 'nginx')));

    // An operator's rule logrotate says covers the log — a glob no path
    // match would have seen: kept, and ours (from an earlier install)
    // taken away, since two rules for one file stop logrotate altogether.
    await writeFile(path.join(dir, 'everything'), '/var/log/*/*.log {\n copytruncate\n}\n');
    covers.add('everything');
    assert.deepEqual(await ensureAutheliaLogrotate(owner), {
      changed: false,
      kept: path.join(dir, 'everything'),
    });
    await assert.rejects(stat(file), { code: 'ENOENT' });

    // One that renames: reported.
    await writeFile(path.join(dir, 'everything'), '/var/log/*/*.log {\n daily\n}\n');
    const renaming = await ensureAutheliaLogrotate(owner);
    assert.match(renaming.warning, /without copytruncate/);
    await rm(path.join(dir, 'everything'));
    covers.delete('everything');

    // logrotate cannot be run: ours, the rule it will read once it can.
    owner.run = async () => ({ exitCode: undefined, failed: true, code: 'ENOENT' });
    assert.deepEqual(await ensureAutheliaLogrotate(owner), { changed: true });
    await rm(file);
    owner.run = fakeLogrotate(covers);
    await symlink('/etc/passwd', file);
    await ensureAutheliaLogrotate(owner);
    assert.equal(
      await readFile('/etc/passwd', 'utf8').then((t) => t.includes('copytruncate')),
      false,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an operator’s glob rule is seen before Authelia has written its log: the log is created empty first, never replacing one', async () => {
  const { ensureAutheliaLogrotate } = await import('../src/lib/authelia-logrotate.js');
  const dir = await mkdtemp(path.join(tmpdir(), 'logrotate-'));
  const logDir = await mkdtemp(path.join(tmpdir(), 'authelia-log-'));
  const logFile = path.join(logDir, 'authelia.log');
  try {
    await writeFile(path.join(dir, 'everything'), '/var/log/*/*.log {\n copytruncate\n}\n');
    // As logrotate: a glob matches only files that exist.
    const run = async (args) => {
      let exists = true;
      await stat(logFile).catch(() => {
        exists = false;
      });
      const considered = path.basename(args[3]) === 'everything' && exists ? LOG : '/nothing';
      return { exitCode: 0, all: `considering log ${considered}\n` };
    };
    const me = { uid: process.getuid(), gid: process.getgid() };
    const opts = {
      user: 'lamaste-authelia',
      group: 'lamaste-authelia',
      dir,
      fileOwner: me,
      run,
      logFile,
      logOwner: me,
    };
    assert.deepEqual(await ensureAutheliaLogrotate(opts), {
      changed: false,
      kept: path.join(dir, 'everything'),
    });
    const made = await stat(logFile);
    assert.equal(made.size, 0);
    assert.equal(made.mode & 0o777, 0o600);
    await assert.rejects(stat(path.join(dir, AUTHELIA_LOGROTATE_NAME)), { code: 'ENOENT' });

    // A log that exists is left as it is.
    await writeFile(logFile, 'level=info msg="Reloaded successfully"\n');
    await ensureAutheliaLogrotate(opts);
    assert.match(await readFile(logFile, 'utf8'), /Reloaded successfully/);

    // A link in the log's place is not followed, and nothing is made through it.
    await rm(logFile);
    const target = path.join(logDir, 'elsewhere');
    await symlink(target, logFile);
    await ensureAutheliaLogrotate(opts);
    await assert.rejects(stat(target), { code: 'ENOENT' });
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(logDir, { recursive: true, force: true });
  }
});

test('the server CLI’s uninstall removes the rule create-lamaste installs', async () => {
  const uninstall = await readFile(
    new URL('../../../server/cli/src/commands/uninstall.js', import.meta.url),
    'utf8',
  );
  assert.ok(uninstall.includes(`'/etc/logrotate.d/${AUTHELIA_LOGROTATE_NAME}'`));
});

test('without /etc/logrotate.d: a warning, nothing written', async () => {
  const { ensureAutheliaLogrotate } = await import('../src/lib/authelia-logrotate.js');
  const result = await ensureAutheliaLogrotate({
    user: 'lamaste-authelia',
    group: 'lamaste-authelia',
    dir: path.join(tmpdir(), `no-logrotate-${process.pid}`),
  });
  assert.equal(result.changed, false);
  assert.match(result.warning, /not rotated/);
});
