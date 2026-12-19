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
 * An agent set up before 5.0 has the pin only: {@link ensurePanelCertificate}
 * (run by every converge before its first authenticated call) fetches the
 * certificate through the pin on a connection that presents no client
 * certificate and stores it. Shared by `lamaste-agent` and `lamaste-agentd`.
 *
 * A panel whose certificate was re-issued with the same key (the pin still
 * holds) is followed: converge stores the certificate the panel now
 * presents, and a call that curl refuses with exit 60 fetches it through
 * the pin and is retried once ({@link runWithPanelCurlTls}). A panel that
 * presents another key, or a certificate that does not verify even as the
 * one the pin admits, is refused, naming `lamaste-agent panel reset-pin`.
 */

import { X509Certificate, randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assertCurlVerifiesInHandshake } from '../curl-probe.js';
import type { VerifiedCurl } from '../curl-probe.js';
import type { HelperVerdict } from '@lamalibre/lamaste-tls';
import {
  CURL_PEER_FAILED_VERIFICATION,
  assertTlsHelperNotRefused,
  isUntrustedServerError,
} from '../tls-transport.js';
import { fetchPanelCertificate, isIpPanelUrl, panelKeyPinOf } from '../panel-tls.js';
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
/** Certificates found re-issued (same key) by this process, by origin and pin. */
const renewed = new Map<string, string>();

/** curl's exit code for a server certificate that did not verify (core `tls-transport`). */
export { CURL_PEER_FAILED_VERIFICATION };

/** The panel's certificate cannot be used to verify it: the remedy is in the message. */
export class PanelCertificateError extends Error {
  readonly code = 'panel_certificate';
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PanelCertificateError';
  }
}

const RESET_PIN = 'run `lamaste-agent panel reset-pin` after checking the key the panel presents';

/**
 * The certificate of the IP panel at `origin` whose key has `pin`: `stored`
 * when it has, else fetched through the pin (once per process and origin).
 */
export function pinnedPanelCertificate(
  origin: string,
  pin: string,
  stored?: string | null,
): Promise<string> {
  const key = `${origin} ${pin}`;
  const found = renewed.get(key);
  if (found !== undefined) return Promise.resolve(found);
  if (certificateHasPin(stored, pin)) return Promise.resolve(stored);
  let pending = fetched.get(key);
  if (!pending) {
    pending = fetchPanelCertificate(origin, pin);
    fetched.set(key, pending);
    pending.catch(() => fetched.delete(key));
  }
  return pending;
}

/** How a panel is verified for one authenticated call, whatever the transport. */
export interface PanelTrust {
  /** The certificate given as the only anchor (an IP panel), else null: the system's CAs. */
  readonly certificate: string | null;
  /** The pinned key, checked as well when there is one. */
  readonly pin: string | null;
}

/**
 * How a call to `url` that presents the agent's client certificate verifies the panel: an IP
 * panel by its own certificate (stored, or fetched through the pin) and the pin; a domain panel
 * by the system's CAs, and the pin when there is one. An IP panel without a pin is refused.
 */
export async function panelTrust(
  url: string,
  source: PanelPinSource | null | undefined,
): Promise<PanelTrust> {
  const pin = pinOf(source);
  if (!isIpPanelUrl(url)) return { certificate: null, pin };
  const origin = new URL(url).origin;
  if (!pin) {
    throw new Error(
      `No TLS key is pinned for the panel at ${origin}, so it cannot be verified before the client ` +
        'certificate is presented. Run `lamaste-agent panel reset-pin` or set the agent up again.',
    );
  }
  return {
    certificate: await pinnedPanelCertificate(origin, pin, source?.panelServerCertificate),
    pin,
  };
}

/** curl's TLS arguments for one authenticated call, and the cleanup of its CA file. */
export interface PanelCurlTls {
  readonly args: string[];
  /** The curl seen to verify in the handshake: the call executes exactly it (`curl.command`). */
  readonly curl: VerifiedCurl;
  /** The certificate given to curl as its only CA (an IP panel), else null. */
  readonly certificate: string | null;
  cleanup(): Promise<void>;
}

