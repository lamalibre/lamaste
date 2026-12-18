/**
 * `autheliaServiceState` (core `server/authelia.ts`): only `active` is
 * running and only `inactive` / `failed` stopped — a systemctl that could
 * not run, did not answer in time, or reports the unit changing state is
 * `unknown`, which confirms no write of users.yml.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { autheliaServiceState } from '../dist/server/index.js';

const answering = (result) => async () => ({ stderr: '', ...result });

test('active is running; inactive and failed (exit 3) are stopped', async () => {
  assert.equal(
    await autheliaServiceState(answering({ stdout: 'active\n', exitCode: 0 })),
    'running',
  );
  for (const stdout of ['inactive\n', 'failed\n']) {
    assert.equal(
      await autheliaServiceState(answering({ stdout, exitCode: 3, failed: true })),
      'stopped',
    );
  }
});

test('a unit changing state, a timeout, a systemctl that could not run or threw: unknown', async () => {
  for (const stdout of ['activating\n', 'deactivating\n', 'reloading\n', '']) {
    assert.equal(await autheliaServiceState(answering({ stdout, exitCode: 3 })), 'unknown');
  }
  assert.equal(
    await autheliaServiceState(answering({ stdout: '', timedOut: true, failed: true })),
    'unknown',
  );
  // EAGAIN / ENOMEM at spawn: execa answers failed, with no exit status.
  assert.equal(await autheliaServiceState(answering({ stdout: '', failed: true })), 'unknown');
  assert.equal(
    await autheliaServiceState(async () => {
      throw Object.assign(new Error('spawn EAGAIN'), { code: 'EAGAIN' });
    }),
    'unknown',
  );
});

test('systemctl is asked without rejecting, within a bound', async () => {
  let seen;
  await autheliaServiceState(async (file, args, options) => {
    seen = { file, args, options };
    return { stdout: 'active', stderr: '', exitCode: 0 };
  }, 1234);
  assert.deepEqual(seen, {
    file: 'systemctl',
    args: ['is-active', 'authelia'],
    options: { reject: false, timeout: 1234 },
  });
});
