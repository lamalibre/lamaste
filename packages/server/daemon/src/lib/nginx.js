import { execa } from 'execa';
import { access, lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  ACCESS_LOG_DIRECTIVE,
  AUTHELIA_FORCED_NAMESPACES,
  AUTH_BRANDING_FILES,
  AUTH_BRANDING_LOCALES_DIR,
  AUTH_BRANDING_THEMES,
  BACKEND_COOKIE_VARIABLE,
  DELEGATED_INVITATIONS_API_PREFIX,
  DELEGATED_INVITATIONS_PAGE_PREFIX,
  RELAY_PANEL_PORT,
  REQUEST_PATH_VARIABLE,
  SITE_UPLOAD_MAX_REQUEST_MIB,
  USER_SURFACE_MAX_RESPONSE_SECONDS,
  USER_SURFACE_RETRY_AFTER_SECONDS,
  USER_SURFACE_BODY_IDLE_SECONDS,
  isUserSurfaceRoute,
  labelUnder,
  userSurfaceApiPath,
  WEB_TREE_CONTENT_TYPES,
  autheliaIndexLanguageFilters,
  autheliaIndexMailFilters,
  AUTHELIA_FORCED_LOCALES_DIR,
  AUTH_ACCOUNT_PASSWORD_PATH,
  AUTH_RESET_PATH,
  ACCOUNT_PASSWORD_API_PATH,
  MAIL_GOOGLE_CALLBACK_PATH,
  PASSWORD_RESET_API,
  isPageLanguage,
  APPLE_APP_SITE_ASSOCIATION_PATH,
  ASSET_LINKS_PATH,
  PROTECTED_RESOURCE_METADATA_PATH,
  isNativeRedirectPath,
  nativeBearerChallenge,
  isLiteralHostname,
} from '@lamalibre/lamaste';
import {
  nativeRedirectPageHeaders,
  ACCOUNT_PASSWORD_PAGE_HEADERS,
  INVITATIONS_PAGE_HEADERS,
  INVITE_PAGE_HEADERS,
  RESET_PAGE_HEADERS,
  UNAVAILABLE_PAGE_STOCK_DIR,
  authBrandingDir,
  unavailablePageHeaders,
} from '@lamalibre/lamaste/server';
import {
  ACCOUNT_PASSWORD_DIR,
  AUTH_STOCK_DIR,
  INVITATIONS_DIR,
  INVITE_DIR,
  RESET_DIR,
} from './invite-page.js';

const SITES_AVAILABLE = '/etc/nginx/sites-available';
const SITES_ENABLED = '/etc/nginx/sites-enabled';

/**
 * The root helper that installs vhosts (create-lamaste installs it; see
 * provisioners/server/scripts/lamaste-priv). It accepts only the site names
 * the panel manages and only vhosts built from the directives these
 * generators use: nginx opens the files a configuration names as root, so a
 * free-form vhost would be a root shell for whoever controls the panel.
 */
const PRIV = '/usr/local/sbin/lamaste-priv';

/**
 * Ceiling for one nginx-related command (a `lamaste-priv` action, `nginx -t`,
 * a reload). Each takes well under a second; a hung one must fail — and roll
 * the vhost back — rather than hold up the caller, which at startup is the
 * panel before it listens.
 */
const NGINX_COMMAND_TIMEOUT_MS = 60_000;

/**
 * Run one `lamaste-priv nginx-site` action.
 *
 * @param {'write'|'backup'|'restore'|'discard-backup'|'enable'|'disable'|'remove'} action
 * @param {string} name
 * @param {string} [content] - vhost text, for `write`
 */
async function siteAction(action, name, content) {
  try {
    await execa('sudo', [PRIV, 'nginx-site', action, name], {
      timeout: NGINX_COMMAND_TIMEOUT_MS,
      ...(content === undefined ? {} : { input: content }),
    });
  } catch (err) {
    throw new Error(`nginx site ${action} failed for ${name}: ${err.stderr || err.message}`);
  }
}

