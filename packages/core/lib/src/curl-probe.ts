/**
 * Whether a curl verifies the server inside the TLS handshake — before it
 * presents a client certificate — found out by watching it, not by its
 * version.
 *
 * The probe starts a loopback TLS listener (in a child Node process, with
 * OpenSSL's protocol trace on) whose certificate curl cannot verify, and
 * runs the real curl at it with `--cacert` naming another certificate and a
 * throwaway client certificate, once over TLS 1.2 and once over TLS 1.3. A
 * curl that verifies in the handshake aborts before its Certificate message
 * and exits 60; one that verifies afterwards (curl 8.17.0–8.23.x built with
 * OpenSSL or a library it drives the same way, fixed upstream by commit
 * 22a680d, curl/curl#23762, first released in 8.24.0) presents it. A
 * distribution's curl that carries the fix under an older version number
 * passes; one that does not is refused, whatever its version.
 *
 * Fails closed: a probe that saw no handshake, a curl that exited other
 * than 60, a listener that failed, a timeout — every one refuses. Verdicts
 * are kept per curl binary (resolved path, device, inode, size, mtime,
 * `curl -V`, `CURL_SSL_BACKEND`) in memory, and on disk when a state
 * directory is given; only definite verdicts are kept on disk, for a day.
 *
 * The probe's certificates are made at run time (P-256, self-signed, valid
 * for an hour) and discarded: they identify nothing.
 */

