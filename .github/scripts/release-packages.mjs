// The packages a Lamaste release consists of, shared by pack-release.mjs and
// publish-to-feria.mjs: every package.json tracked in this repository that
// is named @lamalibre/*, not private, and not pinned to another registry by
// publishConfig.registry. Zero dependencies (Node 22).

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

/** `MAJOR.MINOR.PATCH[-prerelease]` — what a release tag `v<version>` carries. */
export const VERSION_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** The file name of the release manifest attached to the GitHub Release. */
export const MANIFEST = 'release-manifest.json';

/**
 * @returns {{ name: string, version: string, dir: string,
 *   dependencies: Record<string, Record<string, string>> }[]} sorted by name;
 *   `dependencies` holds the installed fields' `@lamalibre/*` entries
 */
export function releasePackages() {
  const files = execFileSync('git', ['ls-files', '*package.json', 'package.json'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter((f) => f && !f.includes('node_modules/'));
  const found = [];
  for (const file of files) {
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof pkg.name !== 'string' || !pkg.name.startsWith('@lamalibre/')) continue;
    if (pkg.private === true || pkg.publishConfig?.registry) continue;
    found.push({
      name: pkg.name,
      version: pkg.version,
      dir: path.dirname(file),
      dependencies: internalDependencyFields(pkg),
    });
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

/** The dependency fields npm installs from, in the order they are checked. */
export const INSTALLED_DEPENDENCY_FIELDS = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
];

/**
 * @param {Record<string, unknown>} pkg a parsed package.json
 * @returns {Record<string, Record<string, string>>} the installed fields'
 *   `@lamalibre/*` entries
 */
function internalDependencyFields(pkg) {
  /** @type {Record<string, Record<string, string>>} */
  const fields = {};
  for (const field of INSTALLED_DEPENDENCY_FIELDS) {
    const entries = Object.entries(pkg[field] ?? {}).filter(([n]) => n.startsWith('@lamalibre/'));
    if (entries.length > 0) fields[field] = Object.fromEntries(entries);
  }
  return fields;
}

/**
 * Every release package's dependency on another release package must have
 * the floor `^<version>`, exactly: a redeploy keeps an installed tree's
 * lockfile and node_modules (create-lamaste `deployServerdPackage`), so a
 * floor below the release lets npm keep an older copy that lacks what the
 * release needs — serverd then fails at start on a missing export.
 *
 * @param {{ name: string, dependencies?: Record<string, Record<string, string>> }[]} packages
 * @param {string} version
 * @returns {string[]} one message per wrong range; empty when all hold
 */
export function dependencyFloorErrors(packages, version) {
  const released = new Set(packages.map((p) => p.name));
  const wanted = `^${version}`;
  const errors = [];
  for (const { name, dependencies = {} } of packages) {
    for (const field of INSTALLED_DEPENDENCY_FIELDS) {
      for (const [dep, range] of Object.entries(dependencies[field] ?? {})) {
        if (!released.has(dep) || range === wanted) continue;
        errors.push(`${name} ${field} ${dep} is "${range}", not "${wanted}"`);
      }
    }
  }
  return errors;
}

/** npm's `dist.integrity` of a tarball's bytes. */
export function integrityOf(bytes) {
  return `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
}

/** The SHA-1 hex npm reports as `dist.shasum`. */
export function shasumOf(bytes) {
  return createHash('sha1').update(bytes).digest('hex');
}

/**
 * The `package/package.json` an npm tarball carries, parsed — read from the
 * gzipped tar in memory (ustar headers; npm writes no long names for it).
 * @param {Buffer} tgz
 */
export function tarballManifest(tgz) {
  const tar = gunzipSync(tgz);
  for (let off = 0; off + 512 <= tar.length; ) {
    const header = tar.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const field = (start, len) => {
      const raw = header.subarray(start, start + len);
      const end = raw.indexOf(0);
      return raw.subarray(0, end === -1 ? len : end).toString('utf8');
    };
    const name = field(0, 100);
    const prefix = field(345, 155);
    const full = prefix ? `${prefix}/${name}` : name;
    const size = parseInt(field(124, 12).trim() || '0', 8);
    const type = field(156, 1);
    const body = off + 512;
    if ((type === '0' || type === '') && full === 'package/package.json') {
      return JSON.parse(tar.subarray(body, body + size).toString('utf8'));
    }
    off = body + Math.ceil(size / 512) * 512;
  }
  throw new Error('the tarball has no package/package.json');
}
