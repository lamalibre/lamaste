/**
 * When an authfile change restarts chisel (`authfileChangeNeedsRestart`):
 * a withdrawn grant does — so live sessions drop the binding — unless the
 * caller keeps live sessions (a port nothing routes to any more, which its
 * agent drops by itself); a chisel too old to reload its authfile restarts
 * on every change.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  authfileChangeNeedsRestart,
  createRestartCoalescer,
  setChiselRunningPinnedRelease,
} from '../src/lib/chisel-runtime.js';

test('a withdrawn grant restarts chisel, unless live sessions are kept', () => {
  setChiselRunningPinnedRelease(true);
  assert.equal(authfileChangeNeedsRestart({ changed: true, revoked: true }), true);
  assert.equal(
    authfileChangeNeedsRestart({ changed: true, revoked: true }, { keepLiveSessions: true }),
    false,
  );
  assert.equal(authfileChangeNeedsRestart({ changed: true, revoked: false }), false);
  assert.equal(authfileChangeNeedsRestart({ changed: false, revoked: false }), false);
});

test('a chisel that cannot reload its authfile restarts on any change, kept sessions or not', () => {
  setChiselRunningPinnedRelease(false);
  try {
    assert.equal(
      authfileChangeNeedsRestart({ changed: true, revoked: true }, { keepLiveSessions: true }),
      true,
    );
    assert.equal(authfileChangeNeedsRestart({ changed: true, revoked: false }), true);
    assert.equal(authfileChangeNeedsRestart({ changed: false, revoked: false }), false);
  } finally {
    setChiselRunningPinnedRelease(false);
  }
});

// --- Coalesced restarts -----------------------------------------------------
// A burst of revocations (three plugin uninstalls within seconds) restarted
// chisel once per revocation, until systemd's start limit left it failed and
// every tunnel dark. Restarts are now coalesced; each still starts after the
// request it answers.
//
// The coalescer runs on a virtual clock (its `now` and `sleep` options) and
// each restart ends when the test says so: what is checked is the order of
// events and the virtual times, never how fast the machine ran them.

/** Let every promise continuation that can run, run. */
const drain = () => new Promise((resolve) => setImmediate(resolve));

function virtualClock() {
  let time = 0;
  /** @type {{ at: number, resolve: () => void }[]} */
  const timers = [];
  return {
    now: () => time,
    sleep: (ms) =>
      new Promise((resolve) => {
        timers.push({ at: time + ms, resolve });
      }),
    /** Run timers in order, the clock jumping to each, until none is due — or `until()` holds. */
    async run(until = () => false) {
      for (;;) {
        await drain();
        if (until()) return;
        if (timers.length === 0) return;
        timers.sort((a, b) => a.at - b.at);
        const next = timers.shift();
        time = Math.max(time, next.at);
        next.resolve();
      }
    },
  };
}

/**
 * A restart that logs its start and end on the shared event log and runs
 * until `finish(n)` (or, with `durationMs`, for that long on the clock).
 */
function recordingRestart(clock, log, { durationMs, result = { ok: true }, fail } = {}) {
  const starts = [];
  const finishers = [];
  const restart = async () => {
    const n = starts.length + 1;
    starts.push(clock.now());
    log.push(`start ${n}`);
    if (durationMs === undefined) {
      await new Promise((resolve) => finishers.push(resolve));
    } else {
      await clock.sleep(durationMs);
    }
    log.push(`end ${n}`);
    if (fail) throw fail;
    return result;
  };
  return { starts, restart, finish: (n) => finishers[n - 1]() };
}

test('a burst of requests shares one restart and every caller gets its result', async () => {
  const clock = virtualClock();
  const { starts, restart } = recordingRestart(clock, [], {
    durationMs: 30,
    result: { ok: true, n: 1 },
  });
  const request = createRestartCoalescer(restart, { settleMs: 20, minIntervalMs: 50, ...clock });
  const all = Promise.all([request(), request(), request(), request(), request()]);
  await clock.run();
  const results = await all;
  assert.equal(starts.length, 1);
  assert.deepEqual(starts, [20], 'started once the settle window passed');
  for (const r of results) assert.deepEqual(r, { ok: true, n: 1 });
});

test('a request made while a restart runs gets a later restart, never the running one', async () => {
  const clock = virtualClock();
  const log = [];
  const { starts, restart, finish } = recordingRestart(clock, log);
  const request = createRestartCoalescer(restart, { settleMs: 10, minIntervalMs: 0, ...clock });
  const first = request();
  await clock.run(() => starts.length === 1);
  assert.deepEqual(log, ['start 1'], 'the first restart is running');

  log.push('requested');
  const second = request();
  const third = request(); // joins the second
  // Every timer runs out — the settle window included — while the first
  // restart still runs: the second waits for it.
  await clock.run();
  assert.deepEqual(log, ['start 1', 'requested']);

  finish(1);
  await clock.run(() => starts.length === 2);
  assert.deepEqual(log, ['start 1', 'requested', 'end 1', 'start 2']);
  finish(2);
  await clock.run();
  await Promise.all([first, second, third]);
  assert.deepEqual(log, ['start 1', 'requested', 'end 1', 'start 2', 'end 2']);
  assert.equal(starts.length, 2, 'the third joined the second');
});

test('restarts start at least the minimum interval apart', async () => {
  const clock = virtualClock();
  const { starts, restart } = recordingRestart(clock, [], { durationMs: 5 });
  const request = createRestartCoalescer(restart, { settleMs: 5, minIntervalMs: 120, ...clock });
  for (let i = 0; i < 3; i++) {
    const done = request();
    await clock.run();
    await done;
  }
  assert.deepEqual(starts, [5, 125, 245]);
});

test('a failed restart reaches every joined caller and the next request restarts again', async () => {
  const clock = virtualClock();
  const failing = recordingRestart(clock, [], {
    durationMs: 30,
    result: { ok: false, error: 'start-limit-hit' },
  });
  const request = createRestartCoalescer(failing.restart, {
    settleMs: 5,
    minIntervalMs: 0,
    ...clock,
  });
  const both = Promise.all([request(), request()]);
  await clock.run();
  assert.deepEqual(await both, [
    { ok: false, error: 'start-limit-hit' },
    { ok: false, error: 'start-limit-hit' },
  ]);
  const again = request();
  await clock.run();
  await again;
  assert.equal(failing.starts.length, 2);

  const throwing = recordingRestart(clock, [], { durationMs: 30, fail: new Error('exec failed') });
  const requestThrowing = createRestartCoalescer(throwing.restart, {
    settleMs: 5,
    minIntervalMs: 0,
    ...clock,
  });
  const settledBoth = Promise.allSettled([requestThrowing(), requestThrowing()]);
  await clock.run();
  assert.deepEqual(
    (await settledBoth).map((s) => s.status),
    ['rejected', 'rejected'],
  );
  const rejected = assert.rejects(requestThrowing(), /exec failed/);
  await clock.run();
  await rejected;
  assert.equal(throwing.starts.length, 2);
});
