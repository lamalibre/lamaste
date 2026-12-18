/**
 * A change of users.yml is answered only once Authelia has loaded it
 * (lib/authelia.js, lib/directory.js `changeUsers`, lib/users-reload.js):
 * Authelia 4.39.28 drops a change of the file that lands within half a
 * second of its previous reload, so a user created just after another
 * change could be told "created" and refused at sign-in ("user not
 * found" — the race the 5.0.0 campaign's spec 55 met). Authelia is a fake
 * on the test's clock (`fake-authelia-reload.js`): it reloads a replaced
 * file, drops one inside its cooldown, and keeps the copy a sign-in meets.
 */

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';

import { createFakeAuthelia, FAKE_COOLDOWN_MS } from './fake-authelia-reload.js';
import { createFakeAutheliaStorage } from './fake-authelia-storage.js';
import { installFakeGatekeeper } from './fake-gatekeeper.js';

const HASH = '$2b$12$abcdefghijklmnopqrstuuJ2s4L6rjpDLHi3qL7Nn5D0o3M6a1g2a';
const D = 'reload.example.org';
const quietLog = { info() {}, warn() {}, error() {}, debug() {} };

let dir;
let stateDir;
let usersFile;
let lib;
let app;
/** The fake Authelia of the running test. */
let authelia;
let restarts = 0;

const person = (displayname, email, groups = []) => ({
  displayname,
  email,
  password: HASH,
  groups,
});

const usersNow = async () => yaml.load(await readFile(usersFile, 'utf-8')).users;

async function call(method, url, payload) {
  return app.inject({
    method,
    url,
    headers: {
      'x-test-role': 'admin',
      ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    payload: payload === undefined ? undefined : JSON.stringify(payload),
  });
}

/** Point the panel at a fresh fake Authelia that has just loaded users.yml as it is. */
async function freshAuthelia() {
  authelia = createFakeAuthelia(usersFile);
  await authelia.start();
  lib.setAutheliaForTests({
    usersFile,
    restart: async () => {
      restarts += 1;
      await authelia.start();
    },
    writeTotp: async () => {},
    userStorage: createFakeAutheliaStorage().storage,
    domainAccess: async () => ({ changed: false }),
    oidcProvider: async (_domains, clients) => ({ changed: false, clients: clients.length }),
    reloadLog: authelia.reloadLog,
    clock: authelia.clock,
    running: authelia.running,
  });
  return authelia;
}

const created = (username) => ({
  username,
  displayname: username,
  email: `${username}@example.com`,
  password: 'a-long-enough-password-1',
  groups: [],
});

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lamaste-users-reload-'));
  stateDir = path.join(dir, 'state');
  await mkdir(stateDir);
  usersFile = path.join(dir, 'users.yml');
  process.env.LAMALIBRE_LAMASTE_STATE_DIR = stateDir;
  process.env.LAMALIBRE_LAMASTE_DATA_DIR = stateDir;
  process.env.LAMALIBRE_LAMASTE_PKI_DIR = path.join(stateDir, 'pki');
  process.env.LAMALIBRE_LAMASTE_CONFIG = path.join(stateDir, 'panel.json');
  await writeFile(
    process.env.LAMALIBRE_LAMASTE_CONFIG,
    JSON.stringify({
      ip: '203.0.113.20',
      domain: D,
      email: 'ops@reload.example.org',
      dataDir: stateDir,
      onboarding: { status: 'COMPLETED' },
    }),
  );
  await writeFile(
    usersFile,
    yaml.dump({
      users: {
        admin: person('Admin', 'admin@reload.example.org', ['admins']),
        coordinator: person('Coordinator', 'coordinator@example.com'),
      },
    }),
    { mode: 0o660 },
  );

  lib = {
    ...(await import('../src/lib/state-db.js')),
    ...(await import('../src/lib/config.js')),
    ...(await import('../src/lib/authelia.js')),
    ...(await import('../src/lib/gatekeeper-client.js')),
    ...(await import('../src/lib/directory.js')),
    ...(await import('../src/lib/domains.js')),
    ...(await import('../src/lib/audit.js')),
    ...(await import('../src/lib/notifications.js')),
    ...(await import('../src/lib/users-reload.js')),
  };
  await lib.loadConfig();
  await freshAuthelia();
  installFakeGatekeeper(lib);
  await lib.reconcileDirectory({ confirmDelayMs: 0 });
  await lib.ensurePrimaryDomain();
  await lib.syncDomainAccess({ logger: quietLog });

  const { default: Fastify } = await import('fastify');
  const { default: errors } = await import('../src/middleware/errors.js');
  app = Fastify({ logger: false });
  await app.register(errors);
  app.decorateRequest('certRole', null);
  app.addHook('onRequest', async (request) => {
    request.certRole = request.headers['x-test-role'] ?? 'unknown';
  });
  app.decorate('requireRole', (roles) => async (request, reply) => {
    if (request.certRole === 'admin' || roles.includes(request.certRole)) return;
    return reply.code(403).send({ error: 'forbidden' });
  });
  const { default: users } = await import('../src/routes/management/users.js');
  await app.register(users, { prefix: '/api' });
  await app.ready();
});

