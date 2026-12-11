/**
 * How create-lamaste-admin verifies the panel it upgrades the admin
 * certificate with.
 *
 * The panel's answer to the upgrade is the admin certificate and the CA
 * this Mac then trusts in the login keychain, so it must come from the
 * panel. At its domain (`https://panel.<domain>`) the panel has a publicly
 * trusted certificate, which curl verifies the normal way. At its IP address
 * (`https://<ip>:9292`) it serves a self-signed certificate no CA vouches
 * for, so the panel is verified by the pin of its public key — the pin the
 * desktop app passes (`--panel-pin`), or, run by hand, the key the panel
 * presents, shown before the operator confirms (compare it with
 * `sudo lamaste-server panel-pin` on the server). Either way curl checks
 * the panel inside the TLS handshake, before it presents the admin
 * certificate: an IP panel with its own certificate, fetched through the pin
 * on a connection that presents nothing, as the only CA (`--cacert`) — never
 * `-k`, and never `--pinnedpubkey` alone, which curl checks only after the
 * handshake. A curl not seen to verify in the handshake (curl 8.17–8.23
 * with OpenSSL presents its certificate first) is refused before it runs
 * (core `assertCurlVerifiesInHandshake`, a behavioural probe).
 */

import { X509Certificate, createHash, randomBytes } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { join } from 'node:path';
import tls from 'node:tls';
import { assertCurlVerifiesInHandshake, fetchPanelCertificate } from '@lamalibre/lamaste';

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
 * curl's arguments verifying the panel inside the TLS handshake, for calls
 * that present the admin certificate: none for a domain (the system's CAs);
 * for an IP address — which then needs a pin — the panel's certificate whose
 * key has the pin as the only CA, written 0600 to `dir`, plus the pin.
 * Refuses a curl not seen to verify in the handshake. Resolves with the
 * arguments, the verified curl every call must execute (`curl.command`:
 * its absolute path, `-q` first) and a cleanup that removes the CA file.
 *
 * @param {string} panelUrl
 * @param {string | undefined} pin
 * @param {string} dir - A private directory for the CA file
 * @param {{ fetchCertificate?: typeof fetchPanelCertificate }} [deps]
 * @returns {Promise<{ args: string[], curl: import('@lamalibre/lamaste').VerifiedCurl, cleanup: () => Promise<void> }>}
 */
export async function panelTlsArgs(panelUrl, pin, dir, deps = {}) {
  const curl = await assertCurlVerifiesInHandshake();
  if (!panelNeedsPin(panelUrl)) return { args: [], curl, cleanup: async () => {} };
  if (!pin) {
    throw new Error(
      `The panel at ${panelUrl} is reached at its IP address: its TLS key pin is required (--panel-pin)`,
    );
  }
  const bare = normalizePin(pin);
  const certificate = await (deps.fetchCertificate ?? fetchPanelCertificate)(
    new URL(panelUrl).origin,
    bare,
  );
  const caPath = join(dir, `panel-ca-${randomBytes(8).toString('hex')}.pem`);
  await writeFile(caPath, certificate, { flag: 'wx', mode: 0o600 });
  return {
    args: ['--cacert', caPath, '--pinnedpubkey', `sha256//${bare}`],
    curl,
    cleanup: () => unlink(caPath).catch(() => {}),
  };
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
