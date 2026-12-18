/**
 * The agent forwarder — the panel's own handling of `/api/<route>/*` for an
 * agent-hosted plugin whose agent half is hosted on an agent.
 *
 * The plugin host never imports such a plugin. Instead every request under
 * its route is forwarded to `http://127.0.0.1:<port>/admin/<rest>` — the
 * relay end of the plugin's internal tunnel — with a caller assertion
 * (`caller-assertion.ts`) naming who the panel admitted. Only `/admin/*` of
 * the agent half is reachable this way; its `/app/*` (the user surface) is
 * not, because the forwarder prefixes `/admin` to whatever it is given. Nor
 * is the agent half's `/admin/app` or anything under it: on the panel,
 * `/api/<route>/app` and `/api/<route>/app/*` are the user surface's routes
 * ({@link userSurfacePlugin}, on the same router), which win over this
 * forwarder's `/:route/*` as static segments win over a wildcard — an
 * agent half keeps none of its admin routes there.
 * Within `/admin`, three subtrees are Lamaste's own and answered 404 however
 * they are spelled ({@link isAgentHalfReservedPath}): `/admin/hooks*`, the
 * lifecycle hook calls, `/admin/settings*`, where Lamaste writes the
 * plugin's settings and secrets after validating them — no forwarded
 * caller reads or changes them behind the panel's back, so the relay's
 * cache cannot drift from the agent half — and `/admin/identity*`, the
 * identity feed only Lamaste sends.
 *
 * The user surface has its own entry, {@link userSurfacePlugin}:
 * `/api/<route>/app/*` on the host bound to a plugin that declares
 * `identity`, admitted by a relay assertion Gatekeeper signs for the panel
 * (the session's username) and forwarded to `/app/*` with a `user` caller
 * — the directory's user id, username and the plugin's roles. Both entries
 * share one pipeline: the same header strips, body limit, signing,
 * responder check, streaming and request hooks. A user surface's answers
 * also carry {@link USER_SURFACE_RESPONSE_HEADERS} and never
 * `Access-Control-*`, its own errors are fixed texts, a request another
 * site started is refused, and a response is ended when its user loses
 * access or after {@link USER_SURFACE_MAX_RESPONSE_MS}.
 *
 * Every answer must authenticate itself: the agent half signs it with
 * `X-Lamalibre-Responder` (the `-` form: the request's nonce and the
 * answer's status, keyed with the installation secret — `responderHeaderFor`
 * in `@lamalibre/lamaste/agent`), and the forwarder checks that before it
 * sends the client a status, a header or a byte. A process that took the
 * relay-loopback port while the hosting agent was away cannot serve
 * anything — a plugin's `panel.js` least of all, which runs in the panel's
 * own document — and gets a 502 (`reason: 'app'`) instead.
 *
 * Streaming both ways over Node's own HTTP client (no dependency): bodies
 * are piped, never buffered, so uploads, downloads and server-sent events
 * pass through as they arrive. What the forwarder enforces:
 *
 * - the plugin's body limit (`maxBodyBytes`: its manifest's
 *   `agent.maxBodySizeMb`, `agentHalfMaxBodyMb`): a larger `Content-Length`
 *   is refused with 413 before anything is sent, and a chunked body that
 *   grows past it is cut off. The body is counted as it streams through,
 *   never held: a limit of any size costs no memory;
 * - a headers timeout (default 30 s) — 504 when the agent half has not
 *   answered by then; and an idle timeout on the response body, except for
 *   `text/event-stream`, which may stay quiet as long as the application
 *   keeps the connection;
 * - a clean 502 when nothing listens on the port (the tunnel is down) or the
 *   connection drops before the response headers — and, once the health
 *   monitor has marked the hosting down, the same answer (or the plugin's
 *   `tunnel:down` fallback) without connecting at all: whatever took the
 *   port meanwhile receives nothing.
 *
 * What never reaches the agent half: the caller's cookies and
 * `Authorization` header (the panel's own session must not leak to an
 * application), the client-certificate headers nginx set, anything the
 * client sent under `X-Lamalibre-*` or `Remote-*`, hop-by-hop headers, and
 * the headers that make some frameworks take a request for another method
 * or path than the one the caller assertion signs
 * (`METHOD_URL_OVERRIDE_HEADERS`: `X-HTTP-Method-Override`,
 * `X-Original-URL`, `X-Forwarded-Prefix`, …).
 * What never reaches the client: `Set-Cookie` from the application (the
 * assertion is the authentication; a cookie on the panel's origin would be
 * the application's, not the panel's), `Service-Worker-Allowed` and
 * `Clear-Site-Data` (a plugin's answer must not widen a service worker's
 * scope over the panel or wipe the panel's storage), anything under
 * `X-Lamalibre-*` (the responder signature is the relay's to check, not the
 * client's to see) and anything under `X-Accel-*` — nginx in front of the
 * panel obeys `X-Accel-Redirect` and its kin from 3100, so an application
 * could otherwise have nginx serve a file or an internal location; the
 * forwarder sets `X-Accel-Buffering: no` itself on an event stream. A
 * request that fetches a service worker's script (`Service-Worker: script`)
 * is refused with 403 before it enters the tunnel: no plugin installs a
 * service worker on the panel's origin. Plugin admin bundles share the
 * panel's document — a documented boundary until plugin UIs are isolated
 * in sandboxed frames.
 *
 * Nothing of a body is ever logged — one metadata line per request:
 * plugin, caller (a user as `user:<userId>`, never by name), method, path
 * (no query), status, duration.
 */

