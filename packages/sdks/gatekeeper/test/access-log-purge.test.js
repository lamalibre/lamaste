/**
 * Erasing a removed user (slice 6) purges Gatekeeper's access-request log of
 * them: `POST /api/access-log/purge { username, before? }` removes that
 * username's rows — logged before `before` when the panel names the time the
 * user was removed, since a later user may have the same username — and the
 * entries still queued for the log, so none of them is written after the
 * purge. The username travels in the body, never in a URL. `DELETE
 * /api/access-log` clears the whole log and refuses any query (an older
 * caller's narrowing query must not clear everything). Runs against the
 * build (`npm run build`).
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';

/**
 * A time `days` before the test started, at `hour` UTC. The log keeps rows
 * for 90 days (`DEFAULT_RETENTION_DAYS`) and sweeps older ones on every
 * write, so fixtures stay relative to the clock: fixed dates aged out of the
 * window and were swept before the assertions ran.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const START = new Date(new Date().toISOString().slice(0, 10)).getTime();
const at = (days, hour = 10) => new Date(START - days * DAY_MS + hour * 3_600_000).toISOString();

// The timeline, oldest first — all well inside the retention window.
const AYSE_FIRST = at(20);
const MEHMET = at(19);
const AYSE_WIKI = at(18);
const QUEUED_ZEYNEP = at(16);
const QUEUED_ALI = at(16, 11);
const AYSE_REMOVED = at(11, 0);
const AYSE_LATER = at(1);

let dir;
let app;
let db;
let logAccessRequest;

const entry = (username, timestamp, resourceId = 'reports') => ({
  timestamp,
  username,
  resourceType: 'tunnel',
  resourceId,
  resourceFqdn: `${resourceId}.example.com`,
});

function insert(e) {
  db.prepare(
    `INSERT INTO access_request_log (timestamp, username, resource_type, resource_id, resource_fqdn)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(e.timestamp, e.username, e.resourceType, e.resourceId, e.resourceFqdn);
}

const purge = (body) =>
  app.inject({
    method: 'POST',
    url: '/api/access-log/purge',
    headers: { 'content-type': 'application/json' },
    payload: JSON.stringify(body),
  });

function usernames() {
  return db
    .prepare('SELECT username, timestamp FROM access_request_log ORDER BY id')
    .all()
    .map((r) => `${r.username}@${r.timestamp}`);
}

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lamaste-gatekeeper-purge-'));
  process.env.LAMALIBRE_LAMASTE_DATA_DIR = dir;
  const { getGatekeeperDb } = await import('../dist/lib/state-db.js');
  db = await getGatekeeperDb();
  const diagnostic = await import('../dist/server/routes/diagnostic.js');
  logAccessRequest = diagnostic.logAccessRequest;
  app = Fastify({ logger: false });
  app.decorate('getSettings', () => ({}));
  app.decorate('updateSettings', () => {});
  app.decorate('bustCache', () => {});
  app.decorate('reloadDomains', async () => {});
  await app.register(diagnostic.diagnosticRoutes, { prefix: '/api' });
  await app.ready();
});

after(async () => {
  await app?.close();
  await rm(dir, { recursive: true, force: true });
});

test('a username’s rows go, everyone else’s stay; before= keeps a later user’s', async () => {
  insert(entry('ayse', AYSE_FIRST));
  insert(entry('mehmet', MEHMET));
  insert(entry('ayse', AYSE_WIKI, 'wiki'));
  // A new ayse, after the first one was removed.
  insert(entry('ayse', AYSE_LATER));

  const purged = await purge({ username: 'ayse', before: AYSE_REMOVED });
  assert.equal(purged.statusCode, 200);
  assert.deepEqual(purged.json(), { ok: true, removed: 2 });
  assert.deepEqual(usernames(), [`mehmet@${MEHMET}`, `ayse@${AYSE_LATER}`]);

  // Without before: every row of the username.
  const all = await purge({ username: 'ayse' });
  assert.deepEqual(all.json(), { ok: true, removed: 1 });
  assert.deepEqual(usernames(), [`mehmet@${MEHMET}`]);

  // Nothing to purge is still an answer.
  const none = await purge({ username: 'zeynep' });
  assert.deepEqual(none.json(), { ok: true, removed: 0 });
});

test('entries still queued for the log are purged too: none is written afterwards', async () => {
  logAccessRequest(entry('zeynep', QUEUED_ZEYNEP));
  logAccessRequest(entry('ali', QUEUED_ALI));
  const purged = await purge({ username: 'zeynep' });
  assert.deepEqual(purged.json(), { ok: true, removed: 1 });
  // The drainer runs every 100 ms.
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.deepEqual(usernames(), [`mehmet@${MEHMET}`, `ali@${QUEUED_ALI}`]);
});

test('the body is checked: a username, an ISO time, nothing else', async () => {
  for (const body of [
    {},
    { before: AYSE_REMOVED },
    { username: 'ayse', before: 'yesterday' },
    { username: 'ayse', extra: 1 },
    { username: 'a'.repeat(101) },
  ]) {
    const res = await purge(body);
    assert.equal(res.statusCode, 400, JSON.stringify(body));
  }
  assert.deepEqual(usernames(), [`mehmet@${MEHMET}`, `ali@${QUEUED_ALI}`]);
});

test('DELETE with a query clears nothing: one user’s rows are purged by POST', async () => {
  for (const url of [
    '/api/access-log?username=mehmet',
    `/api/access-log?username=mehmet&before=${AYSE_REMOVED}`,
    '/api/access-log?x=1',
  ]) {
    const res = await app.inject({ method: 'DELETE', url });
    assert.equal(res.statusCode, 400, url);
  }
  assert.deepEqual(usernames(), [`mehmet@${MEHMET}`, `ali@${QUEUED_ALI}`]);
});

test('DELETE without a query clears the whole log, as before', async () => {
  const cleared = await app.inject({ method: 'DELETE', url: '/api/access-log' });
  assert.deepEqual(cleared.json(), { ok: true, removed: 2 });
  assert.deepEqual(usernames(), []);
});
