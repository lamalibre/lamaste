/**
 * The redeploy's check of how Authelia holds users.yml: the panel, at start
 * and once a minute after, writes the file and waits for Authelia's log to
 * show it reloaded (lamaste-serverd lib/authelia.js, its touches), and
 * reports the outcome on its loopback health endpoint as `usersReload` —
 * `reloaded` once any touch since it started saw the line. A touch left
 * unconfirmed (Authelia restarting on a slow relay, its cooldown) is
 * waited out: only no `reloaded` by the deadline fails. An Authelia
 * whose reload line the panel cannot read — a newer release kept on the
 * relay (lib/binaries.js keeps one) that logs it differently, a log moved
 * or rotated by rename — would leave every change of a user unconfirmed:
 * the update ends with this step's error instead.
 */

/** How long the check waits for the panel's start-up touch to end. */
export const USERS_RELOAD_CHECK_TIMEOUT_MS = 120_000;
const POLL_MS = 2_000;

/**
 * What a `usersReload` word means for the redeploy.
 *
 * @param {unknown} status
 * @returns {{ done: boolean, ok: boolean, message: string }}
 */
export function classifyUsersReload(status) {
  switch (status) {
    case 'pending':
      return {
        done: false,
        ok: false,
        message: 'The panel did not finish checking users.yml',
      };
    case 'reloaded':
      return {
        done: true,
        ok: true,
        message: "Authelia reloaded users.yml and the panel read it in Authelia's log",
      };
    case 'not-onboarded':
      return { done: true, ok: true, message: 'Not checked: onboarding is not complete' };
    case 'not-running':
      return {
        done: true,
        ok: true,
        message: 'Not checked: Authelia is not running (it reads users.yml when it starts)',
      };
    case 'unwatched':
      return {
        done: true,
        ok: false,
        message:
          "Authelia's configuration does not watch users.yml or log as Lamaste reads it — the panel renders it at start; see journalctl -u lamalibre-lamaste-serverd",
      };
    case 'unconfirmed':
    case 'failed':
      // Not yet: a later touch may still see the line. Its words are the
      // deadline's, should none.
      return {
        done: false,
        ok: false,
        message:
          'The panel could not see Authelia reload users.yml in /var/log/authelia/authelia.log: every change of a user would stay unconfirmed. Check the Authelia version (Lamaste reads the reload line of the release it pins), that it logs there in its text format, and that the log is rotated with copytruncate',
      };
    default:
      // A panel that does not report it: older than this check.
      return {
        done: true,
        ok: false,
        message: 'The panel did not report how Authelia holds users.yml',
      };
  }
}

/**
 * Poll the panel's health until its start-up touch has ended.
 *
 * @param {{ fetchHealth: () => Promise<unknown>, sleep?: (ms: number) => Promise<void>,
 *   now?: () => number, timeoutMs?: number }} deps
 * @returns {Promise<{ ok: boolean, message: string }>}
 */
export async function checkUsersReload({
  fetchHealth,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
  timeoutMs = USERS_RELOAD_CHECK_TIMEOUT_MS,
}) {
  const deadline = now() + timeoutMs;
  for (;;) {
    let status;
    try {
      const health = await fetchHealth();
      status =
        health !== null && typeof health === 'object' && 'usersReload' in health
          ? health.usersReload
          : undefined;
    } catch {
      status = 'pending';
    }
    const verdict = classifyUsersReload(status);
    if (verdict.done) return { ok: verdict.ok, message: verdict.message };
    if (now() >= deadline) {
      return {
        ok: false,
        message: `${verdict.message} (waited ${Math.round(timeoutMs / 1000)} s)`,
      };
    }
    await sleep(POLL_MS);
  }
}
