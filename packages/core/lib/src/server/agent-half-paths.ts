/**
 * The agent-half paths and request checks of the relay's forwarders, with
 * no Fastify in them: what `@lamalibre/lamaste/server` exports of the
 * forwarders. The Fastify plugins themselves (`agent-forwarder.ts`) are
 * `@lamalibre/lamaste/server/fastify`.
 */

import type { IncomingHttpHeaders } from 'node:http';

import type { UserCallerIdentity } from '../caller-assertion.js';
import { AGENT_HALF_HOOKS_PREFIX } from '../hooks/index.js';
import { AGENT_HALF_IDENTITY_PREFIX } from '../identity.js';
import { AGENT_HALF_PEERS_PREFIX } from '../peers.js';
import { AGENT_HALF_SETTINGS_PATH } from '../plugin-settings.js';
import {
  AGENT_HALF_APP_PREFIX,
  USER_SURFACE_MAX_RESPONSE_SECONDS,
  isUserSurfaceUrl,
  routerSegment,
  userSurfaceApiPath,
} from '../user-surface.js';
import { AGENT_HALF_ADMIN_PREFIX } from './forward-core.js';

export function agentHalfPath(rawUrl: string, apiPrefix: string, route: string): string | null {
  const prefix = `${apiPrefix}/${route}`;
  if (rawUrl !== prefix && !rawUrl.startsWith(`${prefix}/`) && !rawUrl.startsWith(`${prefix}?`)) {
    return null;
  }
  const rest = rawUrl.slice(prefix.length);
  const query = rest.indexOf('?');
  const pathPart = query === -1 ? rest : rest.slice(0, query);
  for (const segment of pathPart.split('/')) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return null;
    }
    // An encoded `/` or `\` would let one segment look like two to the agent
    // half and like one to a request hook's route pattern.
    if (decoded === '..' || decoded === '.' || decoded.includes('\\') || decoded.includes('/')) {
      return null;
    }
  }
  return `${AGENT_HALF_ADMIN_PREFIX}${rest}`;
}

/** `hooks`, a segment after `/admin` that Lamaste keeps for itself. */
const AGENT_HALF_HOOKS_SEGMENT = AGENT_HALF_HOOKS_PREFIX.split('/')[2] ?? 'hooks';

/** `settings`, another one. */
const AGENT_HALF_SETTINGS_SEGMENT = AGENT_HALF_SETTINGS_PATH.split('/')[2] ?? 'settings';

/** `identity`, the third: the identity feed. */
const AGENT_HALF_IDENTITY_SEGMENT = AGENT_HALF_IDENTITY_PREFIX.split('/')[2] ?? 'identity';

/** `peers`, the fourth: the peer channel's attach, readiness and event pulls. */
const AGENT_HALF_PEERS_SEGMENT = AGENT_HALF_PEERS_PREFIX.split('/')[2] ?? 'peers';

/**
 * Whether an agent-half path is under `/admin/hooks` — Lamaste's lifecycle
 * hook calls, which no forwarded caller may reach. The segment after
 * `/admin` is compared as `routerSegment` reduces it (one that does not
 * decode is reserved), and reserved when it *starts with* `hooks`:
 * `/admin/Hooks`, `/admin/%2568ooks`, `/admin/hooks.json` and
 * `/admin/hooks-v2` alike, whatever a framework's router would make of
 * them. Pure; exported for tests.
 */
export function isAgentHalfHooksPath(targetPath: string): boolean {
  const segment = routerSegment(targetPath, 1);
  return (
    segment === null || (segment !== undefined && segment.startsWith(AGENT_HALF_HOOKS_SEGMENT))
  );
}

/**
 * Whether an agent-half path is one the forwarder must never reach:
 * `/admin/hooks*` (lifecycle hook calls), `/admin/settings*` (settings and
 * secrets, written only by Lamaste after its own validation),
 * `/admin/identity*` (the identity feed, sent only by Lamaste) or
 * `/admin/peers*` (the peer channel and event pulls, Lamaste's only) — the
 * segment after `/admin` reduced as `routerSegment` does (one that does not
 * decode is reserved), then compared by prefix, so `/admin/Settings`,
 * `/admin/%73ettings/x`, `/admin/settings.json`, `/admin/settings_v2` and
 * `/admin/IDENTITY` are reserved too. Pure; exported for tests.
 */
export function isAgentHalfReservedPath(targetPath: string): boolean {
  const segment = routerSegment(targetPath, 1);
  return (
    segment === null ||
    (segment !== undefined &&
      (segment.startsWith(AGENT_HALF_HOOKS_SEGMENT) ||
        segment.startsWith(AGENT_HALF_SETTINGS_SEGMENT) ||
        segment.startsWith(AGENT_HALF_IDENTITY_SEGMENT) ||
        segment.startsWith(AGENT_HALF_PEERS_SEGMENT)))
  );
}

/**
 * Map the request URL of a user-surface request (`/api/<route>/app[/<rest>][?query]`)
 * to the path on the agent half (`/app[/<rest>][?query]`). Null when the
 * URL is not on the route's user surface, or when its path has a segment a
 * server could resolve differently from the check (`isUserSurfaceUrl`, the
 * relay assertion's check: `.` and `..`, encoded `.`, `/` and `\`,
 * backslashes, undecodable escapes). Pure; exported for tests.
 */
