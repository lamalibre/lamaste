/**
 * HTTP client for the Lamaste panel identity API.
 *
 * Makes authenticated HTTP requests to the panel's identity endpoints
 * using an undici Dispatcher configured with mTLS certificates.
 */

import { readFile } from 'node:fs/promises';
import {
  chooseTlsClient,
  nodeCompatibleConnector,
  type HelperUnavailable,
  type IdentityOptions,
  type TlsClientMode,
} from '@lamalibre/lamaste-tls';
import { Agent as UndiciAgent, fetch, type Dispatcher, type buildConnector } from 'undici';
import type { IdentityLogger, IdentityCertConfig, UserMetadata } from './types.js';
import { IdentityHttpError } from './types.js';

// ---------------------------------------------------------------------------
// Dispatcher factory
// ---------------------------------------------------------------------------

export interface CreateIdentityDispatcherOptions {
  /** PEM or P12 client certificate configuration. */
  readonly certs: IdentityCertConfig;
  /**
   * What verifies the panel's TLS server certificate — required, and the
   * only trust used: for a panel at its domain the public roots
   * (`tls.rootCertificates`), for a panel at its IP address the panel's own
   * self-signed certificate (an agent's `panelServerCertificate`). The
   * panel is always verified (`rejectUnauthorized: true`).
   */
  readonly ca: string | Buffer | readonly (string | Buffer)[];
  /**
   * Which TLS client connects (tls-client-helper-design.md, _Which transport a call uses_):
   * - `'auto'` (the default): the `lamaste-tls` helper when it can run here — the panel
   *   verified inside the handshake, before the client certificate is sent; Node's TLS client
   *   when the helper is `absent` (no build for this platform, the optional package not
   *   installed, no usable cache, a system that will not run it), with the residual described
   *   below;
   * - `'helper'`: the helper or nothing — creating the dispatcher throws a `TlsHelperError`
   *   (`code` `'ERR_LAMASTE_TLS'`, `lamasteTlsCode` `'absent'`, `reason`) when it is absent.
   *
   * In both modes a helper whose bytes or package are wrong (`refused`: `version`, `digest`,
   * `protocol`) throws `lamasteTlsCode` `'refused'`; Node's client is never used then.
   */
  readonly tlsClient?: TlsClientMode;
}

/** The dispatcher, with the TLS client it chose. */
export type IdentityDispatcher = UndiciAgent & {
  /** `'helper'`: verified inside the handshake. `'node'`: Node's TLS client (helper absent). */
  readonly lamasteTlsClient: 'helper' | 'node';
  /** Why the helper was not used (`'node'` only), else `null`. */
  readonly lamasteTlsAbsent: Pick<HelperUnavailable, 'reason' | 'detail'> | null;
};

/**
 * Create an undici dispatcher configured with mTLS client certificates.
 *
 * Supports both PEM (cert + key files) and P12 (single .p12 bundle). The
 * panel's server certificate is verified against `ca`, over TLS 1.3 only,
 * by the client `tlsClient` selects:
 * - the `lamaste-tls` helper verifies it inside the handshake, before the
 *   client certificate is sent, so a listener that holds the panel's
 *   address is shown nothing of the client's identity;
 * - Node's TLS client (`'auto'` with the helper absent) checks it once the
 *   handshake is over, so such a listener can still be shown the client
 *   certificate (its public identity: name, serial, validity) before the
 *   connection is refused — no private key and no request data reach it.
 * `lamasteTlsClient` says which was chosen. A failure carries the `code`
 * Node's own client gives for the same condition, on either client (the
 * helper's own code is `lamasteTlsCode`).
 *
 * The returned dispatcher can be passed to `IdentityClient` or used directly.
 * The caller is responsible for closing the dispatcher when done
 * (`await dispatcher.close()`).
 */
export async function createIdentityDispatcher(
  options: CreateIdentityDispatcherOptions,
): Promise<IdentityDispatcher> {
  const { certs } = options;
  const ca = panelTrust(options);
  const choice = await chooseTlsClient(options.tlsClient ?? 'auto');

  let identity: IdentityOptions;
  if ('p12Path' in certs) {
    const pfx = await readFile(certs.p12Path);
    if (pfx.length === 0) {
      throw new Error(`P12 certificate file is empty: ${certs.p12Path}`);
    }
    identity = { kind: 'p12', data: pfx, password: certs.p12Password };
  } else {
    const [cert, key] = await Promise.all([
      readFile(certs.certPath, 'utf-8'),
      readFile(certs.keyPath, 'utf-8'),
    ]);
    identity = { kind: 'pem', certChain: cert, key };
  }

  if (choice.client === 'helper') {
    // undici takes a Duplex from a custom connector (tls-client-helper-design.md, _The Node
    // side_); its types name a TLSSocket.
    const connect = nodeCompatibleConnector({
      ca,
      identity,
    }) as unknown as buildConnector.connector;
    const agent = new UndiciAgent({ connect });
    return Object.assign(agent, { lamasteTlsClient: 'helper' as const, lamasteTlsAbsent: null });
  }
  const verify = { ca, rejectUnauthorized: true, minVersion: 'TLSv1.3' } as const;
  const credentials =
    identity.kind === 'p12'
      ? { pfx: identity.data, passphrase: identity.password }
      : { cert: identity.certChain, key: identity.key };
  const agent = new UndiciAgent({ connect: { ...credentials, ...verify } });
  return Object.assign(agent, {
    lamasteTlsClient: 'node' as const,
    lamasteTlsAbsent: choice.absent,
  });
}

