/**
 * `locateTlsHelper()`: which helper binary runs, and whether it is the genuine one
 * (tls-client-helper-design.md, "How a client selects the helper and verifies it is the genuine
 * one"). The answer is a verified helper — the path of a private copy of bytes whose SHA-256
 * `digests.json` lists — or `absent:<reason>` (the environment keeps it from running: the caller
 * takes the 5.0.0 path) or `refused:<reason>` (its bytes or package are wrong: the call fails).
 */

import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  chmodSync,
  statSync,
  unlinkSync,
  writeSync,
  type Stats,
} from 'node:fs';
import { createRequire } from 'node:module';
import { userInfo } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { platformKey, platformPackageName, type PlatformKey } from './platform.js';

/** The protocol versions this client speaks. */
export const PROTOCOLS = [1] as const;

/** The binary is read whole; a larger file is not a helper. */
export const MAX_BINARY_BYTES = 32 * 1024 * 1024;

/** `lamaste-tls --version` must answer within this, or it is killed and refused. */
export const VERSION_DEADLINE_MS = 5_000;

/** Copies of other digests are removed once they are this old. */
export const PRUNE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type AbsentReason = 'platform' | 'package' | 'cache' | 'exec';
export type RefusedReason = 'version' | 'digest' | 'protocol';

export interface VerifiedHelper {
  status: 'verified';
  /** The private copy that runs. */
  path: string;
  /** SHA-256 of the binary, hex. */
  digest: string;
  version: string;
  protocol: number;
  platform: PlatformKey;
  /** The binary in the npm install the copy was made from. */
  installPath: string;
}

export type HelperUnavailable =
  | { status: 'absent'; reason: AbsentReason; detail: string; installPath?: string | undefined }
  | { status: 'refused'; reason: RefusedReason; detail: string; installPath?: string | undefined };

export type HelperVerdict = VerifiedHelper | HelperUnavailable;

/** Overrides for tests. Every default is the real environment; none is read from a variable. */
export interface LocateOptions {
  /** Resolves `<name>/package.json` from this package's own location. */
  resolve?: (request: string) => string;
  /** `null` is a platform without a build. */
  platform?: PlatformKey | null;
  /** This package's root: its package.json and digests.json. */
  packageRoot?: string;
  home?: string;
  uid?: number;
  now?: () => number;
  /** Re-run every step even when the cached verdict still matches the files. */
  force?: boolean;
  versionDeadlineMs?: number;
}

/** The private copy's directory under a home directory, one segment at a time. */
const CACHE_SEGMENTS = ['.lamalibre', 'lamaste', 'tls-helper'] as const;

/**
 * Where `locateTlsHelper` keeps its private copy: `<home>/.lamalibre/lamaste/tls-helper`, the home
 * being this account's in the password database (`os.userInfo().homedir`), not `$HOME` — which a
 * caller can point anywhere, so it never decides where verified bytes are written or run from.
 * The one source of this path: a sandboxed service that presents a certificate through the helper
 * (the agent's panel unit, `ReadWritePaths`) must be able to write it. Throws as `userInfo()` does
 * for an account without a home.
 */
export function tlsHelperCacheDir(home: string = userInfo().homedir): string {
  return path.join(home, ...CACHE_SEGMENTS);
}

const OWN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ownRequire = createRequire(import.meta.url);

class Unavailable extends Error {
  constructor(readonly verdict: HelperUnavailable) {
    super(verdict.detail);
  }
}

function absent(reason: AbsentReason, detail: string, installPath?: string): never {
  throw new Unavailable({ status: 'absent', reason, detail, installPath });
}

function refused(reason: RefusedReason, detail: string, installPath?: string): never {
  throw new Unavailable({ status: 'refused', reason, detail, installPath });
}

function errnoOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code;
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * This package's version and the digest `digests.json` lists for `key`, if any. Either file
 * unreadable or not what this package ships is `refused:digest`: without them nothing can be
 * checked, and they are this package's own bytes.
 */
