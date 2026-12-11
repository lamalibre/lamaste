/**
 * Lamaste's routes under `/admin/peers` (readiness, the events pull) for a
 * provider or consumer, framework-agnostic: no Fastify here, so an agent
 * half without it uses this from `@lamalibre/lamaste/agent`. The Fastify
 * peer surface (`@lamalibre/lamaste/peer-surface`) registers it too.
 */

import {
  AGENT_HALF_PEERS_EVENTS_PULL_PATH,
  AGENT_HALF_PEERS_PATH,
  PEER_PROTOCOL_VERSION,
} from '../peers.js';
import { adminAnswer } from './admin-handlers.js';
import type { AgentHookRequest, AgentHookResponse } from './admin-handlers.js';
import type { CallerAssertionVerifier } from './app-plugins.js';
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
