import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PANEL_HEALTH_URL,
  PANEL_READY_TIMEOUT_MS,
  PANEL_UNIT,
  assertPanelReady,
  panelHealth,
  panelUnitState,
  waitForPanel,
} from '../src/lib/panel-ready.js';

/** A clock that moves only when the wait sleeps. */
function fakeClock() {
  let t = 0;
  const waits = [];
  return {
    now: () => t,
    wait: async (ms) => {
      waits.push(ms);
      t += ms;
    },
    waits,
  };
}

const refused = () => {
  throw new Error('curl: (7) Failed to connect to 127.0.0.1 port 3100: Connection refused');
};

test('a panel that listens a few seconds after its start is waited for', async () => {
  // The redeploy that failed: the unit active at once, the listener six
  // seconds later — one request after a fixed three-second sleep was refused.
  const clock = fakeClock();
  const result = await waitForPanel({
    unitState: async () => 'active',
    fetchHealth: async () => {
      if (clock.now() < 6000) refused();
      return { status: 'ok' };
    },
    wait: clock.wait,
    now: clock.now,
  });
  assert.deepEqual(result, { ok: true, health: { status: 'ok' } });
  assert.equal(clock.now(), 6000);
  assert.ok(clock.waits.every((ms) => ms === 500));
});

test('a panel that answers at once is not slept for', async () => {
  const clock = fakeClock();
  const result = await waitForPanel({
    unitState: async () => 'active',
    fetchHealth: async () => ({ status: 'ok' }),
    wait: clock.wait,
    now: clock.now,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(clock.waits, []);
});

test('activating is waited through', async () => {
  const clock = fakeClock();
  const states = ['activating', 'activating', 'active'];
  const result = await waitForPanel({
    unitState: async () => states.shift() ?? 'active',
    fetchHealth: async () => {
      if (states.length > 0) refused();
      return { status: 'ok' };
    },
    wait: clock.wait,
    now: clock.now,
  });
  assert.equal(result.ok, true);
});

for (const state of ['failed', 'inactive', 'unknown']) {
  test(`a unit that is ${state} ends the wait at once, without asking its health`, async () => {
    const clock = fakeClock();
    let asked = 0;
    const result = await waitForPanel({
      unitState: async () => state,
      fetchHealth: async () => {
        asked += 1;
        return { status: 'ok' };
      },
      wait: clock.wait,
      now: clock.now,
    });
    assert.deepEqual(result, { ok: false, reason: 'failed', state });
    assert.equal(asked, 0);
    assert.deepEqual(clock.waits, []);
  });
}

test('a unit that fails while it is waited for ends the wait', async () => {
  const clock = fakeClock();
  const result = await waitForPanel({
    unitState: async () => (clock.now() < 2000 ? 'active' : 'failed'),
    fetchHealth: refused,
    wait: clock.wait,
    now: clock.now,
  });
  assert.deepEqual(result, { ok: false, reason: 'failed', state: 'failed' });
  assert.equal(clock.now(), 2000);
});

test('a panel that never answers times out at the deadline, with the last error', async () => {
  const clock = fakeClock();
  const result = await waitForPanel({
    unitState: async () => 'active',
    fetchHealth: refused,
    wait: clock.wait,
    now: clock.now,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'timeout');
  assert.equal(result.state, 'active');
  assert.match(result.error, /Connection refused/);
  assert.equal(clock.now(), PANEL_READY_TIMEOUT_MS);
});

test('the deadline is the given timeout', async () => {
  const clock = fakeClock();
  const result = await waitForPanel({
    unitState: async () => 'active',
    fetchHealth: refused,
    wait: clock.wait,
    now: clock.now,
    timeoutMs: 2000,
  });
  assert.equal(result.reason, 'timeout');
  assert.equal(clock.now(), 2000);
});

test('assertPanelReady returns the health answer', async () => {
  const health = await assertPanelReady({
    unitState: async () => 'active',
    fetchHealth: async () => ({ status: 'ok', usersReload: 'ok' }),
    run: async () => assert.fail('no journal read when the panel answers'),
  });
  assert.deepEqual(health, { status: 'ok', usersReload: 'ok' });
});

test('assertPanelReady reports a failed unit with its logs', async () => {
  const calls = [];
  await assert.rejects(
    assertPanelReady({
      unitState: async () => 'failed',
      fetchHealth: refused,
      run: async (cmd, args, opts) => {
        calls.push([cmd, args, opts]);
        return { stdout: 'serverd: EADDRINUSE' };
      },
    }),
    (err) =>
      /Panel service failed to start\. Status: failed/.test(err.message) &&
      /EADDRINUSE/.test(err.message),
  );
  assert.deepEqual(calls, [
    ['journalctl', ['-u', PANEL_UNIT, '--no-pager', '-n', '20'], { reject: false }],
  ]);
});

test('assertPanelReady reports a timeout with the URL, the wait and the last error', async () => {
  const clock = fakeClock();
  await assert.rejects(
    assertPanelReady({
      unitState: async () => 'active',
      fetchHealth: refused,
      wait: clock.wait,
      now: clock.now,
      timeoutMs: 3000,
      run: async () => ({ stdout: 'last log line' }),
    }),
    (err) =>
      err.message.includes(PANEL_HEALTH_URL) &&
      /within 3 s/.test(err.message) &&
      /last log line/.test(err.message) &&
      /Connection refused/.test(err.message),
  );
});

test('panelHealth parses the answer and refuses one that is not an object', async () => {
  const seen = [];
  const run = (stdout) => async (cmd, args) => {
    seen.push([cmd, args]);
    return { stdout };
  };
  assert.deepEqual(await panelHealth({ run: run('{"status":"ok"}') }), { status: 'ok' });
  assert.deepEqual(seen[0], ['curl', ['-s', '--max-time', '5', PANEL_HEALTH_URL]]);
  for (const answer of ['', 'null', '[1]', '"ok"', '<html>']) {
    await assert.rejects(panelHealth({ run: run(answer) }));
  }
});

test('panelUnitState reads systemctl is-active without throwing', async () => {
  const calls = [];
  const state = await panelUnitState({
    run: async (cmd, args, opts) => {
      calls.push([cmd, args, opts]);
      return { stdout: 'activating\n', exitCode: 3 };
    },
  });
  assert.equal(state, 'activating');
  assert.deepEqual(calls, [['systemctl', ['is-active', PANEL_UNIT], { reject: false }]]);
  assert.equal(await panelUnitState({ run: async () => ({ stdout: '' }) }), 'unknown');
});
