/**
 * The provider's side of peers (design: slice 8): its **peer surface**
 * (`/peer/*`), which only the relay's `peer` caller reaches, and Lamaste's
 * routes under `/admin/peers` (readiness, the events pull).
 *
 * ```ts
 * await fastify.register(peerSurface({ verifier, outbox, peers }));
 * fastify.get('/peer/people/:userId/manager', peerRoute(async (request, caller) => {
 *   // caller: { peer, scope, major, endpoint, hops, user?: { userId, username, roles } }
 * }));
 * ```
 *
 * - **The caller is verified before the body is read.** {@link peerRoute}
 *   gives its route an `onRequest` hook that verifies the assertion (once —
 *   the verifier burns its nonce), checks the caller, its endpoint and, with
 *   `{ scope }`, its scope; Fastify reads and parses the body only after it
 *   passed. From `preParsing` on, {@link peerCallerOf} names the caller.
 * - **The endpoint binds the handler.** The relay matched the call against
 *   the provider's declared endpoints and names the pattern in the
 *   assertion (`GET /people/:userId/manager`); {@link peerRoute} refuses
 *   (403) a request whose own route — its method and the pattern it was
 *   registered with — is not that one (`peerEndpointAdmitsRoute`). So an
 *   allowlisted `/units/:unitId` never runs the provider's `/units/export`,
 *   which the same path matches as a parameter.
 * - **Fails closed.** {@link peerSurface} adds an `onRequest` hook for
 *   everything under `/peer`: a target the relay would have refused
 *   (`peerRequestPathProblem`: an empty or dot segment, an escaped
 *   unreserved character, a backslash, `%2F`, `;`, a control character, …) is answered 400, and a
 *   request that reaches a route `peerRoute` does not wrap (or none) 404,
 *   before any handler runs.
 *   Register `peerSurface` before the `/peer` routes.
 * - **Every answer is signed** (`X-Lamalibre-Responder`, the `-` form — the
 *   relay streams it): `peerRoute` gives its route an `onSend` hook, so a
 *   handler's own error answers carry it too. Only an answer to a request
 *   that did not verify goes unsigned (401), which the relay passes on to
 *   nobody.
 *
 * Fastify is used for its types only: nothing of it is imported at run time,
 * so an agent half bundles this with its own Fastify.
 */

import Fastify from 'fastify';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { RESPONDER_HEADER } from '../caller-assertion.js';
import type { PeerCallerIdentity, VerifiedCallerAssertion } from '../caller-assertion.js';
import {
  AGENT_HALF_PEERS_EVENTS_PULL_PATH,
  AGENT_HALF_PEERS_PATH,
  PEER_PATH_SEGMENT_MAX_LENGTH,
  PEER_PROTOCOL_VERSION,
  peerEndpointAdmitsRoute,
  peerRequestPathProblem,
} from '../peers.js';
import { AGENT_HALF_PEER_PREFIX, isUnderAgentHalfPeer } from '../user-surface.js';
import { adminAnswer } from './admin-handlers.js';
import type { AgentHookRequest, AgentHookResponse } from './admin-handlers.js';
import type { CallerAssertionVerifier } from './app-plugins.js';
import { setPeerContext } from './peer-context.js';
import type { Peers } from './peer-client.js';
import { createPeerOutboxHandler } from './peer-outbox.js';
import type { PeerOutbox } from './peer-outbox.js';

export interface PeerSurfaceOptions {
  /** The half's verifier (`createCallerAssertionVerifier`). */
  readonly verifier: CallerAssertionVerifier;
  /** The provider's outbox, when it publishes events. */
  readonly outbox?: PeerOutbox | null | undefined;
  /** The consumer side, when the plugin also consumes (`createPeers`). */
  readonly peers?: Peers | null | undefined;
}

/** A peer route's handler: the request, its verified `peer` caller, the reply. */
export type PeerRouteHandler = (
  request: FastifyRequest,
  caller: PeerCallerIdentity,
  reply: FastifyReply,
) => unknown;