function ownRelease(root: string, key: PlatformKey): { version: string; digest: string | null } {
  let own: { version?: unknown };
  try {
    own = readJson(path.join(root, 'package.json')) as typeof own;
  } catch (error) {
    refused('digest', `${root}/package.json cannot be read (${errnoOf(error) ?? 'not JSON'})`);
  }
  if (typeof own !== 'object' || own === null || typeof own.version !== 'string') {
    refused('digest', `${root}/package.json names no version`);
  }
  let digests: unknown;
  try {
    digests = readJson(path.join(root, 'digests.json'));
  } catch (error) {
    if (errnoOf(error) === 'ENOENT') return { version: own.version, digest: null };
    refused('digest', `${root}/digests.json cannot be read (${errnoOf(error) ?? 'not JSON'})`);
  }
  const listed =
    typeof digests === 'object' && digests !== null
      ? (digests as Record<string, unknown>)[key]
      : undefined;
  const digest = typeof listed === 'string' && /^[0-9a-f]{64}$/.test(listed) ? listed : null;
  return { version: own.version, digest };
}

/**
 * Errors that say the environment keeps a file from being read (permissions, descriptors, the
 * disk), not that the file is something else: `absent`, never `refused`.
 */
const ENVIRONMENTAL_READ_ERRORS: ReadonlySet<string> = new Set([
  'ENOENT',
  'ENOTDIR',
  'EACCES',
  'EPERM',
  'EMFILE',
  'ENFILE',
  'EIO',
]);

/**
 * Whether a failed read of the install's binary is `absent:package` (the environment) or
 * `refused:digest` (a symlink — `ELOOP` under `O_NOFOLLOW` —, not a regular file, over 32 MiB,
 * changed while read, or an error this client does not know: it fails closed).
 */
export function installReadVerdict(code: string | undefined): 'absent' | 'refused' {
  return code !== undefined && ENVIRONMENTAL_READ_ERRORS.has(code) ? 'absent' : 'refused';
}

