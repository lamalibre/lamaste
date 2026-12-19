/**
 * One authenticated call from an agent to its panel, over the transport core chooses
 * (`chooseTlsTransport`: the `lamaste-tls` helper when it is verified, curl behind the probe when
 * the helper is absent or the identity is a macOS keychain one, a refusal when the helper is
 * refused), verifying the panel as {@link runWithPanelTrust} does: an IP panel by its own
 * certificate and the pin, a domain panel by the system's CAs and the pin when there is one, and
 * an IP panel's re-issued certificate followed through the pin. Shared by `lamaste-agent`,
 * `lamaste-agentd` and `create-lamaste-agent`.
 */

import {
  chooseTlsTransport,
  tlsRequest,
  type ChooseTlsTransportOptions,
  type TlsIdentity,
  type TlsResponse,
  type TlsTransport,
} from '../tls-transport.js';
import {
  runWithPanelTrust,
  type PanelPinSource,
  type RunWithPanelCurlTlsDeps,
} from './panel-curl-tls.js';

/** What an agent's authenticated call reads from its config (or a setup in progress). */
export interface PanelAuthConfig extends PanelPinSource {
  readonly authMethod?: 'p12' | 'keychain' | string | undefined;
  readonly p12Path?: string | undefined;
  readonly p12Password?: string | undefined;
  readonly keychainIdentity?: string | undefined;
}

/** The identity an agent config presents: its keychain identity, else its P12. */
export function agentTlsIdentity(config: PanelAuthConfig): TlsIdentity {
  if (config.authMethod === 'keychain') {
    if (typeof config.keychainIdentity !== 'string' || config.keychainIdentity.length === 0) {
      throw new Error('The agent uses a keychain identity but names none (keychainIdentity)');
    }
    return { kind: 'keychain', label: config.keychainIdentity };
  }
  if (typeof config.p12Path !== 'string' || config.p12Path.length === 0) {
    throw new Error('The agent config names no client certificate (p12Path)');
  }
  if (typeof config.p12Password !== 'string') {
    throw new Error('The agent config holds no P12 password (p12Password)');
  }
  return { kind: 'p12', path: config.p12Path, password: config.p12Password };
}

export interface PanelRequest {
  /** The panel URL, https. */
  readonly url: string;
  readonly method?: string | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly body?: string | Buffer | null | undefined;
  /** For the whole request (default 30 s). */
  readonly timeoutMs?: number | undefined;
  readonly maxResponseBytes?: number | undefined;
}

/** Injected in tests. */
export interface PanelRequestDeps extends RunWithPanelCurlTlsDeps {
  readonly choose?: (options: ChooseTlsTransportOptions) => Promise<TlsTransport>;
  readonly request?: typeof tlsRequest;
}

/**
 * Make one authenticated call to the panel. `stateDir` is a directory only this user writes
 * (0700): the curl probe's working directory, its kept verdicts, and curl's config and CA files.
 * Resolves with the HTTP status and body, whatever the status; throws when no answer came (the
 * panel not verified, the connection failed, the time ran out, the helper refused).
 */
export async function panelRequest(
  config: PanelAuthConfig,
  request: PanelRequest,
  stateDir: string,
  deps: PanelRequestDeps = {},
): Promise<TlsResponse> {
  const identity = agentTlsIdentity(config);
  const transport = await (deps.choose ?? chooseTlsTransport)({
    identity: identity.kind,
    stateDir,
  });
  const send = deps.request ?? tlsRequest;
  return runWithPanelTrust(
    request.url,
    config,
    (trust) =>
      send(
        transport,
        {
          ...request,
          trust: { anchorsPem: trust.certificate, pinSha256: trust.pin },
          identity,
        },
        stateDir,
      ),
    deps,
  );
}

/** A panel answer that is not 2xx, with the panel's `error` text when it gave one. */
export class PanelHttpError extends Error {
  readonly status: number;
  readonly body: string;
  constructor(status: number, body: string) {
    super(`The panel answered HTTP ${status}${panelErrorText(body)}`);
    this.name = 'PanelHttpError';
    this.status = status;
    this.body = body;
  }
}

/** `: <error>` from a JSON answer's `error` (one line, at most 300 characters), else nothing. */
function panelErrorText(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    const error =
      typeof parsed === 'object' && parsed !== null
        ? (parsed as { error?: unknown }).error
        : undefined;
    if (typeof error === 'string' && error.length > 0) {
      // eslint-disable-next-line no-control-regex
      return `: ${error.replace(/[\x00-\x1f\x7f]+/g, ' ').slice(0, 300)}`;
    }
  } catch {
    // Not JSON: the status alone.
  }
  return '';
}

/**
 * {@link panelRequest} for a JSON API: `json` (when given) is sent as the body with its content
 * type, a 2xx answer is parsed (an empty body is `null`), anything else is a
 * {@link PanelHttpError}.
 */
export async function panelJson(
  config: PanelAuthConfig,
  request: Omit<PanelRequest, 'body'> & { readonly json?: unknown },
  stateDir: string,
  deps: PanelRequestDeps = {},
): Promise<unknown> {
  const { json, ...rest } = request;
  const response = await panelRequest(
    config,
    json === undefined
      ? rest
      : {
          ...rest,
          headers: { 'Content-Type': 'application/json', ...(rest.headers ?? {}) },
          body: JSON.stringify(json),
        },
    stateDir,
    deps,
  );
  const text = response.body.toString('utf8');
  if (response.status < 200 || response.status > 299) {
    throw new PanelHttpError(response.status, text);
  }
  return text.length === 0 ? null : (JSON.parse(text) as unknown);
}
