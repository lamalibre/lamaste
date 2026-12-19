// Selection and integrity (tls-client-helper-design.md, test 4): each refusal, each `absent:*`
// cause, the repairs that must end in a working helper, and an npm install made under umask 002.
// The root rule, a copy owned by another account and a `noexec` home need root: root/root.test.js.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { installReadVerdict, locateTlsHelper } from '../dist/locate.js';
import { PLATFORM, VERSION, cacheDir, layout, scratch, sha256, shellScript } from './support.js';

const mode = (file) => statSync(file).mode & 0o7777;

test('the genuine binary is verified, and runs from a private 0500 copy', async () => {
  const { home, installPath, bytes, options } = layout();
  const verdict = await locateTlsHelper(options);
  assert.equal(verdict.status, 'verified', verdict.detail);
  assert.equal(verdict.digest, sha256(bytes));
  assert.equal(verdict.version, VERSION);
  assert.equal(verdict.protocol, 1);
  assert.equal(verdict.platform, PLATFORM);
  assert.equal(verdict.installPath, installPath);
  assert.equal(path.basename(verdict.path), verdict.digest);
  assert.equal(path.dirname(verdict.path), cacheDir(home));
  assert.equal(mode(verdict.path), 0o500);
  assert.deepEqual(readFileSync(verdict.path), bytes);
  for (const dir of ['.lamalibre', '.lamalibre/lamaste', '.lamalibre/lamaste/tls-helper']) {
    assert.equal(mode(path.join(home, dir)), 0o700, dir);
  }
  // A second run reuses the copy as it is.
  const before = statSync(verdict.path);
  const again = await locateTlsHelper(options);
  assert.equal(again.status, 'verified');
  assert.equal(statSync(again.path).mtimeMs, before.mtimeMs);
  assert.equal(statSync(again.path).ino, before.ino);
});

test('refused:digest — bytes that are not the listed ones', async () => {
  const { options } = layout({ digest: sha256(Buffer.from('another binary')) });
  const verdict = await locateTlsHelper(options);
  assert.equal(verdict.status, 'refused');
  assert.equal(verdict.reason, 'digest');
});

test('refused:digest — digests.json lists nothing for this platform', async () => {
  const { options } = layout({ digests: {} });
  const verdict = await locateTlsHelper(options);
  assert.deepEqual([verdict.status, verdict.reason], ['refused', 'digest']);
});

test('refused:digest — the binary is a symlink, even to the genuine bytes', async () => {
  const { options } = layout({ symlink: true });
  const verdict = await locateTlsHelper(options);
  assert.deepEqual([verdict.status, verdict.reason], ['refused', 'digest']);
});

test('refused:version — a platform package of another version or name', async () => {
  for (const changed of [{ version: '0.0.1' }, { name: '@lamalibre/lamaste-tls-other' }]) {
    const { options } = layout(changed);
    const verdict = await locateTlsHelper(options);
    assert.deepEqual(
      [verdict.status, verdict.reason],
      ['refused', 'version'],
      JSON.stringify(changed),
    );
  }
});

test('refused:protocol — a binary that does not answer --version as this release', async () => {
  const cases = {
    'another version': `echo "lamaste-tls 1 0.0.1"`,
    'another protocol': `echo "lamaste-tls 2 ${VERSION}"`,
    'another program': `echo "curl 8.0"`,
    'extra output': `echo "lamaste-tls 1 ${VERSION} extra"`,
    'a failing exit': `echo "lamaste-tls 1 ${VERSION}"; exit 3`,
  };
  for (const [name, body] of Object.entries(cases)) {
    const { options } = layout({ binary: shellScript(body) });
    const verdict = await locateTlsHelper(options);
    assert.deepEqual([verdict.status, verdict.reason], ['refused', 'protocol'], name);
  }
});

test('refused:protocol — a --version that hangs is killed at the deadline', async () => {
  const { options } = layout({ binary: shellScript('exec sleep 30') });
  const started = Date.now();
  const verdict = await locateTlsHelper({ ...options, versionDeadlineMs: 500 });
  assert.deepEqual([verdict.status, verdict.reason], ['refused', 'protocol']);
  assert.ok(Date.now() - started < 10_000);
});