import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { access, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { atomicWriteJSON } from './file-helpers.js';

/** Bumped whenever the probe changes what it proves: older verdicts are not reused. */
export const CURL_PROBE_VERSION = 1;

/** The upstream fix: curl/curl#23762, commit 22a680d, first in curl 8.24.0. */
export const CURL_UPSTREAM_FIX = {
  commit: '22a680d2c035c744ff5bcc8f09fdf8a3efc9175b',
  issue: 'https://github.com/curl/curl/issues/23762',
  firstRelease: '8.24.0',
} as const;

/** curl's exit code for a server certificate it could not verify. */
const CURL_PEER_FAILED_VERIFICATION = 60;

/** The protocols probed: a curl must verify in the handshake over each. */
export const CURL_PROBE_PROTOCOLS = ['TLSv1.2', 'TLSv1.3'] as const;
export type CurlProbeProtocol = (typeof CURL_PROBE_PROTOCOLS)[number];

/** What one probe run saw. */
export interface CurlProbeOutcome {
  readonly protocol: CurlProbeProtocol;
  /** The listener received a ClientHello. */
  readonly handshakeSeen: boolean;
  /** The listener received a non-empty client Certificate message. */
  readonly certificatePresented: boolean;
  /** curl's exit code, or null when it did not exit by itself (killed, not started). */
  readonly curlExit: number | null;
  /** Why the run itself failed (listener, timeout), or null. */
  readonly failure: string | null;
}

/** Why a curl is refused, by its probe outcomes; null when it verifies in the handshake. */
export type CurlProbeProblem =
  | 'certificate_presented'
  | 'probe_failed'
  | 'no_handshake'
  | 'unexpected_exit'
  | 'protocol_missing';

/**
 * The verdict on a set of probe outcomes. Pure; the desktop app's Rust
 * twin reads the same cases (`test/fixtures/curl-probe-cases.json`).
 * `certificate_presented` wins over every other problem: it is the one a
 * retry cannot change.
 */
export function curlProbeVerdict(outcomes: readonly CurlProbeOutcome[]): CurlProbeProblem | null {
  if (outcomes.some((o) => o.certificatePresented)) return 'certificate_presented';
  for (const protocol of CURL_PROBE_PROTOCOLS) {
    const runs = outcomes.filter((o) => o.protocol === protocol);
    if (runs.length === 0) return 'protocol_missing';
    for (const run of runs) {
      if (run.failure !== null) return 'probe_failed';
      if (!run.handshakeSeen) return 'no_handshake';
      if (run.curlExit !== CURL_PEER_FAILED_VERIFICATION) return 'unexpected_exit';
    }
  }
  return null;
}

/** What `curl -V` says about libcurl and its TLS backends — for diagnosis only. */
export interface CurlVersionInfo {
  /** libcurl's version, `[major, minor, patch]`, or null when unreadable. */
  readonly libcurl: readonly [number, number, number] | null;
  /** The TLS backends listed; in a multi-backend build parenthesised ones are not the default. */
  readonly backends: readonly { readonly name: string; readonly selected: boolean }[];
}

const LIBCURL_RE = /\blibcurl\/(\d+)\.(\d+)\.(\d+)/;
const TLS_BACKENDS = [
  'OpenSSL',
  'LibreSSL',
  'BoringSSL',
  'AWS-LC',
  'quictls',
  'GnuTLS',
  'wolfSSL',
  'mbedTLS',
  'rustls',
  'Schannel',
  'SecureTransport',
  'BearSSL',
];

/** Read `curl -V`'s first line. Pure. */
export function parseCurlVersion(text: string): CurlVersionInfo {
  const first = String(text).split('\n', 1)[0] ?? '';
  const match = LIBCURL_RE.exec(first);
  const libcurl: [number, number, number] | null = match
    ? [Number(match[1]), Number(match[2]), Number(match[3])]
    : null;
  const backends: { name: string; selected: boolean }[] = [];
  const after = match ? first.slice(match.index + match[0].length) : '';
  for (const token of after.trim().split(/\s+/)) {
    if (token === '') continue;
    const selected = !(token.startsWith('(') && token.endsWith(')'));
    const bare = selected ? token : token.slice(1, -1);
    const name = bare.split('/', 1)[0] ?? '';
    if (TLS_BACKENDS.some((b) => b.toLowerCase() === name.toLowerCase())) {
      backends.push({ name: bare, selected });
    }
  }
  return { libcurl, backends };
}

/** `curl 8.18.0 (OpenSSL/3.5.5)` — the diagnosis part of a refusal. */
function describeCurl(curlPath: string, versionText: string): string {
  const { libcurl, backends } = parseCurlVersion(versionText);
  const version = libcurl ? libcurl.join('.') : 'of an unreadable version';
  const tls = backends.map((b) => (b.selected ? b.name : `(${b.name})`)).join(' ');
  return `${curlPath} (curl ${version}${tls ? `, ${tls}` : ''})`;
}

const REMEDY =
  `Put a curl that verifies the server in the handshake first on the PATH: curl ${CURL_UPSTREAM_FIX.firstRelease} ` +
  `or later, or a build carrying upstream commit ${CURL_UPSTREAM_FIX.commit.slice(0, 7)} (${CURL_UPSTREAM_FIX.issue}). ` +
  'Check a curl with `lamaste-agent curl-check` (or `lamaste-server curl-check`).';

/** The refusal message for a problem. */
export function curlProbeRefusal(
  problem: CurlProbeProblem,
  curlPath: string,
  versionText: string,
  detail?: string,
): string {
  const which = describeCurl(curlPath, versionText);
  if (problem === 'certificate_presented') {
    return (
      `${which} presented a client certificate to a server it could not verify, before checking it, ` +
      "so Lamaste does not give it this machine's certificate to call the panel. " +
      REMEDY
    );
  }
  return (
    `Could not establish that ${which} verifies the server before presenting a client certificate ` +
    `(${problem}${detail ? `: ${detail}` : ''}), so Lamaste does not give it this machine's certificate. ` +
    REMEDY
  );
}

/** Thrown when the installed curl may present the client certificate before verifying the panel. */
export class CurlTlsRefusedError extends Error {
  readonly code = 'curl_verifies_after_handshake';
  constructor(message: string) {
    super(message);
    this.name = 'CurlTlsRefusedError';
  }
}

// ---------------------------------------------------------------------------
// The probe's certificates: a minimal self-signed X.509, made with node:crypto
// ---------------------------------------------------------------------------

function derLength(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  if (n < 0x100) return Buffer.from([0x81, n]);
  return Buffer.from([0x82, n >> 8, n & 0xff]);
}
function der(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), derLength(body.length), body]);
}
const OID_ECDSA_SHA256 = Buffer.from([0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02]);
const OID_COMMON_NAME = Buffer.from([0x06, 0x03, 0x55, 0x04, 0x03]);
function derName(cn: string): Buffer {
  return der(0x30, der(0x31, der(0x30, OID_COMMON_NAME, der(0x0c, Buffer.from(cn, 'utf8')))));
}
function derTime(date: Date): Buffer {
  const iso = date.toISOString(); // 2026-12-11T10:00:00.000Z
  const t = `${iso.slice(2, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
  return der(0x17, Buffer.from(t, 'ascii'));
}

interface ProbeIdentity {
  readonly certPem: string;
  readonly keyPem: string;
}

/** A self-signed P-256 certificate named `cn`, valid for an hour. */
function selfSigned(cn: string): ProbeIdentity {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const now = Date.now();
  const serial = Buffer.concat([Buffer.from([0x01]), randomBytes(8)]);
  const tbs = der(
    0x30,
    der(0xa0, der(0x02, Buffer.from([0x02]))),
    der(0x02, serial),
    der(0x30, OID_ECDSA_SHA256),
    derName(cn),
    der(0x30, derTime(new Date(now - 60_000)), derTime(new Date(now + 3_600_000))),
    derName(cn),
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = sign('sha256', tbs, { key: privateKey as KeyObject, dsaEncoding: 'der' });
  const cert = der(
    0x30,
    tbs,
    der(0x30, OID_ECDSA_SHA256),
    der(0x03, Buffer.concat([Buffer.from([0]), signature])),
  );
  const b64 = cert.toString('base64').replace(/.{64}/g, '$&\n');
  return {
    certPem: `-----BEGIN CERTIFICATE-----\n${b64}${b64.endsWith('\n') ? '' : '\n'}-----END CERTIFICATE-----\n`,
    keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

// ---------------------------------------------------------------------------
// Reading OpenSSL's protocol trace
// ---------------------------------------------------------------------------

/** What a listener's OpenSSL trace shows it received. Exported for tests. */
export function readProbeTrace(trace: string): {
  handshakeSeen: boolean;
  certificatePresented: boolean;
} {
  let received = false;
  let handshakeSeen = false;
  let certificatePresented = false;
  for (const line of trace.split('\n')) {
    if (/^Received\b.*Record/.test(line)) received = true;
    else if (/^Sent\b.*Record/.test(line)) received = false;
    else if (received) {
      if (/^\s+ClientHello\b/.test(line)) handshakeSeen = true;
      const match = /certificate_list, length=(\d+)/.exec(line);
      if (match && Number(match[1]) > 0) certificatePresented = true;
    }
  }
  return { handshakeSeen, certificatePresented };
}

// The listener: one connection, then it exits when its stdin closes. It
// takes its certificate on stdin, never in its arguments.
const LISTENER = `
const tls = require('node:tls');
let input = '';
process.stdin.on('data', (c) => {
  input += c;
  const nl = input.indexOf('\\n');
  if (nl === -1 || globalThis.started) return;
  globalThis.started = true;
  const { cert, key, protocol } = JSON.parse(input.slice(0, nl));
  const server = tls.createServer({
    cert, key, requestCert: true, rejectUnauthorized: false, enableTrace: true,
    minVersion: protocol, maxVersion: protocol,
  }, (socket) => { socket.on('error', () => {}); socket.end(); });
  server.on('tlsClientError', () => {});
  server.on('error', (e) => { process.stdout.write('ERROR ' + e.code + '\\n'); process.exit(3); });
  server.listen(0, '127.0.0.1', () => process.stdout.write('PORT ' + server.address().port + '\\n'));
});
process.stdin.on('end', () => process.exit(0));
`;

interface RunOptions {
  readonly timeoutMs: number;
}

/** One probe run: a listener for `protocol`, curl at it, the trace read. */
async function probeOnce(
  curl: string,
  protocol: CurlProbeProtocol,
  files: { readonly anchor: string; readonly clientCert: string; readonly clientKey: string },
  server: ProbeIdentity,
  { timeoutMs }: RunOptions,
): Promise<CurlProbeOutcome> {
  const listener = spawn(process.execPath, ['-e', LISTENER], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {},
  });
  let out = '';
  let trace = '';
  listener.stdout.on('data', (c: Buffer) => (out += c.toString()));
  listener.stderr.on('data', (c: Buffer) => (trace += c.toString()));
  const exited = new Promise<void>((resolve) => listener.once('exit', () => resolve()));
  const result = (curlExit: number | null, failure: string | null): CurlProbeOutcome => ({
    protocol,
    ...readProbeTrace(trace),
    curlExit,
    failure,
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    listener.stdin.write(
      `${JSON.stringify({ cert: server.certPem, key: server.keyPem, protocol })}\n`,
    );
    const port = await new Promise<number>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('the listener did not start')), timeoutMs);
      const check = (): void => {
        const match = /PORT (\d+)/.exec(out);
        if (match) resolve(Number(match[1]));
        else if (/ERROR/.test(out)) reject(new Error(`the listener failed (${out.trim()})`));
      };
      listener.stdout.on('data', check);
      listener.once('exit', () => reject(new Error('the listener ended before listening')));
    });
    clearTimeout(timer);
    const curlExit = await new Promise<number | null>((resolve, reject) => {
      const child = spawn(
        curl,
        [
          '-q',
          '-s',
          '-o',
          '/dev/null',
          '--noproxy',
          '*',
          '--max-time',
          String(Math.ceil(timeoutMs / 1000)),
          '--cacert',
          files.anchor,
          '--cert',
          files.clientCert,
          '--key',
          files.clientKey,
          `https://127.0.0.1:${port}/`,
        ],
        { stdio: 'ignore' },
      );
      timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs + 2_000);
      child.once('error', reject);
      child.once('exit', (code) => resolve(code));
    });
    clearTimeout(timer);
    listener.stdin.end();
    await Promise.race([exited, new Promise((r) => setTimeout(r, 2_000))]);
    return result(curlExit, null);
  } catch (err) {
    clearTimeout(timer);
    return result(null, err instanceof Error ? err.message : String(err));
  } finally {
    listener.kill('SIGKILL');
  }
}