import type { IncomingHttpHeaders } from 'node:http';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { parseCallerIdentity } from '../caller-assertion.js';
import type { UserCallerIdentity } from '../caller-assertion.js';
import { RESERVED_API_PREFIXES } from '../constants.js';
import { nativeBearerChallenge } from '../native-apps.js';
import { AGENT_HALF_HOOKS_PREFIX } from '../hooks/index.js';
import { AGENT_HALF_IDENTITY_PREFIX } from '../identity.js';
import { AGENT_HALF_PEERS_PREFIX, PEER_DELEGATION_HEADER } from '../peers.js';
import { AGENT_HALF_SETTINGS_PATH } from '../plugin-settings.js';
import {
  AGENT_HALF_APP_PREFIX,
  USER_SURFACE_API_PREFIX,
  USER_SURFACE_MAX_RESPONSE_SECONDS,
  USER_SURFACE_MAX_IN_FLIGHT,
  USER_SURFACE_IN_FLIGHT_RETRY_AFTER_SECONDS,
  USER_SURFACE_RETRY_AFTER_SECONDS,
  isUserSurfaceUrl,
  routerSegment,
  userSurfaceApiPath,
} from '../user-surface.js';
import {
  AGENT_HALF_ADMIN_PREFIX,
  answerFailure,
  applyUserSurfaceResponseHeaders,
  buildRequestHookPlan,
  callerLabel,
  downFailure,
  forwardRequest,
  hasRequestBody,
  userSurfaceErrorText,
  writeError,
} from './forward-core.js';
import type {
  AgentForwardResolution,
  AgentForwardTarget,
  AgentForwardTimeouts,
  AgentForwarderLogger,
  AdminSurfaceCaller,
  ForwardOutcome,
  ForwardSurface,
  ForwardedCaller,
  RequestHookPlan,
  RequestHookRuntime,
} from './forward-core.js';
import {
  USER_SURFACE_MAX_RESPONSE_MS,
  agentHalfPath,
  isAgentHalfReservedPath,
  isCodeFetch,
  isSameOriginFetch,
  userSurfaceHalfPath,
} from './agent-half-paths.js';
import type {
  OpenUserSurfaceResponse,
  UserCallerResolution,
  UserSurfaceRelayVerification,
} from './agent-half-paths.js';