test('refused:protocol — bytes the kernel does not recognise as a program', async () => {
  const { options } = layout({ binary: randomBytes(4096) });
  const verdict = await locateTlsHelper(options);
  assert.deepEqual([verdict.status, verdict.reason], ['refused', 'protocol']);
});

test('absent:platform — a platform without a build', async () => {
  const { options } = layout();
  const verdict = await locateTlsHelper({ ...options, platform: null });
  assert.deepEqual([verdict.status, verdict.reason], ['absent', 'platform']);
});

test('absent:package — no platform package, or none with a binary', async () => {
  const { options } = layout();
  const missing = await locateTlsHelper({
    ...options,
    resolve: () => {
      throw Object.assign(new Error('not found'), { code: 'MODULE_NOT_FOUND' });
    },
  });
  assert.deepEqual([missing.status, missing.reason], ['absent', 'package']);

  const { installPath, options: other } = layout();
  const { rmSync } = await import('node:fs');
  rmSync(path.dirname(installPath), { recursive: true });
  const noBinary = await locateTlsHelper(other);
  assert.deepEqual([noBinary.status, noBinary.reason], ['absent', 'package']);
});

test('absent:package — a package that resolves inside a Yarn PnP .zip archive', async () => {
  const { root, options } = layout();
  const archive = path.join(root, '.yarn', 'cache', 'lamaste-tls-npm-5.0.0.zip');
  mkdirSync(path.dirname(archive), { recursive: true });
  writeFileSync(archive, 'PK');
  const verdict = await locateTlsHelper({
    ...options,
    resolve: (request) => path.join(archive, 'node_modules', request),
  });
  assert.deepEqual([verdict.status, verdict.reason], ['absent', 'package']);
});

test('absent:cache — a home that does not exist', async () => {
  const { root, options } = layout();
  const verdict = await locateTlsHelper({ ...options, home: path.join(root, 'nonexistent') });
  assert.deepEqual([verdict.status, verdict.reason], ['absent', 'cache']);
});

test('absent:cache — a read-only home', { skip: process.getuid() === 0 }, async () => {
  const { home, options } = layout();
  chmodSync(home, 0o500);
  try {
    const verdict = await locateTlsHelper(options);
    assert.deepEqual([verdict.status, verdict.reason], ['absent', 'cache']);
  } finally {
    chmodSync(home, 0o700);
  }
});

test('absent:cache — a home another account can write to', async () => {
  const { home, options } = layout();
  chmodSync(home, 0o777);
  const verdict = await locateTlsHelper(options);
  assert.deepEqual([verdict.status, verdict.reason], ['absent', 'cache']);
  assert.match(verdict.detail, /can be written by other accounts/);
  // Nothing above `.lamalibre` is repaired.
  assert.equal(mode(home), 0o777);
});

test('absent:cache — a chain owned by another account', async () => {
  const { options } = layout();
  const verdict = await locateTlsHelper({ ...options, uid: process.getuid() + 1 });
  assert.deepEqual([verdict.status, verdict.reason], ['absent', 'cache']);
});

test('repair: Lamaste directories an older version left 0775 are made private', async () => {
  const { home, options } = layout();
  for (const dir of ['.lamalibre', '.lamalibre/lamaste']) {
    mkdirSync(path.join(home, dir));
    chmodSync(path.join(home, dir), 0o775);
  }
  const verdict = await locateTlsHelper(options);
  assert.equal(verdict.status, 'verified', verdict.detail);
  for (const dir of ['.lamalibre', '.lamalibre/lamaste']) {
    assert.equal(mode(path.join(home, dir)), 0o755, dir);
  }
});

test('repair: a tampered copy, or one with another mode, is written again', async () => {
  const { bytes, options } = layout();
  const first = await locateTlsHelper(options);
  assert.equal(first.status, 'verified');

  chmodSync(first.path, 0o700);
  writeFileSync(first.path, 'tampered');
  const tampered = await locateTlsHelper(options);
  assert.equal(tampered.status, 'verified', tampered.detail);
  assert.deepEqual(readFileSync(tampered.path), bytes);
  assert.equal(mode(tampered.path), 0o500);

  chmodSync(first.path, 0o555);
  const moded = await locateTlsHelper(options);
  assert.equal(moded.status, 'verified');
  assert.equal(mode(moded.path), 0o500);
});

