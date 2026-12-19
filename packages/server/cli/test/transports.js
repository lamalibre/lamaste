/**
 * The transports the CLI's panel tests run every call over, each through
 * `sendPanelRequest`'s own choice (core `chooseTlsTransport`):
 *
 * - `curl`: the helper made absent (the locator answers so), so the curl on
 *   the PATH is taken behind its probe; `refusal` is what the probe refuses
 *   it with (`CURL_REFUSAL`), or null;
 * - `helper`: the `lamaste-tls` helper, when this install has a verified one
 *   (CI's TLS helper job, a developer who installed one). Where
 *   `LAMASTE_REQUIRE_HELPER_TRANSPORT=1`, a missing helper fails the tests
 *   instead of leaving it out.
 *
 * Not a test file itself.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chooseTlsTransport } from '@lamalibre/lamaste';
import { CURL_REFUSAL } from './curl-verdict.js';

/** `chooseTlsTransport` overrides that leave curl as the only transport. */
export const CURL_ONLY = {
  locate: async () => ({ status: 'absent', reason: 'package', detail: 'the tests take curl' }),
  warn: () => {},
};

/** Whether this install's helper is verified: its kind, or why not. */
async function helperAvailable() {
  const dir = await mkdtemp(path.join(tmpdir(), 'lamaste-cli-transport-'));
  try {
    const transport = await chooseTlsTransport({ identity: 'p12', stateDir: dir, warn: () => {} });
    return transport.kind === 'helper' ? null : `the helper is absent (${transport.why.reason})`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const helperMissing = await helperAvailable();
if (helperMissing !== null && process.env.LAMASTE_REQUIRE_HELPER_TRANSPORT === '1') {
  throw new Error(`LAMASTE_REQUIRE_HELPER_TRANSPORT=1, but ${helperMissing}`);
}

/** @type {Array<{ name: 'curl' | 'helper', choose: object, refusal: string | null }>} */
export const TRANSPORTS = [
  { name: 'curl', choose: CURL_ONLY, refusal: CURL_REFUSAL },
  ...(helperMissing === null ? [{ name: 'helper', choose: {}, refusal: null }] : []),
];
