/**
 * What an application host with a native client serves to anyone
 * (native-apps-design.md D6), written by the panel under
 * {@link NATIVE_FILES_ROOT}`/<fqdn>/` and named by the host's vhost
 * (`nginx.js` `nativeAppLocations`):
 *
 * - `oauth-protected-resource.json` — the host's OAuth 2.0 Protected
 *   Resource Metadata (RFC 9728; core `renderProtectedResourceMetadata`):
 *   its resource, its domain's sign-in, and its served native clients of
 *   either kind — how an app finds the client of its kind from the host's
 *   address alone;
 * - `apple-app-site-association` — only when its mobile client names an
 *   iOS app: its bundles, and only the redirect paths as universal-link
 *   components (core `renderAppleAppSiteAssociation`);
 * - `assetlinks.json` — only when its mobile client names an Android app
 *   (core `renderAssetLinks`);
 * - `redirect.html` — the page a browser that reaches a mobile client's
 *   redirect path gets (core `renderNativeRedirectPage`), in the domain's
 *   language and brand.
 *
 * Only served clients count (enabled, their host present, enabled, not
 * public, under an active domain). A host whose only served client is a
 * desktop client gets the discovery document alone: its client redirects
 * to the device's loopback, so no association file or redirect page
 * (desktop-native-clients-design.md D3, as revised). A host's directory
 * goes when it no longer has a served client. Files are 0640 and
 * directories 0750 under the web root, whose setgid group (`www-data`)
 * nginx reads with; each file is replaced by a rename, only when its
 * content changed.
 *
 * Beside them, `native-host.json` (never served: the vhost names files by
 * exact location) records what the last successful sync wrote for the host:
 * its redirect paths and its files. A host's vhost renders its native
 * locations and its bearer `401`'s `resource_metadata` from that record and
 * the files actually on disk ({@link nativeHostOf}), never from the live
 * clients' settings, so whenever and by whomever a vhost is rendered — a client
 * change, the native tick, the start-up reconcile, an unrelated site or
 * tunnel edit — it names only files that exist, and only while a client it
 * was written for is still registered on that host. Whether `Authorization` is
 * kept from the host's backend follows the clients themselves
 * ({@link nativeGuardOf}), never the files: it is never delayed.
 */

import crypto from 'node:crypto';
import { lstat, mkdir, open, readdir, readFile, rename, rm, unlink } from 'node:fs/promises';
import path from 'node:path';

import {
  PromiseChainMutex,
  isNativeRedirectPath,
  renderAppleAppSiteAssociation,
  renderAssetLinks,
  renderProtectedResourceMetadata,
} from '@lamalibre/lamaste';
import { renderNativeRedirectPage } from '@lamalibre/lamaste/server';

import { NATIVE_FILES } from './nginx.js';

/** Where the native clients' hosts keep their files. */
export const NATIVE_FILES_ROOT =
  process.env.LAMALIBRE_LAMASTE_NATIVE_FILES_ROOT || '/var/www/lamaste/native';

const FILE_MODE = 0o640;
/** What the last successful sync wrote for a host (not served). */
const HOST_RECORD = 'native-host.json';
/** One sync at a time (the native tick and a client change may overlap). */
const syncMutex = new PromiseChainMutex();
const DIR_MODE = 0o750;
/** A host's directory name: its fqdn, lower case. */
const HOST_DIR_RE = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/;
/** A temporary file {@link writeIfChanged} left behind (a crash between write and rename). */
const TEMP_FILE_RE = /\.tmp-[0-9a-f]{12}$/;

let deps = null;

/**
 * Replace the served clients' source (tests).
 *
 * @param {{ listNativeClients?: () => Promise<object[]>, pageInputsOf?: (domain: string) => Promise<object>, root?: string } | null} override
 */
export function setNativeFilesDepsForTests(override) {
  deps = override;
}

async function allClients() {
  if (deps?.listNativeClients) return deps.listNativeClients();
  const { listNativeClients } = await import('./native-apps.js');
  return listNativeClients();
}

/**
 * The hosts with a served native client, by hostname: the host's domain and
 * its served client of each kind. A kind two served clients claim for one
 * hostname (two hosts of one name — never, hostnames are unique) is no
 * one's, as in Gatekeeper's projection.
 *
 * @returns {Promise<Map<string, { fqdn: string, domain: string, mobile: object | null, desktop: object | null }>>}
 */
