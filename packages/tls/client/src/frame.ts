/**
 * The config frame the helper reads first (protocol version 1): a 4-byte big-endian length, then
 * one JSON object. The helper refuses anything outside its caps (`config`); this side only builds
 * what callers pass today into that shape.
 */

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** At most this many addresses go to the helper, tried in order. */
export const MAX_ADDRESSES = 8;

export const DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_TIMEOUT_MS = 300_000;

/** Certificates in PEM: one string or Buffer, or several, each holding one block or more. */
export type PemInput = string | Buffer | ReadonlyArray<string | Buffer>;

/** The trust store curl reads for a panel at its domain: the exact files and directories. */
export interface SystemTrustPaths {
  files: string[];
  dirs: string[];
}

export type TrustOptions =
  | { anchors: PemInput; pinSha256?: string | undefined }
  | { system: true | SystemTrustPaths; pinSha256?: string | undefined };

export type IdentityOptions =
  | { kind: 'pem'; certChain: string | Buffer; key: string | Buffer }
  | { kind: 'p12'; data: Buffer; password: string }
  | { kind: 'keychain'; label: string }
  | { kind: 'none' };

export interface FrameOptions {
  addresses: string[];
  port: number;
  serverName: string;
  trust: TrustOptions;
  identity?: IdentityOptions | undefined;
  alpn?: string[] | undefined;
  timeouts?: { connect?: number | undefined; handshake?: number | undefined } | undefined;
}

const PEM_BLOCK_RE = /-----BEGIN (CERTIFICATE|TRUSTED CERTIFICATE)-----([^-]*)-----END \1-----/g;

/**
 * The length of the DER element at the start of `der` (tag, length and contents), or `null` when
 * it is not one. A TRUSTED CERTIFICATE is the certificate followed by OpenSSL's trust settings;
 * the helper is given the certificate alone, as OpenSSL reads it.
 */
function firstElementLength(der: Buffer): number | null {
  if (der.length < 2 || der[0] !== 0x30) return null;
  const first = der[1] as number;
  if (first < 0x80) return 2 + first <= der.length ? 2 + first : null;
  const octets = first & 0x7f;
  if (octets === 0 || octets > 4 || der.length < 2 + octets) return null;
  let length = 0;
  for (let i = 0; i < octets; i++) length = length * 256 + (der[2 + i] as number);
  return 2 + octets + length <= der.length ? 2 + octets + length : null;
}

/**
 * Each certificate the PEM input holds, as base64 DER, in order. Input without any certificate,
 * or a block that does not decode, is a caller's mistake and throws.
 */
export function anchorsFromPem(input: PemInput): string[] {
  const entries = typeof input === 'string' || Buffer.isBuffer(input) ? [input] : [...input];
  const anchors: string[] = [];
  for (const entry of entries) {
    const text = typeof entry === 'string' ? entry : entry.toString('latin1');
    const before = anchors.length;
    for (const match of text.matchAll(PEM_BLOCK_RE)) {
      const der = Buffer.from((match[2] as string).replace(/[\s]/g, ''), 'base64');
      const length = firstElementLength(der);
      if (length === null)
        throw new TypeError('a CERTIFICATE block in the trust anchors is not DER');
      anchors.push(der.subarray(0, length).toString('base64'));
    }
    if (anchors.length === before) {
      throw new TypeError('a trust anchor entry holds no PEM CERTIFICATE block');
    }
  }
  return anchors;
}

/**
 * The trust store curl reads, as the platform's curl is built, with the variables curl honours:
 * `CURL_CA_BUNDLE`, else `SSL_CERT_FILE`, replaces the bundle; `SSL_CERT_DIR` replaces the
 * directory. Ubuntu's curl (OpenSSL) reads `/etc/ssl/certs/ca-certificates.crt` and
 * `/etc/ssl/certs`; macOS's `/usr/bin/curl` reads `/etc/ssl/cert.pem` and no directory.
 */
