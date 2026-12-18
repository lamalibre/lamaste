/**
 * The redeploy's last check (src/lib/users-reload-check.js): the panel's
 * start-up touch of users.yml, as `/api/health` reports it, must have met
 * Authelia's reload line — or the update ends with an error.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { checkUsersReload, classifyUsersReload } from '../src/lib/users-reload-check.js';

test('reloaded passes; before onboarding or with Authelia stopped it is not checked', () => {
  assert.equal(classifyUsersReload('reloaded').ok, true);
  assert.equal(classifyUsersReload('not-onboarded').ok, true);
  assert.equal(classifyUsersReload('not-running').ok, true);
});

test('a reload the panel could not see fails the update — so does a panel that does not say', () => {
  for (const status of ['unconfirmed', 'failed', 'unwatched', undefined, 'something-else']) {
    const verdict = classifyUsersReload(status);
    assert.equal(verdict.done, true, String(status));
    assert.equal(verdict.ok, false, String(status));
  }
  assert.match(classifyUsersReload('unconfirmed').message, /copytruncate/);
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
  assert.match(late.message, /within 10 s/);
});
