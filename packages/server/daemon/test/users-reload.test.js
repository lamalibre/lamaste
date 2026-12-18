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
    ...(await import('../src/lib/invitations.js')),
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
  const { default: invite } = await import('../src/routes/invite.js');
  await app.register(invite, { prefix: '/api/invite' });
  const { default: health } = await import('../src/routes/health.js');
  await app.register(health, { prefix: '/api' });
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

test('a membership given that Authelia has not loaded is marked a widening — 503 — and one taken away only warns', async () => {
  const db = await lib.getStateDb();
  const at = new Date().toISOString();
  db.prepare(
    "INSERT OR IGNORE INTO domains (name, is_primary, status, created_at, activated_at, group_key) VALUES (?, 0, 'active', ?, ?, ?)",
  ).run('other.reload.example.org', at, at, 'a1'.repeat(8));
  const reloadWarning = (result) =>
    (result.warnings ?? []).find((w) => w.code === 'authelia_reload_unconfirmed');

  try {
    // V: a member Authelia has loaded, whose removal below names only V.
    await lib.addDomainMember('other.reload.example.org', 'admin', {
      actor: 'admin',
      logger: quietLog,
    });
    authelia.state.deaf = true;
    const given = await lib.addDomainMember('other.reload.example.org', 'coordinator', {
      actor: 'admin',
      logger: quietLog,
    });
    assert.equal(reloadWarning(given)?.widens, true, 'the membership given is a widening');
    assert.throws(
      () => lib.assertNoUnconfirmedWidening(given.warnings),
      (err) => err.statusCode === 503 && err.code === 'authelia_reload_unconfirmed',
    );
    // Asked again while Authelia has still not loaded it: the file already
    // holds the group, but the answer is not a plain success.
    const askedAgain = await lib.addDomainMember('other.reload.example.org', 'coordinator', {
      actor: 'admin',
      logger: quietLog,
    });
    assert.equal(reloadWarning(askedAgain)?.widens, true, 'still a widening');
    // So is a rendering for a change that names U and finds nothing to do.
    const rendered = await lib.syncDomainAccess({ logger: quietLog, touched: ['coordinator'] });
    assert.equal(reloadWarning(rendered)?.widens, true, 'the rendering still widens');
    // But a change that names only V — V's removal — is not answered 503
    // for U's widening: the warning, no refusal.
    const otherRemoved = await lib.removeDomainMember('other.reload.example.org', 'admin', {
      actor: 'admin',
      logger: quietLog,
    });
    assert.ok(reloadWarning(otherRemoved), 'not loaded either: the warning');
    assert.notEqual(reloadWarning(otherRemoved)?.widens, true, 'V’s removal is not a widening');
    assert.doesNotThrow(() => lib.assertNoUnconfirmedWidening(otherRemoved.warnings));
    // Once Authelia loads a write past it, asking again is a plain answer.
    authelia.state.deaf = false;
    await lib.touchUsersFile();
    const loaded = await lib.addDomainMember('other.reload.example.org', 'coordinator', {
      actor: 'admin',
      logger: quietLog,
    });
    assert.equal(reloadWarning(loaded), undefined);

    await freshAuthelia();
    authelia.state.deaf = true;
    const taken = await lib.removeDomainMember('other.reload.example.org', 'coordinator', {
      actor: 'admin',
      logger: quietLog,
    });
    assert.ok(reloadWarning(taken), 'taken away: the warning');
    assert.notEqual(reloadWarning(taken)?.widens, true, 'but no widening');
    assert.doesNotThrow(() => lib.assertNoUnconfirmedWidening(taken.warnings));

    // Heard: no warning at all.
    await freshAuthelia();
    const again = await lib.addDomainMember('other.reload.example.org', 'coordinator', {
      actor: 'admin',
      logger: quietLog,
    });
    assert.equal(reloadWarning(again), undefined);
    await lib.removeDomainMember('other.reload.example.org', 'coordinator', {
      actor: 'admin',
      logger: quietLog,
    });
  } finally {
    // Back to one domain: the tests after this one create users without naming one.
    db.prepare('DELETE FROM domain_members WHERE domain = ?').run('other.reload.example.org');
    db.prepare('DELETE FROM domains WHERE name = ?').run('other.reload.example.org');
    await freshAuthelia();
    await lib.syncDomainAccess({ logger: quietLog });
  }
});

