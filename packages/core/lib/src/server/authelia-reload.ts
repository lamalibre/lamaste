/**
 * Whether Authelia has loaded the users.yml the panel last wrote.
 *
 * Authelia watches users.yml (`authentication_backend.file.watch`). Each
 * time the file is replaced it reloads it — unless the change comes within
 * half a second of its previous reload, which it drops, not queues
 * (Authelia 4.39.28 `FileUserProvider.Reload`, `ErrWatcherCooldown`).
 * Authelia offers no way to ask which file it holds. What it does offer is
 * its log: one line for each reload it made, and one for each it failed.
 * The panel cannot read that log (0600 `lamaste-authelia`), so the root
 * helper reads it for it — `lamaste-priv authelia-reload offset` (the log's
 * size now) and `lamaste-priv authelia-reload wait <offset> <timeout-ms>`
 * (the first reload line past `offset`: `reloaded`, `failed` or `timeout`,
 * with the offset it read up to). The helper never returns anything of the
 * log but that.
 *
 * Only the two lines below decide, matched whole: Authelia's text format
 * quotes and escapes every value it logs (no value can end a line or
 * close a quote), so a username or a URL in another line can never read
 * as one of them. They are Authelia 4.39.28's
 * (`internal/service/file_watcher.go` `handleEvent`), pinned by
 * test/fixtures/authelia-4.39.28-users-reload.json — which must exist for
 * the pinned release — and checked in the installed binary by
 * create-lamaste. The helper (`scripts/lamaste-priv` in create-lamaste)
 * carries the same patterns; both are held to one case table
 * (test/fixtures/authelia-reload-line-cases.json).
 */

import type { ExecFn } from './authelia.js';

/** Authelia's log file, as the panel configures it (`log.file_path`). */
export const AUTHELIA_LOG_FILE = '/var/log/authelia/authelia.log';

/** What Authelia logs, at `info`, when it reloaded users.yml. */
export const AUTHELIA_USERS_RELOADED_MESSAGE = 'Reloaded successfully';

/** What Authelia logs, at `error`, when reloading users.yml failed (it keeps the database it had). */
export const AUTHELIA_USERS_RELOAD_FAILED_MESSAGE = 'Error occurred during reload';

/**
 * A reload of users.yml, as Authelia's text format writes it:
 * `time="…" level=info msg="Reloaded successfully" file=/etc/authelia/users.yml op=CREATE service=watcher watcher=users`.
 */
export const AUTHELIA_USERS_RELOADED_LINE_RE =
  /^time="[0-9TZ:.+-]{19,40}" level=info msg="Reloaded successfully" file=\/etc\/authelia\/users\.yml op=[A-Z|]{4,40} service=watcher watcher=users$/;

/**
 * A failed reload of users.yml: `time="…" level=error msg="Error occurred during reload" error="…" file=/etc/authelia/users.yml op=CREATE service=watcher watcher=users`
 * (the error a quoted, escaped string).
 */
export const AUTHELIA_USERS_RELOAD_FAILED_LINE_RE =
  /^time="[0-9TZ:.+-]{19,40}" level=error msg="Error occurred during reload" error="(?:[^"\\]|\\.)*" file=\/etc\/authelia\/users\.yml op=[A-Z|]{4,40} service=watcher watcher=users$/;

/** What one line of Authelia's log says about users.yml: a reload, a failed one, or nothing. */
export function classifyAutheliaLogLine(line: string): 'reloaded' | 'failed' | null {
  if (AUTHELIA_USERS_RELOADED_LINE_RE.test(line)) return 'reloaded';
  if (AUTHELIA_USERS_RELOAD_FAILED_LINE_RE.test(line)) return 'failed';
  return null;
}

/**
 * How long after a reload Authelia drops a change of users.yml (4.39.28:
 * `setTimeoutReload`, `time.Second / 2`, counted from when the reload began).
 */
export const AUTHELIA_USERS_RELOAD_COOLDOWN_MS = 500;

/** The longest wait the helper accepts, in milliseconds. */
export const AUTHELIA_RELOAD_WAIT_MAX_MS = 10_000;

/** What the helper found past an offset of Authelia's log, and how far it read. */
export interface AutheliaReloadOutcome {
  readonly outcome: 'reloaded' | 'failed' | 'timeout';
  readonly offset: number;
}

const PRIV = '/usr/local/sbin/lamaste-priv';
/** The helper's verb; must match `scripts/lamaste-priv` in create-lamaste. */
const AUTHELIA_RELOAD_PRIV_VERB = 'authelia-reload';

const OFFSET_ANSWER_RE = /^(0|[1-9][0-9]{0,15})$/;
const WAIT_ANSWER_RE = /^(reloaded|failed|timeout) (0|[1-9][0-9]{0,15})$/;

/** The size of Authelia's log now — where a wait for the next reload starts. */
export async function autheliaLogOffset(exec: ExecFn): Promise<number> {
  const result = await exec('sudo', [PRIV, AUTHELIA_RELOAD_PRIV_VERB, 'offset'], {
    timeout: 15_000,
  });
  const match = OFFSET_ANSWER_RE.exec((result.stdout ?? '').trim());
  if (match?.[1] === undefined) {
    throw new Error("lamaste-priv answered the Authelia log's offset with something else");
  }
  return Number(match[1]);
}

/**
 * Wait up to `timeoutMs` (1 to {@link AUTHELIA_RELOAD_WAIT_MAX_MS}) for
 * Authelia to log a reload of users.yml, or a failed one, past `offset`.
 * Throws when the helper fails or answers anything else.
 */
export async function waitForAutheliaReload(
  offset: number,
  timeoutMs: number,
  exec: ExecFn,
): Promise<AutheliaReloadOutcome> {
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid log offset');
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > AUTHELIA_RELOAD_WAIT_MAX_MS
  ) {
    throw new Error('Invalid wait for a reload');
  }
  const result = await exec(
    'sudo',
    [PRIV, AUTHELIA_RELOAD_PRIV_VERB, 'wait', String(offset), String(timeoutMs)],
    { timeout: timeoutMs + 15_000 },
  );
  const match = WAIT_ANSWER_RE.exec((result.stdout ?? '').trim());
  if (match?.[1] === undefined || match[2] === undefined) {
    throw new Error("lamaste-priv answered the wait for Authelia's reload with something else");
  }
  return {
    outcome: match[1] as AutheliaReloadOutcome['outcome'],
    offset: Number(match[2]),
  };
}