/**
 * Forward a request that came in through Fastify: take over its reply
 * (`reply.hijack()`) so nothing between the agent half and the client
 * buffers or rewrites the body, then run the shared core.
 */
function forward(
  request: FastifyRequest,
  reply: FastifyReply,
  target: AgentForwardTarget,
  caller: ForwardedCaller,
  targetPath: string,
  opts: AgentForwardTimeouts,
  plan: RequestHookPlan | null,
  surface: ForwardSurface,
  extraHeaders: Readonly<Record<string, string>> = {},
): Promise<ForwardOutcome> {
  reply.hijack();
  return forwardRequest(
    { method: request.method, headers: request.headers, body: request.raw },
    reply.raw,
    target,
    caller,
    targetPath,
    opts,
    plan,
    surface,
    extraHeaders,
  );
}

export interface AgentForwarderOptions extends AgentForwardTimeouts {
  /**
   * Resolve the route of a request to a target, or say why not. Called on
   * every request so a hosting created or rotated a moment ago takes effect
   * at once. `down` is answered — after the guard and the caller's
   * authorization — as a request into a dead tunnel is (the plugin's
   * `tunnel:down` fallback, or `502` with the reason), without sending
   * anything to the port.
   */
  resolveTarget(route: string): Promise<AgentForwardResolution>;
  /**
   * Who the panel admits for this plugin's routes — after the panel's own
   * authentication: an admin or an agent. Return `null` to refuse (403).
   * Never called for a route that does not resolve to a target.
   */
  authorize(request: FastifyRequest, plugin: string): Promise<AdminSurfaceCaller | null>;
  /**
   * Called before a target request is forwarded; a non-null reply status
   * is sent instead (the onboarding guard: 503 before the relay is set up).
   */
  guard?: ((request: FastifyRequest) => { status: number; body: unknown } | null) | undefined;
  readonly logger?: AgentForwarderLogger | undefined;
  /**
   * The plugins' request hooks (`createHookedForwarder`). Without it every
   * request streams through untouched, as in 2a.
   */
  readonly hooks?: RequestHookRuntime | undefined;
}

const ROUTE_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/**
 * Forward one request to `target` and stream the response back — no hooks.
 * Takes over the reply (`reply.hijack()`) so nothing between the agent half
 * and the client buffers or rewrites the body. Resolves once the response
 * has been sent, or the failure answered.
 */
export async function forwardToAgentHalf(
  request: FastifyRequest,
  reply: FastifyReply,
  target: AgentForwardTarget,
  caller: ForwardedCaller,
  targetPath: string,
  opts: AgentForwardTimeouts = {},
): Promise<ForwardOutcome> {
  return forward(request, reply, target, caller, targetPath, opts, null, 'admin');
}

/** Answer with the relay's own error before anything was forwarded (see {@link writeError}). */
function answer(
  reply: FastifyReply,
  surface: ForwardSurface,
  status: number,
  body: Readonly<Record<string, unknown>>,
): ForwardOutcome {
  reply.hijack();
  writeError(reply.raw, surface, status, body);
  return { status };
}

/** The one metadata line a forwarded request leaves: never a body, a query or a username. */
function logForwarded(
  logger: AgentForwarderLogger,
  entry: {
    readonly plugin: string;
    readonly caller: ForwardedCaller;
    readonly method: string;
    readonly targetPath: string;
    readonly startedAt: number;
    readonly plan: RequestHookPlan | null;
    readonly outcome: ForwardOutcome;
  },
  messages: { readonly done: string; readonly failed: string },
): void {
  const { plan, outcome } = entry;
  const line = {
    plugin: entry.plugin,
    caller: callerLabel(entry.caller),
    method: entry.method,
    path: entry.targetPath.split('?')[0] ?? entry.targetPath,
    status: outcome.status,
    durationMs: Date.now() - entry.startedAt,
    ...(plan && (plan.pre.length > 0 || plan.post.length > 0)
      ? { hooks: { pre: plan.pre.length, post: plan.post.length } }
      : {}),
    ...(outcome.hook ? { hook: outcome.hook } : {}),
    ...(outcome.error ? { error: outcome.error } : {}),
  };
  if (outcome.error) logger.warn(line, messages.failed);
  else logger.info(line, messages.done);
}