/** The bytes of a regular file read through one descriptor opened without following links. */
function readNoFollow(file: string): { bytes: Buffer; stats: Stats } {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stats = fstatSync(fd);
    if (!stats.isFile()) throw Object.assign(new Error('not a regular file'), { code: 'ENOTREG' });
    if (stats.size > MAX_BINARY_BYTES) {
      throw Object.assign(new Error('larger than 32 MiB'), { code: 'EFBIG' });
    }
    const bytes = Buffer.alloc(stats.size);
    let read = 0;
    while (read < bytes.length) {
      const n = readSync(fd, bytes, read, bytes.length - read, read);
      if (n === 0) break;
      read += n;
    }
    // A file that changed size while read is not the file that was checked.
    if (read !== bytes.length || readSync(fd, Buffer.alloc(1), 0, 1, read) !== 0) {
      throw Object.assign(new Error('changed while read'), { code: 'ECHANGED' });
    }
    return { bytes, stats };
  } finally {
    closeSync(fd);
  }
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Steps 1–4: the platform package's binary, checked against `digests.json`. */
function verifiedInstall(options: LocateOptions): {
  key: PlatformKey;
  version: string;
  installPath: string;
  bytes: Buffer;
  digest: string;
  stats: Stats;
} {
  const key = options.platform === undefined ? platformKey() : options.platform;
  if (key === null) {
    absent('platform', `no lamaste-tls build for ${process.platform}-${process.arch}`);
  }
  const name = platformPackageName(key);
  // This package's own files first: resolution reads its package.json too.
  const root = options.packageRoot ?? OWN_ROOT;
  const own = ownRelease(root, key);
  const resolve = options.resolve ?? ((request: string) => ownRequire.resolve(request));
  let manifestPath: string;
  try {
    manifestPath = resolve(`${name}/package.json`);
  } catch (error) {
    if (errnoOf(error) === 'ERR_INVALID_PACKAGE_CONFIG') {
      refused('version', `${name}'s package.json is not one`);
    }
    absent('package', `${name} is not installed beside @lamalibre/lamaste-tls`);
  }
  const packageDir = path.dirname(manifestPath);
  const installPath = path.join(packageDir, 'bin', 'lamaste-tls');
  // Only a path on the real filesystem counts: not one inside an archive (Yarn PnP's .zip).
  if (packageDir.split(path.sep).some((segment) => segment.toLowerCase().endsWith('.zip'))) {
    absent('package', `${name} resolves inside an archive (${packageDir})`, installPath);
  }

  let manifest: { name?: unknown; version?: unknown };
  try {
    manifest = readJson(manifestPath) as typeof manifest;
  } catch (error) {
    const code = errnoOf(error);
    if (code !== undefined && ENVIRONMENTAL_READ_ERRORS.has(code)) {
      absent('package', `${manifestPath} cannot be read (${code})`, installPath);
    }
    refused(
      'version',
      `${manifestPath} is not a package.json (${code ?? 'not JSON'})`,
      installPath,
    );
  }
  if (typeof manifest !== 'object' || manifest === null) {
    refused('version', `${manifestPath} is not a package.json`, installPath);
  }
  if (manifest.name !== name || manifest.version !== own.version) {
    refused(
      'version',
      `${packageDir} is ${String(manifest.name)}@${String(manifest.version)}, not ${name}@${own.version}`,
      installPath,
    );
  }

  let binDir: Stats;
  try {
    binDir = lstatSync(path.dirname(installPath));
  } catch {
    absent('package', `${name} carries no bin/lamaste-tls`, installPath);
  }
  if (!binDir.isDirectory()) refused('digest', `${path.dirname(installPath)} is not a directory`);
  try {
    lstatSync(installPath);
  } catch {
    absent('package', `${name} carries no bin/lamaste-tls`, installPath);
  }
  let read: { bytes: Buffer; stats: Stats };
  try {
    read = readNoFollow(installPath);
  } catch (error) {
    const code = errnoOf(error);
    if (installReadVerdict(code) === 'absent') {
      absent('package', `${installPath} cannot be read here (${code ?? 'error'})`, installPath);
    }
    refused(
      'digest',
      `${installPath} cannot be read as a regular file (${code ?? 'error'})`,
      installPath,
    );
  }
  const digest = sha256(read.bytes);
  if (own.digest === null) {
    refused('digest', `digests.json lists no SHA-256 for ${key}`, installPath);
  }
  if (digest !== own.digest) {
    refused('digest', `${installPath} has SHA-256 ${digest}, not ${own.digest}`, installPath);
  }
  return { key, version: own.version, installPath, bytes: read.bytes, digest, stats: read.stats };
}

/** Whether a directory may be written by anyone but `uid` and root (sticky does not count). */
function writableByOthers(stats: Stats): boolean {
  return (stats.mode & 0o022) !== 0 && (stats.mode & 0o1000) === 0;
}

/**
 * Step 5's directory: {@link tlsHelperCacheDir} under `home`, the directories Lamaste owns made
 * 0700 or repaired, and the whole chain up to `/` writable by nobody but `uid` or root (owned by
 * root when `uid` is 0). Answers the real path.
 */
