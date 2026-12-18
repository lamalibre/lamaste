/**
 * Proxy routes for Gatekeeper API.
 *
 * These routes forward requests from lamaste-serverd's mTLS-protected
 * /api/gatekeeper/* path to the Gatekeeper service on 127.0.0.1:9294.
 * This allows the desktop app (and web panel) to reach Gatekeeper on
 * remote servers through the existing mTLS tunnel — no additional port
 * forwarding needed.
 *
 * Admin-only (lamaste-serverd's mTLS + roleGuard protect these routes).
 *
 * Grants and groups decide who is in an agent-hosted plugin's audience
 * (slice 6): a plugin grant whose context names `roles` is an entitlement,
 * checked against the roles the plugin declares and passed on sorted
 * (`checkProxiedGrant`), and every grant or group change that went through
 * recomputes the audiences. A grant or a group membership is given to a
 * username holding the users lock (`withUsernamesForGrants`), so no
 * deletion races it: a username a removed user held and nobody holds now is
 * refused (409 `username_deleted`), and whatever a removed user who held it
 * left in Gatekeeper is cleared first (503 `gatekeeper_unavailable` when it
 * cannot be) — a reused username inherits nothing. The access log is purged
 * for one username by POST, its name in the body (never in a URL, which
 * logs keep).
 *
 * Grants and groups also decide what external members of a domain reach
 * (packages/core/docs/external-members-design.md): after every change that
 * went through, the domains are rendered (users.yml's owned groups — the
 * restricted hosts and OIDC clients that name each external member), which
 * follows whoever it narrowed (registry tokens, a device-code session). A
 * rendering that fails is answered with `warnings` and tried again within
 * seconds. A grant on an OIDC client (`resourceType: 'oidc-client'`) must
 * name a user-facing client an installed plugin declares.
 *
 * A grant on a site (`resourceType: 'site'`) must name a site a plugin owns
 * — its web surface, where a restricted one admits only the members of its
 * audience a grant names — and is audited when it is given and revoked
 * (`lib/site-grants.js`).
 */

import { recomputeAudiences } from '../../lib/audience.js';
import { scheduleNativeStandingCheck } from '../../lib/native-grants.js';
import { withUsernamesForGrants } from '../../lib/directory.js';
import { scheduleRenderRetry, syncDomainAccess } from '../../lib/domains.js';
import { checkProxiedGrant } from '../../lib/entitlements.js';
import { actorFromRequest } from '../../lib/actor.js';
import { gatekeeperRequest } from '../../lib/gatekeeper-client.js';
import { checkOidcClientGrant } from '../../lib/owned-groups.js';
import {
  auditSiteGrantChange,
  checkSiteGrant,
  siteGrantsOfPrincipal,
} from '../../lib/site-grants.js';
import { assertNoUnconfirmedWidening } from '../../lib/users-reload.js';

/** Gatekeeper's `path`, with the request's query string when it has one. */
function withQuery(path, request) {
  const qs = new URLSearchParams(request.query).toString();
  return qs ? `${path}?${qs}` : path;
}

