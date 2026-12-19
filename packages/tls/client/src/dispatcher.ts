/**
 * What the SDKs' dispatchers (`@lamalibre/lamaste-tickets`, `@lamalibre/lamaste-identity`) build
 * on: the choice of TLS client for a mode, and a connector whose errors carry the `code` Node's
 * own TLS client gives for the same condition.
 */

import { helperConnector, type ConnectorCallback, type ConnectorTarget } from './connector.js';
import { TlsHelperError } from './errors.js';
import type { IdentityOptions, PemInput } from './frame.js';
import {
  locateTlsHelper,
  type HelperUnavailable,
  type HelperVerdict,
  type LocateOptions,
  type VerifiedHelper,
} from './locate.js';

/**
 * `'auto'` (the default): the helper when it can run here, Node's TLS client when it is
 * `absent:*`. `'helper'`: the helper or nothing. A `refused:*` helper fails either way.
 */
export type TlsClientMode = 'auto' | 'helper';

export type TlsClientChoice =
  | { client: 'helper' }
  | { client: 'node'; absent: Pick<HelperUnavailable, 'reason' | 'detail'> };

export const TLS_CLIENT_MODES: readonly TlsClientMode[] = ['auto', 'helper'];

function unavailable(verdict: HelperUnavailable): TlsHelperError {
  return new TlsHelperError(
    verdict.status,
    `lamaste-tls is ${verdict.status}:${verdict.reason}: ${verdict.detail}`,
    { reason: verdict.reason, helper: verdict },
  );
}

/**
 * The TLS client a dispatcher uses in `mode`. Throws a `TlsHelperError` (`refused`, or `absent`
 * with `'helper'`) when it may use none.
 */
export async function chooseTlsClient(
  mode: TlsClientMode = 'auto',
  locate: (options?: LocateOptions) => Promise<HelperVerdict> = locateTlsHelper,
): Promise<TlsClientChoice> {
  if (!TLS_CLIENT_MODES.includes(mode)) {
    throw new TypeError(`tlsClient must be 'auto' or 'helper', not ${String(mode)}`);
  }
  const verdict = await locate();
  if (verdict.status === 'verified') return { client: 'helper' };
  if (verdict.status === 'refused' || mode === 'helper') throw unavailable(verdict);
  return { client: 'node', absent: { reason: verdict.reason, detail: verdict.detail } };
}

/**
 * The `code` Node's TLS client (through undici) gives for each failure the helper reports, by
 * `<code>:<reason>` or `<code>`. `null`: Node's error carries no `code`. Derived by running each
 * case through both clients, and kept by that test (tls-client-helper-design.md, _Mapping to
 * today's errors_); a failure not listed keeps `ERR_LAMASTE_TLS`.
 *
 * One divergence, which status protocol version 1 cannot resolve: `untrusted:unknown_issuer` is
 * Node's `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` when the server sends its chain (a domain panel)
 * and `UNABLE_TO_VERIFY_LEAF_SIGNATURE` when it sends its certificate alone; the helper does not
 * say which, and the first is given.
 */
export const NODE_ERROR_CODES: Readonly<Record<string, string | null>> = {
  'untrusted:unknown_issuer': 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'untrusted:self_signed': 'DEPTH_ZERO_SELF_SIGNED_CERT',
  'untrusted:self_signed_in_chain': 'SELF_SIGNED_CERT_IN_CHAIN',
  'untrusted:purpose': 'INVALID_PURPOSE',
  name: 'ERR_TLS_CERT_ALTNAME_INVALID',
  'expired:expired': 'CERT_HAS_EXPIRED',
  'expired:not_yet_valid': 'CERT_NOT_YET_VALID',
  timeout: 'UND_ERR_CONNECT_TIMEOUT',
  'tls:protocol_version': 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION',
  'tls:io': 'ECONNRESET',
  'tls:closed': 'ECONNRESET',
  'identity:key_mismatch': 'ERR_OSSL_X509_KEY_VALUES_MISMATCH',
  'identity:p12_password': null,
  'identity:p12_malformed': null,
};

/**
 * The `code` Node gives for the failure `error` reports: a string, `null` when Node's carries
 * none, `undefined` when there is no equivalent (the error keeps `ERR_LAMASTE_TLS`). A refused
 * connection (`connect`) is the system's `errno`, as Node's.
 */
export function nodeErrorCode(error: TlsHelperError): string | null | undefined {
  if (error.lamasteTlsCode === 'connect') return error.errno;
  const byReason = `${error.lamasteTlsCode}:${error.reason ?? ''}`;
  if (byReason in NODE_ERROR_CODES) return NODE_ERROR_CODES[byReason];
  if (error.lamasteTlsCode in NODE_ERROR_CODES) return NODE_ERROR_CODES[error.lamasteTlsCode];
  return undefined;
}

/** `error` with Node's `code` for its failure; `lamasteTlsCode` and the rest stay. */
export function withNodeErrorCode<E extends Error>(error: E): E {
  if (!(error instanceof TlsHelperError)) return error;
  const code = nodeErrorCode(error);
  if (code === undefined) return error;
  if (code === null) {
    delete (error as { code?: string }).code;
  } else {
    Object.defineProperty(error, 'code', {
      value: code,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  return error;
}

export interface NodeCompatibleConnectorOptions {
  /** The SDKs' `ca`, unchanged: the anchors that verify the server. */
  ca: PemInput;
  identity: IdentityOptions;
  /** A helper already located; located per connection otherwise. */
  helper?: VerifiedHelper | undefined;
}

/**
 * An undici `connect` function over the helper whose failures carry Node's `code`
 * (`withNodeErrorCode`). Unless given one, the helper is located per connection (cached per
 * process), so a helper that turns `refused` or `absent` later fails the connection: nothing
 * switches client.
 */
export function nodeCompatibleConnector(
  options: NodeCompatibleConnectorOptions,
): (target: ConnectorTarget, callback: ConnectorCallback) => void {
  const connect = helperConnector({
    trust: { anchors: options.ca },
    identity: options.identity,
    helper: options.helper,
  });
  return (target, callback) => {
    connect(target, (...args) => {
      if (args[0] === null) callback(...args);
      else callback(withNodeErrorCode(args[0]), null);
    });
  };
}
