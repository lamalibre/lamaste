import './boot.js';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_UPLOAD_MAX_FILE_BYTES } from '@lamalibre/lamaste';
import { logRequestMetadata } from '@lamalibre/lamaste/fastify';
import { loadConfig } from './lib/config.js';
import { panelRequestLogOptions } from './lib/request-logging.js';
import mtlsMiddleware from './middleware/mtls.js';
import twofaSession from './middleware/twofa-session.js';
import roleGuard from './middleware/role-guard.js';
import errorHandler from './middleware/errors.js';
import healthRoutes from './routes/health.js';
import onboardingRoutes from './routes/onboarding/index.js';
import managementRoutes from './routes/management.js';
import pluginRouter from './routes/plugin-router.js';
import agentForwarderRoutes from './routes/agent-forwarder.js';
import userSurfaceContext from './routes/user-surface.js';
import nativeOauthContext from './routes/native-oauth.js';
import { startNativeServices } from './lib/native-grants.js';
import { startSignInEventServices } from './lib/sign-in-events.js';
import accountRoutes from './routes/account.js';
import delegatedInvitationsContext from './routes/delegated-invitations.js';
import inviteRoutes from './routes/invite.js';
import mailCallbackRoutes from './routes/mail-callback.js';
import enrollmentRoutes from './routes/enrollment.js';
import {
  userAccessAdminRoutes,
  userAccessPublicRoutes,
  userAccessProtectedRoutes,
} from './routes/user-access.js';
import userAccessSessionMiddleware from './middleware/user-access-session.js';
import { getPluginCapabilities, readPlugins } from './lib/plugins.js';
import { markInterruptedOperations } from './lib/plugin-operations.js';
import { trustLocalNginxHop } from './lib/trust-proxy.js';
import { reconcileRelayHooks } from './lib/plugin-hooks.js';
import { loadTunnelFallbacks } from './lib/request-hooks.js';
import { setPluginCapabilities } from './lib/mtls.js';
import { startChiselReconciler } from './lib/chisel-reconcile.js';
import {
  startHostedPluginHealthMonitor,
  stopHostedPluginHealthMonitor,
} from './lib/plugin-hosting.js';
import { refreshHostedPluginSettings } from './lib/plugin-settings.js';
import { startIdentityServices, stopIdentityServices } from './lib/identity-sync.js';
import { startPeerServices, stopPeerServices } from './lib/peer-runtime.js';
import { startHttpsCatchAllCheck, stopHttpsCatchAllCheck } from './lib/https-catch-all.js';
import { startRequestPrivacyCheck, stopRequestPrivacyCheck } from './lib/request-privacy-check.js';
import { syncOidcClients } from './lib/plugin-oidc.js';
import { ensureRelaySigningKey } from './lib/relay-signing.js';
import {
  reconcileSiteVhosts,
  reconcileTunnelVhosts,
  renameLegacyVhosts,
} from './lib/vhost-reconcile.js';
import { activeDomains, ensurePrimaryDomain, syncDomainAccess } from './lib/domains.js';
import { ensureBrandingBase, reconcileAuthBranding } from './lib/auth-branding.js';
import {
  writeAccountPasswordPage,
  writeAuthStockCss,
  writeInvitationsPage,
  writeInvitePage,
  writeResetPage,
  writeUnavailablePage,
} from './lib/invite-page.js';
import { recordStartupUsersReload, touchUsersFile } from './lib/authelia.js';
import { reconcileWebSurfaces } from './lib/web-surface.js';
import { startMailHealthMonitor, stopMailHealthMonitor, syncMail } from './lib/mail.js';
import { stopSubmissionListener } from './lib/mail-submission.js';
import {
  loadTicketScopeCapabilities,
  checkInstanceLiveness,
  clearRateLimitInterval,
  setTicketModuleLogger,
} from './lib/tickets.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isDev = !process.env.NODE_ENV || process.env.NODE_ENV === 'development';