/** What {@link peerRoute} also takes. */
export interface PeerRouteSettings {
  /**
   * The scope (or scopes) this route's endpoint belongs to: a call made
   * under another scope is refused (403) before the body is read — so a
   * handler serves only the scope it was written for. (Since 4.17 the
   * relay refuses a manifest that declares one endpoint under two scopes,
   * so one scope is enough; a list stays accepted.)
   */
  readonly scope?: string | readonly string[] | undefined;
}

/**
 * What {@link peerRoute} returns: route options for `fastify.get(path, …)`
 * and the like. Spread them to add options (`bodyLimit`, …); to add hooks
 * of your own, pass arrays: `onRequest` first, `onSend` anywhere —
 * `peerSurface` fails the registration of a `/peer` route that lost them or
 * runs a hook before `onRequest`.
 */
export interface PeerRouteOptions {
  readonly config: Readonly<Record<string, unknown>>;
  onRequest(this: unknown, request: FastifyRequest, reply: FastifyReply): Promise<unknown>;
  handler(this: unknown, request: FastifyRequest, reply: FastifyReply): Promise<unknown>;
  onSend(
    this: unknown,
    request: FastifyRequest,
    reply: FastifyReply,
    payload: unknown,
  ): Promise<unknown>;
}

const surfaces = new WeakMap<object, PeerSurfaceOptions>();
/**
 * How a route says {@link peerRoute} made it: its config holds, under this
 * key, the token of the `peerRoute()` call that made it — an object only
 * this module hands out, which names that call's own hooks.
 */
const PEER_ROUTE_CONFIG_KEY = 'lamastePeerRoute';
/** Marks the surface's own `/peer` catch-all, the one `/peer` route not made by peerRoute(). */
const PEER_CATCH_ALL_KEY = Symbol('lamaste.peerCatchAll');
interface PeerRouteHooks {
  readonly onRequest: object;
  readonly onSend: object;
}
const routeTokens = new WeakMap<object, PeerRouteHooks>();
const verifiedRequests = new WeakMap<object, VerifiedCallerAssertion>();
/** The callers that passed every check of their route, by request, and the route's token. */
const admittedCallers = new WeakMap<object, { caller: PeerCallerIdentity; token: object }>();

/** The peerRoute token a route's config carries, or null. */
function routeTokenOf(config: unknown): object | null {
  const token = (config as Record<string, unknown> | undefined)?.[PEER_ROUTE_CONFIG_KEY];
  return typeof token === 'object' && token !== null && routeTokens.has(token) ? token : null;
}

/**
 * Whether a route kept the hooks of the peerRoute() call that made it:
 * its `onRequest` first (nothing of the plugin's runs before the caller is
 * verified), its `onSend` anywhere.
 */
function keptOwnHooks(token: object, onRequest: unknown, onSend: unknown): boolean {
  const own = routeTokens.get(token);
  if (!own) return false;
  const first = Array.isArray(onRequest) ? onRequest[0] : onRequest;
  const sends: unknown[] = Array.isArray(onSend) ? onSend : [onSend];
  return first === own.onRequest && sends.includes(own.onSend);
}

/**
 * The verified `peer` caller of a request a {@link peerRoute} admitted, or
 * null. Set by the route's `onRequest` hook — so readable from `preParsing`
 * on (a hook that looks at the caller before the body), never earlier.
 */
export function peerCallerOf(request: object): PeerCallerIdentity | null {
  return admittedCallers.get(request)?.caller ?? null;
}

/**
 * Whether a request carries a body (a `Content-Length` above 0, or any
 * `Transfer-Encoding`).
 */
function hasRequestBody(request: FastifyRequest): boolean {
  if (request.headers['transfer-encoding'] !== undefined) return true;
  const length = request.headers['content-length'];
  return length !== undefined && length !== '0';
}

/**
 * Answer a request refused before its body was read. With a body, the
 * answer says `Connection: close`: Node's server then closes the connection
 * after it rather than reading the rest of the body to keep the connection,
 * so a refused upload, however large, is never read to its end.
 */
