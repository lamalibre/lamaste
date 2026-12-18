/**
 * The redeploy's check (src/lib/users-reload-check.js): one of the panel's
 * touches of users.yml, as `/api/health` reports them, must have met
 * Authelia's reload line within the deadline — or the update ends with an
 * error.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { checkUsersReload, classifyUsersReload } from '../src/lib/users-reload-check.js';

test('reloaded passes; before onboarding or with Authelia stopped it is not checked', () => {
  assert.equal(classifyUsersReload('reloaded').ok, true);
  assert.equal(classifyUsersReload('not-onboarded').ok, true);
  assert.equal(classifyUsersReload('not-running').ok, true);
});

test('an Authelia that does not watch the file fails at once — so does a panel that does not say', () => {
  for (const status of ['unwatched', undefined, 'something-else']) {
    const verdict = classifyUsersReload(status);
    assert.equal(verdict.done, true, String(status));
    assert.equal(verdict.ok, false, String(status));
  }
  // An unconfirmed or failed touch is waited out: a later one may see the line.
  for (const status of ['unconfirmed', 'failed']) {
    assert.equal(classifyUsersReload(status).done, false, status);
  }
  assert.match(classifyUsersReload('unconfirmed').message, /copytruncate/);
});

function fakeClock() {
  const clock = { t: 0 };
  clock.sleep = async (ms) => {
    clock.t += ms;
  };
  clock.now = () => clock.t;
  return clock;
}

test('a first touch left unconfirmed (Authelia restarting on a slow relay), then reloaded: passes', async () => {
  const clock = fakeClock();
  // The tick's touch, a minute after the start-up one.
  const fetchHealth = async () => ({ usersReload: clock.t < 60_000 ? 'unconfirmed' : 'reloaded' });
  const verdict = await checkUsersReload({ fetchHealth, sleep: clock.sleep, now: clock.now });
  assert.equal(verdict.ok, true);
  assert.ok(clock.t >= 60_000 && clock.t < 120_000, String(clock.t));
});

test('unconfirmed until the deadline fails, with the reason, at the deadline and not before', async () => {
  for (const status of ['unconfirmed', 'failed']) {
    const clock = fakeClock();
    const verdict = await checkUsersReload({
      fetchHealth: async () => ({ usersReload: status }),
      sleep: clock.sleep,
      now: clock.now,
    });
    assert.equal(verdict.ok, false, status);
    assert.match(verdict.message, /authelia\.log.*waited 120 s/s, status);
    assert.ok(clock.t >= 120_000 && clock.t < 125_000, String(clock.t));
  }
  // unwatched does not wait.
  const clock = fakeClock();
  const verdict = await checkUsersReload({
    fetchHealth: async () => ({ usersReload: 'unwatched' }),
    sleep: clock.sleep,
    now: clock.now,
  });
  assert.equal(verdict.ok, false);
  assert.equal(clock.t, 0);
});

test('pending is polled until it ends, an unreachable panel counted as pending, within a bound', async () => {
  let t = 0;
  const answers = [
    new Error('connection refused'),
    { usersReload: 'pending' },
    { usersReload: 'reloaded' },
  ];
  const ok = await checkUsersReload({
    fetchHealth: async () => {
      const next = answers.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    sleep: async (ms) => {
      t += ms;
    },
    now: () => t,
  });
  assert.deepEqual(ok.ok, true);
  assert.equal(answers.length, 0);

  t = 0;
  const late = await checkUsersReload({
    fetchHealth: async () => ({ usersReload: 'pending' }),
    sleep: async (ms) => {
      t += ms;
    },
    now: () => t,
    timeoutMs: 10_000,
  });
  assert.equal(late.ok, false);
  assert.match(late.message, /did not finish.*waited 10 s/);
});
