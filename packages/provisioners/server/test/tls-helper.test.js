/**
 * create-lamaste carries the relay's lamaste-tls helper: bundle-vendor copies
 * each Linux platform package the built client lists, its binary checked
 * against that digest, and the install puts the relay's beside the client
 * npm installed — only when that client lists the same digest, so a copy
 * never turns a verified helper into a refused one.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  deployVendoredTlsHelper,
  installedTlsClientDir,
  relayTlsPlatform,
  vendorTlsHelpers,
} from '../src/lib/tls-helper.js';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const X64 = Buffer.from('linux x64 helper');
const ARM = Buffer.from('linux arm64 helper');

async function write(file, content, mode) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content, mode === undefined ? {} : { mode });
}

/** A monorepo with the client's digests.json and the platform packages given. */
async function monorepo(digests, binaries) {
  const root = await mkdtemp(path.join(tmpdir(), 'tls-vendor-repo-'));
  await write(path.join(root, 'packages/tls/client/digests.json'), JSON.stringify(digests));
  for (const [platform, bytes] of Object.entries(binaries)) {
    const dir = path.join(root, 'packages/tls/platforms', platform);
    await write(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: `@lamalibre/lamaste-tls-${platform}`, version: '5.0.0' }),
    );
    await write(path.join(dir, 'bin/lamaste-tls'), bytes, 0o644);
  }
  return root;
}

test("a relay's platform: Linux x64 and arm64 only", () => {
  assert.equal(relayTlsPlatform('linux', 'x64'), 'linux-x64');
  assert.equal(relayTlsPlatform('linux', 'arm64'), 'linux-arm64');
  assert.equal(relayTlsPlatform('darwin', 'arm64'), null);
  assert.equal(relayTlsPlatform('linux', 'ia32'), null);
});

test('bundle-vendor copies each listed Linux helper, checked against its digest', async () => {
  const root = await monorepo(
    { 'darwin-arm64': sha(Buffer.from('mac')), 'linux-x64': sha(X64), 'linux-arm64': sha(ARM) },
    { 'linux-x64': X64, 'linux-arm64': ARM },
  );
  const vendor = path.join(root, 'vendor');
  try {
    const lines = [];
    assert.deepEqual(
      await vendorTlsHelpers({ monorepoRoot: root, vendorDir: vendor, log: (l) => lines.push(l) }),
      ['linux-x64', 'linux-arm64'],
    );
    const bin = path.join(vendor, 'tls/linux-x64/bin/lamaste-tls');
    assert.deepEqual(await readFile(bin), X64);
    assert.equal((await stat(bin)).mode & 0o777, 0o755);
    assert.equal(
      JSON.parse(await readFile(path.join(vendor, 'tls/linux-arm64/package.json'), 'utf8')).name,
      '@lamalibre/lamaste-tls-linux-arm64',
    );
    assert.equal(lines.length, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a platform the digests do not list is left out; a listed one without its binary fails', async () => {
  const dev = await monorepo({ 'darwin-arm64': sha(Buffer.from('mac')) }, {});
  try {
    const lines = [];
    const vendored = await vendorTlsHelpers({
      monorepoRoot: dev,
      vendorDir: path.join(dev, 'vendor'),
      log: (l) => lines.push(l),
    });
    assert.deepEqual(vendored, []);
    assert.equal(lines.length, 2, 'each skipped platform is reported');
  } finally {
    await rm(dev, { recursive: true, force: true });
  }

  const missing = await monorepo({ 'linux-x64': sha(X64) }, {});
  try {
    await assert.rejects(
      vendorTlsHelpers({ monorepoRoot: missing, vendorDir: path.join(missing, 'vendor') }),
      /lists linux-x64, but .* does not exist/,
    );
  } finally {
    await rm(missing, { recursive: true, force: true });
  }

  const other = await monorepo({ 'linux-x64': sha(X64) }, { 'linux-x64': ARM });
  try {
    await assert.rejects(
      vendorTlsHelpers({ monorepoRoot: other, vendorDir: path.join(other, 'vendor') }),
      /not the .* digests\.json lists/,
    );
  } finally {
    await rm(other, { recursive: true, force: true });
  }
});

/** An installer's vendor/ with the x64 helper, and a CLI install whose client lists `listed`. */
async function relay(listed, { nested = false } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'tls-vendor-relay-'));
  const vendor = path.join(dir, 'vendor');
  await write(
    path.join(vendor, 'tls/linux-x64/package.json'),
    JSON.stringify({ name: '@lamalibre/lamaste-tls-linux-x64', version: '5.0.1' }),
  );
  await write(path.join(vendor, 'tls/linux-x64/bin/lamaste-tls'), X64, 0o755);
  const cli = path.join(dir, 'server');
  const clientDir = nested
    ? path.join(cli, 'node_modules/@lamalibre/lamaste/node_modules/@lamalibre/lamaste-tls')
    : path.join(cli, 'node_modules/@lamalibre/lamaste-tls');
  await write(
    path.join(clientDir, 'package.json'),
    JSON.stringify({ name: '@lamalibre/lamaste-tls', version: '5.0.1' }),
  );
  await write(path.join(clientDir, 'digests.json'), JSON.stringify({ 'linux-x64': listed }));
  return { dir, vendor, cli, clientDir };
}

