import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { dependencyFloorErrors, releasePackages } from '../release-packages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const packRelease = path.join(root, '.github/scripts/pack-release.mjs');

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
