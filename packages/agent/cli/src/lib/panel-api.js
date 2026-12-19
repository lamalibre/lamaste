import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { assertNoCurlCertificateOption, isNpmScope } from '@lamalibre/lamaste';
import {
  LAMASTE_DIR,
  PanelHttpError,
  ensurePanelCertificate,
  panelJson,
  panelRequest,
  sweepStaleCurlConfigs,
} from '@lamalibre/lamaste/agent';
import { formatCurlPinnedPubkey } from './panel-cert.js';

const AGENT_DIR = LAMASTE_DIR;

/**
 * One-shot warnings — emit a "missing pin" warning at most once per process
 * lifetime per panel so we don't spam logs on every call.
 */
const _missingPinWarned = new Set();
function warnMissingPin(panelUrl) {
  const key = panelUrl || '<unknown>';
  if (_missingPinWarned.has(key)) return;
  _missingPinWarned.add(key);
  console.warn(
    `[lamaste-agent] WARNING: no pinned panel server key for ${key}; this unauthenticated ` +
      'call is made with -k (first contact of an enrollment only).',
  );
}

/**
 * The TLS arguments of a call that presents **no** client certificate (the
 * enrollment POST): the pin when there is one, checked by curl after the
 * handshake and before the request is sent, with `-k` because an IP panel's
 * certificate is self-signed; `-k` alone on the very first contact. Calls
 * that present the agent's certificate go through core's `panelRequest`,
 * which never skips verification.
 *
 * @param {object|null|undefined} pinSource - May carry `panelServerPubkeySha256`
 * @returns {string[]}
 */
function tlsVerifyArgs(pinSource) {
  const pin = pinSource?.panelServerPubkeySha256;
  if (typeof pin === 'string' && pin.length > 0) {
    return ['--pinnedpubkey', formatCurlPinnedPubkey(pin), '-k'];
  }
  warnMissingPin(pinSource?.panelUrl);
  return ['-k'];
}

export { ensurePanelCertificate };

// Curl configs a crash left behind (only stale ones: the directory is shared).
sweepStaleCurlConfigs(AGENT_DIR);

/**
 * One authenticated call to the panel, over the transport core chooses
 * (`@lamalibre/lamaste/agent` `panelRequest`: the lamaste-tls helper, or curl
 * behind the probe when the helper is absent or the identity is a keychain
 * one; refused when the helper is refused), the panel verified inside the
 * TLS handshake. Resolves with any HTTP status.
 *
 * @param {object} config - Agent config: `authMethod`, `p12Path`,
 *   `p12Password`, `keychainIdentity`, the pin and the panel certificate
 * @param {{ method?: string, url: string, json?: unknown }} request
 * @returns {Promise<{ status: number, body: string }>}
 */
async function callStatus(config, { json, ...request }) {
  const response = await panelRequest(
    config,
    json === undefined
      ? request
      : {
          ...request,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(json),
        },
    AGENT_DIR,
  );
  return { status: response.status, body: response.body.toString('utf8') };
}

/**
 * {@link callStatus} for a JSON answer: a 2xx is parsed, anything else is a
 * `PanelHttpError` naming the status (and the panel's `error`).
 *
 * @param {object} config
 * @param {{ method?: string, url: string, json?: unknown }} request
 * @returns {Promise<any>}
 */
function callJson(config, request) {
  return panelJson(config, request, AGENT_DIR);
}

/**
 * The files of a site upload as a `multipart/form-data` body, each a `file`
 * part named by its base name (as curl's `-F file=@<path>` sent them).
 *
 * @param {string[]} localFilePaths
 * @returns {Promise<{ contentType: string, body: Buffer }>}
 */
