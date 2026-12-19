/**
 * The `lamaste-tls` helper on the relay.
 *
 * `lamaste-server` presents the admin certificate to the panel through core's
 * transport, which takes the helper when it is verified (`@lamalibre/lamaste-tls`
 * locates its platform package and checks the binary against the client's
 * `digests.json`). The platform package is an optional dependency of the client,
 * so an install that cannot fetch it goes on without it, and the CLI falls back
 * to curl. create-lamaste therefore carries the Linux platform packages in its
 * own `vendor/tls/` (bundle-vendor, `vendorTlsHelpers`) and puts the relay's
 * beside the client it installed (`deployVendoredTlsHelper`): the helper comes
 * with the installer, with no further download.
 *
 * Nothing here decides whether a binary is trusted — the locator does, on every
 * run. A vendored binary is placed only when its digest is the one the installed
 * client lists, so a copy can never turn a working helper into a refused one.
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, cp, lstat, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** The platforms a relay runs on (Ubuntu, x64 or arm64). */
export const RELAY_TLS_PLATFORMS = ['linux-x64', 'linux-arm64'];

const CLIENT = '@lamalibre/lamaste-tls';

/**
 * The helper platform of a relay, or null for one without a build.
 *
 * @param {string} [platform]
 * @param {string} [arch]
 * @returns {string | null}
 */
export function relayTlsPlatform(platform = process.platform, arch = process.arch) {
  const key = `${platform}-${arch}`;
  return RELAY_TLS_PLATFORMS.includes(key) ? key : null;
}

/** @param {string} file */
async function sha256Of(file) {
  return createHash('sha256')
    .update(await readFile(file))
    .digest('hex');
}

/**
 * Copy into `vendorDir/tls/<platform>/` (package.json and bin/) each relay
 * platform package the built client's `digests.json` lists — its binary
 * checked against that digest. A platform it does not list (a development
 * build that made the helper for this machine only) is left out, and the
 * relay then installs it from the registry; one it lists without that binary
 * fails the bundle. A release writes all four digests, so its installer
 * carries both.
 *
 * @param {{ monorepoRoot: string, vendorDir: string, log?: (line: string) => void }} options
 * @returns {Promise<string[]>} the platforms vendored
 */
export async function vendorTlsHelpers({ monorepoRoot, vendorDir, log = () => {} }) {
  const digestsPath = join(monorepoRoot, 'packages', 'tls', 'client', 'digests.json');
  if (!existsSync(digestsPath)) {
    throw new Error(`${digestsPath} not found. Run "npm run build" first.`);
  }
  const digests = JSON.parse(await readFile(digestsPath, 'utf8'));
  const vendored = [];
  for (const platform of RELAY_TLS_PLATFORMS) {
    const want = digests[platform];
    if (want === undefined) {
      log(`Skipped vendor/tls/${platform} (digests.json lists no ${platform} helper)`);
      continue;
    }
    const source = join(monorepoRoot, 'packages', 'tls', 'platforms', platform);
    const binary = join(source, 'bin', 'lamaste-tls');
    if (!existsSync(binary)) {
      throw new Error(`digests.json lists ${platform}, but ${binary} does not exist`);
    }
    const have = await sha256Of(binary);
    if (have !== want) {
      throw new Error(`${binary} is ${have}, not the ${want} digests.json lists`);
    }
    const dest = join(vendorDir, 'tls', platform);
    await mkdir(join(dest, 'bin'), { recursive: true });
    await cp(join(source, 'package.json'), join(dest, 'package.json'));
    await cp(binary, join(dest, 'bin', 'lamaste-tls'));
    await chmod(join(dest, 'bin', 'lamaste-tls'), 0o755);
    vendored.push(platform);
    log(`Bundled vendor/tls/${platform} (lamaste-tls ${want})`);
  }
  return vendored;
}

