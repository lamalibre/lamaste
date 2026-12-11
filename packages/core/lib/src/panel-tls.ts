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
 *   CA (`--cacert`, or the system's CAs) — except curl 8.17.0 up to 8.23.x
 *   built with OpenSSL or a library curl drives the same way, which lets
 *   the handshake complete and checks afterwards. Whether the curl in use
 *   does is not read from its version but watched (`./curl-probe.ts`,
 *   `assertCurlVerifiesInHandshake`). `-k` and `--pinnedpubkey` are both
 *   checked after the handshake on every version, so a panel at its IP
 *   address is verified with its own certificate as the CA, fetched through
 *   the pinned key on a connection that presents no certificate
 *   ({@link fetchPanelCertificate}).
 * - **Node's TLS client** checks the server after the handshake, always;
 *   that is a known residual of the Node SDKs (see the CHANGELOG).
 */

import { X509Certificate, createHash } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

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
