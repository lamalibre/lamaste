#!/usr/bin/env node
// digests.json: the SHA-256 of each platform package's bin/lamaste-tls, which
// @lamalibre/lamaste-tls checks a binary against before it runs a copy of it.
// Release CI writes it from the binaries it built and attested; a workspace
// build writes it from the binaries it built. It is never edited by hand and
// is git-ignored, as the platforms' bin/ directories are.
//
//   node scripts/digests.mjs write [--require-all]
//       digests.json from the binaries present in ../platforms/*/bin/.
//       --require-all (release): each of the four platform packages carries
//       exactly its one binary.
//   node scripts/digests.mjs install-host [--binary <path>]
//       puts a helper built for this machine (cargo build --release, or the
//       given binary) in its platform package, then writes digests.json.
//
// Zero dependencies.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLIENT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLATFORMS_DIR = path.resolve(CLIENT, '..', 'platforms');
const HELPER = path.resolve(CLIENT, '..', 'helper');
export const PLATFORMS = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64'];

const fail = (message) => {
  console.error(`digests: ${message}`);
  process.exit(1);
};

function binaryOf(key) {
  return path.join(PLATFORMS_DIR, key, 'bin', 'lamaste-tls');
}

/** The digests of the binaries present; with `requireAll`, all four and nothing else in bin/. */
export function computeDigests({ requireAll = false } = {}) {
  const digests = {};
  for (const key of PLATFORMS) {
    const file = binaryOf(key);
    const bin = path.dirname(file);
    if (!existsSync(file)) {
      if (requireAll) fail(`${file} is missing`);
      continue;
    }
    const stats = lstatSync(file);
    if (!stats.isFile()) fail(`${file} is not a regular file`);
    if (requireAll) {
      const entries = readdirSync(bin);
      if (entries.length !== 1)
        fail(`${bin} must hold lamaste-tls alone, not ${entries.join(', ')}`);
      if ((stats.mode & 0o777) !== 0o755)
        fail(`${file} is mode ${(stats.mode & 0o777).toString(8)}, not 755`);
    }
    digests[key] = createHash('sha256').update(readFileSync(file)).digest('hex');
  }
  return digests;
}

function write(requireAll) {
  const digests = computeDigests({ requireAll });
  writeFileSync(path.join(CLIENT, 'digests.json'), `${JSON.stringify(digests, null, 2)}\n`);
  const listed = Object.entries(digests);
  console.log(
    listed.length === 0
      ? 'digests.json lists no helper binary (none built here)'
      : listed.map(([key, digest]) => `digests.json ${key} ${digest}`).join('\n'),
  );
}

function hostKey() {
  const key = `${process.platform}-${process.arch}`;
  if (!PLATFORMS.includes(key)) fail(`no lamaste-tls build for ${key}`);
  return key;
}

function installHost(binary) {
  const key = hostKey();
  if (binary === undefined) {
    const { version } = JSON.parse(readFileSync(path.join(CLIENT, 'package.json'), 'utf8'));
    execFileSync('cargo', ['build', '--release', '--locked'], {
      cwd: HELPER,
      stdio: 'inherit',
      env: { ...process.env, LAMASTE_TLS_VERSION: version },
    });
    binary = path.join(HELPER, 'target', 'release', 'lamaste-tls');
  }
  const target = binaryOf(key);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(binary, target);
  chmodSync(target, 0o755);
  console.log(`${binary} → ${target}`);
  write(false);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  if (
    command === 'write' &&
    (rest.length === 0 || (rest.length === 1 && rest[0] === '--require-all'))
  ) {
    write(rest[0] === '--require-all');
  } else if (command === 'install-host' && rest.length === 0) {
    installHost(undefined);
  } else if (command === 'install-host' && rest.length === 2 && rest[0] === '--binary') {
    installHost(path.resolve(rest[1]));
  } else {
    console.error('usage: digests.mjs write [--require-all] | install-host [--binary <path>]');
    process.exit(2);
  }
}
