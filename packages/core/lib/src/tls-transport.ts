/**
 * Which transport a certificate-presenting call uses, and the call itself over either one
 * (tls-client-helper-design.md, "Which transport a call uses"):
 *
 * - the **`lamaste-tls` helper** when `locateTlsHelper()` verifies it: the panel is verified by
 *   rustls inside the handshake, before the client certificate is written, by construction;
 * - **`absent:*`** (the environment keeps the helper from running): the 5.0.0 path, curl behind
 *   the probe (`assertCurlVerifiesInHandshake`), refused when the probe refuses it, with one
 *   warning per process and reason naming `tls-check`;
 * - **`refused:*`** (the helper's own bytes or package are wrong): the call fails. Nothing selects
 *   curl after a refused verdict, and no flag or variable changes that.
 *
 * A macOS keychain identity stays on curl by design until Lamaste's macOS binaries carry a
 * Developer ID (the keychain's access list pins an unsigned binary's code hash, which changes with
 * every release): curl, behind the probe, without a warning — but only once the helper is not
 * refused, so a tampered install fails the same way whatever the identity. That curl is always
 * {@link KEYCHAIN_CURL}, never the one on the PATH: the key is imported with an access list that
 * admits only `/usr/bin/curl`, so another curl would meet a keychain prompt or a refusal. The probe
 * and the call run that same path.
 *
 * The request is the same on both transports: method, headers and body given here, the body on
 * curl's stdin (never its arguments), the identity's password in a 0600 curl config file (never
 * its arguments), and the HTTP status returned whatever it is.
 */

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import path from 'node:path';
import {
  TlsHelperError,
  UNDICI_NODE_FLOOR,
  curlSystemTrust,
  helperSandbox,
  locateTlsHelper,
  runRequest,
  type HelperSandbox,
  type HelperUnavailable,
  type HelperVerdict,
  type VerifiedHelper,
} from '@lamalibre/lamaste-tls';
import {
  assertCurlVerifiesInHandshake,
  probeCurl,
  type CurlProbeResult,
  type VerifiedCurl,
} from './curl-probe.js';

/** The identity a call presents. */
export type TlsIdentity =
  | { readonly kind: 'p12'; readonly path: string; readonly password: string }
  | { readonly kind: 'keychain'; readonly label: string };

/** Why a call runs on curl. */
export type CurlReason =
  /** The helper is `absent:<reason>` (the 5.0.0 path, with a warning). */
  | {
      readonly kind: 'absent';
      readonly reason: HelperUnavailable['reason'] | 'node';
      readonly detail: string;
    }
  /** A keychain identity: curl by design, no warning. */
  | { readonly kind: 'keychain' };

export type TlsTransport =
  | { readonly kind: 'helper'; readonly helper: VerifiedHelper }
  | { readonly kind: 'curl'; readonly curl: VerifiedCurl; readonly why: CurlReason };

/** What a certificate-presenting call with one kind of identity would take here. */
export type TlsTransportDecision =
  | { readonly transport: 'helper' }
  | { readonly transport: 'curl'; readonly why: CurlReason }
  /** No call is made: the helper is refused, or curl would be taken and the probe refuses it. */
  | {
      readonly transport: 'none';
      readonly reason: 'helper-refused' | 'curl-refused';
      readonly detail: string;
    };

export interface ChooseTlsTransportOptions {
  /** The kind of identity the call presents. */
  readonly identity: TlsIdentity['kind'];
  /**
   * A directory only this user writes (mode 0700): the curl probe's working directory and its
   * kept verdicts, as `assertCurlVerifiesInHandshake`'s `stateDir`.
   */
  readonly stateDir: string;
  /** Tests: the locator, `locateTlsHelper` by default. */
  readonly locate?: () => Promise<HelperVerdict>;
  /** Tests: the curl check, `assertCurlVerifiesInHandshake` by default. */
  readonly verifyCurl?: (curl: string, options: { stateDir: string }) => Promise<VerifiedCurl>;
  /** Tests: where the `absent` warning goes, `process.emitWarning` by default. */
  readonly warn?: (message: string) => void;
}

