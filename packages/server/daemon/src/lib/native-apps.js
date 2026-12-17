/**
 * Native clients — at most one of each kind per application host
 * (native-apps-design.md D2; desktop-native-clients-design.md D1).
 *
 * An administrator registers a native client for a user-surface host: a
 * plugin-owned site, or a tunnel bound to plugin routes. A **mobile** client
 * redirects to paths it claims on the host (with app association files); a
 * **desktop** client to loopback paths on the device
 * (`http://127.0.0.1<path>`, any port), with nothing on the host. Lamaste
 * renders it into Authelia as a public OIDC client (core
 * `renderNativeClient`: PKCE `S256`, authorization code + refresh token, the
 * host's audience and its redirect URIs by kind, the domain's two-factor
 * policy) and tells
 * Gatekeeper which client belongs to which host (`native-apps.json`, the
 * projection its bearer check reads). The token broker
 * (`routes/native-oauth.js`) and the grants (`lib/native-grants.js`) do the
 * rest.
 *
 * The client's host is named by kind and id; its hostname and domain are
 * read from `sites.json` / `tunnels.json` on every use, never stored twice.
 * A client is **served** — rendered into Authelia, listed to Gatekeeper,
 * answered by the broker — while it is enabled, its host entry exists and
 * its host lies under an active domain. A host entry that is gone (its
 * tunnel or site deleted) takes the client with it
 * ({@link reconcileNativeClientHosts}).
 *
 * Authelia's OIDC section and Gatekeeper's projection are written by one
 * writer, under the domain rendering lock (`lib/plugin-oidc.js`
 * `syncOidcClients`, which asks {@link planNativeClients} for the native
 * clients and {@link writeNativeAppsProjection} for the projection).
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import {
  NATIVE_APPS_PROJECTION_FILE,
  NativeClientCreateSchema,
  NativeClientUpdateSchema,
  atomicWriteJSONIfChanged,
  domainOfHost,
  nativeAudience,
  nativeClientId,
  nativeClientLifetimesValid,
  nativeClientUpdateKindError,
  nativeClientRedirectUris,
  parseNativeAppsProjection,
  siteUserSurfaceRoute,
  userSurfaceHosts,
} from '@lamalibre/lamaste';

import { httpError } from './app-error.js';
import { recordAuditBestEffort } from './audit.js';
import { activeDomainNames } from './domains.js';
import { appVhostName, hasNativeBackendGuard, readInstalledVhost } from './nginx.js';
import { deleteNativeGrantsOfClient, revokeNativeGrants } from './native-grants.js';
import { notifyAdminsBestEffort } from './notifications.js';
import { getStateDb } from './state-db.js';
import { readSites, readTunnels } from './state.js';

const STATE_DIR = process.env.LAMALIBRE_LAMASTE_STATE_DIR || '/etc/lamalibre/lamaste';

/** Gatekeeper's projection of the native clients (0600; core names and reads it). */
export { NATIVE_APPS_PROJECTION_FILE };

/** Whether an error is SQLite's UNIQUE constraint. */
const isUniqueViolation = (err) => /UNIQUE constraint failed/.test(err?.message ?? '');

/**
 * A client row as the API and the renderers read it (the host not yet
 * resolved).
 */
function clientOf(row) {
  return {
    clientId: row.client_id,
    kind: row.kind,
    hostKind: row.host_kind,
    hostId: row.host_id,
    name: row.name,
    redirectPaths: JSON.parse(row.redirect_paths_json),
    loopbackPaths: JSON.parse(row.loopback_paths_json),
    accessTokenMinutes: row.access_token_minutes,
    idleDays: row.idle_days,
    absoluteDays: row.absolute_days,
    associations: JSON.parse(row.associations_json),
    enabled: row.enabled === 1,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    version: row.version,
  };
}

/** Every native client, unresolved. */
async function clientRows() {
  const db = await getStateDb();
  return db.prepare('SELECT * FROM native_clients ORDER BY client_id').all().map(clientOf);
}

/**
 * The state files a host is resolved against, read once — with the tunnel
 * hosts of native clients whose installed vhost would pass `Authorization`
 * to their backend ({@link unguardedTunnelHosts}).
 *
 * `vhosts` says which tunnels' vhosts are read: `'all'` (the default),
 * `'none'` (a site's client: a site has no guard to check) or
 * `{ tunnel: id }` (enough to resolve one client of it — the broker's and
 * the bearer path's one client).
 *
 * @param {{ logger?: import('pino').Logger, vhosts?: VhostScope }} [opts]
 * @returns {Promise<HostState>}
 */
export async function readHostState({ logger, vhosts = 'all' } = {}) {
  const [tunnels, sites, domains] = await Promise.all([
    readTunnels(),
    readSites(),
    activeDomainNames(),
  ]);
  return {
    tunnels,
    sites,
    domains,
    unguarded: await unguardedTunnelHosts(tunnels, logger, vhosts),
  };
}

/** @typedef {'all' | 'none' | { tunnel: string }} VhostScope */