async function servedHosts() {
  const hosts = new Map();
  const conflicted = new Set();
  for (const c of await allClients()) {
    if (!c.served || !c.fqdn || !c.domain) continue;
    const kind = c.kind === 'desktop' ? 'desktop' : 'mobile';
    let host = hosts.get(c.fqdn);
    if (!host) {
      host = { fqdn: c.fqdn, domain: c.domain, mobile: null, desktop: null };
      hosts.set(c.fqdn, host);
    }
    const key = `${c.fqdn} ${kind}`;
    if (host[kind] || conflicted.has(key)) {
      conflicted.add(key);
      host[kind] = null;
    } else {
      host[kind] = c;
    }
  }
  for (const [fqdn, host] of hosts) {
    if (!host.mobile && !host.desktop) hosts.delete(fqdn);
  }
  return hosts;
}

/**
 * Whether a native client of any kind — served or not — is registered for
 * the host `fqdn`: its vhost then never passes `Authorization` to a backend nor a
 * backend's `WWW-Authenticate` back (`nginx.js` `NATIVE_BACKEND_GUARD`;
 * security review M1, L3) — a disabled client's app still holds tokens, and
 * a host made public by a race with the client's creation still has one.
 *
 * @param {string} fqdn
 */
export async function nativeGuardOf(fqdn) {
  const name = String(fqdn).toLowerCase();
  return (await allClients()).some((c) => c.fqdn === name);
}

async function pageInputs(domain) {
  if (deps?.pageInputsOf) return deps.pageInputsOf(domain);
  const { pageInputsOf } = await import('./auth-branding.js');
  return pageInputsOf(domain);
}

function root() {
  return deps?.root ?? NATIVE_FILES_ROOT;
}

/** The directory of the host `fqdn`'s files. Throws on a name no host can have. */
export function nativeFilesDir(fqdn) {
  const name = String(fqdn).toLowerCase();
  if (!HOST_DIR_RE.test(name) || name.includes('..')) {
    throw new Error(`Not a host name: ${fqdn}`);
  }
  return path.join(root(), name);
}

/**
 * The files a host's served clients make — its discovery document and, for
 * a mobile client, its association files — rendered by the core's pure
 * renderers, with the host's directory name checked. Throws when a client
 * is one the renderers refuse: the sync leaves such a host without files,
 * and its vhost then names none ({@link nativeHostOf}). The redirect page is not here: it follows the
 * domain's brand and language, read from the state database — a failure
 * there concerns every host of the domain and is thrown by the sync.
 *
 * @param {{ fqdn: string, domain: string, mobile: object | null, desktop: object | null }} host
 * @returns {Map<string, string>}
 */
function clientFilesOf(host) {
  nativeFilesDir(host.fqdn);
  const files = new Map();
  const metadata = renderProtectedResourceMetadata({
    fqdn: host.fqdn,
    domain: host.domain,
    clients: [host.mobile, host.desktop]
      .filter(Boolean)
      .map((c) =>
        c.kind === 'desktop'
          ? { clientId: c.clientId, kind: 'desktop', loopbackPaths: c.loopbackPaths }
          : { clientId: c.clientId, kind: 'mobile', redirectPaths: c.redirectPaths },
      ),
  });
  if (metadata) {
    files.set(NATIVE_FILES.protectedResourceMetadata, `${JSON.stringify(metadata)}\n`);
  }
  const client = host.mobile;
  if (!client) return files;
  const aasa = renderAppleAppSiteAssociation(client.associations, client.redirectPaths);
  if (aasa) files.set(NATIVE_FILES.appleAppSiteAssociation, `${JSON.stringify(aasa)}\n`);
  const links = renderAssetLinks(client.associations);
  if (links) files.set(NATIVE_FILES.assetLinks, `${JSON.stringify(links)}\n`);
  return files;
}