/**
 * The `ca` option, checked: present and non-empty. An option this SDK no
 * longer has (`rejectUnauthorized`, which defaulted to not verifying the
 * panel) is refused rather than ignored, so a caller still passing it
 * learns the panel is now always verified.
 */
function panelTrust(
  options: CreateIdentityDispatcherOptions,
): string | Buffer | (string | Buffer)[] {
  if ('rejectUnauthorized' in (options as object)) {
    throw new TypeError(
      'rejectUnauthorized is no longer an option: the panel is always verified against `ca`',
    );
  }
  const { ca } = options;
  const list = Array.isArray(ca) ? [...ca] : [ca];
  if (
    list.length === 0 ||
    list.some(
      (entry) => (typeof entry !== 'string' && !Buffer.isBuffer(entry)) || entry.length === 0,
    )
  ) {
    throw new TypeError(
      '`ca` is required: the certificate(s) that verify the panel — tls.rootCertificates for a ' +
        "panel at its domain, the panel's own certificate for one at its IP address",
    );
  }
  return Array.isArray(ca) ? list : (ca as string | Buffer);
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface IdentityClientOptions {
  /** Panel base URL (e.g., https://panel.example.com:9292). */
  readonly panelUrl: string;
  /** undici Dispatcher configured with mTLS client certificates. */
  readonly dispatcher: Dispatcher;
  readonly logger: IdentityLogger;
}

// ---------------------------------------------------------------------------
// Response helpers
// ---------------------------------------------------------------------------

function assertObject(value: unknown, label: string): asserts value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    throw new Error(`Expected ${label} to be an object, got ${typeof value}`);
  }
}

function assertField(
  obj: Record<string, unknown>,
  field: string,
  type: string,
  label: string,
): void {
  if (type === 'array') {
    if (!Array.isArray(obj[field])) {
      throw new Error(`${label} missing ${field} array`);
    }
  } else if (typeof obj[field] !== type) {
    throw new Error(`${label} missing ${field} (expected ${type})`);
  }
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

/**
 * Client for the panel identity API endpoints.
 *
 * Used by plugins to query user metadata and group membership
 * from the panel's Authelia user store.
 */
export class IdentityClient {
  private readonly panelUrl: string;
  private readonly dispatcher: Dispatcher;
  private readonly logger: IdentityLogger;

  constructor(options: IdentityClientOptions) {
    let url = options.panelUrl;
    while (url.endsWith('/')) url = url.slice(0, -1);
    this.panelUrl = url;
    this.dispatcher = options.dispatcher;
    this.logger = options.logger.child({ component: 'identity-client' });
  }

  /**
   * List all users from the panel identity API.
   * GET /api/identity/users
   */
  async listUsers(): Promise<UserMetadata[]> {
    const url = `${this.panelUrl}/api/identity/users`;
    this.logger.debug({ url }, 'Listing users');

    const response = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
      dispatcher: this.dispatcher,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new IdentityHttpError(
        `Failed to list users: HTTP ${response.status} ${response.statusText}${body ? ` — ${body}` : ''}`,
        response.status,
      );
    }

    const data: unknown = await response.json();
    assertObject(data, 'listUsers response');
    assertField(data, 'users', 'array', 'listUsers response');
    return (data as unknown as { users: UserMetadata[] }).users;
  }

  /**
   * Get a single user by username.
   * GET /api/identity/users/:username
   */
  async getUser(username: string): Promise<UserMetadata> {
    const url = `${this.panelUrl}/api/identity/users/${encodeURIComponent(username)}`;
    this.logger.debug({ url, username }, 'Getting user');

    const response = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
      dispatcher: this.dispatcher,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new IdentityHttpError(
        `Failed to get user: HTTP ${response.status} ${response.statusText}${body ? ` — ${body}` : ''}`,
        response.status,
      );
    }

    const data: unknown = await response.json();
    assertObject(data, 'getUser response');
    assertField(data, 'user', 'object', 'getUser response');
    return (data as unknown as { user: UserMetadata }).user;
  }

  /**
   * List all groups from the panel identity API.
   * GET /api/identity/groups
   */
  async listGroups(): Promise<string[]> {
    const url = `${this.panelUrl}/api/identity/groups`;
    this.logger.debug({ url }, 'Listing groups');

    const response = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
      dispatcher: this.dispatcher,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new IdentityHttpError(
        `Failed to list groups: HTTP ${response.status} ${response.statusText}${body ? ` — ${body}` : ''}`,
        response.status,
      );
    }

    const data: unknown = await response.json();
    assertObject(data, 'listGroups response');
    assertField(data, 'groups', 'array', 'listGroups response');
    return (data as unknown as { groups: string[] }).groups;
  }
}