/** The code of the `absent` warning `process.emitWarning` carries. */
export const TLS_HELPER_ABSENT_WARNING = 'LAMASTE_TLS_HELPER_ABSENT';

function nodeAtLeast(version: string, floor: readonly number[]): boolean {
  const have = version.split('.').map(Number);
  for (let i = 0; i < floor.length; i++) {
    const a = have[i] ?? 0;
    const b = floor[i] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}

const warned = new Set<string>();

function warnOnce(reason: string, detail: string, warn?: (message: string) => void): void {
  if (warned.has(reason)) return;
  warned.add(reason);
  const message =
    `lamaste-tls helper absent (${reason}: ${detail}); using curl, which is checked to verify ` +
    'the panel inside the TLS handshake. Run `lamaste-agent tls-check` or ' +
    '`sudo lamaste-server tls-check` for the cause.';
  if (warn) warn(message);
  else process.emitWarning(message, { code: TLS_HELPER_ABSENT_WARNING });
}

/** Forget which `absent` warnings were written (tests). */
export function resetTlsTransportWarnings(): void {
  warned.clear();
}

/** A refused helper as the error a call fails with. */
function refusedError(verdict: HelperUnavailable): TlsHelperError {
  return new TlsHelperError(
    'refused',
    `lamaste-tls is refused:${verdict.reason}: ${verdict.detail}. Its bytes or package do not ` +
      'match this release, so no certificate is presented through it or through curl. ' +
      'Reinstall the Lamaste package that runs this; `tls-check` reports the cause.',
    { reason: verdict.reason, helper: verdict },
  );
}

/**
 * Throw the refused error of {@link chooseTlsTransport} when the helper is refused, and nothing
 * otherwise. For the deprecated curl paths of `@lamalibre/lamaste/agent`
 * (`authenticatedPanelCurlTls`, `runWithPanelCurlTls`), which take curl by contract: a tampered
 * install refuses them too, so the rule has no exception. Not exported from the package.
 */
export async function assertTlsHelperNotRefused(
  locate: () => Promise<HelperVerdict> = locateTlsHelper,
): Promise<void> {
  const verdict = await locate();
  if (verdict.status === 'refused') throw refusedError(verdict);
}

/**
 * The transport of a certificate-presenting call (the module comment). Throws a `TlsHelperError`
 * (`lamasteTlsCode` `refused`) for a refused helper, and curl's `CurlTlsRefusedError` when the
 * call would take curl and the probe refuses it.
 */
export async function chooseTlsTransport(
  options: ChooseTlsTransportOptions,
): Promise<TlsTransport> {
  const verdict = await (options.locate ?? locateTlsHelper)();
  const why = transportFor(verdict, options.identity, process.versions.node);
  if (why === null) return { kind: 'helper', helper: verdict as VerifiedHelper };
  if (why.kind === 'refused') throw refusedError(why.verdict);
  if (why.kind === 'absent') warnOnce(why.reason, why.detail, options.warn);
  // The curl on the PATH — for a keychain identity, macOS's own — used only once the probe has
  // seen it verify inside the handshake.
  const curl = await (options.verifyCurl ?? assertCurlVerifiesInHandshake)(curlFor(why), {
    stateDir: options.stateDir,
  });
  return { kind: 'curl', curl, why };
}

/**
 * The curl a keychain identity is presented through: macOS's own, the only program the key's
 * access list admits without a prompt (`security import … -T /usr/bin/curl`).
 */
export const KEYCHAIN_CURL = '/usr/bin/curl';

/** The curl a call that is not the helper's runs: {@link KEYCHAIN_CURL} for a keychain identity. */
function curlFor(why: CurlReason): string {
  return why.kind === 'keychain' ? KEYCHAIN_CURL : 'curl';
}

/**
 * The one rule both {@link chooseTlsTransport} and {@link checkTlsTransports} follow: `null` for
 * the helper, else why curl is taken, or the refusal. A refused helper refuses every identity.
 */
function transportFor(
  verdict: HelperVerdict,
  identity: TlsIdentity['kind'],
  nodeVersion: string,
): CurlReason | { readonly kind: 'refused'; readonly verdict: HelperUnavailable } | null {
  if (verdict.status === 'refused') return { kind: 'refused', verdict };
  if (identity === 'keychain') return { kind: 'keychain' };
  if (verdict.status === 'absent') {
    return { kind: 'absent', reason: verdict.reason, detail: verdict.detail };
  }
  if (!nodeAtLeast(nodeVersion, UNDICI_NODE_FLOOR)) {
    // The helper is run through undici, which needs this Node; an older one cannot use it.
    return {
      kind: 'absent',
      reason: 'node',
      detail: `Node ${nodeVersion} is older than ${UNDICI_NODE_FLOOR.join('.')}, which the helper's HTTP client needs`,
    };
  }
  return null;
}

/** `tls-check`'s report: each transport's verdict, no certificate presented. */
export interface TlsTransportReport {
  /** Located afresh (`force`), never from the process's cached verdict. */
  readonly helper: HelperVerdict;
  /**
   * How much of the helper's sandbox the kernel applies (Linux, a verified helper); `null`
   * elsewhere, and `{ error }` when the helper did not answer as expected.
   */
  readonly sandbox: HelperSandbox | { readonly error: string } | null;
  /** The curl on the PATH (or the one named), probed afresh. */
  readonly curl: CurlProbeResult;
  /**
   * {@link KEYCHAIN_CURL}, probed afresh, which a keychain identity's calls run (the same result
   * as `curl` when that resolves to the same file).
   */
  readonly keychainCurl: CurlProbeResult;
  readonly p12: TlsTransportDecision;
  readonly keychain: TlsTransportDecision;
}

export interface CheckTlsTransportsOptions {
  /** A directory only this user writes (0700), as the callers' `stateDir`. */
  readonly workDir: string;
  /**
   * The curl to probe, `curl` on the PATH by default (calls always use that one). A keychain
   * identity's decision always probes {@link KEYCHAIN_CURL}.
   */
  readonly curl?: string;
  /** Tests. */
  readonly locate?: () => Promise<HelperVerdict>;
  readonly sandbox?: (helper: VerifiedHelper) => Promise<HelperSandbox>;
  readonly probe?: (curl: string, options: { workDir: string }) => Promise<CurlProbeResult>;
  readonly platform?: NodeJS.Platform;
  readonly nodeVersion?: string;
}

/**
 * The diagnosis behind `lamaste-agent tls-check` and `lamaste-server tls-check`: the helper's
 * verdict, its sandbox on Linux, the curl probe, and what a call with each kind of identity would
 * take — without making a certificate-presenting call.
 */
export async function checkTlsTransports(
  options: CheckTlsTransportsOptions,
): Promise<TlsTransportReport> {
  const helper = await (options.locate ?? (() => locateTlsHelper({ force: true })))();
  let sandbox: TlsTransportReport['sandbox'] = null;
  if (helper.status === 'verified' && (options.platform ?? process.platform) === 'linux') {
    try {
      sandbox = await (options.sandbox ?? helperSandbox)(helper);
    } catch (err) {
      sandbox = { error: err instanceof Error ? err.message : String(err) };
    }
  }
  const probe = options.probe ?? probeCurl;
  const curl = await probe(options.curl ?? 'curl', { workDir: options.workDir });
  const keychainCurl =
    curl.curlPath === KEYCHAIN_CURL
      ? curl
      : await probe(KEYCHAIN_CURL, { workDir: options.workDir });
  const decide = (identity: TlsIdentity['kind']): TlsTransportDecision => {
    const why = transportFor(helper, identity, options.nodeVersion ?? process.versions.node);
    if (why === null) return { transport: 'helper' };
    if (why.kind === 'refused') {
      return {
        transport: 'none',
        reason: 'helper-refused',
        detail: `lamaste-tls is refused:${why.verdict.reason}: ${why.verdict.detail}`,
      };
    }
    const probed = why.kind === 'keychain' ? keychainCurl : curl;
    if (probed.refusal !== null) {
      return { transport: 'none', reason: 'curl-refused', detail: probed.refusal };
    }
    return { transport: 'curl', why };
  };
  return {
    helper,
    sandbox,
    curl,
    keychainCurl,
    p12: decide('p12'),
    keychain: decide('keychain'),
  };
}

/** How the server is verified. */
export interface TlsTrust {
  /**
   * The only anchors, in PEM (a panel at its IP: its own certificate). Absent: the system's
   * trust store as curl reads it (`CURL_CA_BUNDLE`, `SSL_CERT_FILE`, `SSL_CERT_DIR`).
   */
  readonly anchorsPem?: string | null | undefined;
  /** The server key's SPKI SHA-256, base64, checked as well. */
  readonly pinSha256?: string | null | undefined;
}

export interface TlsRequest {
  readonly url: string;
  readonly method?: string | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly body?: string | Buffer | null | undefined;
  readonly trust: TlsTrust;
  readonly identity: TlsIdentity;
  /** For the whole request (default 30 s). */
  readonly timeoutMs?: number | undefined;
  /** A longer response body fails the request (default 16 MiB). */
  readonly maxResponseBytes?: number | undefined;
  /**
   * An IP literal to connect to instead of the URL's host, which stays what the certificate is
   * verified for and what `Host` names: `lamaste-server` reaches the panel on loopback and
   * verifies its certificate for the public address it names (curl `--connect-to`, the helper's
   * `serverName`). Such a call uses no proxy.
   *
   * It changes where the connection goes, never whom it trusts: the URL's host stays the
   * identity verified (against `trust`, the pin included), and `connectAddress` grants nothing
   * — whatever listens there is refused unless it proves that identity.
   */
  readonly connectAddress?: string | undefined;
  /**
   * curl only: the TLS 1.2 cipher suites offered (curl `--ciphers`), e.g. forward-secret ones
   * alone, so that a client certificate goes out only after the server signed. The helper
   * presents a certificate over TLS 1.3 only, where the server always signs first.
   */
  readonly curlCiphers?: string | undefined;
}

export interface TlsResponse {
  readonly status: number;
  readonly body: Buffer;
}

export const TLS_REQUEST_TIMEOUT_MS = 30_000;
export const TLS_REQUEST_MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

/** curl's exit code for a server certificate that did not verify. */
export const CURL_PEER_FAILED_VERIFICATION = 60;

/**
 * Whether a failed call failed because the server's certificate did not verify against the
 * anchors (not its pin, its name or its dates on their own): curl's exit 60, or the helper's
 * `untrusted`. A panel that re-issued its certificate with the same key fails this way.
 */
export function isUntrustedServerError(err: unknown): boolean {
  if (err instanceof TlsHelperError) return err.lamasteTlsCode === 'untrusted';
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { exitCode?: unknown }).exitCode === CURL_PEER_FAILED_VERIFICATION
  );
}

const HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,64}$/;
const PIN_RE = /^[A-Za-z0-9+/]{43}=$/;

function checkRequest(request: TlsRequest): URL {
  const url = new URL(request.url);
  if (url.protocol !== 'https:') throw new TypeError(`Refusing a non-HTTPS URL: ${url.protocol}`);
  for (const [name, value] of Object.entries(request.headers ?? {})) {
    if (!HEADER_NAME_RE.test(name) || /[\r\n\0]/.test(value)) {
      throw new TypeError(`Invalid request header ${JSON.stringify(name)}`);
    }
  }
  const method = request.method ?? 'GET';
  if (!/^[A-Z]{1,16}$/.test(method)) throw new TypeError(`Invalid method ${method}`);
  const pin = request.trust.pinSha256;
  if (pin !== undefined && pin !== null && !PIN_RE.test(pin)) {
    throw new TypeError('pinSha256 is not a base64 SHA-256 digest');
  }
  if (request.connectAddress !== undefined && isIP(request.connectAddress) === 0) {
    throw new TypeError('connectAddress must be an IP literal');
  }
  if (request.curlCiphers !== undefined && !CIPHERS_RE.test(request.curlCiphers)) {
    throw new TypeError('curlCiphers is not a cipher list');
  }
  return url;
}

/** An OpenSSL cipher list: names, `+`, `:`, `!`, `-` and `@`, nothing curl could read as more. */
const CIPHERS_RE = /^[A-Za-z0-9+:!@_-]{1,512}$/;