async function refuseBeforeBody(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  body: Record<string, unknown>,
): Promise<FastifyReply> {
  if (hasRequestBody(request)) void reply.header('connection', 'close');
  await reply.code(status).send(body);
  return reply;
}

/**
 * Why a request target under the peer surface is not one the relay could
 * have forwarded: not literally `/peer/…`, or a provider-relative path
 * {@link peerRequestPathProblem} refuses. Null when it is one.
 */
function peerSurfacePathProblem(url: string): string | null {
  if (!url.startsWith(`${AGENT_HALF_PEER_PREFIX}/`)) return 'not_origin_form';
  return peerRequestPathProblem(url.slice(AGENT_HALF_PEER_PREFIX.length));
}

/**
 * The options a Fastify instance built its router from (`routerOptions` as
 * Fastify completed them, `rewriteUrl`), or null when they cannot be read
 * with certainty. Fastify does not expose them: they are read from the
 * instance's `fastify.options` slot, where Fastify 5 stores the object it
 * hands its router — through the prototype chain, as an encapsulated
 * instance inherits it. Every slot so described anywhere on the chain is
 * collected: more than one symbol, or one symbol holding another object at
 * some level (a child that decorated or redefined it), is refused rather
 * than read.
 */
function routerInputOf(fastify: object): Record<string, unknown> | null {
  const symbols = new Set<symbol>();
  const values = new Set<unknown>();
  for (let o: object | null = fastify; o !== null; o = Object.getPrototypeOf(o) as object | null) {
    for (const symbol of Object.getOwnPropertySymbols(o)) {
      if (symbol.description !== 'fastify.options') continue;
      symbols.add(symbol);
      const descriptor = Object.getOwnPropertyDescriptor(o, symbol);
      // An accessor could answer differently each time: not read.
      if (!descriptor || !('value' in descriptor)) return null;
      values.add(descriptor.value);
    }
  }
  if (symbols.size !== 1 || values.size !== 1) return null;
  const [value] = values;
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/**
 * The source of Fastify's own `defaultRoute` and `onBadUrl`, and the
 * version of the Fastify they were read from, read once from an instance
 * made for it: a handler the application supplied instead runs outside
 * every hook, so the guard could not refuse a `/peer` target there.
 *
 * The reference is made with this library's Fastify, and an application's
 * instance does not lead back to the module that made it, so its own
 * defaults cannot be read. The source of the defaults is only comparable
 * for one Fastify version: the caller compares versions first.
 */
interface DefaultRouterHandlers {
  readonly version: string;
  readonly defaultRoute: string;
  readonly onBadUrl: string;
}
let fastifyDefaultHandlers: DefaultRouterHandlers | null | undefined;
function defaultRouterHandlers(): DefaultRouterHandlers | null {
  if (fastifyDefaultHandlers === undefined) {
    const reference = Fastify({ logger: false });
    const router = routerInputOf(reference)?.['routerOptions'] as
      | Record<string, unknown>
      | undefined;
    fastifyDefaultHandlers =
      typeof router?.['defaultRoute'] === 'function' &&
      typeof router['onBadUrl'] === 'function' &&
      typeof reference.version === 'string'
        ? {
            version: reference.version,
            defaultRoute: String(router['defaultRoute']),
            onBadUrl: String(router['onBadUrl']),
          }
        : null;
    void reference.close();
  }
  return fastifyDefaultHandlers;
}

/** Why one set of router settings reads paths otherwise than the relay, or null. */
function routerSettingsProblem(caseSensitive: unknown, maxParamLength: unknown): string | null {
  if (caseSensitive !== true) {
    return 'peerSurface needs a case-sensitive router (Fastify caseSensitive: true, the default)';
  }
  if (typeof maxParamLength !== 'number' || maxParamLength < PEER_PATH_SEGMENT_MAX_LENGTH) {
    return `peerSurface needs a router maxParamLength of at least ${PEER_PATH_SEGMENT_MAX_LENGTH} (Fastify's default), the longest segment the relay admits`;
  }
  return null;
}

/**
 * Why an instance's router would read a path otherwise than the relay
 * matched it, or null. The relay matches case-sensitively, admits segments
 * up to {@link PEER_PATH_SEGMENT_MAX_LENGTH} decoded code units, and
 * forwards the target as it matched it: a router that folds case, gives up
 * on a shorter parameter (and falls back to a `*` sibling), or an instance
 * that rewrites URLs before routing (`rewriteUrl`) would run another
 * endpoint than the one asserted.
 *
 * Read from what the router was built with (Fastify's own completed
 * `routerOptions`: a key the caller's `routerOptions` lacks falls back to
 * the top-level option), and — so that a Fastify that completes them
 * otherwise cannot pass unseen — both `initialConfig` readings must pass
 * too: its `routerOptions` and its top-level options. A Fastify whose
 * router input cannot be read is refused.
 */
export function peerRouterMismatch(fastify: FastifyInstance): string | null {
  const input = routerInputOf(fastify);
  const router = input?.['routerOptions'];
  if (input === null || typeof router !== 'object' || router === null) {
    return "peerSurface cannot read this Fastify version's router options, so it cannot prove its router matches paths as the relay does";
  }
  if (input['rewriteUrl'] !== undefined && input['rewriteUrl'] !== null) {
    return 'peerSurface refuses an instance with rewriteUrl: the relay asserts the target it matched, and a rewrite would route another one';
  }
  const built = router as Record<string, unknown>;
  // An unmatched or undecodable target is answered by the router's
  // defaultRoute / onBadUrl (or frameworkErrors) before any hook runs: the
  // application's own would answer `/peer` targets unguarded.
  const defaults = defaultRouterHandlers();
  if (defaults === null) {
    return "peerSurface cannot read Fastify's own defaultRoute and onBadUrl, so it cannot prove this instance answers unmatched targets after its hooks";
  }
  const version: unknown = (fastify as { version?: unknown }).version;
  if (version !== defaults.version) {
    return `peerSurface needs the application and @lamalibre/lamaste to share one Fastify: the instance runs Fastify ${String(version)}, @lamalibre/lamaste's is ${defaults.version}, so its defaultRoute and onBadUrl cannot be told from custom ones. Dedupe fastify (one version in the application's tree, e.g. npm dedupe)`;
  }
  if (
    String(built['defaultRoute']) !== defaults.defaultRoute ||
    String(built['onBadUrl']) !== defaults.onBadUrl
  ) {
    return "peerSurface refuses a custom defaultRoute or onBadUrl: they answer requests before any hook runs, so the peer surface's guard could not refuse a /peer target there";
  }
  if (input['frameworkErrors'] !== undefined && input['frameworkErrors'] !== null) {
    return "peerSurface refuses frameworkErrors: it answers undecodable targets before any hook runs, so the peer surface's guard could not refuse a /peer target there";
  }
  const config = (fastify.initialConfig ?? {}) as Record<string, unknown>;
  const configured = (config['routerOptions'] ?? {}) as Record<string, unknown>;
  return (
    // find-my-way's own defaults: case-sensitive, 100.
    routerSettingsProblem(built['caseSensitive'] ?? true, built['maxParamLength'] ?? 100) ??
    routerSettingsProblem(
      configured['caseSensitive'] ?? true,
      configured['maxParamLength'] ?? PEER_PATH_SEGMENT_MAX_LENGTH,
    ) ??
    routerSettingsProblem(
      config['caseSensitive'] ?? true,
      config['maxParamLength'] ?? PEER_PATH_SEGMENT_MAX_LENGTH,
    )
  );
}

/** What Fastify's `printRoutes()` answers for an instance with no route. */
const EMPTY_ROUTE_TREE = '(empty tree)';

const TREE_LINE_RE = /^((?:│ {3}| {4})*)(?:├── |└── )(.*)$/u;
const TREE_METHODS_RE = / \(([A-Z]+(?:, [A-Z]+)*)\)$/;

/**
 * The full paths of the routes in Fastify's `printRoutes()` tree (each line
 * a node: its depth in the indentation, its part of the path, and the
 * methods of a route ending there), or null for a line it cannot read —
 * the caller then refuses rather than guess. Exported for tests.
 */
export function routedPaths(tree: string): string[] | null {
  if (tree.trim() === EMPTY_ROUTE_TREE) return [];
  const stack: string[] = [];
  const out: string[] = [];
  for (const line of tree.split('\n')) {
    if (line.trim() === '') continue;
    const match = TREE_LINE_RE.exec(line);
    if (!match) return null;
    const depth = (match[1] ?? '').length / 4;
    if (depth > stack.length) return null;
    let text = match[2] ?? '';
    const methods = TREE_METHODS_RE.exec(text);
    if (methods) text = text.slice(0, methods.index);
    stack.length = depth;
    const fullPath = (depth > 0 ? (stack[depth - 1] ?? '') : '') + text;
    stack.push(fullPath);
    if (methods) out.push(fullPath);
  }
  return out;
}

/**
 * Answer Lamaste's `/admin/peers` calls — `GET /admin/peers` (readiness:
 * `{ protocol, consumer, outbox, inbox }`) and the events pull —
 * framework-agnostic: pass the request, send `status`, `headers` and
 * `bodyText` exactly. Caller `lamaste` only; answers signed over the body.
 */
export function createPeerAdminHandler(opts: PeerSurfaceOptions): {
  handle(request: AgentHookRequest): Promise<AgentHookResponse>;
} {
  const pull = opts.outbox
    ? createPeerOutboxHandler({ verifier: opts.verifier, outbox: opts.outbox })
    : null;
  return {
    async handle(request) {
      const pathOnly = request.url.split('?')[0] ?? '';
      if (pathOnly === AGENT_HALF_PEERS_EVENTS_PULL_PATH) {
        return pull ? pull.handle(request) : adminAnswer(404, { error: 'Not found' });
      }
      if (pathOnly !== AGENT_HALF_PEERS_PATH) return adminAnswer(404, { error: 'Not found' });
      const method = request.method.toUpperCase();
      if (method !== 'GET') return adminAnswer(405, { error: 'Readiness is read with GET' });
      const verified = await opts.verifier.verify(request.headers, method, request.url, {
        body: null,
      });
      if (!verified.ok) return adminAnswer(401, { error: verified.reason });
      if (verified.payload.caller.type !== 'lamaste') {
        return adminAnswer(403, { error: 'Only Lamaste asks' }, verified);
      }
      let outbox: Record<string, unknown> | null = null;
      if (opts.outbox) {
        try {
          outbox = { ...opts.outbox.state() };
        } catch {
          return adminAnswer(500, { error: 'The outbox failed' }, verified);
        }
      }
      return adminAnswer(
        200,
        {
          protocol: PEER_PROTOCOL_VERSION,
          consumer: opts.peers ? true : false,
          outbox,
          inbox: opts.peers?.readiness().inbox ?? false,
        },
        verified,
      );
    },
  };
}

/**
 * Register the peer surface on a Fastify instance — not encapsulated, so its
 * guard covers every `/peer` route of the instance: `fastify.register(peerSurface(opts))`.
 *
 * **Its router must read paths as the relay does:** case-sensitive, and
 * parameters up to `PEER_PATH_SEGMENT_MAX_LENGTH` (Fastify's defaults) —
 * registering it on an instance configured otherwise fails.
 *
 * **Register it before any `/peer` route.** Fastify gives a hook only to
 * the contexts created after it, so a `/peer` route registered earlier would
 * be out of the guard's reach: registering it after one fails (and when the
 * instance's routes cannot be read, it fails too). Every `/peer` route
 * registered after it must be a {@link peerRoute} — another fails its
 * registration, and so the instance's start: an unchecked route on the peer
 * surface would answer anything that reaches the agent half's loopback
 * port.
 */
export function peerSurface(opts: PeerSurfaceOptions): (fastify: FastifyInstance) => Promise<void> {
  const admin = createPeerAdminHandler(opts);
  const plugin = async (fastify: FastifyInstance): Promise<void> => {
    const mismatch = peerRouterMismatch(fastify);
    if (mismatch !== null) throw new Error(mismatch);
    const existing = routedPaths(fastify.printRoutes());
    if (existing === null) {
      throw new Error("peerSurface could not read the instance's routes; register it first");
    }
    const early = existing.filter((routePath) => isUnderAgentHalfPeer(routePath));
    if (early.length > 0) {
      throw new Error(
        `peerSurface must be registered before any /peer route (${early.join(', ')} is out of its guard)`,
      );
    }
    surfaces.set(fastify.server, opts);

    fastify.addHook('onRoute', (route) => {
      if (!isUnderAgentHalfPeer(route.url ?? '')) return;
      if ((route.config as Record<symbol, unknown> | undefined)?.[PEER_CATCH_ALL_KEY] === true) {
        return;
      }
      const token = routeTokenOf(route.config);
      if (!token) {
        throw new Error(
          `${String(route.method)} ${route.url ?? ''}: a route on the peer surface must be made with peerRoute()`,
        );
      }
      // A spread that replaced peerRoute's hooks would leave the caller
      // unverified before the body (onRequest) or the answers unsigned
      // (onSend); one of the plugin's own run first would see an
      // unverified request.
      if (!keptOwnHooks(token, route.onRequest, route.onSend)) {
        throw new Error(
          `${String(route.method)} ${route.url ?? ''}: a peer route must keep its peerRoute()'s onRequest hook first and its onSend hook (pass arrays to add your own after them)`,
        );
      }
    });

    fastify.addHook('onRequest', async (request, reply) => {
      // Refused at start too; a rewrite added some other way still never
      // routes a target the relay did not match.
      const originalUrl = (request.raw as { originalUrl?: unknown }).originalUrl;
      if (
        typeof originalUrl === 'string' &&
        originalUrl !== request.url &&
        (isUnderAgentHalfPeer(originalUrl) || isUnderAgentHalfPeer(request.url))
      ) {
        await refuseBeforeBody(request, reply, 400, { error: 'Not a path on the peer surface' });
        return;
      }
      if (!isUnderAgentHalfPeer(request.url)) return;
      // The relay refuses such a target before matching; refused here too,
      // before any route's hook, so no path the relay would not have matched
      // reaches a handler — whoever sent it to the loopback port.
      if (peerSurfacePathProblem(request.url) !== null) {
        await refuseBeforeBody(request, reply, 400, { error: 'Not a path on the peer surface' });
        return;
      }
      if (!routeTokenOf(request.routeOptions.config)) {
        await refuseBeforeBody(request, reply, 404, { error: 'Not found' });
      }
    });

    // Every `/peer` target the application has no route for is answered here
    // — 404, after the guard — so none reaches the router's defaultRoute or
    // a not-found handler, and an endpoint declared without a route is 404.
    // A route of the application's is more specific and wins; a parameter
    // too long for the router falls back here rather than to another route.
    const notFound = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      await refuseBeforeBody(request, reply, 404, { error: 'Not found' });
    };
    for (const url of [AGENT_HALF_PEER_PREFIX, `${AGENT_HALF_PEER_PREFIX}/*`]) {
      fastify.route({
        method: [...fastify.supportedMethods],
        url,
        config: { [PEER_CATCH_ALL_KEY]: true },
        handler: notFound,
      });
    }

    // Lamaste's routes take their bodies as received: the body hash is signed.
    await fastify.register(async (child: FastifyInstance) => {
      child.removeAllContentTypeParsers();
      child.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => {
        done(null, body);
      });
      const route = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
        const answer = await admin.handle({
          method: request.method,
          url: request.url,
          headers: request.headers,
          body: request.body,
        });
        await reply.code(answer.status).headers(answer.headers).send(answer.bodyText);
      };
      child.get(AGENT_HALF_PEERS_PATH, route);
      child.post(AGENT_HALF_PEERS_EVENTS_PULL_PATH, route);
    });
  };
  // Fastify's own marker (what fastify-plugin sets): register without a new
  // encapsulation context, so the guard reaches the instance's routes.
  Object.defineProperty(plugin, Symbol.for('skip-override'), { value: true });
  return plugin;
}

