/**
 * What the panel answers when it cannot take a user-surface request's relay
 * assertion (`lib/user-surface.js` `verifyUserSurfaceRelay`): a fault of the
 * relay — its signing key missing or unusable, an assertion under a key the
 * panel does not hold — is `unavailable` (503 with `Retry-After`: never the
 * caller's credential, so an app does not refresh in a loop); any other
 * fault (no assertion, a bad one, another request's, a replay) is 401
 * `unauthenticated`, without a challenge: nginx streams the request to the
 * panel, which checks the assertion moments after Gatekeeper signed it, so
 * such a request did not come the way the relay sends one. The panel's
 * other "not available" 503s carry `Retry-After` too.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import Fastify from 'fastify';
import {
  RELAY_ASSERTION_HEADER,
  RELAY_PANEL_AUDIENCE,
  RELAY_PANEL_PORT,
  RELAY_SIGNING_KEY_FILE,
  createRelaySigner,
  signRelayAssertion,
} from '@lamalibre/lamaste';
import { userSurfacePlugin } from '@lamalibre/lamaste/server/fastify';

let dir;
let lib;
const quiet = { info() {}, warn() {}, error() {} };
const URL = '/api/fx/app/notes';

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lamaste-relay-faults-'));
  process.env.LAMALIBRE_LAMASTE_STATE_DIR = dir;
  process.env.LAMALIBRE_LAMASTE_DATA_DIR = dir;
  lib = {
    ...(await import('../src/lib/relay-signing.js')),
    ...(await import('../src/lib/user-surface.js')),
  };
});

after(async () => {
  await rm(dir, { recursive: true, force: true });
});

function request(assertion, method = 'GET', url = URL) {
  return {
    method,
    headers: assertion === undefined ? {} : { [RELAY_ASSERTION_HEADER]: assertion },
    raw: { url },
    log: quiet,
  };
}

const assertionFor = (key, { method = 'GET', path = URL, bearer = true } = {}) =>
  signRelayAssertion(
    {
      aud: RELAY_PANEL_AUDIENCE,
      port: RELAY_PANEL_PORT,
      caller: {
        type: 'user',
        username: 'ayse',
        ...(bearer
          ? {
              credential: {
                kind: 'bearer',
                clientId: 'lamaste-native-app',
                tokenSha256: 'a'.repeat(64),
                exp: Math.floor(Date.now() / 1000) + 600,
              },
            }
          : {}),
      },
      method,
      target: { route: 'fx', path },
    },
    key,
  );

test('the relay’s signing key unusable: unavailable, for a bearer and a session alike', async () => {
  // Readable by others: the signer refuses it (it never signs with such a key).
  const file = path.join(dir, RELAY_SIGNING_KEY_FILE);
  await writeFile(file, '{"not":"a key"}\n', { mode: 0o644 });
  await chmod(file, 0o644);
  for (const assertion of [undefined, 'x.y']) {
    const result = await lib.verifyUserSurfaceRelay(request(assertion));
    assert.deepEqual(result, { ok: false, reason: 'relay_key_unusable', unavailable: true });
  }
  await rm(file);
});

test('no relay signing key at all: unavailable, for a bearer and a session alike', async () => {
  const signer = createRelaySigner(path.join(dir, 'relay-signing-key-other.json'), {
    create: true,
  });
  const key = await signer.current();
  lib.setRelaySignerForTests({ current: async () => null });
  try {
    for (const assertion of [undefined, assertionFor(key), assertionFor(key, { bearer: false })]) {
      assert.deepEqual(await lib.verifyUserSurfaceRelay(request(assertion)), {
        ok: false,
        reason: 'relay_key_missing',
        unavailable: true,
      });
    }
  } finally {
    lib.setRelaySignerForTests(null);
  }
});

test('an assertion under a key the panel does not hold: unavailable', async () => {
  const other = await createRelaySigner(path.join(dir, 'other-key.json'), {
    create: true,
  }).current();
  const result = await lib.verifyUserSurfaceRelay(request(assertionFor(other)));
  assert.deepEqual(result, { ok: false, reason: 'unknown_key', unavailable: true });
});

test('every other assertion fault: 401 unauthenticated — never unavailable, never a token refusal', async () => {
  const key = await lib.relaySigner.current();
  const replayed = assertionFor(key, { bearer: false });
  assert.equal((await lib.verifyUserSurfaceRelay(request(replayed))).ok, true, 'a good one passes');
  const forged = assertionFor(key);
  const badSignature = `${forged.slice(0, forged.indexOf('.'))}.${'A'.repeat(86)}`;
  const expired = signRelayAssertion(
    {
      aud: RELAY_PANEL_AUDIENCE,
      port: RELAY_PANEL_PORT,
      caller: { type: 'user', username: 'ayse' },
      method: 'GET',
      target: { route: 'fx', path: URL },
      iat: Date.now() - 10 * 60_000,
    },
    key,
  );
  for (const [reason, req] of [
    ['malformed', request(undefined)],
    ['malformed', request('not-an-assertion')],
    ['bad_signature', request(badSignature)],
    ['wrong_request', request(assertionFor(key), 'POST')],
    ['wrong_request', request(assertionFor(key, { path: '/api/fx/app/other' }))],
    ['expired', request(expired)],
    ['replayed', request(replayed)],
  ]) {
    const result = await lib.verifyUserSurfaceRelay(req);
    assert.deepEqual(result, { ok: false, reason }, reason);
  }
});

test('the forwarder: unavailable is 503 with Retry-After; any other relay fault 401 unauthenticated, no challenge', async () => {
  let answer;
  const app = Fastify({ logger: false });
  await app.register(
    async (scope) => {
      await scope.register(userSurfacePlugin, {
        verifyRelay: () => answer,
        resolveTarget: () => null,
        resolveUserCaller: () => ({ ok: false, status: 404, error: 'x' }),
        originFor: () => null,
      });
    },
    { prefix: '/api' },
  );
  await app.ready();
  try {
    for (const reason of ['relay_key_missing', 'relay_key_unusable', 'unknown_key']) {
      answer = { ok: false, reason, unavailable: true };
      const res = await app.inject({ method: 'GET', url: URL });
      assert.equal(res.statusCode, 503, reason);
      assert.equal(res.headers['retry-after'], '30', reason);
      assert.equal(res.headers['www-authenticate'], undefined, reason);
      assert.deepEqual(res.json(), { error: 'The plugin is not available right now' }, reason);
    }
    for (const reason of ['malformed', 'bad_signature', 'replayed', 'expired']) {
      answer = { ok: false, reason };
      const res = await app.inject({ method: 'GET', url: URL });
      assert.equal(res.statusCode, 401, reason);
      assert.equal(res.headers['www-authenticate'], undefined, reason);
      assert.deepEqual(res.json(), { error: 'unauthenticated' }, reason);
    }
  } finally {
    await app.close();
  }
});

test('every other "not available" 503 of the panel carries Retry-After: the plugin down, the plugin not ready for its users', async () => {
  let target;
  let caller;
  const app = Fastify({ logger: false });
  await app.register(
    async (scope) => {
      await scope.register(userSurfacePlugin, {
        verifyRelay: () => ({ ok: true, username: 'ayse', route: 'fx' }),
        resolveTarget: () => target,
        resolveUserCaller: () => caller,
        originFor: () => null,
      });
    },
    { prefix: '/api' },
  );
  await app.ready();
  try {
    // resolveTarget: the plugin disabled, not hosted, or its hosting down.
    for (const refusal of [
      { kind: 'disabled' },
      { kind: 'not_hosted' },
      { kind: 'down', reason: 'tunnel' },
      { kind: 'down', reason: 'app' },
    ]) {
      target = refusal;
      const reason = JSON.stringify(refusal);
      const res = await app.inject({ method: 'GET', url: URL });
      assert.equal(res.statusCode, 503, reason);
      assert.equal(res.headers['retry-after'], '30', reason);
      assert.deepEqual(res.json(), { error: 'The plugin is not available right now' }, reason);
    }
    // resolveUserCaller: the plugin's directory not ready for its users.
    target = { plugin: '@lamalibre/fx', port: 1 };
    caller = { ok: false, status: 503, error: 'The plugin is not ready for its users yet' };
    const notReady = await app.inject({ method: 'GET', url: URL });
    assert.equal(notReady.statusCode, 503);
    assert.equal(notReady.headers['retry-after'], '30');
    assert.deepEqual(notReady.json(), { error: 'The plugin is not ready for its users yet' });
    // A refusal of the user is no wait: no Retry-After.
    for (const status of [403, 404]) {
      caller = { ok: false, status, error: 'refused' };
      const res = await app.inject({ method: 'GET', url: URL });
      assert.equal(res.statusCode, status);
      assert.equal(res.headers['retry-after'], undefined, String(status));
    }
  } finally {
    await app.close();
  }
});
