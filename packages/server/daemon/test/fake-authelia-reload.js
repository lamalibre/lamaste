/**
 * A stand-in for Authelia 4.39.28 watching users.yml, as the panel meets it
 * through `lamaste-priv authelia-reload` (lib/authelia.js `reloadLog`), on a
 * clock the test owns:
 *
 * - a replaced users.yml is an event; Authelia reloads the file at once —
 *   unless it is within its cooldown (half a second after the previous
 *   reload began), when the change is dropped, not queued
 *   (`FileUserProvider.Reload`, `ErrWatcherCooldown`);
 * - a reload logs a line, and so does a failed one (which sets no cooldown);
 * - `loaded` is the users map Authelia last loaded — what a sign-in meets.
 *
 * The event is noticed when the panel next looks at the log (`wait`), at
 * the clock's time then: the panel waits right after it renames the file.
 * `reloadNow()` plays a reload the panel did not cause (another writer's,
 * the race of the 5.0.0 campaign); `deaf` an Authelia that no longer sees
 * the file; `hear` — when a number — how many more replacements it sees
 * before it turns deaf; `failNext` reloads that fail; `running` whether it
 * runs, `unknownState` a systemctl that cannot say. `slow` plays a reload
 * that comes late: the first replacement it then sees is read at once but
 * its line is not written, later ones are queued behind it (not seen);
 * `releaseLate()` lets the line out at the panel's next `wait`, its
 * cooldown starting then — as Authelia's watcher, busy with one event,
 * logs it after the panel stopped waiting for it.
 */

import { readFile, stat } from 'node:fs/promises';
import yaml from 'js-yaml';

export const FAKE_COOLDOWN_MS = 500;

export function createFakeAuthelia(usersFile) {
  /** The log: one entry per line Authelia wrote — `reloaded` or `failed`. */
  const log = [];
  const state = {
    now: 0,
    cooldownUntil: Number.NEGATIVE_INFINITY,
    seen: null,
    loaded: null,
    deaf: false,
    /** @type {number | null} */
    hear: null,
    failNext: 0,
    running: true,
    unknownState: false,
    slow: false,
    /** @type {{ users: object } | null} the slow reload's read, its line not yet written */
    late: null,
    releaseLate: false,
    dropped: 0,
    /** The bytes of users.yml at each event Authelia saw (reloaded, failed or dropped). */
    events: [],
    sleeps: [],
  };

  async function version() {
    try {
      const st = await stat(usersFile, { bigint: true });
      return `${st.ino}:${st.ctimeNs}:${st.size}`;
    } catch {
      return null;
    }
  }

  async function load() {
    state.cooldownUntil = state.now + FAKE_COOLDOWN_MS;
    state.loaded = yaml.load(await readFile(usersFile, 'utf-8'))?.users ?? {};
    log.push('reloaded');
  }

  /** Authelia notices a replaced users.yml (if it was replaced since it last looked). */
  async function observe() {
    const v = await version();
    if (v === state.seen) return;
    state.seen = v;
    if (!state.running || state.deaf) return;
    if (state.slow) {
      if (state.late === null) {
        state.late = { users: yaml.load(await readFile(usersFile, 'utf-8'))?.users ?? {} };
      }
      return;
    }
    if (state.hear !== null) {
      if (state.hear === 0) return;
      state.hear -= 1;
    }
    const bytes = await readFile(usersFile, 'utf-8');
    if (state.now < state.cooldownUntil) {
      state.dropped += 1;
      state.events.push({ outcome: 'dropped', bytes });
      return;
    }
    if (state.failNext > 0) {
      state.failNext -= 1;
      log.push('failed');
      state.events.push({ outcome: 'failed', bytes });
      return;
    }
    await load();
    state.events.push({ outcome: 'reloaded', bytes });
  }

  const reloadLog = {
    offset: async () => {
      await observe();
      return log.length;
    },
    wait: async (offset, timeoutMs) => {
      if (state.releaseLate && state.late !== null) {
        // The late line: what Authelia read before; its cooldown begins now.
        state.loaded = state.late.users;
        state.cooldownUntil = state.now + FAKE_COOLDOWN_MS;
        log.push('reloaded');
        state.late = null;
        state.releaseLate = false;
      }
      await observe();
      if (offset < log.length) {
        return { outcome: /** @type {'reloaded'|'failed'} */ (log[offset]), offset: offset + 1 };
      }
      state.now += timeoutMs;
      return { outcome: 'timeout', offset: log.length };
    },
  };

  const clock = {
    now: () => state.now,
    sleep: async (ms) => {
      state.sleeps.push(ms);
      state.now += ms;
    },
  };

  return {
    state,
    reloadLog,
    clock,
    /** `running` | `stopped` — or `unknown` when `state.unknownState` (systemctl that could not run). */
    running: async () => (state.unknownState ? 'unknown' : state.running ? 'running' : 'stopped'),
    /** A reload the panel did not cause: Authelia reads the file now, and its cooldown starts. */
    async reloadNow() {
      state.seen = await version();
      await load();
    },
    /** Authelia starting: it reads the file. */
    async start() {
      state.running = true;
      state.seen = await version();
      state.cooldownUntil = Number.NEGATIVE_INFINITY;
      state.loaded = yaml.load(await readFile(usersFile, 'utf-8'))?.users ?? {};
    },
    advance(ms) {
      state.now += ms;
    },
    /** The slow reload's line comes at the panel's next wait; replacements are seen again. */
    releaseLate() {
      state.slow = false;
      state.releaseLate = true;
    },
  };
}
