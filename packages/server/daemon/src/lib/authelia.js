/**
 * Shim — Authelia lifecycle + config management now lives in
 * `@lamalibre/lamaste/server`. This file wires the daemon's execa instance
 * and bcryptjs hasher to the parameterized core API.
 *
 * Users go through here alone: every write of users.yml is a locked
 * read-modify-write in `lib/directory.js` (`changeUsers`), which brings the
 * user directory in line and renders the domains afterwards. Authelia
 * watches the file (`authentication_backend.file.watch`) and applies a
 * change at each user's next request — nothing restarts it.
 *
 * users.yml also carries the groups Lamaste owns (core owned-groups.ts:
 * domain memberships with their kind, static sites' listed users, host
 * groups, OIDC client grants), which the domains' rendering writes
 * ({@link writeOwnedGroups}). Every write here passes through one file lock
 * and keeps them as that rendering last decided — a read-modify-write that
 * read the file before a rendering never writes an older set back; a user
 * the rendering did not know (created since, perhaps under a deleted
 * user's username) gets none until the next one; after a rendering failed,
 * writes only narrow. A write never drops a user it was not told to delete.
 *
 * Every write is confirmed before the lock is let go: Authelia drops a
 * change that lands within half a second of its previous reload (4.39.28
 * `FileUserProvider.Reload`, `ErrWatcherCooldown` — not queued), so a write
 * is in force only once Authelia's log says it reloaded the file after the
 * write ({@link confirmUsersWriteLocked}, through the root helper's
 * `authelia-reload` verb). A write never lands in a cooldown the panel
 * knows of, and one Authelia did not reload is written again, the same
 * bytes, a bounded number of times; a restart of Authelia confirms every
 * write before it. Whether a change is in force is
 * {@link usersWriteInForce}; `changeUsers` (lib/directory.js) answers with
 * it. The identity tick and the start touch the file too — read again, the
 * owned groups applied again, written and confirmed — so a hand edit gets
 * Lamaste's groups back.
 *
 * Tests point the users file, the TOTP writer and the renderers elsewhere
 * ({@link setAutheliaForTests}).
 */

import { execa } from 'execa';
import bcrypt from 'bcryptjs';
import { readFile } from 'node:fs/promises';
import { PromiseChainMutex, isLamasteOwnedGroup, mergeOwnedGroups } from '@lamalibre/lamaste';
import {
  AUTHELIA_USERS,
  AUTHELIA_USERS_RELOAD_COOLDOWN_MS,
  autheliaLogOffset,
  waitForAutheliaReload,
  isAutheliaInstalled as isAutheliaInstalledCore,
  writeAutheliaConfig as writeAutheliaConfigCore,
  readAutheliaUsers,
  writeAutheliaUsers,
  readAutheliaUsersRaw,
  hashAutheliaPassword,
  startAuthelia as startAutheliaCore,
  reloadAuthelia as reloadAutheliaCore,
  isAutheliaRunning as isAutheliaRunningCore,
  autheliaServiceState,
  updateAutheliaDomainAccess,
  autheliaWatchesUsersFile,
  updateAutheliaMail,
  updateAutheliaOidcProvider,
  base32Encode,
  base32Decode,
  generateTotpSecret,
  writeTotpToDatabase as writeTotpToDatabaseCore,
  purgeAutheliaSecondFactors,
  autheliaHoldsOpaqueIdentifier,
  verifyAutheliaTotp,
} from '@lamalibre/lamaste/server';

/**
 * How long after a confirmed reload of users.yml the next write waits, at
 * the least: past Authelia's half-second cooldown (counted from when that
 * reload began, which is before the panel read its line), with a margin.
 */
export const USERS_RELOAD_SPACING_MS = AUTHELIA_USERS_RELOAD_COOLDOWN_MS + 100;

/**
 * How long one attempt waits for Authelia's reload line. Authelia reloads
 * the moment the file is replaced; this is the bound past which the write
 * counts as not reloaded and is made again.
 */
export const USERS_RELOAD_WAIT_MS = 1500;

/** How many times a write Authelia did not reload is made — the first included. */
export const USERS_WRITE_ATTEMPTS = 3;

// bcryptjs hasher — signature matches the core lib's BcryptHashFn.
const bcryptHash = (password, cost) => bcrypt.hash(password, cost);