/** The URL's port, or 443. */
function portOf(url: URL): number {
  return url.port === '' ? 443 : Number(url.port);
}

/** `host` as a URL host: an IPv6 literal in brackets. */
function urlHost(host: string): string {
  return isIP(host) === 6 ? `[${host}]` : host;
}

let undiciModule: Promise<typeof import('undici')> | null = null;

async function viaHelper(
  helper: VerifiedHelper,
  request: TlsRequest,
  url: URL,
): Promise<TlsResponse> {
  if (request.identity.kind !== 'p12') {
    throw new TypeError('A keychain identity is presented through curl, not the helper');
  }
  undiciModule ??= import('undici');
  const pin = request.trust.pinSha256 ?? undefined;
  const anchors = request.trust.anchorsPem ?? null;
  const data = await readFile(request.identity.path);
  // Connecting elsewhere: the helper dials the address and verifies the certificate for the URL's
  // host (its `serverName`), and the request names that host as it would have.
  const target =
    request.connectAddress === undefined
      ? { url, serverName: undefined, headers: { ...(request.headers ?? {}) } }
      : {
          url: new URL(
            `${url.protocol}//${urlHost(request.connectAddress)}:${portOf(url)}${url.pathname}${url.search}`,
          ),
          serverName: url.hostname.replace(/^\[|\]$/g, ''),
          headers: { ...(request.headers ?? {}), Host: url.host },
        };
  try {
    const response = await runRequest({
      url: target.url,
      ...(target.serverName !== undefined ? { serverName: target.serverName } : {}),
      method: request.method ?? 'GET',
      headers: target.headers,
      body: request.body ?? null,
      trust:
        anchors !== null
          ? { anchors, pinSha256: pin }
          : { system: curlSystemTrust(), pinSha256: pin },
      identity: { kind: 'p12', data, password: request.identity.password },
      helper,
      timeoutMs: request.timeoutMs ?? TLS_REQUEST_TIMEOUT_MS,
      maxResponseBytes: request.maxResponseBytes ?? TLS_REQUEST_MAX_RESPONSE_BYTES,
      undici: await undiciModule,
    });
    return { status: response.status, body: response.body };
  } finally {
    data.fill(0);
  }
}