/** A scope this module does not know reads nothing it should: refused, never read as "none". */
function assertVhostScope(scope) {
  if (scope === 'all' || scope === 'none') return;
  if (scope && typeof scope === 'object' && typeof scope.tunnel === 'string') return;
  throw new TypeError('Unknown vhost scope');
}

/**
 * @typedef {{ tunnels: object[], sites: object[], domains: string[], unguarded: Set<string> }} HostState
 *   `unguarded`: the tunnel hostnames whose installed vhost lacks the native
 *   guard ({@link unguardedTunnelHosts}) — required: a state without it
 *   would admit every tunnel host's client.
 */

/**
 * The hostnames of the tunnels that host a native client and whose
 * installed vhost lacks the native guard (`nginx.js`
 * `hasNativeBackendGuard`): a bearer token sent there would reach the
 * backend. Read from the vhost on disk — so it holds across restarts, a
 * crash after a client's row was written, and rewrites nginx refused —
 * whether the vhost is linked or not (a link may come back without a
 * rewrite). A tunnel without a vhost passes nothing. A vhost that cannot
 * be read counts as unguarded (logged): its clients are left out, the
 * others are not held up.
 *
 * @param {object[]} tunnels
 * @param {import('pino').Logger} [logger]
 * @param {VhostScope} [scope] whose vhosts are read
 * @returns {Promise<Set<string>>}
 */
async function unguardedTunnelHosts(tunnels, logger, scope = 'all') {
  assertVhostScope(scope);
  if (scope === 'none') return new Set();
  const db = await getStateDb();
  const ids = new Set(
    db
      .prepare("SELECT DISTINCT host_id FROM native_clients WHERE host_kind = 'tunnel'")
      .all()
      .map((row) => row.host_id),
  );
  const read = vhostDeps?.readInstalledVhost ?? readInstalledVhost;
  const hosts = tunnels
    .filter(
      (t) =>
        t &&
        ids.has(t.id) &&
        typeof t.fqdn === 'string' &&
        (scope === 'all' || t.id === scope.tunnel),
    )
    .map((t) => t.fqdn.toLowerCase());
  const unguarded = await Promise.all(
    hosts.map(async (fqdn) => {
      try {
        const installed = await read(appVhostName(fqdn));
        return installed !== null && !hasNativeBackendGuard(installed);
      } catch (err) {
        logger?.warn(
          { host: fqdn, err: err instanceof Error ? err.message : String(err) },
          'The vhost of a native client’s tunnel host could not be read; its clients sign no one in',
        );
        return true;
      }
    }),
  );
  return new Set(hosts.filter((_, i) => unguarded[i]));
}

/** The entry of a client's host in `sites.json` / `tunnels.json`, or null. */
function hostEntryOf(client, state) {
  const list = client.hostKind === 'site' ? state.sites : state.tunnels;
  return (Array.isArray(list) ? list : []).find((e) => e && e.id === client.hostId) ?? null;
}

/**
 * The client with its host resolved: `fqdn` and `domain` (null when the
 * host entry is gone or lies under no active domain), the user-surface
 * host it is (`host`: core `UserSurfaceHost`, null when the entry binds no
 * route), and whether it is `served` — enabled, its host present, enabled,
 * not public, under an active domain. Why not (`reason`): `disabled`,
 * `host_missing`, `host_public` (a public host has no session to stand for
 * and its backend answers every path — security review M1), `host_disabled`
 * (a disabled tunnel), `domain_inactive`, `host_guard_pending` (a tunnel
 * whose installed vhost would pass the bearer token to its backend — its
 * rewrite has not taken effect: {@link unguardedTunnelHosts}).
 */
export function resolveNativeClient(client, state) {
  if (!(state?.unguarded instanceof Set)) {
    throw new TypeError('A host state without its unguarded tunnel hosts admits no client');
  }
  const entry = hostEntryOf(client, state);
  const fqdn =
    entry && typeof entry.fqdn === 'string' && entry.fqdn.length > 0
      ? entry.fqdn.toLowerCase()
      : null;
  const domain = fqdn ? domainOfHost(fqdn, state.domains) : null;
  const host =
    userSurfaceHosts(state.tunnels, state.sites).find(
      (h) => h.kind === client.hostKind && h.id === client.hostId,
    ) ?? null;
  const reason = !client.enabled
    ? 'disabled'
    : !entry
      ? 'host_missing'
      : entry.accessMode === 'public'
        ? 'host_public'
        : entry.enabled === false
          ? 'host_disabled'
          : !domain || domain === fqdn
            ? 'domain_inactive'
            : client.hostKind === 'tunnel' && state.unguarded.has(fqdn)
              ? 'host_guard_pending'
              : null;
  return {
    ...client,
    fqdn,
    domain,
    host,
    served: reason === null,
    ...(reason === null ? {} : { reason }),
  };
}

/**
 * The redirect URIs a client is rendered with, by its kind: a desktop
 * client's loopback URIs (on the device, whatever its host), a mobile
 * client's on its host (none while the host is unresolved).
 */