const restartRealAuthelia = () => reloadAutheliaCore(execa);
const writeRealTotp = (username, base32Secret) =>
  writeTotpToDatabaseCore(username, base32Secret, execa);

/** Authelia's per-user storage through the root helper — replaced in tests. */
const realUserStorage = Object.freeze({
  purgeSecondFactors: (username) => purgeAutheliaSecondFactors(username, execa),
  holdsOidcIdentifier: (username) => autheliaHoldsOpaqueIdentifier(username, execa),
  verifyTotp: (username, code) => verifyAutheliaTotp(username, code, execa),
});

/** Authelia's users file — another one in tests. */
let usersFile = AUTHELIA_USERS;
/** Restart Authelia (it reads its configuration when it starts) — replaced in tests. */
let restartAuthelia = restartRealAuthelia;
const realWatches = () => autheliaWatchesUsersFile();
/** Whether Authelia's configuration has it watch users.yml — replaced in tests (true). */
let watchesUsersFile = realWatches;
/** Whether users.yml changed since Authelia last (re)read it for certain — see {@link takeUsersFileDirty}. */
let usersFileDirty = false;

/**
 * Where the panel reads that Authelia reloaded users.yml: `offset()` — the
 * log's size now; `wait(offset, ms)` — the first reload line past it
 * (core server/authelia-reload.ts over `lamaste-priv authelia-reload`) —
 * replaced in tests.
 *
 * @typedef {{ offset: () => Promise<number>, wait: (offset: number, timeoutMs: number) => Promise<import('@lamalibre/lamaste/server').AutheliaReloadOutcome> }} AutheliaReloadLog
 * @type {AutheliaReloadLog}
 */
const realReloadLog = Object.freeze({
  offset: () => autheliaLogOffset(execa),
  wait: (offset, timeoutMs) => waitForAutheliaReload(offset, timeoutMs, execa),
});
/** A log in which every write is reloaded at once — tests that do not ask for another. */
const instantReloadLog = Object.freeze({
  offset: async () => 0,
  wait: async () => ({ outcome: /** @type {const} */ ('reloaded'), offset: 0 }),
});
let reloadLog = realReloadLog;

/**
 * The panel's clock for spacing writes — replaced in tests.
 *
 * @typedef {{ now: () => number, sleep: (ms: number) => Promise<void> }} UsersClock
 * @type {UsersClock}
 */
const realClock = Object.freeze({
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});
let clock = realClock;

/** Whether Authelia runs — replaced in tests (it does). */
// `running` | `stopped` | `unknown` (core `autheliaServiceState`): only a
// stopped Authelia confirms a write — it reads the file when it starts; a
// systemctl that could not run or answer is no confirmation.
const realRunning = () => autheliaServiceState(execa);
let autheliaRunning = realRunning;

/**
 * The writes of users.yml, numbered: `written` — the last one begun;
 * `landed` — the last one whose file is in place (renamed); `confirmed` —
 * the last one known in force (reloaded by Authelia, or landed before a
 * restart of it began). Each write reads the file under the lock, so a
 * write in force carries every earlier one; a restart confirms only what
 * had landed before it began — a write still on its way is confirmed by
 * its own wait.
 */
let writtenSeq = 0;
let landedSeq = 0;
let confirmedSeq = 0;
/** When the panel last saw Authelia reload users.yml (its clock), or null. */
let lastReloadSeenAt = null;
/**
 * Whether a reload the panel did not see may still come for an earlier
 * write (one it waited for in vain, or wrote without reading the log). Its
 * line, late, would come after the next write's offset and confirm that
 * write while Authelia read the file before it — and dropped the next
 * write's own event in the cooldown it began. So the next write first
 * waits for a quiet log (`awaitQuietLog`).
 */
let lateReloadPossible = false;
/** Store a TOTP secret in Authelia's database — replaced in tests. */
let totpWriter = writeRealTotp;
/** Authelia's per-user storage — replaced in tests. */
let userStorage = realUserStorage;
const updateRealDomainAccess = (access) => updateAutheliaDomainAccess(access, execa);
/** Render the domains into Authelia's configuration — replaced in tests. */
let domainAccessWriter = updateRealDomainAccess;
const updateRealOidcProvider = (domains, clients, options) =>
  updateAutheliaOidcProvider(domains, clients, execa, options);