test('an invitation accepted while Authelia has not loaded the account finishes — second factor, claim — and answers access pending with the warning', async () => {
  await lib.forgetInvitationsImportForTests();
  const token = 'f'.repeat(64);
  await writeFile(
    path.join(stateDir, 'invitations.json'),
    JSON.stringify([
      {
        id: 'r1',
        token,
        username: 'kerem',
        email: 'kerem@reload.example.org',
        groups: [],
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        used: false,
        acceptedAt: null,
      },
    ]),
  );
  await lib.importLegacyInvitations();

  authelia.state.deaf = true;
  const res = await app.inject({
    method: 'POST',
    url: '/api/invite/accept',
    headers: { 'content-type': 'application/json' },
    payload: JSON.stringify({ token, password: 'correct-horse-battery' }),
  });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.equal(body.accessPending, true, 'not answered as ready to sign in');
  assert.ok(body.totpUri, 'the second factor is issued: no administrator needed');
  assert.ok(
    body.warnings.some((w) => w.code === 'authelia_reload_unconfirmed'),
    'the warning names why',
  );
  const accepted = await lib.getInvitation('r1');
  assert.equal(accepted.status, 'accepted', 'the claim is finished, the username not held open');
  assert.ok(accepted.acceptedUserId);
});

test('a password an administrator sets that Authelia has not loaded is answered 503: the new one does not sign in yet', async () => {
  authelia.state.deaf = true;
  const set = await call('PUT', '/api/users/coordinator', { password: 'another-horse-battery' });
  assert.equal(set.statusCode, 503, set.body);
  assert.equal(set.headers['retry-after'], '60');
  assert.equal(set.json().code, 'authelia_reload_unconfirmed');
  assert.match(set.json().error, /old password still signs in/);
});

test('/api/health reports the touches: unconfirmed until one sees the reload, then reloaded, which a later unconfirmed one does not undo', async () => {
  const health = async () => (await app.inject({ method: 'GET', url: '/api/health' })).json();
  assert.equal((await health()).usersReload, 'pending');
  authelia.state.deaf = true;
  await lib.touchUsersFile();
  assert.equal((await health()).usersReload, 'unconfirmed');
  // The identity tick's touch, Authelia back.
  authelia.state.deaf = false;
  await lib.touchUsersFile();
  assert.equal((await health()).usersReload, 'reloaded');
  authelia.state.deaf = true;
  await lib.touchUsersFile();
  assert.equal((await health()).usersReload, 'reloaded');
  await freshAuthelia();
});

test('a systemctl that cannot say whether Authelia runs confirms nothing: a disable not reloaded keeps its warning', async () => {
  authelia.state.deaf = true;
  authelia.state.unknownState = true;
  const disabled = await call('PUT', '/api/users/coordinator', { disabled: true });
  assert.equal(disabled.statusCode, 200, disabled.body);
  assert.ok(
    (disabled.json().warnings ?? []).some((w) => w.code === 'authelia_reload_unconfirmed'),
    'not answered as in force',
  );
  await freshAuthelia();
  await call('PUT', '/api/users/coordinator', { disabled: false });
});

test('a late reload of an unconfirmed write confirms no later write: the log must go quiet first', async () => {
  // A user created while Authelia's reload of it is slow: not confirmed.
  authelia.state.slow = true;
  const first = await call('POST', '/api/users', created('latecomer'));
  assert.equal(first.statusCode, 503, first.body);
  // Its line comes now, as the next write begins — Authelia read the file
  // before that write, and drops the write's own event in the cooldown. The
  // next write changes nothing the domains' rendering writes again.
  authelia.releaseLate();
  const renamed = await call('PUT', '/api/users/coordinator', { displayname: 'Renamed' });
  assert.equal(renamed.statusCode, 200, renamed.body);
  const unconfirmed = (renamed.json().warnings ?? []).some(
    (w) => w.code === 'authelia_reload_unconfirmed',
  );
  assert.ok(
    unconfirmed || authelia.state.loaded.coordinator?.displayname === 'Renamed',
    'answered as in force only when Authelia holds the change',
  );
  assert.equal(authelia.state.loaded.coordinator?.displayname, 'Renamed', 'it was reloaded');
  await call('PUT', '/api/users/coordinator', { displayname: 'Coordinator' });
  await call('DELETE', '/api/users/latecomer');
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