function redirectUrisOf(resolved) {
  if (resolved.kind !== 'desktop' && !resolved.fqdn) return [];
  return nativeClientRedirectUris(resolved);
}

/** The API's view of a resolved client. */
function viewOf(resolved) {
  const { host, ...rest } = resolved;
  delete rest.version;
  return {
    ...rest,
    audience: resolved.fqdn ? nativeAudience(resolved.fqdn) : null,
    redirectUris: redirectUrisOf(resolved),
    accessMode: host?.accessMode ?? null,
    routes: host ? [...host.routes] : [],
    servedRoutes: host ? [...host.served] : [],
  };
}

/** Every native client, resolved against the state files as they are now. */
export async function listNativeClients() {
  const state = await readHostState();
  return (await clientRows()).map((c) => viewOf(resolveNativeClient(c, state)));
}

/** One native client, resolved — or a 404. */
export async function getNativeClient(clientId) {
  const state = await readHostState();
  return viewOf(resolveNativeClient(await clientRowOr404(clientId), state));
}

/**
 * One native client resolved, for the broker and the grants: the record
 * with its host, or null when there is none.
 *
 * Without `state`, only the client's own host's vhost is read.
 *
 * @param {string} clientId
 * @param {HostState} [state]
 */
export async function findResolvedNativeClient(clientId, state) {
  const db = await getStateDb();
  const row = db.prepare('SELECT * FROM native_clients WHERE client_id = ?').get(clientId);
  if (!row) return null;
  const client = clientOf(row);
  return resolveNativeClient(
    client,
    state ??
      (await readHostState({
        vhosts: client.hostKind === 'tunnel' ? { tunnel: client.hostId } : 'none',
      })),
  );
}

/**
 * The native clients registered for one host — served or not, at most one
 * of each kind. State.db only, no lock: safe under the tunnel and sites
 * locks.
 *
 * @param {'site' | 'tunnel'} hostKind
 * @param {string} hostId
 */
export async function nativeClientsOfHost(hostKind, hostId) {
  const db = await getStateDb();
  return db
    .prepare('SELECT * FROM native_clients WHERE host_kind = ? AND host_id = ? ORDER BY kind')
    .all(hostKind, hostId)
    .map(clientOf);
}

async function clientRowOr404(clientId) {
  const db = await getStateDb();
  const row = db.prepare('SELECT * FROM native_clients WHERE client_id = ?').get(clientId);
  if (!row) throw httpError('No native client with this id', 404, { code: 'not_found' });
  return clientOf(row);
}

/**
 * What Authelia is told of the served native clients of `domains` (the
 * active domains a rendering read): core `AutheliaNativeClient`s. Call it
 * under the domain rendering lock (`lib/plugin-oidc.js`).
 *
 * A tunnel host's client is left out while the tunnel's installed vhost
 * lacks the native guard (`host_guard_pending`, {@link unguardedTunnelHosts}):
 * no one signs in with a client whose bearer token would reach the
 * backend. A plugin-owned site needs no guard: it proxies only to the
 * panel, `Authorization` cleared. Those left out are named in
 * `guardPending`, for the caller to forget their access tokens
 * ({@link forgetGuardPendingAccessTokens}) — planning changes nothing.
 *
 * @param {ReadonlyArray<{ name: string }>} domains
 * @param {import('pino').Logger} [logger]
 * @returns {Promise<{ clients: import('@lamalibre/lamaste/server').AutheliaNativeClient[], guardPending: string[] }>}
 */
export async function planNativeClients(domains, logger) {
  const names = domains.map((d) => d.name);
  const [tunnels, sites] = await Promise.all([readTunnels(), readSites()]);
  const state = {
    tunnels,
    sites,
    domains: names,
    unguarded: await unguardedTunnelHosts(tunnels, logger),
  };
  const resolved = (await clientRows()).map((c) => resolveNativeClient(c, state));
  const clients = resolved
    .filter((c) => c.served)
    .map((c) => ({
      clientId: c.clientId,
      name: c.name,
      fqdn: c.fqdn,
      domain: c.domain,
      ...(c.kind === 'desktop'
        ? { kind: 'desktop', loopbackPaths: c.loopbackPaths }
        : { kind: 'mobile', redirectPaths: c.redirectPaths }),
      accessTokenMinutes: c.accessTokenMinutes,
      idleDays: c.idleDays,
    }));
  return { clients, guardPending: guardPendingIds(resolved) };
}

/** The ids of the clients among `resolved` left out for their host's guard. */
function guardPendingIds(resolved) {
  return resolved.filter((c) => c.reason === 'host_guard_pending').map((c) => c.clientId);
}

/**
 * Write Gatekeeper's projection of the native clients (`native-apps.json`,
 * v1, 0600; only when it changed): which clients belong to which host, with
 * their kind — what its bearer check admits a token of. Only served clients
 * are listed; a host without one refuses every bearer. Call it under the
 * domain rendering lock with the clients {@link planNativeClients} returned:
 * with `narrowOnly` before Authelia is rendered (only the clients already
 * projected, so a removal reaches Gatekeeper even when Authelia's rendering
 * fails), then without it after.
 *
 * A projection that cannot be parsed counts as empty when narrowing (fail
 * closed; logged): both writes then replace it.
 *
 * @param {ReadonlyArray<{ clientId: string, kind: 'mobile' | 'desktop', fqdn: string, domain: string }>} served
 * @param {{ narrowOnly?: boolean, logger?: import('pino').Logger }} [opts]
 */