/** Write Authelia's OIDC provider — replaced in tests. */
let oidcProviderWriter = updateRealOidcProvider;
const updateRealMail = (settings) => updateAutheliaMail(settings, execa);
/** Write Authelia's notifier and reset link — replaced in tests. */
let mailWriter = updateRealMail;

/**
 * Point the users file, the Authelia restart, the TOTP writer, the
 * per-user storage and the domain rendering elsewhere (tests); `null`
 * restores Authelia's. Writes are confirmed in `reloadLog` (tests: one
 * that reloads every write at once, unless given), spaced on `clock` and
 * checked against `running` when not reloaded. The owned groups the last
 * rendering decided and the writes' numbering are forgotten either way.
 *
 * @param {{ usersFile?: string, restart?: () => Promise<unknown>, watchesUsersFile?: () => Promise<boolean>, writeTotp?: (username: string, secret: string) => Promise<void>, userStorage?: { purgeSecondFactors: (username: string) => Promise<void>, holdsOidcIdentifier: (username: string) => Promise<boolean>, verifyTotp?: (username: string, code: string) => Promise<{ ok: boolean, step?: number }> }, domainAccess?: (access: object) => Promise<{ changed: boolean }>, oidcProvider?: (domains: object[], clients: object[], options: object) => Promise<{ changed: boolean, clients: number }>, mail?: (settings: object) => Promise<{ changed: boolean }>, reloadLog?: AutheliaReloadLog, clock?: UsersClock, running?: () => Promise<boolean> } | null} overrides
 */
export function setAutheliaForTests(overrides) {
  usersFile = overrides?.usersFile ?? AUTHELIA_USERS;
  restartAuthelia = overrides?.restart ?? restartRealAuthelia;
  watchesUsersFile = overrides?.watchesUsersFile ?? (overrides ? async () => true : realWatches);
  usersFileDirty = false;
  reloadLog = overrides?.reloadLog ?? (overrides ? instantReloadLog : realReloadLog);
  clock = overrides?.clock ?? realClock;
  autheliaRunning = overrides?.running ?? (overrides ? async () => 'running' : realRunning);
  writtenSeq = 0;
  landedSeq = 0;
  confirmedSeq = 0;
  lastReloadSeenAt = null;
  lateReloadPossible = false;
  usersReload = 'pending';
  ownedGroups = null;
  totpWriter = overrides?.writeTotp ?? writeRealTotp;
  userStorage = overrides?.userStorage ?? realUserStorage;
  domainAccessWriter = overrides?.domainAccess ?? updateRealDomainAccess;
  oidcProviderWriter = overrides?.oidcProvider ?? updateRealOidcProvider;
  // Authelia's mail settings are another file in tests: left alone unless asked.
  mailWriter = overrides?.mail ?? (overrides ? async () => ({ changed: false }) : updateRealMail);
}

/**
 * Delete `username`'s TOTP configuration and WebAuthn credentials from
 * Authelia's storage (idempotent; throws when the helper fails).
 *
 * @param {string} username
 */
export function purgeAutheliaUserSecondFactors(username) {
  return userStorage.purgeSecondFactors(username);
}

/**
 * Whether Authelia's storage holds an OpenID Connect opaque identifier for
 * `username` (throws when it cannot be told).
 *
 * @param {string} username
 */
export function autheliaHoldsOidcIdentity(username) {
  return userStorage.holdsOidcIdentifier(username);
}

/**
 * Check a TOTP `code` against `username`'s configuration in Authelia's
 * storage through the root helper (core `verifyAutheliaTotp`): `{ ok: true,
 * step }` or `{ ok: false }`; throws when it cannot be told. The caller
 * refuses a step it already accepted for the user.
 *
 * @param {string} username
 * @param {string} code
 * @returns {Promise<import('@lamalibre/lamaste/server').AutheliaTotpVerdict>}
 */
export function verifyAutheliaUserTotp(username, code) {
  return userStorage.verifyTotp(username, code);
}

