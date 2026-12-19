import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { collectDigests } from '../tls-helper-digests.mjs';

import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

import {
  TLS_PLATFORMS,
  dependencyFloorErrors,
  isWorkspaceDir,
  integrityOf,
  publishOrder,
  readReleaseDir,
  releasePackages,
  shasumOf,
  tarballEntries,
  tarballManifest,
  tlsReleaseErrors,
} from '../release-packages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const packRelease = path.join(root, '.github/scripts/pack-release.mjs');
const verifyRelease = path.join(root, '.github/scripts/verify-release.mjs');

test('a release package’s dependency on another must be exactly ^<version>', () => {
  const packages = [
    { name: '@lamalibre/lamaste', dependencies: {} },
    {
      name: '@lamalibre/lamaste-serverd',
      dependencies: { dependencies: { '@lamalibre/lamaste': '^5.0.0' } },
    },
    {
      name: '@lamalibre/create-lamaste',
      dependencies: {
        dependencies: { '@lamalibre/lamaste': '^4.16.0', '@lamalibre/rodeo': '^1.0.0' },
        peerDependencies: { '@lamalibre/lamaste-serverd': '5.0.0' },
        optionalDependencies: { '@lamalibre/lamaste-gatekeeper': '>=5.0.0' },
      },
    },
    { name: '@lamalibre/lamaste-gatekeeper' },
  ];
  assert.deepEqual(dependencyFloorErrors(packages, '5.0.0'), [
    '@lamalibre/create-lamaste dependencies @lamalibre/lamaste is "^4.16.0", not "^5.0.0"',
    '@lamalibre/create-lamaste optionalDependencies @lamalibre/lamaste-gatekeeper is ">=5.0.0", not "^5.0.0"',
    '@lamalibre/create-lamaste peerDependencies @lamalibre/lamaste-serverd is "5.0.0", not "^5.0.0"',
  ]);
  // A package outside the release (@lamalibre/rodeo) is not checked; all
  // floors at the release hold.
  assert.deepEqual(dependencyFloorErrors(packages.slice(0, 2), '5.0.0'), []);
  // A prerelease is held to its own floor.
  assert.deepEqual(dependencyFloorErrors(packages.slice(0, 2), '5.0.1-rc.1'), [
    '@lamalibre/lamaste-serverd dependencies @lamalibre/lamaste is "^5.0.0", not "^5.0.1-rc.1"',
  ]);
});

test('this repository’s release packages read their @lamalibre dependencies from package.json', () => {
  const packages = releasePackages();
  const serverd = packages.find((p) => p.name === '@lamalibre/lamaste-serverd');
  assert.ok(serverd, 'serverd is a release package');
  assert.match(serverd.dependencies.dependencies['@lamalibre/lamaste'], /^\^/);
  // As tracked, every floor is at the packages' version.
  assert.deepEqual(dependencyFloorErrors(packages, serverd.version), []);
});