export async function writeNativeAppsProjection(served, { narrowOnly = false, logger } = {}) {
  if (narrowOnly) {
    // Only what was projected before and still is, unchanged: removals
    // land before Authelia is told, additions only after it served them.
    let text = null;
    try {
      text = await readFile(path.join(STATE_DIR, NATIVE_APPS_PROJECTION_FILE), 'utf-8');
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
    let before = [];
    if (text !== null) {
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        // Not JSON: no entry is kept.
      }
      // Read as Gatekeeper reads it (core), so the two never differ on
      // what an entry is.
      const clients = parseNativeAppsProjection(parsed);
      if (clients !== null) {
        before = clients;
      } else {
        logger?.warn('Gatekeeper’s native-app projection could not be read; it is written anew');
      }
    }
    const key = (c) => JSON.stringify([c.clientId, c.kind, c.fqdn, c.domain]);
    const kept = new Set(before.map(key));
    served = served.filter((c) => kept.has(key(c)));
  }
  await atomicWriteJSONIfChanged(
    path.join(STATE_DIR, NATIVE_APPS_PROJECTION_FILE),
    {
      v: 1,
      clients: served.map(({ clientId, kind, fqdn, domain }) => ({
        clientId,
        kind,
        fqdn,
        domain,
        enabled: true,
      })),
    },
    { mode: 0o600 },
  );
}

/**
 * After a change of native clients: the vhosts of `hosts` — the hosts whose
 * client changed — rewritten first (their backend guard follows the
 * clients alone, `native-files.js` `nativeGuardOf`; Authelia signs no one
 * in with a tunnel host's client before the installed vhost has it —
 * {@link planNativeClients}), then Authelia and
 * Gatekeeper's projection rendered, then the hosts' files written
 * (`native-files.js`), then the vhosts of every host whose files changed
 * rewritten (best effort; warnings).
 *
 * Every render is safe at any time: a vhost names only the files a sync
 * wrote and that are on disk (`nativeHostOf`). A rewrite not done — nginx
 * refused it, the reconcile left it as it was, or the caller holds the
 * tunnel or sites lock a rewrite takes — stays pending, and the native tick does it ({@link flushPendingNativeVhosts}).
 *
 * @param {import('pino').Logger | undefined} logger
 * @param {ReadonlyArray<{ kind: 'site' | 'tunnel', id: string }>} [hosts]
 * @param {{ locksHeld?: boolean }} [opts] `locksHeld`: the caller holds the
 *   tunnel and sites locks (a web surface's move) — no vhost is rewritten
 *   here, every one is left pending for the tick
 */
async function syncProviders(logger, hosts = [], { locksHeld = false } = {}) {
  const warnings = [];
  for (const host of hosts) holdHostVhost(host);
  let failed = locksHeld ? 0 : await flushPendingNativeVhosts(logger, { renderReleased: false });
  try {
    const { syncOidcClients } = await import('./plugin-oidc.js');
    await syncOidcClients(logger);
  } catch (err) {
    logger?.warn({ err: err.message }, 'Native clients were not rendered into Authelia');
    warnings.push({
      step: 'authelia',
      message: `Authelia's OIDC clients were not rendered (${err.message}); the panel renders them again within a minute`,
    });
  }
  try {
    const { syncNativeAppFiles } = await import('./native-files.js');
    for (const fqdn of await syncNativeAppFiles({ logger })) pendingFqdns.add(fqdn);
  } catch (err) {
    logger?.warn({ err: err.message }, 'Native app files were not written');
    warnings.push({
      step: 'files',
      message: `The hosts' native app files (discovery document, association files) were not written (${err.message}); the host keeps serving its last files, and the panel writes them again within a minute`,
    });
  }
  if (!locksHeld) failed = await flushPendingNativeVhosts(logger);
  if (failed > 0) {
    warnings.push({
      step: 'vhost',
      message: `${failed === 1 ? "A host's vhost was" : `${failed} hosts' vhosts were`} not rewritten; the panel rewrites ${failed === 1 ? 'it' : 'them'} within a minute`,
    });
  }
  return warnings;
}

/**
 * The vhost rewrites still to do, in memory (the panel's start rewrites
 * every vhost — `vhost-reconcile.js` — from the files on disk): hosts by
 * kind and id, and hosts by name whose files a sync changed, resolved to a
 * site or tunnel when they are flushed.
 *
 * @type {Map<string, { kind: 'site' | 'tunnel', id: string }>}
 */
const heldVhosts = new Map();
/** @type {Set<string>} */
const pendingFqdns = new Set();
/**
 * Every hold takes the next generation; a rewrite clears only the hold it
 * started with, so a flush that overlaps another change never drops that
 * change's hold.
 */
