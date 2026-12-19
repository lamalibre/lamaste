/**
 * The helper's status frame (protocol version 1): a 4-byte big-endian length of at most 4 KiB,
 * then one JSON object. Anything the protocol does not define is refused, as an unknown key is.
 */

import { HELPER_CODES, type HelperCode } from './errors.js';

export const MAX_STATUS = 4096;

/** Each code's `reason` values, frozen with protocol version 1. */
const REASONS: Record<HelperCode, readonly string[]> = {
  untrusted: [
    'self_signed',
    'self_signed_in_chain',
    'unknown_issuer',
    'ca_as_end_entity',
    'purpose',
    'bad_signature',
    'name_constraints',
    'path_length',
    'critical_extension',
    'chain',
  ],
  pin: [],
  name: [],
  expired: ['expired', 'not_yet_valid'],
  connect: [],
  timeout: [],
  identity: [
    'bad_certificate',
    'bad_key',
    'key_mismatch',
    'no_key',
    'p12_password',
    'p12_decrypt',
    'p12_unsupported',
    'p12_malformed',
    'p12_iterations',
    'keychain_not_found',
    'keychain_ambiguous',
    'keychain_unsupported',
  ],
  config: ['trust_file', 'trust_empty'],
  tls: [
    'bad_certificate',
    'x509_v1',
    'handshake_signature',
    'protocol_version',
    'handshake_failure',
    'alert',
    'handshake',
    'closed',
    'io',
  ],
};

const ERRNO_RE = /^E[A-Z0-9]{1,31}$/;

export type Status =
  | { ok: true; protocol: 'TLSv1.2' | 'TLSv1.3'; alpn: string | null }
  | { ok: false; code: HelperCode; reason?: string; errno?: string };

function hasOnly(object: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(object).every((key) => allowed.includes(key));
}

/** The status `body` carries, or `null` when it is not one protocol version 1 defines. */
export function parseStatus(body: Buffer): Status | null {
  let value: unknown;
  try {
    value = JSON.parse(body.toString('utf8'));
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const object = value as Record<string, unknown>;
  if (object.v !== 1) return null;
  if (object.ok === true) {
    if (!hasOnly(object, ['v', 'ok', 'protocol', 'alpn'])) return null;
    const { protocol, alpn } = object;
    if (protocol !== 'TLSv1.2' && protocol !== 'TLSv1.3') return null;
    if (alpn !== null && typeof alpn !== 'string') return null;
    return { ok: true, protocol, alpn };
  }
  if (object.ok !== false || !hasOnly(object, ['v', 'ok', 'code', 'reason', 'errno'])) return null;
  const code = object.code;
  if (typeof code !== 'string' || !(HELPER_CODES as readonly string[]).includes(code)) return null;
  const helperCode = code as HelperCode;
  const status: Status = { ok: false, code: helperCode };
  if ('reason' in object) {
    if (typeof object.reason !== 'string' || !REASONS[helperCode].includes(object.reason)) {
      return null;
    }
    status.reason = object.reason;
  }
  if ('errno' in object) {
    if (helperCode !== 'connect') return null;
    if (typeof object.errno !== 'string' || !ERRNO_RE.test(object.errno)) return null;
    status.errno = object.errno;
  }
  return status;
}