/**
 * A `/peer` route: verify the `peer` caller before the body is read, check
 * that this route is the endpoint the relay matched (and, with `{ scope }`,
 * that the call was made under its scope), remember the call for onward
 * calls, and sign every answer. Use as the route's options:
 * `fastify.post('/peer/people/lookup', peerRoute(handler, { scope: 'directory:read' }))`.
 */
export function peerRoute(
  handler: PeerRouteHandler,
  settings: PeerRouteSettings = {},
): PeerRouteOptions {
  const scopes: readonly string[] | null =
    settings.scope === undefined
      ? null
      : typeof settings.scope === 'string'
        ? [settings.scope]
        : [...settings.scope];
  if (
    scopes !== null &&
    (scopes.length === 0 || scopes.some((s) => typeof s !== 'string' || s === ''))
  ) {
    throw new Error('peerRoute: scope must name one or more scopes');
  }
  const token: object = Object.freeze({});
  const options: PeerRouteOptions = {
    config: { [PEER_ROUTE_CONFIG_KEY]: token },
    async onRequest(request, reply) {
      const surface = surfaces.get(request.server.server);
      if (!surface || routeTokenOf(request.routeOptions.config) !== token) {
        return refuseBeforeBody(request, reply, 500, {
          error: surface
            ? 'This hook belongs to another peer route'
            : 'peerSurface is not registered on this instance',
        });
      }
      let verified: Awaited<ReturnType<CallerAssertionVerifier['verify']>>;
      try {
        verified = await surface.verifier.verify(request.headers, request.method, request.url, {
          body: null,
        });
      } catch {
        // No configuration to verify with yet (before the first secret
        // delivery), or one for another plugin: nothing is verified, the
        // body is never read.
        return refuseBeforeBody(request, reply, 503, { error: 'Not ready to verify callers' });
      }
      if (!verified.ok) {
        return refuseBeforeBody(request, reply, 401, { error: verified.reason });
      }
      verifiedRequests.set(request, verified);
      const caller = verified.payload.caller;
      if (caller.type !== 'peer') {
        return refuseBeforeBody(request, reply, 403, {
          error: 'Only a peer caller reaches the peer surface',
        });
      }
      const registered = request.routeOptions.url ?? '';
      if (!peerEndpointAdmitsRoute(caller.endpoint, request.method, registered)) {
        return refuseBeforeBody(request, reply, 403, {
          error: 'This route is not the endpoint the relay matched the call to',
        });
      }
      if (scopes !== null && !scopes.includes(caller.scope)) {
        return refuseBeforeBody(request, reply, 403, {
          error: 'This route does not serve the scope the call was made under',
        });
      }
      admittedCallers.set(request, { caller, token });
      setPeerContext(request, { caller, hops: caller.hops });
      return undefined;
    },
    async handler(request, reply) {
      const admitted = admittedCallers.get(request);
      if (admitted?.token !== token) {
        // Only reachable when this route's onRequest did not run: never verify
        // here, after the body — refuse.
        await reply.code(500).send({ error: "peerRoute's onRequest hook did not run" });
        return reply;
      }
      return handler(request, admitted.caller, reply);
    },
    async onSend(request, reply, payload) {
      const verified = verifiedRequests.get(request);
      if (verified) void reply.header(RESPONDER_HEADER, verified.responder(reply.statusCode));
      return payload;
    },
  };
  routeTokens.set(token, { onRequest: options.onRequest, onSend: options.onSend });
  return options;
}
