/**
 * Authelia's log rotation (src/lib/authelia-logrotate.js): by copy and
 * truncate, so the panel keeps reading Authelia's reload lines in the same
 * file; never a second rule for the log (logrotate would refuse its whole
 * configuration), and a rule that renames it reported.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  AUTHELIA_LOGROTATE_NAME,
  renderAutheliaLogrotate,
  ruleForAutheliaLog,
} from '../src/lib/authelia-logrotate.js';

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
  assert.deepEqual(ruleForAutheliaLog(rule), { names: true, copytruncate: true });
});

test('another rule naming the log is recognised — by path or glob, never in a comment', () => {
  assert.deepEqual(ruleForAutheliaLog('/var/log/authelia/authelia.log {\n daily\n}\n'), {
    names: true,
    copytruncate: false,
  });
  assert.equal(ruleForAutheliaLog('/var/log/authelia/*.log {\n copytruncate\n}\n').names, true);
  assert.equal(
    ruleForAutheliaLog('# /var/log/authelia/authelia.log\n/var/log/nginx/*.log {}\n').names,
    false,
  );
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
    assert.deepEqual(await ensureAutheliaLogrotate(owner), { changed: true });
    const file = path.join(dir, AUTHELIA_LOGROTATE_NAME);
    assert.equal((await stat(file)).mode & 0o777, 0o644);
    assert.deepEqual(await ensureAutheliaLogrotate(owner), { changed: false });
    await rm(file);
    await writeFile(path.join(dir, 'authelia'), '/var/log/authelia/authelia.log {\n daily\n}\n');
    const renaming = await ensureAutheliaLogrotate(owner);
    assert.match(renaming.warning, /without copytruncate/);
    await rm(path.join(dir, 'authelia'));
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