/** A value for a curl config file: quoted, `\` and `"` escaped, refused with CR, LF or NUL. */
function curlConfigValue(value: string, what: string): string {
  if (/[\r\n\0]/.test(value)) throw new TypeError(`${what} must not contain CR, LF or NUL`);
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** A curl call that ended without an answer: its exit code and the start of its stderr. */
export class CurlCallError extends Error {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stderr: string;
  constructor(exitCode: number | null, signal: NodeJS.Signals | null, stderr: string) {
    super(
      `curl ${signal !== null ? `was killed (${signal})` : `exited ${String(exitCode)}`}` +
        (stderr.trim().length > 0 ? `: ${stderr.trim()}` : ''),
    );
    this.name = 'CurlCallError';
    this.exitCode = exitCode;
    this.signal = signal;
    this.stderr = stderr;
  }
}

const CURL_STDERR_MAX = 4096;

/** Run the verified curl with `input` on its stdin; its stdout, bounded by `maxStdout`. */
function runCurl(
  curl: VerifiedCurl,
  args: string[],
  input: Buffer | null,
  timeoutMs: number,
  maxStdout: number,
): Promise<Buffer> {
  const command = curl.command(args);
  return new Promise((resolve, reject) => {
    const child = spawn(command.file, command.args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let outBytes = 0;
    let tooLarge = false;
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs + 5_000);
    child.stdout.on('data', (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > maxStdout) {
        tooLarge = true;
        child.kill('SIGKILL');
        return;
      }
      out.push(chunk);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < CURL_STDERR_MAX)
        stderr += chunk.slice(0, CURL_STDERR_MAX - stderr.length);
    });
    child.stdin.on('error', () => {
      // curl may exit before reading its stdin (a failed connection): its exit says why.
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);
      if (tooLarge) reject(new RangeError(`the response is larger than ${maxStdout} bytes`));
      else if (exitCode === 0) resolve(Buffer.concat(out));
      else reject(new CurlCallError(exitCode, signal, stderr));
    });
    child.stdin.end(input ?? undefined);
  });
}

