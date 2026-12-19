// The packages a Lamaste release consists of, shared by pack-release.mjs and
// publish-to-feria.mjs: every package.json tracked in this repository that
// is named @lamalibre/*, not private, and not pinned to another registry by
// publishConfig.registry. Zero dependencies (Node 22).

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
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
 * the floor `^<version>`, exactly — except a dependency on the TLS helper's
 * packages (`isTlsPackage`), which is the exact `<version>`: a client's
 * JavaScript and the helper binary it verifies against its digests.json
 * must come from one release.
 *
 * The floor: a redeploy keeps an installed tree's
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
  const errors = [];
  for (const { name, dependencies = {} } of packages) {
    for (const field of INSTALLED_DEPENDENCY_FIELDS) {
      for (const [dep, range] of Object.entries(dependencies[field] ?? {})) {
        const wanted = isTlsPackage(dep) ? version : `^${version}`;
        if (!released.has(dep) || range === wanted) continue;
        errors.push(`${name} ${field} ${dep} is "${range}", not "${wanted}"`);
      }
    }
  }
  return errors;
}

/** The TLS helper's client package. */
export const TLS_CLIENT = '@lamalibre/lamaste-tls';

/** The TLS helper's platform packages, by platform key. */
export const TLS_PLATFORMS = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64'];

/** The relay installer, which carries the Linux helpers in its vendor/ (bundle-vendor). */
export const RELAY_INSTALLER = '@lamalibre/create-lamaste';

/** The helper platforms of a relay. */
export const RELAY_TLS_PLATFORMS = ['linux-arm64', 'linux-x64'];

/** The client or one of its platform packages: depended on at the exact release version. */
export function isTlsPackage(name) {
  return name === TLS_CLIENT || name.startsWith(`${TLS_CLIENT}-`);
}

/** 0 a helper platform package, 1 the helper's client, 2 everything else. */
function publishTier(name) {
  if (name.startsWith(`${TLS_CLIENT}-`)) return 0;
  return name === TLS_CLIENT ? 1 : 2;
}

/**
 * The order a release is published in: the helper's platform packages, then
 * its client, then every other package, by name within each — so no client
 * is ever on the registry before the helper packages it depends on.
 * @template {{ name: string }} T
 * @param {T[]} packages
 * @returns {{ entry: T, tier: number }[]}
 */
export function publishOrder(packages) {
  return packages
    .map((entry) => ({ entry, tier: publishTier(entry.name) }))
    .sort((a, b) => a.tier - b.tier || a.entry.name.localeCompare(b.entry.name));
}

/**
 * Whether `dir` (relative to the repository root) is an npm workspace of the
 * root package.json's `workspaces` globs (`*` matches one path segment).
 */
export function isWorkspaceDir(dir, workspaces) {
  const segments = dir.split('/');
  return workspaces.some((glob) => {
    const parts = glob.split('/');
    return (
      parts.length === segments.length &&
      parts.every((part, i) => part === '*' || part === segments[i])
    );
  });
}

/**
 * What a release's helper packages must hold, checked on the packed bytes:
 * - `digestsBytes` (a digests.json) lists exactly the `verified` digests —
 *   in verify-release.mjs those the build reported and the release job
 *   verified against the attestations;
 * - the client's `package/digests.json` is byte for byte `digestsBytes`;
 * - each platform package carries exactly one file under `bin/`,
 *   `bin/lamaste-tls`, executable, whose SHA-256 is the verified one.
 * - the relay installer, when packed, carries each relay platform's
 *   `vendor/tls/<platform>/bin/lamaste-tls`, executable, the verified one.
 * @param {Map<string, Buffer>} tarballs by package name
 * @param {Buffer} digestsBytes
 * @param {Record<string, string>} verified platform key → SHA-256 hex
 * @returns {string[]} one message per failure; empty when all hold
 */