beforeEach(async () => {
  await freshAuthelia();
  lib.forgetRecentNotifications();
});

after(async () => {
  lib.setAutheliaForTests(null);
  lib.setGatekeeperClientForTests(null);
  await app?.close();
  await rm(dir, { recursive: true, force: true });
});

test('a user created just after another change reached Authelia is loaded before the answer — the campaign’s race', async () => {
  // Another change was reloaded a moment ago (the coordinator's rendering):
  // Authelia's cooldown runs, and the panel did not see that reload.
  await authelia.reloadNow();
  const res = await call('POST', '/api/users', created('chain'));
  assert.equal(res.statusCode, 201, res.body);
  // What a sign-in meets right after the answer: the user is there.
  assert.ok(authelia.state.loaded.chain, 'Authelia holds the new user when the panel answers');
  assert.ok(authelia.state.dropped >= 1, 'the first write fell into the cooldown');
  // Never a write into a cooldown the panel knew of: every drop came from
  // the reload it did not cause.
  assert.equal(authelia.state.dropped, 1);
});

test('consecutive writes are spaced past the cooldown of the reload the panel saw', async () => {
  const data = { users: await usersNow() };
  data.users.coordinator.displayname = 'Coordinator 2';
  assert.equal((await lib.writeUsers(data)).reload, 'reloaded');
  data.users.coordinator.displayname = 'Coordinator 3';
  const second = await lib.writeUsers(data);
  assert.equal(second.reload, 'reloaded');
  assert.equal(authelia.state.dropped, 0, 'no write landed in a cooldown');
  assert.ok(
    authelia.state.sleeps.some((ms) => ms > FAKE_COOLDOWN_MS - 1),
    'the second write waited out the first reload’s cooldown',
  );
  assert.equal(authelia.state.loaded.coordinator.displayname, 'Coordinator 3');
  assert.ok(lib.usersWriteInForce(second.seq));
});

test('a restart confirms only the writes that had landed before it began, never one still on its way', async () => {
  const data = { users: await usersNow() };
  data.users.coordinator.displayname = 'Coordinator 4';
  assert.equal((await lib.writeUsers(data)).reload, 'reloaded');
  // The next write waits out that reload's cooldown; meanwhile Authelia is
  // restarted (a configuration rewrite, say) — it reads the file before
  // this write lands — and then hears nothing more.
  const sleep = authelia.clock.sleep;
  let restarted = false;
  authelia.clock.sleep = async (ms) => {
    if (!restarted) {
      restarted = true;
      await lib.reloadAuthelia();
      authelia.state.deaf = true;
    }
    return sleep(ms);
  };
  data.users.coordinator.displayname = 'Coordinator 5';
  const second = await lib.writeUsers(data);
  authelia.clock.sleep = sleep;
  assert.ok(restarted);
  assert.equal(second.reload, 'unconfirmed');
  assert.equal(authelia.state.loaded.coordinator.displayname, 'Coordinator 4');
  assert.ok(!lib.usersWriteInForce(second.seq), 'the restart did not confirm it');
});

test('a failed reload is written again with the same bytes, a bounded number of times', async () => {
  authelia.state.failNext = 1;
  const data = { users: await usersNow() };
  data.users.coordinator.email = 'c2@example.com';
  const outcome = await lib.writeUsers(data);
  assert.equal(outcome.reload, 'reloaded');
  const [failed, reloaded] = authelia.state.events;
  assert.equal(failed.outcome, 'failed');
  assert.equal(reloaded.outcome, 'reloaded');
  assert.equal(reloaded.bytes, failed.bytes, 'the same bytes');
  assert.equal(authelia.state.loaded.coordinator.email, 'c2@example.com');

  // An Authelia that never reloads: at most USERS_WRITE_ATTEMPTS writes, each
  // the same bytes, and a bounded wait.
  await freshAuthelia();
  authelia.state.failNext = 100;
  const start = authelia.state.now;
  data.users.coordinator.email = 'c3@example.com';
  const failing = await lib.writeUsers(data);
  assert.equal(failing.reload, 'unconfirmed');
  assert.equal(authelia.state.events.length, lib.USERS_WRITE_ATTEMPTS);
  assert.equal(new Set(authelia.state.events.map((e) => e.bytes)).size, 1);
  assert.ok(
    authelia.state.now - start <=
      lib.USERS_WRITE_ATTEMPTS * (lib.USERS_RELOAD_WAIT_MS + lib.USERS_RELOAD_SPACING_MS),
  );
  assert.equal(lib.usersWriteInForce(failing.seq), false);
  assert.equal(authelia.state.loaded.coordinator.email, 'c2@example.com', 'Authelia kept its copy');
});

