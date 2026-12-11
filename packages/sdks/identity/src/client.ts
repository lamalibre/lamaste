/**
 * HTTP client for the Lamaste panel identity API.
 *
 * Makes authenticated HTTP requests to the panel's identity endpoints
 * using an undici Dispatcher configured with mTLS certificates.
 */

import { readFile } from 'node:fs/promises';
import { Agent as UndiciAgent, fetch, type Dispatcher } from 'undici';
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
}

/**
 * Create an undici dispatcher configured with mTLS client certificates.
 *
 * Supports both PEM (cert + key files) and P12 (single .p12 bundle). The
 * panel's server certificate is verified against `ca`, over TLS 1.3 only.
 * Node's TLS client checks it once the handshake is over, so a listener that
 * holds the panel's address can still be shown the client certificate (its
 * public identity: name, serial, validity) before the connection is refused
 * — no private key and no request data reach it (see the CHANGELOG).
 *
 * The returned dispatcher can be passed to `IdentityClient` or used directly.
 * The caller is responsible for closing the dispatcher when done
 * (`await dispatcher.close()`).
 */
export async function createIdentityDispatcher(
  options: CreateIdentityDispatcherOptions,
): Promise<UndiciAgent> {
  const { certs } = options;
  const ca = panelTrust(options);
  const verify = { ca, rejectUnauthorized: true, minVersion: 'TLSv1.3' } as const;

  if ('p12Path' in certs) {
    const pfx = await readFile(certs.p12Path);
    if (pfx.length === 0) {
      throw new Error(`P12 certificate file is empty: ${certs.p12Path}`);
    }
    return new UndiciAgent({
      connect: { pfx, passphrase: certs.p12Password, ...verify },
    });
  }

  const [cert, key] = await Promise.all([
    readFile(certs.certPath, 'utf-8'),
    readFile(certs.keyPath, 'utf-8'),
  ]);
  return new UndiciAgent({
    connect: { cert, key, ...verify },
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
