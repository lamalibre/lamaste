/**
 * Authenticated HTTP proxy to the Lamaste panel server.
 *
 * Every request presents the agent's certificate (P12 or macOS Keychain)
 * through core's transport (`@lamalibre/lamaste/agent` `panelRequest`): the
 * lamaste-tls helper when it is verified, else curl behind the probe (the
 * P12 password in a 0600 config file, never in process arguments), the panel
 * verified inside the TLS handshake either way.
 *
 * Extracted from lamaste-agent/src/lib/panel-api.js — only the functions
 * needed by the daemon's REST API routes are included here.
 */

import { isNpmScope } from '@lamalibre/lamaste';
import {
  agentDataDir,
  panelJson,
  panelRequest,
  sweepStaleCurlConfigs,
} from '@lamalibre/lamaste/agent';

/**
 * Resolve and validate the panel URL from a config object.
 * Enforces HTTPS and strips trailing slashes.
 * @param {object} config
 * @returns {string}
 */
function resolvePanelUrl(config) {
  const parsed = new URL(config.panelUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error(`Panel URL must use HTTPS, got: ${parsed.protocol}`);
  }
  let href = parsed.href;
  while (href.endsWith('/')) href = href.slice(0, -1);
  return href;
}

// ---------------------------------------------------------------------------
// Panel API functions used by daemon routes
// ---------------------------------------------------------------------------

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
 * Create a panel API client bound to a specific agent label.
 * Cleans up stale curl configs on creation.
 *
 * @param {string} label - Agent label
 * @returns {PanelApiClient}
 */
