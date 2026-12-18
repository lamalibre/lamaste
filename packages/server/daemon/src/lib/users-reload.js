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
 * - a change that widens what someone may do: 503
 *   `authelia_reload_unconfirmed` with `Retry-After` — the change is saved,
 *   and the request is not to be repeated. Besides a new user, an enabled
 *   one, a group given and a password set, that is any change the domains'
 *   rendering turns into an owned group given to an enabled user (a
 *   membership, external to member, a grant or a Lamaste group that gives a
 *   host or sign-in group, a site's listed user): Authelia's access control
 *   admits a host only to the groups users.yml gives, whatever the panel
 *   and Gatekeeper already hold ({@link assertNoUnconfirmedWidening});
 * - one that only narrows (a disable, a delete, a group or membership
 *   removed, a grant revoked): the answer it would have had, with this
 *   warning.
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

/**
 * The refusal of a password set — by an administrator, a reset or the
 * user's own change — Authelia has not loaded: for someone who forgot the
 * old one, the new password is their only way in, so it is not answered as
 * done. The password is saved (a reset's link is spent, the sessions
 * ended): the answer says the old one still signs in until Authelia loads
 * the file, and not to repeat it.
 */
export function passwordReloadUnconfirmedError() {
  return httpError(
    'The new password is saved, but Authelia has not loaded it yet: until it does, the old password still signs in and the new one does not. The panel writes it again within a minute — sign in with the new password then; do not repeat the change.',
    503,
    { code: AUTHELIA_RELOAD_UNCONFIRMED, retryAfter: RELOAD_UNCONFIRMED_RETRY_AFTER_S },
  );
}

/**
 * Refuse, as {@link reloadUnconfirmedError}, an answer whose warnings say a
 * change that lets someone reach more is not loaded by Authelia — the
 * domains' rendering marks it `widens` (a membership given, a grant that
 * adds a host or client group, a site's listed user). The change is saved;
 * the caller is told it is not in force yet.
 *
 * @param {ReadonlyArray<{ code?: string, widens?: boolean }> | undefined} warnings
 */
export function assertNoUnconfirmedWidening(warnings) {
  if ((warnings ?? []).some((w) => w.code === AUTHELIA_RELOAD_UNCONFIRMED && w.widens === true)) {
    throw reloadUnconfirmedError();
  }
}
