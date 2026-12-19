/**
 * lamaste-server onboarding — the panel's onboarding from the server itself:
 * its state, the domain and Let's Encrypt e-mail, the DNS check and the
 * provisioning that follows. What the browser's onboarding pages do, through
 * the panel's API with the admin certificate (`panelRequest`), so the cloud
 * provisioner completes a new relay over SSH without a curl of its own.
 *
 *   lamaste-server onboarding status
 *   lamaste-server onboarding domain <domain> --email <email>
 *   lamaste-server onboarding verify-dns
 *   lamaste-server onboarding provision
 *
 * With `--json`, one line: `{ ok: true, answer }` with the panel's answer
 * as it is (verify-dns answers an `ok` of its own), or `{ ok: false, error,
 * statusCode?, code? }` and exit status 1.
 */

import chalk from 'chalk';
import { emit } from '../ndjson.js';
import { panelRequest } from '../panel-api.js';

/**
 * The request `args` name, or the usage error. Pure, exported for tests.
 *
 * @param {string[]} args
 * @returns {{ method: string, path: string, body: Record<string, unknown> | null } | { error: string }}
 */
export function onboardingRequest(args) {
  const [action, ...rest] = args;
  switch (action) {
    case 'status':
      if (rest.length > 0) return { error: 'onboarding status takes no arguments' };
      return { method: 'GET', path: '/api/onboarding/status', body: null };
    case 'verify-dns':
      if (rest.length > 0) return { error: 'onboarding verify-dns takes no arguments' };
      return { method: 'POST', path: '/api/onboarding/verify-dns', body: null };
    case 'provision':
      if (rest.length > 0) return { error: 'onboarding provision takes no arguments' };
      return { method: 'POST', path: '/api/onboarding/provision', body: null };
    case 'domain': {
      const at = rest.indexOf('--email');
      const email = at === -1 ? undefined : rest[at + 1];
      const others = at === -1 ? rest : [...rest.slice(0, at), ...rest.slice(at + 2)];
      if (others.length !== 1 || !email || email.startsWith('--') || others[0].startsWith('--')) {
        return { error: 'usage: onboarding domain <domain> --email <email>' };
      }
      // The panel validates both, as it does for the browser's form.
      return {
        method: 'POST',
        path: '/api/onboarding/domain',
        body: { domain: others[0], email },
      };
    }
    default:
      return {
        error:
          'usage: onboarding status | domain <domain> --email <email> | verify-dns | provision',
      };
  }
}

/**
 * @param {string[]} args
 * @param {{ json: boolean }} options
 * @param {{ request?: typeof panelRequest }} [deps]
 */
export async function runOnboarding(args, { json }, deps = {}) {
  const request = onboardingRequest(args);
  if ('error' in request) {
    if (json) emit({ ok: false, error: request.error });
    else console.error(`\n  Error: ${request.error}\n`);
    process.exitCode = 1;
    return;
  }
  let answer;
  try {
    answer = await (deps.request ?? panelRequest)(request.method, request.path, request.body, {
      // Provisioning answers once it has started; the rest are quick.
      timeoutMs: 60_000,
    });
  } catch (err) {
    const failure = /** @type {Error & { statusCode?: number, code?: unknown }} */ (err);
    if (json) {
      emit({
        ok: false,
        error: failure.message,
        ...(typeof failure.statusCode === 'number' ? { statusCode: failure.statusCode } : {}),
        ...(typeof failure.code === 'string' ? { code: failure.code } : {}),
      });
    } else {
      console.error(`\n  Error: ${failure.message}\n`);
    }
    process.exitCode = 1;
    return;
  }
  if (json) {
    emit({ ok: true, answer });
    return;
  }
  console.log(`${chalk.bold('Onboarding:')} ${JSON.stringify(answer, null, 2)}`);
}