let generation = 0;

const heldKey = (host) => `${host.kind}:${host.id}`;

function holdHostVhost(host) {
  generation += 1;
  heldVhosts.set(heldKey(host), { kind: host.kind, id: host.id, generation });
}

/**
 * Record that the files of hosts `fqdns` changed: their vhosts are
 * rewritten at the next flush (the native tick's sync).
 *
 * @param {readonly string[]} fqdns
 */
export function noteNativeFilesChanged(fqdns) {
  for (const fqdn of fqdns) pendingFqdns.add(String(fqdn).toLowerCase());
}

/**
 * Rewrite every pending vhost once: the hosts named by a changed file set
 * are resolved first (a name no host has any more is dropped — its vhost
 * went with it; a failed lookup keeps them for the next flush), then each
 * held host is rewritten; one that fails — nginx refused it, or the
 * reconcile left it as it was — stays held. With `notify` (the minute
 * tick: a retry, never the change's own attempts) a failure is raised to
 * the administrators, at most once a day per host; a rewrite that takes
 * effect clears that, so a later failure is raised at its first retry.
 * Never call it while holding the tunnel or sites lock: a rewrite takes
 * one.
 *
 * After any tunnel's rewrite Authelia is rendered again (unless
 * `renderReleased` is false: the caller renders next): one that took
 * effect signs people in with a client left out until its host's guard
 * was installed; one nginx refused corrects a rendering that read the
 * vhost between its write and its restore (`nginx -t` failing restores
 * the previous text within milliseconds — that, and the moment between a
 * guarded write and nginx's reload, are the windows left). Returns how
 * many rewrites failed.
 *
 * @param {import('pino').Logger | undefined} logger
 * @param {{ renderReleased?: boolean, notify?: boolean }} [opts]
 * @returns {Promise<number>}
 */
export async function flushPendingNativeVhosts(
  logger,
  { renderReleased = true, notify = false } = {},
) {
  if (pendingFqdns.size > 0) {
    const names = [...pendingFqdns];
    try {
      for (const host of await hostsOfFqdns(names)) holdHostVhost(host);
      for (const name of names) pendingFqdns.delete(name);
    } catch (err) {
      logger?.warn(
        { err: err.message },
        'The hosts whose native files changed were not looked up; tried again at the next tick',
      );
    }
  }
  let failed = 0;
  let render = false;
  for (const [key, held] of [...heldVhosts]) {
    const host = { kind: held.kind, id: held.id };
    if (host.kind === 'tunnel') render = true;
    try {
      await refreshHostVhost(host, logger);
      if (heldVhosts.get(key)?.generation === held.generation) heldVhosts.delete(key);
      rewriteNoticeAt.delete(key);
    } catch (err) {
      failed += 1;
      logger?.warn(
        { err: err.message, host },
        'The vhost of a native client’s host was not rewritten',
      );
      if (notify) await raiseFailedRewrite(key, host, err, logger);
    }
  }
  if (render && renderReleased) {
    try {
      const { syncOidcClients } = await import('./plugin-oidc.js');
      await syncOidcClients(logger);
    } catch (err) {
      logger?.warn(
        { err: err.message },
        'Native clients were not rendered into Authelia; the panel renders them again within a minute',
      );
    }
  }
  return failed;
}

/** When a host's failed rewrite was last raised (ms), by host key; cleared by a success. */
const rewriteNoticeAt = new Map();
/** A host whose rewrite keeps failing is raised to the administrators once in this long. */
const REWRITE_FAILURE_NOTICE_MS = 24 * 3_600_000;

/**
 * Tell the administrators that a retry of `host`'s rewrite failed — once
 * a day per host, until a rewrite of it takes effect.
 */
async function raiseFailedRewrite(key, host, err, logger, now = Date.now()) {
  const last = rewriteNoticeAt.get(key);
  if (last !== undefined && now - last < REWRITE_FAILURE_NOTICE_MS) return;
  rewriteNoticeAt.set(key, now);
  let name = `${host.kind} ${host.id}`;
  try {
    const list = host.kind === 'site' ? await readSites() : await readTunnels();
    const entry = list.find((e) => e && e.id === host.id);
    if (entry?.fqdn) name = entry.fqdn;
  } catch {
    // The id names it well enough.
  }
  await notifyAdminsBestEffort(
    {
      source: 'lamaste',
      level: 'warning',
      message:
        host.kind === 'tunnel'
          ? `The vhost of ${name} could not be rewritten for its native clients (${err.message}); they sign no one in until it is. Reconfigure the tunnel (its access mode or body limit) to rewrite it.`
          : `The vhost of ${name} could not be rewritten for its native clients (${err.message}); the panel keeps trying every minute.`,
    },
    logger,
  );
}

/**
 * Hold every tunnel host whose clients are left out because its installed
 * vhost lacks the guard (`host_guard_pending`): read from disk, so the
 * retry outlives a restart. The native tick calls it before its flush.
 *
 * @param {import('pino').Logger} [logger]
 */