/**
 * Bring Authelia's notifier and reset link in line with the relay's mail
 * (core `updateAutheliaMail`): restarts Authelia only when its
 * configuration changed. Call it as the one writer of Authelia's
 * configuration (lib/domains.js `withDomainRendering`).
 *
 * @param {import('@lamalibre/lamaste/server').AutheliaMailSettings} settings
 * @returns {Promise<{ changed: boolean }>}
 */
export function updateAutheliaMailSettings(settings) {
  return restartsWhenChanged(() => mailWriter(settings));
}

/** True once create-lamaste has installed Authelia. */
export function isAutheliaInstalled() {
  return isAutheliaInstalledCore();
}

/**
 * Write Authelia's first configuration (onboarding): its rules name the
 * primary domain's groups by the key of its record, which onboarding has
 * made just before.
 */
export async function writeAutheliaConfig(domain, secrets) {
  const { domainGroupKey } = await import('./domains.js');
  const groupKey = (await domainGroupKey(domain)) ?? undefined;
  return writeAutheliaConfigCore(domain, secrets, groupKey ? { groupKey } : {});
}

// ---------------------------------------------------------------------------
// users.yml: one writer, the owned groups kept, every write confirmed
// ---------------------------------------------------------------------------

/** One write of users.yml at a time (a rendering's and a change's alike). */
const usersFileMutex = new PromiseChainMutex();

/**
 * The owned groups the domains' rendering last decided — `desired` by
 * username, the domain records they were decided for (every domain record
 * and every retired one), the usernames users.yml held then (`known`), and
 * whether a rendering failed since (`narrowOnly`) — or null before the
 * first rendering (a write then keeps the owned groups it was given).
 *
 * @type {{ desired: Map<string, readonly string[]>, domains: readonly string[], known: Set<string>, narrowOnly: boolean } | null}
 */
let ownedGroups = null;

/** `usersData` with the owned groups the last rendering decided, when there was one. */
function withOwnedGroups(usersData) {
  if (!ownedGroups) return usersData;
  const merged = mergeOwnedGroups(usersData.users ?? {}, ownedGroups.desired, ownedGroups.domains, {
    known: ownedGroups.known,
    narrowOnly: ownedGroups.narrowOnly,
  });
  return merged.changed ? { ...usersData, users: merged.users } : usersData;
}

/**
 * users.yml for a write (holding the file lock): a missing file is empty;
 * an empty file — read while another writer truncated it — is read again a
 * few times before it is believed.
 */
async function readCurrentLocked() {
  for (let attempt = 0; ; attempt++) {
    let content;
    try {
      content = await readFile(usersFile, 'utf-8');
    } catch (err) {
      if (err.code === 'ENOENT') return { users: {} };
      throw err;
    }
    if (content.trim().length > 0 || attempt >= EMPTY_READ_RETRIES) {
      return readAutheliaUsersRaw(usersFile);
    }
    await emptyReadWait(EMPTY_READ_RETRY_MS);
  }
}

/** How often an empty users.yml is read again before a write believes it, and how far apart. */
export const EMPTY_READ_RETRIES = 3;
export const EMPTY_READ_RETRY_MS = 50;

const realEmptyReadWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** The wait before an empty users.yml is read again — replaced in tests. */
let emptyReadWait = realEmptyReadWait;

/**
 * Replace the wait before an empty users.yml is read again (a test that
 * refills the file at that moment); `null` restores the real one.
 *
 * @param {((ms: number) => Promise<void>) | null} wait
 */
export function setEmptyReadWaitForTests(wait) {
  emptyReadWait = wait ?? realEmptyReadWait;
}

/**
 * Write users.yml (holding the file lock) and confirm the write
 * ({@link confirmUsersWriteLocked}). A write that changes the file marks it
 * dirty ({@link takeUsersFileDirty}).
 *
 * @returns {Promise<UsersWriteOutcome>}
 */
async function writeUsersLocked(usersData, current) {
  const changes = JSON.stringify(current) !== JSON.stringify(usersData);
  if (changes) usersFileDirty = true;
  return confirmUsersWriteLocked(() => writeAutheliaUsers(usersData, usersFile), changes);
}

