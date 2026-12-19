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
 * A **control run** per protocol gives curl the listener's own certificate
 * as its CA: curl trusts it and must be seen presenting its certificate. A
 * control that shows nothing means the listener's trace could not be read
 * (a change in OpenSSL's trace format, say), and the probe refuses rather
 * than read silence as a pass.
 *
 * Fails closed: a probe that saw no handshake, a curl that exited other
 * than 60, a failed control, a listener that failed, a timeout — every one
 * refuses.
 *
 * **One command builder.** Every curl invocation that presents a client
 * certificate, and the probe itself, is built by {@link curlCommand}: the
 * verified binary's absolute path, and `-q` first, so no `.curlrc` (an
 * `insecure`, `ssl-backend` or `proxy-insecure` line) applies to either.
 * {@link assertCurlVerifiesInHandshake} returns the {@link VerifiedCurl}
 * whose path the call must execute.
 *
 * **Verdicts** are kept per binary — resolved path, device, inode, size,
 * mtime, `curl -V`, `CURL_SSL_BACKEND`, the probe version — and, on Linux,
 * per shared object the probed curl had mapped (read from
 * `/proc/<pid>/maps` while it ran: libcurl, its TLS library, everything it
 * links), each by device, inode, size and mtime. On macOS the system curl's
 * libraries live in the dyld shared cache, not in files of their own, so
 * only the binary's identity counts there; an OS update replaces the binary
 * too. Every assertion re-resolves the PATH and re-checks that identity
 * (a stat per file and one `curl -V`) and probes again on any change. A
 * verdict is trusted for {@link CURL_VERDICT_TTL_MS} in memory and on disk
 * alike; only definite verdicts are kept on disk (0600, written atomically,
 * ignored unless owned by this user and not group- or world-writable).
 *
 * The probe's certificates are made at run time (P-256, self-signed, valid
 * for an hour) and discarded: they identify nothing.
 */

import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { atomicWriteJSON } from './file-helpers.js';

/** Bumped whenever the probe changes what it proves: older verdicts are not reused. */
export const CURL_PROBE_VERSION = 2;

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

/** `verify`: curl cannot verify the listener. `control`: curl trusts it. */
export type CurlProbeRunKind = 'verify' | 'control';

/** What one probe run saw. */
export interface CurlProbeOutcome {
  readonly kind: CurlProbeRunKind;
  readonly protocol: CurlProbeProtocol;
  /** The listener received a ClientHello. */
  readonly handshakeSeen: boolean;
  /** The listener received a non-empty client Certificate message. */
  readonly certificatePresented: boolean;
  /** curl's exit code, or null when it did not exit by itself (killed, not started). */
  readonly curlExit: number | null;
  /** Why the run itself failed (listener, timeout), or null. */
  readonly failure: string | null;
  /**
   * The run could not take place for a reason of its environment, before
   * curl was run: a file of the run could not be written (a read-only or
   * full file system), or the listener could not start (spawning it
   * failed, it ended or reported an error before listening, it did not
   * listen in time, its Node lacks what it needs). Such a probe is
   * `probe_environment`: refused, not kept. A listener that ends once curl
   * is connected is not this: that run's evidence is spoiled
   * (`probe_failed`).
   */
  readonly environment?: boolean | undefined;
}

/** Why a curl is refused, by its probe outcomes; null when it verifies in the handshake. */
export type CurlProbeProblem =
  | 'certificate_presented'
  | 'probe_failed'
  | 'probe_environment'
  | 'no_handshake'
  | 'unexpected_exit'
  | 'protocol_missing';

/**
 * The verdict on a set of probe outcomes. Pure; the desktop app's Rust
 * twin reads the same cases (`test/fixtures/curl-probe-cases.json`).
 * `certificate_presented` (in a verify run) wins over every other problem:
 * it is the one a retry cannot change. A control run that did not see the
 * certificate presented is `probe_failed`.
 */