export async function multipartFiles(localFilePaths) {
  const boundary = `----lamaste-${crypto.randomBytes(16).toString('hex')}`;
  const parts = [];
  for (const filePath of localFilePaths) {
    const name = path.basename(filePath);
    if (/["\r\n\\]/.test(name)) {
      throw new Error(
        `Cannot upload a file whose name holds a quote, a backslash or a line break: ${name}`,
      );
    }
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\n` +
          'Content-Type: application/octet-stream\r\n\r\n',
      ),
      await readFile(filePath),
      Buffer.from('\r\n'),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { contentType: `multipart/form-data; boundary=${boundary}`, body: Buffer.concat(parts) };
}

/**
 * Resolve and validate the panel URL from a config object.
 * Parses via `new URL()` to break any taint chain from unvalidated
 * config values, and enforces HTTPS to prevent SSRF.
 * @param {object} config
 * @returns {string}
 */
function resolvePanelUrl(config) {
  const parsed = new URL(config.panelUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error(`Panel URL must use HTTPS, got: ${parsed.protocol}`);
  }
  // Return parsed.href to break taint chain (URL constructor is a recognised sanitiser)
  let href = parsed.href;
  while (href.endsWith('/')) href = href.slice(0, -1);
  return href;
}

/**
 * Check panel connectivity by hitting /api/health.
 * @param {object} config - Agent config object
 * @returns {Promise<object>}
 */
export async function fetchHealth(config) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/health`;
  try {
    return await callJson(config, { url });
  } catch (err) {
    throw new Error(
      `Cannot reach panel at ${url}. ` +
        `Check the URL and that your certificate is valid. ` +
        `Details: ${err.stderr || err.message}`,
    );
  }
}

/**
 * Fetch the platform-agnostic agent config from the panel.
 * Returns chiselArgs, domain, and tunnel metadata for any platform.
 *
 * @param {object} config - Agent config object
 * @returns {Promise<{ domain: string, chiselServerUrl: string, chiselArgs: string[], tunnels: Array<{ port: number, subdomain: string }> }>}
 */
export async function fetchAgentConfig(config) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/tunnels/agent-config`;
  try {
    return await callJson(config, { url });
  } catch (err) {
    throw new Error(
      `Failed to fetch agent config from panel. ` + `Details: ${err.stderr || err.message}`,
    );
  }
}

/**
 * Validate a chisel credential payload from the panel.
 * @param {unknown} parsed
 * @returns {{ user: string, password: string, createdAt: string | null }}
 */
function parseChiselCredential(parsed) {
  if (!parsed || typeof parsed.user !== 'string' || typeof parsed.password !== 'string') {
    throw new Error('Panel returned malformed chisel credential payload');
  }
  return {
    user: parsed.user,
    password: parsed.password,
    createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : null,
  };
}

/**
 * Fetch this agent's chisel tunnel-server credential from the panel.
 *
 * Returns `{ user, password, createdAt }`. The agent hands the credential to
 * its chisel client through the environment, never in process arguments.
 * Identifies the agent strictly via the mTLS cert; the panel does not accept
 * a label query parameter.
 *
 * @param {object} config - Agent config (must use config-object form)
 * @returns {Promise<{ user: string, password: string, createdAt: string | null }>}
 */
export async function fetchChiselCredential(config) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/agents/me/chisel-credential`;
  try {
    const parsed = await callJson(config, { url });
    return parseChiselCredential(parsed);
  } catch (err) {
    throw new Error(
      `Failed to fetch chisel credential from panel. Details: ${err.stderr || err.message}`,
    );
  }
}

/**
 * Ask the panel to replace this agent's chisel credential and return the new
 * one. The panel allows it at most once every 10 minutes per agent.
 *
 * @param {object} config - Agent config
 * @returns {Promise<{ user: string, password: string, createdAt: string | null }>}
 */
export async function rotateChiselCredential(config) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/agents/me/chisel-credential/rotate`;
  try {
    const parsed = await callJson(config, { method: 'POST', url });
    return parseChiselCredential(parsed);
  } catch (err) {
    throw new Error(
      `Failed to rotate the chisel credential on the panel. Details: ${err.stderr || err.message}`,
    );
  }
}

/**
 * Validate a plugin config payload from the panel (`GET /api/agents/me/plugin-config/<route>`).
 * @param {unknown} parsed
 * @returns {{ plugin: string, port: number, secret: string, issuedAt: string, previousSecret?: string, previousIssuedAt?: string }}
 */
function parsePluginConfig(parsed) {
  if (
    !parsed ||
    typeof parsed.plugin !== 'string' ||
    typeof parsed.port !== 'number' ||
    typeof parsed.secret !== 'string' ||
    typeof parsed.issuedAt !== 'string'
  ) {
    throw new Error('Panel returned malformed plugin config payload');
  }
  return {
    plugin: parsed.plugin,
    port: parsed.port,
    secret: parsed.secret,
    issuedAt: parsed.issuedAt,
    ...(typeof parsed.previousSecret === 'string'
      ? {
          previousSecret: parsed.previousSecret,
          ...(typeof parsed.previousIssuedAt === 'string'
            ? { previousIssuedAt: parsed.previousIssuedAt }
            : {}),
        }
      : {}),
  };
}

/**
 * Fetch the config of an agent-hosted plugin hosted on this agent: the port
 * its agent half listens on and the installation secret. Only the hosting
 * agent's certificate (capability `plugin:<route>:host`) is admitted.
 *
 * @param {object} config - Agent config
 * @param {string} route - The plugin's route
 */
export async function fetchPluginConfig(config, route) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/agents/me/plugin-config/${encodeURIComponent(route)}`;
  try {
    const parsed = await callJson(config, { url });
    return parsePluginConfig(parsed);
  } catch (err) {
    throw new Error(
      `Failed to fetch the plugin config for "${route}" from panel. Details: ${err.stderr || err.message}`,
    );
  }
}

