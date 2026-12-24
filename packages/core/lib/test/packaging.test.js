/**
 * Fastify and execa are optional peer dependencies. Fastify is needed by
 * three subpaths alone — `./fastify`, `./server/fastify`, `./peer-surface`;
 * every other entry must neither import it at run time (`/agent`, which
 * `lamaste-agent` and the provisioners load, among them) nor name its
 * types, and no entry's declarations may name execa's: a TypeScript user
 * without them, `skipLibCheck` off, must compile against every other
 * entry.
 */

import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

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
  for (const name of [
    'peerSurface',
    'peerRoute',
    'peerCallerOf',
    'peerRouterMismatch',
    'agentHalfFrameworkErrors',
  ]) {
    assert.equal(agent[name], undefined, `/agent exports ${name}`);
    assert.equal(typeof surface[name], 'function', `/peer-surface lacks ${name}`);
  }
  assert.equal(typeof agent.createPeerAdminHandler, 'function');
  assert.equal(surface.peerContextOf, agent.peerContextOf);
});

/** The subpaths whose declarations name Fastify's types: it is required there. */
const FASTIFY_SUBPATHS = new Set(['./fastify', './server/fastify', './peer-surface']);

/** The installed directory of a package, looked up as Node would from this package. */
function installedPackageDir(name) {
  for (let dir = PACKAGE_DIR; ; dir = dirname(dir)) {
    const candidate = resolve(dir, 'node_modules', name);
    if (existsSync(resolve(candidate, 'package.json'))) return candidate;
    if (dirname(dir) === dir) throw new Error(`${name} is not installed`);
  }
}

/**
 * A consumer of a copy of the built package (`package.json` and `dist`),
 * with only `@types/node` and the dependencies its declarations name
 * installed beside it (`zod`; `@lamalibre/lamaste-tls`, whose own name
 * undici's types), plus `extra`;
 * returns the diagnostics of type-checking `source` with `skipLibCheck` off.
 */
function typeCheckConsumer(source, extra = []) {
  const root = realpathSync(mkdtempSync(resolve(tmpdir(), 'lamaste-types-')));
  try {
    const own = resolve(root, 'node_modules', '@lamalibre', 'lamaste');
    mkdirSync(own, { recursive: true });
    cpSync(resolve(PACKAGE_DIR, 'package.json'), resolve(own, 'package.json'));
    cpSync(resolve(PACKAGE_DIR, 'dist'), resolve(own, 'dist'), { recursive: true });
    for (const name of ['zod', '@lamalibre/lamaste-tls', 'undici', '@types/node', ...extra]) {
      const link = resolve(root, 'node_modules', name);
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(installedPackageDir(name), link, 'dir');
    }
    writeFileSync(resolve(root, 'package.json'), '{ "type": "module" }\n');
    const file = resolve(root, 'consumer.ts');
    writeFileSync(file, source);
    const program = ts.createProgram([file], {
      noEmit: true,
      strict: true,
      skipLibCheck: false,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      target: ts.ScriptTarget.ES2022,
      types: ['node'],
      typeRoots: [resolve(root, 'node_modules', '@types')],
    });
    return ts
      .getPreEmitDiagnostics(program)
      .map(
        (d) =>
          `${d.file ? d.file.fileName.slice(root.length + 1) : ''} TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
      );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** A consumer importing every name of the given subpaths. */
function importing(subpaths) {
  return (
    subpaths
      .map((subpath, i) => `import * as m${i} from '@lamalibre/lamaste${subpath.slice(1)}';`)
      .join('\n') + `\nexport const all = [${subpaths.map((_, i) => `m${i}`).join(', ')}];\n`
  );
}

test('every entry but the Fastify ones type-checks without fastify and execa', () => {
  const subpaths = Object.keys(manifest.exports).filter((s) => !FASTIFY_SUBPATHS.has(s));
  assert.ok(
    subpaths.includes('.') && subpaths.includes('./server') && subpaths.includes('./agent'),
  );
  assert.deepEqual(typeCheckConsumer(importing(subpaths)), []);
});

test('the Fastify entries name fastify, and type-check once it is installed', () => {
  const fastifyOnes = [...FASTIFY_SUBPATHS];
  assert.ok(fastifyOnes.every((s) => s in manifest.exports));
  // Without it: the check above would see what it looks for.
  const missing = typeCheckConsumer(importing(fastifyOnes));
  assert.ok(
    missing.some((d) => d.includes('TS2307') && d.includes("'fastify'")),
    missing.join('\n'),
  );
  assert.deepEqual(typeCheckConsumer(importing(fastifyOnes), ['fastify']), []);
});

test('agentHalfFrameworkErrors is a frameworkErrors of HTTP, HTTPS and HTTP/2 instances alike', () => {
  const source = `import Fastify from 'fastify';
import { agentHalfFrameworkErrors } from '@lamalibre/lamaste/peer-surface';
export const http = Fastify({ frameworkErrors: agentHalfFrameworkErrors });
export const https = Fastify({ https: { key: '', cert: '' }, frameworkErrors: agentHalfFrameworkErrors });
export const h2c = Fastify({ http2: true, frameworkErrors: agentHalfFrameworkErrors });
export const h2 = Fastify({ http2: true, https: { key: '', cert: '' }, frameworkErrors: agentHalfFrameworkErrors });
`;
  assert.deepEqual(typeCheckConsumer(source, ['fastify']), []);
});
