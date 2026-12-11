/**
 * Fastify is an optional peer dependency, needed by
 * `@lamalibre/lamaste/peer-surface` alone: every other entry — `/agent`,
 * which `lamaste-agent` and the provisioners load, among them — must not
 * import it at run time. Walks the built modules each entry reaches through
 * its static and dynamic imports.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(resolve(PACKAGE_DIR, 'package.json'), 'utf8'));

/** The module specifiers a built ES module imports or re-exports at run time. */
function specifiersOf(source) {
  const found = [];
  const patterns = [
    /^\s*import\s+(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm,
    /^\s*export\s+[^'";]*?\sfrom\s+['"]([^'"]+)['"]/gm,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) found.push(match[1]);
  }
  return found;
}

/** The bare packages the modules reachable from `entry` import, by importing module. */
function packagesReachedFrom(entry) {
  const seen = new Set();
  const packages = new Map();
  const queue = [resolve(PACKAGE_DIR, entry)];
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of specifiersOf(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('.')) queue.push(resolve(dirname(file), specifier));
      else {
        const name = specifier.startsWith('@')
          ? specifier.split('/').slice(0, 2).join('/')
          : specifier.split('/')[0];
        if (!packages.has(name)) packages.set(name, new Set());
        packages.get(name).add(file.slice(PACKAGE_DIR.length + 1));
      }
    }
  }
  return packages;
}

test('fastify is an optional peer dependency, not a dependency', () => {
  assert.equal(manifest.dependencies.fastify, undefined);
  assert.equal(typeof manifest.peerDependencies.fastify, 'string');
  assert.deepEqual(manifest.peerDependenciesMeta.fastify, { optional: true });
  assert.equal(manifest.devDependencies.fastify, manifest.peerDependencies.fastify);
});

test('only @lamalibre/lamaste/peer-surface imports fastify at run time', () => {
  for (const [subpath, target] of Object.entries(manifest.exports)) {
    const reached = packagesReachedFrom(target.import);
    if (subpath === './peer-surface') {
      assert.ok(reached.has('fastify'), 'the peer surface imports fastify');
    } else {
      assert.equal(
        reached.get('fastify'),
        undefined,
        `${subpath} reaches fastify through ${[...(reached.get('fastify') ?? [])].join(', ')}`,
      );
    }
  }
});

test('/agent no longer exports the Fastify peer surface; the subpath does', async () => {
  const agent = await import('../dist/agent/index.js');
  const surface = await import('../dist/agent/peer-surface-api.js');
  for (const name of ['peerSurface', 'peerRoute', 'peerCallerOf', 'peerRouterMismatch']) {
    assert.equal(agent[name], undefined, `/agent exports ${name}`);
    assert.equal(typeof surface[name], 'function', `/peer-surface lacks ${name}`);
  }
  assert.equal(typeof agent.createPeerAdminHandler, 'function');
  assert.equal(surface.peerContextOf, agent.peerContextOf);
});
