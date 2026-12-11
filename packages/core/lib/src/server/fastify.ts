/**
 * `@lamalibre/lamaste/server/fastify`: the relay's Fastify plugins that
 * forward to agent halves — the panel's `/api/<route>/*` admin forwarder
 * and the plugins' user surfaces. Apart from `@lamalibre/lamaste/server`
 * because their types are Fastify's: Fastify is an optional peer
 * dependency of this package, required by this subpath (and by
 * `@lamalibre/lamaste/fastify` and `@lamalibre/lamaste/peer-surface`).
 */

export {
  agentForwarderPlugin,
  createHookedForwarder,
  forwardToAgentHalf,
  userSurfacePlugin,
} from './agent-forwarder.js';
export type {
  AgentForwarderOptions,
  HookedForwarderOptions,
  UserSurfaceOptions,
} from './agent-forwarder.js';