test('a change that widens access Authelia has not loaded is not answered as done: 503, Retry-After, reported', async () => {
  authelia.state.deaf = true;
  const res = await call('POST', '/api/users', created('unloaded'));
  assert.equal(res.statusCode, 503, res.body);
  assert.equal(res.json().code, 'authelia_reload_unconfirmed');
  assert.equal(res.headers['retry-after'], '60');
  // Saved: the file holds the user, and the tick writes it again.
  assert.ok((await usersNow()).unloaded, 'the change stays written');
  assert.ok((await lib.listAudit({ action: 'authelia.reload.unconfirmed' })).length >= 1);
  const { notifications: notes } = await lib.listNotifications({ limit: 10 });
  assert.ok(notes.some((n) => n.level === 'critical' && /did not load/.test(n.message)));

  // Enabling a disabled user widens: 503 too.
  const disabled = await call('PUT', '/api/users/coordinator', { disabled: true });
  assert.equal(disabled.statusCode, 200, disabled.body);
  assert.ok(
    disabled.json().warnings.some((w) => w.code === 'authelia_reload_unconfirmed'),
    'a narrowing is answered with the warning',
  );
  assert.equal((await usersNow()).coordinator.disabled, true);
  const enabled = await call('PUT', '/api/users/coordinator', { disabled: false });
  assert.equal(enabled.statusCode, 503, enabled.body);
  assert.equal(enabled.json().code, 'authelia_reload_unconfirmed');

  // Deleting narrows: done, with the warning.
  const deleted = await call('DELETE', '/api/users/unloaded');
  assert.equal(deleted.statusCode, 200, deleted.body);
  assert.ok(deleted.json().warnings.some((w) => w.code === 'authelia_reload_unconfirmed'));
  assert.equal((await usersNow()).unloaded, undefined);

  // Once Authelia sees the file again, the tick's touch puts it in force.
  authelia.state.deaf = false;
  const touched = await lib.touchUsersFile();
  assert.equal(touched.reload, 'reloaded');
  assert.ok(lib.usersWriteInForce(touched.seq));
  assert.equal(authelia.state.loaded.coordinator.disabled, undefined);
});

test('the rendering’s write is confirmed too: a user whose member group Authelia has not loaded is not answered as created', async () => {
  // Authelia hears the user's own write, then nothing: the rendering's
  // write — the domain's member group — never reaches it.
  authelia.state.hear = 1;
  const res = await call('POST', '/api/users', created('grouped'));
  assert.equal(res.statusCode, 503, res.body);
  assert.equal(JSON.parse(res.body).code, 'authelia_reload_unconfirmed');
  assert.ok(authelia.state.loaded.grouped, 'Authelia loaded the user itself');
  assert.ok(
    !(authelia.state.loaded.grouped.groups ?? []).some((g) => g.startsWith('lamaste:m:')),
    'but not the member group the rendering gave',
  );
  const onDisk = (await usersNow()).grouped;
  assert.ok(
    (onDisk.groups ?? []).some((g) => g.startsWith('lamaste:m:')),
    'the file holds it',
  );

  // A narrowing the same way: the user's write heard, the rendering's not.
  await freshAuthelia();
  authelia.state.hear = 1;
  const disabled = await call('PUT', '/api/users/grouped', { disabled: true });
  assert.equal(disabled.statusCode, 200, disabled.body);
  assert.ok(
    (JSON.parse(disabled.body).warnings ?? []).some(
      (w) => w.code === 'authelia_reload_unconfirmed',
    ),
    'answered with the warning',
  );
});

test('a restart of Authelia puts every earlier write in force; an Authelia that does not run reads the file at start', async () => {
  authelia.state.deaf = true;
  const data = { users: await usersNow() };
  data.users.coordinator.displayname = 'Before restart';
  const unconfirmed = await lib.writeUsers(data);
  assert.equal(unconfirmed.reload, 'unconfirmed');
  const before = restarts;
  await lib.reloadAuthelia();
  assert.equal(restarts, before + 1);
  assert.ok(lib.usersWriteInForce(unconfirmed.seq), 'read as Authelia started');
  assert.equal(authelia.state.loaded.coordinator.displayname, 'Before restart');

  await freshAuthelia();
  authelia.state.running = false;
  const res = await call('POST', '/api/users', created('whilestopped'));
  assert.equal(res.statusCode, 201, res.body);
  assert.equal(res.json().warnings, undefined);
});
