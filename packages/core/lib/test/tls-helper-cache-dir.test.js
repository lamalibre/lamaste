/**
 * The lamaste-tls helper's private copy has one path: `@lamalibre/lamaste-tls`
 * `tlsHelperCacheDir`, under the account's home in the password database
 * (`os.userInfo().homedir`), which is where `locateTlsHelper` writes the copy.
 * Core's agent subpath re-exports it, so the agent panel unit's
 * `ReadWritePaths` names the directory the locator uses — even when `$HOME`
 * points elsewhere, as it may for any process that sets it (the agent's own
 * data directory follows `$HOME`).
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const core = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('one path for the helper copy: the password database home, whatever $HOME says', () => {
  const elsewhere = mkdtempSync(path.join(tmpdir(), 'lamaste-home-elsewhere-'));
  try {
    const script = `
      const tls = await import('@lamalibre/lamaste-tls');
      const agent = await import(${JSON.stringify(path.join(core, 'dist', 'agent', 'index.js'))});
      console.log(JSON.stringify({
        tls: tls.tlsHelperCacheDir(),
        agent: agent.tlsHelperCacheDir(),
        named: agent.tlsHelperCacheDir('/srv/elsewhere'),
        lamasteDir: agent.LAMASTE_DIR,
        home: process.env.HOME,
      }));`;
    const out = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        cwd: core,
        env: { ...process.env, HOME: elsewhere },
        encoding: 'utf8',
      }),
    );
    assert.equal(out.home, elsewhere);
    const expected = path.join(userInfo().homedir, '.lamalibre', 'lamaste', 'tls-helper');
    assert.notEqual(userInfo().homedir, elsewhere);
    assert.equal(out.tls, expected);
    assert.equal(out.agent, expected, 'core re-exports the one source');
    assert.equal(out.named, path.join('/srv/elsewhere', '.lamalibre', 'lamaste', 'tls-helper'));
    // The agent's own data root follows $HOME; the helper's copy does not.
    assert.equal(out.lamasteDir, path.join(elsewhere, '.lamalibre', 'lamaste'));
  } finally {
    rmSync(elsewhere, { recursive: true, force: true });
  }
});