/**
 * Tell the panel this agent holds the plugin secret issued at `issuedAt`;
 * the panel's forwarder then signs with it and drops the previous one.
 *
 * @param {object} config - Agent config
 * @param {string} route
 * @param {string} issuedAt
 */
export async function acknowledgePluginConfig(config, route, issuedAt) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/agents/me/plugin-config/${encodeURIComponent(route)}/ack`;
  try {
    const parsed = await callJson(config, { method: 'POST', url, json: { issuedAt } });
    if (parsed?.acknowledged !== true) {
      throw new Error(
        `the panel now issues the secret of ${parsed?.secretIssuedAt ?? 'an unknown time'}`,
      );
    }
  } catch (err) {
    throw new Error(
      `Failed to acknowledge the plugin config for "${route}". Details: ${err.stderr || err.message}`,
    );
  }
}

/**
 * Ask the panel to broker a registry credential for an install on this
 * agent: a one-hour, read-only token owned by `agent:<label>`. `null` when
 * the panel has none configured (404) — the install then uses the public
 * registry. The token is for an isolated, throw-away npm userconfig only.
 *
 * @param {object} config - Agent config
 * @returns {Promise<{ registryUrl: string, scope: string, token: string, expiresAt: string, tokenId: string } | null>}
 */
export async function fetchRegistryCredential(config) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/agents/me/registry-credential`;
  let response;
  try {
    response = await callStatus(config, { url });
  } catch (err) {
    throw new Error(
      `Failed to fetch a registry credential from the panel. Details: ${err.stderr || err.message}`,
    );
  }
  if (response.status === 404) return null;
  if (response.status !== 200) {
    throw new Error(`The panel refused to broker a registry credential (HTTP ${response.status})`);
  }
  let parsed;
  try {
    parsed = JSON.parse(response.body);
  } catch {
    throw new Error('The panel returned a malformed registry credential');
  }
  if (
    !parsed ||
    typeof parsed.registryUrl !== 'string' ||
    typeof parsed.token !== 'string' ||
    typeof parsed.expiresAt !== 'string'
  ) {
    throw new Error('The panel returned a malformed registry credential');
  }
  return {
    registryUrl: parsed.registryUrl,
    scope: typeof parsed.scope === 'string' ? parsed.scope : '@lamalibre',
    // The scopes the registry serves — the relay's trusted publisher scopes
    // (relay 4.13+); absent from an older relay, which routed `scope` alone.
    scopes:
      Array.isArray(parsed.scopes) && parsed.scopes.length > 0 && parsed.scopes.every(isNpmScope)
        ? parsed.scopes
        : undefined,
    token: parsed.token,
    expiresAt: parsed.expiresAt,
    tokenId: typeof parsed.tokenId === 'string' ? parsed.tokenId : '',
  };
}

