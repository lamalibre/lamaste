// What the client's tests share: the helper binary under test, fake npm layouts around it, and
// stand-in helpers that misbehave. Certificates and servers come from the helper's own test
// support (`Pki`, `listen`, `scratch`), which also checks the binary and the OpenSSL exist.

import { createHash } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { HELPER, scratch } from '../../helper/test/support.js';

export { HELPER, Pki, listen, scratch, pinOf } from '../../helper/test/support.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CLIENT_ROOT = path.resolve(here, '..');
export const VERSION = JSON.parse(
  readFileSync(path.join(CLIENT_ROOT, 'package.json'), 'utf8'),
).version;
export const PLATFORM = `${process.platform}-${process.arch}`;

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * An npm install of `@lamalibre/lamaste-tls` and its platform package in a scratch directory, as
 * `locateTlsHelper` finds it: `binary` (bytes or a path) as the platform's `bin/lamaste-tls`, and
 * `digests.json` listing `digest` (the binary's own by default). Answers the options that point
 * `locateTlsHelper` at it, with a fresh home.
 */
export function layout({
  binary = HELPER,
  digest,
  version = VERSION,
  name = `@lamalibre/lamaste-tls-${PLATFORM}`,
  symlink = false,
  digests,
  binaryMode = 0o755,
} = {}) {
  // Real path: resolution (and so the verdict's paths) follows symlinks such as macOS's /var.
  const root = realpathSync(scratch());
  const modules = path.join(root, 'node_modules', '@lamalibre');
  const client = path.join(modules, 'lamaste-tls');
  const platform = path.join(modules, `lamaste-tls-${PLATFORM}`);
  mkdirSync(client, { recursive: true });
  mkdirSync(path.join(platform, 'bin'), { recursive: true });
  writeFileSync(
    path.join(client, 'package.json'),
    JSON.stringify({ name: '@lamalibre/lamaste-tls', version: VERSION }),
  );
  writeFileSync(path.join(platform, 'package.json'), JSON.stringify({ name, version }));
  const bytes = Buffer.isBuffer(binary) ? binary : readFileSync(binary);
  const installPath = path.join(platform, 'bin', 'lamaste-tls');
  if (symlink) {
    const real = path.join(root, 'real-lamaste-tls');
    writeFileSync(real, bytes, { mode: 0o755 });
    symlinkSync(real, installPath);
  } else {
    writeFileSync(installPath, bytes);
    chmodSync(installPath, binaryMode);
  }
  writeFileSync(
    path.join(client, 'digests.json'),
    JSON.stringify(digests ?? { [PLATFORM]: digest ?? sha256(bytes) }),
  );
  const home = path.join(root, 'home');
  mkdirSync(home, { mode: 0o700 });
  const require = createRequire(path.join(client, 'package.json'));
  return {
    root,
    home,
    installPath,
    bytes,
    options: {
      packageRoot: client,
      resolve: (request) => require.resolve(request),
      platform: PLATFORM,
      home,
    },
  };
}

/** The directory the private copies go to under `home`. */
export function cacheDir(home) {
  return path.join(realpathSync(home), '.lamalibre', 'lamaste', 'tls-helper');
}

/**
 * A stand-in helper: a Node script run as the helper is (absolute path, empty environment). Its
 * `source` runs with `writeStatus(object)` and `frame()` (resolves the config frame read from
 * stdin) in scope.
 */
export function standIn(source) {
  const file = path.join(scratch(), 'stand-in');
  writeFileSync(
    file,
    `#!${process.execPath}
const out = (bytes) => new Promise((r) => process.stdout.write(bytes, r));
const writeStatus = (object) => {
  const body = Buffer.from(JSON.stringify(object));
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(body.length);
  return out(Buffer.concat([prefix, body]));
};
const frame = () => new Promise((resolve) => {
  let buffer = Buffer.alloc(0);
  const onData = (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    if (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32BE(0)) {
      process.stdin.removeListener('data', onData);
      process.stdin.pause();
      const length = buffer.readUInt32BE(0);
      resolve({ config: JSON.parse(buffer.subarray(4, 4 + length)), rest: buffer.subarray(4 + length) });
    }
  };
  process.stdin.on('data', onData);
});
(async () => {
${source}
})();
`,
    { mode: 0o755 },
  );
  return file;
}

/** A shell script stand-in for `--version` checks. */
export function shellScript(body) {
  const file = path.join(scratch(), 'script');
  writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
}

/** Whether a process is still running. */
export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