test('pruning: copies of other digests go after seven days, the current one never', async () => {
  const { home, options } = layout();
  const dir = cacheDir(home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const old = path.join(dir, sha256(Buffer.from('old')));
  const recent = path.join(dir, sha256(Buffer.from('recent')));
  writeFileSync(old, 'x', { mode: 0o500 });
  writeFileSync(recent, 'x', { mode: 0o500 });
  const eightDaysAgo = (Date.now() - 8 * 24 * 3600 * 1000) / 1000;
  utimesSync(old, eightDaysAgo, eightDaysAgo);
  const verdict = await locateTlsHelper(options);
  assert.equal(verdict.status, 'verified');
  const names = readdirSync(dir).sort();
  assert.deepEqual(names, [path.basename(recent), verdict.digest].sort());
  assert.ok(existsSync(verdict.path));
});

test('an npm install made under umask 002 (group-writable, as on Ubuntu) is accepted', async () => {
  const previous = process.umask(0o002);
  let made;
  try {
    made = layout({ binaryMode: 0o775 });
  } finally {
    process.umask(previous);
  }
  const platformDir = path.dirname(path.dirname(made.installPath));
  assert.equal(mode(platformDir) & 0o020, 0o020, 'the install is group-writable');
  assert.equal(mode(made.installPath), 0o775);
  const verdict = await locateTlsHelper(made.options);
  assert.equal(verdict.status, 'verified', verdict.detail);
  assert.equal(mode(verdict.path), 0o500);
});

test('refused:digest — this package’s own digests.json or package.json corrupt', async () => {
  const corruptDigests = layout();
  writeFileSync(path.join(corruptDigests.options.packageRoot, 'digests.json'), '{not json');
  const digests = await locateTlsHelper(corruptDigests.options);
  assert.deepEqual([digests.status, digests.reason], ['refused', 'digest']);

  const corruptOwn = layout();
  writeFileSync(path.join(corruptOwn.options.packageRoot, 'package.json'), '{not json');
  const own = await locateTlsHelper(corruptOwn.options);
  assert.deepEqual([own.status, own.reason], ['refused', 'digest']);

  const noVersion = layout();
  writeFileSync(path.join(noVersion.options.packageRoot, 'package.json'), '[]');
  const versionless = await locateTlsHelper(noVersion.options);
  assert.deepEqual([versionless.status, versionless.reason], ['refused', 'digest']);
});

test('refused:version — a platform package.json that is not one', async () => {
  const { installPath, options } = layout();
  writeFileSync(path.join(path.dirname(path.dirname(installPath)), 'package.json'), '{not json');
  const verdict = await locateTlsHelper(options);
  assert.deepEqual([verdict.status, verdict.reason], ['refused', 'version']);
});

test(
  'absent:package — a binary this account cannot read',
  { skip: process.getuid() === 0 },
  async () => {
    const { installPath, options } = layout();
    chmodSync(installPath, 0o000);
    try {
      const verdict = await locateTlsHelper(options);
      assert.deepEqual([verdict.status, verdict.reason], ['absent', 'package'], verdict.detail);
      assert.match(verdict.detail, /EACCES/);
    } finally {
      chmodSync(installPath, 0o755);
    }
  },
);

test('read errors on the binary: the environment is absent, the file’s nature refused', () => {
  for (const code of ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'EMFILE', 'ENFILE', 'EIO']) {
    assert.equal(installReadVerdict(code), 'absent', code);
  }
  for (const code of ['ELOOP', 'ENOTREG', 'EFBIG', 'ECHANGED', 'EOTHER', undefined]) {
    assert.equal(installReadVerdict(code), 'refused', String(code));
  }
});

test('absent:cache — a cache directory that is a link to one others can write, sticky or not', async () => {
  const { home, options } = layout();
  const shared = path.join(realpathSync(scratch()), 'shared');
  mkdirSync(shared);
  chmodSync(shared, 0o1777);
  mkdirSync(path.join(home, '.lamalibre', 'lamaste'), { recursive: true, mode: 0o700 });
  symlinkSync(shared, cacheDir(home));
  const verdict = await locateTlsHelper(options);
  assert.deepEqual([verdict.status, verdict.reason], ['absent', 'cache']);
  assert.match(verdict.detail, /can be written by other accounts/);
  // Nothing is repaired through the link.
  assert.equal(mode(shared), 0o1777);
});