export async function holdUnguardedNativeHosts(logger) {
  const state = await readHostState({ logger });
  const resolved = (await clientRows()).map((c) => resolveNativeClient(c, state));
  // Their access tokens go now: the flush's rewrite may install the guard,
  // and the rendering after it would then find nothing to forget, while a
  // token the backend saw stays live.
  await forgetGuardPendingAccessTokens(guardPendingIds(resolved), logger);
  for (const c of resolved) {
    if (c.reason === 'host_guard_pending') holdHostVhost({ kind: c.hostKind, id: c.hostId });
  }
}

/** Tests: replaces the delete of {@link forgetGuardPendingAccessTokens}. */
let tokenForgetForTests = null;

/** @param {((clientIds: readonly string[]) => Promise<number>) | null} fn */
export function setNativeTokenForgetForTests(fn) {
  tokenForgetForTests = fn;
}

/**
 * Forget the access tokens of `clientIds` — clients whose host's vhost
 * lacks the guard (`host_guard_pending`): a token already issued (≤ 15
 * min) may have reached that backend, which could replay it here — it now
 * answers `token_unknown`. The grants stay: a refresh once the client is
 * served again issues a new token. Called by the commit steps — the
 * rendering (`plugin-oidc.js`), the tick ({@link holdUnguardedNativeHosts})
 * and the bearer path — never by a plan. A failure is logged, never
 * thrown: it holds up no rendering.
 *
 * @param {readonly string[]} clientIds
 * @param {import('pino').Logger} [logger]
 */
export async function forgetGuardPendingAccessTokens(clientIds, logger) {
  if (clientIds.length === 0) return;
  try {
    const { forgetAccessTokensOfClients } = await import('./native-grants.js');
    const forgotten = await (tokenForgetForTests ?? forgetAccessTokensOfClients)(clientIds);
    if (forgotten > 0) {
      logger?.warn(
        { clients: clientIds, forgotten },
        'Access tokens of native clients whose host’s vhost lacks the guard were forgotten',
      );
    }
  } catch (err) {
    logger?.error(
      { clients: clientIds, err: err instanceof Error ? err.message : String(err) },
      'Access tokens of native clients whose host’s vhost lacks the guard could not be forgotten',
    );
  }
}

/**
 * The application hosts named `fqdns` (a plugin-owned site or a tunnel);
 * a name no host has any more is skipped.
 *
 * @param {readonly string[]} fqdns
 * @returns {Promise<Array<{ kind: 'site' | 'tunnel', id: string }>>}
 */
async function hostsOfFqdns(fqdns) {
  if (fqdns.length === 0) return [];
  const names = new Set(fqdns.map((f) => String(f).toLowerCase()));
  const out = [];
  for (const site of await readSites()) {
    if (names.has(String(site.fqdn).toLowerCase())) out.push({ kind: 'site', id: site.id });
  }
  for (const tunnel of await readTunnels()) {
    if (tunnel.fqdn && names.has(String(tunnel.fqdn).toLowerCase())) {
      out.push({ kind: 'tunnel', id: tunnel.id });
    }
  }
  return out;
}

/**
 * Bring the vhost of one application host in line with its native client —
 * a site's under the sites lock (`web-surface.js`
 * `reconcileWebSurfaceVhost`), a tunnel's through the user-surface
 * reconcile — and throw when it was not: nginx refused it, or the
 * reconcile left the tunnel's as it was (a host gone, or a tunnel without
 * a vhost, is nothing to do).
 *
 * @param {{ kind: 'site' | 'tunnel', id: string }} host
 * @param {import('pino').Logger | undefined} logger
 */
async function refreshHostVhost(host, logger) {
  if (vhostRefreshForTests) return vhostRefreshForTests(host, logger);
  if (host.kind === 'site') {
    const site = (await readSites()).find((s) => s.id === host.id);
    const route = site ? siteUserSurfaceRoute(site) : null;
    if (!route) return;
    const { reconcileWebSurfaceVhost } = await import('./web-surface.js');
    await reconcileWebSurfaceVhost(route);
    return;
  }
  const { reconcileUserSurfaceVhosts } = await import('./vhost-reconcile.js');
  const result = await reconcileUserSurfaceVhosts(
    logger ?? SILENT,
    null,
    { ids: [host.id] },
    vhostDeps?.tunnelReconcileDeps ?? undefined,
  );
  const failure =
    result.failed[0]?.error ??
    result.skipped.find((s) => s.reason !== 'no vhost installed')?.reason;
  if (failure) throw new Error(`The tunnel's vhost was not rewritten: ${failure}`);
}

/**
 * @type {{ readInstalledVhost?: (name: string) => Promise<string | null>, tunnelReconcileDeps?: object } | null}
 */
let vhostDeps = null;

/** Tests: the installed vhosts a tunnel host's guard is read from, and the reconcile's deps; null restores. */
export function setNativeVhostDepsForTests(deps) {
  vhostDeps = deps;
}

/** @type {((host: { kind: 'site' | 'tunnel', id: string }, logger: unknown) => Promise<void>) | null} */
let vhostRefreshForTests = null;