export default async function gatekeeperProxyRoutes(fastify, _opts) {
  // All gatekeeper management routes are admin-only
  fastify.addHook('preHandler', fastify.requireRole(['admin']));

  /**
   * Forward to gatekeeper via the shared client (which reads the secret
   * from either `gatekeeper-secret.json` or the legacy plain-text file).
   * Normalises the response to the proxy's historical shape.
   */
  const proxy = async (method, gatekeeperPath, body) => {
    const result = await gatekeeperRequest(method, gatekeeperPath, body);
    if (result.ok) {
      return { statusCode: result.statusCode, data: result.data };
    }
    return {
      statusCode: result.statusCode,
      data: { error: result.error },
    };
  };

  /**
   * When Gatekeeper took a grant or group change: the plugin audiences and
   * the domains' rendering follow it — which follows whoever it narrowed —
   * all before the answer goes back. When the rendering fails, the answer
   * carries `warnings` (Gatekeeper took the change, and enforces it on its
   * own hosts; an OIDC client it no longer grants waits for a rendering)
   * and one is tried again within seconds.
   */
  const followChange = async (request, answer, touched = []) => {
    if (answer.statusCode >= 400) return answer;
    await recomputeAudiences({ logger: request.log });
    // A host grant revoked ends the native grants it admitted: the whole
    // standing check, restricted hosts' grants included (queued).
    void scheduleNativeStandingCheck({ checkHostGrant: true, logger: request.log });
    let warnings;
    try {
      warnings = (await syncDomainAccess({ logger: request.log, touched })).warnings ?? [];
    } catch (err) {
      request.log.warn({ err: err.message }, 'Rendering domain access after a grant change failed');
      scheduleRenderRetry(request.log);
      warnings = [
        ...(err.warnings ?? []),
        {
          step: 'render',
          message: `Gatekeeper took the change, but who may reach what was not fully rendered (${err.message}); the panel tries again within seconds`,
        },
      ];
    }
    // A grant that lets someone reach more, not loaded by Authelia: Gatekeeper
    // took it, but Authelia's access control does not admit it yet.
    try {
      assertNoUnconfirmedWidening(warnings);
    } catch (err) {
      return {
        statusCode: err.statusCode,
        // What Gatekeeper answered stays (the grant it made, for its audit).
        data: {
          ...(typeof answer.data === 'object' && answer.data !== null ? answer.data : {}),
          error: err.message,
          code: err.code,
          warnings,
        },
        headers: { 'retry-after': String(err.retryAfter) },
      };
    }
    if (warnings.length === 0 || typeof answer.data !== 'object' || answer.data === null) {
      return answer;
    }
    return { ...answer, data: { ...answer.data, warnings } };
  };

  /** Send a forwarded answer, with the headers it carries (a refusal's `Retry-After`). */
  const sendAnswer = (reply, { statusCode, data, headers }) => {
    if (headers) reply.headers(headers);
    return reply.code(statusCode).send(data);
  };

  /**
   * A grant or group change: forwarded, and when Gatekeeper took it, the
   * plugin audiences and the domains follow it before the answer goes back.
   */
  const proxyChange = async (request, method, gatekeeperPath, body) =>
    followChange(request, await proxy(method, gatekeeperPath, body));

  /**
   * Give something to `usernames` in Gatekeeper: forwarded holding the
   * users lock, after the usernames' checks (`withUsernamesForGrants`); a
   * refusal of those checks is the answer. The audiences follow.
   */
  const proxyGive = async (request, usernames, method, gatekeeperPath, body) => {
    let answer;
    try {
      answer = await withUsernamesForGrants(
        usernames,
        { actor: actorFromRequest(request), logger: request.log },
        () => proxy(method, gatekeeperPath, body),
      );
    } catch (err) {
      if (!Number.isInteger(err.statusCode)) throw err;
      return { statusCode: err.statusCode, data: { error: err.message, code: err.code } };
    }
    return followChange(request, answer, usernames);
  };

  // --- Groups ---

  fastify.get('/gatekeeper/groups', async (_request, reply) => {
    const { statusCode, data } = await proxy('GET', '/api/groups');
    return reply.code(statusCode).send(data);
  });

  fastify.post('/gatekeeper/groups', async (request, reply) => {
    const answer = await proxyChange(request, 'POST', '/api/groups', request.body);
    return sendAnswer(reply, answer);
  });

  fastify.get('/gatekeeper/groups/:name', async (request, reply) => {
    const { name } = request.params;
    const { statusCode, data } = await proxy('GET', `/api/groups/${encodeURIComponent(name)}`);
    return reply.code(statusCode).send(data);
  });

  fastify.patch('/gatekeeper/groups/:name', async (request, reply) => {
    const { name } = request.params;
    const answer = await proxyChange(
      request,
      'PATCH',
      `/api/groups/${encodeURIComponent(name)}`,
      request.body,
    );
    return sendAnswer(reply, answer);
  });

  fastify.delete('/gatekeeper/groups/:name', async (request, reply) => {
    const { name } = request.params;
    const answer = await proxyChange(request, 'DELETE', `/api/groups/${encodeURIComponent(name)}`);
    return sendAnswer(reply, answer);
  });

  fastify.post('/gatekeeper/groups/:name/members', async (request, reply) => {
    const { name } = request.params;
    const usernames = Array.isArray(request.body?.usernames)
      ? request.body.usernames.filter((u) => typeof u === 'string')
      : [];
    const answer = await proxyGive(
      request,
      usernames,
      'POST',
      `/api/groups/${encodeURIComponent(name)}/members`,
      request.body,
    );
    return sendAnswer(reply, answer);
  });

  fastify.delete('/gatekeeper/groups/:name/members/:username', async (request, reply) => {
    const { name, username } = request.params;
    const answer = await proxyChange(
      request,
      'DELETE',
      `/api/groups/${encodeURIComponent(name)}/members/${encodeURIComponent(username)}`,
    );
    return sendAnswer(reply, answer);
  });

  // --- Grants ---

  fastify.get('/gatekeeper/grants', async (request, reply) => {
    const { statusCode, data } = await proxy('GET', withQuery('/api/grants', request));
    return reply.code(statusCode).send(data);
  });

  // A plugin grant with `context.roles` is an entitlement: its roles must be
  // the plugin's (400 otherwise), and go on sorted, without repeats. A grant
  // on an OIDC client or a site must name one a plugin holds.
  fastify.post('/gatekeeper/grants', async (request, reply) => {
    let body;
    try {
      body = await checkSiteGrant(
        await checkOidcClientGrant(await checkProxiedGrant(request.body)),
      );
    } catch (err) {
      if (!Number.isInteger(err.statusCode)) throw err;
      return reply.code(err.statusCode).send({
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(Array.isArray(err.unknown) ? { unknown: err.unknown } : {}),
      });
    }
    const usernames =
      body?.principalType === 'user' && typeof body.principalId === 'string'
        ? [body.principalId]
        : [];
    const answer = await proxyGive(request, usernames, 'POST', '/api/grants', body);
    // Gatekeeper took it even when the answer is a 503 for Authelia: audited.
    const grant = answer.data?.grant;
    if (answer.statusCode < 400 || (answer.statusCode === 503 && grant)) {
      await auditSiteGrantChange('created', grant, {
        actor: actorFromRequest(request),
        logger: request.log,
      });
    }
    return sendAnswer(reply, answer);
  });

  fastify.get('/gatekeeper/grants/:grantId', async (request, reply) => {
    const { grantId } = request.params;
    const { statusCode, data } = await proxy('GET', `/api/grants/${encodeURIComponent(grantId)}`);
    return reply.code(statusCode).send(data);
  });

  fastify.delete('/gatekeeper/grants/:grantId', async (request, reply) => {
    const { grantId } = request.params;
    const answer = await proxyChange(
      request,
      'DELETE',
      `/api/grants/${encodeURIComponent(grantId)}`,
    );
    if (answer.statusCode < 400) {
      // Gatekeeper answers a revocation with the grant it revoked.
      await auditSiteGrantChange('revoked', answer.data?.grant, {
        actor: actorFromRequest(request),
        logger: request.log,
      });
    }
    return sendAnswer(reply, answer);
  });

  // Bulk-revoke every grant for a principal. Forwarded to gatekeeper as
  // DELETE /api/grants?principalType=...&principalId=...
  fastify.delete('/gatekeeper/grants', async (request, reply) => {
    // Gatekeeper answers with a count: the site grants it is about to take
    // are listed first, for their audit.
    const siteGrants = await siteGrantsOfPrincipal(
      request.query?.principalType,
      request.query?.principalId,
      request.log,
    );
    const { statusCode, data } = await proxyChange(
      request,
      'DELETE',
      withQuery('/api/grants', request),
    );
    if (statusCode < 400) {
      for (const grant of siteGrants) {
        await auditSiteGrantChange('revoked', grant, {
          actor: actorFromRequest(request),
          logger: request.log,
        });
      }
    }
    return reply.code(statusCode).send(data);
  });

  // --- Diagnostics / Settings / Cache ---

  fastify.get('/gatekeeper/access/check', async (request, reply) => {
    const qs = new URLSearchParams(request.query).toString();
    const { statusCode, data } = await proxy('GET', `/api/access/check?${qs}`);
    return reply.code(statusCode).send(data);
  });

  fastify.post('/gatekeeper/cache/bust', async (_request, reply) => {
    const { statusCode, data } = await proxy('POST', '/api/cache/bust');
    return reply.code(statusCode).send(data);
  });

  fastify.get('/gatekeeper/settings', async (_request, reply) => {
    const { statusCode, data } = await proxy('GET', '/api/settings');
    return reply.code(statusCode).send(data);
  });

  fastify.patch('/gatekeeper/settings', async (request, reply) => {
    const { statusCode, data } = await proxy('PATCH', '/api/settings', request.body);
    return reply.code(statusCode).send(data);
  });

  fastify.get('/gatekeeper/access-log', async (request, reply) => {
    const { statusCode, data } = await proxy('GET', withQuery('/api/access-log', request));
    return reply.code(statusCode).send(data);
  });

  // DELETE clears the whole log. One username's rows (before a time, when
  // given) are purged by POST with `{ username, before? }` in the body — a
  // username in a query string would be in every access log on the way.
  fastify.delete('/gatekeeper/access-log', async (_request, reply) => {
    const { statusCode, data } = await proxy('DELETE', '/api/access-log');
    return reply.code(statusCode).send(data);
  });

  fastify.post('/gatekeeper/access-log/purge', async (request, reply) => {
    const { statusCode, data } = await proxy('POST', '/api/access-log/purge', request.body);
    return reply.code(statusCode).send(data);
  });
}