export function curlProbeVerdict(outcomes: readonly CurlProbeOutcome[]): CurlProbeProblem | null {
  const verify = outcomes.filter((o) => o.kind === 'verify');
  if (verify.some((o) => o.certificatePresented)) return 'certificate_presented';
  for (const protocol of CURL_PROBE_PROTOCOLS) {
    const runs = verify.filter((o) => o.protocol === protocol);
    if (runs.length === 0) return 'protocol_missing';
    for (const run of runs) {
      if (run.failure !== null) return 'probe_failed';
      if (!run.handshakeSeen) return 'no_handshake';
      if (run.curlExit !== CURL_PEER_FAILED_VERIFICATION) return 'unexpected_exit';
    }
  }
  for (const protocol of CURL_PROBE_PROTOCOLS) {
    const controls = outcomes.filter((o) => o.kind === 'control' && o.protocol === protocol);
    if (controls.length === 0) return 'protocol_missing';
    for (const control of controls) {
      if (control.failure !== null || !control.handshakeSeen || !control.certificatePresented) {
        return 'probe_failed';
      }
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
  if (problem === 'probe_environment') {
    return (
      `Could not run the check of ${which}${detail ? `: ${detail}` : ''}. ` +
      'This is a problem of this machine or of the service running Lamaste (the check needs a ' +
      'directory it can write, and a loopback listener), not a finding about curl. Until the check ' +
      "can run, Lamaste does not give curl this machine's certificate."
    );
  }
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
// The one command builder
// ---------------------------------------------------------------------------

/** A curl invocation: the file to execute and its arguments. */
export interface CurlCommand {
  readonly file: string;
  readonly args: string[];
}

/**
 * The invocation of `curl` (an absolute path) with `args`: `-q` first, so
 * no `.curlrc` applies. Every curl call that presents a client
 * certificate, and every probe run, is built here.
 */
export function curlCommand(curl: string, args: readonly string[]): CurlCommand {
  return { file: curl, args: ['-q', ...args] };
}

/** Long options that give curl a client identity, or a config that could. */
const CERTIFICATE_LONG_OPTIONS = ['cert', 'key', 'config', 'proxy-cert', 'proxy-key'] as const;
/**
 * curl's long options whose name is a shortening of one of those: an option
 * of their own, matched exactly before any shortening is read.
 */
const OTHER_LONG_OPTIONS: ReadonlySet<string> = new Set(['proxy']);
/** Short options that do: `-E` (`--cert`) and `-K` (`--config`). */
const CERTIFICATE_SHORT_OPTIONS = new Set(['E', 'K']);
/** Short options that take a value: the rest of a cluster after one is that value. */
const SHORT_OPTIONS_WITH_VALUE = new Set('AbcCdDeEFHKmoPQrtTuUwxXyYz');

/**
 * The option in `args` that would make curl present a client certificate,
 * or read a config that could name one — `--cert`, `--key`, `--config`,
 * `--proxy-cert`, `--proxy-key` (also as `--name=value`, and any shortening
 * of the name, as curl has accepted an unambiguous abbreviation — but not
 * `--proxy`, an option of its own, matched exactly first), `-E`,
 * `-K` (also in a cluster of short options before any that takes a value,
 * `-sE`, `-sKfile`) — or null. It names the option only, never its value
 * (`--cert=<file>:<password>`).
 *
 * For calls that run curl by name, from the PATH: such a call presents no
 * certificate (`curlCommand` builds those that do), so its arguments are
 * refused when they would. Each argument is read alone, so an option's
 * value that looks like one of these is refused too: a refusal errs on the
 * safe side. A URL (`http://`, `https://`) is never an option. The
 * desktop's `api::certificate_option` reads the same cases
 * (`test/fixtures/curl-certificate-args-cases.json`).
 */
export function curlCertificateOption(args: readonly string[]): string | null {
  for (const arg of args) {
    if (arg.startsWith('http://') || arg.startsWith('https://')) continue;
    if (arg.startsWith('--')) {
      const name = arg.slice(2).split('=', 1)[0] ?? '';
      if (name === '') continue;
      if (OTHER_LONG_OPTIONS.has(name)) continue;
      const option = CERTIFICATE_LONG_OPTIONS.find((full) => full.startsWith(name));
      if (option !== undefined) return `--${option}`;
      continue;
    }
    if (!arg.startsWith('-')) continue;
    for (const letter of arg.slice(1)) {
      if (CERTIFICATE_SHORT_OPTIONS.has(letter)) return `-${letter}`;
      if (SHORT_OPTIONS_WITH_VALUE.has(letter)) break;
    }
  }
  return null;
}

/** Throw when {@link curlCertificateOption} finds an option in `args`. */
export function assertNoCurlCertificateOption(args: readonly string[]): void {
  const option = curlCertificateOption(args);
  if (option !== null) {
    throw new Error(
      `curl is run here without a verified binary, so it must present no client certificate: ${option} refused`,
    );
  }
}

/** A curl seen to verify the server inside the handshake. */
export interface VerifiedCurl {
  /** The binary probed, resolved: the call must execute exactly this file. */
  readonly path: string;
  /** {@link curlCommand} for this binary. */
  command(args: readonly string[]): CurlCommand;
}

function verifiedCurl(curlPath: string): VerifiedCurl {
  return { path: curlPath, command: (args) => curlCommand(curlPath, args) };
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
const OID_SUBJECT_ALT_NAME = Buffer.from([0x06, 0x03, 0x55, 0x1d, 0x11]);
function derName(cn: string): Buffer {
  return der(0x30, der(0x31, der(0x30, OID_COMMON_NAME, der(0x0c, Buffer.from(cn, 'utf8')))));
}
function derTime(date: Date): Buffer {
  const iso = date.toISOString(); // 2026-12-11T10:00:00.000Z
  const t = `${iso.slice(2, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
  return der(0x17, Buffer.from(t, 'ascii'));
}
/** subjectAltName = IP:127.0.0.1, so a curl that trusts the certificate also accepts the address. */
const SAN_LOOPBACK = der(
  0xa3,
  der(
    0x30,
    der(0x30, OID_SUBJECT_ALT_NAME, der(0x04, der(0x30, der(0x87, Buffer.from([127, 0, 0, 1]))))),
  ),
);

interface ProbeIdentity {
  readonly certPem: string;
  readonly keyPem: string;
}

/** A self-signed P-256 certificate named `cn` (for 127.0.0.1), valid for an hour. */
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
    SAN_LOOPBACK,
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

/** The prefix of the listener's own lines in its trace: `LAMASTE-PROBE <nonce> `. */
const MARK = 'LAMASTE-PROBE';

/**
 * A record header, a handshake message and a certificate list as OpenSSL prints them. The record
 * header is `Received Record` up to OpenSSL 3.1 (Node 20, Node 22 before 22.20, Node 24 before
 * 24.5, and a Node built against such a system OpenSSL) and `Received TLS Record` from 3.2 on; the
 * other lines read here are the same in both (test/fixtures/probe-traces).
 */
const RECORD_HEADER = /^(Sent|Received) (?:TLS )?Record$/;
const HANDSHAKE_MESSAGE = /^ {4}([A-Za-z]+), Length=\d+$/;
const CERTIFICATE_LIST = /^ {6}certificate_list, length=(\d+)$/;
const ALPN_EXTENSION =
  /^ {8}extension_type=application_layer_protocol_negotiation\(16\), length=\d+$/;

/** What a listener's trace shows. */
export interface ProbeTrace {
  /** At least one ClientHello was received. */
  readonly handshakeSeen: boolean;
  /** A non-empty certificate list was received: a client presented a certificate. */
  readonly certificatePresented: boolean;
  /**
   * Every handshake's trace is whole: the listener sent its Certificate on
   * that connection, and the listener's line that the connection ended
   * follows. Only then may the trace show that no certificate was presented.
   */
  readonly complete: boolean;
  /**
   * A client offered an application protocol name with a control character,
   * a space or DEL in it, as Node passes the name (each byte's high bit
   * cleared: a line break is always seen, a non-ASCII byte may not be).
   */
  readonly forged: boolean;
}

/**
 * What a listener's OpenSSL trace shows it received. Exported for tests.
 *
 * The trace is OpenSSL's, and part of it is the client's own text:
 * OpenSSL prints the protocol names a ClientHello offers (ALPN) as they
 * are, so a client can write lines of any shape into it. Hence:
 * - Only the listener's own lines carry `nonce`, chosen by the parent for
 *   this run and given to the listener on its stdin; no client knows it.
 *   They say when a connection was accepted and when it ended, after
 *   everything the listener read from it; that a ClientHello offering
 *   protocols has been read; and whether a name it offered had a control
 *   character, a space or DEL in it (as Node passes the names: with each
 *   byte's high bit cleared, so a line break is always seen, while a
 *   non-ASCII byte may not be).
 * - A ClientHello's body is skipped. One that offers protocols, up to the
 *   listener's line that it was read (OpenSSL prints their names after
 *   its line for the extension, so that line is its own; without the
 *   listener's line the body never ends, and the handshake is never
 *   complete); one offering none — it has no text of the client's —, up
 *   to the next record header.
 * - Only lines of the exact shape OpenSSL prints are read.
 * - Each handshake belongs to the connection the listener accepted last
 *   that has none yet (a second ClientHello before the listener sent its
 *   Certificate is the same handshake: a HelloRetryRequest). It is
 *   complete when the listener sent its Certificate on it and that
 *   connection ended; a handshake no connection accounts for never is.
 *
 */
export function readProbeTrace(trace: string, nonce: string): ProbeTrace {
  const prefix = `${MARK} ${nonce} `;
  interface Handshake {
    sentCertificate: boolean;
    ended: boolean;
  }
  interface Connection {
    open: boolean;
    handshake: Handshake | null;
  }
  const connections = new Map<string, Connection>();
  const handshakes: Handshake[] = [];
  let current: Connection | null = null;
  let received: boolean | null = null;
  let inClientHello = false;
  let untilHello = false;
  let certificatePresented = false;
  let forged = false;
  for (const line of trace.split('\n')) {
    if (line.startsWith(prefix)) {
      const [what, id, ...rest] = line.slice(prefix.length).split(' ');
      if (rest.length > 0) continue;
      if (what === 'CONNECTION' && id !== undefined && !connections.has(id)) {
        connections.set(id, { open: true, handshake: null });
      } else if (what === 'ENDED' && id !== undefined) {
        const connection = connections.get(id);
        if (connection) {
          connection.open = false;
          if (connection.handshake) connection.handshake.ended = true;
        }
      } else if (what === 'HELLO' && id === undefined) {
        inClientHello = false;
        untilHello = false;
      } else if (what === 'FORGED' && id === undefined) {
        forged = true;
      }
      continue;
    }
    if (untilHello) continue;
    const header = RECORD_HEADER.exec(line);
    if (header) {
      received = header[1] === 'Received';
      inClientHello = false;
      continue;
    }
    if (inClientHello) {
      if (ALPN_EXTENSION.test(line)) untilHello = true;
      continue;
    }
    const message = HANDSHAKE_MESSAGE.exec(line);
    if (message && received === true && message[1] === 'ClientHello') {
      inClientHello = true;
      const retry =
        current !== null &&
        current.open &&
        current.handshake !== null &&
        !current.handshake.sentCertificate;
      if (retry) continue;
      const handshake: Handshake = { sentCertificate: false, ended: false };
      handshakes.push(handshake);
      current = null;
      for (const connection of connections.values()) {
        if (connection.open && connection.handshake === null) current = connection;
      }
      if (current) current.handshake = handshake;
      continue;
    }
    const list = CERTIFICATE_LIST.exec(line);
    if (list && Number(list[1]) > 0) {
      if (received === true) certificatePresented = true;
      else if (received === false && current?.handshake) current.handshake.sentCertificate = true;
    }
  }
  return {
    handshakeSeen: handshakes.length > 0,
    certificatePresented,
    complete:
      handshakes.length > 0 && !forged && handshakes.every((h) => h.sentCertificate && h.ended),
    forged,
  };
}

// The listener: it takes its certificate and the run's nonce on stdin,
// never in its arguments or environment, and writes OpenSSL's trace to its
// stderr — a regular file, never a pipe (see probeOnce). Once its stdin
// closes it exits as soon as no connection it accepted is still open,
// never before: a TLS 1.3 client sends its Certificate after the server's
// Finished, so a client may be done before the listener has read that
// flight. A curl that got as far as a handshake was accepted, so it is
// counted.
/** The listener's program. Exported for this module's tests only (not by the package). */
export const LISTENER = `
const tls = require('node:tls');
const fs = require('node:fs');
let server = null;
let nonce = '';
let accepted = 0;
// The listener's own lines in the trace (fd 2), marked with the run's nonce.
const mark = (what) => fs.writeSync(2, '\\n${MARK} ' + nonce + ' ' + what + '\\n');
let input = '';
process.stdin.on('data', (c) => {
  input += c;
  const nl = input.indexOf('\\n');
  if (nl === -1 || globalThis.started) return;
  globalThis.started = true;
  // ALPNCallback came in Node 20.4; an older Node ignores the option, and
  // its traces could not be read.
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 20 || (major === 20 && minor < 4)) {
    process.stdout.write('ERROR NODE_BEFORE_20_4\\n');
    process.exit(3);
  }
  const options = JSON.parse(input.slice(0, nl));
  if (!/^[0-9a-f]{32}$/.test(options.nonce)) process.exit(4);
  nonce = options.nonce;
  server = tls.createServer({
    cert: options.cert, key: options.key, requestCert: true, rejectUnauthorized: false,
    enableTrace: true, minVersion: options.protocol, maxVersion: options.protocol,
    // Called once a ClientHello offering protocols has been read (and
    // traced). OpenSSL printed their names as they are. Node passes each
    // name with every byte's high bit cleared: FORGED is any name with a
    // control character (a line break among them), a space or DEL in it.
    // The listener never selects a name of the client's — OpenSSL would
    // print it in the listener's own records — only http/1.1; a client
    // that does not offer it gets a fatal no_application_protocol alert
    // (returning nothing), before the listener sends its Certificate.
    ALPNCallback: ({ protocols }) => {
      if (!protocols.every((p) => /^[!-~]+$/.test(p))) mark('FORGED');
      mark('HELLO');
      return protocols.includes('http/1.1') ? 'http/1.1' : undefined;
    },
  // resume(): read on to the client's end, so the connection closes (and
  // close() below can call back) once the client is done.
  }, (socket) => { socket.on('error', () => {}); socket.resume(); socket.end(); });
  // Accepted, before anything is read from it; ended, after everything
  // read from it was traced.
  server.on('connection', (raw) => {
    const id = String(++accepted);
    mark('CONNECTION ' + id);
    raw.on('close', () => mark('ENDED ' + id));
  });
  server.on('tlsClientError', () => {});
  server.on('error', (e) => { process.stdout.write('ERROR ' + e.code + '\\n'); process.exit(3); });
  server.listen(0, '127.0.0.1', () => process.stdout.write('PORT ' + server.address().port + '\\n'));
});
// close() stops accepting and calls back once every connection it
// accepted has ended. The listener then exits when nothing is left to do:
// after each connection's close event (its ENDED line), which comes after
// that callback. Exit 0 only once close() has called back: a listener
// whose event loop ran dry without it did not see every connection end.
let closed = false;
process.stdin.on('end', () => {
  if (server === null) process.exit(0);
  server.close(() => { closed = true; });
});
process.on('beforeExit', () => process.exit(closed ? 0 : 5));
`;

interface ProbeFiles {
  readonly anchor: string;
  readonly clientCert: string;
  readonly clientKey: string;
}

/** Wait for `child` to exit, killing it after `timeoutMs`; its exit code, or null. */
function exitOf(child: ReturnType<typeof spawn>, timeoutMs: number): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.once('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}

/** The arguments of one probe run of curl at `port`, `ca` its only CA. */
function probeArgs(port: number, ca: string, files: ProbeFiles, timeoutMs: number): string[] {
  return [
    '-s',
    '-o',
    '/dev/null',
    '--noproxy',
    '*',
    '--max-time',
    String(Math.ceil(timeoutMs / 1000)),
    '--cacert',
    ca,
    '--cert',
    files.clientCert,
    '--key',
    files.clientKey,
    `https://127.0.0.1:${port}/`,
  ];
}

/** The listener's program for a run: LISTENER, or a test's stand-in. */
type ListenerFor = (kind: CurlProbeRunKind, protocol: CurlProbeProtocol) => string;
const theListener: ListenerFor = () => LISTENER;

/** One probe run: a listener for `protocol`, curl at it, the trace read. */
async function probeOnce(
  curl: string,
  kind: CurlProbeRunKind,
  protocol: CurlProbeProtocol,
  files: ProbeFiles,
  dir: string,
  timeoutMs: number,
  listenerFor: ListenerFor,
): Promise<CurlProbeOutcome> {
  const server = selfSigned('lamaste curl probe: listener');
  // Marks the listener's own lines in its trace; known to no client.
  const nonce = randomBytes(16).toString('hex');
  // verify: another certificate as curl's only CA; control: the listener's own.
  const notRun = (failure: string): CurlProbeOutcome => ({
    kind,
    protocol,
    handshakeSeen: false,
    certificatePresented: false,
    curlExit: null,
    failure,
    environment: true,
  });
  let ca = files.anchor;
  if (kind === 'control') {
    ca = path.join(dir, `control-${protocol}.pem`);
    try {
      await writeFile(ca, server.certPem, { mode: 0o600, flag: 'wx' });
    } catch (err) {
      return notRun(`writing the control run's CA in ${dir}: ${errorText(err)}`);
    }
  }
  // OpenSSL writes the trace to the listener's stderr with plain write(2),
  // not through Node's stream. A pipe there is non-blocking by the time the
  // listener serves a connection (Node sets O_NONBLOCK on it): once the pipe
  // is full, because this process is slow to read it, a write fails with
  // EAGAIN and that part of the trace is gone — a certificate presented
  // goes unseen, and the control run refuses a sound curl. A regular file
  // never refuses a write.
  const tracePath = path.join(dir, `trace-${kind}-${protocol}.txt`);
  let traceFile;
  try {
    traceFile = await open(tracePath, 'wx', 0o600);
  } catch (err) {
    return notRun(`making the listener's trace file in ${dir}: ${errorText(err)}`);
  }
  let listener: ReturnType<typeof spawn>;
  try {
    listener = spawn(process.execPath, ['-e', listenerFor(kind, protocol)], {
      stdio: ['pipe', 'pipe', traceFile.fd],
      env: {},
    });
  } catch (err) {
    return notRun(`starting the listener: ${errorText(err)}`);
  } finally {
    await traceFile.close();
  }
  // A failed spawn is reported as an 'error' event (and no 'exit').
  let spawnError: string | null = null;
  listener.once('error', (err) => {
    spawnError = `starting the listener: ${errorText(err)}`;
  });
  const stdin = listener.stdin;
  const stdout = listener.stdout;
  if (!stdin || !stdout) {
    listener.kill('SIGKILL');
    return notRun('the listener has no stdin or stdout');
  }
  let out = '';
  stdout.on('data', (c: Buffer) => (out += c.toString()));
  // Only a listener that exited 0 closed every connection it accepted (see
  // LISTENER). One that died — a signal, an abort, out of memory — may have
  // stopped before the client's last flight: its trace proves nothing.
  const closed = new Promise<string | null>((resolve) =>
    listener.once('close', (code: number | null, signal: NodeJS.Signals | null) =>
      resolve(
        code === 0 && signal === null
          ? null
          : `the listener ended with ${signal ?? `exit ${String(code)}`} before finishing`,
      ),
    ),
  );
  let ended: string | null = 'the listener did not finish reading the connection in time';
  const result = async (
    curlExit: number | null,
    failure: string | null,
  ): Promise<CurlProbeOutcome> => {
    let trace: string;
    try {
      trace = await readFile(tracePath, 'utf8');
    } catch (err) {
      return {
        kind,
        protocol,
        handshakeSeen: false,
        certificatePresented: false,
        curlExit,
        failure: `reading the listener's trace: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    const { handshakeSeen, certificatePresented, complete, forged } = readProbeTrace(trace, nonce);
    // A forged name fails the run whatever else the trace shows.
    const incomplete = forged
      ? 'a client offered a protocol name with a control character, a space or DEL in it'
      : handshakeSeen && !certificatePresented && !complete
        ? "the listener's trace does not reach the end of every connection"
        : null;
    return {
      kind,
      protocol,
      handshakeSeen,
      certificatePresented,
      curlExit,
      failure: failure ?? ended ?? incomplete,
    };
  };
  let timer: NodeJS.Timeout | undefined;
  let listening = false;
  try {
    stdin.on('error', () => {});
    stdin.write(
      `${JSON.stringify({ cert: server.certPem, key: server.keyPem, protocol, nonce })}\n`,
    );
    const port = await new Promise<number>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('the listener did not start')), timeoutMs);
      const check = (): void => {
        const match = /PORT (\d+)/.exec(out);
        if (match) resolve(Number(match[1]));
        else if (/ERROR/.test(out)) reject(new Error(`the listener failed (${out.trim()})`));
      };
      stdout.on('data', check);
      listener.once('exit', () => reject(new Error('the listener ended before listening')));
      listener.once('error', () => reject(new Error(spawnError ?? 'the listener did not start')));
    });
    clearTimeout(timer);
    listening = true;
    const { file, args } = curlCommand(curl, probeArgs(port, ca, files, timeoutMs));
    const curlExit = await exitOf(spawn(file, args, { stdio: 'ignore' }), timeoutMs + 2_000);
    // The listener exits once every connection it accepted has closed: only
    // then has it read (and traced) all the client sent. Not finishing in
    // time is a failed run, never a verdict.
    stdin.end();
    ended = await Promise.race([
      closed,
      new Promise<string>((r) => {
        timer = setTimeout(
          () => r('the listener did not finish reading the connection in time'),
          timeoutMs,
        );
      }),
    ]);
    clearTimeout(timer);
    return await result(curlExit, null);
  } catch (err) {
    clearTimeout(timer);
    // Before the listener listened, curl never ran: the run did not take
    // place, for a reason of this machine.
    if (!listening) return notRun(spawnError ?? errorText(err));
    return await result(null, err instanceof Error ? err.message : String(err));
  } finally {
    listener.kill('SIGKILL');
  }
}

// ---------------------------------------------------------------------------
// The shared objects a curl runs with (Linux)
// ---------------------------------------------------------------------------

/** A file's identity: device, inode, size, mtime. */
export interface FileIdentity {
  readonly path: string;
  readonly dev: number;
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
}

async function identityOf(file: string): Promise<FileIdentity> {
  const s = await stat(file);
  return { path: file, dev: s.dev, ino: s.ino, size: s.size, mtimeMs: s.mtimeMs };
}

function sameIdentity(a: FileIdentity, b: FileIdentity): boolean {
  return (
    a.path === b.path &&
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs
  );
}

/** The shared objects a `/proc/<pid>/maps` lists, by path. Pure; exported for tests. */
export function sharedObjectsOfMaps(maps: string): string[] {
  const found = new Set<string>();
  for (const line of maps.split('\n')) {
    // address perms offset dev inode path
    const match = /^\S+\s+\S+\s+\S+\s+\S+\s+(\d+)\s+(\/.*)$/.exec(line);
    if (!match || match[1] === '0') continue;
    const file = (match[2] ?? '').replace(/ \(deleted\)$/, '');
    if (/\.so(\.|$)/.test(path.basename(file))) found.add(file);
  }
  return [...found].sort();
}

/**
 * The shared objects `curl` maps while it runs, on Linux: curl is pointed
 * at a loopback socket that accepts and never answers, and its
 * `/proc/<pid>/maps` is read while it waits. Elsewhere: none (macOS's
 * system libraries are in the dyld shared cache).
 */
async function sharedObjectsOf(curl: string, timeoutMs: number): Promise<FileIdentity[]> {
  if (process.platform !== 'linux') return [];
  const server = net.createServer();
  const accepted = new Promise<net.Socket>((resolve) => server.once('connection', resolve));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as net.AddressInfo;
  const { file, args } = curlCommand(curl, [
    '-s',
    '-o',
    '/dev/null',
    '--noproxy',
    '*',
    '--max-time',
    String(Math.ceil(timeoutMs / 1000)),
    `https://127.0.0.1:${port}/`,
  ]);
  const child = spawn(file, args, { stdio: 'ignore' });
  const exited = exitOf(child, timeoutMs + 2_000).catch(() => null);
  let timer: NodeJS.Timeout | undefined;
  try {
    const socket = await Promise.race([
      accepted,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('curl did not connect')), timeoutMs);
      }),
      exited.then(() => {
        throw new Error('curl ended before connecting');
      }),
    ]);
    const maps = await readFile(`/proc/${String(child.pid)}/maps`, 'utf8');
    socket.destroy();
    const objects = sharedObjectsOfMaps(maps);
    if (objects.length === 0) throw new Error('no shared objects mapped');
    return await Promise.all(objects.map(identityOf));
  } finally {
    clearTimeout(timer);
    child.kill('SIGKILL');
    server.close();
    await exited;
  }
}