/** The body reaches the forwarder as the raw stream, whatever its type: nothing here parses it. */
function passBodiesThrough(fastify: FastifyInstance): void {
  fastify.removeAllContentTypeParsers();
  fastify.addContentTypeParser('*', (_request, payload, done) => {
    done(null, payload);
  });
}

/**
 * Fastify plugin registering `/:route` and `/:route/*` (under the prefix it
 * is registered with — `/api` on the panel). Register it after every core
 * and plugin-host route: static routes win over the parameters, so only
 * what nothing else answers reaches the forwarder, and a route that
 * resolves to no hosted plugin is answered with the panel's own 404.
 */
export async function agentForwarderPlugin(
  fastify: FastifyInstance,
  opts: AgentForwarderOptions,
): Promise<void> {
  const logger = opts.logger ?? fastify.log;
  const reserved = new Set<string>(RESERVED_API_PREFIXES);
  const apiPrefix = fastify.prefix;

  passBodiesThrough(fastify);

  const handler = async (
    request: FastifyRequest<{ Params: { route: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const { route } = request.params;
    if (!ROUTE_RE.test(route) || reserved.has(route)) {
      return reply.callNotFound();
    }
    const resolved = await opts.resolveTarget(route);
    if ('kind' in resolved) {
      if (resolved.kind === 'disabled') {
        return reply.code(503).send({ error: `Plugin "${route}" is disabled` });
      }
      if (resolved.kind === 'not_hosted') {
        return reply.code(503).send({
          error: `Plugin "${route}" is not hosted on an agent yet`,
          hint: `POST /api/plugins/${route}/hosting with the agent that runs it`,
        });
      }
      if (resolved.kind !== 'down') return reply.callNotFound();
    }
    const guarded = opts.guard?.(request) ?? null;
    if (guarded) {
      return reply.code(guarded.status).send(guarded.body);
    }
    // A plugin with an agent half is named by its route.
    const plugin = 'kind' in resolved ? route : resolved.plugin;
    const caller = await opts.authorize(request, plugin);
    // Only an admin or an agent reaches the admin surface; the panel's
    // authorizer names nothing else, and anything else is refused.
    if (!caller || (caller.type !== 'admin' && caller.type !== 'agent')) {
      return reply.code(403).send({
        error: 'Insufficient scope for plugin route',
        details: { required: `admin OR agent with a "plugin:${route}:*" capability` },
      });
    }
    const targetPath = agentHalfPath(request.raw.url ?? '', apiPrefix, route);
    if (targetPath === null) {
      return reply.code(400).send({ error: 'Invalid plugin path' });
    }
    if (isAgentHalfReservedPath(targetPath)) {
      return reply.callNotFound();
    }

    if ('kind' in resolved) {
      // The hosting is down: answered as a request into a dead tunnel is —
      // the plugin's `tunnel:down` fallback, or 502 with the reason — and
      // nothing is sent to whatever holds the port.
      const startedAt = Date.now();
      reply.hijack();
      const outcome = answerFailure(
        reply.raw,
        downFailure(resolved.reason),
        opts.hooks?.fallbackFor(plugin) ?? null,
        'admin',
      );
      logForwarded(
        logger,
        { plugin, caller, method: request.method, targetPath, startedAt, plan: null, outcome },
        {
          done: 'Plugin request answered while its hosting is down',
          failed: 'Plugin request not forwarded: its hosting is down',
        },
      );
      return;
    }

    let plan: RequestHookPlan | null = null;
    if (opts.hooks) {
      const built = await buildRequestHookPlan(
        opts.hooks,
        resolved.plugin,
        request.method,
        targetPath,
      );
      if ('refuse' in built) {
        return reply.code(503).send({ error: built.refuse, code: 'hooks_not_approved' });
      }
      plan = built;
    }

    const startedAt = Date.now();
    const outcome = await forward(
      request,
      reply,
      resolved,
      caller,
      targetPath,
      opts,
      plan,
      'admin',
    );
    logForwarded(
      logger,
      {
        plugin: resolved.plugin,
        caller,
        method: request.method,
        targetPath,
        startedAt,
        plan,
        outcome,
      },
      { done: 'Forwarded plugin request', failed: 'Plugin request not completed' },
    );
  };

  fastify.all('/:route', handler);
  fastify.all('/:route/*', handler);
}

export interface HookedForwarderOptions extends AgentForwarderOptions {
  readonly hooks: RequestHookRuntime;
}

/**
 * The forwarder with request hooks: matching routes have their request
 * buffered for `request:pre-forward` (validate, reject before anything
 * enters the tunnel) and their response for `request:post-forward` (scan,
 * redact or block before it leaves the relay); every other route streams
 * through untouched. While the plugin is down, a failed request is answered
 * with its `tunnel:down` fallback. The user surface ({@link userSurfacePlugin})
 * runs the same hooks on `/app/*` routes, so they behave the same on both.
 */
export function createHookedForwarder(
  opts: HookedForwarderOptions,
): (fastify: FastifyInstance) => Promise<void> {
  return (fastify) => agentForwarderPlugin(fastify, opts);
}

// ---------------------------------------------------------------------------
// The user surface: /api/<route>/app/* → the agent half's /app/*
// ---------------------------------------------------------------------------

type MaybePromise<T> = T | Promise<T>;

export interface UserSurfaceOptions extends AgentForwardTimeouts {
  /**
   * Check the request's relay assertion (`RELAY_PANEL_AUDIENCE`, bound to
   * the method and the raw request target): the username Gatekeeper
   * attested and the route the assertion is for.
   */
  verifyRelay(request: FastifyRequest): MaybePromise<UserSurfaceRelayVerification>;
  /**
   * The forward target of a route with a user surface — bound to a host its
   * hosting agent carries, its plugin hosted — or why not: null or
   * `not_found` (404: no user surface on the route), `disabled`,
   * `not_hosted` or `down` (503: the plugin is not available right now;
   * nothing is forwarded). Called on every request.
   */
  resolveTarget(route: string): MaybePromise<AgentForwardResolution | null>;
  /** The directory's user behind `username` for this plugin: id, username and roles. */
  resolveUserCaller(route: string, username: string): MaybePromise<UserCallerResolution>;
  /**
   * The origin of the host bound as the route's user surface
   * (`https://<fqdn>`), or null when none is. A request that may change
   * something — any method but GET, HEAD and OPTIONS — must carry exactly
   * that `Origin`.
   */
  originFor(route: string): MaybePromise<string | null>;
  /**
   * Called when a request is forwarded, with what the panel needs to end
   * its response early; returns the function called once it is over. The
   * panel re-checks every open response's user while it lasts — a
   * response must not outlive its user's access.
   */
  trackResponse?: ((response: OpenUserSurfaceResponse) => () => void) | undefined;
  /**
   * The longest a response lives before the panel ends it (default
   * {@link USER_SURFACE_MAX_RESPONSE_MS}).
   */
  readonly maxResponseMs?: number | undefined;
  /**
   * Requests one person keeps open to one route at a time — keyed by the
   * native grant for a bearer request, else by the user (default
   * {@link USER_SURFACE_MAX_IN_FLIGHT}).
   */
  readonly maxInFlight?: number | undefined;
  /** The plugins' request hooks; without it every request streams through untouched. */
  readonly hooks?: RequestHookRuntime | undefined;
  /**
   * A peer delegation for this request's person (`peer-delegation.ts`), or
   * null — the relay's only: sent to the agent half as
   * `X-Lamalibre-Delegation` after every strip, for its calls to other
   * plugins on the person's behalf. The panel gives one only to a plugin
   * with an effective outgoing edge.
   */
  delegationFor?:
    | ((route: string, caller: UserCallerIdentity) => MaybePromise<string | null>)
    | undefined;
  readonly logger?: AgentForwarderLogger | undefined;
  /**
   * Fastify route config of the two routes (`config`) — the panel gives
   * them a rate limit of their own there, and turns its CORS off for them.
   */
  readonly routeConfig?: Readonly<Record<string, unknown>> | undefined;
}

/**
 * Fastify plugin serving plugins' user surfaces: `/:route/app` and
 * `/:route/app/*`, registered under the prefix `/api` (anything else
 * throws — the relay assertion binds the path `/api/<route>/app…`), in a
 * context of its own that answers only what Gatekeeper vouched for. Every
 * answer carries {@link USER_SURFACE_RESPONSE_HEADERS} and no
 * `Access-Control-*`. Per request, in order:
 *
 * 1. a request another site started (`Sec-Fetch-Site` present and neither
 *    `same-origin` nor `none`) — 403 `{ error: 'cross-site request
 *    refused' }`, whatever its method; a request loading code (a script,
 *    a style sheet, a worker — {@link isCodeFetch}) — 403 `{ error: 'not
 *    a script or style source' }`;
 * 2. the relay assertion must verify and be bound to the URL's route —
 *    else 401 `{ error: 'unauthenticated' }`, JSON (no redirect for an
 *    XHR), without `WWW-Authenticate` (no credential this listener could
 *    challenge), before anything is looked up — unless the relay itself
 *    cannot check it (`unavailable`: its key missing or unusable, an
 *    assertion under a key the panel does not hold), which is 503 `{
 *    error: 'The plugin is not available right now' }` with `Retry-After`
 *    ({@link USER_SURFACE_RETRY_AFTER_SECONDS}): the relay's fault, so
 *    neither an app's token nor a browser's session is given up;
 * 3. the route must have a user surface (`resolveTarget`) — else 404 — and
 *    its plugin be available (enabled, hosted, its hosting not down) —
 *    else 503 with `Retry-After`;
 * 4. a request that may change something must carry `Origin` equal to the
 *    bound host's origin — else 403 `{ error: 'cross-origin request
 *    refused' }` (CSRF: the session cookie travels with any cross-site
 *    request) — unless it came with a native app's bearer token
 *    (`bearer` on the relay check; no browser attaches one by itself). A
 *    bearer token that is not live is answered 401 `{ error:
 *    'invalid_token' }` with `WWW-Authenticate` (core
 *    `nativeBearerChallenge`: the host's metadata when it serves a native
 *    client, as nginx's own 401 names it), one whose route or client
 *    is not served for now 503 with `Retry-After`;
 * 5. the directory must know the user for this plugin
 *    (`resolveUserCaller`) — else its 403, 404 or 503 (the plugin not yet
 *    ready for its users; with `Retry-After`);
 * 6. the request is forwarded to `/app/<rest>` with the `user` caller,
 *    through the plugin's request hooks — the admin forwarder's pipeline:
 *    credentials, Lamaste's headers and method/URL overrides stripped (the
 *    relay assertion and the session cookie among them), the body limit,
 *    the signed assertion, the responder check, streaming, and no
 *    `Set-Cookie` or `X-Accel-*` back. While it is sent the response is
 *    tracked (`trackResponse`) and ended after `maxResponseMs`.
 *
 * Every error the relay answers itself is a fixed text per status, never an
 * internal message (`userSurfaceErrorText`). Logs one metadata line per
 * forwarded request, the user as `user:<userId>`; never a body, a query
 * string or a username.
 */
export async function userSurfacePlugin(
  fastify: FastifyInstance,
  opts: UserSurfaceOptions,
): Promise<void> {
  if (fastify.prefix !== USER_SURFACE_API_PREFIX) {
    throw new Error(
      `The user surface is served under "${USER_SURFACE_API_PREFIX}" (registered under "${fastify.prefix}")`,
    );
  }
  const logger = opts.logger ?? fastify.log;
  const reserved = new Set<string>(RESERVED_API_PREFIXES);
  const maxResponseMs = opts.maxResponseMs ?? USER_SURFACE_MAX_RESPONSE_MS;
  const maxInFlight = opts.maxInFlight ?? USER_SURFACE_MAX_IN_FLIGHT;
  /** Requests open per route and person (`<route> user <id>` / `<route> grant <id>`). */
  const inFlight = new Map<string, number>();

  passBodiesThrough(fastify);

  // Every answer of these routes — the relay's refusals included — carries
  // the user surface's response headers, and no CORS header: no other
  // origin reads a user's answers.
  fastify.addHook('onRequest', async (_request, reply) => {
    applyUserSurfaceResponseHeaders(reply.raw);
  });
  fastify.addHook('onSend', async (_request, reply, payload) => {
    for (const name of Object.keys(reply.getHeaders())) {
      if (name.toLowerCase().startsWith('access-control-')) reply.removeHeader(name);
    }
    return payload;
  });

  const handler = async (
    request: FastifyRequest<{ Params: { route: string } }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const { route } = request.params;
    if (!isSameOriginFetch(request.headers)) {
      return reply.code(403).send({ error: 'cross-site request refused' });
    }
    if (isCodeFetch(request.headers)) {
      return reply.code(403).send({ error: 'not a script or style source' });
    }
    const relay = await opts.verifyRelay(request);
    if (!relay.ok && relay.unavailable === true) {
      return reply
        .code(503)
        .header('retry-after', String(USER_SURFACE_RETRY_AFTER_SECONDS))
        .send({ error: 'The plugin is not available right now' });
    }
    if (!relay.ok && relay.invalidToken === true) {
      let challenge: string;
      try {
        challenge = nativeBearerChallenge(relay.nativeHost ?? null);
      } catch (err) {
        // A host the challenge cannot name: still the token's refusal,
        // without the metadata — never a 500.
        request.log.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'A bearer challenge could not name its host; answered without resource_metadata',
        );
        challenge = nativeBearerChallenge(null);
      }
      return reply.code(401).header('www-authenticate', challenge).send({ error: 'invalid_token' });
    }
    if (!relay.ok || relay.route !== route) {
      return reply.code(401).send({ error: 'unauthenticated' });
    }
    if (!ROUTE_RE.test(route) || reserved.has(route)) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const target = await opts.resolveTarget(route);
    if (!target || ('kind' in target && target.kind === 'not_found')) {
      return reply.code(404).send({ error: 'Not found' });
    }
    if ('kind' in target) {
      return reply
        .code(503)
        .header('retry-after', String(USER_SURFACE_RETRY_AFTER_SECONDS))
        .send({ error: 'The plugin is not available right now' });
    }

    const method = request.method.toUpperCase();
    // A bearer token is no ambient credential (no browser sends one by
    // itself): no cross-site request can carry it, so no Origin is asked of
    // it — a native HTTP stack sends none.
    if (hasRequestBody(method) && relay.bearer === undefined) {
      const origin = await opts.originFor(route);
      if (origin === null || request.headers.origin !== origin) {
        return reply.code(403).send({ error: 'cross-origin request refused' });
      }
    }

    const resolution = await opts.resolveUserCaller(route, relay.username);
    if (!resolution.ok) {
      if (resolution.status === 503) {
        reply.header('retry-after', String(USER_SURFACE_RETRY_AFTER_SECONDS));
      }
      return reply.code(resolution.status).send({ error: resolution.error });
    }
    // The assertion carries exactly what is checked here: a valid user
    // caller, and the user Gatekeeper attested — never someone else.
    const caller = parseCallerIdentity(resolution.caller);
    if (!caller || caller.type !== 'user' || caller.username !== relay.username) {
      logger.warn(
        { plugin: target.plugin, route },
        'The user surface resolved a caller that is not the attested user',
      );
      return reply.code(500).send({ error: userSurfaceErrorText(500) });
    }

    const targetPath = userSurfaceHalfPath(request.raw.url ?? '', route);
    if (targetPath === null) {
      return reply.code(400).send({ error: userSurfaceErrorText(400) });
    }

    // One person's open requests to this route: by the native grant for a
    // bearer request (each device its own share), else by the user. Taken
    // here, after every check that needs no forward, and given back once
    // the forward is over (its answer sent or cut).
    const slot =
      relay.bearer !== undefined
        ? `${route} grant ${relay.bearer.grantId}`
        : `${route} user ${caller.userId}`;
    const openNow = inFlight.get(slot) ?? 0;
    if (openNow >= maxInFlight) {
      return reply
        .code(429)
        .header('retry-after', String(USER_SURFACE_IN_FLIGHT_RETRY_AFTER_SECONDS))
        .send({ error: userSurfaceErrorText(429) });
    }
    inFlight.set(slot, openNow + 1);
    const releaseSlot = (): void => {
      const left = (inFlight.get(slot) ?? 1) - 1;
      if (left <= 0) inFlight.delete(slot);
      else inFlight.set(slot, left);
    };
    try {
      let plan: RequestHookPlan | null = null;
      if (opts.hooks) {
        const built = await buildRequestHookPlan(opts.hooks, target.plugin, method, targetPath);
        if ('refuse' in built) {
          return reply
            .code(503)
            .send({ error: userSurfaceErrorText(503), code: 'hooks_not_approved' });
        }
        plan = built;
      }

      const delegation = (await opts.delegationFor?.(route, caller)) ?? null;
      const extraHeaders: Record<string, string> =
        delegation !== null ? { [PEER_DELEGATION_HEADER]: delegation } : {};

      // While the response is sent it can be ended: when its user loses
      // access (the panel's sweep), and once it has lived maxResponseMs.
      const startedAt = Date.now();
      const ended: { reason: string | null } = { reason: null };
      const end = (reason: string): void => {
        if (ended.reason !== null || reply.raw.writableFinished) return;
        ended.reason = reason;
        reply.raw.destroy();
      };
      const lifetime = setTimeout(() => end('lifetime'), maxResponseMs);
      lifetime.unref();
      const untrack =
        opts.trackResponse?.({
          route,
          plugin: target.plugin,
          caller,
          startedAt,
          end,
          grantId: relay.bearer?.grantId,
        }) ?? null;
      let outcome: ForwardOutcome;
      try {
        outcome = await forward(
          request,
          reply,
          target,
          caller,
          targetPath,
          opts,
          plan,
          'user',
          extraHeaders,
        );
      } finally {
        clearTimeout(lifetime);
        untrack?.();
      }
      if (ended.reason !== null) {
        outcome = { ...outcome, error: `ended by the relay: ${ended.reason}` };
      }
      logForwarded(
        logger,
        {
          plugin: target.plugin,
          caller,
          method: request.method,
          targetPath,
          startedAt,
          plan,
          outcome,
        },
        { done: 'Forwarded user request', failed: 'User request not completed' },
      );
    } finally {
      releaseSlot();
    }
  };

  const routeOptions = { config: { ...opts.routeConfig } };
  fastify.all('/:route/app', routeOptions, handler);
  fastify.all('/:route/app/*', routeOptions, handler);
}
