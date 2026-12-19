/**
 * Panel REST API client for localhost calls.
 *
 * Used by tunnel/site commands that need the full dependency stack
 * (nginx, certbot, chisel) which lives in the running panel server.
 * Authenticates via the admin mTLS client certificate.
 *
 * The panel is verified before anything is sent: the CLI talks to nginx's IP
 * vhost on loopback only when it should be listening, and checks it presents
 * the panel's own certificate, read from disk (see `panel-identity.js`) —
 * port 9292 is one any local user could listen on when nginx does not.
 *
 * Each call goes over the transport core chooses (`chooseTlsTransport`): the
 * `lamaste-tls` helper when it is verified (TLS 1.3 only with a client
 * certificate), else the curl on the PATH behind its probe, offering
 * forward-secret TLS 1.2 suites only; a refused helper refuses the call.
 * Either verifies the panel inside the TLS handshake, before it presents the
 * admin certificate. The CLI runs as root, so the helper's cache is root's
 * and every directory above it must be root's (the locator's rule).
 *
 * Nothing secret is ever a process argument: other local users can read a
 * process's command line (`ps`, `/proc/<pid>/cmdline`). The helper gets the
 * P12 and its password on stdin; curl gets the password in a private `-K`
 * config file, and a request body — which can carry a credential, such as
 * the token of `registry-credential set --token-stdin` — on stdin.
 */

import { rmSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CurlCallError, SETTINGS_KEY_RE, chooseTlsTransport, tlsRequest } from '@lamalibre/lamaste';
import { PKI_DIR, readConfig } from './config.js';
import { PANEL_LOOPBACK, assertPanelListener, readPanelIdentity } from './panel-identity.js';

/**
 * TLS 1.2 cipher suites curl offers: forward-secret ones only. With RSA
 * key exchange a client sends its certificate before the server has proved
 * it holds the key of the certificate it presented — and the panel's
 * certificate is public — so a listener on the panel's port could collect
 * the admin client certificate from the handshake. With ECDHE (and with
 * TLS 1.3, the helper's only version with a client certificate) the server
 * signs first, and an impostor fails before the client presents anything.
 * nginx's `HIGH` list offers these suites.
 */
export const FORWARD_SECRET_CIPHERS = 'ECDHE+AESGCM:ECDHE+CHACHA20';

/** The signals that remove a request's private directory before the CLI dies. */
const CLEANUP_SIGNALS = ['SIGINT', 'SIGTERM'];