/** True when `name` exists in sites-available. The directory is world-readable. */
async function siteExists(name) {
  try {
    await access(path.join(SITES_AVAILABLE, name));
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

/**
 * Install `content` as sites-available/<name>.
 */
async function writeVhostFile(name, content) {
  await siteAction('write', name, content);
}

/** Site name of the panel's domain vhost (`panel.<domain>`). */
export const PANEL_DOMAIN_VHOST = 'lamalibre-lamaste-panel-domain';

/**
 * Cleared in every location that proxies a browser's request to the panel
 * itself: a relay assertion reaches the panel only from a user-surface
 * location of a tunnel vhost, which sets it from Gatekeeper's answer — never
 * one a client sent.
 */
const PANEL_ASSERTION_CLEARED = `
        # A relay assertion comes only from Gatekeeper, on a plugin's user surface
        proxy_set_header X-Lamalibre-Relay-Assertion "";`;

/**
 * Write the panel domain vhost with mTLS and Let's Encrypt certs.
 */
export async function writePanelVhost(domain) {
  const { name, config } = renderPanelVhost(domain);
  await writeVhostFile(name, config);
  return path.join(SITES_AVAILABLE, name);
}

/**
 * Render the panel domain vhost. Pure; the startup reconcile renders it on
 * the certificate directory the installed vhost names.
 *
 * @param {string} domain
 * @param {string} [certPath] - certificate directory (default: the panel's own lineage)
 * @returns {{ name: string, fqdn: string, config: string }}
 */
export function renderPanelVhost(domain, certPath) {
  const fqdn = `panel.${domain}`;
  assertLiteralHostname(fqdn);
  let certDirClean = certPath || `/etc/letsencrypt/live/${fqdn}`;
  while (certDirClean.endsWith('/')) certDirClean = certDirClean.slice(0, -1);
  const config = `# Rate limit zone for public enrollment endpoint (5 requests/minute per IP)
limit_req_zone $binary_remote_addr zone=enroll_domain:1m rate=5r/m;

# WebSocket upgrade map — must be at http context level
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 443 ssl;
    ${ACCESS_LOG_DIRECTIVE}
    server_name ${fqdn};

    ssl_certificate ${certDirClean}/fullchain.pem;
    ssl_certificate_key ${certDirClean}/privkey.pem;

    # mTLS — same as IP-based access
    include /etc/nginx/snippets/lamalibre-lamaste-mtls.conf;

    # SSL settings
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    # Default location (mTLS required — reject if cert missing or invalid)
    location / {
        if ($ssl_client_verify != SUCCESS) {
            return 496;
        }
        proxy_pass http://127.0.0.1:3100;

        # Client cert headers — set from nginx TLS variables, never passed through from client
        proxy_set_header X-SSL-Client-Verify $ssl_client_verify;
        proxy_set_header X-SSL-Client-DN $ssl_client_s_dn;
        proxy_set_header X-SSL-Client-Serial $ssl_client_serial;

        # Strip Authelia identity headers — not trusted on mTLS vhost
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";${PANEL_ASSERTION_CLEARED}

        # Standard proxy headers
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Public API paths (no mTLS verification check)
    location /api/enroll {
        limit_req zone=enroll_domain burst=5 nodelay;
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";

        # Strip Authelia identity headers — not trusted on public endpoint
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";${PANEL_ASSERTION_CLEARED}

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Public, and for an administrator's invitations: a delegated one is
    # answered only by the sign-in host of its domain, so its \`Host\` is
    # written here, never the client's.
    location /api/invite/ {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";

        # Strip Authelia identity headers — not trusted on public endpoint
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";${PANEL_ASSERTION_CLEARED}

        proxy_set_header Host 127.0.0.1;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # User access public endpoints (no mTLS — Bearer token auth handled by panel server)
    location /api/user-access/exchange {
        limit_req zone=enroll_domain burst=5 nodelay;
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";

        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";${PANEL_ASSERTION_CLEARED}

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /api/user-access/plugins {
        limit_req zone=enroll_domain burst=5 nodelay;
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";

        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";${PANEL_ASSERTION_CLEARED}

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /api/user-access/enroll {
        limit_req zone=enroll_domain burst=5 nodelay;
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";

        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";${PANEL_ASSERTION_CLEARED}

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Site file uploads (mTLS required) — the one panel route that takes
    # large bodies: a request holds up to ${SITE_UPLOAD_MAX_REQUEST_MIB} MiB of files. Every other
    # /api request stays within nginx's 1 MiB default.
    location ~ ^/api/sites/[^/]+/files$ {
        if ($ssl_client_verify != SUCCESS) {
            return 496;
        }
        client_max_body_size ${SITE_UPLOAD_MAX_REQUEST_MIB}m;
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        # Client cert headers — set from nginx TLS variables, never passed through from client
        proxy_set_header X-SSL-Client-Verify $ssl_client_verify;
        proxy_set_header X-SSL-Client-DN $ssl_client_s_dn;
        proxy_set_header X-SSL-Client-Serial $ssl_client_serial;

        # Strip Authelia identity headers — not trusted on mTLS vhost
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";${PANEL_ASSERTION_CLEARED}

        # Standard proxy headers
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # API paths with WebSocket upgrade support (mTLS required)
    location /api {
        if ($ssl_client_verify != SUCCESS) {
            return 496;
        }
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;

        # Client cert headers — set from nginx TLS variables, never passed through from client
        proxy_set_header X-SSL-Client-Verify $ssl_client_verify;
        proxy_set_header X-SSL-Client-DN $ssl_client_s_dn;
        proxy_set_header X-SSL-Client-Serial $ssl_client_serial;

        # Strip Authelia identity headers — not trusted on mTLS vhost
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";${PANEL_ASSERTION_CLEARED}

        # Standard proxy headers
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # WebSocket: only upgrade when client requests it
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
    }
}
`;

  return { name: PANEL_DOMAIN_VHOST, fqdn, config };
}

/** The site-name prefixes of the vhosts named by a hostname (lamaste-priv checks the same). */
const APP_VHOST_PREFIX = 'lamalibre-lamaste-app-';
const AGENT_PANEL_VHOST_PREFIX = 'lamalibre-lamaste-agent-panel-';
const AUTH_VHOST_PREFIX = 'lamalibre-lamaste-auth-';

/** Site name of an app or plugin tunnel's vhost: its full hostname. */
export function appVhostName(fqdn) {
  assertLiteralHostname(fqdn);
  return `${APP_VHOST_PREFIX}${fqdn.toLowerCase()}`;
}

/** Site name of an agent panel tunnel's vhost: its full hostname. */
export function agentPanelVhostName(fqdn) {
  assertLiteralHostname(fqdn);
  return `${AGENT_PANEL_VHOST_PREFIX}${fqdn.toLowerCase()}`;
}

/**
 * Site names of tunnel vhosts before the multi-domain relay, by subdomain
 * alone (one domain): the startup reconcile renames them
 * (vhost-reconcile.js).
 */
export function legacyTunnelVhostName(type, subdomain) {
  return `${type === 'panel' ? AGENT_PANEL_VHOST_PREFIX : APP_VHOST_PREFIX}${subdomain}`;
}

/**
 * The label of tunnel hostname `fqdn` under `domain` — one label, as a
 * tunnel's is — or a refusal.
 */
function assertHostUnderDomain(fqdn, domain) {
  assertLiteralHostname(fqdn);
  assertLiteralHostname(domain);
  const label = labelUnder(fqdn, domain);
  if (label === null || label.includes('.')) {
    throw new Error(`Hostname ${fqdn} is not a subdomain of ${domain}`);
  }
  return label;
}

/**
 * A hostname written into a vhost as a literal. Where it names the vhost to
 * an authorization subrequest it must stay a literal — a `$` would make nginx
 * expand a variable there — so it is checked here, not trusted to the
 * callers' validation.
 */
function assertLiteralHostname(name) {
  if (!isLiteralHostname(name)) {
    throw new Error(`Invalid hostname for nginx vhost: ${name}`);
  }
}

/**
 * The URL an authorization subrequest asks about: the vhost's own hostname,
 * written into the configuration, and the request's path and query.
 *
 * Never `$http_host`. nginx selects the vhost from the request line when the
 * request is in absolute form (`GET https://a.example.com/x HTTP/1.1`) and
 * from `Host` otherwise, so a client can send the request line of one
 * hostname with the `Host` header of another: built from `$http_host`, the
 * subrequest asked Authelia (and Gatekeeper) about the other hostname while
 * nginx served this one. `$host` is no better — on the default server it is
 * whatever `Host` the client sent. Every vhost here listens on 443 with TLS
 * only, so the scheme is fixed too. `$request_uri` is what follows the host in
 * the request target — it starts with `/`, or with `?` for an absolute-form
 * target without a path — so it cannot change the URL's host.
 *
 * @param {string} fqdn
 */
function originalUrl(fqdn) {
  assertLiteralHostname(fqdn);
  return `https://${fqdn}$request_uri`;
}

/**
 * The URL a location asking Authelia directly (`/api/authz/auth-request`)
 * sends as `X-Original-URL`: as {@link originalUrl}, without the query.
 * Authelia logs that URL whenever it refuses a signed-in user, and the
 * relay's access-control rules decide by host and subject alone — the query
 * is the application's, never Authelia's (core `request-privacy.ts`; the
 * variable comes from the http-level file create-lamaste installs). Never
 * `$uri`: decoded, it may not even parse as a URL.
 *
 * Gatekeeper's subrequests keep {@link originalUrl}: Gatekeeper matches the
 * raw target itself and cuts the query before it asks Authelia.
 *
 * `$lamaste_request_path` is a regex `map` with a positional capture: nginx
 * stores a map's captures on the request that evaluates it, overwriting
 * that request's `$1`…`$9`. Here it is evaluated in the authorization
 * subrequest (and by the access log, after the response), never by a
 * location of the main request that reads its own captures afterwards — a
 * generator must keep it that way.
 *
 * @param {string} fqdn
 */
function autheliaOriginalUrl(fqdn) {
  assertLiteralHostname(fqdn);
  return `https://${fqdn}${REQUEST_PATH_VARIABLE}`;
}

/** Where a page without a session is sent: {@link signInLocation}. */
const SIGN_IN_LOCATION = '/internal/lamaste/sign-in';

/**
 * `error_page 401` of every page that asks for a session — a tunnel's, a
 * web-surface shell's, a protected static site's, the sign-in host's
 * change-password page and the desktop's `/api/user-access/authorize`:
 * the {@link signInLocation}. A user surface's API keeps its own JSON 401
 * (`/internal/lamaste/user-surface-401`), never a redirect.
 *
 * One redirect for all: Authelia's own answer (its `Location`) is built
 * from the URL it was asked about, which no longer carries the query
 * ({@link autheliaOriginalUrl}), and a redirect nginx writes itself
 * (`?rd=https://<fqdn>$request_uri`) cannot encode the URL — an `&` in its
 * query ended `rd`. The desktop's sign-in (`?challenge=…&nonce=…`) needs
 * the whole query back.
 */
const SIGN_IN_ON_401 = `error_page 401 = ${SIGN_IN_LOCATION};`;

/**
 * The location a request without a session is sent to by
 * {@link SIGN_IN_ON_401}: Gatekeeper's `/authz/sign-in/<domain>/<fqdn>`
 * answers with the redirect to `auth.<domain>`, `rd` the full URL — query
 * included, encoded as one parameter — built from nginx's `$request_uri`
 * (an internal redirect keeps it) on the vhost's own hostname. The domain
 * is the generator's, so Gatekeeper needs no projection; it is sent no
 * cookie, decides nothing and never asks Authelia. Gatekeeper must be up
 * for the redirect, as it must for a tunnel's authorization.
 *
 * @param {string} fqdn the vhost's hostname
 * @param {string} domain the domain whose sign-in it uses
 */
function signInLocation(fqdn, domain) {
  assertLiteralHostname(domain);
  return `
    # No session: the redirect to the domain's sign-in, back to this very
    # URL with its query (Gatekeeper builds it; Authelia never sees the query)
    location = ${SIGN_IN_LOCATION} {
        internal;
        auth_request off;

        proxy_pass http://127.0.0.1:9294/authz/sign-in/${domain}/${fqdn};
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header Cookie "";
        proxy_set_header Authorization "";
        proxy_set_header X-Original-URL ${originalUrl(fqdn)};
        proxy_set_header X-Forwarded-For $remote_addr;${AUTHZ_CLEARED_HEADERS}
        proxy_set_header Host ${fqdn};

        proxy_http_version 1.1;
    }
`;
}

/**
 * Cleared in every authorization subrequest. Each names a host, a scheme or a
 * path, and the client's values would otherwise reach Gatekeeper and
 * Authelia; neither decides by them today, and neither may.
 */
const AUTHZ_CLEARED_HEADERS = `
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header X-Forwarded-Proto "";
        proxy_set_header X-Forwarded-Uri "";
        proxy_set_header X-Forwarded-Method "";`;

/**
 * The domain's token and revocation endpoints, sent to the panel's token
 * broker (`routes/native-oauth.js`; native-apps-design.md D4) instead of
 * straight to Authelia: the broker answers native clients' requests itself
 * — their refresh tokens' chain, lifetimes and standing are Lamaste's — and
 * passes every other client's request to Authelia byte for byte. `Host` is
 * this portal's literal name (the broker answers only for an active
 * domain's portal) and `X-Forwarded-Host` is cleared; the client address
 * goes as for the invitation API. Exact matches: Authelia answers a
 * trailing slash with a redirect to these very paths.
 */
function nativeBrokerLocations(fqdn) {
  return ['token', 'revocation']
    .map(
      (endpoint) => `
    location = /api/oidc/${endpoint} {
        proxy_pass http://127.0.0.1:3100/api/native-apps/oauth/${endpoint};
        proxy_set_header Host ${fqdn};
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;${PANEL_ASSERTION_CLEARED}
        client_max_body_size 16k;
    }
`,
    )
    .join('');
}

/** Site name of the auth portal vhost of `domain` (`auth.<domain>`). */
export function authVhostName(domain) {
  assertLiteralHostname(domain);
  return `${AUTH_VHOST_PREFIX}${domain.toLowerCase()}`;
}

/** Site name of the auth portal vhost before the multi-domain relay (the primary's alone). */
export const LEGACY_AUTH_VHOST = 'lamalibre-lamaste-auth';

/**
 * Write the Authelia auth portal vhost of one of the relay's domains
 * (`primary`: the panel's; `branding`: what the vhost says of the domain's
 * brand, null for none; `language`: the domain's page language, null for
 * none — see {@link renderAuthVhost}).
 *
 * @param {string} domain
 * @param {{ primary: boolean, enabled?: boolean, branding?: AuthVhostBranding | null, language?: import('@lamalibre/lamaste').PageLanguage | null, mail?: AuthVhostMail }} opts
 */
export async function writeAuthVhost(
  domain,
  { primary, enabled = true, branding = null, language = null, mail = NO_MAIL },
) {
  const { name, config } = renderAuthVhost(domain, undefined, {
    primary,
    branding,
    language,
    mail,
  });
  await safeWriteVhost(name, config, `auth.${domain}`, { enabled });
  return path.join(SITES_AVAILABLE, name);
}

/**
 * What the auth vhost says of a domain's brand (lib/auth-branding.js
 * `authVhostInputs`): Authelia's theme for the page and whether the
 * domain serves a logo of its own. Everything else about the brand is a
 * file nginx serves when it exists.
 *
 * @typedef {{ theme: string, logo: boolean }} AuthVhostBranding
 */

/**
 * Where a domain's portal links "Reset password?" (lib/auth-branding.js
 * `authVhostInputs`; packages/core/docs/mail-design.md §5): Authelia's one
 * reset URL (`primaryResetUrl` — the primary's `/reset` while some domain
 * can send, else null) and this domain's own page (`domainResetUrl`, null
 * when the domain cannot send).
 *
 * @typedef {{ primaryResetUrl: string | null, domainResetUrl: string | null }} AuthVhostMail
 */

/** A relay that sends no mail: no reset link anywhere. */
export const NO_MAIL = Object.freeze({ primaryResetUrl: null, domainResetUrl: null });

/**
 * The brand-override locations of an auth vhost: the three routes Authelia
 * lets a file override, answered from the domain's rendered directory when
 * the file is there and by Authelia otherwise, and the generated stylesheet.
 * Same for a branded and an unbranded domain — a domain without a rendering
 * has no directory, so every request falls through.
 *
 * A domain with a page language also answers **every** locale file the
 * portal can ask for — whatever language its detection picked, a variant
 * Authelia would answer with a sibling included — with the one forced file
 * of its namespace (packages/core/docs/page-language-design.md §3). A regex
 * location, checked after the prefix locations, so it wins over the
 * `/locales/` prefix; `[.]` for the dot, as lamaste-priv refuses a
 * backslash. The locale segment is wider than Authelia's grammar on purpose:
 * a narrower one would let an odd path fall to Authelia's own language.
 * Without a forced file — a rendering of no language, served while a
 * cleared language's vhost rewrite is pending — the path's own file comes
 * next, as from the `/locales/` prefix: a branded domain keeps its brand.
 *
 * @param {string} domain
 * @param {string} fqdn
 * @param {import('@lamalibre/lamaste').PageLanguage | null} language
 */
function authBrandLocations(domain, fqdn, language) {
  const root = authBrandingDir(domain);
  const headers = `
        add_header X-Content-Type-Options nosniff;
        add_header Cache-Control "public, max-age=0, must-revalidate";`;
  const override = (matcher, fallback) => `
    location ${matcher} {
        root ${root};
        try_files $uri ${fallback};${headers}
    }`;
  const forced =
    language === null
      ? ''
      : `

    # The domain's language (page-language-design.md §3): every locale file
    # the portal can ask for is the forced file of its namespace.
    location ~ "^/${AUTH_BRANDING_LOCALES_DIR}/[^/]{1,64}/(${AUTHELIA_FORCED_NAMESPACES.join('|')})[.]json$" {
        root ${root};
        try_files /${AUTHELIA_FORCED_LOCALES_DIR}/$1.json $uri @authelia;${headers}
    }`;
  return `
    # Brand overrides (packages/core/docs/auth-branding-design.md): the
    # domain's file when it has one, else Authelia's own. The root is a link
    # to the rendering that serves, switched by rename — disable_symlinks
    # stays off. The headers apply to a file served from here alone: the
    # fallback is produced in @authelia, which adds none. The content type
    # comes from the extension, never from the bytes.${override(`= /${AUTH_BRANDING_FILES.favicon}`, '@authelia')}${override(`= /${AUTH_BRANDING_FILES.logo}`, '@authelia')}${override(`/${AUTH_BRANDING_LOCALES_DIR}/`, '@authelia')}${override(`= /${AUTH_BRANDING_FILES.css}`, '@stock_css')}${forced}

    # The stylesheet of a domain with neither brand nor language: the
    # change-password link's rules alone (mail-design.md §6.3).
    location @stock_css {
        root ${AUTH_STOCK_DIR};
        try_files /${AUTH_BRANDING_FILES.css} =404;${headers}
    }

    # Authelia's own answer for an override the domain lacks (a location
    # that sets any header inherits none of the server's).
    location @authelia {
        proxy_pass http://127.0.0.1:9091;${autheliaProxyHeaders(fqdn)}
    }
`;
}

/**
 * The headers every location proxying to Authelia sets. Authelia takes the
 * OIDC issuer and the session cookie's domain from X-Forwarded-Host /
 * -Proto: this portal's own name, never what the client sent.
 */
function autheliaProxyHeaders(fqdn) {
  return `
        proxy_set_header Host ${fqdn};
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Host ${fqdn};
        proxy_set_header X-Forwarded-Proto https;`;
}

/**
 * The rewrite of Authelia's index HTML for this domain (`ngx_http_sub_module`:
 * literal strings, matched ignoring case, `text/html` only — the module's
 * default types; `sub_filter_once off` so every occurrence is replaced).
 * Authelia renders the page once for every domain with the global theme
 * (`theme: light`, written explicitly) and `data-logooverride="true"` (its
 * asset directory always holds Lamaste's placeholder logo); the vhost makes
 * it the domain's. An unbranded domain keeps the light theme and
 * `data-logooverride="false"`: exactly the stock page, the placeholder
 * never shown. A branded domain without a logo keeps Authelia's generic
 * icon the same way.
 *
 * A domain with a page language also gets the page's `lang` and its
 * `<noscript>` sentence in that language (core
 * `autheliaIndexLanguageFilters`: printable ASCII without `$`, the Turkish
 * as character references — lamaste-priv refuses anything else in a vhost).
 * Every domain gets the mail filters (core `autheliaIndexMailFilters`,
 * packages/core/docs/mail-design.md §5, §6.3): "Reset password?" pointed
 * at the domain's own `/reset`, or switched off where the domain cannot
 * send, and a "Change password" link — and links its stylesheet: the
 * brand's colours and the rule hiding the language menu when it has them,
 * the link's rules always (the stock stylesheet for a domain with
 * neither).
 *
 * @param {AuthVhostBranding | null} branding
 * @param {import('@lamalibre/lamaste').PageLanguage | null} language
 * @param {AuthVhostMail} mail
 */
function autheliaIndexRewrite(branding, language, mail) {
  const theme = branding === null ? 'light' : branding.theme;
  const mailFilters = autheliaIndexMailFilters({
    primaryResetUrl: mail.primaryResetUrl,
    domainResetUrl: mail.domainResetUrl,
    language,
  })
    .map(
      ([from, to]) => `
        sub_filter '${from}' '${to}';`,
    )
    .join('');
  const logo = branding !== null && branding.logo;
  const languageFilters =
    language === null
      ? ''
      : `
        # The domain's language: the page's lang, its noscript sentence${autheliaIndexLanguageFilters(
          language,
        )
          .map(
            ([from, to]) => `
        sub_filter '${from}' '${to}';`,
          )
          .join('')}`;
  return `
        # The index HTML, as Authelia renders it for every domain, made this
        # domain's: its theme, its stylesheet, its logo switch. Uncompressed
        # from Authelia so the filter sees the text; text/html only (the
        # module's default).
        proxy_set_header Accept-Encoding "";
        sub_filter_once off;
        sub_filter 'data-theme="light"' 'data-theme="${theme}"';
        sub_filter 'data-logooverride="true"' 'data-logooverride="${logo ? 'true' : 'false'}"';${languageFilters}
        # The domain's mail (mail-design.md §5, §6.3): "Reset password?" to
        # its own page or nowhere, and the change-password link${mailFilters}
        sub_filter '</head>' '<link rel="stylesheet" href="/${AUTH_BRANDING_FILES.css}"></head>';`;
}

/** Refuse a language the vhost cannot say (the value is interpolated into a root-validated file). */
function assertAuthVhostLanguage(language) {
  if (language !== null && !isPageLanguage(language)) {
    throw new Error('Invalid auth vhost language: not a page language');
  }
}

/** Refuse what the vhost cannot say: anything but a known theme (the value is interpolated into a root-validated file). */
function assertAuthVhostBranding(branding) {
  if (branding === null) return;
  if (
    typeof branding !== 'object' ||
    typeof branding.theme !== 'string' ||
    !AUTH_BRANDING_THEMES.includes(branding.theme) ||
    typeof branding.logo !== 'boolean'
  ) {
    throw new Error('Invalid auth vhost branding: theme must be one of Authelia’s, logo a boolean');
  }
}

/**
 * Remove the auth portal vhost of a removed domain, then test and reload:
 * `auth.<domain>` stops being served at once.
 */
export async function removeAuthVhost(domain) {
  const name = authVhostName(domain);
  await siteAction('remove', name);

  const result = await testConfig();
  if (!result.valid) {
    throw new Error(`Nginx config test failed after removing vhost ${name}: ${result.error}`);
  }

  await reload();
}

/**
 * `add_header` lines for one of core's page header sets (the invitation
 * page's, the inviter page's): each value double-quoted — a value with a
 * `"`, `\\`, `$` or a control character is refused, nginx would read it as
 * more than a literal.
 *
 * @param {Readonly<Record<string, string>>} headers
 */
function pageHeaderLines(headers) {
  return Object.entries(headers)
    .map(([name, value]) => {
      // Printable ASCII only, and none of the characters nginx reads into.
      const literal = [...value].every((c) => c >= ' ' && c <= '~' && !'"\\$'.includes(c));
      if (!/^[A-Za-z0-9-]+$/.test(name) || !literal) {
        throw new Error(`Page header unfit for nginx: ${name}`);
      }
      return `
        add_header ${name} "${value}" always;`;
    })
    .join('');
}

/**
 * A static page of the auth portal served from the domain's rendering when
 * it has one, else the stock copy: `location <matcher>` tries the
 * rendering's file, then `@<fallback>` serves the stock one; both carry the
 * page's headers (an internal redirect to a named location keeps none of
 * the first location's).
 */
function authPageLocations(domain, matchers, file, fallback, stockDir, headers) {
  const lines = pageHeaderLines(headers);
  const blocks = matchers.map(
    (matcher) => `
    location ${matcher} {
        root ${authBrandingDir(domain)};
        try_files /${file} @${fallback};${lines}
    }`,
  );
  return `${blocks.join('')}
    location @${fallback} {
        root ${stockDir};
        try_files /index.html =404;${lines}
    }`;
}

/**
 * The inviter's API of delegated invitations on a domain's sign-in host
 * (`/api/delegated-invitations/<route>[/<id>]`): Gatekeeper
 * (`/authz/delegated-invitations/<domain>`, the portal named in the path,
 * in `X-Original-URL` and in `Host`) authenticates the session for this
 * very URL — Authelia's portal rule admits the domain's members and
 * external members — and vouches for the user to the panel with an
 * inviter's relay assertion bound to the method and the raw target. The
 * panel decides whether they may invite. Nothing of the browser's
 * credentials reaches the panel; `Host` is the portal's literal name and
 * `X-Forwarded-Host` cleared, so the panel's view of the host is never a
 * client's. JSON 401/403 for the page's script, never a redirect; a small
 * body (an address, a name, a role).
 */
function delegatedInvitationsLocations(domain, fqdn) {
  return `
    # The inviter's API of delegated invitations (delegated-invitations-design.md)
    location = /internal/lamaste/delegated-invitations-authz {
        internal;
        auth_request off;

        proxy_pass http://127.0.0.1:9294/authz/delegated-invitations/${domain};
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header X-Original-Method $request_method;
        proxy_set_header X-Original-URL ${originalUrl(fqdn)};
        proxy_set_header X-Forwarded-For $remote_addr;${AUTHZ_CLEARED_HEADERS}
        proxy_set_header Host ${fqdn};
        proxy_set_header Cookie $http_cookie;

        proxy_http_version 1.1;
    }

    location = /internal/lamaste/delegated-invitations-401 {
        internal;
        default_type application/json;
        add_header Cache-Control "no-store" always;
        add_header X-Content-Type-Options "nosniff" always;
        return 401 '{"error":"unauthenticated"}';
    }

    location = /internal/lamaste/delegated-invitations-403 {
        internal;
        default_type application/json;
        add_header Cache-Control "no-store" always;
        add_header X-Content-Type-Options "nosniff" always;
        return 403 '{"error":"forbidden"}';
    }

    location ^~ ${DELEGATED_INVITATIONS_API_PREFIX}/ {
        auth_request /internal/lamaste/delegated-invitations-authz;
        auth_request_set $relay_assertion $upstream_http_x_lamalibre_relay_assertion;

        # The inviter, vouched for by Gatekeeper to the panel for this one request
        proxy_set_header X-Lamalibre-Relay-Assertion $relay_assertion;

        # Nothing else that any part of the panel trusts
        proxy_set_header Cookie "";
        proxy_set_header Authorization "";
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";
        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";
        proxy_set_header X-Forwarded-Host "";

        proxy_set_header Host ${fqdn};
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Connection "";

        # No URI: the request target reaches the panel as the browser sent it
        proxy_pass http://127.0.0.1:${RELAY_PANEL_PORT};
        proxy_http_version 1.1;
        client_max_body_size 16k;

        error_page 401 = /internal/lamaste/delegated-invitations-401;
        error_page 403 = /internal/lamaste/delegated-invitations-403;
    }
`;
}

/**
 * What a browser request the auth host proxies to the panel never carries
 * on, but the relay assertion — for a location that sets it itself from
 * Gatekeeper's answer (a second `proxy_set_header` of one header would send
 * both values).
 */
const BROWSER_IDENTITY_CLEARED_KEEP_ASSERTION = `
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";
        proxy_set_header Authorization "";
        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";
        proxy_set_header X-Forwarded-Host "";`;

/**
 * What a browser request the auth host proxies to the panel never carries
 * on: whatever names a user or a credential (`Remote-*`, `Authorization`,
 * client-certificate headers, a relay assertion) and a client's
 * `X-Forwarded-Host`.
 */
const BROWSER_IDENTITY_CLEARED = `${BROWSER_IDENTITY_CLEARED_KEEP_ASSERTION}${PANEL_ASSERTION_CLEARED}`;

/** To the panel under the auth host's literal name `fqdn`. */
function panelProxy(fqdn) {
  return `
        proxy_set_header Host ${fqdn};
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_pass http://127.0.0.1:${RELAY_PANEL_PORT};
        proxy_http_version 1.1;`;
}

/** The prefix of the forgot-password API (`/api/account/reset/`). */
const PASSWORD_RESET_API_PREFIX = PASSWORD_RESET_API.start.slice(
  0,
  PASSWORD_RESET_API.start.lastIndexOf('/') + 1,
);

/** Refuse a reset URL the vhost cannot say: only an auth host's own `https://auth.<domain>/reset`. */
function assertAuthVhostMail(domain, mail) {
  const resetUrl = (value) =>
    value === null ||
    (typeof value === 'string' && /^https:\/\/auth\.[a-z0-9.-]{1,253}\/reset$/.test(value));
  if (
    mail === null ||
    typeof mail !== 'object' ||
    !resetUrl(mail.primaryResetUrl) ||
    !(
      mail.domainResetUrl === null ||
      mail.domainResetUrl === `https://auth.${domain}${AUTH_RESET_PATH}`
    )
  ) {
    throw new Error("Invalid auth vhost mail: reset URLs are an auth host's own /reset, or null");
  }
}

/**
 * The account locations of a domain's sign-in host
 * (packages/core/docs/mail-design.md §6.2, §6.3):
 *
 * - the forgot-password page (`/reset`, the domain's own from its
 *   rendering, else the stock one) and its API (`/api/account/reset/*`) —
 *   public, like the invitation's: `Host` this portal's literal name,
 *   `X-Forwarded-Host` and every identity header cleared, a small body;
 * - the change-password page (`/account/password`) behind Authelia's
 *   forward auth — the portal's rule wants two factors from the domain's
 *   members and external members; it redirects to the sign-in;
 * - its API (`POST /api/account/password`) behind Gatekeeper
 *   (`/authz/account/<domain>`), which asks Authelia the same about the
 *   session for that very URL and vouches for its user to the panel with
 *   a relay assertion bound to the method and target — the only thing the
 *   panel takes the user from (the panel listens on loopback, where any
 *   local process could send `Remote-User`). JSON 401/403, never a
 *   redirect; nothing of the browser's credentials reaches the panel.
 */
export function accountLocations(domain, fqdn) {
  const cleared = BROWSER_IDENTITY_CLEARED;
  const toPanel = `${panelProxy(fqdn)}
        client_max_body_size 16k;`;
  const accountPageHeaders = pageHeaderLines(ACCOUNT_PASSWORD_PAGE_HEADERS);
  return `
    # Forgot password (mail-design.md §6.2): the page, the domain's own
    # when it has a rendering, else the stock one — a link carries its
    # token in the fragment (\`/reset#<token>\`).${authPageLocations(
      domain,
      [`= ${AUTH_RESET_PATH}`],
      AUTH_BRANDING_FILES.reset,
      'reset',
      RESET_DIR,
      RESET_PAGE_HEADERS,
    )}

    # Its API — public, proxied to the panel (no mTLS)
    location ^~ ${PASSWORD_RESET_API_PREFIX} {
        proxy_set_header Cookie "";${cleared}${toPanel}
    }

    # Change password (mail-design.md §6.3): behind Authelia's forward auth
    location = /internal/lamaste/account-authz {
        internal;

        proxy_pass http://127.0.0.1:9091/api/authz/auth-request;
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header X-Original-Method $request_method;
        # This vhost's hostname, never the client's Host header
        proxy_set_header X-Original-URL ${autheliaOriginalUrl(fqdn)};
        proxy_set_header X-Forwarded-For $remote_addr;${AUTHZ_CLEARED_HEADERS}

        proxy_http_version 1.1;
        proxy_buffers 4 32k;
    }

    location = /internal/lamaste/account-401 {
        internal;
        default_type application/json;
        add_header Cache-Control "no-store" always;
        add_header X-Content-Type-Options "nosniff" always;
        return 401 '{"error":"unauthenticated"}';
    }

    location = ${AUTH_ACCOUNT_PASSWORD_PATH} {
        auth_request /internal/lamaste/account-authz;
        ${SIGN_IN_ON_401}

        root ${authBrandingDir(domain)};
        try_files /${AUTH_BRANDING_FILES.accountPassword} @account_password;${accountPageHeaders}
    }
    location @account_password {
        auth_request /internal/lamaste/account-authz;
        ${SIGN_IN_ON_401}

        root ${ACCOUNT_PASSWORD_DIR};
        try_files /index.html =404;${accountPageHeaders}
    }

    # Its API: Gatekeeper vouches for the session's user to the panel
    location = /internal/lamaste/account-api-authz {
        internal;
        auth_request off;

        proxy_pass http://127.0.0.1:9294/authz/account/${domain};
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header X-Original-Method $request_method;
        proxy_set_header X-Original-URL ${originalUrl(fqdn)};
        proxy_set_header X-Forwarded-For $remote_addr;${AUTHZ_CLEARED_HEADERS}
        proxy_set_header Host ${fqdn};
        proxy_set_header Cookie $http_cookie;

        proxy_http_version 1.1;
    }

    location = /internal/lamaste/account-403 {
        internal;
        default_type application/json;
        add_header Cache-Control "no-store" always;
        add_header X-Content-Type-Options "nosniff" always;
        return 403 '{"error":"forbidden"}';
    }

    location = ${ACCOUNT_PASSWORD_API_PATH} {
        auth_request /internal/lamaste/account-api-authz;
        auth_request_set $relay_assertion $upstream_http_x_lamalibre_relay_assertion;
        error_page 401 = /internal/lamaste/account-401;
        error_page 403 = /internal/lamaste/account-403;

        # Nothing the client sent that names a user or a credential; the
        # user as Gatekeeper vouched for them, for this one request
        proxy_set_header Cookie "";${BROWSER_IDENTITY_CLEARED_KEEP_ASSERTION}
        proxy_set_header X-Lamalibre-Relay-Assertion $relay_assertion;${toPanel}
    }
`;
}

/**
 * Google's return from the relay's mail consent (mail-design.md §3.3), on
 * the primary's sign-in host alone: proxied to the panel with this
 * portal's literal name as `Host` — the panel answers it on that host
 * only — and nothing of the browser's credentials.
 */
export function mailCallbackLocation(fqdn) {
  return `
    # Google's return from the relay's mail consent (mail-design.md §3.3)
    location = ${MAIL_GOOGLE_CALLBACK_PATH} {
        # Its query carries Google's single-use code and the consent's state
        access_log off;
        proxy_set_header Cookie "";${BROWSER_IDENTITY_CLEARED}${panelProxy(fqdn)}
        client_max_body_size 1k;
    }
`;
}

/**
 * Render the Authelia auth portal vhost of one domain. Pure; the startup
 * reconcile renders it on the certificate directory the installed vhost
 * names. Every domain's portal serves Authelia and the invitation page (the
 * domain's own from its rendering when it has a brand, else the stock one
 * from `INVITE_DIR`) and its account pages ({@link accountLocations});
 * only the primary's — the panel's domain, which the desktop's user login
 * exchanges at and Google returns the mail consent to — serves
 * `/api/user-access/authorize`, `/mail/google/callback` and declares the
 * rate limit zone (an http-level name, declared once). Every portal serves
 * the domain's brand, language and mail ({@link authBrandLocations},
 * {@link autheliaIndexRewrite}): `branding` is null for a domain without a
 * brand, `language` null for one without a page language, `mail` where the
 * portal links "Reset password?" ({@link NO_MAIL} when nothing sends).
 *
 * @param {string} domain
 * @param {string} [certPath] - certificate directory (default: the portal's own lineage)
 * @param {{ primary?: boolean, branding?: AuthVhostBranding | null, language?: import('@lamalibre/lamaste').PageLanguage | null, mail?: AuthVhostMail }} [opts]
 * @returns {{ name: string, fqdn: string, config: string }}
 */
export function renderAuthVhost(
  domain,
  certPath,
  { primary = true, branding = null, language = null, mail = NO_MAIL } = {},
) {
  assertAuthVhostBranding(branding);
  assertAuthVhostLanguage(language);
  assertAuthVhostMail(domain, mail);
  const fqdn = `auth.${domain}`;
  let certDirClean = certPath || `/etc/letsencrypt/live/${fqdn}`;
  while (certDirClean.endsWith('/')) certDirClean = certDirClean.slice(0, -1);
  const zone = primary
    ? `# Rate limit zone for user access authorize endpoint (5 requests/minute per IP)
limit_req_zone $binary_remote_addr zone=user_access_auth:1m rate=5r/m;

`
    : '';
  const userAccess = primary
    ? `
    # User access authorization — Authelia forward auth protects this endpoint
    # so Remote-User header is set by Authelia on successful authentication.
    location /internal/authelia/authz {
        internal;

        proxy_pass http://127.0.0.1:9091/api/authz/auth-request;
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header X-Original-Method $request_method;
        # This vhost's hostname, never the client's Host header
        proxy_set_header X-Original-URL ${autheliaOriginalUrl(fqdn)};
        proxy_set_header X-Forwarded-For $remote_addr;${AUTHZ_CLEARED_HEADERS}

        proxy_http_version 1.1;
        proxy_buffers 4 32k;
        proxy_next_upstream error timeout invalid_header http_500 http_502 http_503;
    }

    location /api/user-access/authorize {
        limit_req zone=user_access_auth burst=3 nodelay;

        # Clear client-supplied identity headers (Authelia re-injects on success)
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";

        auth_request /internal/authelia/authz;
        auth_request_set $user $upstream_http_remote_user;

        proxy_set_header Remote-User $user;

        proxy_pass http://127.0.0.1:3100;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;${PANEL_ASSERTION_CLEARED}

        ${SIGN_IN_ON_401}
    }
`
    : '';
  const config = `${zone}server {
    listen 443 ssl;
    ${ACCESS_LOG_DIRECTIVE}
    server_name ${fqdn};

    ssl_certificate ${certDirClean}/fullchain.pem;
    ssl_certificate_key ${certDirClean}/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    # Invitation page — the domain's own when it has a brand (its rendering
    # holds one, served through the same link as the overrides below), else
    # the stock page. A link carries its token in the fragment
    # (\`/invite#<token>\`, nothing for a log to keep); a 4.8 link's token is
    # in the path (\`/invite/<token>\`). Core's headers: the page's CSP by
    # hash, no framing, no caching.${authPageLocations(
      domain,
      ['= /invite', '/invite/'],
      AUTH_BRANDING_FILES.invite,
      'invite',
      INVITE_DIR,
      INVITE_PAGE_HEADERS,
    )}

    # The inviter's page of delegated invitations
    # (\`/invitations/<route>\`), the same way.${authPageLocations(
      domain,
      [`${DELEGATED_INVITATIONS_PAGE_PREFIX}/`],
      AUTH_BRANDING_FILES.invitations,
      'invitations',
      INVITATIONS_DIR,
      INVITATIONS_PAGE_HEADERS,
    )}

    # Invitation API — proxied to panel server (no mTLS). Host is this
    # portal's literal name and X-Forwarded-Host cleared: the panel answers
    # a delegated invitation's token only on its own domain's portal.
    location /api/invite/ {
        proxy_pass http://127.0.0.1:3100/api/invite/;
        proxy_set_header Host ${fqdn};
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;${PANEL_ASSERTION_CLEARED}
        client_max_body_size 16k;
    }
${nativeBrokerLocations(fqdn)}${delegatedInvitationsLocations(domain, fqdn)}${accountLocations(domain, fqdn)}${signInLocation(fqdn, domain)}${primary ? mailCallbackLocation(fqdn) : ''}${userAccess}${authBrandLocations(domain, fqdn, language)}
    # Default — proxy to Authelia. Authelia takes the OIDC issuer and the
    # session cookie's domain from X-Forwarded-Host / -Proto: this portal's
    # own name, never what the client sent. (A location that sets any
    # header inherits none of the server's.)
    location / {
        proxy_pass http://127.0.0.1:9091;${autheliaProxyHeaders(fqdn)}
${autheliaIndexRewrite(branding, language, mail)}
    }
}
`;

  return { name: authVhostName(domain), fqdn, config };
}

/** Site name of chisel's WebSocket vhost (`tunnel.<primary domain>`). */
export const CHISEL_TUNNEL_VHOST = 'lamalibre-lamaste-tunnel';

/**
 * Chisel's WebSocket vhost: `tunnel.<domain>` proxied to chisel on
 * 127.0.0.1:9090. Pure — written at onboarding ({@link writeTunnelVhost})
 * and brought in line at every start (vhost-reconcile.js), on the
 * certificate directory the installed file names.
 *
 * @param {string} domain the primary domain
 * @param {string} [certPath] certificate directory (default: `tunnel.<domain>`'s lineage)
 * @returns {{ name: string, fqdn: string, config: string }}
 */
export function renderChiselTunnelVhost(domain, certPath) {
  const fqdn = `tunnel.${domain}`;
  assertLiteralHostname(fqdn);
  let certDirClean = certPath || `/etc/letsencrypt/live/${fqdn}`;
  while (certDirClean.endsWith('/')) certDirClean = certDirClean.slice(0, -1);
  const config = `server {
    listen 443 ssl;
    ${ACCESS_LOG_DIRECTIVE}
    server_name ${fqdn};

    ssl_certificate ${certDirClean}/fullchain.pem;
    ssl_certificate_key ${certDirClean}/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    location / {
        proxy_pass http://127.0.0.1:9090;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        # Long timeout for WebSocket tunnel connections
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }
}
`;
  return { name: CHISEL_TUNNEL_VHOST, fqdn, config };
}

/**
 * Write the Chisel tunnel WebSocket vhost.
 */
export async function writeTunnelVhost(domain) {
  const { name, config } = renderChiselTunnelVhost(domain);
  await writeVhostFile(name, config);
  return path.join(SITES_AVAILABLE, name);
}

/**
 * The `Cookie` a tunnel or agent backend receives: the browser's cookies
 * without Authelia's session cookie. Authelia scopes that cookie to the base
 * domain, so the browser sends it to every tunnel host; a backend that got
 * it — any application on any agent, or whatever holds a tunnel port on the
 * relay — could replay it as the visitor on every authenticated host and
 * every plugin's user surface. `$lamaste_backend_cookie` is defined by the
 * http-level map create-lamaste installs (core `renderBackendCookieMap`,
 * `/etc/nginx/conf.d/lamalibre-lamaste-backend-cookie.conf`): every
 * `authelia_session` pair removed, or no `Cookie` at all when one could not
 * be. A vhost written before the map exists fails `nginx -t` and is rolled
 * back — never served with the cookie.
 */
const BACKEND_COOKIE_HEADER = `
        # Never Authelia's session cookie: the browser's other cookies only
        proxy_set_header Cookie ${BACKEND_COOKIE_VARIABLE};`;

/**
 * Request headers every tunnel location sends upstream.
 *
 * They are declared inside each `location`, not at server level: nginx
 * inherits `proxy_set_header` from the enclosing level only when a level
 * declares none of its own, and every tunnel location declares some — so
 * server-level headers never reached the app (it saw `Host: 127.0.0.1:<port>`).
 *
 * The client-certificate headers are cleared. The panel trusts
 * `X-SSL-Client-*` from nginx as proof of an mTLS client certificate; a
 * tunnel vhost must never pass client-supplied values through, whatever
 * listens on its port. Authelia's session cookie never reaches the backend
 * ({@link BACKEND_COOKIE_HEADER}).
 */
const TUNNEL_PROXY_HEADERS = `
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Never forward client-supplied certificate headers (see above)
        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";
${BACKEND_COOKIE_HEADER}

        # WebSocket support
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";`;

/**
 * Render the per-tunnel `client_max_body_size` directive. Without it nginx
 * applies its built-in 1 MiB limit, which rejects ordinary uploads with 413.
 * Validated here as well as in the tunnel workflow because the value is
 * interpolated into nginx configuration.
 *
 * @param {number | undefined} maxBodySizeMb
 * @returns {string} a directive line, or '' when no limit was given
 */
function bodySizeDirective(maxBodySizeMb) {
  if (maxBodySizeMb === undefined) return '';
  assertBodySizeMb(maxBodySizeMb);
  return `\n    client_max_body_size ${maxBodySizeMb}m;\n`;
}

/** A body limit in MiB, as the tunnel workflow allows it — interpolated into nginx configuration. */
function assertBodySizeMb(maxBodySizeMb) {
  if (!Number.isInteger(maxBodySizeMb) || maxBodySizeMb < 1 || maxBodySizeMb > 10240) {
    throw new Error(`Invalid maxBodySizeMb for nginx vhost: ${maxBodySizeMb}`);
  }
}

/**
 * Request headers a user-surface location sends the panel. The panel's
 * user-surface context trusts nothing but the relay assertion — but the
 * panel serves other contexts on the same listener, so everything a browser
 * could send that any of them trusts is cleared: no user request can pass
 * for a client-certificate holder (`X-SSL-Client-*`), an Authelia user
 * (`Remote-*`), a desktop session (`Authorization`) or an administrator's
 * 2FA session (`Cookie`), nor name another host to the panel
 * (`X-Forwarded-Host`). `X-Forwarded-For` is the client's address alone:
 * the panel trusts one loopback hop (`trust-proxy.js`), so that is its
 * `request.ip` — what the user surface's rate limit keys on. `Connection`
 * cleared: the panel keeps the upstream connection alive (HTTP/1.1), and
 * the user surface carries no WebSocket.
 */
const USER_SURFACE_PROXY_HEADERS = `
        # Nothing else that any part of the panel trusts
        proxy_set_header Cookie "";
        proxy_set_header Authorization "";
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";
        proxy_set_header X-SSL-Client-Verify "";
        proxy_set_header X-SSL-Client-DN "";
        proxy_set_header X-SSL-Client-Serial "";
        proxy_set_header X-Forwarded-Host "";

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";`;

/**
 * The body limit of an internal location that never reads the request
 * body: a Gatekeeper subrequest (`proxy_pass_request_body off`) and the
 * places a refused request is redirected to (`error_page`). nginx checks
 * `client_max_body_size` against the client's `Content-Length` in every
 * location a request enters — a subrequest and an internal redirect
 * included, which keep the main request's headers — so without this line
 * such a location keeps the limit of the server block (nginx's own 1 MiB
 * where it sets none): Gatekeeper's check of a larger upload failed with
 * 413, which `auth_request` answers as 500, and a refusal turned into 413.
 * `0` (no check) is exact here: the location that serves the request has
 * already applied its own limit before any of these is entered, and none
 * of them reads a byte of the body.
 */
const BODY_NOT_READ = `
        # Never reads the body: the location serving the request owns the limit
        client_max_body_size 0;`;

/**
 * The body of a tunnel vhost's Gatekeeper subrequest location,
 * `/authz/<check>/<fqdn>`: the tunnel is named in the path, in
 * `X-Original-URL` and in `Host` — never by the client's `Host` header (see
 * {@link originalUrl}) — and the session cookie is passed on. The body is
 * never passed, and never limited here ({@link BODY_NOT_READ}).
 *
 * @param {'tunnel'|'user-surface'|'user-surface-shell'} check
 * @param {string} fqdn
 * @returns {string}
 */
function gatekeeperSubrequest(check, fqdn) {
  return `internal;
        # A subrequest is never authorized itself (a host may authorize at server level)
        auth_request off;${BODY_NOT_READ}

        proxy_pass http://127.0.0.1:9294/authz/${check}/${fqdn};
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header X-Original-Method $request_method;
        proxy_set_header X-Original-URL ${originalUrl(fqdn)};
        proxy_set_header X-Forwarded-For $remote_addr;${AUTHZ_CLEARED_HEADERS}
        proxy_set_header Host ${fqdn};
        proxy_set_header Cookie $http_cookie;

        proxy_http_version 1.1;`;
}

/**
 * The user-surface locations of a tunnel vhost — `/api/<route>/app` and
 * everything under it for each plugin it serves (`opts.userSurface`), and
 * the two internal locations they share:
 *
 * - `/internal/lamaste/user-surface-authz` asks Gatekeeper
 *   (`/authz/user-surface/<fqdn>`, the tunnel named in the path and in
 *   `X-Original-URL` and `Host`, as for the tunnel's own subrequest).
 *   Gatekeeper authenticates the Authelia session — and, on a restricted
 *   tunnel, checks its grant — then vouches for the user to the panel with
 *   a relay assertion bound to the method and the raw request target. Never
 *   cached: an assertion is single use.
 * - `/internal/lamaste/user-surface-401` answers a request without a
 *   session with Gatekeeper's JSON 401 — an application's request is never
 *   redirected to the login page.
 * - `/internal/lamaste/user-surface-403` answers a refused request with its
 *   refusal as JSON: under `auth_request` nginx keeps only the subrequest's
 *   status and headers, never its body, so Gatekeeper names the refusal in
 *   `X-Lamalibre-Refusal` and the location answers `not_a_member` for that
 *   value and `forbidden` for anything else.
 *
 * Each route's locations pass the assertion, and nothing else of the
 * browser's credentials ({@link USER_SURFACE_PROXY_HEADERS}), to the panel
 * with `proxy_pass` naming no URI: the panel receives the request target
 * exactly as the browser sent it — the target the assertion is bound to.
 * The body limit is the plugin's (`agent.maxBodySizeMb`, `agentHalfMaxBodyMb`),
 * and the internal locations a request may enter on its way check none
 * ({@link BODY_NOT_READ}). The request is not buffered
 * (`proxy_request_buffering off`): Gatekeeper signs the assertion when the
 * headers arrive (`auth_request` runs before the body is read, and passes
 * none), and the panel checks it as soon as nginx passes the headers on —
 * so an upload slower than the assertion's 65 s life is not refused for it,
 * as it was while nginx waited for the whole body first. nginx still applies
 * the limit: a `Content-Length` over it is 413 before anything is sent on,
 * and a chunked body that grows past it is cut off; the panel's forwarder
 * counts the body against the same limit (`maxBodyBytes`) too. A bound route
 * not served for now is answered here, 503 with `Retry-After`
 * (`USER_SURFACE_RETRY_AFTER_SECONDS`, as the panel's 503s). The timeouts are
 * the longest a user-surface response lives (`USER_SURFACE_MAX_RESPONSE_SECONDS`,
 * one hour — the panel ends one still open then, and ends it at once when
 * its user loses access), long enough for server-sent events, which the
 * panel streams unbuffered.
 *
 * A refused bearer token is answered `401` with `WWW-Authenticate: Bearer
 * error="invalid_token"`; on a host with a served native client (`native`)
 * the header also names the host's Protected Resource Metadata
 * (`resource_metadata`, RFC 9728 §5.1), so an app holding only a stale
 * token finds its way back to the host's client and sign-in. A host
 * without one renders exactly as before.
 *
 * @param {string} fqdn
 * @param {ReadonlyArray<{ route: string, maxBodySizeMb: number }>} userSurface
 * @param {object | null} [native] the host's served native clients ({@link nativeAppLocations})
 * @returns {string}
 */
function userSurfaceLocations(fqdn, userSurface, native = null) {
  if (userSurface.length === 0) return '';
  for (const { route } of userSurface) {
    if (!isUserSurfaceRoute(route)) {
      throw new Error(`Invalid user-surface route for nginx vhost: ${route}`);
    }
  }
  const unserved = userSurface.filter((r) => r.served === false);
  const served = userSurface.filter((r) => r.served !== false);
  const withheld = unserved.map(({ route }) => {
    const apiPath = userSurfaceApiPath(route);
    const block = `{${BODY_NOT_READ}
        default_type application/json;
        add_header Cache-Control "no-store" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Retry-After "${USER_SURFACE_RETRY_AFTER_SECONDS}" always;
        return 503 '{"error":"The plugin is not available right now"}';
    }`;
    return `
    # Bound, not served now: answered here, never by the host's backend
    location = ${apiPath} ${block}

    location ^~ ${apiPath}/ ${block}
`;
  });
  if (served.length === 0) return withheld.join('');
  const routes = served.map(({ route, maxBodySizeMb }) => {
    assertBodySizeMb(maxBodySizeMb);
    const block = `{
        auth_request /internal/lamaste/user-surface-authz;
        auth_request_set $relay_assertion $upstream_http_x_lamalibre_relay_assertion;
        auth_request_set $user_surface_refusal $upstream_http_x_lamalibre_refusal;

        # The user, vouched for by Gatekeeper to the panel for this one request
        proxy_set_header X-Lamalibre-Relay-Assertion $relay_assertion;
${USER_SURFACE_PROXY_HEADERS}

        # No URI: the request target reaches the panel as the browser sent it
        proxy_pass http://127.0.0.1:${RELAY_PANEL_PORT};
        proxy_http_version 1.1;

        client_max_body_size ${maxBodySizeMb}m;
        # The request reaches the panel as it arrives, its body streamed:
        # the panel checks Gatekeeper's assertion when the headers come, so
        # an upload slower than the assertion lives is never refused for it
        proxy_request_buffering off;
        # A client silent this long between two reads of its body gets 408:
        # a stalled upload holds no connection to the panel
        client_body_timeout ${USER_SURFACE_BODY_IDLE_SECONDS}s;
        # No response lives longer (the panel ends one then)
        proxy_read_timeout ${USER_SURFACE_MAX_RESPONSE_SECONDS}s;
        proxy_send_timeout ${USER_SURFACE_MAX_RESPONSE_SECONDS}s;

        # No session: a JSON 401, never a redirect; refused: the refusal as JSON
        error_page 401 = /internal/lamaste/user-surface-401;
        error_page 403 = /internal/lamaste/user-surface-403;
    }`;
    const apiPath = userSurfaceApiPath(route);
    return `
    # The user surface of plugin "${route}"
    location = ${apiPath} ${block}

    location ^~ ${apiPath}/ ${block}
`;
  });
  return `
    # The user surface of agent-hosted plugins on this host: Gatekeeper
    # vouches for the session's user to the panel, for one request each.
    location = /internal/lamaste/user-surface-authz {
        ${gatekeeperSubrequest('user-surface', fqdn)}
    }

    location = /internal/lamaste/user-surface-403 {
        internal;${BODY_NOT_READ}
        default_type application/json;
        add_header Cache-Control "no-store" always;
        add_header X-Content-Type-Options "nosniff" always;
        if ($user_surface_refusal = not_a_member) {
            return 403 '{"error":"not_a_member"}';
        }
        return 403 '{"error":"forbidden"}';
    }

    location = /internal/lamaste/user-surface-invalid-token {
        internal;${BODY_NOT_READ}
        default_type application/json;
        add_header Cache-Control "no-store" always;
        add_header X-Content-Type-Options "nosniff" always;
        ${bearerChallengeLine(bearerChallenge(fqdn, native))}
        return 401 '{"error":"invalid_token"}';
    }

    location = /internal/lamaste/user-surface-401 {
        internal;
        auth_request off;${BODY_NOT_READ}
        # A native app's bearer token Gatekeeper refused: the app refreshes it
        if ($user_surface_refusal = invalid_token) {
            rewrite ^ /internal/lamaste/user-surface-invalid-token last;
        }

        proxy_pass http://127.0.0.1:9294/authz/user-surface-unauthenticated;
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Cookie "";
        proxy_set_header Authorization "";
        # Gatekeeper's rate limit counts the client nginx saw, never one a client named
        proxy_set_header X-Forwarded-For $remote_addr;

        proxy_http_version 1.1;
    }
${routes.join('')}${withheld.join('')}`;
}

/**
 * The `WWW-Authenticate` value of a refused bearer token on host `fqdn`:
 * core `nativeBearerChallenge` — the panel's own `401 invalid_token` uses
 * the same renderer — naming the host's metadata only on a host with a
 * served native client. Written inside single quotes in the vhost: the
 * hostname is checked here as a literal hostname (letters, digits, `-` and
 * `.` only), so the value holds no quote, backslash, `$`, `;`, brace or
 * whitespace nginx would read.
 *
 * @param {string} fqdn
 * @param {object | null | undefined} native
 * @returns {string}
 */
function bearerChallenge(fqdn, native) {
  if (!native) return nativeBearerChallenge(null);
  assertLiteralHostname(fqdn);
  return nativeBearerChallenge(fqdn);
}

/** The line of a vhost that answers a refused bearer token, for `challenge`. */
const bearerChallengeLine = (challenge) => `add_header WWW-Authenticate '${challenge}' always;`;

/**
 * The host whose **installed** vhost answers a refused bearer token with the
 * challenge naming its Protected Resource Metadata, or null: the panel's own
 * `401 invalid_token` follows the vhost nginx serves, never the files or
 * clients on disk, so it names the metadata exactly when nginx routes
 * `/.well-known/oauth-protected-resource` to the document — not while the
 * rewrite that adds it failed or is held, nor after one that removed it.
 * Both the decision and the value are read from the line
 * {@link bearerChallenge} wrote, rendered by the same core function.
 *
 * @param {{ kind: 'site' | 'tunnel', id: string, fqdn: string }} host
 * @param {(name: string) => Promise<string | null>} [read]
 * @returns {Promise<string | null>}
 */
export async function installedNativeChallengeHost(host, read = readInstalledVhost) {
  if (!isLiteralHostname(host.fqdn)) return null;
  const fqdn = host.fqdn.toLowerCase();
  const name = host.kind === 'site' ? `lamalibre-lamaste-site-${host.id}` : appVhostName(fqdn);
  const installed = await read(name);
  if (installed === null) return null;
  return installed.includes(bearerChallengeLine(nativeBearerChallenge(fqdn))) ? fqdn : null;
}

/**
 * The locations a host with a served native client carries
 * (native-apps-design.md D6), before any authorization: the host's
 * Protected Resource Metadata (RFC 9728) — `/.well-known/oauth-protected-resource`,
 * the host's resource, its domain's sign-in and its served clients of
 * either kind, so an app finds its client from the host's address alone —
 * and, for a served mobile client, the app
 * association files — `/.well-known/apple-app-site-association`,
 * `/.well-known/assetlinks.json`, each only when the client declares that
 * platform — and the client's redirect paths, which the operating system
 * hands to the app; a browser that reaches one gets Lamaste's static page
 * (no script). The files are the panel's (`lib/native-files.js`, under
 * `dir`). A redirect path is kept out of the access log: its query holds
 * an authorization code.
 *
 * @param {{ dir: string, redirectPaths: readonly string[], appleAppSiteAssociation: boolean, assetLinks: boolean } | null | undefined} native
 * @param {string} domain the host's domain (the page's headers name its sign-in host)
 * @returns {string}
 */
export function nativeAppLocations(native, domain) {
  if (!native) return '';
  if (!path.isAbsolute(native.dir) || !/^\/var\/www\/lamaste\/[A-Za-z0-9/._-]+$/.test(native.dir)) {
    throw new Error(`Invalid native files directory for nginx vhost: ${native.dir}`);
  }
  if (/(^|\/)\.\.?(\/|$)/.test(native.dir)) {
    throw new Error(`Invalid native files directory for nginx vhost: ${native.dir}`);
  }
  const file = (location, name, type) => `
    location = ${location} {
        auth_request off;
        alias ${native.dir}/${name};
        default_type ${type};
        add_header Cache-Control "max-age=300" always;
        add_header X-Content-Type-Options "nosniff" always;
    }
`;
  let out = `
    # A native app's sign-in on this host (native-apps-design.md D6)`;
  out += file(
    PROTECTED_RESOURCE_METADATA_PATH,
    NATIVE_FILES.protectedResourceMetadata,
    'application/json',
  );
  if (native.appleAppSiteAssociation) {
    out += file(
      APPLE_APP_SITE_ASSOCIATION_PATH,
      NATIVE_FILES.appleAppSiteAssociation,
      'application/json',
    );
  }
  if (native.assetLinks) {
    out += file(ASSET_LINKS_PATH, NATIVE_FILES.assetLinks, 'application/json');
  }
  const headers = pageHeaderLines(nativeRedirectPageHeaders(domain));
  for (const redirectPath of native.redirectPaths) {
    if (!isNativeRedirectPath(redirectPath)) {
      throw new Error(`Invalid native redirect path for nginx vhost: ${redirectPath}`);
    }
    out += `
    location = ${redirectPath} {
        auth_request off;
        # The query holds an authorization code: never in a log
        access_log off;
        if ($request_method !~ ^(GET|HEAD)$) {
            return 405;
        }
        alias ${native.dir}/${NATIVE_FILES.redirectPage};
        default_type text/html;${headers}
    }
`;
  }
  return out;
}

/** The files of a native client's host, in its directory (`lib/native-files.js`). */
export const NATIVE_FILES = Object.freeze({
  protectedResourceMetadata: 'oauth-protected-resource.json',
  appleAppSiteAssociation: 'apple-app-site-association',
  assetLinks: 'assetlinks.json',
  redirectPage: 'redirect.html',
});

/**
 * What the backend location of a host with a native client carries
 * (native-apps-design.md R2, security review M1 and L3): a native app's
 * bearer token never reaches the backend, and the backend cannot ask the
 * browser for credentials of its own (`WWW-Authenticate`) — a cached Basic
 * login would ride every later request to the host, the user surface's
 * included.
 */
const NATIVE_BACKEND_GUARD = `

        # A native app's bearer token is the relay's alone, and the backend
        # asks no browser for credentials of its own
        proxy_set_header Authorization "";
        proxy_hide_header WWW-Authenticate;`;

/**
 * Whether an installed vhost keeps a native app's bearer token from its
 * backend ({@link NATIVE_BACKEND_GUARD}): what Authelia waits for before it
 * signs anyone in with a native client of a tunnel host
 * (`native-apps.js` `planNativeClients`).
 *
 * @param {string} config
 * @returns {boolean}
 */
export function hasNativeBackendGuard(config) {
  return config.includes(NATIVE_BACKEND_GUARD);
}

/**
 * Write a public vhost — no authentication, direct proxy.
 * Used for tunnels with accessMode='public'.
 */
export async function writePublicVhost(
  fqdn,
  domain,
  port,
  certPath,
  { pathPrefix, maxBodySizeMb, userSurface, nativeGuard = false, enabled = true } = {},
) {
  const { name, config } = renderPublicVhost(fqdn, domain, port, certPath, {
    pathPrefix,
    maxBodySizeMb,
    userSurface,
    nativeGuard,
  });
  return safeWriteVhost(name, config, fqdn, { enabled });
}

function renderPublicVhost(
  fqdn,
  domain,
  port,
  certPath,
  { pathPrefix, maxBodySizeMb, userSurface, nativeGuard = false } = {},
) {
  if (pathPrefix && !/^[a-z0-9][a-z0-9._-]*$/.test(pathPrefix)) {
    throw new Error(`Invalid pathPrefix for nginx vhost: ${pathPrefix}`);
  }
  // A public host has no signed-in user for Gatekeeper to vouch for.
  if (userSurface && userSurface.length > 0) {
    throw new Error("A public tunnel vhost cannot serve a plugin's user surface");
  }

  assertHostUnderDomain(fqdn, domain);
  const certDir = certPath || `/etc/letsencrypt/live/${fqdn}`;
  let certDirClean = certDir;
  while (certDirClean.endsWith('/')) certDirClean = certDirClean.slice(0, -1);

  const config = `server {
    listen 443 ssl;
    ${ACCESS_LOG_DIRECTIVE}
    server_name ${fqdn};

    ssl_certificate ${certDirClean}/fullchain.pem;
    ssl_certificate_key ${certDirClean}/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;
${bodySizeDirective(maxBodySizeMb)}
    location / {
        # A public tunnel has no authenticated user: clear identity headers
        # an app might trust from an authenticated vhost.
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";

        # Nor a relay assertion: only Gatekeeper's, set on an authenticated
        # vhost, may reach a backend (lamaste-agentd serves plugin routes)
        proxy_set_header X-Lamalibre-Relay-Assertion "";
${TUNNEL_PROXY_HEADERS}${nativeGuard ? NATIVE_BACKEND_GUARD : ''}

        ${pathPrefix ? `rewrite ^/?(.*)$ /${pathPrefix}/$1 break;\n        ` : ''}proxy_pass http://127.0.0.1:${port};
        proxy_http_version 1.1;

        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }
}
`;

  return { name: appVhostName(fqdn), fqdn, config };
}

/**
 * Write the vhost of an `authenticated` or `restricted` tunnel — one and
 * the same: nginx asks Gatekeeper about every request, and Gatekeeper
 * decides by the tunnel's access mode in tunnels.json (any member of the
 * domain, or only those with a grant) and serves its refusal pages inline.
 */
export async function writeGatekeeperVhost(
  fqdn,
  domain,
  port,
  certPath,
  {
    pathPrefix,
    maxBodySizeMb,
    userSurface,
    native = null,
    nativeGuard = false,
    enabled = true,
  } = {},
) {
  const { name, config } = renderGatekeeperTunnelVhost(fqdn, domain, port, certPath, {
    pathPrefix,
    maxBodySizeMb,
    userSurface,
    native,
    nativeGuard,
  });
  return safeWriteVhost(name, config, fqdn, { enabled });
}

function renderGatekeeperTunnelVhost(
  fqdn,
  domain,
  port,
  certPath,
  { pathPrefix, maxBodySizeMb, userSurface, native, nativeGuard },
) {
  if (pathPrefix && !/^[a-z0-9][a-z0-9._-]*$/.test(pathPrefix)) {
    throw new Error(`Invalid pathPrefix for nginx vhost: ${pathPrefix}`);
  }

  assertHostUnderDomain(fqdn, domain);
  const certDir = certPath || `/etc/letsencrypt/live/${fqdn}`;
  let certDirClean = certDir;
  while (certDirClean.endsWith('/')) certDirClean = certDirClean.slice(0, -1);

  const config = buildGatekeeperVhost(fqdn, certDirClean, port, domain, {
    pathPrefix,
    maxBodySizeMb,
    userSurface,
    native,
    nativeGuard,
  });

  return { name: appVhostName(fqdn), fqdn, config };
}

/**
 * Render the vhost of an app or plugin tunnel — what the tunnel workflows
 * write for `accessMode`. Pure; used to compare an installed vhost with what
 * the generators produce today (see vhost-reconcile.js).
 *
 * @param {'public'|'authenticated'|'restricted'} accessMode
 * @param {string} fqdn the tunnel's hostname
 * @param {string} domain the base domain it is under (its sign-in, `auth.<domain>`)
 * @param {number} port
 * @param {string} [certPath]
 * @param {{ pathPrefix?: string, maxBodySizeMb?: number, userSurface?: ReadonlyArray<{ route: string, maxBodySizeMb: number, served?: boolean }>, native?: object | null, nativeGuard?: boolean }} [opts]
 *   `userSurface`: the plugins' user surfaces bound to the vhost (not on a public vhost) —
 *   a route with `served: false` is answered 503 by nginx; `native`: the host's
 *   served native client ({@link nativeAppLocations}); `nativeGuard`: a native
 *   client — served or not — is registered for the host ({@link NATIVE_BACKEND_GUARD})
 * @returns {{ name: string, fqdn: string, config: string }}
 */
export function renderTunnelVhost(accessMode, fqdn, domain, port, certPath, opts = {}) {
  const { pathPrefix, maxBodySizeMb, userSurface, native, nativeGuard } = opts;
  if (accessMode === 'public') {
    // A public host serves no native client (its client is not served —
    // native-apps.js `host_public`): only the guard.
    return renderPublicVhost(fqdn, domain, port, certPath, {
      pathPrefix,
      maxBodySizeMb,
      userSurface,
      nativeGuard: Boolean(nativeGuard || native),
    });
  }
  return renderGatekeeperTunnelVhost(fqdn, domain, port, certPath, {
    pathPrefix,
    maxBodySizeMb,
    userSurface,
    native,
    nativeGuard,
  });
}

/**
 * Build a Gatekeeper-backed nginx vhost config string.
 * Both 'authenticated' and 'restricted' modes use this — the difference
 * is handled server-side by Gatekeeper based on the tunnel's accessMode.
 * Gatekeeper's 403 body is served inline: a restricted tunnel's access
 * request, or the refusal page of a user who is no member of the domain.
 *
 * The subrequest names the tunnel in its path, `/authz/tunnel/<fqdn>`,
 * written here as the agent-panel vhost writes its agent's label, and
 * `X-Original-URL` and `Host` carry the same hostname (see
 * {@link originalUrl}). Vhosts before 4.3 called `/authz/check` with both
 * built from the client's `Host`, so an Authelia user allowed on one tunnel
 * reached any other — the request line named the tunnel nginx served, `Host`
 * the one Gatekeeper authorized. Gatekeeper now refuses `/authz/check`: a
 * vhost the panel has not rewritten closes its tunnel instead of opening it.
 * The login redirect names this vhost for the same reason.
 *
 * The backend gets Gatekeeper's relay assertion on a plugin tunnel, and no
 * relay assertion at all on any other — a client's is cleared. An app
 * tunnel bound as plugins' user surface also carries their locations
 * ({@link userSurfaceLocations}).
 */
function buildGatekeeperVhost(
  fqdn,
  certDirClean,
  port,
  domain,
  { pathPrefix, maxBodySizeMb, userSurface = [], native = null, nativeGuard = false } = {},
) {
  return `server {
    listen 443 ssl;
    ${ACCESS_LOG_DIRECTIVE}
    server_name ${fqdn};

    ssl_certificate ${certDirClean}/fullchain.pem;
    ssl_certificate_key ${certDirClean}/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;
${bodySizeDirective(maxBodySizeMb)}
    # Gatekeeper authorization subrequest (handles Authelia validation + grant check).
    # The tunnel is named in the path — never by the client's Host header.
    location /internal/lamaste/authz {
        ${gatekeeperSubrequest('tunnel', fqdn)}
        proxy_buffers 4 32k;
        proxy_next_upstream error timeout invalid_header http_500 http_502 http_503;
    }
${userSurfaceLocations(fqdn, userSurface, native)}${nativeAppLocations(native, domain)}${signInLocation(fqdn, domain)}
    location / {
        auth_request /internal/lamaste/authz;
        auth_request_set $user $upstream_http_remote_user;
        auth_request_set $groups $upstream_http_remote_groups;
        auth_request_set $name $upstream_http_remote_name;
        auth_request_set $email $upstream_http_remote_email;${
          pathPrefix
            ? `
        auth_request_set $relay_assertion $upstream_http_x_lamalibre_relay_assertion;`
            : ''
        }

        proxy_set_header Remote-User $user;
        proxy_set_header Remote-Groups $groups;
        proxy_set_header Remote-Name $name;
        proxy_set_header Remote-Email $email;${
          pathPrefix
            ? `

        # The user, signed by Gatekeeper for this one request — lamaste-agentd,
        # which serves plugin routes, trusts no Remote-* header without it
        proxy_set_header X-Lamalibre-Relay-Assertion $relay_assertion;`
            : `

        # No relay assertion reaches an app: Gatekeeper signs one only for a
        # plugin tunnel or the panel, never one a client sent
        proxy_set_header X-Lamalibre-Relay-Assertion "";`
        }
${TUNNEL_PROXY_HEADERS}${native || nativeGuard ? NATIVE_BACKEND_GUARD : ''}

        ${pathPrefix ? `rewrite ^/?(.*)$ /${pathPrefix}/$1 break;\n        ` : ''}proxy_pass http://127.0.0.1:${port};
        proxy_http_version 1.1;

        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;

        # No session -> the domain's sign-in, back to this very URL, query included
        ${SIGN_IN_ON_401}

        # Authorization failure -> Gatekeeper's inline page: the access
        # request of a restricted tunnel, or not a member of this domain
        error_page 403 = /internal/lamaste/authz;
    }
}
`;
}

/** True when `name` is linked into sites-enabled. The directory is world-readable. */
export async function isSiteEnabled(name) {
  try {
    await lstat(path.join(SITES_ENABLED, name));
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

/**
 * Shared safe-write logic: backup -> write -> link state -> test -> reload,
 * with rollback.
 *
 * `enabled` decides whether the site is linked into sites-enabled after the
 * write. On any failure the previous file (or its absence) and the previous
 * link state are restored, so rewriting a disabled tunnel's vhost can never
 * publish it — not even through a failed write.
 *
 * @param {string} name
 * @param {string} config
 * @param {string} fqdn
 * @param {{ enabled?: boolean }} [opts]
 */
async function safeWriteVhost(name, config, fqdn, { enabled = true } = {}) {
  const availablePath = path.join(SITES_AVAILABLE, name);

  const existed = await siteExists(name);
  const wasEnabled = await isSiteEnabled(name);
  if (existed) {
    await siteAction('backup', name);
  }

  const restore = async () => {
    if (existed) {
      await siteAction('restore', name).catch(() => {});
    } else {
      await siteAction('remove', name).catch(() => {});
    }
    if (existed && wasEnabled) {
      await enableSite(name).catch(() => {});
    } else {
      await disableSite(name).catch(() => {});
    }
  };

  try {
    await writeVhostFile(name, config);
    if (enabled) {
      await enableSite(name);
    } else {
      await disableSite(name);
    }

    const result = await testConfig();
    if (!result.valid) {
      await restore();
      throw Object.assign(
        new Error(`Nginx config test failed after writing vhost for ${fqdn}: ${result.error}`),
        { restored: true },
      );
    }

    await reload();

    if (existed) {
      await siteAction('discard-backup', name).catch(() => {});
    }

    return availablePath;
  } catch (err) {
    if (!err.restored) await restore();
    throw err;
  }
}

/**
 * Write a static site vhost with optional Authelia forward auth.
 *
 * Written through safeWriteVhost (backup, write, enable, test, reload; on
 * failure the previous file and link state are restored).
 *
 * @param {object} site - The site object from sites.json
 * @param {string} site.id - Site UUID
 * @param {string} site.fqdn - Full domain (e.g., "blog.example.com")
 * @param {boolean} site.spaMode - If true, try_files falls back to /index.html
 * @param {boolean} site.autheliaProtected - If true, add Authelia forward auth
 * @param {string} site.rootPath - Directory root (e.g., /var/www/lamaste/{id}/)
 * @param {string} certDir - Certificate directory path
 * @param {string} [domain] - Base domain (needed for Authelia redirect URL)
 */
export async function writeStaticSiteVhost(site, certDir, domain) {
  const { name, fqdn, config } = renderStaticSiteVhost(site, certDir, domain);
  return safeWriteVhost(name, config, fqdn, { enabled: true });
}

/**
 * Render a static site vhost. Pure; the startup reconcile renders it on the
 * certificate directory the installed vhost names.
 *
 * Authelia decides by the hostname of `X-Original-URL` — a site restricted to
 * some users has rules for its own hostname only — so the subrequest names
 * this site, never the client's `Host` (see {@link originalUrl}).
 *
 * @param {object} site - as for writeStaticSiteVhost
 * @param {string} certDir
 * @param {string} [domain]
 * @returns {{ name: string, fqdn: string, config: string, closed: boolean }} `closed`: a
 *   protected site under no domain, answering 403 to everyone
 */
export function renderStaticSiteVhost(site, certDir, domain) {
  let certDirClean = certDir;
  while (certDirClean.endsWith('/')) certDirClean = certDirClean.slice(0, -1);
  const aliasBlock = buildAliasRedirectBlock(site, certDirClean);
  const tryFiles = site.spaMode ? 'try_files $uri $uri/ /index.html' : 'try_files $uri $uri/ =404';

  let autheliaBlock = '';
  let locationAuthDirectives = '';
  // A protected site asks its domain's sign-in; one under none of the
  // relay's domains has no sign-in that could admit anyone: it is closed,
  // never served without authentication.
  const gated = site.autheliaProtected && Boolean(domain);
  const closed = site.autheliaProtected && !domain;

  if (gated) {
    autheliaBlock = `
    # Authelia forward authentication (AuthRequest implementation for nginx)
    location /internal/authelia/authz {
        internal;

        proxy_pass http://127.0.0.1:9091/api/authz/auth-request;
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header X-Original-Method $request_method;
        # This site's hostname, never the client's Host header
        proxy_set_header X-Original-URL ${autheliaOriginalUrl(site.fqdn)};
        proxy_set_header X-Forwarded-For $remote_addr;${AUTHZ_CLEARED_HEADERS}

        proxy_http_version 1.1;
        proxy_buffers 4 32k;
        proxy_next_upstream error timeout invalid_header http_500 http_502 http_503;
    }

    # Signed in, refused (not a member of the site's domain, or not one of
    # its users): Gatekeeper's page says so instead of nginx's bare 403
    location = /internal/lamaste/refusal {
        internal;
        auth_request off;

        proxy_pass http://127.0.0.1:9294/authz/refusal/${site.fqdn};
        proxy_pass_request_body off;

        proxy_set_header Content-Length "";
        proxy_set_header Cookie "";
        proxy_set_header Authorization "";
        proxy_set_header X-Forwarded-For $remote_addr;

        proxy_http_version 1.1;
    }
${signInLocation(site.fqdn, domain)}`;
    locationAuthDirectives = `
        # Clear client-supplied identity headers (Authelia re-injects on success)
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";

        auth_request /internal/authelia/authz;
        auth_request_set $user $upstream_http_remote_user;
        auth_request_set $groups $upstream_http_remote_groups;
        # $name and $email captured for future proxy use (no proxy_pass in static sites)
        auth_request_set $name $upstream_http_remote_name;
        auth_request_set $email $upstream_http_remote_email;`;
  }

  const config = `server {
    listen 443 ssl;
    ${ACCESS_LOG_DIRECTIVE}
    server_name ${site.fqdn};

    ssl_certificate ${certDirClean}/fullchain.pem;
    ssl_certificate_key ${certDirClean}/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    root ${site.rootPath};
    index index.html;

    # Security headers
    add_header X-Frame-Options SAMEORIGIN always;
    add_header X-Content-Type-Options nosniff always;
${autheliaBlock}
    location / {${locationAuthDirectives}
        ${closed ? 'return 403' : tryFiles};
    }
${
  gated
    ? `
    # No session: the sign-in of the site's domain, back to this URL
    ${SIGN_IN_ON_401}
    error_page 403 = /internal/lamaste/refusal;
`
    : ''
}
}
${aliasBlock}`;

  return { name: `lamalibre-lamaste-site-${site.id}`, fqdn: site.fqdn, config, closed };
}

/**
 * The Content-Security-Policy of a plugin's web surface: its shell loads
 * scripts, styles, fonts and images from its own host only and talks to its
 * own host only (its user surface's API is there). Inline styles are
 * allowed — frameworks set `style` attributes and insert component styles
 * at run time — inline scripts never; no framing, no plugins, no foreign
 * form targets.
 */
const WEB_SURFACE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";

/**
 * Response headers of the shell of a plugin's web surface, set in its
 * locations — not at server level, where the API's answers (headed by the
 * panel) would get a second copy. `no-cache`: a browser revalidates each file —
 * a 304 while the tree is the same, the new file once an update switched
 * it — so no page mixes two versions of the shell from its cache.
 */
const WEB_SURFACE_HEADERS = `
        add_header Content-Security-Policy "${WEB_SURFACE_CSP}" always;
        add_header X-Content-Type-Options nosniff always;
        add_header X-Frame-Options DENY always;
        add_header Referrer-Policy same-origin always;
        add_header Cross-Origin-Opener-Policy same-origin always;
        add_header Cross-Origin-Resource-Policy same-origin always;
        add_header Cache-Control no-cache always;`;

/**
 * The content types of a web tree's files, by extension
 * (`WEB_TREE_CONTENT_TYPES` — the only extensions a tree may hold).
 */
const WEB_SURFACE_TYPES = (() => {
  const byType = new Map();
  for (const [ext, type] of Object.entries(WEB_TREE_CONTENT_TYPES)) {
    byType.set(type, [...(byType.get(type) ?? []), ext.slice(1)]);
  }
  const entries = [...byType].map(([type, exts]) => `            ${type} ${exts.join(' ')};`);
  return `
        types {
${entries.join('\n')}
        }`;
})();

/**
 * The files a page still running the previous shell may ask for after an
 * update — its scripts, styles, fonts and images — and nothing else: a
 * document, an SVG or a manifest is never served from the previous tree.
 */
const WEB_SURFACE_SUBRESOURCE_RE = '[.](?:js|mjs|css|woff2?|ttf|otf|png|jpe?g|gif|webp|avif|ico)$';

/**
 * Service workers: never registered from a plugin's site. A worker outlives
 * the tree that installed it — a revert, the site's deletion, the
 * hostname's next owner — and answers in its place; asked for its script
 * (`Service-Worker: script`), the site answers 404, which also
 * unregisters a worker already installed at its next update check.
 */
const NO_SERVICE_WORKER = `
        if ($http_service_worker) {
            return 404;
        }`;

/** The internal location of the "not available" page on a plugin's site (P8). */
const UNAVAILABLE_PAGE_LOCATION = '/internal/lamaste/unavailable';

/**
 * The "not available" page of a plugin's site that is not served
 * (packages/core/docs/page-language-design.md §2, P8): `error_page 503`
 * (without `=`, so the status stays 503 and the method becomes GET) names
 * an internal location serving `unavailable/index.html` of the domain's
 * rendering — in its language and brand — else the stock English page.
 * The root is the rendering's link, so a rendering that appears or goes
 * needs no rewrite of this vhost. Both locations carry core's headers for
 * the page (its inline style by hash, the logo from the domain's sign-in
 * host, no caching) and `clear` (the site's `Clear-Site-Data`, when it
 * applies): an internal redirect keeps none of the first location's.
 * Nothing in the language reaches the vhost — the page is a file.
 *
 * @param {string} domain
 * @param {string} clear
 */
function unavailablePageLocations(domain, clear) {
  const lines = `${pageHeaderLines(unavailablePageHeaders(domain))}${clear}`;
  return `
    # Lamaste's "not available" page in the domain's language
    location = ${UNAVAILABLE_PAGE_LOCATION} {
        internal;
        root ${authBrandingDir(domain)};
        try_files /${AUTH_BRANDING_FILES.unavailable} @unavailable;${lines}
    }

    location @unavailable {
        root ${UNAVAILABLE_PAGE_STOCK_DIR};
        try_files /index.html =503;${lines}
    }`;
}

/**
 * Render the vhost of a plugin's web surface — a site the plugin owns
 * (`site.owner`). Pure; the startup reconcile renders it again to compare.
 *
 * While the plugin's surface is served (`opts.served`: its installed
 * version approved, declaring identity and a web surface, hosted), the
 * host serves two things under one Authelia session:
 *
 * - **the shell**: every path but the API, from the plugin's current tree
 *   (`<treesDir>/current`), GET and HEAD only, each file under its own
 *   content type (`WEB_SURFACE_TYPES`), never a service worker's script. Every request asks
 *   Gatekeeper first (`/authz/user-surface-shell/<fqdn>`: a session in the
 *   plugin's audience, and the site's grant when it is restricted) — a page
 *   without a session goes to the login, a user without access gets the
 *   access-request page. A script, style, font or image the current tree
 *   lacks is looked for in the previous tree (a page still running the old
 *   shell loads its lazy files after an update), else 404; any other
 *   unknown path gets the current shell's `index.html`.
 * - **the API**: `/api/<route>/app/*`, exactly as on a bound tunnel
 *   ({@link userSurfaceLocations}).
 *
 * While it is not served the host answers every request with 503 — and,
 * once its plugin is no longer installed (`opts.clearSiteData`), tells
 * browsers to clear the site's storage. The 503 carries Lamaste's "not
 * available" page ({@link unavailablePageLocations}), in the domain's
 * language, instead of nginx's own.
 *
 * The routes joined to the site (`opts.joined`, native-apps-design.md D1)
 * get their user-surface locations beside the owner's — a joined route not
 * served now is answered 503 by nginx, never by anything else — and a
 * served native client of the host (`opts.native`) its discovery document,
 * association files and redirect paths ({@link nativeAppLocations}).
 *
 * @param {{ id: string, fqdn: string }} site
 * @param {string} certDir
 * @param {string} domain
 * @param {{ route: string, served: boolean, maxBodySizeMb: number, treesDir: string, clearSiteData?: boolean, joined?: ReadonlyArray<{ route: string, maxBodySizeMb: number, served?: boolean }>, native?: object | null }} opts
 * @returns {{ name: string, fqdn: string, config: string }}
 */
export function renderWebSurfaceVhost(site, certDir, domain, opts) {
  const {
    route,
    served,
    maxBodySizeMb,
    treesDir,
    clearSiteData = false,
    joined = [],
    native = null,
  } = opts;
  assertLiteralHostname(site.fqdn);
  if (!isUserSurfaceRoute(route)) throw new Error(`Invalid web surface route: ${route}`);
  if (!path.isAbsolute(treesDir) || !/^[A-Za-z0-9/._-]+$/.test(treesDir)) {
    throw new Error(`Invalid web tree directory for nginx vhost: ${treesDir}`);
  }
  let certDirClean = certDir;
  while (certDirClean.endsWith('/')) certDirClean = certDirClean.slice(0, -1);

  const head = `server {
    listen 443 ssl;
    ${ACCESS_LOG_DIRECTIVE}
    server_name ${site.fqdn};

    ssl_certificate ${certDirClean}/fullchain.pem;
    ssl_certificate_key ${certDirClean}/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;
`;

  if (!served) {
    // A plugin no longer installed: whatever comes next on this hostname is
    // not its shell, so browsers drop what it left — its storage, caches
    // and service workers. Never while the plugin is only unhosted or
    // awaiting approval: its users' data stays.
    const clear = clearSiteData
      ? `
        add_header Clear-Site-Data '"storage"' always;`
      : '';
    return {
      name: `lamalibre-lamaste-site-${site.id}`,
      fqdn: site.fqdn,
      config: `${head}
    # The web surface of plugin "${route}" is not served now (not installed,
    # not approved, not hosted, or its version declares no web surface)
    error_page 503 ${UNAVAILABLE_PAGE_LOCATION};
    location / {${NO_SERVICE_WORKER}
        add_header Cache-Control no-store always;${clear}
        return 503;
    }
${nativeAppLocations(native, domain)}${unavailablePageLocations(domain, clear)}
}
`,
    };
  }

  const config = `${head}
    root ${treesDir}/current;
    index index.html;

    # Every path of the shell: Gatekeeper first (the API's locations ask on their own)
    auth_request /internal/lamaste/shell-authz;
    ${SIGN_IN_ON_401}
    error_page 403 = /internal/lamaste/shell-authz;

    location = /internal/lamaste/shell-authz {
        ${gatekeeperSubrequest('user-surface-shell', site.fqdn)}
    }
${signInLocation(site.fqdn, domain)}${userSurfaceLocations(site.fqdn, [{ route, maxBodySizeMb }, ...joined], native)}${nativeAppLocations(native, domain)}
    # A script, style, font or image the current tree lacks: the previous
    # tree's (a page still running the old shell), else 404
    location ~* ${WEB_SURFACE_SUBRESOURCE_RE} {
        if ($request_method !~ ^(GET|HEAD)$) {
            return 405;
        }${NO_SERVICE_WORKER}
${WEB_SURFACE_HEADERS}${WEB_SURFACE_TYPES}
        try_files $uri @previous;
    }

    # Everything else: the current tree's file, else the shell
    location / {
        if ($request_method !~ ^(GET|HEAD)$) {
            return 405;
        }${NO_SERVICE_WORKER}
${WEB_SURFACE_HEADERS}${WEB_SURFACE_TYPES}
        try_files $uri /index.html;
    }

    location @previous {
${WEB_SURFACE_HEADERS}${WEB_SURFACE_TYPES}
        root ${treesDir}/previous;
        try_files $uri =404;
    }
}
`;
  return { name: `lamalibre-lamaste-site-${site.id}`, fqdn: site.fqdn, config };
}

/**
 * Write the vhost of a plugin's web surface (see {@link renderWebSurfaceVhost}).
 *
 * @param {{ id: string, fqdn: string }} site
 * @param {string} certDir
 * @param {string} domain
 * @param {{ route: string, served: boolean, maxBodySizeMb: number, treesDir: string }} opts
 */
export async function writeWebSurfaceVhost(site, certDir, domain, opts) {
  const { name, fqdn, config } = renderWebSurfaceVhost(site, certDir, domain, opts);
  return safeWriteVhost(name, config, fqdn, { enabled: true });
}

/**
 * Hand a hostname from one vhost to another in one nginx reload: vhost
 * `fromName` is unlinked, `name` written with `config` and linked, the
 * configuration tested and nginx reloaded once; `fromName` stays installed,
 * unlinked. Until the reload nginx serves the old vhost, after it the new
 * one; there is no moment in between. On any failure before the reload
 * both are put back as they were.
 *
 * @param {string} fromName the vhost giving the hostname up (linked)
 * @param {string} name a vhost that does not exist yet
 * @param {string} config
 * @param {string} fqdn
 */
async function handOverVhost(fromName, name, config, fqdn) {
  if (await siteExists(name)) throw new Error(`Vhost ${name} exists already`);
  const fromEnabled = await isSiteEnabled(fromName);
  const restore = async () => {
    await siteAction('remove', name).catch(() => {});
    if (fromEnabled) await enableSite(fromName).catch(() => {});
  };
  try {
    await disableSite(fromName);
    await writeVhostFile(name, config);
    await enableSite(name);
    const result = await testConfig();
    if (!result.valid) {
      throw new Error(`Nginx config test failed handing ${fqdn} to ${name}: ${result.error}`);
    }
    await reload();
  } catch (err) {
    await restore();
    throw err;
  }
  // `fromName` stays installed, only unlinked: the tunnel it served can be
  // enabled again by hand once the new vhost is gone.
}

/**
 * Unlink the vhost of tunnel `fqdn` when it is still enabled although a
 * plugin's site holds its hostname — a move the panel did not finish (it
 * wrote the state, then stopped before the handover). Does not reload:
 * the caller's next vhost install does, or it reloads itself. Returns
 * whether it unlinked.
 *
 * @param {string} fqdn the moved tunnel's hostname
 */
export async function unlinkMovedAppVhost(fqdn) {
  const name = appVhostName(fqdn);
  if (!(await isSiteEnabled(name))) return false;
  await disableSite(name);
  return true;
}

/**
 * Serve a plugin's web surface on the hostname of tunnel `fqdn` in one
 * reload (see {@link handOverVhost}).
 *
 * @param {string} fqdn the tunnel's hostname
 * @param {{ id: string, fqdn: string }} site
 * @param {string} certDir
 * @param {string} domain
 * @param {{ route: string, served: boolean, maxBodySizeMb: number, treesDir: string }} opts
 */
export async function moveAppVhostToWebSurface(fqdn, site, certDir, domain, opts) {
  const { name, config } = renderWebSurfaceVhost(site, certDir, domain, opts);
  await handOverVhost(appVhostName(fqdn), name, config, site.fqdn);
}

/**
 * Server block answering a site's aliases with a permanent redirect to the
 * primary hostname, on the same certificate (its lineage covers every alias).
 * Hostnames are interpolated into nginx configuration, so they are validated
 * here as well as in the site workflow.
 *
 * @param {{ fqdn: string, aliases?: string[] }} site
 * @param {string} certDirClean
 * @returns {string} the server block, or '' when the site has no aliases
 */
function buildAliasRedirectBlock(site, certDirClean) {
  const aliases = site.aliases ?? [];
  if (aliases.length === 0) return '';
  const hostname = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
  for (const name of [site.fqdn, ...aliases]) {
    if (!hostname.test(name)) {
      throw new Error(`Invalid hostname for nginx vhost: ${name}`);
    }
  }
  return `
server {
    listen 443 ssl;
    ${ACCESS_LOG_DIRECTIVE}
    server_name ${aliases.join(' ')};

    ssl_certificate ${certDirClean}/fullchain.pem;
    ssl_certificate_key ${certDirClean}/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    return 301 https://${site.fqdn}$request_uri;
}
`;
}

/**
 * Remove a static site vhost from sites-available and sites-enabled, then test and reload nginx.
 * Idempotent: if files don't exist, proceeds silently.
 *
 * @param {string} siteId - The site UUID
 */
export async function removeStaticSiteVhost(siteId) {
  const name = `lamalibre-lamaste-site-${siteId}`;
  await siteAction('remove', name);

  const result = await testConfig();
  if (!result.valid) {
    throw new Error(`Nginx config test failed after removing vhost ${name}: ${result.error}`);
  }

  await reload();
}

/**
 * Remove an app vhost from sites-available and sites-enabled, then test and reload nginx.
 * Idempotent: if files don't exist, proceeds silently.
 *
 * @param {string} fqdn - The tunnel hostname
 */
export async function removeAppVhost(fqdn) {
  const name = appVhostName(fqdn);
  await siteAction('remove', name);

  const result = await testConfig();
  if (!result.valid) {
    throw new Error(`Nginx config test failed after removing vhost ${name}: ${result.error}`);
  }

  await reload();
}

/**
 * Test the nginx configuration. Returns { valid: true } or { valid: false, error }.
 * Does NOT throw on invalid config.
 */
export async function testConfig() {
  try {
    await execa('sudo', ['nginx', '-t'], { timeout: NGINX_COMMAND_TIMEOUT_MS });
    return { valid: true };
  } catch (err) {
    return { valid: false, error: err.stderr || err.message };
  }
}

/**
 * Reload the nginx service.
 */
export async function reload() {
  try {
    await execa('sudo', ['systemctl', 'reload', 'nginx'], { timeout: NGINX_COMMAND_TIMEOUT_MS });
    return { reloaded: true };
  } catch (err) {
    throw new Error(`Failed to reload nginx: ${err.stderr || err.message}`);
  }
}

/**
 * Enable a site by creating a symlink in sites-enabled.
 */
export async function enableSite(name) {
  await siteAction('enable', name);
}

/**
 * Disable a site by removing its symlink from sites-enabled.
 */
export async function disableSite(name) {
  await siteAction('disable', name);
}

/**
 * Enable an app tunnel vhost (restore symlink), test and reload nginx.
 *
 * @param {string} fqdn - The tunnel hostname
 */
export async function enableAppVhost(fqdn) {
  const name = appVhostName(fqdn);
  await enableSite(name);

  const result = await testConfig();
  if (!result.valid) {
    // Rollback: remove the symlink we just created
    await disableSite(name);
    throw new Error(`Nginx config test failed after enabling vhost ${name}: ${result.error}`);
  }

  await reload();
}

/**
 * Disable an app tunnel vhost (remove symlink only, keep config), test and reload nginx.
 *
 * @param {string} fqdn - The tunnel hostname
 */
export async function disableAppVhost(fqdn) {
  const name = appVhostName(fqdn);
  await disableSite(name);

  const result = await testConfig();
  if (!result.valid) {
    // Rollback: re-enable the site
    await enableSite(name);
    throw new Error(`Nginx config test failed after disabling vhost ${name}: ${result.error}`);
  }

  await reload();
}

/**
 * Disable the IP-based panel vhost (used when 2FA is enabled).
 * Tests nginx config before reloading; rolls back on failure.
 */
export async function disableIpVhost() {
  await disableSite('lamalibre-lamaste-panel-ip');
  const result = await testConfig();
  if (!result.valid) {
    await enableSite('lamalibre-lamaste-panel-ip');
    throw new Error(`nginx test failed after disabling IP vhost: ${result.error}`);
  }
  await reload();
}

/**
 * Re-enable the IP-based panel vhost (used when 2FA is disabled).
 * Tests nginx config before reloading; rolls back on failure.
 */
export async function enableIpVhost() {
  await enableSite('lamalibre-lamaste-panel-ip');
  const result = await testConfig();
  if (!result.valid) {
    await disableSite('lamalibre-lamaste-panel-ip');
    throw new Error(`nginx test failed after enabling IP vhost: ${result.error}`);
  }
  await reload();
}

/**
 * Write an agent panel vhost with mTLS authentication (not Authelia).
 *
 * Written through safeWriteVhost (backup, test, rollback).
 *
 * @param {string} fqdn - The hostname (e.g., "agent-my-agent.example.com")
 * @param {string} domain - The base domain (e.g., "example.com")
 * @param {number} port - The local port to proxy to
 * @param {string} [certPath] - Optional cert directory path override (e.g. for wildcard certs)
 */
export async function writeAgentPanelVhost(fqdn, domain, port, certPath, { enabled = true } = {}) {
  const { name, config } = renderAgentPanelVhost(fqdn, domain, port, certPath);
  return safeWriteVhost(name, config, fqdn, { enabled });
}

/**
 * Render an agent panel vhost. Pure.
 *
 * nginx verifies the browser's client certificate, then asks the panel
 * whether the request may reach the agent (`auth_request` to
 * `/api/agent-panel/authz/<label>`, with the certificate's verification
 * result, the method and `$request_uri`). The panel refuses a revoked or
 * foreign certificate and otherwise signs a relay assertion for exactly this
 * request, which goes to the agent's lamaste-agentd in
 * `X-Lamalibre-Relay-Assertion`. The daemon accepts nothing else from the
 * relay: its port, and the tunnel's port on the relay's loopback, can be
 * reached without going through nginx, so a header proves nothing to it.
 *
 * `X-SSL-Client-*` still go upstream for agents older than 4.3, which read
 * them; lamaste-agentd from 4.3 removes them unread. Authelia's session
 * cookie never does ({@link BACKEND_COOKIE_HEADER}): the agent panel's host
 * is under the base domain like every other.
 *
 * @param {string} fqdn - `agent-<label>.<domain>`
 * @param {string} domain
 * @param {number} port
 * @param {string} [certPath]
 * @returns {{ name: string, fqdn: string, config: string }}
 */
export function renderAgentPanelVhost(fqdn, domain, port, certPath) {
  const subdomain = assertHostUnderDomain(fqdn, domain);
  if (!/^agent-[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain)) {
    throw new Error(`Invalid agent panel subdomain for nginx vhost: ${subdomain}`);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port for nginx vhost: ${port}`);
  }
  const label = subdomain.slice('agent-'.length);
  const certDir = certPath || `/etc/letsencrypt/live/${fqdn}`;
  let certDirClean = certDir;
  while (certDirClean.endsWith('/')) certDirClean = certDirClean.slice(0, -1);

  const config = `server {
    listen 443 ssl;
    ${ACCESS_LOG_DIRECTIVE}
    server_name ${fqdn};

    ssl_certificate ${certDirClean}/fullchain.pem;
    ssl_certificate_key ${certDirClean}/privkey.pem;

    # mTLS — same CA as the admin panel
    include /etc/nginx/snippets/lamalibre-lamaste-mtls.conf;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    # Authorization by the panel: refuses revoked and foreign certificates,
    # otherwise answers with the relay assertion for this one request
    location = /internal/lamaste/agent-panel-authz {
        internal;

        proxy_pass http://127.0.0.1:3100/api/agent-panel/authz/${label};
        proxy_pass_request_body off;
        proxy_http_version 1.1;

        proxy_set_header Content-Length "";
        proxy_set_header Connection "";
        proxy_set_header X-SSL-Client-Verify $ssl_client_verify;
        proxy_set_header X-SSL-Client-DN $ssl_client_s_dn;
        proxy_set_header X-SSL-Client-Serial $ssl_client_serial;
        proxy_set_header X-Original-Method $request_method;
        proxy_set_header X-Original-URI $request_uri;
        proxy_set_header X-Forwarded-For $remote_addr;

        # Nothing else of the browser's request is the panel's business
        proxy_set_header Cookie "";
        proxy_set_header Authorization "";
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";
        proxy_set_header X-Lamalibre-Relay-Assertion "";
    }

    # Reject requests without valid client certificate
    location / {
        if ($ssl_client_verify != SUCCESS) {
            return 496;
        }

        auth_request /internal/lamaste/agent-panel-authz;
        auth_request_set $relay_assertion $upstream_http_x_lamalibre_relay_assertion;

        proxy_pass http://127.0.0.1:${port};
        proxy_http_version 1.1;

        # The caller, signed by the panel for this one request
        proxy_set_header X-Lamalibre-Relay-Assertion $relay_assertion;

        # Client cert headers — set from nginx TLS variables, never passed through
        # from client; read only by agents older than 4.3
        proxy_set_header X-SSL-Client-Verify $ssl_client_verify;
        proxy_set_header X-SSL-Client-DN $ssl_client_s_dn;
        proxy_set_header X-SSL-Client-Serial $ssl_client_serial;

        # Strip Authelia identity headers — not trusted on agent panel (mTLS only)
        proxy_set_header Remote-User "";
        proxy_set_header Remote-Groups "";
        proxy_set_header Remote-Name "";
        proxy_set_header Remote-Email "";
${BACKEND_COOKIE_HEADER}

        # Standard proxy headers
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # WebSocket support
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }
}
`;

  return { name: agentPanelVhostName(fqdn), fqdn, config };
}

/**
 * The installed sites-available/<name>, or null when there is none. The
 * directory is world-readable.
 *
 * @param {string} name
 * @returns {Promise<string | null>}
 */
export async function readInstalledVhost(name) {
  try {
    return await readFile(path.join(SITES_AVAILABLE, name), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * The certificate directory a vhost's `ssl_certificate` names, without the
 * trailing slash — so a vhost can be rendered again on the certificate it was
 * written for (a tunnel may be on a wildcard certificate). Null when the
 * vhost names none.
 *
 * @param {string} config
 * @returns {string | null}
 */
export function vhostCertDir(config) {
  const match = /^\s*ssl_certificate\s+(\S+)\/fullchain\.pem;/m.exec(config);
  return match ? match[1] : null;
}

// Install a rendered vhost (vhost-reconcile.js) through the same backup /
// write / link state / test / reload / rollback path as every vhost write.
export { safeWriteVhost as installVhost };

/**
 * Remove an agent panel vhost from sites-available and sites-enabled, then test and reload nginx.
 * Idempotent: if files don't exist, proceeds silently.
 *
 * @param {string} fqdn - The agent panel hostname (e.g., "agent-my-agent.example.com")
 */
export async function removeAgentPanelVhost(fqdn) {
  const name = agentPanelVhostName(fqdn);
  await siteAction('remove', name);

  const result = await testConfig();
  if (!result.valid) {
    throw new Error(`Nginx config test failed after removing vhost ${name}: ${result.error}`);
  }

  await reload();
}

/**
 * Enable an agent panel vhost (restore symlink), test and reload nginx.
 *
 * @param {string} fqdn - The tunnel hostname
 */
export async function enableAgentPanelVhost(fqdn) {
  const name = agentPanelVhostName(fqdn);
  await enableSite(name);

  const result = await testConfig();
  if (!result.valid) {
    await disableSite(name);
    throw new Error(`Nginx config test failed after enabling vhost ${name}: ${result.error}`);
  }

  await reload();
}

/**
 * Disable an agent panel vhost (remove symlink only, keep config), test and reload nginx.
 *
 * @param {string} fqdn - The tunnel hostname
 */
export async function disableAgentPanelVhost(fqdn) {
  const name = agentPanelVhostName(fqdn);
  await disableSite(name);

  const result = await testConfig();
  if (!result.valid) {
    await enableSite(name);
    throw new Error(`Nginx config test failed after disabling vhost ${name}: ${result.error}`);
  }

  await reload();
}

/** The file operations {@link renameVhosts} uses (tests pass stand-ins). */
const renameFileOps = {
  readInstalledVhost,
  siteExists,
  isSiteEnabled,
  writeVhostFile,
  enableSite,
  disableSite,
  removeSite: (name) => siteAction('remove', name),
  testConfig,
  reload,
};

/**
 * Rename installed vhosts — `[{ from, to, serverName? }]` — in one nginx
 * reload: each `from` that exists is written again under `to` with the same
 * text and link state, and unlinked; then `nginx -t`. When it passes, nginx
 * reloads and the old files go. When it fails — or a step does — every new
 * file goes, every old link comes back, nothing reloads, and the error is
 * thrown. The multi-domain relay's start-up migration of vhosts named by
 * subdomain to vhosts named by hostname.
 *
 * A `from` whose `to` exists already — a migration a crash cut short — is
 * finished, not skipped: `to` takes `from`'s link and `from` goes, so a
 * stale old file never outlives its tunnel. `serverName`, when given, must
 * be the old file's `server_name`: a file that serves another host is
 * nobody's to rename.
 *
 * @param {ReadonlyArray<{ from: string, to: string, serverName?: string }>} renames
 * @param {typeof renameFileOps} [ops]
 * @returns {Promise<string[]>} the `to` names written or finished
 */
export async function renameVhosts(renames, ops = renameFileOps) {
  const done = [];
  try {
    for (const { from, to, serverName } of renames) {
      const text = await ops.readInstalledVhost(from);
      if (text === null) continue;
      if (serverName !== undefined && !servesHost(text, serverName)) continue;
      const linked = await ops.isSiteEnabled(from);
      if (await ops.siteExists(to)) {
        const linkTo = linked && !(await ops.isSiteEnabled(to));
        done.push({ from, to, linked, existed: true, linkedTo: linkTo });
        if (linkTo) await ops.enableSite(to);
        if (linked) await ops.disableSite(from);
        continue;
      }
      done.push({ from, to, linked, existed: false, linkedTo: linked });
      await ops.writeVhostFile(to, text);
      if (linked) {
        await ops.enableSite(to);
        await ops.disableSite(from);
      }
    }
    if (done.length === 0) return [];
    const result = await ops.testConfig();
    if (!result.valid) throw new Error(`nginx -t failed after renaming vhosts: ${result.error}`);
    await ops.reload();
  } catch (err) {
    for (const { from, to, linked, existed, linkedTo } of done.reverse()) {
      if (!existed) await ops.removeSite(to).catch(() => {});
      else if (linkedTo) await ops.disableSite(to).catch(() => {});
      if (linked) await ops.enableSite(from).catch(() => {});
    }
    throw err;
  }
  for (const { from } of done) {
    await ops.removeSite(from).catch(() => {});
  }
  return done.map((d) => d.to);
}

/** True when vhost `text`'s first `server_name` is exactly `host`. */
function servesHost(text, host) {
  const match = /^\s*server_name\s+([^;\s]+)\s*;/m.exec(text);
  return match !== null && match[1].toLowerCase() === host.toLowerCase();
}