// ---------------------------------------------------------------------------
// Probing
// ---------------------------------------------------------------------------

/** The result of probing one curl. */
export interface CurlProbeResult {
  /** The curl binary probed, resolved. */
  readonly curlPath: string;
  /** `curl -V`, as it answered. */
  readonly version: string;
  readonly outcomes: readonly CurlProbeOutcome[];
  /** The shared objects the probed curl had mapped (Linux), by identity. */
  readonly libraries: readonly FileIdentity[];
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

function failedProbe(curlPath: string, version: string, detail: string): CurlProbeResult {
  const outcomes: CurlProbeOutcome[] = [];
  for (const kind of ['verify', 'control'] as const) {
    for (const protocol of CURL_PROBE_PROTOCOLS) {
      outcomes.push({
        kind,
        protocol,
        handshakeSeen: false,
        certificatePresented: false,
        curlExit: null,
        failure: detail,
      });
    }
  }
  return {
    curlPath,
    version,
    outcomes,
    libraries: [],
    problem: 'probe_failed',
    refusal: curlProbeRefusal('probe_failed', curlPath, version, detail),
  };
}

/**
 * A probe that could not run for a reason of its environment — its working
 * directory cannot be made or written (a read-only file system, a full disk,
 * a sandbox) — rather than anything curl did. Still a refusal: it fails
 * closed, but says what it is.
 */
function environmentProbe(curlPath: string, version: string, detail: string): CurlProbeResult {
  const failed = failedProbe(curlPath, version, detail);
  return {
    ...failed,
    problem: 'probe_environment',
    refusal: curlProbeRefusal('probe_environment', curlPath, version, detail),
  };
}

/** An error's message, with its code when it has one (`EROFS: …` already carries it). */
function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The prefix of a probe's working directory inside a state directory. */
const PROBE_DIR_PREFIX = '.curl-probe-';
/** A probe directory older than this was left by a process that died mid-probe. */
const STALE_PROBE_DIR_MS = 10 * 60 * 1000;

/**
 * Remove probe directories a crash left in `workDir`: this user's own,
 * real directories (not links), older than {@link STALE_PROBE_DIR_MS} — a
 * younger one may be another process's probe in flight. Best effort.
 */
async function sweepStaleProbeDirs(workDir: string, now: number): Promise<void> {
  let names: string[];
  try {
    names = await readdir(workDir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.startsWith(PROBE_DIR_PREFIX)) continue;
    const full = path.join(workDir, name);
    try {
      const s = await lstat(full);
      if (!s.isDirectory()) continue;
      if (typeof process.getuid === 'function' && s.uid !== process.getuid()) continue;
      if (now - s.mtimeMs < STALE_PROBE_DIR_MS) continue;
      await rm(full, { recursive: true, force: true });
    } catch {
      // gone already, or not ours to remove
    }
  }
}

/**
 * The probe's working directory: a fresh 0700 directory in `workDir` (the
 * caller's state directory, made 0700 when missing) or, without one, in the
 * system's temporary directory. A probe never depends on the temporary
 * directory when its caller has a state directory: a service whose sandbox
 * makes /tmp read-only can still run it wherever it keeps its verdicts.
 */
async function makeProbeDir(workDir: string | null): Promise<string> {
  if (workDir === null) return mkdtemp(path.join(tmpdir(), 'lamaste-curl-probe-'));
  await mkdir(workDir, { recursive: true, mode: 0o700 });
  await sweepStaleProbeDirs(workDir, Date.now());
  return mkdtemp(path.join(workDir, PROBE_DIR_PREFIX));
}

async function probeResolved(
  curlPath: string,
  version: string,
  timeoutMs: number,
  listenerFor: ListenerFor = theListener,
  workDir: string | null = null,
): Promise<CurlProbeResult> {
  let libraries: FileIdentity[];
  try {
    libraries = await sharedObjectsOf(curlPath, timeoutMs);
  } catch (err) {
    return failedProbe(
      curlPath,
      version,
      `reading its shared objects: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  let dir: string;
  try {
    dir = await makeProbeDir(workDir);
  } catch (err) {
    return environmentProbe(
      curlPath,
      version,
      `its working directory could not be made in ${workDir ?? tmpdir()}: ${errorText(err)}`,
    );
  }
  try {
    const anchor = selfSigned('lamaste curl probe: the CA curl is given');
    const client = selfSigned('lamaste curl probe: client');
    const files = {
      anchor: path.join(dir, 'anchor.pem'),
      clientCert: path.join(dir, 'client.pem'),
      clientKey: path.join(dir, 'client.key'),
    };
    try {
      await writeFile(files.anchor, anchor.certPem, { mode: 0o600, flag: 'wx' });
      await writeFile(files.clientCert, client.certPem, { mode: 0o600, flag: 'wx' });
      await writeFile(files.clientKey, client.keyPem, { mode: 0o600, flag: 'wx' });
    } catch (err) {
      return environmentProbe(
        curlPath,
        version,
        `its working directory ${dir} could not be written: ${errorText(err)}`,
      );
    }
    const outcomes: CurlProbeOutcome[] = [];
    for (const kind of ['verify', 'control'] as const) {
      for (const protocol of CURL_PROBE_PROTOCOLS) {
        outcomes.push(
          await probeOnce(curlPath, kind, protocol, files, dir, timeoutMs, listenerFor),
        );
      }
    }
    // A definite finding about curl — its certificate seen presented, or a
    // verify run that took place and showed no handshake or another exit —
    // stands whatever else happened, and is kept: a curl cannot hide its own
    // finding behind a later run its environment kept from taking place.
    // Otherwise such a run makes the whole probe an environment problem —
    // refused, not kept.
    const notRunOutcome = outcomes.find((o) => o.environment === true);
    const verdict =
      notRunOutcome === undefined ? curlProbeVerdict(outcomes) : definiteFinding(outcomes);
    if (verdict === null && notRunOutcome !== undefined) {
      const detail = notRunOutcome.failure ?? 'a run could not take place';
      return {
        curlPath,
        version,
        outcomes,
        libraries,
        problem: 'probe_environment',
        refusal: curlProbeRefusal('probe_environment', curlPath, version, detail),
      };
    }
    const problem = verdict;
    const verify = outcomes.filter((o) => o.kind === 'verify' && o.environment !== true);
    const detail =
      problem === 'unexpected_exit'
        ? `exit ${verify.map((o) => `${o.protocol} ${String(o.curlExit)}`).join(', ')}`
        : problem === 'probe_failed'
          ? (outcomes.find((o) => o.failure !== null)?.failure ??
            'the control run (curl trusting the listener) showed no client certificate')
          : undefined;
    return {
      curlPath,
      version,
      outcomes,
      libraries,
      problem,
      refusal: problem === null ? null : curlProbeRefusal(problem, curlPath, version, detail),
    };
  } finally {
    // Best effort: a directory that cannot be removed now (its file system
    // gone read-only, its mode changed) is swept by a later probe of the
    // same state directory once it is old (sweepStaleProbeDirs).
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * The finding about curl itself among outcomes some of which did not take
 * place: a certificate presented in a verify run, else the first verify
 * run that ran to its end (no failure) without a handshake
 * (`no_handshake`) or with another exit than curl's verification failure
 * (`unexpected_exit`); null when there is none.
 */
function definiteFinding(outcomes: readonly CurlProbeOutcome[]): CurlProbeProblem | null {
  const verify = outcomes.filter((o) => o.kind === 'verify');
  if (verify.some((o) => o.certificatePresented)) return 'certificate_presented';
  for (const run of verify) {
    if (run.environment === true || run.failure !== null) continue;
    if (!run.handshakeSeen) return 'no_handshake';
    if (run.curlExit !== CURL_PEER_FAILED_VERIFICATION) return 'unexpected_exit';
  }
  return null;
}

/** The budget of each step of a probe unless a caller names one. */
const DEFAULT_PROBE_TIMEOUT_MS = 10_000;

/** What {@link probeCurl} may be told. */
export interface ProbeCurlOptions {
  /** The budget of each step (default 10 000 ms). */
  readonly timeoutMs?: number;
  /**
   * A directory only this user writes (mode 0700), such as the state
   * directory a caller keeps its verdicts in: the probe's working directory
   * is made there instead of the system's temporary directory.
   */
  readonly workDir?: string;
}

/** Probe `curl` (a name on the PATH, or a path). Never cached. */
export async function probeCurl(
  curl = 'curl',
  { timeoutMs = DEFAULT_PROBE_TIMEOUT_MS, workDir }: ProbeCurlOptions = {},
): Promise<CurlProbeResult> {
  return probeCurlWithListener(curl, {
    timeoutMs,
    listenerFor: theListener,
    ...(workDir !== undefined ? { workDir } : {}),
  });
}

/**
 * probeCurl with another listener program per run. For this module's tests
 * only: not exported by the package, whose `exports` reach no other module.
 */
export async function probeCurlWithListener(
  curl: string,
  {
    timeoutMs,
    listenerFor,
    workDir,
  }: { timeoutMs: number; listenerFor: ListenerFor; workDir?: string },
): Promise<CurlProbeResult> {
  let curlPath = curl;
  let version = '';
  try {
    curlPath = await resolveCurlBinary(curl);
    version = await runCapture(curlPath, ['-V'], timeoutMs);
  } catch (err) {
    return failedProbe(curlPath, version, err instanceof Error ? err.message : String(err));
  }
  return probeResolved(curlPath, version, timeoutMs, listenerFor, workDir ?? null);
}

// ---------------------------------------------------------------------------
// The gate: verdicts kept per binary and its shared objects
// ---------------------------------------------------------------------------

/** How long a verdict is trusted, in memory and on disk. */
export const CURL_VERDICT_TTL_MS = 60 * 60 * 1000;
const VERDICTS_FILE = 'curl-verdicts.json';
const MAX_KEPT = 16;

interface KeptVerdict {
  readonly refusal: string | null;
  readonly checkedAt: number;
  readonly libraries: readonly FileIdentity[];
}

/** The binary's identity: what a verdict is keyed by. */
async function binaryKey(curlPath: string, version: string): Promise<string> {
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

/** Whether a kept verdict still applies: within the TTL and its shared objects unchanged. */
async function stillHolds(kept: KeptVerdict): Promise<boolean> {
  const now = Date.now();
  if (kept.checkedAt > now || now - kept.checkedAt >= CURL_VERDICT_TTL_MS) return false;
  for (const lib of kept.libraries) {
    try {
      if (!sameIdentity(await identityOf(lib.path), lib)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function isIdentity(v: unknown): v is FileIdentity {
  const o = v as Record<string, unknown> | null;
  return (
    typeof o === 'object' &&
    o !== null &&
    typeof o['path'] === 'string' &&
    typeof o['dev'] === 'number' &&
    typeof o['ino'] === 'number' &&
    typeof o['size'] === 'number' &&
    typeof o['mtimeMs'] === 'number'
  );
}

/**
 * The verdicts kept in `file` — none unless it is a regular file owned by
 * this user and not writable by group or others.
 */
async function readKept(file: string): Promise<Record<string, KeptVerdict>> {
  try {
    const s = await lstat(file);
    if (!s.isFile() || (s.mode & 0o022) !== 0) return {};
    if (typeof process.getuid === 'function' && s.uid !== process.getuid()) return {};
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    const entries = (parsed as { v?: unknown; entries?: unknown } | null)?.entries;
    if ((parsed as { v?: unknown }).v !== 1 || typeof entries !== 'object' || entries === null) {
      return {};
    }
    const out: Record<string, KeptVerdict> = {};
    for (const [key, value] of Object.entries(entries as Record<string, unknown>)) {
      const v = value as { refusal?: unknown; checkedAt?: unknown; libraries?: unknown } | null;
      if (
        v &&
        (v.refusal === null || typeof v.refusal === 'string') &&
        typeof v.checkedAt === 'number' &&
        Array.isArray(v.libraries) &&
        v.libraries.every(isIdentity)
      ) {
        out[key] = { refusal: v.refusal, checkedAt: v.checkedAt, libraries: v.libraries };
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** This process's verdicts, by binary key. */
const verdicts = new Map<string, KeptVerdict>();
/** Probes in flight, by binary key, so concurrent calls share one. */
const probing = new Map<string, Promise<KeptVerdict>>();

/** Where to keep verdicts between processes, and how long a probe may take. */
export interface CurlVerdictOptions {
  /**
   * A directory only this user writes (mode 0700), e.g. the agent's state
   * directory: definite verdicts are kept there, and each probe's working
   * directory is made there (never in the system's temporary directory).
   */
  readonly stateDir?: string;
  /**
   * The budget of each step of a probe, as {@link probeCurl}'s (default
   * 10 000 ms): a step that does not finish in it fails the probe, which is
   * then a refusal (`probe_failed`), never a pass.
   */
  readonly timeoutMs?: number;
}

async function probeAndKeep(
  curlPath: string,
  version: string,
  key: string,
  file: string | null,
  timeoutMs: number,
  workDir: string | null,
): Promise<KeptVerdict> {
  const result = await probeResolved(curlPath, version, timeoutMs, theListener, workDir);
  const verdict: KeptVerdict = {
    refusal: result.refusal,
    checkedAt: Date.now(),
    libraries: result.libraries,
  };
  // A probe its environment kept from running says nothing about curl:
  // refused now, never kept, so the next call checks again once the
  // environment is fixed.
  if (result.problem === 'probe_environment') return verdict;
  // Kept in this process for the TTL either way (a refusal stands); on
  // disk only when definite.
  verdicts.set(key, verdict);
  const definite = result.problem === null || result.problem === 'certificate_presented';
  if (file && definite) {
    const kept = await readKept(file);
    kept[key] = verdict;
    const newest = Object.entries(kept)
      .sort((a, b) => b[1].checkedAt - a[1].checkedAt)
      .slice(0, MAX_KEPT);
    await atomicWriteJSON(
      file,
      { v: 1, entries: Object.fromEntries(newest) },
      { mode: 0o600, mkdirp: true, dirMode: 0o700, refuseSymlink: true },
    ).catch(() => {});
  }
  return verdict;
}

/**
 * Resolve `curl` (default: the one on the PATH) and return it as a
 * {@link VerifiedCurl} — the absolute path every certificate-presenting
 * call must execute, through {@link curlCommand} — or throw
 * {@link CurlTlsRefusedError} unless it was seen to verify the server
 * inside the handshake. Every call re-resolves the PATH and re-checks the
 * binary (stat, `curl -V`) and its shared objects against the verdict, and
 * probes again when anything changed or the verdict is older than
 * {@link CURL_VERDICT_TTL_MS}. A definite verdict is also kept in
 * `stateDir`.
 */
export async function assertCurlVerifiesInHandshake(
  curl = 'curl',
  options: CurlVerdictOptions = {},
): Promise<VerifiedCurl> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  let curlPath: string;
  let version: string;
  let key: string;
  try {
    curlPath = await resolveCurlBinary(curl);
    version = await runCapture(curlPath, ['-V'], timeoutMs);
    key = await binaryKey(curlPath, version);
  } catch (err) {
    const refusal = (
      await probeCurl(curl, {
        timeoutMs,
        ...(options.stateDir !== undefined ? { workDir: options.stateDir } : {}),
      })
    ).refusal;
    throw new CurlTlsRefusedError(
      refusal ?? `Could not check ${curl}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const file = options.stateDir ? path.join(options.stateDir, VERDICTS_FILE) : null;
  let verdict: KeptVerdict | undefined = verdicts.get(key);
  if (verdict && !(await stillHolds(verdict))) {
    verdicts.delete(key);
    verdict = undefined;
  }
  if (!verdict && file) {
    const kept = (await readKept(file))[key];
    if (kept && (await stillHolds(kept))) {
      verdict = kept;
      verdicts.set(key, kept);
    }
  }
  if (!verdict) {
    let pending = probing.get(key);
    if (!pending) {
      pending = probeAndKeep(
        curlPath,
        version,
        key,
        file,
        timeoutMs,
        options.stateDir ?? null,
      ).finally(() => probing.delete(key));
      probing.set(key, pending);
    }
    verdict = await pending;
  }
  if (verdict.refusal !== null) throw new CurlTlsRefusedError(verdict.refusal);
  return verifiedCurl(curlPath);
}

/** Forget the verdicts kept in memory (tests). */
export function resetCurlTlsVerdicts(): void {
  verdicts.clear();
}