/** The result of probing one curl. */
export interface CurlProbeResult {
  /** The curl binary probed, resolved. */
  readonly curlPath: string;
  /** `curl -V`, as it answered. */
  readonly version: string;
  readonly outcomes: readonly CurlProbeOutcome[];
  readonly problem: CurlProbeProblem | null;
  /** The refusal message, or null when curl verifies in the handshake. */
  readonly refusal: string | null;
}

async function runCapture(file: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (c: Buffer) => (out += c.toString()));
    child.once('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`${file} ${args.join(' ')} exited ${String(code)}`));
    });
  });
}

/** `curl` as the PATH resolves it (or a path as given), to its real file. */
export async function resolveCurlBinary(curl = 'curl'): Promise<string> {
  if (curl.includes('/')) return realpath(curl);
  for (const dir of (process.env['PATH'] ?? '').split(path.delimiter)) {
    if (dir === '') continue;
    const candidate = path.join(dir, curl);
    try {
      await access(candidate, fsConstants.X_OK);
      return await realpath(candidate);
    } catch {
      // next
    }
  }
  throw new Error(`${curl} was not found on the PATH`);
}

/** Probe `curl` over every protocol of {@link CURL_PROBE_PROTOCOLS}. Never cached. */
export async function probeCurl(
  curl = 'curl',
  { timeoutMs = 10_000 }: { timeoutMs?: number } = {},
): Promise<CurlProbeResult> {
  let curlPath = curl;
  let version = '';
  try {
    curlPath = await resolveCurlBinary(curl);
    version = await runCapture(curlPath, ['-V'], timeoutMs);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const outcomes = CURL_PROBE_PROTOCOLS.map((protocol) => ({
      protocol,
      handshakeSeen: false,
      certificatePresented: false,
      curlExit: null,
      failure: detail,
    }));
    return {
      curlPath,
      version,
      outcomes,
      problem: 'probe_failed',
      refusal: curlProbeRefusal('probe_failed', curlPath, version, detail),
    };
  }
  return probeResolved(curlPath, version, timeoutMs);
}