export function userSurfaceHalfPath(rawUrl: string, route: string): string | null {
  if (!isUserSurfaceUrl(rawUrl, route)) return null;
  return `${AGENT_HALF_APP_PREFIX}${rawUrl.slice(userSurfaceApiPath(route).length)}`;
}

/** What the panel's relay check made of a user-surface request. */
export type UserSurfaceRelayVerification =
  | {
      readonly ok: true;
      /** The Authelia username Gatekeeper attested. */
      readonly username: string;
      /** The plugin route the assertion is bound to. */
      readonly route: string;
      /**
       * Set when the user came with a native app's bearer access token
       * the panel found live (native-apps-design.md D3): the grant it
       * belongs to. No browser attaches such a token by itself, so the
       * `Origin` rule does not apply to it; the open-response sweep ends
       * its responses once the grant ends.
       */
      readonly bearer?: { readonly grantId: string } | undefined;
    }
  | {
      readonly ok: false;
      readonly reason: string;
      /**
       * A bearer token that is not (or no longer) live: answered 401
       * `invalid_token` with `WWW-Authenticate: Bearer error="invalid_token"`
       * (and `resource_metadata` with `nativeHost`) so the app refreshes it.
       */
      readonly invalidToken?: boolean | undefined;
      /**
       * With `invalidToken`: the host the request reached, when it serves a
       * native client — its challenge names the host's Protected Resource
       * Metadata (RFC 9728 §5.1), as nginx's does (`nativeBearerChallenge`).
       */
      readonly nativeHost?: string | null | undefined;
      /**
       * Not the caller's fault, and lasting until the relay changes:
       * answered 503 with `Retry-After`, so an app keeps its token rather
       * than refreshing in a loop, and a browser is not sent to sign in.
       * A live bearer token for a route or a client not served for now (a
       * hosting moving, a host disabled), or the relay unable to check any
       * request (its signing key missing or unusable, an assertion under a
       * key the panel does not hold). Any other assertion fault is 401
       * `unauthenticated`, without a challenge: nginx streams a user-surface
       * request to the panel (`proxy_request_buffering off`), so the panel
       * checks the assertion moments after Gatekeeper signed it, however
       * slow the upload — such a request did not come the way the relay
       * sends one, and its credential was Gatekeeper's to check, not the
       * panel's.
       */
      readonly unavailable?: boolean | undefined;
    };

/** Who the user is to the plugin, or why they may not use it. */
export type UserCallerResolution =
  | { readonly ok: true; readonly caller: UserCallerIdentity }
  | {
      readonly ok: false;
      /** 403: disabled, removed or not entitled; 404: no such user surface; 503: not ready. */
      readonly status: 403 | 404 | 503;
      readonly error: string;
    };

/**
 * A user-surface response the panel is sending — from the moment its
 * request is forwarded until the answer has been sent or the request ended.
 * The panel keeps the open ones to re-check their user while they last.
 */
export interface OpenUserSurfaceResponse {
  readonly route: string;
  readonly plugin: string;
  /** The user caller the request was forwarded with. */
  readonly caller: UserCallerIdentity;
  /** The native grant of a bearer request (see {@link UserSurfaceRelayVerification}). */
  readonly grantId?: string | undefined;
  /** When the request was forwarded (milliseconds since the epoch). */
  readonly startedAt: number;
  /**
   * End it now — the browser's connection and the request to the agent
   * half — and say why in the request's log line. Idempotent.
   */
  end(reason: string): void;
}

/**
 * The longest a user-surface response lives, in milliseconds
 * ({@link USER_SURFACE_MAX_RESPONSE_SECONDS}).
 */
export const USER_SURFACE_MAX_RESPONSE_MS = USER_SURFACE_MAX_RESPONSE_SECONDS * 1000;

/**
 * Whether a request's `Sec-Fetch-Site` lets it on a user surface: absent (a
 * client that does not send it — no browser of this decade), `same-origin`
 * (the bound host's own pages) or `none` (the user typed it, a bookmark).
 * A request another site started — `cross-site`, and `same-site`: another
 * host under the relay's domain, which every tunnel is — is refused, whatever
 * its method: the session cookie travels with it. Pure; exported for tests.
 */
export function isSameOriginFetch(headers: IncomingHttpHeaders): boolean {
  const site = headers['sec-fetch-site'];
  return site === undefined || site === 'same-origin' || site === 'none';
}

/**
 * `Sec-Fetch-Dest` values a user surface's API never answers: a script, a
 * style sheet, a worker or a worklet. A web surface's Content-Security-
 * Policy allows code from its own host — `'self'` takes in the API's paths
 * too — so an answer of the agent half's would otherwise run as the shell's
 * code, though the approval covers only the tree. Data is fetched (`empty`)
 * and pages are navigated to; nothing else loads from the API.
 */
const CODE_FETCH_DESTINATIONS: ReadonlySet<string> = new Set([
  'script',
  'style',
  'worker',
  'sharedworker',
  'serviceworker',
  'audioworklet',
  'paintworklet',
  'xslt',
]);

/**
 * Whether a request's `Sec-Fetch-Dest` loads code (see
 * {@link CODE_FETCH_DESTINATIONS}). Absent: a client that does not say.
 * Pure; exported for tests.
 */
export function isCodeFetch(headers: IncomingHttpHeaders): boolean {
  const dest = headers['sec-fetch-dest'];
  return typeof dest === 'string' && CODE_FETCH_DESTINATIONS.has(dest);
}