function cacheDirectory(home: string, uid: number): string {
  let homeStats: Stats;
  try {
    homeStats = statSync(home);
  } catch (error) {
    absent('cache', `the home directory ${home} is not usable (${errnoOf(error) ?? 'error'})`);
  }
  if (!homeStats.isDirectory()) absent('cache', `the home directory ${home} is not a directory`);
  let dir = home;
  for (const name of CACHE_SEGMENTS) {
    dir = path.join(dir, name);
    try {
      mkdirSync(dir, { mode: 0o700 });
    } catch (error) {
      if (errnoOf(error) !== 'EEXIST') {
        absent('cache', `${dir} cannot be created (${errnoOf(error) ?? 'error'})`);
      }
    }
    let stats: Stats;
    try {
      stats = lstatSync(dir);
    } catch (error) {
      absent('cache', `${dir} is not usable (${errnoOf(error) ?? 'error'})`);
    }
    // A link (the directory moved elsewhere) is followed, never repaired through: the checks on
    // the real path below decide.
    if (stats.isSymbolicLink()) continue;
    if (!stats.isDirectory()) absent('cache', `${dir} is not a directory`);
    // What an older Lamaste left under umask 002: nothing needs group access to it.
    if (stats.uid === uid && (stats.mode & 0o022) !== 0) {
      try {
        chmodSync(dir, stats.mode & 0o7777 & ~0o022);
      } catch (error) {
        absent('cache', `${dir} cannot be made private (${errnoOf(error) ?? 'error'})`);
      }
    }
  }
  let real: string;
  try {
    real = realpathSync.native(dir);
  } catch (error) {
    absent('cache', `${dir} cannot be resolved (${errnoOf(error) ?? 'error'})`);
  }
  // The directory the copy goes in is the caller's own (root's under root) and nobody else's to
  // write to, sticky or not: in a shared sticky directory another account could hold the name.
  let own: Stats;
  try {
    own = lstatSync(real);
  } catch (error) {
    absent('cache', `${real} is not usable (${errnoOf(error) ?? 'error'})`);
  }
  if (!own.isDirectory()) absent('cache', `${real} is not a directory`);
  if (own.uid !== uid) {
    absent('cache', `${real} is owned by uid ${own.uid}, not ${uid === 0 ? 'root' : `uid ${uid}`}`);
  }
  if ((own.mode & 0o022) !== 0) {
    absent(
      'cache',
      `${real} can be written by other accounts (mode ${(own.mode & 0o7777).toString(8)})`,
    );
  }
  for (let current = real; ; current = path.dirname(current)) {
    let stats: Stats;
    try {
      stats = lstatSync(current);
    } catch (error) {
      absent('cache', `${current} is not usable (${errnoOf(error) ?? 'error'})`);
    }
    if (!stats.isDirectory()) absent('cache', `${current} is not a directory`);
    if (uid === 0 ? stats.uid !== 0 : stats.uid !== uid && stats.uid !== 0) {
      absent(
        'cache',
        `${current} is owned by uid ${stats.uid}; the helper's copy needs a chain owned by ${uid === 0 ? 'root' : `uid ${uid} or root`}`,
      );
    }
    if (writableByOthers(stats)) {
      absent(
        'cache',
        `${current} can be written by other accounts (mode ${(stats.mode & 0o7777).toString(8)})`,
      );
    }
    if (current === path.dirname(current)) break;
  }
  return real;
}

/** What {@link prepareTlsHelperCacheDir} found. */
export type TlsHelperCacheDir =
  | { readonly status: 'ready'; readonly path: string }
  | { readonly status: 'unusable'; readonly detail: string };

/**
 * Make {@link tlsHelperCacheDir} and repair it as `locateTlsHelper` would: the directories Lamaste
 * owns (`.lamalibre`, `lamaste`, `tls-helper`) made 0700, or with the group and other write bits
 * dropped when an older Lamaste left them so, and the chain up to `/` checked. The same code as
 * the locator's, for a caller that must do it where the locator cannot: a sandboxed service sees
 * the parents read-only (`ProtectSystem=strict` names only the copy's directory writable), so the
 * repair happens before its unit is written. `unusable` says why the locator would answer
 * `absent:cache` (an account without a home included); anything else is a fault and is thrown.
 */
export function prepareTlsHelperCacheDir(
  options: { readonly home?: string; readonly uid?: number } = {},
): TlsHelperCacheDir {
  let home = options.home;
  if (home === undefined) {
    try {
      home = userInfo().homedir;
    } catch (error) {
      return {
        status: 'unusable',
        detail: `this account has no home directory (${errnoOf(error) ?? 'error'})`,
      };
    }
  }
  try {
    return { status: 'ready', path: cacheDirectory(home, options.uid ?? process.getuid?.() ?? -1) };
  } catch (error) {
    if (error instanceof Unavailable) return { status: 'unusable', detail: error.verdict.detail };
    throw error;
  }
}

