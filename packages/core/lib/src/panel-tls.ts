/**
 * How Lamaste's clients make sure the panel is the panel before they
 * present a client certificate.
 *
 * In a TLS handshake the client sends its certificate after the server's
 * certificate and (TLS 1.3) its proof of the key. A client that checks the
 * server only once the handshake is over has by then presented its
 * certificate — its public identity: name, serial, validity — to whoever
 * answered. No private key and no request data go with it, but a listener
 * that never proved it is the panel must not learn even that. So every
 * client that presents a certificate verifies the server inside the
 * handshake:
 *
 * - **curl** verifies in the handshake when it checks the server against a
 *   CA (`--cacert`, or the system's CAs) — except curl 8.17.0 up to (not
 *   including) 8.24.0 built with OpenSSL or a library curl drives through
 *   the same code (LibreSSL, BoringSSL, AWS-LC, quictls): those let the
 *   handshake complete and check the result afterwards
 *   ({@link curlClientCertificateRefusal}). `-k` and `--pinnedpubkey` are
 *   both checked after the handshake on every version, so a panel at its IP
 *   address is verified with its own certificate as the CA, fetched through
 *   the pinned key on a connection that presents no certificate
 *   ({@link fetchPanelCertificate}).
 * - **Node's TLS client** checks the server after the handshake, always;
 *   that is a known residual of the Node SDKs (see the CHANGELOG).
 *
 * A distribution that backports curl's fix without changing the version is
 * still refused: the version is all this check can read. Whether a given
 * curl verifies in the handshake shows when a listener with another
 * certificate is never handed the client certificate (the server CLI's
 * `panel-api.test.js` checks exactly that against the curl it runs).
 */

import { execFile } from 'node:child_process';
import { X509Certificate, createHash } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

/** The first curl release whose OpenSSL backend verifies after the handshake. */
export const CURL_DEFERRED_VERIFY_FIRST = '8.17.0';
/** The first curl release that verifies in the handshake again. */
export const CURL_DEFERRED_VERIFY_FIXED = '8.24.0';

/**
 * The TLS libraries curl drives through its OpenSSL backend, as `curl -V`
 * names them (`OpenSSL/3.5.5`, `LibreSSL/3.3.6`, `BoringSSL`, `AWS-LC/1.40`,
 * `quictls/3.1.4`).
 */
export const CURL_OPENSSL_FAMILY = [
  'OpenSSL',
  'LibreSSL',
  'BoringSSL',
  'AWS-LC',
  'quictls',
] as const;

/** What `curl -V` says about the library and its TLS backends. */
export interface CurlVersionInfo {
  /** libcurl's version, `[major, minor, patch]`, or null when unreadable. */
  readonly libcurl: readonly [number, number, number] | null;
  /** The TLS backends listed; in a multi-backend build parenthesised ones are not the default. */
  readonly backends: readonly { readonly name: string; readonly selected: boolean }[];
}

const LIBCURL_RE = /\blibcurl\/(\d+)\.(\d+)\.(\d+)/;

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
    if (name !== '') backends.push({ name, selected });
  }
  return { libcurl, backends };
}