export function createPanelApiClient(label) {
  const baseDir = agentDataDir(label);
  // Curl configs a crash left behind (only stale ones: a request may be in flight).
  sweepStaleCurlConfigs(baseDir);

  return {
    /**
     * One authenticated JSON call whose answer is passed on as it came:
     * `{ status, body }` with the panel's status and its parsed JSON body
     * (`null` when empty). A body that is not JSON is refused.
     * @param {object} config
     * @param {{ method?: string, url: string, json?: unknown }} request
     * @returns {Promise<{ status: number, body: unknown }>}
     */
    async panelForwardJson(config, { json, ...request }) {
      const response = await panelRequest(
        config,
        json === undefined
          ? request
          : {
              ...request,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(json),
            },
        baseDir,
      );
      const text = response.body.toString('utf8');
      let body = null;
      if (text.trim() !== '') {
        try {
          body = JSON.parse(text);
        } catch {
          throw new Error(
            `The panel answered HTTP ${response.status} with a body that is not JSON`,
          );
        }
      }
      return { status: response.status, body };
    },

    /**
     * Fetch the tunnel list from the panel.
     * @param {object} config
     * @returns {Promise<object>}
     */
    async fetchTunnels(config) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/tunnels`;
      try {
        return await panelJson(config, { url }, baseDir);
      } catch (err) {
        throw new Error(
          `Failed to fetch tunnels from panel. Details: ${err.stderr || err.message}`,
        );
      }
    },

    /**
     * Fetch the platform-agnostic agent config from the panel.
     * @param {object} config
     * @returns {Promise<object>}
     */
    async fetchAgentConfig(config) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/tunnels/agent-config`;
      try {
        return await panelJson(config, { url }, baseDir);
      } catch (err) {
        throw new Error(
          `Failed to fetch agent config from panel. Details: ${err.stderr || err.message}`,
        );
      }
    },

    /**
     * Fetch this agent's chisel credential (`{ user, password, createdAt }`).
     * @param {object} config
     * @returns {Promise<{ user: string, password: string, createdAt: string | null }>}
     */
    async fetchChiselCredential(config) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/agents/me/chisel-credential`;
      try {
        return parseChiselCredential(await panelJson(config, { url }, baseDir));
      } catch (err) {
        throw new Error(
          `Failed to fetch chisel credential from panel. Details: ${err.stderr || err.message}`,
        );
      }
    },

    /**
     * Fetch the config of an agent-hosted plugin hosted on this agent (port
     * and installation secret). Hosting-agent certificate only.
     * @param {object} config
     * @param {string} route
     * @returns {Promise<{ plugin: string, port: number, secret: string, issuedAt: string, previousSecret?: string, previousIssuedAt?: string }>}
     */
    async fetchPluginConfig(config, route) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/agents/me/plugin-config/${encodeURIComponent(route)}`;
      let parsed;
      try {
        parsed = await panelJson(config, { url }, baseDir);
      } catch (err) {
        throw new Error(
          `Failed to fetch the plugin config for "${route}" from panel. Details: ${err.stderr || err.message}`,
        );
      }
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
    },

    /**
     * Confirm to the panel that this agent holds the plugin secret issued
     * at `issuedAt`.
     * @param {object} config
     * @param {string} route
     * @param {string} issuedAt
     */
    async acknowledgePluginConfig(config, route, issuedAt) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/agents/me/plugin-config/${encodeURIComponent(route)}/ack`;
      let parsed;
      try {
        parsed = await panelJson(config, { method: 'POST', url, json: { issuedAt } }, baseDir);
      } catch (err) {
        throw new Error(
          `Failed to acknowledge the plugin config for "${route}". Details: ${err.stderr || err.message}`,
        );
      }
      if (parsed?.acknowledged !== true) {
        throw new Error(
          `Failed to acknowledge the plugin config for "${route}": the panel now issues the secret of ${parsed?.secretIssuedAt ?? 'an unknown time'}`,
        );
      }
    },

    /**
     * Ask the panel for a short-lived npm registry credential for one
     * plugin install. Returns `null` when the panel has none configured
     * (HTTP 404) — the install then uses the public registry.
     * @param {object} config
     * @returns {Promise<{ registryUrl: string, scope: string, token: string, expiresAt: string, tokenId: string } | null>}
     */
    async fetchRegistryCredential(config) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/agents/me/registry-credential`;
      let status;
      let body;
      try {
        const response = await panelRequest(config, { url }, baseDir);
        status = response.status;
        body = response.body.toString('utf8');
      } catch (err) {
        throw new Error(
          `Failed to fetch registry credential from panel. Details: ${err.stderr || err.message}`,
        );
      }
      if (status === 404) return null;
      let parsed;
      try {
        parsed = JSON.parse(body);
      } catch {
        throw new Error(`Panel returned a malformed registry credential (HTTP ${status})`);
      }
      if (status !== 200) {
        throw new Error(
          `Panel refused to broker a registry credential (HTTP ${status}): ${parsed?.error ?? body}`,
        );
      }
      if (
        !parsed ||
        typeof parsed.registryUrl !== 'string' ||
        typeof parsed.token !== 'string' ||
        typeof parsed.expiresAt !== 'string'
      ) {
        throw new Error('Panel returned malformed registry credential payload');
      }
      return {
        registryUrl: parsed.registryUrl,
        scope: typeof parsed.scope === 'string' ? parsed.scope : '@lamalibre',
        // The scopes the registry serves — the relay's trusted publisher scopes
        // (relay 4.13+); absent from an older relay, which routed `scope` alone.
        scopes:
          Array.isArray(parsed.scopes) &&
          parsed.scopes.length > 0 &&
          parsed.scopes.every(isNpmScope)
            ? parsed.scopes
            : undefined,
        token: parsed.token,
        expiresAt: parsed.expiresAt,
        tokenId: typeof parsed.tokenId === 'string' ? parsed.tokenId : '',
      };
    },

    /**
     * Replace this agent's chisel credential on the panel and return the new one.
     * @param {object} config
     * @returns {Promise<{ user: string, password: string, createdAt: string | null }>}
     */
    async rotateChiselCredential(config) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/agents/me/chisel-credential/rotate`;
      try {
        return parseChiselCredential(await panelJson(config, { method: 'POST', url }, baseDir));
      } catch (err) {
        throw new Error(
          `Failed to rotate the chisel credential on the panel. Details: ${err.stderr || err.message}`,
        );
      }
    },

    /**
     * Request the panel to expose the agent's management panel tunnel.
     * @param {object} config
     * @param {number} port
     * @returns {Promise<object>}
     */
    async exposePanelTunnel(config, port) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/tunnels/expose-panel`;
      try {
        return await panelJson(config, { method: 'POST', url, json: { port } }, baseDir);
      } catch (err) {
        throw new Error(`Failed to expose panel tunnel. Details: ${err.stderr || err.message}`);
      }
    },

    /**
     * Request the panel to retract the agent's panel tunnel.
     * @param {object} config
     * @returns {Promise<object>}
     */
    async retractPanelTunnel(config) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/tunnels/retract-panel`;
      try {
        return await panelJson(config, { method: 'DELETE', url }, baseDir);
      } catch (err) {
        throw new Error(`Failed to retract panel tunnel. Details: ${err.stderr || err.message}`);
      }
    },

    /**
     * Fetch this agent's capabilities and allowedSites from the panel.
     * Used by the daemon to enforce per-route capability checks against
     * mTLS callers presenting an `agent:<label>` cert. The panel route
     * derives identity from the cert CN — no client-controlled label.
     *
     * @param {object} config
     * @returns {Promise<{ capabilities: string[], allowedSites: string[], role: string }>}
     */
    async fetchSelfCapabilities(config) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/agents/me/capabilities`;
      try {
        const parsed = await panelJson(config, { url }, baseDir);
        // Defensive shape check — bad upstream responses must not produce
        // capability bypass (e.g. an unexpected null becoming "all caps").
        const capabilities = Array.isArray(parsed?.capabilities) ? parsed.capabilities : [];
        const allowedSites = Array.isArray(parsed?.allowedSites) ? parsed.allowedSites : [];
        const role = typeof parsed?.role === 'string' ? parsed.role : 'agent';
        return { capabilities, allowedSites, role };
      } catch (err) {
        throw new Error(`Failed to fetch self capabilities. Details: ${err.stderr || err.message}`);
      }
    },

    /**
     * Fetch the public keys relay assertions are signed with
     * (`{ keys: [{ kid, publicKey }] }`). The caller validates each key.
     * @param {object} config
     * @returns {Promise<unknown>}
     */
    async fetchRelayKeys(config) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/agents/me/relay-keys`;
      try {
        return await panelJson(config, { url }, baseDir);
      } catch (err) {
        throw new Error(`Failed to fetch relay keys. Details: ${err.stderr || err.message}`);
      }
    },

    /**
     * Check the status of the agent's panel tunnel.
     * @param {object} config
     * @returns {Promise<{ enabled: boolean, fqdn: string | null, port: number | null }>}
     */
    async fetchPanelTunnelStatus(config) {
      const panelUrl = resolvePanelUrl(config);
      const url = `${panelUrl}/api/tunnels/agent-panel-status`;
      try {
        return await panelJson(config, { url }, baseDir);
      } catch (err) {
        throw new Error(
          `Failed to fetch panel tunnel status. Details: ${err.stderr || err.message}`,
        );
      }
    },
  };
}

/**
 * @typedef {ReturnType<typeof createPanelApiClient>} PanelApiClient
 */