export function tlsReleaseErrors(tarballs, digestsBytes, verified) {
  const errors = [];
  const verifiedKeys = Object.keys(verified ?? {}).sort();
  if (
    verifiedKeys.join() !== [...TLS_PLATFORMS].sort().join() ||
    verifiedKeys.some((key) => !/^[0-9a-f]{64}$/.test(String(verified[key])))
  ) {
    return [`the verified digests must name ${TLS_PLATFORMS.join(', ')}, each a SHA-256`];
  }
  let digests;
  try {
    digests = JSON.parse(digestsBytes.toString('utf8'));
  } catch {
    return ['digests.json is not JSON'];
  }
  const keys = Object.keys(digests ?? {}).sort();
  if (keys.join() !== verifiedKeys.join()) {
    errors.push(
      `digests.json lists ${keys.join(', ') || 'nothing'}, not ${TLS_PLATFORMS.join(', ')}`,
    );
  }
  for (const key of keys) {
    if (digests[key] !== verified[key]) {
      errors.push(`digests.json ${key} is ${digests[key]}, not the verified ${verified[key]}`);
    }
  }
  const client = tarballs.get(TLS_CLIENT);
  if (client === undefined) {
    errors.push(`${TLS_CLIENT} was not packed`);
  } else {
    const packed = tarballEntries(client).find((e) => e.path === 'package/digests.json');
    if (packed === undefined) errors.push(`${TLS_CLIENT} carries no digests.json`);
    else if (!packed.bytes.equals(digestsBytes)) {
      errors.push(`${TLS_CLIENT} carries another digests.json than the one written`);
    }
  }
  for (const key of TLS_PLATFORMS) {
    const name = `${TLS_CLIENT}-${key}`;
    const bytes = tarballs.get(name);
    if (bytes === undefined) {
      errors.push(`${name} was not packed`);
      continue;
    }
    const bin = tarballEntries(bytes).filter((e) => e.path.startsWith('package/bin/'));
    if (bin.length !== 1 || bin[0].path !== 'package/bin/lamaste-tls' || bin[0].type !== 'file') {
      errors.push(
        `${name} must carry bin/lamaste-tls alone, not ${bin.map((e) => e.path).join(', ') || 'nothing'}`,
      );
      continue;
    }
    if ((bin[0].mode & 0o111) !== 0o111) {
      errors.push(`${name} bin/lamaste-tls is mode ${bin[0].mode.toString(8)}, not executable`);
    }
    const digest = createHash('sha256').update(bin[0].bytes).digest('hex');
    if (digest !== verified[key]) {
      errors.push(`${name} bin/lamaste-tls is ${digest}, not the verified ${verified[key]}`);
    }
  }
  // The relay installer carries the Linux helpers, so lamaste-server has its own without a
  // further download: each exactly the verified binary, executable.
  const installer = tarballs.get(RELAY_INSTALLER);
  if (installer !== undefined) {
    const entries = tarballEntries(installer);
    for (const key of RELAY_TLS_PLATFORMS) {
      const inside = `vendor/tls/${key}/bin/lamaste-tls`;
      const entry = entries.find((e) => e.path === `package/${inside}`);
      if (entry === undefined || entry.type !== 'file') {
        errors.push(`${RELAY_INSTALLER} carries no ${inside}`);
        continue;
      }
      if ((entry.mode & 0o111) !== 0o111) {
        errors.push(
          `${RELAY_INSTALLER} ${inside} is mode ${entry.mode.toString(8)}, not executable`,
        );
      }
      const digest = createHash('sha256').update(entry.bytes).digest('hex');
      if (digest !== verified[key]) {
        errors.push(`${RELAY_INSTALLER} ${inside} is ${digest}, not the verified ${verified[key]}`);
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
 * The entries of an npm tarball, read from the gzipped tar in memory (ustar
 * headers; npm writes no long names for its files).
 * @param {Buffer} tgz
 * @returns {{ path: string, type: 'file' | 'directory' | 'other', mode: number, bytes: Buffer }[]}
 */
export function tarballEntries(tgz) {
  const tar = gunzipSync(tgz);
  const entries = [];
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
    const size = parseInt(field(124, 12).trim() || '0', 8);
    const flag = field(156, 1);
    const body = off + 512;
    entries.push({
      path: prefix ? `${prefix}/${name}` : name,
      type: flag === '0' || flag === '' ? 'file' : flag === '5' ? 'directory' : 'other',
      mode: parseInt(field(100, 8).trim() || '0', 8),
      bytes: tar.subarray(body, body + size),
    });
    off = body + Math.ceil(size / 512) * 512;
  }
  return entries;
}

/**
 * The `package/package.json` an npm tarball carries, parsed.
 * @param {Buffer} tgz
 */
export function tarballManifest(tgz) {
  const entry = tarballEntries(tgz).find(
    (e) => e.type === 'file' && e.path === 'package/package.json',
  );
  if (entry === undefined) throw new Error('the tarball has no package/package.json');
  return JSON.parse(entry.bytes.toString('utf8'));
}

/**
 * A packed release in `dir` (pack-release.mjs's output), checked as a
 * whole: release-manifest.json is of `version` and lists exactly this
 * checkout's release packages, each at `version`; every tarball it lists
 * exists, matches its integrity, and names its package at `version`.
 * With `exact`, `dir` holds nothing else; with `ordered`, the manifest
 * lists the packages in publish order.
 * @param {string} dir
 * @param {string} version
 * @param {{ exact?: boolean, ordered?: boolean }} [options]
 * @returns {{ manifest: object | null, tarballs: Map<string, Buffer>, errors: string[] }}
 */
export function readReleaseDir(dir, version, { exact = false, ordered = false } = {}) {
  const errors = [];
  const tarballs = new Map();
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path.join(dir, MANIFEST), 'utf8'));
  } catch (err) {
    return { manifest: null, tarballs, errors: [`${MANIFEST} cannot be read (${err.message})`] };
  }
  if (manifest?.version !== version) {
    return {
      manifest,
      tarballs,
      errors: [`${MANIFEST} is of ${manifest?.version}, not ${version}`],
    };
  }
  const entries = Array.isArray(manifest.packages) ? manifest.packages : [];
  const expected = releasePackages();
  const listed = new Map(entries.map((p) => [p?.name, p]));
  if (listed.size !== entries.length) errors.push(`${MANIFEST} lists a package twice`);
  for (const { name, version: local, dir: pkgDir } of expected) {
    if (local !== version) errors.push(`${name} (${pkgDir}) is at ${local}, not ${version}`);
    if (!listed.has(name)) errors.push(`${name} is missing from ${MANIFEST}`);
  }
  for (const name of listed.keys()) {
    if (!expected.some((p) => p.name === name))
      errors.push(`${MANIFEST} lists ${name}, not a release package`);
  }
  if (ordered) {
    const order = publishOrder(entries.map((p) => ({ name: p?.name }))).map((o) => o.entry.name);
    if (order.join() !== entries.map((p) => p?.name).join()) {
      errors.push(`${MANIFEST} does not list the packages in publish order`);
    }
  }
  for (const entry of entries) {
    if (
      typeof entry?.file !== 'string' ||
      entry.version !== version ||
      path.basename(entry.file) !== entry.file ||
      !entry.file.endsWith('.tgz')
    ) {
      errors.push(`${MANIFEST} entry of ${entry?.name} is malformed`);
      continue;
    }
    let bytes;
    try {
      bytes = readFileSync(path.join(dir, entry.file));
    } catch {
      errors.push(`${entry.file} is missing`);
      continue;
    }
    if (integrityOf(bytes) !== entry.integrity) {
      errors.push(`${entry.file} does not match its integrity in ${MANIFEST}`);
      continue;
    }
    let inside;
    try {
      inside = tarballManifest(bytes);
    } catch {
      errors.push(`${entry.file} is not an npm tarball`);
      continue;
    }
    if (inside.name !== entry.name || inside.version !== version) {
      errors.push(
        `${entry.file} carries ${inside.name}@${inside.version}, not ${entry.name}@${version}`,
      );
      continue;
    }
    tarballs.set(entry.name, bytes);
  }
  if (exact) {
    const allowed = new Set([MANIFEST, ...entries.map((p) => p?.file)]);
    for (const file of readdirSync(dir)) {
      if (!allowed.has(file)) errors.push(`${dir} holds ${file}, which ${MANIFEST} does not list`);
    }
  }
  return { manifest, tarballs, errors };
}