test('pack-release refuses a release whose floors are below it, before packing anything', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'pack-release-repo-'));
  const out = mkdtempSync(path.join(tmpdir(), 'pack-release-out-'));
  try {
    const write = (dir, pkg) => {
      mkdirSync(path.join(repo, dir), { recursive: true });
      writeFileSync(path.join(repo, dir, 'package.json'), JSON.stringify(pkg));
    };
    write('core', { name: '@lamalibre/lamaste', version: '5.0.0' });
    write('serverd', {
      name: '@lamalibre/lamaste-serverd',
      version: '5.0.0',
      dependencies: { '@lamalibre/lamaste': '^4.16.0' },
    });
    execFileSync('git', ['init', '-q'], { cwd: repo });
    execFileSync('git', ['add', '.'], { cwd: repo });
    let failed;
    try {
      execFileSync(process.execPath, [packRelease, '5.0.0', '--out', out], {
        cwd: repo,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      failed = err;
    }
    assert.ok(failed, 'refused');
    assert.equal(failed.status, 1);
    assert.match(
      failed.stdout,
      /::error::@lamalibre\/lamaste-serverd dependencies @lamalibre\/lamaste is "\^4\.16\.0", not "\^5\.0\.0"/,
    );
    assert.deepEqual(readdirSync(out), [], 'nothing packed');
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

test('a dependency on the TLS helper’s packages is the exact <version>', () => {
  const packages = [
    { name: '@lamalibre/lamaste-tls-linux-x64' },
    { name: '@lamalibre/lamaste-tls-darwin-arm64' },
    {
      name: '@lamalibre/lamaste-tls',
      dependencies: {
        optionalDependencies: {
          '@lamalibre/lamaste-tls-linux-x64': '5.1.0',
          '@lamalibre/lamaste-tls-darwin-arm64': '^5.1.0',
        },
      },
    },
    {
      name: '@lamalibre/lamaste-tickets',
      dependencies: { dependencies: { '@lamalibre/lamaste-tls': '^5.1.0' } },
    },
    {
      name: '@lamalibre/lamaste',
      dependencies: { dependencies: { '@lamalibre/lamaste-tls': '5.1.0' } },
    },
  ];
  assert.deepEqual(dependencyFloorErrors(packages, '5.1.0'), [
    '@lamalibre/lamaste-tls optionalDependencies @lamalibre/lamaste-tls-darwin-arm64 is "^5.1.0", not "5.1.0"',
    '@lamalibre/lamaste-tickets dependencies @lamalibre/lamaste-tls is "^5.1.0", not "5.1.0"',
  ]);
});

test('publish order: the helper’s platform packages, then its client, then the rest', () => {
  const names = [
    '@lamalibre/create-lamaste',
    '@lamalibre/lamaste-tls',
    '@lamalibre/lamaste',
    '@lamalibre/lamaste-tls-linux-x64',
    '@lamalibre/lamaste-tickets',
    '@lamalibre/lamaste-tls-darwin-arm64',
  ];
  assert.deepEqual(
    publishOrder(names.map((name) => ({ name }))).map(({ entry, tier }) => [entry.name, tier]),
    [
      ['@lamalibre/lamaste-tls-darwin-arm64', 0],
      ['@lamalibre/lamaste-tls-linux-x64', 0],
      ['@lamalibre/lamaste-tls', 1],
      ['@lamalibre/create-lamaste', 2],
      ['@lamalibre/lamaste', 2],
      ['@lamalibre/lamaste-tickets', 2],
    ],
  );
});

test('workspaces: the root globs, one segment per *', () => {
  const globs = ['packages/*/*'];
  assert.equal(isWorkspaceDir('packages/tls/client', globs), true);
  assert.equal(isWorkspaceDir('packages/tls/platforms/linux-x64', globs), false);
  assert.equal(isWorkspaceDir('packages/core', globs), false);
});

test('this repository releases the helper’s five packages, the platforms outside the workspaces', () => {
  const packages = releasePackages();
  const tls = packages.filter((p) => p.name.startsWith('@lamalibre/lamaste-tls'));
  assert.deepEqual(tls.map((p) => p.name).sort(), [
    '@lamalibre/lamaste-tls',
    ...TLS_PLATFORMS.map((key) => `@lamalibre/lamaste-tls-${key}`),
  ]);
  const { workspaces } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const p of tls) {
    assert.equal(isWorkspaceDir(p.dir, workspaces), p.name === '@lamalibre/lamaste-tls', p.dir);
  }
  const client = tls.find((p) => p.name === '@lamalibre/lamaste-tls');
  assert.deepEqual(
    Object.keys(client.dependencies.optionalDependencies).sort(),
    TLS_PLATFORMS.map((key) => `@lamalibre/lamaste-tls-${key}`),
  );
});

/** A gzipped ustar archive of `entries` ({ path, bytes, mode }), as npm packs one. */
function tgz(entries) {
  const blocks = [];
  for (const { path: name, bytes, mode = 0o644 } of entries) {
    const header = Buffer.alloc(512);
    header.write(name, 0, 100, 'utf8');
    header.write(`${mode.toString(8).padStart(7, '0')}\0`, 100, 8);
    header.write('0000000\0', 108, 8);
    header.write('0000000\0', 116, 8);
    header.write(`${bytes.length.toString(8).padStart(11, '0')}\0`, 124, 12);
    header.write('00000000000\0', 136, 12);
    header.write('0', 156, 1);
    header.write('ustar\0' + '00', 257, 8);
    header.fill(0x20, 148, 156);
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8);
    blocks.push(header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

function helperRelease() {
  const binaries = Object.fromEntries(
    TLS_PLATFORMS.map((key) => [key, Buffer.from(`lamaste-tls for ${key}`)]),
  );
  const digests = Object.fromEntries(
    TLS_PLATFORMS.map((key) => [key, createHash('sha256').update(binaries[key]).digest('hex')]),
  );
  const digestsBytes = Buffer.from(`${JSON.stringify(digests, null, 2)}\n`);
  const tarballs = new Map();
  tarballs.set(
    '@lamalibre/lamaste-tls',
    tgz([
      { path: 'package/package.json', bytes: Buffer.from('{"name":"@lamalibre/lamaste-tls"}') },
      { path: 'package/digests.json', bytes: digestsBytes },
    ]),
  );
  for (const key of TLS_PLATFORMS) {
    tarballs.set(
      `@lamalibre/lamaste-tls-${key}`,
      tgz([
        { path: 'package/package.json', bytes: Buffer.from('{}') },
        { path: 'package/bin/lamaste-tls', bytes: binaries[key], mode: 0o755 },
      ]),
    );
  }
  return { binaries, digests, digestsBytes, tarballs };
}

test('the tarball reader: paths, modes and bytes', () => {
  const archive = tgz([
    { path: 'package/package.json', bytes: Buffer.from('{"name":"x","version":"1.0.0"}') },
    { path: 'package/bin/tool', bytes: Buffer.alloc(700, 7), mode: 0o755 },
  ]);
  const entries = tarballEntries(archive);
  assert.deepEqual(
    entries.map((e) => [e.path, e.type, e.mode, e.bytes.length]),
    [
      ['package/package.json', 'file', 0o644, 30],
      ['package/bin/tool', 'file', 0o755, 700],
    ],
  );
  assert.deepEqual(tarballManifest(archive), { name: 'x', version: '1.0.0' });
});

test('the helper’s packed bytes: the verified digests, the written digests.json, one binary each', () => {
  const good = helperRelease();
  assert.deepEqual(tlsReleaseErrors(good.tarballs, good.digestsBytes, good.digests), []);

  const other = helperRelease();
  const rewritten = Buffer.from(other.digestsBytes.toString().replace(/\n$/, ''));
  assert.deepEqual(tlsReleaseErrors(other.tarballs, rewritten, other.digests), [
    '@lamalibre/lamaste-tls carries another digests.json than the one written',
  ]);

  // A binary swapped after verification, with a digests.json written from it.
  const swapped = helperRelease();
  const bad = Buffer.from('swapped after verification');
  const badDigest = createHash('sha256').update(bad).digest('hex');
  const forged = { ...swapped.digests, 'linux-x64': badDigest };
  const forgedBytes = Buffer.from(JSON.stringify(forged));
  swapped.tarballs.set(
    '@lamalibre/lamaste-tls',
    tgz([{ path: 'package/digests.json', bytes: forgedBytes }]),
  );
  swapped.tarballs.set(
    '@lamalibre/lamaste-tls-linux-x64',
    tgz([{ path: 'package/bin/lamaste-tls', bytes: bad, mode: 0o755 }]),
  );
  assert.deepEqual(tlsReleaseErrors(swapped.tarballs, forgedBytes, swapped.digests), [
    `digests.json linux-x64 is ${badDigest}, not the verified ${swapped.digests['linux-x64']}`,
    `@lamalibre/lamaste-tls-linux-x64 bin/lamaste-tls is ${badDigest}, not the verified ${swapped.digests['linux-x64']}`,
  ]);

  const extra = helperRelease();
  extra.tarballs.set(
    '@lamalibre/lamaste-tls-darwin-x64',
    tgz([
      { path: 'package/bin/lamaste-tls', bytes: extra.binaries['darwin-x64'], mode: 0o755 },
      { path: 'package/bin/other', bytes: Buffer.from('x'), mode: 0o755 },
    ]),
  );
  assert.match(
    tlsReleaseErrors(extra.tarballs, extra.digestsBytes, extra.digests).join(),
    /darwin-x64 must carry bin\/lamaste-tls alone/,
  );

  const notExecutable = helperRelease();
  notExecutable.tarballs.set(
    '@lamalibre/lamaste-tls-darwin-arm64',
    tgz([{ path: 'package/bin/lamaste-tls', bytes: notExecutable.binaries['darwin-arm64'] }]),
  );
  assert.match(
    tlsReleaseErrors(
      notExecutable.tarballs,
      notExecutable.digestsBytes,
      notExecutable.digests,
    ).join(),
    /darwin-arm64 bin\/lamaste-tls is mode 644, not executable/,
  );

  const missing = helperRelease();
  missing.tarballs.delete('@lamalibre/lamaste-tls-linux-arm64');
  const partial = { ...missing.digests };
  delete partial['linux-arm64'];
  assert.deepEqual(
    tlsReleaseErrors(missing.tarballs, Buffer.from(JSON.stringify(partial)), missing.digests).slice(
      0,
      2,
    ),
    [
      'digests.json lists darwin-arm64, darwin-x64, linux-x64, not darwin-arm64, darwin-x64, linux-arm64, linux-x64',
      '@lamalibre/lamaste-tls carries another digests.json than the one written',
    ],
  );

  // Without verified digests for all four, nothing passes.
  assert.deepEqual(tlsReleaseErrors(good.tarballs, good.digestsBytes, partial), [
    'the verified digests must name darwin-arm64, darwin-x64, linux-arm64, linux-x64, each a SHA-256',
  ]);
});

test('the relay installer carries the verified Linux helpers in its vendor/', () => {
  const release = helperRelease();
  const vendored = (overrides = {}) =>
    tgz([
      { path: 'package/package.json', bytes: Buffer.from('{"name":"@lamalibre/create-lamaste"}') },
      ...['linux-arm64', 'linux-x64']
        .filter((key) => overrides[key] !== null)
        .map((key) => ({
          path: `package/vendor/tls/${key}/bin/lamaste-tls`,
          bytes: overrides[key]?.bytes ?? release.binaries[key],
          mode: overrides[key]?.mode ?? 0o755,
        })),
    ]);
  const check = (installer) => {
    release.tarballs.set('@lamalibre/create-lamaste', installer);
    return tlsReleaseErrors(release.tarballs, release.digestsBytes, release.digests);
  };
  assert.deepEqual(check(vendored()), []);
  assert.deepEqual(check(vendored({ 'linux-arm64': null })), [
    '@lamalibre/create-lamaste carries no vendor/tls/linux-arm64/bin/lamaste-tls',
  ]);
  const other = Buffer.from('another binary');
  const otherDigest = createHash('sha256').update(other).digest('hex');
  assert.deepEqual(check(vendored({ 'linux-x64': { bytes: other } })), [
    `@lamalibre/create-lamaste vendor/tls/linux-x64/bin/lamaste-tls is ${otherDigest}, not the verified ${release.digests['linux-x64']}`,
  ]);
  assert.deepEqual(check(vendored({ 'linux-x64': { mode: 0o644 } })), [
    '@lamalibre/create-lamaste vendor/tls/linux-x64/bin/lamaste-tls is mode 644, not executable',
  ]);
});

/**
 * A repository of release packages (the core, the helper's client and its
 * four platform packages) and a packed release of it in `out`, as
 * pack-release.mjs writes one. `binaries` overrides a platform's binary.
 */
function packedRepository({ binaries: override = {} } = {}) {
  const repo = mkdtempSync(path.join(tmpdir(), 'verify-release-repo-'));
  const out = mkdtempSync(path.join(tmpdir(), 'verify-release-out-'));
  const version = '5.0.0';
  const names = [
    '@lamalibre/lamaste',
    '@lamalibre/lamaste-tls',
    ...TLS_PLATFORMS.map((k) => `@lamalibre/lamaste-tls-${k}`),
  ];
  for (const name of names) {
    const dir = path.join(repo, name.slice('@lamalibre/'.length));
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }));
  }
  execFileSync('git', ['init', '-q'], { cwd: repo });
  execFileSync('git', ['add', '.'], { cwd: repo });
  const binaries = Object.fromEntries(
    TLS_PLATFORMS.map((k) => [k, override[k] ?? Buffer.from(`lamaste-tls for ${k}`)]),
  );
  const built = Object.fromEntries(
    TLS_PLATFORMS.map((k) => [
      k,
      createHash('sha256')
        .update(Buffer.from(`lamaste-tls for ${k}`))
        .digest('hex'),
    ]),
  );
  const written = Object.fromEntries(
    TLS_PLATFORMS.map((k) => [k, createHash('sha256').update(binaries[k]).digest('hex')]),
  );
  const manifestOf = (name) => Buffer.from(JSON.stringify({ name, version }));
  const contents = {
    '@lamalibre/lamaste': [
      { path: 'package/package.json', bytes: manifestOf('@lamalibre/lamaste') },
    ],
    '@lamalibre/lamaste-tls': [
      { path: 'package/package.json', bytes: manifestOf('@lamalibre/lamaste-tls') },
      { path: 'package/digests.json', bytes: Buffer.from(JSON.stringify(written)) },
    ],
  };
  for (const k of TLS_PLATFORMS) {
    const name = `@lamalibre/lamaste-tls-${k}`;
    contents[name] = [
      { path: 'package/package.json', bytes: manifestOf(name) },
      { path: 'package/bin/lamaste-tls', bytes: binaries[k], mode: 0o755 },
    ];
  }
  const manifest = { version, packages: [] };
  for (const { entry } of publishOrder(names.map((name) => ({ name })))) {
    const bytes = tgz(contents[entry.name]);
    const file = `${entry.name.slice(1).replace('/', '-')}-${version}.tgz`;
    writeFileSync(path.join(out, file), bytes);
    manifest.packages.push({
      name: entry.name,
      version,
      file,
      integrity: integrityOf(bytes),
      shasum: shasumOf(bytes),
      size: bytes.length,
    });
  }
  writeFileSync(path.join(out, 'release-manifest.json'), JSON.stringify(manifest));
  const verifiedFile = path.join(repo, '..', `${path.basename(repo)}-verified.json`);
  writeFileSync(verifiedFile, JSON.stringify(built));
  const verify = () => {
    try {
      const stdout = execFileSync(
        process.execPath,
        [verifyRelease, version, '--dir', out, '--tls-verified', verifiedFile],
        { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      return { status: 0, stdout };
    } catch (err) {
      return { status: err.status, stdout: err.stdout };
    }
  };
  const cleanup = () => {
    for (const p of [repo, out, verifiedFile]) rmSync(p, { recursive: true, force: true });
  };
  return { repo, out, manifest, verify, cleanup };
}

test('verify-release: the packed release against the build’s digests', () => {
  const good = packedRepository();
  try {
    const result = good.verify();
    assert.equal(result.status, 0, result.stdout);
    assert.match(result.stdout, /6 packages of 5\.0\.0 verified/);
  } finally {
    good.cleanup();
  }

  // A binary swapped after the build, with a digests.json written from it.
  const swapped = packedRepository({ binaries: { 'linux-x64': Buffer.from('swapped') } });
  try {
    const result = swapped.verify();
    assert.equal(result.status, 1);
    assert.match(
      result.stdout,
      /::error::digests\.json linux-x64 is [0-9a-f]{64}, not the verified/,
    );
    assert.match(
      result.stdout,
      /::error::@lamalibre\/lamaste-tls-linux-x64 bin\/lamaste-tls is [0-9a-f]{64}, not the verified/,
    );
  } finally {
    swapped.cleanup();
  }

  // Something beside what the manifest lists, which a glob would attach.
  const extra = packedRepository();
  try {
    writeFileSync(path.join(extra.out, 'other.tgz'), 'x');
    const result = extra.verify();
    assert.equal(result.status, 1);
    assert.match(result.stdout, /holds other\.tgz, which release-manifest\.json does not list/);
  } finally {
    extra.cleanup();
  }

  // Not in publish order: a client could reach a registry before its helper.
  const unordered = packedRepository();
  try {
    unordered.manifest.packages.reverse();
    writeFileSync(
      path.join(unordered.out, 'release-manifest.json'),
      JSON.stringify(unordered.manifest),
    );
    const result = unordered.verify();
    assert.equal(result.status, 1);
    assert.match(result.stdout, /does not list the packages in publish order/);
  } finally {
    unordered.cleanup();
  }

  // A tarball changed after the manifest was written.
  const changed = packedRepository();
  try {
    const first = changed.manifest.packages[0].file;
    writeFileSync(path.join(changed.out, first), tgz([]));
    const result = changed.verify();
    assert.equal(result.status, 1);
    assert.match(result.stdout, new RegExp(`${first} does not match its integrity`));
  } finally {
    changed.cleanup();
  }
});

test('readReleaseDir: without exact or ordered, what publish-to-feria checks', () => {
  const release = packedRepository();
  const cwd = process.cwd();
  try {
    writeFileSync(path.join(release.out, 'notes.txt'), 'x');
    process.chdir(release.repo);
    const { tarballs, errors } = readReleaseDir(release.out, '5.0.0');
    assert.deepEqual(errors, []);
    assert.equal(tarballs.size, 6);
    assert.match(readReleaseDir(release.out, '5.0.1').errors[0], /is of 5\.0\.0, not 5\.0\.1/);
  } finally {
    process.chdir(cwd);
    release.cleanup();
  }
});

test('tls-helper-digests: the four digests from what the build legs uploaded', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tls-helper-digests-'));
  try {
    const expected = {};
    for (const k of TLS_PLATFORMS) {
      const bytes = Buffer.from(`binary of ${k}`);
      expected[k] = createHash('sha256').update(bytes).digest('hex');
      writeFileSync(path.join(dir, `lamaste-tls-${k}`), bytes);
      writeFileSync(path.join(dir, `lamaste-tls-${k}.sha256`), `${expected[k]}\n`);
    }
    assert.deepEqual(collectDigests(dir), { digests: expected, errors: [] });

    writeFileSync(path.join(dir, 'lamaste-tls-linux-x64'), 'changed');
    const changed = collectDigests(dir);
    assert.equal(changed.digests, null);
    assert.match(changed.errors[0], /lamaste-tls-linux-x64 is [0-9a-f]{64}, its build reported/);

    rmSync(path.join(dir, 'lamaste-tls-darwin-x64.sha256'));
    const missing = collectDigests(dir);
    assert.equal(missing.digests, null);
    assert.match(missing.errors[0], /not lamaste-tls-darwin-arm64/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