async function viaCurl(
  curl: VerifiedCurl,
  request: TlsRequest,
  url: URL,
  stateDir: string,
): Promise<TlsResponse> {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const suffix = randomBytes(8).toString('hex');
  // Named like the agent's curl configs, so a start-up sweep removes one a crash left behind.
  const configPath = path.join(stateDir, `.curl-config-${suffix}.tmp`);
  const caPath = path.join(stateDir, `.curl-config-${suffix}.ca.tmp`);
  const timeoutMs = request.timeoutMs ?? TLS_REQUEST_TIMEOUT_MS;
  const maxBytes = request.maxResponseBytes ?? TLS_REQUEST_MAX_RESPONSE_BYTES;
  const lines: string[] = [];
  const args: string[] = [];
  if (request.identity.kind === 'p12') {
    lines.push(
      `cert = ${curlConfigValue(`${request.identity.path.replace(/:/g, '\\:')}:${request.identity.password}`, 'The P12 path and password')}`,
      'cert-type = "P12"',
    );
  } else {
    args.push('--cert', request.identity.label);
  }
  const anchors = request.trust.anchorsPem ?? null;
  const pin = request.trust.pinSha256 ?? null;
  let wroteCa = false;
  try {
    if (lines.length > 0) {
      await writeFile(configPath, `${lines.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
      args.unshift('-K', configPath);
    }
    if (anchors !== null) {
      await writeFile(caPath, anchors, { flag: 'wx', mode: 0o600 });
      wroteCa = true;
      args.push('--cacert', caPath);
    }
    if (pin !== null) args.push('--pinnedpubkey', `sha256//${pin}`);
    if (request.connectAddress !== undefined) {
      const port = portOf(url);
      args.push(
        '--connect-to',
        `${url.hostname}:${port}:${urlHost(request.connectAddress)}:${port}`,
        '--noproxy',
        '*',
      );
    }
    if (request.curlCiphers !== undefined) args.push('--ciphers', request.curlCiphers);
    args.push('--proto', '=https');
    args.push(
      '-s',
      '-S',
      '--max-time',
      String(Math.ceil(timeoutMs / 1000)),
      '--max-filesize',
      String(maxBytes),
      '-X',
      request.method ?? 'GET',
    );
    for (const [name, value] of Object.entries(request.headers ?? {})) {
      args.push('-H', `${name}: ${value}`);
    }
    const body =
      request.body === undefined || request.body === null
        ? null
        : Buffer.isBuffer(request.body)
          ? request.body
          : Buffer.from(request.body, 'utf8');
    if (body !== null) args.push('--data-binary', '@-');
    args.push('-o', '-', '-w', '\n%{http_code}', url.href);
    const stdout = await runCurl(curl, args, body, timeoutMs, maxBytes + 8);
    const newline = stdout.lastIndexOf(0x0a);
    const status = Number.parseInt(stdout.subarray(newline + 1).toString('latin1'), 10);
    if (newline === -1 || !Number.isInteger(status) || status < 100 || status > 599) {
      throw new Error('curl reported no HTTP status');
    }
    const responseBody = stdout.subarray(0, newline);
    if (responseBody.length > maxBytes) {
      throw new RangeError(`the response body is larger than ${maxBytes} bytes`);
    }
    return { status, body: Buffer.from(responseBody) };
  } finally {
    if (lines.length > 0) await unlink(configPath).catch(() => {});
    if (wroteCa) await unlink(caPath).catch(() => {});
  }
}

/**
 * One request over `transport`. The answer carries any HTTP status; a call that did not get one
 * (the server not verified, the connection failed, the time ran out) throws: a `TlsHelperError`
 * on the helper, a {@link CurlCallError} (`exitCode`, `stderr`) on curl — {@link isUntrustedServerError}
 * reads both. `stateDir` holds curl's config and CA files (0600, removed after the call).
 */
export async function tlsRequest(
  transport: TlsTransport,
  request: TlsRequest,
  stateDir: string,
): Promise<TlsResponse> {
  const url = checkRequest(request);
  return transport.kind === 'helper'
    ? viaHelper(transport.helper, request, url)
    : viaCurl(transport.curl, request, url, stateDir);
}