export function curlSystemTrust(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): SystemTrustPaths {
  const set = (name: string): string | undefined => {
    const value = env[name];
    return value !== undefined && value !== '' ? value : undefined;
  };
  const bundle =
    set('CURL_CA_BUNDLE') ??
    set('SSL_CERT_FILE') ??
    (platform === 'darwin' ? '/etc/ssl/cert.pem' : '/etc/ssl/certs/ca-certificates.crt');
  const dir = set('SSL_CERT_DIR') ?? (platform === 'darwin' ? undefined : '/etc/ssl/certs');
  return { files: [bundle], dirs: dir === undefined ? [] : [dir] };
}

function text(value: string | Buffer): string {
  return typeof value === 'string' ? value : value.toString('utf8');
}

function timeout(value: number | undefined, name: string): number {
  if (value === undefined) return DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(value) || value < 1 || value > MAX_TIMEOUT_MS) {
    throw new RangeError(
      `timeouts.${name} must be a whole number of ms from 1 to ${MAX_TIMEOUT_MS}`,
    );
  }
  return value;
}

/** The two deadlines the frame names, after defaults and checks. */
export function frameTimeouts(options: Pick<FrameOptions, 'timeouts'>): {
  connect: number;
  handshake: number;
} {
  return {
    connect: timeout(options.timeouts?.connect, 'connect'),
    handshake: timeout(options.timeouts?.handshake, 'handshake'),
  };
}

/**
 * The frame, length-prefixed, ready to write to the helper's stdin. The caller zero-fills the
 * Buffer once it is written: it holds the identity's secrets.
 */
export function encodeFrame(options: FrameOptions): Buffer {
  const trust: Record<string, unknown> =
    'anchors' in options.trust
      ? { anchors: anchorsFromPem(options.trust.anchors) }
      : { system: options.trust.system === true ? curlSystemTrust() : options.trust.system };
  if (options.trust.pinSha256 !== undefined) trust.pinSha256 = options.trust.pinSha256;
  const identity = options.identity ?? { kind: 'none' };
  let identityJson: Record<string, unknown>;
  switch (identity.kind) {
    case 'pem':
      identityJson = { kind: 'pem', certChain: text(identity.certChain), key: text(identity.key) };
      break;
    case 'p12':
      identityJson = {
        kind: 'p12',
        data: identity.data.toString('base64'),
        password: identity.password,
      };
      break;
    case 'keychain':
      identityJson = { kind: 'keychain', label: identity.label };
      break;
    case 'none':
      identityJson = { kind: 'none' };
      break;
    default:
      throw new TypeError('identity.kind must be pem, p12, keychain or none');
  }
  const body = Buffer.from(
    JSON.stringify({
      v: 1,
      connect: { addresses: options.addresses, port: options.port },
      serverName: options.serverName,
      trust,
      identity: identityJson,
      alpn: options.alpn ?? ['http/1.1'],
      timeoutsMs: frameTimeouts(options),
    }),
    'utf8',
  );
  const framed = Buffer.alloc(4 + body.length);
  framed.writeUInt32BE(body.length, 0);
  body.copy(framed, 4);
  body.fill(0);
  return framed;
}

/** `host` without the brackets of an IPv6 literal in a URL. */
export function unbracket(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

/**
 * The addresses the helper tries, in order: an IP literal as it is, a name through the system's
 * resolver (`dns.lookup`, which follows `/etc/hosts` and `nsswitch.conf`), at most eight.
 */
export async function resolveAddresses(host: string): Promise<string[]> {
  const name = unbracket(host);
  if (isIP(name) !== 0) return [name];
  const found = await lookup(name, { all: true, verbatim: true });
  const addresses = [...new Set(found.map((entry) => entry.address))].slice(0, MAX_ADDRESSES);
  if (addresses.length === 0) {
    const error = new Error(`${name} has no address`) as NodeJS.ErrnoException;
    error.code = 'ENOTFOUND';
    throw error;
  }
  return addresses;
}