async function probeResolved(
  curlPath: string,
  version: string,
  timeoutMs: number,
): Promise<CurlProbeResult> {
  const dir = await mkdtemp(path.join(tmpdir(), 'lamaste-curl-probe-'));
  try {
    const anchor = selfSigned('lamaste curl probe: the CA curl is given');
    const client = selfSigned('lamaste curl probe: client');
    const files = {
      anchor: path.join(dir, 'anchor.pem'),
      clientCert: path.join(dir, 'client.pem'),
      clientKey: path.join(dir, 'client.key'),
    };
    await writeFile(files.anchor, anchor.certPem, { mode: 0o600, flag: 'wx' });
    await writeFile(files.clientCert, client.certPem, { mode: 0o600, flag: 'wx' });
    await writeFile(files.clientKey, client.keyPem, { mode: 0o600, flag: 'wx' });
    const outcomes: CurlProbeOutcome[] = [];
    for (const protocol of CURL_PROBE_PROTOCOLS) {
      const server = selfSigned('lamaste curl probe: a server curl cannot verify');
      outcomes.push(await probeOnce(curlPath, protocol, files, server, { timeoutMs }));
    }
    const problem = curlProbeVerdict(outcomes);
    const detail =
      problem === 'unexpected_exit'
        ? `exit ${outcomes.map((o) => `${o.protocol} ${String(o.curlExit)}`).join(', ')}`
        : problem === 'probe_failed'
          ? (outcomes.find((o) => o.failure !== null)?.failure ?? undefined)
          : undefined;
    return {
      curlPath,
      version,
      outcomes,
      problem,
      refusal: problem === null ? null : curlProbeRefusal(problem, curlPath, version, detail),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// The gate: verdicts kept per binary
// ---------------------------------------------------------------------------

/** How long a verdict kept on disk is trusted (a library under the binary can change). */
export const CURL_VERDICT_TTL_MS = 24 * 60 * 60 * 1000;
const VERDICTS_FILE = 'curl-verdicts.json';
const MAX_KEPT = 16;

interface KeptVerdict {
  readonly refusal: string | null;
  readonly checkedAt: number;
}

async function verdictKey(curlPath: string, version: string): Promise<string> {
  const s = await stat(curlPath);
  return createHash('sha256')
    .update(
      JSON.stringify({
        probe: CURL_PROBE_VERSION,
        path: curlPath,
        dev: s.dev,
        ino: s.ino,
        size: s.size,
        mtimeMs: s.mtimeMs,
        version,
        backend: process.env['CURL_SSL_BACKEND'] ?? null,
      }),
    )
    .digest('hex');
}

async function readKept(file: string): Promise<Record<string, KeptVerdict>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    const entries = (parsed as { v?: unknown; entries?: unknown } | null)?.entries;
    if ((parsed as { v?: unknown }).v !== 1 || typeof entries !== 'object' || entries === null) {
      return {};
    }
    const out: Record<string, KeptVerdict> = {};
    for (const [key, value] of Object.entries(entries as Record<string, unknown>)) {
      const v = value as { refusal?: unknown; checkedAt?: unknown } | null;
      if (
        v &&
        (v.refusal === null || typeof v.refusal === 'string') &&
        typeof v.checkedAt === 'number'
      ) {
        out[key] = { refusal: v.refusal, checkedAt: v.checkedAt };
      }
    }
    return out;
  } catch {
    return {};
  }
}

const verdicts = new Map<string, Promise<string | null>>();

/** Where to keep verdicts between processes. */
export interface CurlVerdictOptions {
  /** A directory only this user writes (mode 0700), e.g. the agent's state directory. */
  readonly stateDir?: string;
}

async function verdictFor(curl: string, stateDir: string | undefined): Promise<string | null> {
  let curlPath: string;
  let version: string;
  try {
    curlPath = await resolveCurlBinary(curl);
    version = await runCapture(curlPath, ['-V'], 10_000);
  } catch {
    return (await probeCurl(curl)).refusal;
  }
  const key = await verdictKey(curlPath, version);
  const file = stateDir ? path.join(stateDir, VERDICTS_FILE) : null;
  if (file) {
    const kept = (await readKept(file))[key];
    if (kept && Date.now() - kept.checkedAt < CURL_VERDICT_TTL_MS && kept.checkedAt <= Date.now()) {
      return kept.refusal;
    }
  }
  const result = await probeResolved(curlPath, version, 10_000);
  const definite = result.problem === null || result.problem === 'certificate_presented';
  if (file && definite) {
    const kept = await readKept(file);
    kept[key] = { refusal: result.refusal, checkedAt: Date.now() };
    const newest = Object.entries(kept)
      .sort((a, b) => b[1].checkedAt - a[1].checkedAt)
      .slice(0, MAX_KEPT);
    await atomicWriteJSON(
      file,
      { v: 1, entries: Object.fromEntries(newest) },
      { mode: 0o600, mkdirp: true, dirMode: 0o700, refuseSymlink: true },
    ).catch(() => {});
  }
  return result.refusal;
}

/**
 * Throw {@link CurlTlsRefusedError} unless `curl` (default: the one on the
 * PATH) was seen to verify the server inside the handshake. Probes once
 * per process and binary, and reuses a definite verdict kept in
 * `stateDir` for a day. Call it before every curl invocation that presents
 * a client certificate.
 */
export async function assertCurlVerifiesInHandshake(
  curl = 'curl',
  options: CurlVerdictOptions = {},
): Promise<void> {
  const memo = `${curl}\0${options.stateDir ?? ''}`;
  let verdict = verdicts.get(memo);
  if (!verdict) {
    verdict = verdictFor(curl, options.stateDir);
    verdicts.set(memo, verdict);
    // A refusal that was not definite may pass on the next process; within
    // this one it stands.
  }
  const refusal = await verdict;
  if (refusal !== null) throw new CurlTlsRefusedError(refusal);
}

/** Forget the verdicts kept in memory (tests). */
export function resetCurlTlsVerdicts(): void {
  verdicts.clear();
}