/** Whether `file` is a copy that may be reused: regular, `uid`'s, 0500, the same bytes. */
function reusable(file: string, uid: number, digest: string): boolean | 'missing' {
  let read: { bytes: Buffer; stats: Stats };
  try {
    read = readNoFollow(file);
  } catch (error) {
    return errnoOf(error) === 'ENOENT' ? 'missing' : false;
  }
  return (
    read.stats.uid === uid && (read.stats.mode & 0o7777) === 0o500 && sha256(read.bytes) === digest
  );
}

/** Removes copies of other digests (and stale temporary files) older than the prune age. */
function prune(dir: string, keep: string, now: number): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (name === keep) continue;
    const file = path.join(dir, name);
    try {
      const stats = lstatSync(file);
      if (!stats.isDirectory() && now - stats.mtimeMs > PRUNE_AGE_MS) unlinkSync(file);
    } catch {
      // Another process pruned it, or it is not ours to remove: the next prune tries again.
    }
  }
}

/** Step 5: the verified bytes as `<dir>/<digest>`, written or reused. Answers its path. */
function privateCopy(bytes: Buffer, digest: string, options: LocateOptions): string {
  let home = options.home;
  if (home === undefined) {
    try {
      home = userInfo().homedir;
    } catch (error) {
      absent('cache', `this account has no home directory (${errnoOf(error) ?? 'error'})`);
    }
  }
  const uid = options.uid ?? process.getuid?.() ?? -1;
  const dir = cacheDirectory(home, uid);
  const file = path.join(dir, digest);
  const state = reusable(file, uid, digest);
  if (state === true) return file;
  try {
    if (state === false) unlinkSync(file);
  } catch (error) {
    absent(
      'cache',
      `${file} is not a usable copy and cannot be removed (${errnoOf(error) ?? 'error'})`,
    );
  }
  const temporary = path.join(dir, `.${digest}.${randomBytes(6).toString('hex')}.tmp`);
  let fd: number | null = null;
  try {
    fd = openSync(
      temporary,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
    for (let written = 0; written < bytes.length; ) {
      written += writeSync(fd, bytes, written, bytes.length - written);
    }
    fsyncSync(fd);
    fchmodSync(fd, 0o500);
    closeSync(fd);
    fd = null;
    renameSync(temporary, file);
  } catch (error) {
    if (fd !== null) closeSync(fd);
    try {
      unlinkSync(temporary);
    } catch {
      // Not created, or already renamed.
    }
    absent('cache', `the helper's copy cannot be written in ${dir} (${errnoOf(error) ?? 'error'})`);
  }
  prune(dir, digest, (options.now ?? Date.now)());
  return file;
}

interface VersionAnswer {
  error?: string | undefined;
  timedOut: boolean;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
}

function runVersion(file: string, deadlineMs: number): Promise<VersionAnswer> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(file, ['--version'], {
        env: {},
        cwd: '/',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch (error) {
      resolve({
        error: errnoOf(error) ?? 'ERROR',
        timedOut: false,
        exitCode: null,
        signal: null,
        stdout: '',
      });
      return;
    }
    let stdout = '';
    let timedOut = false;
    let spawnError: string | undefined;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, deadlineMs);
    child.stdout.setEncoding('latin1');
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < 256) stdout += chunk.slice(0, 256 - stdout.length);
    });
    child.on('error', (error) => {
      spawnError = errnoOf(error) ?? 'ERROR';
    });
    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);
      resolve({ error: spawnError, timedOut, exitCode, signal, stdout });
    });
  });
}

