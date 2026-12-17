/**
 * The dependency objects the core tunnel workflows take
 * (`@lamalibre/lamaste/server` createTunnel, updateTunnel, ...), wired to the
 * daemon's nginx, certbot, chisel and state modules. Shared by the tunnel
 * routes and by agent revocation.
 */

import {
  writePublicVhost as writePublicVhostOf,
  writeGatekeeperVhost as writeGatekeeperVhostOf,
  removeAppVhost,
  enableAppVhost,
  disableAppVhost,
  writeAgentPanelVhost,
  removeAgentPanelVhost,
  enableAgentPanelVhost,
  disableAgentPanelVhost,
} from './nginx.js';
import { issueTunnelCert } from './certbot.js';
import { syncChisel } from './chisel.js';
import { nativeGuardOf, nativeHostOf } from './native-files.js';
import { readTunnels, writeTunnels } from './state.js';

/**
 * An `authenticated` or `restricted` tunnel's vhost, with what the host's
 * served native clients need (native-apps-design.md D6, R2): its
 * discovery document, a mobile client's association files and redirect
 * paths, the bearer refusal naming the document, and no `Authorization` to the
 * backend. A failed lookup fails the write — never a vhost without them.
 */
async function writeGatekeeperVhost(fqdn, domain, port, certPath, opts = {}) {
  return writeGatekeeperVhostOf(fqdn, domain, port, certPath, {
    ...opts,
    native: await nativeHostOf(fqdn),
    nativeGuard: await nativeGuardOf(fqdn),
  });
}

/**
 * A `public` tunnel's vhost, with the guard of a host that has a native
 * client (served or not — a public host's never is): no `Authorization` to
 * the backend, no `WWW-Authenticate` back (security review M1, L3).
 */
async function writePublicVhost(fqdn, domain, port, certPath, opts = {}) {
  return writePublicVhostOf(fqdn, domain, port, certPath, {
    ...opts,
    nativeGuard: await nativeGuardOf(fqdn),
  });
}

export const tunnelNginxDeps = Object.freeze({
  writePublicVhost,
  writeGatekeeperVhost,
  writeAgentPanelVhost,
  removeAppVhost,
  removeAgentPanelVhost,
  enableAppVhost,
  disableAppVhost,
  enableAgentPanelVhost,
  disableAgentPanelVhost,
});

export const tunnelCertbotDeps = Object.freeze({ issueTunnelCert });

export const tunnelChiselDeps = Object.freeze({ syncChisel });

export const tunnelStateDeps = Object.freeze({ readTunnels, writeTunnels });
