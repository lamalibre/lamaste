/**
 * How an agent's curl verifies its panel before presenting the agent's
 * client certificate — inside the TLS handshake, never after it (`-k` and
 * `--pinnedpubkey` are checked only after it; see `../panel-tls.ts`):
 *
 * - a panel at its IP address: its own certificate as curl's only CA
 *   (`--cacert`), the certificate whose key has the agent's pin
 *   (`panelServerCertificate`, stored at setup and `panel reset-pin`); no
 *   pin, no call;
 * - a panel at its domain: the system's CAs, and the pin as well when there
 *   is one.
 *
 * An agent set up before 4.17 has the pin only: {@link ensurePanelCertificate}
 * (run by every converge before its first authenticated call) fetches the
 * certificate through the pin on a connection that presents no client
 * certificate and stores it. Shared by `lamaste-agent` and `lamaste-agentd`.
 */

import { randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  assertCurlVerifiesInHandshake,
  fetchPanelCertificate,
  isIpPanelUrl,
  panelKeyPinOf,
} from '../panel-tls.js';
import type { AgentConfig } from './config.js';
import { updateAgentConfig } from './converge.js';

/** What the TLS arguments are read from: an agent config, or a setup in progress. */
export interface PanelPinSource {
  readonly panelServerPubkeySha256?: string | null | undefined;
  readonly panelServerCertificate?: string | null | undefined;
}

const PIN_RE = /^[A-Za-z0-9+/]{43}=$/;

function pinOf(source: PanelPinSource | null | undefined): string | null {
  const pin = source?.panelServerPubkeySha256;
  if (typeof pin !== 'string' || pin.length === 0) return null;
  if (!PIN_RE.test(pin)) throw new Error('panelServerPubkeySha256 is not a base64 SHA-256 digest');
  return pin;
}

/** Whether a stored certificate is readable and its key has `pin`. */
function certificateHasPin(certificate: unknown, pin: string): certificate is string {
  if (typeof certificate !== 'string' || certificate.length === 0) return false;
  try {
    return panelKeyPinOf(certificate) === pin;
  } catch {
    return false;
  }
}

const fetched = new Map<string, Promise<string>>();

/**
 * The certificate of the IP panel at `origin` whose key has `pin`: `stored`
 * when it has, else fetched through the pin (once per process and origin).
 */
export function pinnedPanelCertificate(
  origin: string,
  pin: string,
  stored?: string | null,
): Promise<string> {
  if (certificateHasPin(stored, pin)) return Promise.resolve(stored);
  const key = `${origin} ${pin}`;
  let pending = fetched.get(key);
  if (!pending) {
    pending = fetchPanelCertificate(origin, pin);
    fetched.set(key, pending);
    pending.catch(() => fetched.delete(key));
  }
  return pending;
}

/** curl's TLS arguments for one authenticated call, and the cleanup of its CA file. */
export interface PanelCurlTls {
  readonly args: string[];
  cleanup(): Promise<void>;
}

/**
 * Check the installed curl verifies in the handshake (core
 * `assertCurlVerifiesInHandshake`), then build curl's TLS arguments for a
 * call to `url` that presents the agent's client certificate. An IP panel's
 * CA goes into a 0600 file in `dir`, named like a curl config file so a
 * start-up sweep (`sweepStaleCurlConfigs`) removes one a crash left behind.
 */
export async function authenticatedPanelCurlTls(
  url: string,
  source: PanelPinSource | null | undefined,
  dir: string,
): Promise<PanelCurlTls> {
  await assertCurlVerifiesInHandshake();
  const pin = pinOf(source);
  const pinArgs = pin ? ['--pinnedpubkey', `sha256//${pin}`] : [];
  if (!isIpPanelUrl(url)) return { args: pinArgs, cleanup: async () => {} };
  const origin = new URL(url).origin;
  if (!pin) {
    throw new Error(
      `No TLS key is pinned for the panel at ${origin}, so it cannot be verified before the client ` +
        'certificate is presented. Run `lamaste-agent panel reset-pin` or set the agent up again.',
    );
  }
  const certificate = await pinnedPanelCertificate(origin, pin, source?.panelServerCertificate);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const caPath = path.join(dir, `.curl-config-${randomBytes(8).toString('hex')}.ca.tmp`);
  await writeFile(caPath, certificate, { flag: 'wx', mode: 0o600 });
  return {
    args: ['--cacert', caPath, ...pinArgs],
    cleanup: () => unlink(caPath).catch(() => {}),
  };
}

/** Injected in tests. */
export interface EnsurePanelCertificateDeps {
  fetchCertificate?: (origin: string, pin: string) => Promise<string>;
  update?: (
    label: string,
    mutate: (config: AgentConfig) => AgentConfig | void,
  ) => Promise<AgentConfig>;
}

/**
 * Store the panel's certificate in an agent that has the pin but not the
 * certificate (set up before 4.17), or whose stored certificate no longer
 * has the pin: fetched through the pin on a connection that presents no
 * client certificate, written under the agent lock, and only while the
 * config still holds that pin. A panel at its domain, or an agent with no
 * pin, is left as it is. Resolves with the config to use.
 */
export async function ensurePanelCertificate(
  label: string,
  config: AgentConfig,
  deps: EnsurePanelCertificateDeps = {},
): Promise<AgentConfig> {
  if (typeof config.panelUrl !== 'string' || !isIpPanelUrl(config.panelUrl)) return config;
  const pin = pinOf(config);
  if (!pin || certificateHasPin(config.panelServerCertificate, pin)) return config;
  const certificate = await (deps.fetchCertificate ?? fetchPanelCertificate)(
    new URL(config.panelUrl).origin,
    pin,
  );
  return (deps.update ?? updateAgentConfig)(label, (current) => {
    if (current.panelServerPubkeySha256 === pin) current.panelServerCertificate = certificate;
  });
}