/**
 * What the vhost of host `fqdn` serves for its native clients — the files'
 * directory, the mobile client's redirect paths, and which association
 * files exist — or null when the host serves no discovery document. Read
 * from what the last successful sync wrote ({@link HOST_RECORD}) and the
 * files on disk now. A file is named only when the record lists it and it
 * exists, and only while the client it was written for is still registered
 * on the host (enabled or not): the discovery document while any of the
 * record's clients is, the mobile client's files (`redirect.html`, its
 * redirect paths, the association files) while that client is. A client
 * deleted, or a host deleted and made again under the same name, never has
 * its files named; a sync that failed leaves record and files as they were,
 * so a client disabled meanwhile — which Authelia no longer signs in —
 * keeps its last files until a sync succeeds.
 *
 * A directory without a record (written by a panel before it kept one)
 * names the files on disk while the host has any client, and takes its
 * redirect paths from the served clients, still only where `redirect.html`
 * exists; the next sync writes the record.
 *
 * @param {string} fqdn
 * @returns {Promise<{ dir: string, redirectPaths: string[], appleAppSiteAssociation: boolean, assetLinks: boolean } | null>}
 */
export async function nativeHostOf(fqdn) {
  const name = String(fqdn).toLowerCase();
  let dir;
  try {
    dir = nativeFilesDir(name);
  } catch {
    return null;
  }
  const record = parseHostRecord(await readIfFile(path.join(dir, HOST_RECORD)));
  const registered = new Set(
    (await allClients()).filter((c) => c.fqdn === name).map((c) => c.clientId),
  );
  const onDisk = async (file) => (await readIfFile(path.join(dir, file))) !== null;
  let named;
  let redirectPaths;
  if (record) {
    if (!record.clients.some((id) => registered.has(id))) return null;
    const mobile = record.mobile && registered.has(record.mobile.clientId) ? record.mobile : null;
    named = async (file) =>
      (MOBILE_FILES.has(file)
        ? Boolean(mobile?.files.includes(file))
        : record.files.includes(file)) && (await onDisk(file));
    redirectPaths = mobile?.redirectPaths ?? [];
  } else {
    if (registered.size === 0) return null;
    named = onDisk;
    const host = (await servedHosts()).get(name);
    redirectPaths = host?.mobile ? [...host.mobile.redirectPaths] : [];
  }
  if (!(await named(NATIVE_FILES.protectedResourceMetadata))) return null;
  return {
    dir,
    redirectPaths: (await named(NATIVE_FILES.redirectPage))
      ? redirectPaths.filter((p) => isNativeRedirectPath(p))
      : [],
    appleAppSiteAssociation: await named(NATIVE_FILES.appleAppSiteAssociation),
    assetLinks: await named(NATIVE_FILES.assetLinks),
  };
}

/** The files a host's mobile client makes (named only while it is registered). */
const MOBILE_FILES = new Set([
  NATIVE_FILES.redirectPage,
  NATIVE_FILES.appleAppSiteAssociation,
  NATIVE_FILES.assetLinks,
]);

/** A host record, or null when there is none or it cannot be read. */
function parseHostRecord(text) {
  if (text === null) return null;
  try {
    const record = JSON.parse(text);
    const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
    const mobile = record?.mobile ?? null;
    if (
      record?.v !== 2 ||
      !strings(record.clients) ||
      !strings(record.files) ||
      (mobile !== null &&
        (typeof mobile.clientId !== 'string' ||
          !strings(mobile.files) ||
          !strings(mobile.redirectPaths)))
    ) {
      return null;
    }
    return { clients: record.clients, files: record.files, mobile };
  } catch {
    return null;
  }
}

/**
 * A host's record: the clients the files were written for, the files
 * shared by them (the discovery document), and the mobile client's own
 * files and redirect paths.
 */
function hostRecord(host, files) {
  const names = [...files.keys()].sort();
  return `${JSON.stringify({
    v: 2,
    clients: [host.mobile, host.desktop]
      .filter(Boolean)
      .map((c) => c.clientId)
      .sort(),
    files: names.filter((f) => !MOBILE_FILES.has(f)),
    mobile: host.mobile
      ? {
          clientId: host.mobile.clientId,
          files: names.filter((f) => MOBILE_FILES.has(f)),
          redirectPaths: [...host.mobile.redirectPaths],
        }
      : null,
  })}\n`;
}

async function readIfFile(file) {
  try {
    const info = await lstat(file);
    if (!info.isFile()) return null;
    return await readFile(file, 'utf-8');
  } catch {
    return null;
  }
}