/**
 * How a write of users.yml ended:
 *
 * - `reloaded` — Authelia's log says it reloaded the file after the write;
 * - `not-running` — Authelia does not run: it reads the file when it starts;
 * - `unwatched` — Authelia's configuration does not have it watch the file:
 *   the domains' rendering restarts it after a change (a restart then
 *   confirms the write — {@link usersWriteInForce});
 * - `unconfirmed` — no reload was seen after {@link USERS_WRITE_ATTEMPTS}
 *   writes, or Authelia logged that it could not reload, or its log could
 *   not be read: the file holds the change, Authelia may not.
 *
 * @typedef {{ seq: number, reload: 'reloaded' | 'not-running' | 'unwatched' | 'unconfirmed', reason?: string }} UsersWriteOutcome
 */

/**
 * Make a write of users.yml (`write`, which replaces the file by rename)
 * and wait — holding the file lock — until Authelia reloaded it:
 *
 * 1. never inside a cooldown the panel knows of: at least
 *    {@link USERS_RELOAD_SPACING_MS} after the last reload it saw;
 * 2. the log's size before the write, the write, then the first reload
 *    line past that size, for up to {@link USERS_RELOAD_WAIT_MS};
 * 3. no line (a cooldown the panel did not know of, an event lost) or a
 *    failed reload (Authelia keeps its last copy, and sets no cooldown):
 *    the same write again, up to {@link USERS_WRITE_ATTEMPTS} in all —
 *    unless Authelia does not run, when it reads the file as it starts.
 *
 * When Authelia does not watch the file (or has no configuration yet, at
 * onboarding), nothing is waited for: a write is in force when Authelia
 * does not run (it reads the file as it starts); else one that changes it
 * once the rendering restarted Authelia, one that changes nothing as much
 * as the write before it.
 *
 * @param {() => Promise<void>} write
 * @param {boolean} changes whether the write changes the file
 * @returns {Promise<UsersWriteOutcome>}
 */
async function confirmUsersWriteLocked(write, changes) {
  const seq = ++writtenSeq;
  if (!(await watchesUsersFile())) {
    await write();
    landedSeq = seq;
    if ((await autheliaRunning().catch(() => 'unknown')) === 'stopped') {
      confirmedSeq = seq;
      return { seq, reload: 'not-running' };
    }
    if (!changes && confirmedSeq === seq - 1) confirmedSeq = seq;
    return { seq, reload: 'unwatched' };
  }
  let reason = 'not reloaded';
  if (lateReloadPossible) {
    let quiet = false;
    try {
      quiet = await awaitQuietLog();
      if (!quiet) reason = 'Authelia kept reloading users.yml';
    } catch (err) {
      reason = `Authelia's log could not be read (${err.message})`;
    }
    if (!quiet) {
      // No line read now could be told from a late one: the write is made,
      // not confirmed — the next write waits for quiet again.
      await write();
      landedSeq = seq;
      return { seq, reload: 'unconfirmed', reason };
    }
  }
  for (let attempt = 1; attempt <= USERS_WRITE_ATTEMPTS; attempt++) {
    if (lastReloadSeenAt !== null) {
      const wait = lastReloadSeenAt + USERS_RELOAD_SPACING_MS - clock.now();
      if (wait > 0) await clock.sleep(wait);
    }
    let mark = null;
    try {
      mark = await reloadLog.offset();
    } catch (err) {
      reason = `Authelia's log could not be read (${err.message})`;
    }
    await write();
    landedSeq = seq;
    if (mark === null) {
      lateReloadPossible = true;
      break;
    }
    let outcome;
    try {
      ({ outcome } = await reloadLog.wait(mark, USERS_RELOAD_WAIT_MS));
    } catch (err) {
      reason = `Authelia's log could not be read (${err.message})`;
      lateReloadPossible = true;
      break;
    }
    if (outcome === 'reloaded') {
      lastReloadSeenAt = clock.now();
      if (seq > confirmedSeq) confirmedSeq = seq;
      return { seq, reload: 'reloaded' };
    }
    if (outcome === 'failed') {
      reason = 'Authelia could not reload users.yml';
      continue;
    }
    reason = 'Authelia did not reload users.yml';
    // A reload may still come, late: the next write waits out the cooldown
    // it would start, so it is not dropped into it unseen, and waits for a
    // quiet log, so its line confirms nothing later.
    lastReloadSeenAt = clock.now();
    lateReloadPossible = true;
    if ((await autheliaRunning().catch(() => 'unknown')) === 'stopped') {
      if (seq > confirmedSeq) confirmedSeq = seq;
      return { seq, reload: 'not-running' };
    }
  }
  return { seq, reload: 'unconfirmed', reason };
}

