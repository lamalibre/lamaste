/**
 * `@lamalibre/lamaste/fastify`: the shared Fastify plugins of Lamaste's
 * services — the plugin host (`pluginHostPlugin`) and request logging
 * without personal data (`logRequestMetadata`). Apart from
 * `@lamalibre/lamaste` because their types are Fastify's: Fastify is an
 * optional peer dependency of this package, required by this subpath (and
 * by `@lamalibre/lamaste/server/fastify` and
 * `@lamalibre/lamaste/peer-surface`).
 */

export { pluginHostPlugin, invalidatePluginHostCache } from './plugin-host.js';
export type { PluginHostAuthStrategy, PluginHostOptions } from './plugin-host.js';
export { logRequestMetadata, UNMATCHED_ROUTE } from './request-log.js';
export type { RequestMetadataLogOptions } from './request-log.js';
