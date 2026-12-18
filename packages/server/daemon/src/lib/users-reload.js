/**
 * A change of users.yml Authelia has not loaded: how it is reported, and
 * how a route refuses to call it done.
 *
 * Every write of users.yml waits until Authelia's log says it reloaded the
 * file (lib/authelia.js); one it never reloaded — Authelia stopped
 * watching, crashing on the file, its log unreadable — is still in the
 * file, and the identity tick writes it again every minute. Until then the
 * change does not apply at sign-in: a user created cannot sign in yet, one
 * disabled still can. So it is never a silent success — logged as an error,
 * audited, notified, and answered:
 *
 * - a change that widens what someone may do (a new user, an invitation
 *   accepted, an enabled user, a group given): 503
 *   `authelia_reload_unconfirmed` with `Retry-After` — the change is saved,
 *   and the request is not to be repeated;
 * - one that narrows (a disable, a delete, a group removed, a password
 *   changed) or follows another change (a membership, a grant rendered):
 *   the answer it would have had, with this warning.
 */

import { httpError } from './app-error.js';
import { recordAuditBestEffort } from './audit.js';

/** The code of a users change Authelia has not loaded yet. */
export const AUTHELIA_RELOAD_UNCONFIRMED = 'authelia_reload_unconfirmed';

/** How long a client is told to wait before it checks again (the identity tick writes users.yml within a minute). */
export const RELOAD_UNCONFIRMED_RETRY_AFTER_S = 60;

/**
 * Report a change of users.yml Authelia did not load (lib/directory.js
 * `changeUsers` step 6, lib/domains.js `syncDomainAccess`):
 * logged as an error, audited, the administrators notified once an hour.
 * Returns the warning for the answer.
 */
export async function reportReloadUnconfirmed({ actor, logger }) {
  logger?.error(
    'Authelia did not load a change of users.yml: the file holds it, Authelia may not — written again within a minute',
  );
  await recordAuditBestEffort(
    { actor, action: 'authelia.reload.unconfirmed', details: {} },
    logger,
  );
  const { notifyAdminsOnce } = await import('./notifications.js');
  await notifyAdminsOnce(
    'authelia.reload.unconfirmed',
    60 * 60 * 1000,
    {
      source: 'lamaste',
      level: 'critical',
      message:
        'Authelia did not load a change of its users file. The panel writes it again every minute; if this repeats, check Authelia (systemctl status authelia, /var/log/authelia/authelia.log).',
    },
    logger,
  ).catch(() => {});
  return {
    step: 'authelia',
    code: AUTHELIA_RELOAD_UNCONFIRMED,
    message:
      'The change is saved, but Authelia has not loaded it yet: it may not apply at sign-in until it does. The panel writes it again within a minute.',
  };
}

/**
 * The refusal of a change that widens what someone may do (a new user, an
 * enabled one, a group given) while Authelia has not loaded it: 503
 * `authelia_reload_unconfirmed` with `Retry-After`. The change is saved —
 * the request is not to be repeated, only its effect checked again.
 */
export function reloadUnconfirmedError() {
  return httpError(
    'The change is saved, but Authelia has not loaded it yet, so it does not apply at sign-in. The panel writes it again within a minute — check again then; do not repeat the change.',
    503,
    { code: AUTHELIA_RELOAD_UNCONFIRMED, retryAfter: RELOAD_UNCONFIRMED_RETRY_AFTER_S },
  );
}
