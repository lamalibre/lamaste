// The cases only root can set up (tls-client-helper-design.md, test 4, "On Linux, the root rule
// runs under sudo"): the root rule for the cache's chain, a copy owned by another account, and a
// `noexec` home. Outside `npm run test:helper`'s glob: CI runs this file as root on the Linux
// runners (`sudo … node --test test/root/root.test.js`), and anywhere else it fails rather than
// passing empty.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chownSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { locateTlsHelper } from '../../dist/locate.js';
import { layout, scratch } from '../support.js';

assert.equal(process.platform, 'linux', 'the root cases run on Linux');
assert.equal(process.getuid(), 0, 'the root cases run as root (sudo)');
const NOBODY = 65534;

test('root: a root-owned chain is used, and the copy is root-owned 0500', async () => {
  const { options } = layout();
  const verdict = await locateTlsHelper(options);
  assert.equal(verdict.status, 'verified', verdict.detail);
  const stats = statSync(verdict.path);
  assert.equal(stats.uid, 0);
  assert.equal(stats.mode & 0o7777, 0o500);
});

test('root: a chain with a directory another account owns is absent:cache', async () => {
  const { home, options } = layout();
  chownSync(home, NOBODY, NOBODY);
  const verdict = await locateTlsHelper(options);
  assert.deepEqual([verdict.status, verdict.reason], ['absent', 'cache']);
  assert.match(verdict.detail, /owned by uid 65534/);
});

test('a copy owned by another account is written again', async () => {
  const { bytes, options } = layout();
  const first = await locateTlsHelper(options);
  assert.equal(first.status, 'verified', first.detail);
  chownSync(first.path, NOBODY, NOBODY);
  const verdict = await locateTlsHelper(options);
  assert.equal(verdict.status, 'verified', verdict.detail);
  assert.equal(statSync(verdict.path).uid, 0);
  assert.deepEqual(readFileSync(verdict.path), bytes);
});

test('a noexec home is absent:exec', async () => {
  const { options } = layout();
  const home = path.join(scratch(), 'noexec-home');
  mkdirSync(home, { mode: 0o700 });
  execFileSync('mount', [
    '-t',
    'tmpfs',
    '-o',
    'noexec,nosuid,nodev,mode=0700,size=64m',
    'tmpfs',
    home,
  ]);
  try {
    const verdict = await locateTlsHelper({ ...options, home });
    assert.deepEqual([verdict.status, verdict.reason], ['absent', 'exec'], verdict.detail);
  } finally {
    execFileSync('umount', [home]);
  }
});