test('the relay gets the vendored helper beside its client, over what npm put there', async () => {
  for (const nested of [false, true]) {
    const r = await relay(sha(X64), { nested });
    try {
      assert.equal(installedTlsClientDir(r.cli), r.clientDir);
      const target = path.join(path.dirname(r.clientDir), 'lamaste-tls-linux-x64');
      await write(path.join(target, 'bin/lamaste-tls'), 'what npm installed', 0o755);
      await write(path.join(target, 'stale'), 'x');
      const result = await deployVendoredTlsHelper(r.vendor, r.cli, { platform: 'linux-x64' });
      assert.equal(result.placed, true, result.detail);
      assert.deepEqual(await readFile(path.join(target, 'bin/lamaste-tls')), X64);
      assert.equal((await stat(path.join(target, 'bin/lamaste-tls'))).mode & 0o777, 0o755);
      await assert.rejects(stat(path.join(target, 'stale')), { code: 'ENOENT' });
    } finally {
      await rm(r.dir, { recursive: true, force: true });
    }
  }
});

test('another digest, no client, no vendored build or no platform: the tree is left as it is', async () => {
  const r = await relay('0'.repeat(64));
  try {
    const target = path.join(path.dirname(r.clientDir), 'lamaste-tls-linux-x64');
    await write(path.join(target, 'bin/lamaste-tls'), 'what npm installed', 0o755);
    const mismatch = await deployVendoredTlsHelper(r.vendor, r.cli, { platform: 'linux-x64' });
    assert.equal(mismatch.placed, false);
    assert.match(mismatch.detail, /lists 0{64} for linux-x64, not the vendored/);
    assert.equal(
      await readFile(path.join(target, 'bin/lamaste-tls'), 'utf8'),
      'what npm installed',
    );

    const arm = await deployVendoredTlsHelper(r.vendor, r.cli, { platform: 'linux-arm64' });
    assert.deepEqual(arm, {
      placed: false,
      detail: 'this installer carries no linux-arm64 helper',
    });
    const none = await deployVendoredTlsHelper(r.vendor, r.cli, { platform: null });
    assert.equal(none.placed, false);
    const empty = await deployVendoredTlsHelper(r.vendor, path.join(r.dir, 'elsewhere'), {
      platform: 'linux-x64',
    });
    assert.match(empty.detail, /is not installed in/);
  } finally {
    await rm(r.dir, { recursive: true, force: true });
  }
});

test("the vendored package must be the client's: its platform's name, the client's version", async () => {
  for (const manifest of [
    { name: '@lamalibre/lamaste-tls-linux-x64', version: '5.0.0' },
    { name: '@lamalibre/lamaste-tls-linux-arm64', version: '5.0.1' },
    { name: '@other/lamaste-tls-linux-x64', version: '5.0.1' },
    'not json',
  ]) {
    const r = await relay(sha(X64));
    try {
      await write(
        path.join(r.vendor, 'tls/linux-x64/package.json'),
        typeof manifest === 'string' ? manifest : JSON.stringify(manifest),
      );
      const target = path.join(path.dirname(r.clientDir), 'lamaste-tls-linux-x64');
      await write(path.join(target, 'bin/lamaste-tls'), 'what npm installed', 0o755);
      const result = await deployVendoredTlsHelper(r.vendor, r.cli, { platform: 'linux-x64' });
      assert.equal(result.placed, false, JSON.stringify(manifest));
      assert.match(result.detail, /not @lamalibre\/lamaste-tls-linux-x64@5\.0\.1/);
      assert.equal(
        await readFile(path.join(target, 'bin/lamaste-tls'), 'utf8'),
        'what npm installed',
      );
    } finally {
      await rm(r.dir, { recursive: true, force: true });
    }
  }
});

test('a failed rename leaves no staging directory behind', async () => {
  const r = await relay(sha(X64));
  try {
    // npm's copy cannot be removed (its bin/ is read-only): the step after staging fails.
    const parent = path.dirname(r.clientDir);
    await write(path.join(parent, 'lamaste-tls-linux-x64/bin/lamaste-tls'), 'npm', 0o755);
    await chmod(path.join(parent, 'lamaste-tls-linux-x64'), 0o555);
    await chmod(path.join(parent, 'lamaste-tls-linux-x64/bin'), 0o555);
    try {
      await assert.rejects(deployVendoredTlsHelper(r.vendor, r.cli, { platform: 'linux-x64' }));
    } finally {
      await chmod(path.join(parent, 'lamaste-tls-linux-x64/bin'), 0o755);
      await chmod(path.join(parent, 'lamaste-tls-linux-x64'), 0o755);
    }
    assert.deepEqual(
      (await readdir(parent)).filter((n) => n.includes('.create-lamaste-')),
      [],
    );
  } finally {
    await rm(r.dir, { recursive: true, force: true });
  }
});