function compareVersion(a: readonly number[], b: string): number {
  const parts = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (a[i] ?? 0) - (parts[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Why a curl, by its `curl -V` output, must not be given a client
 * certificate — it would present it before verifying the server — or null
 * when it verifies the server in the handshake. Fails closed: an output it
 * cannot read is refused. Every OpenSSL-family backend listed counts, the
 * default or not (`CURL_SSL_BACKEND` selects one at run time). Pure; the
 * desktop app's Rust twin reads the same cases
 * (`test/fixtures/curl-tls-cases.json`).
 */
export function curlClientCertificateRefusal(versionOutput: string): string | null {
  const { libcurl, backends } = parseCurlVersion(versionOutput);
  if (libcurl === null) {
    return 'Could not read which curl this is (`curl -V`), so it cannot be trusted to verify the panel before presenting the client certificate.';
  }
  const family = backends.find((b) =>
    (CURL_OPENSSL_FAMILY as readonly string[]).some(
      (name) => b.name.toLowerCase() === name.toLowerCase(),
    ),
  );
  if (!family) return null;
  if (
    compareVersion(libcurl, CURL_DEFERRED_VERIFY_FIRST) < 0 ||
    compareVersion(libcurl, CURL_DEFERRED_VERIFY_FIXED) >= 0
  ) {
    return null;
  }
  return (
    `curl ${libcurl.join('.')} with ${family.name} verifies the panel only after the TLS handshake, ` +
    "so it would present this machine's client certificate to whatever answers before checking it is " +
    `the panel. Lamaste does not use it to call the panel. Install curl ${CURL_DEFERRED_VERIFY_FIXED} or later ` +
    `(or a curl built with another TLS library) and retry.`
  );
}

/** Thrown when the installed curl would present the client certificate before verifying the panel. */
export class CurlTlsRefusedError extends Error {
  readonly code = 'curl_verifies_after_handshake';
  constructor(message: string) {
    super(message);
    this.name = 'CurlTlsRefusedError';
  }
}

const verdicts = new Map<string, Promise<string | null>>();

/**
 * Throw {@link CurlTlsRefusedError} unless `curl` (default: the one on the
 * PATH) verifies the server in the handshake. Runs `curl -V` once per
 * process and binary. Call it before every curl invocation that presents a
 * client certificate.
 */
export async function assertCurlVerifiesInHandshake(curl = 'curl'): Promise<void> {
  let verdict = verdicts.get(curl);
  if (!verdict) {
    verdict = new Promise<string | null>((resolve) => {
      execFile(curl, ['-V'], { timeout: 10_000 }, (err, stdout) => {
        if (err) {
          resolve(
            `Could not run \`${curl} -V\` (${err.message}), so curl cannot be trusted to verify the panel.`,
          );
          return;
        }
        resolve(curlClientCertificateRefusal(String(stdout)));
      });
    });
    verdicts.set(curl, verdict);
  }
  const refusal = await verdict;
  if (refusal !== null) throw new CurlTlsRefusedError(refusal);
}

/** Forget the cached `curl -V` verdicts (tests). */
export function resetCurlTlsVerdicts(): void {
  verdicts.clear();
}

/**
 * The pin of a certificate's public key: base64 SHA-256 of its
 * SubjectPublicKeyInfo, curl's `--pinnedpubkey sha256//…` form and the
 * agents' `panelServerPubkeySha256`. Takes PEM or DER.
 */
export function panelKeyPinOf(certificate: string | Uint8Array): string {
  const spki = new X509Certificate(certificate).publicKey.export({ type: 'spki', format: 'der' });
  return createHash('sha256').update(spki).digest('base64');
}

/** Whether a panel URL reaches the panel at an IP address (its self-signed certificate). */
export function isIpPanelUrl(panelUrl: string): boolean {
  const url = new URL(panelUrl);
  return net.isIP(url.hostname.replace(/^\[|\]$/g, '')) !== 0;
}

/**
 * The certificate the panel at `panelUrl` presents, as PEM, accepted only
 * when its public key has the pin `pin` (a base64 SHA-256, with or without
 * `sha256//`). One handshake on a connection that presents **no** client
 * certificate and sends no data. Used as curl's CA (`--cacert`) for a
 * panel at its IP address, so curl refuses any other server inside the
 * handshake, before its own certificate goes out.
 */
export function fetchPanelCertificate(
  panelUrl: string,
  pin: string,
  { timeoutMs = 10_000 }: { timeoutMs?: number } = {},
): Promise<string> {
  const expected = String(pin).replace(/^sha256\/\//, '');
  const url = new URL(panelUrl);
  if (url.protocol !== 'https:') {
    return Promise.reject(new Error('The panel URL must use https://'));
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const port = url.port ? Number(url.port) : 443;
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const socket = tls.connect({
      host,
      port,
      // No CA vouches for it: the pin is the check, made below. Nothing is
      // presented or sent on this connection.
      rejectUnauthorized: false,
      ...(net.isIP(host) ? {} : { servername: host }),
    });
    const finish = (err: Error | null, pem?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(pem ?? '');
    };
    timer = setTimeout(
      () => finish(new Error(`Timed out reading the TLS certificate of ${panelUrl}`)),
      timeoutMs,
    );
    socket.once('secureConnect', () => {
      try {
        const peer = socket.getPeerCertificate(true);
        if (!peer?.raw) throw new Error(`The panel at ${panelUrl} presented no certificate`);
        if (panelKeyPinOf(peer.raw) !== expected) {
          throw new Error(
            `The panel at ${panelUrl} presented a different TLS key than the one pinned, so nothing was sent to it. ` +
              'If its key was replaced on purpose, re-pin it after checking the key it presents ' +
              '(an agent: `lamaste-agent panel reset-pin`)',
          );
        }
        finish(null, new X509Certificate(peer.raw).toString());
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)));
      }
    });
    socket.once('error', (err) =>
      finish(new Error(`Could not reach the panel at ${panelUrl}: ${err.message}`)),
    );
  });
}