/**
 * Run `fn` with a fresh private directory (`mkdtemp`, 0700) for one request:
 * the curl probe's working directory and curl's config and CA files, which
 * core creates there exclusively and 0600. The CLI runs as root and the
 * shared temporary directory belongs to every local user, none of whom may
 * read those files or put a file or a link at their paths first. The
 * directory is removed on every path — also when the CLI is interrupted
 * (Ctrl-C) or terminated while the request runs: SIGINT and SIGTERM
 * handlers, installed for exactly that long, remove it and then let the
 * signal end the process as it would have (status 130 / 143 to the shell).
 * The CLI has no other use for them.
 *
 * @template T
 * @param {(dir: string) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withRequestDir(fn) {
  /** @type {string | undefined} */
  let dir;
  const onSignal = (signal) => {
    if (dir !== undefined) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // Nothing more can be done on the way out.
      }
    }
    for (const sig of CLEANUP_SIGNALS) process.off(sig, onSignal);
    // Without listeners the signal's default action applies again: re-raised,
    // it ends the process. (A listener still installed re-raises it in turn
    // once it is the last one.)
    process.kill(process.pid, signal);
  };
  for (const sig of CLEANUP_SIGNALS) process.on(sig, onSignal);
  try {
    dir = await mkdtemp(join(tmpdir(), 'lamalibre-lamaste-panel-'));
    return await fn(dir);
  } finally {
    for (const sig of CLEANUP_SIGNALS) process.off(sig, onSignal);
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Refuse a request path with a `.` or `..` segment: curl and `fetch`
 * resolve them (`/api/domains/../activate` → `/api/activate`), so a value
 * put into a path — a domain, a user, a plugin — could name another route.
 * Every path the client sends passes here; values are percent-encoded as
 * usual where the path is built.
 */
export function assertPanelPath(path) {
  const route = String(path).split(/[?#]/, 1)[0];
  if (route.split('/').some((segment) => segment === '.' || segment === '..')) {
    throw new Error('A panel request path may not have a "." or ".." segment');
  }
}

/**
 * The request core's transport makes for one panel call, without its
 * identity: the panel verified as `identity` says (`readPanelIdentity`) —
 * its own certificate as the only anchor and its key's pin, issued for the
 * address in the request's URL — and reached at that address on loopback
 * (`connectAddress`): the certificate names the server's public address,
 * and the CLI never leaves the machine. Never `-k`, no proxy, no `.curlrc`.
 *
 * The JSON content type and the body travel together: a `Content-Type:
 * application/json` header on a body-less DELETE made Fastify answer 400
 * ("Body cannot be empty when content-type is set"), so `registry-credential
 * clear`, `tunnels delete` and `sites delete` never reached their routes.
 * Pure, exported for tests.
 *
 * @param {{ identity: { certificate: string, pin: string, address: string, port: number }, method: string, path: string, body?: Record<string, unknown> | null, timeoutMs?: number }} request
 * @returns {Omit<import('@lamalibre/lamaste').TlsRequest, 'identity'>}
 */
export function panelTlsRequest({ identity, method, path, body = null, timeoutMs = 30000 }) {
  assertPanelPath(path);
  const { certificate, pin, address, port } = identity;
  const headers = { Accept: 'application/json' };
  const hasBody = body !== null && body !== undefined;
  if (hasBody) headers['Content-Type'] = 'application/json';
  return {
    url: `https://${address}:${port}${path}`,
    connectAddress: PANEL_LOOPBACK,
    curlCiphers: FORWARD_SECRET_CIPHERS,
    method,
    headers,
    body: hasBody ? JSON.stringify(body) : null,
    trust: { anchorsPem: certificate, pinSha256: pin },
    timeoutMs,
  };
}

/** The helper's codes for a server it did not verify, or a handshake that failed. */
const NOT_THE_PANEL = new Set(['untrusted', 'pin', 'name', 'expired', 'tls']);

/**
 * The error for a call that got no answer, saying what went wrong in the
 * panel's terms — never a command line, never a secret. A refusal of the
 * transport itself (a refused helper, a curl not seen to verify in the
 * handshake) and anything this does not know are returned as they are.
 * Pure, exported for tests.
 *
 * @param {unknown} error
 * @param {{ certPath: string, port: number }} identity
 * @param {{ p12Path: string, timeoutMs: number }} request
 * @returns {unknown}
 */
export function transportFailure(error, identity, { p12Path, timeoutMs }) {
  const listener = `${PANEL_LOOPBACK}:${identity.port}`;
  const notThePanel =
    `The listener on ${listener} did not prove it is the panel: it must present ` +
    `${identity.certPath}. Nothing was sent to it. If the certificate was regenerated, ` +
    `reload nginx (systemctl reload nginx).`;
  const nothingListens = `Nothing listens on ${listener} — is nginx running? (systemctl status nginx)`;
  const timedOut = `The panel did not answer within ${Math.round(timeoutMs / 1000)} s`;
  const badCertificate = `The admin client certificate ${p12Path} could not be used`;
  /** @type {string} */
  let message;
  /** @type {string} */
  let reason = '';
  /** @type {Record<string, unknown>} */
  const extra = {};
  if (error instanceof CurlCallError) {
    reason =
      error.stderr
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .pop() ?? '';
    if (error.exitCode !== null) extra.curlExitCode = error.exitCode;
    switch (error.exitCode) {
      case 7:
        message = nothingListens;
        break;
      case 28:
        message = timedOut;
        break;
      // The TLS handshake failed: certificate not trusted, issued for another
      // address, another key — or no suite in common with an impostor.
      case 35:
      case 51:
      case 60:
      case 90:
        message = notThePanel;
        break;
      case 58:
        message = badCertificate;
        break;
      default:
        message =
          error.signal !== null
            ? `curl was killed (${error.signal})`
            : `curl failed (exit ${String(error.exitCode)})`;
    }
  } else if (
    error instanceof Error &&
    /** @type {{ code?: unknown }} */ (error).code === 'ERR_LAMASTE_TLS'
  ) {
    const helperError = /** @type {Error & { lamasteTlsCode: string, errno?: string }} */ (error);
    const code = helperError.lamasteTlsCode;
    if (code === 'refused' || code === 'absent') return error;
    extra.tlsCode = code;
    if (code === 'connect') {
      if (helperError.errno === 'ECONNREFUSED') message = nothingListens;
      else {
        message = `Could not connect to ${listener}`;
        reason = helperError.errno ?? '';
      }
    } else if (NOT_THE_PANEL.has(code)) {
      message = notThePanel;
      reason = helperError.message;
    } else if (code === 'identity') {
      message = badCertificate;
    } else if (code === 'timeout' || code === 'helper_timeout') {
      message = timedOut;
    } else {
      message = `The TLS helper failed (${code})`;
      reason = helperError.message;
    }
  } else if (error instanceof Error && error.name === 'TimeoutError') {
    message = timedOut;
  } else {
    return error;
  }
  return Object.assign(new Error(reason ? `${message} (${reason})` : message), extra);
}

/**
 * The `details` of a panel error as text: a string as it is, a failed
 * validation's `issues` as `field: message; …`; anything else is left out.
 *
 * @param {unknown} details
 * @returns {string}
 */
function detailsText(details) {
  if (typeof details === 'string') return details;
  if (details === null || typeof details !== 'object' || !Array.isArray(details.issues)) return '';
  const found = details.issues
    .filter((issue) => typeof issue?.message === 'string')
    .map((issue) =>
      Array.isArray(issue.path) && issue.path.length > 0
        ? `${issue.path.join('.')}: ${issue.message}`
        : issue.message,
    );
  return [...new Set(found)].join('; ');
}

/**
 * The per-field messages of a refused settings change (`errors`: a setting
 * key, or `_` for the change as a whole, to a message), or null when the
 * panel sent none. Only string messages under a key a setting can have are
 * kept — the panel's and the agent half's messages never contain a value.
 *
 * @param {unknown} errors
 * @returns {Record<string, string> | null}
 */
/**
 * The per-field refusals a panel answer carries as a list — `errors:
 * [{ field, message }]`, as a refused brand (`invalid_branding`) sends them
 * (a field of `""` is the request as a whole) — or null when the panel
 * sent none; only entries of that shape are kept.
 *
 * @param {unknown} errors
 * @returns {Array<{ field: string, message: string }> | null}
 */
function fieldErrors(errors) {
  if (!Array.isArray(errors)) return null;
  const kept = errors
    .filter((e) => e !== null && typeof e === 'object' && typeof e.field === 'string')
    .filter((e) => typeof e.message === 'string')
    .map((e) => ({ field: e.field, message: e.message }));
  return kept.length > 0 ? kept : null;
}

function settingsErrors(errors) {
  if (errors === null || typeof errors !== 'object' || Array.isArray(errors)) return null;
  const kept = Object.entries(errors).filter(
    ([key, message]) => (key === '_' || SETTINGS_KEY_RE.test(key)) && typeof message === 'string',
  );
  return kept.length > 0 ? Object.fromEntries(kept) : null;
}

/**
 * Read the panel's answer (its HTTP status and body) and turn a non-2xx
 * status into an error carrying the panel's `error` (and `details`) in its message,
 * the status as `statusCode`, and what a caller acts on beyond the message
 * when the panel sent it: `code` (e.g. `agent_not_eligible`), `reasons`, a
 * running operation's `operationId`, and for a refused settings change its
 * per-field `errors` (a map — or, for a refused brand, a list of `{ field,
 * message }`), a refused image's `reason`, the current `revision`
 * (`revision_mismatch`) and the
 * `hosting` (`hosting_offline`). Pure, exported for tests.
 *
 * @param {number} status
 * @param {string} text
 * @param {string} method
 * @param {string} path
 * @returns {Record<string, unknown>}
 */
export function parsePanelAnswer(status, text, method, path) {
  const payload = text.trim();
  let parsed = {};
  if (payload) {
    try {
      parsed = JSON.parse(payload);
    } catch {
      parsed = { error: payload };
    }
  }

  // Anything but a 2xx is an error: 4xx/5xx from the panel, or a 3xx no
  // transport follows.
  if (!Number.isInteger(status) || status < 200 || status >= 300) {
    const reason = [parsed.error, detailsText(parsed.details)].filter(Boolean).join(': ');
    const err = new Error(
      `${method} ${path} failed (HTTP ${status})${reason ? `: ${reason}` : ''}`,
    );
    err.statusCode = status;
    if (typeof parsed.code === 'string') err.code = parsed.code;
    if (Array.isArray(parsed.reasons)) {
      err.reasons = parsed.reasons.filter((r) => typeof r === 'string');
    }
    if (typeof parsed.operationId === 'string') err.operationId = parsed.operationId;
    // `peer_dependents`: the plugins whose calls and events would stop.
    if (Array.isArray(parsed.consumers)) err.consumers = parsed.consumers;
    const errors = settingsErrors(parsed.errors) ?? fieldErrors(parsed.errors);
    if (errors) err.errors = errors;
    if (typeof parsed.reason === 'string') err.reason = parsed.reason;
    if (Number.isSafeInteger(parsed.revision) && parsed.revision >= 0) {
      err.revision = parsed.revision;
    }
    if (
      parsed.hosting === null ||
      (typeof parsed.hosting === 'object' && !Array.isArray(parsed.hosting))
    ) {
      err.hosting = parsed.hosting;
    }
    throw err;
  }

  return parsed;
}

/**
 * Send one request to the panel over core's transport: the panel verified
 * as `identity` says, the admin client certificate, and nothing secret in
 * any process's arguments. Resolves and rejects as `panelRequest` does.
 * `identity` is `readPanelIdentity()`'s (tests describe a local server);
 * `choose` holds test overrides of `chooseTlsTransport`'s locator, curl
 * check and warning.
 *
 * @param {{ identity: { certPath: string, certificate: string, pin: string, address: string, port: number }, method: string, path: string, body?: Record<string, unknown> | null, p12Path: string, p12Password: string, timeoutMs?: number }} request
 * @param {{ choose?: Partial<import('@lamalibre/lamaste').ChooseTlsTransportOptions> }} [deps]
 * @returns {Promise<Record<string, unknown>>}
 */
export async function sendPanelRequest(
  { identity, method, path, body = null, p12Path, p12Password, timeoutMs = 30000 },
  deps = {},
) {
  const request = panelTlsRequest({ identity, method, path, body, timeoutMs });
  const response = await withRequestDir(async (dir) => {
    // A refused helper, or a curl that verifies the panel only after the
    // handshake, would present the admin certificate to whatever holds the
    // port first: refused here, before anything connects.
    const transport = await chooseTlsTransport({
      ...(deps.choose ?? {}),
      identity: 'p12',
      stateDir: dir,
    });
    try {
      return await tlsRequest(
        transport,
        { ...request, identity: { kind: 'p12', path: p12Path, password: p12Password } },
        dir,
      );
    } catch (err) {
      throw transportFailure(err, identity, { p12Path, timeoutMs });
    }
  });
  return parsePanelAnswer(response.status, response.body.toString('utf8'), method, path);
}

/**
 * Make an authenticated API request to the local panel server.
 *
 * Refuses before connecting when nginx does not listen on the panel's port
 * (panel 2FA on, IP vhost off), and verifies the listener against the
 * panel's certificate (see the top of this file). Presents the admin client
 * certificate (mTLS) over core's transport; neither the P12 password nor
 * the body is ever a process argument. Resolves with the JSON body; rejects with an Error
 * (`statusCode`, the panel's `error` in the message, a refusal's `code`,
 * `reasons` and `operationId`, a refused settings change's `errors`,
 * `revision` and `hosting`, a refused brand's `errors` list and a refused
 * image's `reason`) for any non-2xx answer, and with one that says
 * why when the request could not be made.
 *
 * @param {string} method
 * @param {string} path  e.g. '/api/tunnels'
 * @param {Record<string, unknown> | null} [body]  sent as JSON when given
 * @param {{ timeoutMs?: number }} [options]  `timeoutMs` for calls the panel
 *   needs longer to answer (a plugin install runs npm); default 30 s
 * @returns {Promise<Record<string, unknown>>}
 */
export async function panelRequest(method, path, body = null, { timeoutMs = 30000 } = {}) {
  let config;
  try {
    config = await readConfig();
  } catch {
    throw new Error(
      'Cannot read panel.json. Ensure the server is properly installed and /etc/lamalibre/lamaste/panel.json exists.',
    );
  }
  await assertPanelListener(config);
  const identity = await readPanelIdentity();

  const p12Path = `${PKI_DIR}/client.p12`;

  // Read p12 password from the stored file
  let p12Password;
  try {
    p12Password = (await readFile(`${PKI_DIR}/.p12-password`, 'utf-8')).trim();
  } catch {
    throw new Error(
      'Cannot read P12 password. Ensure the server is properly installed and /etc/lamalibre/lamaste/pki/.p12-password exists.',
    );
  }

  return sendPanelRequest({ identity, method, path, body, p12Path, p12Password, timeoutMs });
}
