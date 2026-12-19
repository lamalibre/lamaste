/**
 * How create-lamaste-admin verifies the panel it upgrades the admin
 * certificate with, and makes its calls there.
 *
 * The panel's answer to the upgrade is the admin certificate and the CA
 * this Mac then trusts in the login keychain, so it must come from the
 * panel. At its domain (`https://panel.<domain>`) the panel has a publicly
 * trusted certificate, verified by the system's CAs. At its IP address
 * (`https://<ip>:9292`) it serves a self-signed certificate no CA vouches
 * for, so the panel is verified by the pin of its public key — the pin the
 * desktop app passes (`--panel-pin`), or, run by hand, the key the panel
 * presents, shown before the operator confirms (compare it with
 * `sudo lamaste-server panel-pin` on the server) — with its own
 * certificate, fetched through the pin on a connection that presents
 * nothing, as the only anchor. Never `-k`.
 *
 * Every call goes over the transport core chooses (`chooseTlsTransport`):
 * the `lamaste-tls` helper when it is verified, else the curl on the PATH
 * behind its probe (curl 8.17–8.23 with OpenSSL presents its certificate
 * before it verifies, and is refused); a refused helper refuses before
 * anything connects — the certificate fetch included. Either verifies the
 * panel inside the TLS handshake, before it presents the admin certificate.
 */

import { X509Certificate, createHash } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { chooseTlsTransport, fetchPanelCertificate, tlsRequest } from '@lamalibre/lamaste';

/**
 * Whether the panel at `panelUrl` is reached at an IP address (and so is
 * verified by a key pin).
 *
 * @param {string} panelUrl
 * @returns {boolean}
 */
export function panelNeedsPin(panelUrl) {
  const url = new URL(panelUrl);
  if (url.protocol !== 'https:') throw new Error('The panel URL must use https://');
  return net.isIP(url.hostname.replace(/^\[|\]$/g, '')) !== 0;
}

/**
 * A pin as given (`sha256//<base64>` or bare base64), checked to be a
 * base64 SHA-256 digest. Returns the bare form.
 *
 * @param {string} pin
 * @returns {string}
 */
export function normalizePin(pin) {
  const bare = String(pin)
    .trim()
    .replace(/^sha256\/\//, '');
  if (!/^[A-Za-z0-9+/]{43}=$/.test(bare)) {
    throw new Error('The panel key pin must be a base64 SHA-256 digest (sha256//…)');
  }
  return bare;
}

/**
 * The panel's key pin the call needs: null for a domain (the system's CAs
 * vouch for it), the bare pin for an IP address, which cannot be reached
 * without one. Pure.
 *
 * @param {string} panelUrl
 * @param {string | undefined} pin
 * @returns {string | null}
 */
export function requiredPanelPin(panelUrl, pin) {
  if (!panelNeedsPin(panelUrl)) return null;
  if (!pin) {
    throw new Error(
      `The panel at ${panelUrl} is reached at its IP address: its TLS key pin is required (--panel-pin)`,
    );
  }
  return normalizePin(pin);
}

/**
 * Open the calls to the panel at `panelUrl`: the transport chosen (a refused
 * helper refuses here, before anything connects), then the panel's trust —
 * the system's CAs for a domain; for an IP address its own certificate,
 * fetched through the pin, and the pin. `stateDir` is a private directory
 * (0700): the curl probe's working directory, curl's config and CA files.
 * Resolves with `json`, one call presenting the admin P12: a 2xx answer
 * parsed (an empty body is null), anything else an error naming the status
 * and the panel's `error`.
 *
 * @param {string} panelUrl
 * @param {string | undefined} pin
 * @param {string} stateDir
 * @param {{ fetchCertificate?: typeof fetchPanelCertificate, choose?: Partial<import('@lamalibre/lamaste').ChooseTlsTransportOptions>, request?: typeof tlsRequest }} [deps]
 */
export async function openPanelCalls(panelUrl, pin, stateDir, deps = {}) {
  const bare = requiredPanelPin(panelUrl, pin);
  const origin = new URL(panelUrl).origin;
  const transport = await chooseTlsTransport({
    ...(deps.choose ?? {}),
    identity: 'p12',
    stateDir,
  });
  const trust =
    bare === null
      ? {}
      : {
          anchorsPem: await (deps.fetchCertificate ?? fetchPanelCertificate)(origin, bare),
          pinSha256: bare,
        };
  const send = deps.request ?? tlsRequest;
  return {
    transport,
    trust,
    /**
     * @param {{ p12Path: string, p12Password: string }} admin
     * @param {{ method?: string, path: string, json?: unknown, timeoutMs?: number }} call
     * @returns {Promise<unknown>}
     */
    async json(admin, { method = 'GET', path, json, timeoutMs = 30_000 }) {
      const response = await send(
        transport,
        {
          url: `${origin}${path}`,
          method,
          headers: {
            Accept: 'application/json',
            ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          body: json === undefined ? null : JSON.stringify(json),
          trust,
          identity: { kind: 'p12', path: admin.p12Path, password: admin.p12Password },
          timeoutMs,
        },
        stateDir,
      );
      const text = response.body.toString('utf8');
      if (response.status < 200 || response.status > 299) {
        throw new Error(
          `${method} ${path}: the panel answered HTTP ${response.status}${errorText(text)}`,
        );
      }
      return text.length === 0 ? null : JSON.parse(text);
    },
  };
}

/** `: <error>` from a JSON answer's `error` (one line, at most 300 characters), else nothing. */
function errorText(body) {
  try {
    const error = JSON.parse(body)?.error;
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
 * The pin of the key the panel at `panelUrl` presents: one TLS handshake,
 * nothing sent. What it returns is only as good as the network path it
 * crossed — the caller shows it for the operator to compare.
 *
 * @param {string} panelUrl
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<string>}
 */
export function fetchPanelKeyPin(panelUrl, { timeoutMs = 10_000 } = {}) {
  const url = new URL(panelUrl);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const port = url.port ? Number(url.port) : 443;
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host,
      port,
      // No CA vouches for the certificate: its key's pin is what is read.
      rejectUnauthorized: false,
      ...(net.isIP(host) ? {} : { servername: host }),
    });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`Timed out reading the TLS key of ${panelUrl}`));
    }, timeoutMs);
    socket.once('secureConnect', () => {
      clearTimeout(timer);
      try {
        const peer = socket.getPeerCertificate(true);
        if (!peer?.raw) throw new Error(`The panel at ${panelUrl} presented no certificate`);
        const spki = new X509Certificate(peer.raw).publicKey.export({
          type: 'spki',
          format: 'der',
        });
        resolve(createHash('sha256').update(spki).digest('base64'));
      } catch (err) {
        reject(err);
      } finally {
        socket.end();
      }
    });
    socket.once('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Could not reach the panel at ${panelUrl}: ${err.message}`));
    });
  });
}
