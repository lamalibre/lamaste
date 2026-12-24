import { LogController, type FastifyServerOptions } from 'fastify';

/**
 * The options Gatekeeper's Fastify instance is created with — a module of
 * its own, so a test can read them without starting Gatekeeper.
 */
export function gatekeeperFastifyOptions() {
  return {
    logger: true,
    // Fastify's own request lines carry every URL (a tunnel's hostname, a
    // diagnostic query naming a user) — one metadata line per request
    // replaces them (createServer). Every caller is local (nginx, the panel): no
    // client address is logged. A `logController`, not the top-level
    // `disableRequestLogging` Fastify 5.12 deprecated (FSTDEP023).
    logController: new LogController({ disableRequestLogging: true }),
    // Forwarding headers are honoured only from loopback: the gatekeeper
    // listens on 127.0.0.1 and its callers (nginx, the panel proxy) are
    // local. Trust by address, not hop count — a hop count cannot tell a
    // proxy from a direct client spoofing X-Forwarded-*. nginx sets
    // X-Forwarded-For to `$remote_addr` on every authorization subrequest,
    // so there `request.ip` is the browser's address as nginx accepted it.
    trustProxy: '127.0.0.1',
  } satisfies FastifyServerOptions;
}