/** Write `content` at `file` unless it holds it already: a new 0640 file, then a rename. */
async function writeIfChanged(file, content) {
  if ((await readIfFile(file)) === content) return false;
  const tmp = `${file}.tmp-${crypto.randomBytes(6).toString('hex')}`;
  const fh = await open(tmp, 'wx', FILE_MODE);
  try {
    await fh.writeFile(content, 'utf-8');
    await fh.chmod(FILE_MODE);
    await fh.sync();
  } finally {
    await fh.close();
  }
  try {
    await rename(tmp, file);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
  return true;
}

/** Make a directory's renames and removals durable. */
async function syncDirectory(dir) {
  const fh = await open(dir, 'r');
  try {
    await fh.sync();
  } finally {
    await fh.close();
  }
}

/**
 * Bring every host's files in line with the served clients: each host's
 * files written (only those that changed), files it no longer has
 * removed, the directories of hosts without a served client removed.
 * A host whose clients' files cannot be rendered ({@link clientFilesOf}) is
 * logged and left without files (its directory removed, its vhost without
 * locations); the others are not held up. The redirect pages are rendered
 * first, once per domain, from the state database: a failed read or render
 * throws before anything is written or removed, so every host keeps its
 * last good files.
 *
 * For each host the files are written first, then its record
 * ({@link HOST_RECORD}), and only then are the files it no longer has
 * removed: a vhost rendered at any moment names only files on disk
 * ({@link nativeHostOf}). One sync runs at a time. Returns the hosts whose
 * files changed — their vhosts are rewritten by the caller. Throws on a
 * read or write failure (the callers log it; the next sync tries again).
 *
 * @param {{ logger?: import('pino').Logger }} [opts]
 * @returns {Promise<string[]>}
 */
export function syncNativeAppFiles({ logger } = {}) {
  return syncMutex.run(() => syncLocked(logger));
}

async function syncLocked(logger) {
  const hosts = await servedHosts();
  // The redirect page, rendered once per domain from the domain's brand and
  // language before any file is touched: a database that fails or is busy,
  // or a page that cannot be rendered, throws here.
  const pageOf = new Map();
  for (const host of hosts.values()) {
    const domain = host.mobile?.domain;
    if (!domain || pageOf.has(domain)) continue;
    const { brand, language } = await pageInputs(domain);
    pageOf.set(domain, renderNativeRedirectPage({ brand, language, domain }));
  }
  const base = root();
  await mkdir(base, { recursive: true, mode: DIR_MODE });
  const changed = [];
  const keep = new Set();
  const failed = [];
  for (const host of hosts.values()) {
    // A host whose clients the core renderers refuse is left without files —
    // its directory goes below, so nothing stale is served — and every
    // other host is still brought in line, as Authelia's rendering skips an
    // invalid client. Only the pure renderers are inside this check.
    let files;
    try {
      files = clientFilesOf(host);
    } catch (err) {
      failed.push(host.fqdn);
      logger?.error(
        { host: host.fqdn, err: err.message },
        'Native app files could not be rendered for a host; it serves none',
      );
      continue;
    }
    if (host.mobile) files.set(NATIVE_FILES.redirectPage, pageOf.get(host.mobile.domain));
    const dir = nativeFilesDir(host.fqdn);
    keep.add(path.basename(dir));
    await mkdir(dir, { recursive: true, mode: DIR_MODE });
    let touched = false;
    // Temporary files a crash left behind: only this sync writes here.
    for (const entry of await readdir(dir)) {
      if (TEMP_FILE_RE.test(entry)) await rm(path.join(dir, entry), { force: true });
    }
    for (const [name, content] of files) {
      if (await writeIfChanged(path.join(dir, name), content)) touched = true;
    }
    if (await writeIfChanged(path.join(dir, HOST_RECORD), hostRecord(host, files))) {
      touched = true;
    }
    for (const name of Object.values(NATIVE_FILES)) {
      if (!files.has(name) && (await readIfFile(path.join(dir, name))) !== null) {
        await unlink(path.join(dir, name));
        touched = true;
      }
    }
    if (touched) {
      await syncDirectory(dir);
      changed.push(host.fqdn);
    }
  }
  for (const entry of await readdir(base)) {
    if (keep.has(entry) || !HOST_DIR_RE.test(entry)) continue;
    await rm(path.join(base, entry), { recursive: true, force: true });
    changed.push(entry);
  }
  if (changed.length > 0) await syncDirectory(base);
  if (changed.length > 0) logger?.info({ hosts: changed.length }, 'Native app files written');
  if (failed.length > 0) logger?.error({ hosts: failed.length }, 'Native app files not rendered');
  return changed;
}
