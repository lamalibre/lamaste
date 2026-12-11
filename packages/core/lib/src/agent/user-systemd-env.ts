/**
 * Make `systemctl --user` work in non-PAM root sessions.
 *
 * `multipass exec ... -- sudo bash -c "..."`, cron jobs, and `npx` invoked
 * from an installer all spawn shells that do not go through PAM. Root in
 * those shells has no `XDG_RUNTIME_DIR`, so `systemctl --user daemon-reload`
 * fails with "Failed to connect to bus: No medium found" even when lingering
 * is enabled and `/run/user/0/systemd/` is alive.
 *
 * `userSystemdEnv()` returns just the env keys that need to be added when the
 * caller's environment is missing them, leaving everything else to execa's
 * default `process.env` inheritance. `runUserSystemctl()` is the canonical
 * helper for `systemctl --user <args>` — every place in the agent that needs
 * to talk to the user systemd instance should go through it.
 */

import { existsSync, statSync } from 'node:fs';
import { platform } from 'node:os';

/**
 * What {@link runUserSystemctl} takes besides the arguments. Its own type,
 * not execa's: execa is an optional peer dependency, so the declarations of
 * `@lamalibre/lamaste/agent` name none of its types.
 */
export interface UserSystemctlOptions {
  /** Added to the environment (after {@link userSystemdEnv}). */
  readonly env?: NodeJS.ProcessEnv | undefined;
  /** Milliseconds before systemctl is killed. */
  readonly timeout?: number | undefined;
  /** False: resolve with a failed result instead of rejecting. */
  readonly reject?: boolean | undefined;
}

/** What {@link runUserSystemctl} resolves with. */
export interface UserSystemctlResult {
  readonly stdout: string;
  readonly stderr: string;
  /** Undefined when systemctl did not exit (killed, not started). */
  readonly exitCode: number | undefined;
  readonly failed: boolean;
}

export function userSystemdEnv(): NodeJS.ProcessEnv {
  if (platform() !== 'linux') return {};

  const env: NodeJS.ProcessEnv = {};
  const uid = typeof process.getuid === 'function' ? process.getuid() : 0;
  const runtimeDir = `/run/user/${uid}`;

  if (!process.env.XDG_RUNTIME_DIR && existsSync(runtimeDir)) {
    try {
      const st = statSync(runtimeDir);
      if (st.uid === uid) {
        env.XDG_RUNTIME_DIR = runtimeDir;
      }
    } catch {
      // /run/user/<uid> raced or got removed; nothing we can do.
    }
  }

  if (!process.env.DBUS_SESSION_BUS_ADDRESS && env.XDG_RUNTIME_DIR) {
    const busSocket = `${env.XDG_RUNTIME_DIR}/bus`;
    if (existsSync(busSocket)) {
      env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${busSocket}`;
    }
  }

  return env;
}

export async function runUserSystemctl(
  args: readonly string[],
  options: UserSystemctlOptions = {},
): Promise<UserSystemctlResult> {
  const { execa } = await import('execa');
  const result = await execa('systemctl', ['--user', ...args], {
    env: { ...userSystemdEnv(), ...(options.env ?? {}) },
    ...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
    ...(options.reject !== undefined ? { reject: options.reject } : {}),
  });
  return {
    stdout: typeof result.stdout === 'string' ? result.stdout : '',
    stderr: typeof result.stderr === 'string' ? result.stderr : '',
    exitCode: result.exitCode,
    failed: result.failed,
  };
}