/** Step 6: the copy answers `lamaste-tls <protocol> <version>` and exits 0. */
async function answersAsItself(
  file: string,
  version: string,
  installPath: string,
  deadlineMs: number,
): Promise<number | 'ENOENT'> {
  const answer = await runVersion(file, deadlineMs);
  if (answer.error === 'ENOENT') return 'ENOENT';
  if (answer.error === 'ENOEXEC') {
    refused('protocol', `${file} is not a program this system runs`, installPath);
  }
  if (answer.error !== undefined) {
    absent('exec', `${file} cannot be run here (${answer.error})`, installPath);
  }
  if (answer.timedOut) {
    refused('protocol', `${file} did not answer --version within ${deadlineMs} ms`, installPath);
  }
  const match = /^lamaste-tls (\d{1,4}) (\S{1,64})\n?$/.exec(answer.stdout);
  if (answer.exitCode !== 0 || match === null) {
    refused('protocol', `${file} --version did not answer as lamaste-tls`, installPath);
  }
  const protocol = Number(match[1]);
  if (!(PROTOCOLS as readonly number[]).includes(protocol) || match[2] !== version) {
    refused(
      'protocol',
      `${file} answers protocol ${protocol} version ${String(match[2])}; this client speaks protocol ${PROTOCOLS.join(', ')} at ${version}`,
      installPath,
    );
  }
  return protocol;
}

function identityOf(stats: Stats): string {
  return [stats.dev, stats.ino, stats.size, stats.mtimeMs, stats.ctimeMs].join(':');
}

let cached: { install: string; copy: string; verdict: VerifiedHelper } | null = null;
let inFlight: Promise<HelperVerdict> | null = null;

/** The cached verdict, while both files are the ones it was reached with. */
function stillCached(): VerifiedHelper | null {
  if (cached === null) return null;
  try {
    if (
      identityOf(lstatSync(cached.verdict.installPath)) === cached.install &&
      identityOf(lstatSync(cached.verdict.path)) === cached.copy
    ) {
      return cached.verdict;
    }
  } catch {
    // Either is gone: verify again.
  }
  cached = null;
  return null;
}

async function locate(options: LocateOptions, remember: boolean): Promise<HelperVerdict> {
  try {
    const install = verifiedInstall(options);
    for (let attempt = 0; ; attempt++) {
      const copy = privateCopy(install.bytes, install.digest, options);
      const protocol = await answersAsItself(
        copy,
        install.version,
        install.installPath,
        options.versionDeadlineMs ?? VERSION_DEADLINE_MS,
      );
      // Another version's process pruned the copy in between: write it again, once.
      if (protocol === 'ENOENT') {
        if (attempt === 0) continue;
        absent('exec', `${copy} disappeared between writing and running it`, install.installPath);
      }
      const verdict: VerifiedHelper = {
        status: 'verified',
        path: copy,
        digest: install.digest,
        version: install.version,
        protocol,
        platform: install.key,
        installPath: install.installPath,
      };
      if (remember) {
        cached = {
          install: identityOf(install.stats),
          copy: identityOf(lstatSync(copy)),
          verdict,
        };
      }
      return verdict;
    }
  } catch (error) {
    if (error instanceof Unavailable) return error.verdict;
    throw error;
  }
}

/**
 * Which helper runs here, and whether it is the genuine one. Cached per process while the
 * install's binary and the copy keep their `(dev, ino, size, mtime, ctime)`.
 */
export function locateTlsHelper(options: LocateOptions = {}): Promise<HelperVerdict> {
  const overridden = Object.keys(options).some((key) => key !== 'force');
  if (!overridden && options.force !== true) {
    const hit = stillCached();
    if (hit !== null) return Promise.resolve(hit);
    inFlight ??= locate({}, true).finally(() => {
      inFlight = null;
    });
    return inFlight;
  }
  if (!overridden) {
    cached = null;
    return locate({}, true);
  }
  return locate(options, false);
}

/** Forgets the cached verdict (tests). */
export function resetHelperCache(): void {
  cached = null;
}