/**
 * Read users.yml, apply the owned groups the last rendering decided, and
 * write it — whether or not anything changed — and confirm the write: a
 * change something else made meanwhile (a hand edit) gets Lamaste's groups
 * back, and Authelia holds what the file says.
 *
 * @returns {Promise<UsersWriteOutcome>}
 */
async function touchUsersFileLocked() {
  const current = await readCurrentLocked();
  const next = withOwnedGroups(current);
  if (next !== current) usersFileDirty = true;
  return confirmUsersWriteLocked(() => writeAutheliaUsers(next, usersFile), next !== current);
}

/**
 * Touch users.yml now ({@link touchUsersFileLocked}) — at start and on the
 * identity tick, so a write a restart of the panel cut short, one left
 * unconfirmed, or a hand edit is never missing for long.
 *
 * @returns {Promise<UsersWriteOutcome>}
 */
export async function touchUsersFile() {
  try {
    const outcome = await usersFileMutex.run(touchUsersFileLocked);
    recordUsersReload(outcome.reload);
    return outcome;
  } catch (err) {
    recordUsersReload('failed');
    throw err;
  }
}

/**
 * How the panel's touches of users.yml since it started have ended — the
 * start-up touch and the identity tick's, once a minute: `pending` until
 * the first has, then its `reload` (`reloaded`, `not-running`,
 * `unwatched`, `unconfirmed`), `failed` when it threw, `not-onboarded`
 * before Authelia is configured. Once a touch has seen Authelia reload the
 * file, `reloaded` stands against later `unconfirmed` or `failed` ones: the
 * panel has proved it reads this Authelia's reload line, and one dropped
 * into a cooldown or cut short by a restart proves nothing about that.
 * `/api/health` carries it: create-lamaste's redeploy ends by requiring a
 * reload line the panel read (waiting out an unconfirmed first touch until
 * its deadline), so an Authelia whose log the panel cannot read (a newer
 * release kept, its line changed) fails the update instead of leaving
 * every change of a user unconfirmed.
 */
let usersReload = 'pending';

/** @param {string} status see {@link usersReload} */
export function recordUsersReload(status) {
  if (usersReload === 'reloaded' && (status === 'unconfirmed' || status === 'failed')) return;
  usersReload = status;
}

/** How the touches have ended ({@link recordUsersReload}). */
export function usersReloadStatus() {
  return usersReload;
}

/** The number of the last write of users.yml the panel made (0: none since it started). */
export function usersWriteSeq() {
  return writtenSeq;
}

/**
 * Whether the writes of users.yml up to `seq` are in force: Authelia
 * reloaded one of them or a later one (each carries the earlier ones), or
 * restarted after them, or does not run (it reads the file as it starts).
 *
 * @param {number} seq
 */
export function usersWriteInForce(seq) {
  return seq <= confirmedSeq;
}

/**
 * Note that Authelia was restarted after the writes up to `seq`: it read
 * users.yml as it started. A restart leaves no cooldown behind.
 *
 * @param {number} seq
 */
function noteAutheliaRestarted(seq) {
  if (seq > confirmedSeq) confirmedSeq = seq;
  lastReloadSeenAt = null;
  // A late line of a write before the restart is before the next offset.
  lateReloadPossible = false;
}

/**
 * Wait until Authelia's log shows no reload for {@link USERS_RELOAD_WAIT_MS}
 * — a late reload of an earlier write has come or will not — at most
 * {@link USERS_WRITE_ATTEMPTS} windows. A line seen is that reload: its
 * cooldown begins then. Returns whether the log went quiet (throws when it
 * cannot be read).
 *
 * @returns {Promise<boolean>}
 */
async function awaitQuietLog() {
  let mark = await reloadLog.offset();
  for (let window = 1; window <= USERS_WRITE_ATTEMPTS; window++) {
    const { outcome, offset } = await reloadLog.wait(mark, USERS_RELOAD_WAIT_MS);
    if (outcome === 'timeout') {
      lateReloadPossible = false;
      return true;
    }
    lastReloadSeenAt = clock.now();
    mark = offset;
  }
  return false;
}

