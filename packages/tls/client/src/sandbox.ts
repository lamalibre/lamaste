/**
 * `helperSandbox(helper)`: how much of its sandbox the helper can apply here, from its `sandbox`
 * verb (`lamaste-tls sandbox` hardens itself as `connect` would and prints
 * `sandbox full|partial|none|unsupported`). `tls-check` reports it; nothing else depends on it.
 */

import { spawn } from 'node:child_process';

import type { VerifiedHelper } from './locate.js';

/** `full`, `partial` and `none` are Linux's Landlock; `unsupported` is a platform without it. */
export type HelperSandbox = 'full' | 'partial' | 'none' | 'unsupported';

export const SANDBOX_DEADLINE_MS = 5_000;

/**
 * Run the verified copy's `sandbox` verb as `connect` runs it (empty environment, `cwd: '/'`).
 * An answer of another shape, another exit or no answer in time rejects: the caller reports it,
 * and it says nothing about the transport, which `locateTlsHelper` decided.
 */
export function helperSandbox(
  helper: Pick<VerifiedHelper, 'path'>,
  deadlineMs: number = SANDBOX_DEADLINE_MS,
): Promise<HelperSandbox> {
  return new Promise((resolve, reject) => {
    const child = spawn(helper.path, ['sandbox'], {
      env: {},
      cwd: '/',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let stdout = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, deadlineMs);
    child.stdout.setEncoding('latin1');
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < 64) stdout += chunk.slice(0, 64 - stdout.length);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);
      const match = /^sandbox (full|partial|none|unsupported)\n?$/.exec(stdout);
      if (timedOut) reject(new Error(`lamaste-tls sandbox did not answer within ${deadlineMs} ms`));
      else if (exitCode !== 0 || match === null) {
        reject(
          new Error(
            `lamaste-tls sandbox answered ${signal !== null ? `signal ${signal}` : `exit ${String(exitCode)}`}` +
              (match === null ? ', not a sandbox line' : ''),
          ),
        );
      } else resolve(match[1] as HelperSandbox);
    });
  });
}