/**
 * Report this agent's host facts (OS, distribution, architecture, Node.js,
 * systemd, app host helper) — what the panel checks a plugin's
 * requirements against when it is hosted here. `'unsupported'` when the
 * panel has no such endpoint yet (404, a relay before 4.3).
 *
 * @param {object} config - Agent config
 * @param {import('@lamalibre/lamaste').HostFacts} facts
 * @returns {Promise<'ok' | 'unsupported'>}
 */
export async function putHostFacts(config, facts) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/agents/me/host-facts`;
  let response;
  try {
    response = await callStatus(config, { method: 'PUT', url, json: facts });
  } catch (err) {
    throw new Error(`Failed to report host facts. Details: ${err.stderr || err.message}`);
  }
  if (response.status === 404) return 'unsupported';
  if (response.status !== 200) {
    throw new Error(`The panel refused the host facts (HTTP ${response.status})`);
  }
  let parsed;
  try {
    parsed = JSON.parse(response.body);
  } catch {
    parsed = null;
  }
  if (parsed?.ok !== true) throw new Error('The panel answered the host facts unexpectedly');
  return 'ok';
}

/**
 * Fetch the public keys the relay signs with — relay assertions and the app
 * jobs the app host helper runs — and the label it knows this agent by
 * (`{ keys: [{ kid, publicKey }], agentLabel }`). The caller validates it
 * (`parseRelayKeysResponse`).
 *
 * @param {object} config - Agent config
 * @returns {Promise<unknown>}
 */
export async function fetchRelayKeys(config) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/agents/me/relay-keys`;
  try {
    return await callJson(config, { url });
  } catch (err) {
    throw new Error(`Failed to fetch the relay keys. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Fetch the tunnel list from the panel.
 * @param {object} config - Agent config object
 * @returns {Promise<{ tunnels: Array<{ id: string, subdomain: string, port: number }> }>}
 */
export async function fetchTunnels(config) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/tunnels`;
  try {
    return await callJson(config, { url });
  } catch (err) {
    throw new Error(
      `Failed to fetch tunnels from panel. ` + `Details: ${err.stderr || err.message}`,
    );
  }
}

/**
 * Fetch the list of static sites from the panel.
 * @param {object} config - Agent config object
 * @returns {Promise<{ sites: Array }>}
 */
export async function fetchSites(config) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/sites`;
  try {
    return await callJson(config, { url });
  } catch (err) {
    throw new Error(`Failed to fetch sites from panel. ` + `Details: ${err.stderr || err.message}`);
  }
}

/**
 * Create a new static site on the panel.
 * @param {object} config - Agent config object
 * @param {object} body - Site creation payload
 * @returns {Promise<object>}
 */
export async function createSite(config, body) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/sites`;
  try {
    return await callJson(config, { method: 'POST', url, json: body });
  } catch (err) {
    throw new Error(`Failed to create site on panel. ` + `Details: ${err.stderr || err.message}`);
  }
}

/**
 * Delete a static site from the panel.
 * @param {object} config - Agent config object
 * @param {string} siteId - Site UUID
 * @returns {Promise<object>}
 */