async function curlTlsFor(
  trust: PanelTrust,
  curl: VerifiedCurl,
  dir: string,
): Promise<PanelCurlTls> {
  const pinArgs = trust.pin ? ['--pinnedpubkey', `sha256//${trust.pin}`] : [];
  if (trust.certificate === null) {
    return { args: pinArgs, curl, certificate: null, cleanup: async () => {} };
  }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const caPath = path.join(dir, `.curl-config-${randomBytes(8).toString('hex')}.ca.tmp`);
  await writeFile(caPath, trust.certificate, { flag: 'wx', mode: 0o600 });
  return {
    args: ['--cacert', caPath, ...pinArgs],
    curl,
    certificate: trust.certificate,
    cleanup: () => unlink(caPath).catch(() => {}),
  };
}

/**
 * The curl on the PATH, once the probe has seen it verify inside the handshake — and never while
 * the lamaste-tls helper is refused (core's transport rule: nothing presents a certificate after a
 * refused verdict, whatever the transport).
 */
async function verifiedAgentCurl(
  dir: string,
  locate?: () => Promise<HelperVerdict>,
): Promise<VerifiedCurl> {
  await assertTlsHelperNotRefused(locate);
  return assertCurlVerifiesInHandshake('curl', { stateDir: dir });
}

/**
 * Check the installed curl verifies in the handshake (core
 * `assertCurlVerifiesInHandshake`), then build curl's TLS arguments for a
 * call to `url` that presents the agent's client certificate. An IP panel's
 * CA goes into a 0600 file in `dir`, named like a curl config file so a
 * start-up sweep (`sweepStaleCurlConfigs`) removes one a crash left behind.
 *
 * Throws the refused `TlsHelperError` when the lamaste-tls helper is refused, before curl runs.
 *
 * @deprecated Since 5.1 the agent's calls go through `panelRequest`, which takes the
 *   lamaste-tls helper when it is verified. Kept for callers outside Lamaste that run curl.
 */
export async function authenticatedPanelCurlTls(
  url: string,
  source: PanelPinSource | null | undefined,
  dir: string,
  deps: Pick<RunWithPanelCurlTlsDeps, 'locate'> = {},
): Promise<PanelCurlTls> {
  return curlTlsFor(await panelTrust(url, source), await verifiedAgentCurl(dir, deps.locate), dir);
}

/** The same certificate, whatever its PEM layout. */
function sameCertificate(a: string, b: string): boolean {
  try {
    return new X509Certificate(a).raw.equals(new X509Certificate(b).raw);
  } catch {
    return false;
  }
}

/** Injected in tests. */
export interface RunWithPanelCurlTlsDeps {
  fetchCertificate?: (origin: string, pin: string) => Promise<string>;
  /** The helper's locator, `locateTlsHelper` by default (the deprecated curl paths only). */
  locate?: () => Promise<HelperVerdict>;
}

/**
 * Run one authenticated call to `url` with the trust of {@link panelTrust}, over any transport.
 * When the server's certificate does not verify against an IP panel's stored certificate (curl's
 * exit 60, the helper's `untrusted`: core `isUntrustedServerError`), the certificate the panel
 * presents now is fetched through the pin, on a connection that presents nothing:
 *
 * - another certificate with the pinned key (re-issued): kept for this
 *   process, and the call is retried once with it (converge stores it);
 * - another key, or the same certificate: {@link PanelCertificateError},
 *   naming the remedy. A certificate the pin admits that still does not
 *   verify (expired, not made for this address) is refused the same way.
 *
 * A pin the panel's key fails (curl's exit 90, the helper's `pin`) is not followed.
 */