/** Tests: record (or fail) the host vhost rewrites instead of rendering nginx; null restores. */
export function setNativeHostVhostRefreshForTests(fn) {
  vhostRefreshForTests = fn;
  if (!fn) {
    heldVhosts.clear();
    pendingFqdns.clear();
    rewriteNoticeAt.clear();
  }
}

const SILENT = Object.freeze({ info() {}, warn() {}, error() {} });

const withWarnings = (warnings) => (warnings.length > 0 ? { warnings } : {});

/**
 * Register a native client (admin): a mobile client (`kind` absent or
 * `mobile`) or a desktop client. Refused: 400 `invalid_request` (the
 * schema), 400 `not_an_application_host` (the host is no user-surface host
 * under an active domain), 409 `client_exists`, 409 `host_has_client` (the
 * host has a client of that kind already).
 *
 * @param {unknown} input
 * @param {{ actor: string, logger?: import('pino').Logger }} opts
 */
export async function createNativeClient(input, { actor, logger }) {
  const parsed = NativeClientCreateSchema.safeParse(input);
  if (!parsed.success) {
    throw httpError(parsed.error.issues[0]?.message ?? 'Invalid native client', 400, {
      code: 'invalid_request',
    });
  }
  const spec = parsed.data;
  const clientId = nativeClientId(spec.slug);
  const state = await readHostState();
  const mobile = spec.kind === 'mobile';
  // Whether the host is one at all; its vhost gets the guard below.
  const candidate = resolveNativeClient(
    { clientId, kind: spec.kind, hostKind: spec.hostKind, hostId: spec.hostId, enabled: true },
    { ...state, unguarded: new Set() },
  );
  if (!candidate.served || !candidate.host) {
    throw httpError(
      'The host is not an application host under an active domain: a plugin-owned site, or a tunnel bound to plugin routes',
      400,
      { code: 'not_an_application_host' },
    );
  }
  const db = await getStateDb();
  const now = Date.now();
  const host = { kind: spec.hostKind, id: spec.hostId };
  try {
    db.prepare(
      `INSERT INTO native_clients (client_id, kind, host_kind, host_id, name,
         redirect_paths_json, loopback_paths_json, access_token_minutes, idle_days,
         absolute_days, associations_json, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      clientId,
      spec.kind,
      spec.hostKind,
      spec.hostId,
      spec.name,
      JSON.stringify(mobile ? spec.redirectPaths : []),
      JSON.stringify(mobile ? [] : spec.loopbackPaths),
      spec.accessTokenMinutes,
      spec.idleDays,
      spec.absoluteDays,
      JSON.stringify(mobile ? spec.associations : {}),
      spec.enabled ? 1 : 0,
      now,
      now,
    );
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const taken = db.prepare('SELECT 1 FROM native_clients WHERE client_id = ?').get(clientId);
    throw taken
      ? httpError('A native client with this id exists', 409, { code: 'client_exists' })
      : httpError(`This host has a ${spec.kind} native client already`, 409, {
          code: 'host_has_client',
        });
  }
  await recordAuditBestEffort(
    {
      actor,
      action: 'native-app.created',
      details: { clientId, kind: spec.kind, hostKind: spec.hostKind, hostId: spec.hostId },
    },
    logger,
  );
  const warnings = await syncProviders(logger, [host]);
  return { client: await getNativeClient(clientId), ...withWarnings(warnings) };
}

/**
 * Change a native client (admin): any setting but its id, host and kind —
 * a mobile client's redirect paths and associations, a desktop client's
 * loopback paths. 400 `invalid_request` (also a setting of the other kind),
 * 404, 409 `conflict` when it changed meanwhile. Disabling it revokes every
 * grant (`client_disabled`).
 *
 * @param {string} clientId
 * @param {unknown} input
 * @param {{ actor: string, logger?: import('pino').Logger }} opts
 */
export async function updateNativeClient(clientId, input, { actor, logger }) {
  const parsed = NativeClientUpdateSchema.safeParse(input);
  if (!parsed.success) {
    throw httpError(parsed.error.issues[0]?.message ?? 'Invalid change', 400, {
      code: 'invalid_request',
    });
  }
  const change = parsed.data;
  const current = await clientRowOr404(clientId);
  const misplaced = nativeClientUpdateKindError(current.kind, change);
  if (misplaced) throw httpError(misplaced, 400, { code: 'invalid_request' });
  const next = { ...current, ...change };
  if (!nativeClientLifetimesValid(next)) {
    throw httpError('idleDays must not exceed absoluteDays', 400, { code: 'invalid_request' });
  }
  const db = await getStateDb();
  const result = db
    .prepare(
      `UPDATE native_clients SET name = ?, redirect_paths_json = ?, loopback_paths_json = ?,
         access_token_minutes = ?, idle_days = ?, absolute_days = ?, associations_json = ?,
         enabled = ?, updated_at = ?, version = version + 1
       WHERE client_id = ? AND version = ?`,
    )
    .run(
      next.name,
      JSON.stringify(next.redirectPaths),
      JSON.stringify(next.loopbackPaths),
      next.accessTokenMinutes,
      next.idleDays,
      next.absoluteDays,
      JSON.stringify(next.associations),
      next.enabled ? 1 : 0,
      Date.now(),
      clientId,
      current.version,
    );
  if (result.changes === 0) {
    throw httpError('The native client changed meanwhile; read it again', 409, {
      code: 'conflict',
    });
  }
  let revoked = 0;
  if (current.enabled && !next.enabled) {
    revoked = (await revokeNativeGrants({ clientId }, 'client_disabled', { actor, logger })).length;
  }
  const action =
    current.enabled === next.enabled
      ? 'native-app.updated'
      : next.enabled
        ? 'native-app.enabled'
        : 'native-app.disabled';
  await recordAuditBestEffort(
    {
      actor,
      action,
      details: {
        clientId,
        kind: current.kind,
        fields: Object.keys(change),
        ...(revoked > 0 ? { revoked } : {}),
      },
    },
    logger,
  );
  const warnings = await syncProviders(logger, [{ kind: current.hostKind, id: current.hostId }]);
  return { client: await getNativeClient(clientId), ...withWarnings(warnings) };
}

/**
 * Delete a native client (admin): its grants revoked (`client_deleted`) and
 * dropped, the client removed from Authelia and Gatekeeper's projection.
 *
 * @param {string} clientId
 * @param {{ actor: string, logger?: import('pino').Logger, reason?: 'client_deleted' | 'host_deleted' }} opts
 */
export async function deleteNativeClient(clientId, { actor, logger, reason = 'client_deleted' }) {
  const current = await clientRowOr404(clientId);
  // The host's vhost loses the client's locations — unless the host is gone.
  const host = reason === 'host_deleted' ? null : { kind: current.hostKind, id: current.hostId };
  const revoked = await revokeNativeGrants({ clientId }, reason, { actor, logger });
  const db = await getStateDb();
  db.prepare('DELETE FROM native_clients WHERE client_id = ?').run(clientId);
  await deleteNativeGrantsOfClient(clientId);
  await recordAuditBestEffort(
    {
      actor,
      action: 'native-app.deleted',
      details: {
        clientId,
        kind: current.kind,
        reason,
        ...(revoked.length > 0 ? { revoked: revoked.length } : {}),
      },
    },
    logger,
  );
  const warnings = await syncProviders(logger, host ? [host] : []);
  return { ok: true, ...withWarnings(warnings) };
}

/**
 * Delete every native client whose host entry is gone — its tunnel or site
 * deleted (`host_deleted`). Called after the panel deletes a host and from
 * the native tick, which catches any other path.
 *
 * @param {import('pino').Logger} [logger]
 * @returns {Promise<string[]>} the deleted clients' ids
 */
export async function reconcileNativeClientHosts(logger) {
  const rows = await clientRows();
  if (rows.length === 0) return [];
  const state = await readHostState();
  const gone = rows.filter((c) => hostEntryOf(c, state) === null).map((c) => c.clientId);
  for (const clientId of gone) {
    try {
      await deleteNativeClient(clientId, { actor: 'lamaste', logger, reason: 'host_deleted' });
    } catch (err) {
      if (err.statusCode !== 404) throw err;
    }
  }
  if (gone.length > 0) logger?.info({ clients: gone }, 'Native clients of deleted hosts removed');
  return gone;
}

/**
 * Move the native clients of one host to another (a plugin's web surface
 * moved from its tunnel to its own site, same hostname): their grants stay,
 * their audience is the same. Nothing when the old host had none.
 *
 * @param {{ kind: 'site' | 'tunnel', id: string }} from
 * @param {{ kind: 'site' | 'tunnel', id: string }} to
 * @param {{ actor: string, logger?: import('pino').Logger }} opts
 */
export async function moveNativeClientHost(from, to, { actor, logger }) {
  const db = await getStateDb();
  const ids = db
    .prepare(
      'SELECT client_id FROM native_clients WHERE host_kind = ? AND host_id = ? ORDER BY kind',
    )
    .all(from.kind, from.id)
    .map((row) => row.client_id);
  if (ids.length === 0) return { moved: false };
  // One statement: the host's clients move together or not at all.
  db.prepare(
    `UPDATE native_clients SET host_kind = ?, host_id = ?, updated_at = ?, version = version + 1
     WHERE host_kind = ? AND host_id = ?`,
  ).run(to.kind, to.id, Date.now(), from.kind, from.id);
  for (const clientId of ids) {
    await recordAuditBestEffort(
      { actor, action: 'native-app.host.moved', details: { clientId, from, to } },
      logger,
    );
  }
  // Called inside the move's tunnel and sites locks, which every vhost
  // rewrite takes: none here. The site's vhost was rendered with the
  // host's native files already (by hostname, which the tunnel and the
  // site share); the site is held all the same, and the tick rewrites it
  // with any host whose files this sync changed.
  await syncProviders(logger, [to], { locksHeld: true });
  return { moved: true, clientIds: ids };
}