export async function deleteSite(config, siteId) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/sites/${encodeURIComponent(siteId)}`;
  try {
    return await callJson(config, { method: 'DELETE', url });
  } catch (err) {
    throw new Error(`Failed to delete site from panel. ` + `Details: ${err.stderr || err.message}`);
  }
}

/**
 * Fetch the file listing for a static site directory.
 * @param {object} config - Agent config object
 * @param {string} siteId - Site UUID
 * @param {string} [dirPath='.'] - Directory path to list
 * @returns {Promise<{ files: Array }>}
 */
export async function fetchSiteFiles(config, siteId, dirPath = '.') {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/sites/${encodeURIComponent(siteId)}/files?path=${encodeURIComponent(dirPath)}`;
  try {
    return await callJson(config, { url });
  } catch (err) {
    throw new Error(
      `Failed to fetch site files from panel. ` + `Details: ${err.stderr || err.message}`,
    );
  }
}

/**
 * Upload files to a static site directory.
 * @param {object} config - Agent config object
 * @param {string} siteId - Site UUID
 * @param {string} dirPath - Target directory path
 * @param {string[]} localFilePaths - Array of absolute local file paths
 * @returns {Promise<object>}
 */
export async function uploadSiteFiles(config, siteId, dirPath, localFilePaths) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/sites/${encodeURIComponent(siteId)}/files?path=${encodeURIComponent(dirPath)}`;
  try {
    const { contentType, body } = await multipartFiles(localFilePaths);
    const response = await panelRequest(
      config,
      { method: 'POST', url, headers: { 'Content-Type': contentType }, body, timeoutMs: 300_000 },
      AGENT_DIR,
    );
    const text = response.body.toString('utf8');
    if (response.status < 200 || response.status > 299) {
      throw new PanelHttpError(response.status, text);
    }
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Failed to upload files to site. ` + `Details: ${err.stderr || err.message}`);
  }
}

/**
 * Delete a file from a static site.
 * @param {object} config - Agent config object
 * @param {string} siteId - Site UUID
 * @param {string} filePath - Path of the file to delete
 * @returns {Promise<object>}
 */
export async function deleteSiteFile(config, siteId, filePath) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/sites/${encodeURIComponent(siteId)}/files`;
  try {
    return await callJson(config, { method: 'DELETE', url, json: { path: filePath } });
  } catch (err) {
    throw new Error(
      `Failed to delete site file from panel. ` + `Details: ${err.stderr || err.message}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Ticket system API functions
// ---------------------------------------------------------------------------

// --- Ticket API functions ---
// These use config-object only (no dual positional args). The ticket system is new
// and only called from code that already uses config objects, so the legacy positional
// calling convention used by older functions above is not needed here.

/**
 * Fetch pending tickets from the agent's inbox.
 * @param {object} config - Agent config object
 * @returns {Promise<{ tickets: Array }>}
 */
