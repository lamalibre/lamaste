/**
 * `@lamalibre/lamaste/peer-surface`: a provider's Fastify peer surface
 * (`peerSurface`, `peerRoute`). Apart from `@lamalibre/lamaste/agent`
 * because it needs Fastify at run time — an optional peer dependency of
 * this package, required by this subpath alone.
 */

export { peerSurface, peerRoute, peerCallerOf, peerRouterMismatch } from './peer-surface.js';
export type {
  PeerSurfaceOptions,
  PeerRouteHandler,
  PeerRouteOptions,
  PeerRouteSettings,
} from './peer-surface.js';
export { agentHalfFrameworkErrors, FRAMEWORK_ERROR_LOG_MESSAGE } from './framework-errors.js';
export type { FrameworkErrorLogFields } from './framework-errors.js';
export { peerContextOf } from './peer-context.js';
export type { PeerRequestContext } from './peer-context.js';
