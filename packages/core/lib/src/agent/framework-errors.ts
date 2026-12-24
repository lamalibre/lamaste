/**
 * Lamaste's answers to the requests Fastify's router refuses before any
 * hook runs: `agentHalfFrameworkErrors`, an agent half's `frameworkErrors`.
 *
 * ```ts
 * import { agentHalfFrameworkErrors } from '@lamalibre/lamaste/peer-surface';
 * const fastify = Fastify({ frameworkErrors: agentHalfFrameworkErrors });
 * ```
 *
 * Fastify calls `frameworkErrors` for a target that does not percent-decode
 * (`FST_ERR_BAD_URL`), for a parameter longer than the router's
 * `maxParamLength` on a route with no sibling to fall back to
 * (`FST_ERR_MAX_PARAM_LENGTH`, Fastify's `414`) and for a failed
 * asynchronous route constraint (`FST_ERR_ASYNC_CONSTRAINT`), before any
 * hook, error handler or not-found handler. Without one it writes its own answer straight to the
 * socket. That answer echoes the target and nothing logs it. This handler
 * answers instead, on every surface of the instance:
 *
 * - **A fixed body that never holds the target**: `400` for a target the
 *   router could not read or a parameter too long for it (the peer
 *   surface's own words when the raw target is `/peer`, `/peer/…` or
 *   `/peer?…`), `500` for anything else.
 * - **`Connection: close`** over HTTP/1.x, so a request with a body is
 *   never read to its end (HTTP/2 has no such header: the stream ends with
 *   the answer), and **`X-Content-Type-Options: nosniff`**.
 * - **One log line** through the request's logger, at `warn`: the method,
 *   the status, Fastify's error code and the target's length — never the
 *   target, which is whatever the caller sent.
 *
 * It only refuses: it runs none of the application's code, which is why
 * `peerRouterMismatch` accepts it — this function, by identity, and no
 * other `frameworkErrors`.
 *
 * **Turn Fastify's request logging off**: `logController: new
 * LogController({ disableRequestLogging: true })`, with `LogController`
 * from the application's own `fastify` (Fastify checks it with
 * `instanceof`). The top-level `disableRequestLogging: true` still works
 * but is deprecated since Fastify 5.12 (FSTDEP023) and goes in Fastify 6.
 * It is on by default, and when `frameworkErrors` is set Fastify writes its
 * `incoming request` line, which holds the whole URL (query included),
 * before it calls this handler. Without `frameworkErrors` it writes none for
 * these requests. This handler cannot remove that line.
 *
 * The relay never forwards such a target (`peerRequestPathProblem`, the
 * user surface's and the forwarder's path checks refuse it first), so
 * whoever meets this answer reached the agent half's loopback port
 * directly.
 */

import type {
  FastifyError,
  FastifyReply,
  FastifyRequest,
  RawServerBase,
  RawServerDefault,
  RouteGenericInterface,
} from 'fastify';

import { AGENT_HALF_PEER_PREFIX } from '../user-surface.js';

/** The answer under `/peer`: the peer surface guard's own words. */
const PEER_BAD_TARGET_BODY = JSON.stringify({ error: 'Not a path on the peer surface' });
/** The answer elsewhere to a target the router could not read. */
const BAD_TARGET_BODY = JSON.stringify({ error: 'Bad request' });
/** The answer to any other framework error. */
const FRAMEWORK_ERROR_BODY = JSON.stringify({ error: 'Internal server error' });

/** The framework errors that are the request's fault: answered `400`. */
const CLIENT_ERROR_CODES: ReadonlySet<string> = new Set([
  'FST_ERR_BAD_URL',
  'FST_ERR_MAX_PARAM_LENGTH',
]);

/** The message of the log line, fixed. */
export const FRAMEWORK_ERROR_LOG_MESSAGE = 'refused a request the router could not route';

/** The fields of the log line: never the target. */
export interface FrameworkErrorLogFields {
  readonly method: string;
  readonly statusCode: number;
  readonly code: string;
  readonly targetLength: number;
}

/**
 * Whether a raw target names the peer surface as the relay spells it:
 * `/peer`, `/peer/…` or `/peer?…`, byte for byte.
 */
function namesPeerSurface(target: string): boolean {
  return (
    target === AGENT_HALF_PEER_PREFIX ||
    target.startsWith(`${AGENT_HALF_PEER_PREFIX}/`) ||
    target.startsWith(`${AGENT_HALF_PEER_PREFIX}?`)
  );
}

/**
 * An agent half's `frameworkErrors`: fixed answers that never hold the
 * target, `Connection: close` (HTTP/1.x), `nosniff`, one log line without
 * the target. Pass this function itself (`Fastify({ frameworkErrors:
 * agentHalfFrameworkErrors })`, over HTTP, HTTPS or HTTP/2):
 * `peerRouterMismatch` accepts it by identity, and refuses a wrapper or a
 * copy.
 */
export function agentHalfFrameworkErrors<RawServer extends RawServerBase = RawServerDefault>(
  error: FastifyError,
  request: FastifyRequest<RouteGenericInterface, RawServer>,
  reply: FastifyReply<RouteGenericInterface, RawServer>,
): void {
  const raw = request.raw as { url?: unknown; method?: unknown; httpVersionMajor?: unknown };
  const target = typeof raw.url === 'string' ? raw.url : '';
  const code = typeof error.code === 'string' ? error.code : 'unknown';
  const clientError = CLIENT_ERROR_CODES.has(code);
  const statusCode = clientError ? 400 : 500;
  const body = !clientError
    ? FRAMEWORK_ERROR_BODY
    : namesPeerSurface(target)
      ? PEER_BAD_TARGET_BODY
      : BAD_TARGET_BODY;
  const fields: FrameworkErrorLogFields = {
    method: typeof raw.method === 'string' ? raw.method : '',
    statusCode,
    code,
    targetLength: target.length,
  };
  request.log.warn(fields, FRAMEWORK_ERROR_LOG_MESSAGE);
  void reply.code(statusCode);
  // HTTP/2 has no Connection header (Node refuses one); its stream ends with the answer.
  const major = typeof raw.httpVersionMajor === 'number' ? raw.httpVersionMajor : 1;
  if (major < 2) void reply.header('connection', 'close');
  void reply
    .header('x-content-type-options', 'nosniff')
    .type('application/json; charset=utf-8')
    .send(body);
}