/**
 * Whether users.yml changed since this was last asked — and forget it.
 * When Authelia is not known to watch the file (its configuration could not
 * be brought in line), the domains' rendering restarts it after such a
 * change, so it reads the file as 4.7 did.
 */
export function takeUsersFileDirty() {
  const dirty = usersFileDirty;
  usersFileDirty = false;
  return dirty;
}

/** Whether Authelia's configuration has it watch users.yml (core `autheliaWatchesUsersFile`). */
export function autheliaWatchesUsers() {
  return watchesUsersFile();
}

/**
 * Write users.yml — every write of the file the panel makes. The owned
 * groups are those the last rendering decided (see {@link withOwnedGroups}).
 * Refused when it would drop a user `deleting` does not name — a write
 * built from a read that missed users (a partial file) never removes them;
 * a user it deletes is forgotten by the owned groups as well, so whoever
 * takes the username next inherits none of them. Answers once Authelia
 * reloaded the write, or when it could not be confirmed
 * ({@link confirmUsersWriteLocked}).
 *
 * @param {import('@lamalibre/lamaste/server').UsersYamlFile} usersData
 * @param {{ deleting?: readonly string[] }} [opts]
 * @returns {Promise<UsersWriteOutcome>}
 */
export function writeUsers(usersData, { deleting = [] } = {}) {
  return usersFileMutex.run(async () => {
    const current = await readCurrentLocked();
    const next = usersData.users ?? {};
    const dropped = Object.keys(current.users ?? {}).filter((u) => !Object.hasOwn(next, u));
    if (dropped.some((u) => !deleting.includes(u))) {
      throw new Error(
        'users.yml was not written: it would remove users this change does not delete (read the file again and retry)',
      );
    }
    if (ownedGroups) {
      for (const u of dropped) {
        ownedGroups.desired.delete(u);
        ownedGroups.known.delete(u);
      }
    }
    return writeUsersLocked(withOwnedGroups(usersData), current);
  });
}

/**
 * Give every user exactly the owned groups of `desired` (core
 * `renderOwnedGroups`) — the domains' rendering; `domains` are every
 * domain record and every retired one. Compares first: an unchanged file
 * is not written. From now on every write keeps these groups (and adds
 * them only to the users the file holds now). Returns whether the file
 * changed, and how its write ended.
 *
 * @param {ReadonlyMap<string, readonly string[]>} desired
 * @param {readonly string[]} domains
 * @returns {Promise<{ changed: boolean, written?: UsersWriteOutcome }>}
 */
export function writeOwnedGroups(desired, domains) {
  return usersFileMutex.run(async () => {
    const current = await readCurrentLocked();
    ownedGroups = {
      desired: new Map(desired),
      domains,
      known: new Set(Object.keys(current.users ?? {})),
      narrowOnly: false,
    };
    const merged = mergeOwnedGroups(current.users ?? {}, desired, domains);
    if (!merged.changed) return { changed: false };
    const written = await writeUsersLocked({ ...current, users: merged.users }, current);
    return { changed: true, written };
  });
}

/**
 * After a rendering failed to compute or write the owned groups: until the
 * next one succeeds, writes only narrow (keep the owned groups a user holds
 * that the last rendering decided too, add none) — what it decided may be
 * older than the relay's state.
 */
export function narrowOwnedGroupsOnly() {
  if (ownedGroups) ownedGroups.narrowOnly = true;
}

/**
 * The owned groups each user of users.yml holds now, and whether each is
 * enabled — what the domains' rendering weighs a narrowing against.
 *
 * @param {readonly string[]} domains every domain record and every retired one
 * @returns {Promise<Map<string, { groups: string[], active: boolean }>>}
 */
export async function heldOwnedGroups(domains) {
  const raw = await readAutheliaUsersRaw(usersFile);
  const out = new Map();
  for (const [username, entry] of Object.entries(raw.users ?? {})) {
    const groups = Array.isArray(entry?.groups)
      ? entry.groups.filter((g) => typeof g === 'string' && isLamasteOwnedGroup(g, domains))
      : [];
    out.set(username, { groups, active: entry?.disabled !== true });
  }
  return out;
}

/**
 * Add the default administrator (group `admins`) to users.yml at
 * onboarding — inside `changeUsers`.
 */