export async function runWithPanelTrust<T>(
  url: string,
  source: PanelPinSource | null | undefined,
  run: (trust: PanelTrust) => Promise<T>,
  deps: RunWithPanelCurlTlsDeps = {},
): Promise<T> {
  const first = await panelTrust(url, source);
  let refused: unknown;
  try {
    return await run(first);
  } catch (err) {
    if (!isUntrustedServerError(err) || first.certificate === null) throw err;
    refused = err;
  }
  const origin = new URL(url).origin;
  // A certificate is used only with a pin (panelTrust).
  const pin = first.pin as string;
  let current: string;
  try {
    current = await (deps.fetchCertificate ?? fetchPanelCertificate)(origin, pin);
  } catch (err) {
    throw new PanelCertificateError(
      `The panel at ${origin} did not verify against its stored certificate, and reading the one ` +
        `it presents now failed: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }
  const unverifiable = (): PanelCertificateError =>
    new PanelCertificateError(
      `The panel at ${origin} presents the pinned key, but its certificate does not verify ` +
        "(expired, or not made for this address). Check the server's " +
        `/etc/lamalibre/lamaste/pki/self-signed.pem, then ${RESET_PIN}.`,
      { cause: refused },
    );
  if (sameCertificate(current, first.certificate)) throw unverifiable();
  const key = `${origin} ${pin}`;
  renewed.set(key, current);
  fetched.set(key, Promise.resolve(current));
  try {
    return await run(await panelTrust(url, source));
  } catch (err) {
    if (isUntrustedServerError(err)) throw unverifiable();
    throw err;
  }
}

/**
 * {@link runWithPanelTrust} over curl: each attempt checks the installed curl
 * (`assertCurlVerifiesInHandshake`) and gives it the TLS arguments of
 * {@link authenticatedPanelCurlTls}, removing the CA file afterwards. Throws the refused
 * `TlsHelperError` when the lamaste-tls helper is refused, before curl runs.
 *
 * @deprecated Since 5.1 the agent's calls go through `panelRequest`, which takes the lamaste-tls
 *   helper when it is verified. Kept for callers outside Lamaste that run curl.
 */
export async function runWithPanelCurlTls<T>(
  url: string,
  source: PanelPinSource | null | undefined,
  dir: string,
  run: (tlsArgs: string[], curl: VerifiedCurl) => Promise<T>,
  deps: RunWithPanelCurlTlsDeps = {},
): Promise<T> {
  return runWithPanelTrust(
    url,
    source,
    async (trust) => {
      const tls = await curlTlsFor(trust, await verifiedAgentCurl(dir, deps.locate), dir);
      try {
        return await run(tls.args, tls.curl);
      } finally {
        await tls.cleanup();
      }
    },
    deps,
  );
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
 * Store the certificate an IP panel presents now, fetched through the pin
 * on a connection that presents no client certificate, in an agent that
 * has the pin but not the certificate (set up before 5.0), whose stored
 * certificate no longer has the pin, or whose panel re-issued its
 * certificate with the same key. Written under the agent lock, and only
 * while the config still holds that pin. When a stored certificate has the
 * pin and the panel cannot be read now, the stored one is kept (the call
 * that follows reports the panel). A panel at its domain, or an agent with
 * no pin, is left as it is. Resolves with the config to use.
 */
export async function ensurePanelCertificate(
  label: string,
  config: AgentConfig,
  deps: EnsurePanelCertificateDeps = {},
): Promise<AgentConfig> {
  if (typeof config.panelUrl !== 'string' || !isIpPanelUrl(config.panelUrl)) return config;
  const pin = pinOf(config);
  if (!pin) return config;
  const stored = config.panelServerCertificate;
  const usable = certificateHasPin(stored, pin);
  let certificate: string;
  try {
    certificate = await (deps.fetchCertificate ?? fetchPanelCertificate)(
      new URL(config.panelUrl).origin,
      pin,
    );
  } catch (err) {
    if (usable) return config;
    throw err;
  }
  if (usable && sameCertificate(certificate, stored)) return config;
  return (deps.update ?? updateAgentConfig)(label, (current) => {
    if (current.panelServerPubkeySha256 === pin) current.panelServerCertificate = certificate;
  });
}