async function start() {
  const config = await loadConfig();

  // Load plugin capabilities at startup so agent cert validation includes them
  try {
    const pluginCaps = await getPluginCapabilities();
    setPluginCapabilities(pluginCaps);
  } catch {
    // Plugin registry may not exist yet — ignore on first boot
  }

  // Load ticket scope capabilities so they are included in valid capabilities
  try {
    await loadTicketScopeCapabilities();
  } catch {
    // Ticket scope registry may not exist yet — ignore on first boot
  }

  const server = Fastify({
    logger: true,
    // Fastify's own request lines carry every URL with its query and the
    // client address; one metadata line per request replaces them (below).
    disableRequestLogging: true,
    // Behind the local nginx: trust exactly that one loopback hop, so
    // request.ip is the client address nginx appended to X-Forwarded-For —
    // not a value the client sent, and nothing from a non-local peer.
    trustProxy: trustLocalNginxHop,
  });

  // One metadata line per request, never a URL or a person's address
  // (lib/request-logging.js).
  logRequestMetadata(server, panelRequestLogOptions);

  // Wire ticket module to the Fastify root logger so any load-time warnings
  // (e.g. legacy tickets.json shape dropped on upgrade) reach journalctl.
  setTicketModuleLogger(server.log);

  // Bring chisel in line with persisted state: credentials for every active
  // agent, tunnel ownership, the pinned chisel binary, its unit and the
  // per-agent port grants in its authfile. Runs in the background, fails
  // closed — chisel is stopped when this cannot be done — and retries until
  // it can.
  startChiselReconciler(server.log);

  // The key relay assertions to agents' lamaste-agentd are signed with —
  // created here when missing, before Gatekeeper (which signs with it too)
  // needs it.
  await ensureRelaySigningKey(server.log);

  // --- Plugins ---
  const ipOrigin = `https://${config.ip}:9292`;
  await server.register(cors, {
    origin: config.domain ? [ipOrigin, `https://panel.${config.domain}`] : ipOrigin,
  });
  // A request's size is the panel vhosts' to limit (SITE_UPLOAD_MAX_REQUEST_MIB).
  await server.register(multipart, {
    limits: { fileSize: SITE_UPLOAD_MAX_FILE_BYTES },
  });
  await server.register(cookie);
  await server.register(websocket);
  await server.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
    allowList: ['127.0.0.1', '::1'],
  });

  // Resolve static file root for the panel client SPA
  let staticRoot;
  if (config.staticDir) {
    staticRoot = config.staticDir;
  } else if (isDev) {
    staticRoot = path.resolve(__dirname, '..', '..', 'ui', 'dist');
  } else {
    staticRoot = path.join(config.dataDir, 'server-ui', 'dist');
  }

  await server.register(fastifyStatic, {
    root: staticRoot,
    prefix: '/',
    wildcard: false,
    decorateReply: true,
  });

  // Serve docs from a separate directory (version-stamped on server, raw on dev)
  let docsRoot;
  if (isDev) {
    docsRoot = path.resolve(__dirname, '..', '..', '..', 'core', 'docs');
  } else if (config.staticDir) {
    // staticDir is <installDir>/server-ui/dist — docs live at <installDir>/docs
    docsRoot = path.join(config.staticDir, '..', '..', 'docs');
  } else {
    docsRoot = path.join(config.dataDir, 'docs');
  }
  await server.register(fastifyStatic, {
    root: docsRoot,
    prefix: '/docs/',
    wildcard: false,
    decorateReply: false,
  });

  // --- Public API routes (no mTLS) ---
  server.register(async function publicContext(app) {
    app.register(errorHandler);
    app.register(inviteRoutes, { prefix: '/api/invite' });
    app.register(enrollmentRoutes, { prefix: '/api/enroll' });
    app.register(userAccessPublicRoutes, { prefix: '/api/user-access' });
    // Google's return from the relay's mail consent, on the primary auth host
    app.register(mailCallbackRoutes);
    // A person's own account on a domain's sign-in host: forgot password,
    // change password (behind Authelia's forward auth)
    app.register(accountRoutes, { prefix: '/api/account' });
  });

  // --- Protected routes (mTLS + onboarding guard) ---
  server.register(async function protectedContext(app) {
    app.register(mtlsMiddleware);
    app.register(twofaSession);
    app.register(roleGuard);
    app.register(errorHandler);
    app.register(healthRoutes, { prefix: '/api' });
    app.register(onboardingRoutes, { prefix: '/api/onboarding' });
    app.register(managementRoutes, { prefix: '/api' });
    app.register(userAccessAdminRoutes, { prefix: '/api' });
    app.register(pluginRouter, { prefix: '/api' });
    // Last: agent-hosted plugins with an agent half, forwarded over their
    // internal tunnels. Only what no other /api route answers reaches it —
    // and never /api/<route>/app[/*], the user surface's static routes below.
    app.register(agentForwarderRoutes, { prefix: '/api' });
  });

  // --- Plugins' user surfaces: /api/<route>/app[/*] from the host bound to
  // the plugin. No mTLS, 2FA or role: only a relay assertion Gatekeeper
  // signed for the panel admits a request (routes/user-surface.js) ---
  server.register(userSurfaceContext);

  // --- The inviter's API of delegated invitations, on a domain's sign-in
  // host: Gatekeeper vouches for the session's user with an inviter's
  // assertion (routes/delegated-invitations.js) ---
  server.register(delegatedInvitationsContext);

  // --- The token broker: every domain's auth.<domain>/api/oidc/token and
  // /api/oidc/revocation, native clients answered by Lamaste, every other
  // client passed to Authelia unchanged (routes/native-oauth.js) ---
  server.register(nativeOauthContext);

  // --- User-access session-protected routes (Bearer token, no mTLS) ---
  server.register(async function userAccessContext(app) {
    app.register(userAccessSessionMiddleware);
    app.register(errorHandler);
    app.register(userAccessProtectedRoutes, { prefix: '/api/user-access' });
  });

  // --- SPA fallback ---
  server.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api')) {
      return reply.code(404).send({ error: 'Not found' });
    }
    return reply.sendFile('index.html');
  });

  // --- Start ---

  // The relay's domains: the primary recorded (with everyone as its member)
  // on the first start after onboarding or an upgrade, the vhosts an older
  // version named by subdomain renamed to their hostnames. Then the auth
  // portals and static site vhosts an older version wrote, which name the
  // client's Host header, not their own hostname, to Authelia. Before
  // listen: no tunnel or site change can arrive until the panel listens.
  if (config.onboarding.status === 'COMPLETED' && config.domain) {
    try {
      const primary = await ensurePrimaryDomain({ logger: server.log });
      await renameLegacyVhosts(server.log, primary);
      await reconcileSiteVhosts(server.log, await activeDomains());
    } catch (err) {
      server.log.error({ err: err.message }, 'Startup site vhost reconcile failed');
    }
  }

  // Who may reach what, then Authelia's OIDC clients (plugin manifests, the
  // panel's own registry client) and the client-secret store, in that
  // order: the clients' policies name users.yml's groups, which the
  // domains' rendering writes first — an upgrade's first start fills them
  // before any policy names them. users.yml is touched either way, so a
  // reload the previous run left pending (its touch cut short) is not
  // missing. Best effort, in the background: a failure is logged and the
  // identity tick tries again within a minute. Only once onboarding has
  // written Authelia's configuration.
  if (config.onboarding.status !== 'COMPLETED') recordStartupUsersReload('not-onboarded');
  if (config.onboarding.status === 'COMPLETED') {
    void (async () => {
      // The stock invitation page (what an unbranded domain's /invite/
      // serves): this release's, written only when the installed file
      // differs, so a change to the page reaches a relay at its update.
      await writeInvitePage({ logger: server.log }).catch((err) => {
        server.log.warn({ err: err.message }, 'Startup write of the invitation page failed');
      });
      // The stock inviter's page of delegated invitations, the same way.
      await writeInvitationsPage({ logger: server.log }).catch((err) => {
        server.log.warn({ err: err.message }, 'Startup write of the inviter page failed');
      });
      // The stock "not available" page of plugin sites, the same way.
      await writeUnavailablePage({ logger: server.log }).catch((err) => {
        server.log.warn({ err: err.message }, 'Startup write of the "not available" page failed');
      });
      // The stock account pages and the sign-in stylesheet, the same way.
      for (const [write, what] of [
        [writeResetPage, 'forgot-password page'],
        [writeAccountPasswordPage, 'change-password page'],
        [writeAuthStockCss, 'sign-in stylesheet'],
      ]) {
        await write({ logger: server.log }).catch((err) => {
          server.log.warn({ err: err.message }, `Startup write of the stock ${what} failed`);
        });
      }
      // First what the branded sign-in needs from Authelia — its asset
      // path, the placeholder logo and an explicit theme: the one
      // structural change the upgrade makes, one restart — so the
      // renderings below find it in place.
      await ensureBrandingBase({ logger: server.log }).catch((err) => {
        server.log.warn({ err: err.message }, 'Startup Authelia branding base failed');
      });
      await syncDomainAccess({ logger: server.log }).catch((err) => {
        server.log.warn({ err: err.message }, 'Startup domain access rendering failed');
      });
      await touchUsersFile()
        .then(({ reload }) => recordStartupUsersReload(reload))
        .catch((err) => {
          recordStartupUsersReload('failed');
          server.log.warn({ err: err.message }, 'Startup touch of users.yml failed');
        });
      await syncOidcClients(server.log).catch((err) => {
        server.log.warn({ err: err.message }, 'Startup OIDC client sync failed');
      });
      // The brands' rendered directories in line with their records (a
      // restored backup, a pin bump, a change a crash cut short).
      await reconcileAuthBranding({ logger: server.log });
      // The relay's mail (mail-design.md §5): the submission listener while
      // the relay has a transport, Authelia's notifier and reset link, the
      // portals' reset links. After the renderings, whose vhosts it
      // rewrites.
      await syncMail({ logger: server.log })
        .then(({ warnings }) => {
          if (warnings.length > 0) server.log.warn({ warnings }, 'Startup mail sync incomplete');
        })
        .catch((err) => {
          server.log.warn({ err: err.message }, 'Startup mail sync failed');
        });
    })();
  }

  await server.listen({ host: '127.0.0.1', port: 3100 });

  // --- Lifecycle hooks: operations a restart cut short, the runners of
  // approved relay hook sets (a redeploy may have reset them), fallbacks ---
  await markInterruptedOperations(server.log);
  await loadTunnelFallbacks();
  readPlugins()
    .then(({ plugins }) => reconcileRelayHooks(plugins, server.log))
    .catch((err) => server.log.error({ err: err.message }, 'Relay hook reconciliation failed'));

  // Tunnel vhosts written by an older version: agent-panel and plugin vhosts
  // do not forward relay assertions, without which lamaste-agentd refuses the
  // relay, and Gatekeeper vhosts name the client's Host header to Gatekeeper.
  // After listen: a rewritten agent-panel vhost asks this server at once.
  if (config.onboarding.status === 'COMPLETED') {
    reconcileTunnelVhosts(server.log)
      .catch((err) => {
        server.log.error({ err: err.message }, 'Startup tunnel vhost reconcile failed');
      })
      // A native client of a tunnel host signs people in only once its
      // vhost has the native guard (lib/native-apps.js): rendered into
      // Authelia now the reconcile may have installed it, not a minute
      // later.
      .then(() =>
        syncOidcClients(server.log).catch((err) => {
          server.log.warn(
            { err: err.message },
            'OIDC client sync after the tunnel reconcile failed',
          );
        }),
      )
      // Plugins' web surfaces: each approved tree served (a redeploy may
      // have reset the web root), each site's vhost in line.
      .then(() => reconcileWebSurfaces(server.log))
      // Then whether every enabled vhost logs without queries, and the
      // installer's file is there — raised to the administrators if not.
      .finally(() => startRequestPrivacyCheck(server.log));
  } else {
    startRequestPrivacyCheck(server.log);
  }

  // --- Mail: every transport checked now and every 6 hours, sending nothing
  // (mail-design.md §5.1); old delivery records and consents swept ---
  startMailHealthMonitor(server.log);

  // --- Health of hosted agent-hosted plugins (every 10s; idle without hostings) ---
  startHostedPluginHealthMonitor(server.log);
  // The monitor resumes from the persisted health, so a plugin that stayed
  // up across the restart sees no transition that would re-read its
  // settings: read them once now — one plugin after another, best effort —
  // so a change made while the panel was down is seen (and, when Lamaste
  // did not make it, reported).
  refreshHostedPluginSettings(server.log).catch((err) => {
    server.log.warn({ err: err.message }, 'Startup refresh of plugin settings failed');
  });

  // --- Users and identity: the directory reconciled with users.yml (read
  // only), the plugin audiences recomputed and sent to the agent halves that
  // are behind — now, then every minute (Gatekeeper CLI edits, users.yml
  // changed outside Lamaste, retries), with a daily full reconcile per plugin ---
  startIdentityServices(server.log);

  // --- Calls and events between app plugins: which agent halves speak the
  // peers protocol, and the peer channels to consumers (the relay dials
  // them; nothing listens) — now, then every 15s ---
  startPeerServices(server.log);

  // --- Native apps: every live grant checked against its lifetimes and its
  // person's standing, clients of deleted hosts removed, old rows pruned —
  // now, then every minute ---
  startNativeServices(server.log);
  // Native sign-ins queued for the plugins that declare they want them,
  // and delivered to their agent halves (lib/sign-in-events.js).
  await startSignInEventServices(server.log);

  // --- The port-443 catch-all create-lamaste installs: a relay without it
  // answers a hostname no site serves with another site's certificate, so
  // its absence is raised to the administrators — now, then every 10 min ---
  startHttpsCatchAllCheck(server.log);

  // --- Periodic ticket instance liveness check (every 60s) ---
  const livenessInterval = setInterval(() => {
    checkInstanceLiveness(server.log).catch((err) => {
      server.log.warn({ err }, 'Instance liveness check failed');
    });
  }, 60_000);
  livenessInterval.unref();

  // --- Graceful shutdown ---
  const shutdown = async (signal) => {
    server.log.info({ signal }, 'Received signal, shutting down gracefully');
    clearInterval(livenessInterval);
    stopIdentityServices();
    stopPeerServices();
    stopHttpsCatchAllCheck();
    stopRequestPrivacyCheck();
    stopHostedPluginHealthMonitor();
    stopMailHealthMonitor();
    await stopSubmissionListener().catch(() => {});
    clearRateLimitInterval();
    await server.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();