/**
 * The directory of the `@lamalibre/lamaste-tls` client the installed core uses:
 * nested under core when npm put it there, else at the top of `node_modules`.
 *
 * @param {string} installDir  the package directory npm installed into
 * @returns {string | null}
 */
export function installedTlsClientDir(installDir) {
  const top = join(installDir, 'node_modules');
  for (const dir of [
    join(top, '@lamalibre', 'lamaste', 'node_modules', '@lamalibre', 'lamaste-tls'),
    join(top, '@lamalibre', 'lamaste-tls'),
  ]) {
    if (existsSync(join(dir, 'package.json'))) return dir;
  }
  return null;
}

/**
 * Put the vendored helper of this relay's platform beside the client installed
 * in `installDir` (`node_modules/@lamalibre/lamaste-tls-<platform>`), replacing
 * whatever npm installed there: copied into a fresh sibling, then renamed into
 * place. Placed only when the installed client lists exactly its digest — else
 * the installed tree is left as npm made it and the reason returned.
 *
 * @param {string} vendorDir
 * @param {string} installDir
 * @param {{ platform?: string | null }} [options]
 * @returns {Promise<{ placed: boolean, detail: string }>}
 */
export async function deployVendoredTlsHelper(vendorDir, installDir, options = {}) {
  const platform = options.platform === undefined ? relayTlsPlatform() : options.platform;
  if (platform === null) {
    return {
      placed: false,
      detail: `no lamaste-tls build for ${process.platform}-${process.arch}`,
    };
  }
  const source = join(vendorDir, 'tls', platform);
  const binary = join(source, 'bin', 'lamaste-tls');
  if (!existsSync(binary)) {
    return { placed: false, detail: `this installer carries no ${platform} helper` };
  }
  const client = installedTlsClientDir(installDir);
  if (client === null) {
    return { placed: false, detail: `${CLIENT} is not installed in ${installDir}` };
  }
  let listed;
  try {
    listed = JSON.parse(await readFile(join(client, 'digests.json'), 'utf8'))[platform];
  } catch {
    listed = undefined;
  }
  const have = await sha256Of(binary);
  if (listed !== have) {
    return {
      placed: false,
      detail: `the installed ${CLIENT} lists ${listed ?? 'no digest'} for ${platform}, not the vendored ${have}`,
    };
  }
  // The package must be the one the installed client resolves: its own name, the client's
  // version (the locator reads the package's manifest as well as its binary).
  const packageName = `@lamalibre/lamaste-tls-${platform}`;
  let clientVersion;
  let vendored;
  try {
    clientVersion = JSON.parse(await readFile(join(client, 'package.json'), 'utf8')).version;
    vendored = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
  } catch {
    vendored = null;
  }
  if (
    vendored === null ||
    typeof clientVersion !== 'string' ||
    vendored.name !== packageName ||
    vendored.version !== clientVersion
  ) {
    return {
      placed: false,
      detail: `the vendored package is ${vendored?.name ?? '(unreadable)'}@${vendored?.version ?? '?'}, not ${packageName}@${clientVersion ?? '?'} as the installed ${CLIENT}`,
    };
  }
  const target = join(dirname(client), `lamaste-tls-${platform}`);
  const staging = `${target}.create-lamaste-${process.pid}`;
  await rm(staging, { recursive: true, force: true });
  try {
    await mkdir(join(staging, 'bin'), { recursive: true, mode: 0o755 });
    await cp(join(source, 'package.json'), join(staging, 'package.json'));
    await cp(binary, join(staging, 'bin', 'lamaste-tls'));
    await chmod(join(staging, 'bin', 'lamaste-tls'), 0o755);
    try {
      await lstat(target);
      await rm(target, { recursive: true, force: true });
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    await rename(staging, target);
  } finally {
    // Gone after a rename; what a failure left behind.
    await rm(staging, { recursive: true, force: true });
  }
  return { placed: true, detail: `lamaste-tls ${platform} ${have}` };
}