export async function fetchTicketInbox(config) {
  const url = `${config.panelUrl}/api/tickets/inbox`;
  try {
    return await callJson(config, { url });
  } catch (err) {
    throw new Error(`Failed to fetch ticket inbox. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Validate a ticket from the inbox.
 * @param {object} config - Agent config object
 * @param {string} ticketId - The ticket ID to validate
 * @returns {Promise<object>}
 */
export async function validateTicket(config, ticketId) {
  const url = `${config.panelUrl}/api/tickets/validate`;
  try {
    return await callJson(config, { method: 'POST', url, json: { ticketId } });
  } catch (err) {
    throw new Error(`Failed to validate ticket. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Register an instance for a ticket scope.
 * @param {object} config - Agent config object
 * @param {string} scope - The scope capability (e.g. "shell:connect")
 * @param {object} transport - Transport configuration
 * @returns {Promise<object>}
 */
export async function registerTicketInstance(config, scope, transport) {
  const url = `${config.panelUrl}/api/tickets/instances`;
  try {
    return await callJson(config, { method: 'POST', url, json: { scope, transport } });
  } catch (err) {
    throw new Error(`Failed to register ticket instance. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Send an instance heartbeat.
 * @param {object} config - Agent config object
 * @param {string} instanceId - The instance ID
 * @returns {Promise<object>}
 */
export async function sendInstanceHeartbeat(config, instanceId) {
  const url = `${config.panelUrl}/api/tickets/instances/${encodeURIComponent(instanceId)}/heartbeat`;
  try {
    return await callJson(config, { method: 'POST', url });
  } catch (err) {
    throw new Error(`Failed to send instance heartbeat. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Request a ticket for a target agent.
 * @param {object} config - Agent config object
 * @param {string} scope - Capability scope
 * @param {string} instanceId - The instance ID
 * @param {string} target - Target agent label
 * @returns {Promise<object>}
 */
export async function requestTicket(config, scope, instanceId, target) {
  const url = `${config.panelUrl}/api/tickets`;
  try {
    return await callJson(config, { method: 'POST', url, json: { scope, instanceId, target } });
  } catch (err) {
    throw new Error(`Failed to request ticket. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Report a session creation to the panel. Session ID is generated server-side.
 * @param {object} config - Agent config object
 * @param {string} ticketId - The ticket ID
 * @returns {Promise<{ ok: boolean, session: object }>}
 */
export async function reportSessionCreation(config, ticketId) {
  const url = `${config.panelUrl}/api/tickets/sessions`;
  try {
    return await callJson(config, { method: 'POST', url, json: { ticketId } });
  } catch (err) {
    throw new Error(`Failed to report session creation. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Send a session heartbeat to the panel for re-validation.
 * @param {object} config - Agent config object
 * @param {string} sessionId - The session ID
 * @returns {Promise<{ authorized: boolean, reason?: string }>}
 */
export async function sendSessionHeartbeat(config, sessionId) {
  const url = `${config.panelUrl}/api/tickets/sessions/${encodeURIComponent(sessionId)}/heartbeat`;
  try {
    return await callJson(config, { method: 'POST', url });
  } catch (err) {
    throw new Error(`Failed to send session heartbeat. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Update session status on the panel.
 * @param {object} config - Agent config object
 * @param {string} sessionId - The session ID
 * @param {string} status - New status: 'active' or 'grace'
 * @returns {Promise<object>}
 */
export async function updateSessionStatus(config, sessionId, status) {
  const url = `${config.panelUrl}/api/tickets/sessions/${encodeURIComponent(sessionId)}`;
  try {
    return await callJson(config, { method: 'PATCH', url, json: { status } });
  } catch (err) {
    throw new Error(`Failed to update session status. Details: ${err.stderr || err.message}`);
  }
}

/**
 * The curl arguments of an unauthenticated JSON POST (`curlPostUnauthenticated`).
 * The body is not among them: curl reads it on stdin (`--data-binary @-`).
 * It carries the enrollment token, and other local users can read a
 * process's command line (`ps`, `/proc/<pid>/cmdline`). Exported for tests.
 *
 * Do NOT use -f — it swallows the response body on 4xx/5xx errors, and the
 * caller needs the server's JSON error message.
 *
 * `-q` first: no `.curlrc` applies (a `cert`, `insecure` or `proxy` line
 * there would reach this call too).
 *
 * @param {string} url - Full URL
 * @param {{ panelServerPubkeySha256?: string, panelUrl?: string } | null} [pinSource]
 * @returns {string[]}
 */
export function unauthenticatedPostArgs(url, pinSource) {
  return [
    '-q',
    '-s',
    '--max-time',
    '30',
    ...tlsVerifyArgs(pinSource),
    '-w',
    '\n%{http_code}',
    '-X',
    'POST',
    '-H',
    'Content-Type: application/json',
    '--data-binary',
    '@-',
    url,
  ];
}

/**
 * Execute an unauthenticated curl POST to a panel URL.
 * Used for the enrollment endpoint which doesn't require mTLS.
 *
 * The optional `pinSource` carries `panelServerPubkeySha256` — when provided
 * (typically a pin captured by `fetchPanelServerCertDigests` before the very
 * first lookup call) curl pins the panel's public key, defeating MITM during
 * the rest of the enrollment flow. Without a pin, we fall back to `-k`
 * (true TOFU on the first contact only).
 *
 * @param {string} url - Full URL
 * @param {object} body - JSON body, sent on curl's stdin
 * @param {{ panelServerPubkeySha256?: string, panelUrl?: string } | null} [pinSource]
 * @returns {Promise<object>}
 */
export async function curlPostUnauthenticated(url, body, pinSource) {
  const args = unauthenticatedPostArgs(url, pinSource);
  // The curl on the PATH, not the verified one: it presents no certificate.
  assertNoCurlCertificateOption(args);
  try {
    const { stdout } = await execa('curl', args, {
      input: JSON.stringify(body),
    });
    // stdout ends with \n<status_code>
    const lines = stdout.trimEnd().split('\n');
    const httpCode = parseInt(lines.pop(), 10);
    const responseBody = lines.join('\n');

    if (!responseBody) {
      throw new Error(`Empty response from ${url} (HTTP ${httpCode})`);
    }

    const parsed = JSON.parse(responseBody);

    if (httpCode >= 400) {
      throw new Error(parsed.error || `HTTP ${httpCode}`);
    }

    return parsed;
  } catch (err) {
    if (err.message && !err.message.startsWith('Request to')) {
      throw err;
    }
    throw new Error(`Request to ${url} failed. Details: ${err.stderr || err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Agent panel tunnel operations
// ---------------------------------------------------------------------------

/**
 * One authenticated JSON call to the panel (`{ method, url, json }`), for
 * commands that call an endpoint this module has no function for. A 2xx
 * answer is parsed; anything else is a `PanelHttpError`.
 *
 * @param {object} config - Agent config with auth credentials
 * @param {{ method?: string, url: string, json?: unknown }} request
 * @returns {Promise<any>}
 */
export function panelCallJson(config, request) {
  return callJson(config, request);
}

/**
 * Request the panel server to expose the agent's management panel.
 * Creates a panel tunnel with mTLS nginx vhost.
 *
 * @param {object} config - Agent config
 * @param {number} port - Local panel server port
 * @returns {Promise<object>}
 */
export async function exposePanelTunnel(config, port) {
  const url = `${config.panelUrl}/api/tunnels/expose-panel`;
  try {
    return await callJson(config, { method: 'POST', url, json: { port } });
  } catch (err) {
    throw new Error(`Failed to expose panel tunnel. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Request the panel server to retract (remove) the agent's panel tunnel.
 *
 * @param {object} config - Agent config
 * @returns {Promise<object>}
 */
export async function retractPanelTunnel(config) {
  const url = `${config.panelUrl}/api/tunnels/retract-panel`;
  try {
    return await callJson(config, { method: 'DELETE', url });
  } catch (err) {
    throw new Error(`Failed to retract panel tunnel. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Check the status of the agent's panel tunnel.
 *
 * @param {object} config - Agent config
 * @returns {Promise<{ enabled: boolean, fqdn: string | null, port: number | null }>}
 */
export async function fetchPanelTunnelStatus(config) {
  const url = `${config.panelUrl}/api/tunnels/agent-panel-status`;
  try {
    return await callJson(config, { url });
  } catch (err) {
    throw new Error(`Failed to fetch panel tunnel status. Details: ${err.stderr || err.message}`);
  }
}

/**
 * Report the result of an agent job (a lifecycle hook call this agent made
 * to its agent half, or an app job run through the app host helper) to the
 * panel. Hosting-agent certificate only.
 *
 * @param {object} config - Agent config
 * @param {string} id - The job id from agent-config `agentJobs`
 * @param {import('@lamalibre/lamaste').AgentJobResult} result
 */
export async function reportJobResult(config, id, result) {
  const panelUrl = resolvePanelUrl(config);
  const url = `${panelUrl}/api/agents/me/jobs/${encodeURIComponent(id)}/result`;
  try {
    const parsed = await callJson(config, { method: 'POST', url, json: result });
    if (parsed?.ok !== true) throw new Error(parsed?.error ?? 'the panel refused the result');
  } catch (err) {
    throw new Error(`Failed to report job ${id}. Details: ${err.stderr || err.message}`);
  }
}