export async function createUser(username, password) {
  const hash = await hashPassword(password);
  if (!hash || !hash.startsWith('$2')) throw new Error('Bcrypt hashing produced invalid output');
  const usersData = await readUsersForWrite();
  usersData.users[username] = {
    displayname: username,
    password: hash,
    email: `${username}@lamaste.local`,
    groups: ['admins'],
  };
  await writeUsers(usersData);
  return { username, created: true };
}

/** users.yml for a read-modify-write: a missing file starts empty, an unreadable one is refused. */
async function readUsersForWrite() {
  try {
    return await readAutheliaUsersRaw(usersFile);
  } catch (err) {
    if (err.code === 'ENOENT') return { users: {} };
    throw err;
  }
}

export function readUsers() {
  return readAutheliaUsers(usersFile);
}

/** users.yml as written, password hashes included; throws when it cannot be read or parsed. */
export function readUsersRaw() {
  return readAutheliaUsersRaw(usersFile);
}

export function hashPassword(password) {
  return hashAutheliaPassword(password, bcryptHash);
}

/**
 * Whether `password` is the one users.yml's `hash` was made from. Only
 * bcrypt — the hashes Lamaste writes (Authelia must not hash with argon2id
 * on a small relay); anything else never matches.
 *
 * @param {unknown} hash
 * @param {string} password
 */
export async function passwordMatches(hash, password) {
  if (typeof hash !== 'string' || !/^\$2[aby]\$\d{2}\$/.test(hash)) return false;
  return bcrypt.compare(password, hash);
}

/** Start Authelia: it reads users.yml as it starts, so every write landed before is in force. */
export async function startAuthelia() {
  const seq = landedSeq;
  const started = await startAutheliaCore(execa);
  noteAutheliaRestarted(seq);
  return started;
}

/**
 * Restart Authelia — every session ends. A change of users.yml needs none
 * (Authelia watches it); only configuration rewrites restart it, in core.
 */
export async function reloadAuthelia() {
  const seq = landedSeq;
  const restarted = await restartAuthelia();
  usersFileDirty = false;
  noteAutheliaRestarted(seq);
  return restarted;
}

/** Run a rewrite of Authelia's configuration; when it changed, Authelia restarted after the writes before it. */
async function restartsWhenChanged(rewrite) {
  const seq = landedSeq;
  const result = await rewrite();
  if (result?.changed) noteAutheliaRestarted(seq);
  return result;
}

export function isAutheliaRunning() {
  return isAutheliaRunningCore(execa);
}

/**
 * Bring Authelia's session cookies and access control in line with the
 * relay's domains and protected sites (core `updateDomainAccess`) —
 * lib/domains.js `syncDomainAccess` alone calls it.
 *
 * @param {import('@lamalibre/lamaste/server').DomainAccess} access
 * @returns {Promise<{ changed: boolean }>}
 */
export function updateDomainAccess(access) {
  return restartsWhenChanged(() => domainAccessWriter(access));
}

/**
 * Make Authelia's OIDC provider serve exactly these clients, each of one of
 * `domains` (the active domains, each with its group key).
 * @param {import('@lamalibre/lamaste/server').AutheliaDomain[]} domains
 * @param {import('@lamalibre/lamaste/server').AutheliaOidcClient[]} clients
 * @param {import('@lamalibre/lamaste/server').OidcProviderOptions} [options]
 */
export function updateOidcProvider(domains, clients, options = {}) {
  return restartsWhenChanged(() => oidcProviderWriter(domains, clients, options));
}

/**
 * Add an invited user to users.yml — inside `changeUsers`, which brings the
 * directory and the domains' rendering in line with it.
 */
export async function createUserFromInvitation(
  username,
  email,
  groups,
  hashedPassword,
  displayName = username,
) {
  const usersData = await readUsersForWrite();
  if (usersData.users[username]) throw new Error(`User '${username}' already exists`);
  usersData.users[username] = { displayname: displayName, email, password: hashedPassword, groups };
  await writeUsers(usersData);
  return { username, created: true };
}

export function writeTotpToDatabase(username, base32Secret) {
  return totpWriter(username, base32Secret);
}

// Pure helpers — no dependency injection needed
export { base32Encode, base32Decode, generateTotpSecret };
