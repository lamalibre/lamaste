/**
 * Slice 8, end to end in one process: a relay (peer channel manager, channel
 * server, gateway) and two agent halves on loopback ports — a consumer with
 * `createPeers` attached to its Fastify server, a provider with
 * `peerSurface`, `peerRoute` and an outbox over node:sqlite. Calls, the
 * relay's refusals, the provider's own guard, users, hops, a provider down,
 * a replaced channel with a call in flight, large and streamed bodies, and
 * events: delivery, gaps, the consumer restarting, uncommitted events.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import http2 from 'node:http2';
import net from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';

import {
  callAgentHalf,
  generateHostingSecret,
  peerSubscriptionEpoch,
  PeersBlockSchema,
} from '../dist/index.js';
import {
  createCallerAssertionVerifier,
  createPeerOutbox,
  createPeers,
  PeerCallError,
} from '../dist/agent/index.js';
import { peerRoute, peerSurface } from '../dist/agent/peer-surface-api.js';
import {
  createPeerChannelManager,
  createPeerChannelServer,
  createPeerGateway,
} from '../dist/server/index.js';
import { setPeerContext } from '../dist/agent/peer-context.js';

const PEERS = {
  provides: {
    'directory:read': {
      description: 'Read units',
      majors: [1],
      endpoints: [
        { method: 'GET', path: '/units/:unitId' },
        { method: 'POST', path: '/upload' },
        { method: 'GET', path: '/stream' },
        { method: 'GET', path: '/slow' },
        { method: 'GET', path: '/onward' },
        { method: 'GET', path: '/odd-headers' },
        { method: 'GET', path: '/partial/:mode' },
      ],
      events: ['unit.renamed', 'unit.closed'],
    },
  },
  consumes: {},
};
const PROVIDED = PeersBlockSchema.parse(PEERS).provides['directory:read'];

const USER = {
  userId: '0b6f1f0c-4b0a-4c8e-9d1e-1b2c3d4e5f60',
  username: 'alice',
  roles: ['viewer'],
};

let dir;
let relay;
let provider;
let consumer;
const state = {
  granted: true,
  providerUp: true,
  epochSeq: 1,
  subscribed: ['unit.closed', 'unit.renamed'],
  slowWaiters: [],
  slowCancelled: 0,
  consumerAllowed: true,
  recheckAllowed: true,
  delegationLifetimeMs: 5 * 60 * 1000,
  maxBodyBytes: 100 * 1024 * 1024,
  failGaps: 0,
  pullSlotTaken: false,
  partialWritten: 0,
};
const denials = [];
/** The relay's event floors, as serverd keeps them: (consumer scope) → { epoch, streamId, floor }. */
const floors = new Map();
let gatewayOptions;

/** Wait until the first bytes of an answer can be read, without reading them. */
function prefixArrived(response) {
  return new Promise((resolve) => {
    if (response.body.readableLength > 0) resolve();
    else response.body.once('readable', resolve);
  });
}

function releaseSlow() {
  for (const resolve of state.slowWaiters.splice(0)) resolve();
}

async function writeConfig(file, plugin, port, secret) {
  await writeFile(
    file,
    JSON.stringify({
      plugin,
      port,
      secret,
      issuedAt: new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      acknowledged: true,
    }),
  );
}

async function startProvider() {
  const secret = generateHostingSecret();
  const configPath = path.join(dir, 'directory.json');
  const dbPath = path.join(dir, 'directory.db');
  const db = new DatabaseSync(dbPath);
  const app = Fastify();
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = app.server.address().port;
  await writeConfig(configPath, 'directory', port, secret);
  // listen() before routes is not possible in Fastify: rebuild on the port.
  await app.close();
  const verifier = createCallerAssertionVerifier({ configPath, plugin: 'directory' });
  const outbox = await createPeerOutbox({ db, dbPath, peers: PEERS });
  const server = Fastify();
  await server.register(peerSurface({ verifier, outbox }));
  server.get(
    '/peer/units/:unitId',
    peerRoute(async (request, caller) => ({ unit: request.params.unitId, caller })),
  );
  // A static sibling the allowlisted parameter route also matches.
  server.get(
    '/peer/units/export',
    peerRoute(async () => ({ exported: true })),
  );
  // Headers that describe a connection, which an HTTP/2 answer refuses.
  server.get(
    '/peer/odd-headers',
    peerRoute(async (_request, _caller, reply) => {
      reply.header('host', 'elsewhere.invalid');
      reply.header('http2-settings', 'AAMAAABkAAQAAP__');
      return { odd: true };
    }),
  );
  server.removeContentTypeParser('application/octet-stream');
  server.addContentTypeParser('application/octet-stream', (_request, payload, done) =>
    done(null, payload),
  );
  server.post(
    '/peer/upload',
    peerRoute(async (request) => {
      let bytes = 0;
      for await (const chunk of request.body) bytes += chunk.length;
      return { bytes };
    }),
  );
  server.get(
    '/peer/stream',
    peerRoute(async (_request, _caller, reply) => {
      reply.header('content-type', 'text/event-stream');
      return Readable.from(['data: one\n\n', 'data: two\n\n']);
    }),
  );
  server.get(
    '/peer/slow',
    peerRoute(async (_request, _caller, reply) => {
      // The relay cancelled the call: its connection closes unanswered.
      reply.raw.once('close', () => {
        if (!reply.raw.writableFinished) state.slowCancelled += 1;
      });
      await new Promise((resolve) => {
        state.slowWaiters.push(resolve);
      });
      return { slow: true };
    }),
  );
  server.get(
    '/peer/partial/:mode',
    peerRoute(async (request, _caller, reply) => {
      // A prefix that parses as JSON on its own, then: held open until the
      // caller goes away (`hold`), or the provider fails mid-body (`die`).
      const body = new Readable({ read() {} });
      body.push('{"partial":true}');
      state.partialWritten += 1;
      if (request.params.mode === 'die') {
        setTimeout(() => body.destroy(new Error('the provider failed mid-body')), 100);
      }
      reply.header('content-type', 'application/json');
      return body;
    }),
  );
  server.get(
    '/peer/onward',
    peerRoute(async (request, caller) => ({
      hops: caller.hops,
      delegation: request.headers['x-lamalibre-delegation'] ?? null,
    })),
  );
  await server.listen({ port, host: '127.0.0.1' });
  return { server, port, secret, db, dbPath, outbox };
}

/** Every line the consumers' SDK logs: no message of an error may reach it. */
const logLines = [];
const captureLogger = {
  info: (obj, msg) => logLines.push({ level: 'info', obj, msg }),
  warn: (obj, msg) => logLines.push({ level: 'warn', obj, msg }),
};

async function startConsumer(opts = {}) {
  const secret = opts.secret ?? generateHostingSecret();
  const files = opts.files ?? 'leave';
  const configPath = path.join(dir, `${files}.json`);
  const dbPath = path.join(dir, `${files}.db`);
  const db = new DatabaseSync(dbPath);
  const probe = Fastify();
  await probe.listen({ port: opts.port ?? 0, host: '127.0.0.1' });
  const port = probe.server.address().port;
  await probe.close();
  await writeConfig(configPath, 'leave', port, secret);
  const received = [];
  const gaps = [];
  const peers = createPeers({
    configPath,
    plugin: 'leave',
    db,
    logger: captureLogger,
    eventsWaitMs: 300,
    attachWaitMs: 3000,
    ...(opts.peers ?? {}),
    onGap: async (notice) => {
      if (state.failGaps > 0) {
        state.failGaps -= 1;
        throw new Error('the reconcile failed');
      }
      gaps.push(notice);
    },
  });
  const server = Fastify();
  server.get('/app/manager', async (request) =>
    peers.json('directory:read', 'GET', '/units/7', { onBehalfOf: request }),
  );
  await server.listen({ port, host: '127.0.0.1' });
  peers.attach(server.server);
  if (opts.subscribe !== false) {
    peers.on('directory:read', 'unit.renamed', (event, d) => {
      d.prepare('CREATE TABLE IF NOT EXISTS seen (seq INTEGER PRIMARY KEY)').run();
      d.prepare('INSERT OR IGNORE INTO seen (seq) VALUES (?)').run(event.seq);
      received.push(event);
    });
  }
  return { server, port, secret, peers, db, received, gaps };
}

async function waitFor(fn, ms = 8000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 50));
  }
}

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lamaste-peers-'));
  provider = await startProvider();
  // Published before the consumer ever pulled: before its starting point.
  provider.db.exec('BEGIN');
  provider.outbox.publish({ scope: 'directory:read', type: 'unit.renamed', key: 'u0', data: {} });
  provider.db.exec('COMMIT');
  consumer = await startConsumer();

  gatewayOptions = {
    edge: (from, scope) =>
      state.granted && from === 'leave' && scope === 'directory:read'
        ? { provider: 'directory', major: 1, provided: PROVIDED }
        : null,
    providerTarget: (name) =>
      state.providerUp
        ? {
            kind: 'ok',
            target: {
              plugin: name,
              port: provider.port,
              secret: provider.secret,
              maxBodyBytes: state.maxBodyBytes,
            },
            provided: PROVIDED,
          }
        : { kind: 'unavailable', reason: 'down_app' },
    resolveDelegation: ({ consumer: holder, token }) =>
      holder === 'leave' && token === 'good-token'
        ? {
            ok: true,
            user: USER,
            root: 'leave',
            expiresAt: Date.now() + state.delegationLifetimeMs,
            onward: 'onward-token',
          }
        : { ok: false, code: 'delegation_invalid' },
    consumerAllowed: () => state.consumerAllowed,
    recheck: () => state.recheckAllowed,
    eventFloor: (from, scope, epoch, streamId) => {
      const row = floors.get(`${from} ${scope}`);
      return row && row.epoch === epoch && row.streamId === streamId ? row.floor : null;
    },
    recordEventFloor: (from, scope, epoch, streamId, floor, options) => {
      const key = `${from} ${scope}`;
      const row = floors.get(key);
      const same = row && row.epoch === epoch && row.streamId === streamId && !options?.reset;
      floors.set(key, { epoch, streamId, floor: same ? Math.max(row.floor, floor) : floor });
    },
    maxInFlightPerProvider: 3,
    sweepMs: 100,
    requestBodyIdleTimeoutMs: 1_000,
    subscription: (from, scope) =>
      from === 'leave' && scope === 'directory:read' && state.granted
        ? {
            provider: 'directory',
            types: state.subscribed,
            epoch: peerSubscriptionEpoch(state.epochSeq, state.subscribed),
          }
        : null,
    onDenied: (denial) => denials.push(denial),
    acquireEventsPull: () => (state.pullSlotTaken ? null : () => {}),
  };
  const gateway = createPeerGateway(gatewayOptions);
  const channels = createPeerChannelServer({ handle: gateway });
  relay = createPeerChannelManager({
    server: channels,
    resolve: async () => ({ consumer: 'leave', port: consumer.port, secret: consumer.secret }),
    minBackoffMs: 50,
    maxBackoffMs: 200,
  });
  relay.ensure('leave');
  await waitFor(() => consumer.peers.connected());
});

after(async () => {
  relay?.close();
  await consumer?.peers.close();
  await consumer?.server.close();
  await provider?.server.close();
  provider?.outbox.close();
  await rm(dir, { recursive: true, force: true });
});

test('a granted call reaches the provider with the consumer as its peer caller', async () => {
  const body = await consumer.peers.json('directory:read', 'GET', '/units/42');
  assert.equal(body.unit, '42');
  assert.equal(body.caller.type, 'peer');
  assert.equal(body.caller.peer, 'leave');
  assert.equal(body.caller.scope, 'directory:read');
  assert.equal(body.caller.endpoint, 'GET /units/:unitId');
  assert.equal(body.caller.hops, 1);
  assert.equal(body.caller.user, undefined);
});

test('no edge: 403 not_granted, the same for an unknown scope', async () => {
  state.granted = false;
  try {
    await assert.rejects(consumer.peers.json('directory:read', 'GET', '/units/1'), (err) => {
      assert.ok(err instanceof PeerCallError);
      assert.equal(err.code, 'not_granted');
      assert.equal(err.status, 403);
      return true;
    });
  } finally {
    state.granted = true;
  }
  await assert.rejects(consumer.peers.json('payroll:read', 'GET', '/x'), { code: 'not_granted' });
  assert.ok(denials.some((d) => d.code === 'not_granted'));
});

test('an endpoint the provider does not declare: 403 endpoint_not_allowed', async () => {
  await assert.rejects(consumer.peers.json('directory:read', 'DELETE', '/units/1'), {
    code: 'endpoint_not_allowed',
  });
  await assert.rejects(consumer.peers.json('directory:read', 'GET', '/unlisted'), {
    code: 'endpoint_not_allowed',
  });
});

test("the allowlisted parameter route cannot run the provider's static sibling", async () => {
  // The relay matches /units/export to GET /units/:unitId; the provider's
  // router picks its static /peer/units/export, which peerRoute refuses.
  const response = await consumer.peers.call('directory:read', 'GET', '/units/export');
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.match(body.error, /not the endpoint/);
});

test("the provider's guard: a /peer path no peerRoute serves answers 404", async () => {
  const res = await fetch(`http://127.0.0.1:${provider.port}/peer/unlisted`);
  assert.equal(res.status, 404);
});

test('a /peer route peerRoute does not wrap fails the start; peerSurface after one fails', async () => {
  const verifier = createCallerAssertionVerifier({
    configPath: path.join(dir, 'directory.json'),
    plugin: 'directory',
  });
  const after = Fastify();
  await after.register(peerSurface({ verifier }));
  after.get('/admin/health', async () => ({ ok: true }));
  assert.throws(
    () => after.get('/peer/raw', async () => ({ raw: true })),
    /must be made with peerRoute/,
  );
  await after.close();

  const earlier = Fastify();
  earlier.get('/peer/raw', async () => ({ raw: true }));
  await assert.rejects(
    earlier.register(peerSurface({ verifier })).ready(),
    /before any \/peer route \(\/peer\/raw/,
  );
  await earlier.close().catch(() => {});

  // Routes elsewhere may come first, in any context.
  const fine = Fastify();
  fine.get('/admin/health', async () => ({ ok: true }));
  await fine.register(async (child) => {
    child.post('/admin/identity/notify', async () => ({}));
  });
  await fine.register(peerSurface({ verifier }));
  fine.get(
    '/peer/x',
    peerRoute(async () => ({})),
  );
  await fine.ready();
  await fine.close();
});

test('unsafe paths and too many hops are refused by the relay', async () => {
  await assert.rejects(consumer.peers.call('directory:read', 'GET', '/units/%2e%2e'), {
    code: 'bad_path',
  });
  // A call made while serving a request four hops deep would be the fifth.
  const deep = { headers: {} };
  setPeerContext(deep, { caller: {}, hops: 4 });
  await assert.rejects(consumer.peers.call('directory:read', 'GET', '/units/1', { from: deep }), {
    code: 'hop_limit',
    status: 508,
  });
  const third = { headers: {} };
  setPeerContext(third, { caller: {}, hops: 3 });
  const body = await consumer.peers.json('directory:read', 'GET', '/onward', { from: third });
  assert.equal(body.hops, 4);
});

test('a user is named only with a delegation the relay accepts', async () => {
  // Through the consumer's own /app route, with the relay's delegation header.
  const ok = await fetch(`http://127.0.0.1:${consumer.port}/app/manager`, {
    headers: { 'x-lamalibre-delegation': 'good-token' },
  }).then((r) => r.json());
  assert.deepEqual(ok.caller.user, USER);
  await assert.rejects(
    consumer.peers.call('directory:read', 'GET', '/units/1', {
      onBehalfOf: { headers: { 'x-lamalibre-delegation': 'forged' } },
    }),
    { code: 'delegation_invalid', status: 401 },
  );
  await assert.rejects(
    consumer.peers.call('directory:read', 'GET', '/units/1', { onBehalfOf: { headers: {} } }),
    { code: 'delegation_invalid' },
  );
});

test('the onward delegation reaches the provider; client-sent lamalibre headers do not', async () => {
  const body = await consumer.peers.json('directory:read', 'GET', '/onward', {
    onBehalfOf: { headers: { 'x-lamalibre-delegation': 'good-token' } },
    headers: { 'x-lamalibre-caller': 'forged' },
  });
  assert.equal(body.delegation, 'onward-token');
  assert.equal(body.hops, 1);
  const plain = await consumer.peers.json('directory:read', 'GET', '/onward');
  assert.equal(plain.delegation, null);
});

test('the provider down: 503 peer_unavailable with the reason and Retry-After', async () => {
  state.providerUp = false;
  try {
    await assert.rejects(consumer.peers.json('directory:read', 'GET', '/units/1'), (err) => {
      assert.equal(err.code, 'peer_unavailable');
      assert.equal(err.status, 503);
      assert.equal(err.reason, 'down_app');
      assert.equal(err.retryAfter, 10);
      return true;
    });
  } finally {
    state.providerUp = true;
  }
});

test('a large streamed body and a server-sent event stream cross the channel', async () => {
  const size = 32 * 1024 * 1024;
  function* chunks() {
    for (let sent = 0; sent < size; sent += 1 << 20) yield Buffer.alloc(1 << 20, 7);
  }
  const body = await consumer.peers.json('directory:read', 'POST', '/upload', {
    body: Readable.from(chunks()),
    headers: { 'content-type': 'application/octet-stream' },
  });
  assert.equal(body.bytes, size);
  const stream = await consumer.peers.call('directory:read', 'GET', '/stream');
  assert.equal(stream.status, 200);
  assert.match(String(stream.headers['content-type']), /text\/event-stream/);
  assert.equal(await stream.text(), 'data: one\n\ndata: two\n\n');
});

test('a call aborted after its headers: the helpers reject, never a truncated body', async () => {
  for (const read of ['json', 'text', 'buffer']) {
    const abort = new AbortController();
    const written = state.partialWritten;
    const response = await consumer.peers.call('directory:read', 'GET', '/partial/hold', {
      signal: abort.signal,
    });
    assert.equal(response.status, 200);
    await waitFor(() => state.partialWritten > written);
    // The prefix has arrived; abort before the provider ends the body.
    await prefixArrived(response);
    abort.abort();
    await assert.rejects(response[read](), { name: 'PeerCallError', code: 'aborted' });
  }
  // Read by hand, `finished()` says so too.
  const abort = new AbortController();
  const response = await consumer.peers.call('directory:read', 'GET', '/partial/hold', {
    signal: abort.signal,
  });
  const done = response.finished();
  const chunks = [];
  for await (const chunk of response.body) {
    chunks.push(chunk);
    abort.abort();
  }
  assert.equal(Buffer.concat(chunks).toString('utf-8'), '{"partial":true}');
  await assert.rejects(done, { code: 'aborted' });
});

test('a call aborted before its headers rejects with aborted', async () => {
  const abort = new AbortController();
  const call = consumer.peers.call('directory:read', 'GET', '/slow', { signal: abort.signal });
  await waitFor(() => state.slowWaiters.length > 0);
  abort.abort();
  await assert.rejects(call, { name: 'PeerCallError', code: 'aborted' });
  releaseSlow();
});

test('a provider that fails mid-body: the answer is truncated, not a shorter body', async () => {
  const response = await consumer.peers.call('directory:read', 'GET', '/partial/die');
  assert.equal(response.status, 200);
  await assert.rejects(response.json(), { name: 'PeerCallError', code: 'truncated' });
  await assert.rejects(consumer.peers.json('directory:read', 'GET', '/partial/die'), {
    code: 'truncated',
  });
  // A body the provider ends: finished() resolves, asked before or after the read.
  const whole = await consumer.peers.call('directory:read', 'GET', '/stream');
  const done = whole.finished();
  assert.equal(await whole.text(), 'data: one\n\ndata: two\n\n');
  await done;
  await whole.finished();
});

test('an answer the relay ends mid-body (the call no longer allowed) is truncated', async () => {
  const response = await consumer.peers.call('directory:read', 'GET', '/partial/hold');
  await prefixArrived(response);
  state.recheckAllowed = false;
  try {
    await assert.rejects(response.json(), { name: 'PeerCallError', code: 'truncated' });
  } finally {
    state.recheckAllowed = true;
  }
});

test('a replaced channel lets the call in flight finish; new calls take the new one', async () => {
  const slow = consumer.peers.json('directory:read', 'GET', '/slow');
  await waitFor(() => state.slowWaiters.length > 0);
  relay.replace('leave');
  await waitFor(
    () => relay.status('leave').state === 'attached' && relay.status('leave').since > 0,
  );
  await new Promise((r) => setTimeout(r, 200));
  const fresh = await consumer.peers.json('directory:read', 'GET', '/units/9');
  assert.equal(fresh.unit, '9');
  releaseSlow();
  assert.deepEqual(await slow, { slow: true });
});

test('events: a first pull is a gap at the head; published events then arrive once', async () => {
  await waitFor(() => consumer.gaps.length > 0);
  assert.equal(consumer.gaps[0].reason, 'initial');
  await waitFor(() => {
    const row = consumer.db.prepare('SELECT cursor, gap_reason FROM lamaste_peer_cursors').get();
    return row && row.cursor !== null && row.gap_reason === null;
  });
  provider.db.exec('BEGIN');
  provider.outbox.publish({
    scope: 'directory:read',
    type: 'unit.renamed',
    key: 'u1',
    data: { n: 1 },
  });
  provider.outbox.publish({ scope: 'directory:read', type: 'unit.closed', key: 'u2', data: {} });
  provider.outbox.publish({
    scope: 'directory:read',
    type: 'unit.renamed',
    key: 'u3',
    data: { n: 3 },
  });
  provider.db.exec('COMMIT');
  await waitFor(() => consumer.received.length >= 2);
  assert.deepEqual(
    consumer.received.map((e) => e.key),
    ['u1', 'u3'],
  );
  assert.equal(
    consumer.received.some((e) => e.key === 'u0'),
    false,
  );
});

test('an uncommitted event is never pulled; a rolled-back one never arrives', async () => {
  const before = consumer.received.length;
  provider.db.exec('BEGIN');
  provider.outbox.publish({
    scope: 'directory:read',
    type: 'unit.renamed',
    key: 'phantom',
    data: {},
  });
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(consumer.received.length, before);
  provider.db.exec('ROLLBACK');
  provider.db.exec('BEGIN');
  provider.outbox.publish({ scope: 'directory:read', type: 'unit.renamed', key: 'real', data: {} });
  provider.db.exec('COMMIT');
  await waitFor(() => consumer.received.some((e) => e.key === 'real'));
  assert.equal(
    consumer.received.some((e) => e.key === 'phantom'),
    false,
  );
});

test('a renewed grant is a gap: nothing from before it is replayed', async () => {
  const gapsBefore = consumer.gaps.length;
  state.epochSeq = 2;
  await waitFor(() => consumer.gaps.length > gapsBefore);
  assert.equal(consumer.gaps[consumer.gaps.length - 1].reason, 'granted');
  await waitFor(() => {
    const row = consumer.db.prepare('SELECT epoch, gap_reason FROM lamaste_peer_cursors').get();
    return row.gap_reason === null && row.epoch.startsWith('2:');
  });
});

test('events published while the consumer is down arrive after it restarts, in order', async () => {
  // Stop the consumer completely (its server, its channel, its database).
  await consumer.peers.close();
  await consumer.server.close();
  consumer.db.close();
  provider.db.exec('BEGIN');
  for (const key of ['d1', 'd2', 'd3']) {
    provider.outbox.publish({ scope: 'directory:read', type: 'unit.renamed', key, data: {} });
  }
  provider.db.exec('COMMIT');
  // Same port, same secret, same database file: the half restarted.
  consumer = await startConsumer({ port: consumer.port, secret: consumer.secret });
  relay.replace('leave');
  await waitFor(() => consumer.received.length >= 3);
  assert.deepEqual(
    consumer.received.map((e) => e.key),
    ['d1', 'd2', 'd3'],
  );
  assert.equal(consumer.gaps.length, 0);
});

test('a body over the provider limit is refused by the relay (413 too_large)', async () => {
  state.maxBodyBytes = 1024;
  try {
    await assert.rejects(
      consumer.peers.call('directory:read', 'POST', '/upload', {
        body: Buffer.alloc(4096),
        headers: { 'content-type': 'application/octet-stream' },
      }),
      { code: 'too_large', status: 413 },
    );
  } finally {
    state.maxBodyBytes = 100 * 1024 * 1024;
  }
});

test('a stalled upload is refused by the relay (408); the SDK lets go of the body, the channel carries on', async () => {
  // One KiB, then nothing: the body never ends.
  const body = new Readable({ read() {} });
  body.push(Buffer.alloc(1024, 's'));
  // pipe() reads the body through a 'data' listener; unpiping removes it.
  const unpiped = () => body.listenerCount('data') === 0;
  await assert.rejects(
    consumer.peers.call('directory:read', 'POST', '/upload', {
      body,
      headers: { 'content-type': 'application/octet-stream' },
    }),
    { code: 'bad_request', status: 408 },
  );
  // The relay closed the stream (RST_STREAM NO_ERROR); the SDK, reading the
  // relay's answer to its end, destroys its side — so the body is no longer
  // piped into a stream that will never take it.
  for (let waited = 0; !unpiped() && waited < 1_000; waited += 10) {
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(unpiped(), true, 'the body was let go');
  body.destroy();
  const next = await consumer.peers.json('directory:read', 'POST', '/upload', {
    body: Buffer.alloc(2048, 'n'),
    headers: { 'content-type': 'application/octet-stream' },
  });
  assert.equal(next.bytes, 2048);
});

test('HEAD reaches a GET endpoint, signed', async () => {
  const response = await consumer.peers.call('directory:read', 'HEAD', '/units/5');
  assert.equal(response.status, 200);
  response.body.resume();
  await response.finished();
  // No body, never read: finished() resolves all the same.
  const unread = await consumer.peers.call('directory:read', 'HEAD', '/units/6');
  await unread.finished();
});

test("Lamaste's readiness call: protocol 1 and the outbox position", async () => {
  const result = await callAgentHalf({
    plugin: 'directory',
    port: provider.port,
    secret: provider.secret,
    method: 'GET',
    path: '/admin/peers',
    timeoutMs: 5000,
    maxResponseBytes: 64 * 1024,
  });
  assert.ok(result.ok);
  assert.equal(result.status, 200);
  assert.equal(result.body.protocol, 1);
  assert.equal(result.body.consumer, false);
  assert.match(result.body.outbox.streamId, /^[0-9a-f-]{36}$/);
  assert.ok(result.body.outbox.head > 0);
});

test('a cursor behind the horizon is a gap; a failing reconcile is retried, nothing pulled meanwhile', async () => {
  const gapsBefore = consumer.gaps.length;
  const receivedBefore = consumer.received.length;
  state.failGaps = 2;
  const row = consumer.db.prepare('SELECT cursor FROM lamaste_peer_cursors').get();
  provider.db
    .prepare('UPDATE lamaste_peer_stream SET horizon = ? WHERE id = 1')
    .run(row.cursor + 1);
  provider.db.exec('BEGIN');
  provider.outbox.publish({ scope: 'directory:read', type: 'unit.renamed', key: 'h1', data: {} });
  provider.db.exec('COMMIT');
  await waitFor(() => consumer.gaps.length > gapsBefore, 15000);
  assert.equal(consumer.gaps[consumer.gaps.length - 1].reason, 'horizon');
  assert.equal(state.failGaps, 0);
  // The event published before the gap's resume point was not applied.
  assert.equal(consumer.received.length, receivedBefore);
  provider.db.prepare('UPDATE lamaste_peer_stream SET horizon = 0 WHERE id = 1').run();
  provider.db.exec('BEGIN');
  provider.outbox.publish({ scope: 'directory:read', type: 'unit.renamed', key: 'h2', data: {} });
  provider.db.exec('COMMIT');
  await waitFor(() => consumer.received.some((e) => e.key === 'h2'));
  assert.equal(
    consumer.received.some((e) => e.key === 'h1'),
    false,
  );
});

test('a gap pending at a crash is reconciled at the next start', async () => {
  await consumer.peers.close();
  await consumer.server.close();
  // A gap recorded, its reconcile never finished.
  consumer.db
    .prepare(
      `UPDATE lamaste_peer_cursors SET gap_reason = 'horizon', gap_resume_from = cursor,
         gap_epoch = epoch, gap_stream_id = stream_id`,
    )
    .run();
  consumer.db.close();
  consumer = await startConsumer({ port: consumer.port, secret: consumer.secret });
  relay.replace('leave');
  await waitFor(() => consumer.gaps.length > 0);
  assert.equal(consumer.gaps[0].reason, 'horizon');
  await waitFor(
    () =>
      consumer.db.prepare('SELECT gap_reason FROM lamaste_peer_cursors').get().gap_reason === null,
  );
});

test('an events pull while the slot is taken: 429 too_many_pulls, the loop backs off and resumes', async () => {
  await waitFor(() => {
    const row = consumer.db.prepare('SELECT cursor, gap_reason FROM lamaste_peer_cursors').get();
    return row && row.cursor !== null && row.gap_reason === null;
  });
  const before = consumer.received.length;
  state.pullSlotTaken = true;
  try {
    await new Promise((r) => setTimeout(r, 500));
    provider.db.exec('BEGIN');
    provider.outbox.publish({
      scope: 'directory:read',
      type: 'unit.renamed',
      key: 'slot',
      data: {},
    });
    provider.db.exec('COMMIT');
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(consumer.received.length, before, 'nothing pulled while refused');
  } finally {
    state.pullSlotTaken = false;
  }
  await waitFor(() => consumer.received.some((e) => e.key === 'slot'), 15_000);
});

// ---------------------------------------------------------------------------
// The security review's fixes
// ---------------------------------------------------------------------------

/**
 * The gateway as a consumer that does not use the SDK would meet it: any
 * stream it likes, over HTTP/2, as consumer `leave`.
 */
/**
 * A gateway with a consumer share of one, on raw HTTP/2 streams: a call that
 * kept its slot would turn the next one into a 429. `deadProvider` points
 * the provider at a port nothing listens on.
 */
async function singleSlotGateway() {
  const ctl = { deadProvider: false };
  const gateway = createPeerGateway({
    ...gatewayOptions,
    maxInFlightPerConsumer: 1,
    providerTarget: async (name, scope) => {
      const resolved = await gatewayOptions.providerTarget(name, scope);
      return ctl.deadProvider && resolved.kind === 'ok'
        ? { ...resolved, target: { ...resolved.target, port: 1 } }
        : resolved;
    },
  });
  const server = http2.createServer((req, res) => void gateway(req, res, 'leave'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const session = http2.connect(`http://127.0.0.1:${server.address().port}`);
  const open = (target, headers = {}) =>
    session.request({
      ':method': 'GET',
      ':path': target,
      'x-lamalibre-peer-scope': 'directory:read',
      ...headers,
    });
  const answer = (stream) =>
    new Promise((resolve, reject) => {
      let h = {};
      let text = '';
      stream.on('response', (r) => (h = r));
      stream.setEncoding('utf8');
      stream.on('data', (d) => (text += d));
      stream.on('end', () => resolve({ status: h[':status'], headers: h, text }));
      stream.on('error', reject);
      stream.end();
    });
  const call = (target, headers) => answer(open(target, headers));
  return {
    ctl,
    open,
    call,
    close: async () => {
      session.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

test('a consumer that resets its stream mid-call gives its slot back', async () => {
  const gw = await singleSlotGateway();
  try {
    const waiting = state.slowWaiters.length;
    const stream = gw.open('/slow');
    stream.on('error', () => {});
    stream.end();
    await waitFor(() => state.slowWaiters.length === waiting + 1);
    const cancelled = state.slowCancelled;
    stream.close(http2.constants.NGHTTP2_CANCEL);
    // The relay cancels the forward: the provider sees its call go away…
    await waitFor(() => state.slowCancelled === cancelled + 1);
    // …and the consumer's slot is free for its next call.
    await waitFor(async () => (await gw.call('/units/7')).status === 200);
    const again = await gw.call('/units/8');
    assert.equal(again.status, 200, 'the reset call holds no slot');
  } finally {
    releaseSlow();
    await gw.close();
  }
});

test('a call the relay answers 504 or 502 gives its slot back', async () => {
  const gw = await singleSlotGateway();
  try {
    // No headers within the call's timeout (the floor, 1 s): 504 timeout.
    const timedOut = await gw.call('/slow', { 'x-lamalibre-peer-timeout': '1000' });
    assert.equal(timedOut.status, 504);
    assert.equal(timedOut.headers['x-lamalibre-peer-relay'], 'timeout');
    assert.equal((await gw.call('/units/1')).status, 200, 'the 504 gave its slot back');
    // The provider's port refuses: 502, twice — the first kept no slot.
    gw.ctl.deadProvider = true;
    for (let i = 0; i < 2; i += 1) {
      const unreachable = await gw.call('/units/2');
      assert.equal(unreachable.status, 502, `attempt ${i + 1}`);
      assert.equal(unreachable.headers['x-lamalibre-peer-relay'], 'provider_unreachable');
    }
    gw.ctl.deadProvider = false;
    assert.equal((await gw.call('/units/3')).status, 200, 'the 502s gave their slots back');
  } finally {
    releaseSlow();
    await gw.close();
  }
});

async function rawGateway() {
  const gateway = createPeerGateway(gatewayOptions);
  const server = http2.createServer((req, res) => void gateway(req, res, 'leave'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const session = http2.connect(`http://127.0.0.1:${server.address().port}`);
  const pull = (body) =>
    new Promise((resolve, reject) => {
      const stream = session.request({
        ':method': 'POST',
        ':path': '/.lamaste/events',
        'content-type': 'application/json',
      });
      let status = 0;
      let text = '';
      stream.on('response', (headers) => {
        status = headers[':status'];
      });
      stream.setEncoding('utf8');
      stream.on('data', (d) => (text += d));
      stream.on('end', () => resolve({ status, body: text ? JSON.parse(text) : null }));
      stream.on('error', reject);
      stream.end(JSON.stringify({ scope: 'directory:read', waitMs: 0, ...body }));
    });
  return {
    pull,
    close: async () => {
      session.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function publish(key) {
  provider.db.exec('BEGIN');
  provider.outbox.publish({ scope: 'directory:read', type: 'unit.renamed', key, data: {} });
  provider.db.exec('COMMIT');
}

test('the events floor: a cursor from before the gap the relay answered gets a gap, never events', async () => {
  const raw = await rawGateway();
  try {
    publish('before-grant-1');
    publish('before-grant-2');
    const first = await raw.pull({ after: null, epoch: null, streamId: null });
    assert.equal(first.status, 200);
    const { epoch, streamId, resumeFrom } = first.body.gap;
    assert.equal(first.body.gap.reason, 'initial');
    // The exploit: the epoch and stream it was just told, and a cursor from before.
    for (const after of [0, resumeFrom - 1]) {
      const stolen = await raw.pull({ after, epoch, streamId });
      assert.equal(stolen.status, 200);
      assert.equal(stolen.body.events, undefined, `no events from ${after}`);
      assert.equal(stolen.body.gap.reason, 'granted');
    }
    // At its floor it reads on.
    publish('after-grant');
    const fair = await raw.pull({ after: resumeFrom, epoch, streamId });
    assert.deepEqual(
      fair.body.events.map((e) => e.key),
      ['after-grant'],
    );
    // An epoch and stream the relay gave no gap for: a gap.
    floors.clear();
    const forged = await raw.pull({ after: resumeFrom, epoch, streamId });
    assert.equal(forged.body.gap.reason, 'initial');
  } finally {
    await raw.close();
  }
});

test('a pull held by the provider while the grant is revoked crosses nothing', async () => {
  const raw = await rawGateway();
  try {
    const first = await raw.pull({ after: null, epoch: null, streamId: null });
    const { epoch, streamId, resumeFrom } = first.body.gap;
    const held = raw.pull({ after: resumeFrom, epoch, streamId, waitMs: 3000 });
    await new Promise((r) => setTimeout(r, 300));
    state.granted = false;
    publish('while-revoked');
    const answer = await held;
    assert.equal(answer.status, 403);
    assert.equal(answer.body.peer.code, 'not_granted');
    assert.equal(answer.body.events, undefined);
  } finally {
    state.granted = true;
    await raw.close();
  }
});

test('a consumer that no longer qualifies gets nothing over a channel still open', async () => {
  state.consumerAllowed = false;
  try {
    await assert.rejects(consumer.peers.json('directory:read', 'GET', '/units/1'), {
      code: 'not_granted',
    });
    const raw = await rawGateway();
    try {
      const pulled = await raw.pull({ after: null, epoch: null, streamId: null });
      assert.equal(pulled.status, 403);
    } finally {
      await raw.close();
    }
  } finally {
    state.consumerAllowed = true;
  }
});

test('an open answer is ended once its call is no longer allowed', async () => {
  const cancelledBefore = state.slowCancelled;
  const slow = consumer.peers.json('directory:read', 'GET', '/slow');
  await waitFor(() => state.slowWaiters.length > 0);
  state.recheckAllowed = false;
  try {
    await assert.rejects(slow, (err) => {
      assert.ok(err instanceof PeerCallError);
      return true;
    });
    await waitFor(() => state.slowCancelled > cancelledBefore);
  } finally {
    state.recheckAllowed = true;
    releaseSlow();
  }
});

test('an open answer on behalf of a person ends when the delegation lapses', async () => {
  state.delegationLifetimeMs = 400;
  try {
    const request = { headers: { 'x-lamalibre-delegation': 'good-token' } };
    const started = Date.now();
    const slow = consumer.peers.json('directory:read', 'GET', '/slow', { onBehalfOf: request });
    await waitFor(() => state.slowWaiters.length > 0);
    await assert.rejects(slow);
    assert.ok(Date.now() - started < 3000, 'ended at its lapse, not later');
  } finally {
    state.delegationLifetimeMs = 5 * 60 * 1000;
    releaseSlow();
  }
});

test('a provider with its calls open: 503 peer_unavailable busy, then calls go again', async () => {
  const open = [1, 2, 3].map(() => consumer.peers.json('directory:read', 'GET', '/slow'));
  await waitFor(() => state.slowWaiters.length === 3);
  await assert.rejects(consumer.peers.json('directory:read', 'GET', '/units/1'), (err) => {
    assert.equal(err.code, 'peer_unavailable');
    assert.equal(err.reason, 'busy');
    assert.equal(err.retryAfter, 1);
    return true;
  });
  releaseSlow();
  await Promise.all(open);
  assert.equal((await consumer.peers.json('directory:read', 'GET', '/units/2')).unit, '2');
});

test('a consumer with its share of calls open: 429 too_many_calls, then calls go again', async () => {
  // A gateway whose consumer share (2) is below its provider's (10): the
  // consumer is told it has too many calls open, never that the provider
  // is busy. Raw streams, as a consumer that does not use the SDK.
  const gateway = createPeerGateway({
    ...gatewayOptions,
    maxInFlightPerConsumer: 2,
    maxInFlightPerProvider: 10,
  });
  const server = http2.createServer((req, res) => void gateway(req, res, 'leave'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const session = http2.connect(`http://127.0.0.1:${server.address().port}`);
  const call = (target) =>
    new Promise((resolve, reject) => {
      const stream = session.request({
        ':method': 'GET',
        ':path': target,
        'x-lamalibre-peer-scope': 'directory:read',
      });
      let headers = {};
      let text = '';
      stream.on('response', (h) => (headers = h));
      stream.setEncoding('utf8');
      stream.on('data', (d) => (text += d));
      stream.on('end', () => resolve({ headers, body: text ? JSON.parse(text) : null }));
      stream.on('error', reject);
      stream.end();
    });
  try {
    const open = [call('/slow'), call('/slow')];
    await waitFor(() => state.slowWaiters.length === 2);
    const refused = await call('/units/1');
    assert.equal(refused.headers[':status'], 429);
    assert.equal(refused.headers['x-lamalibre-peer-relay'], 'too_many_calls');
    assert.equal(refused.headers['retry-after'], '1');
    assert.equal(refused.body.peer.code, 'too_many_calls');
    assert.equal(refused.body.maxInFlight, 2);
    // Nothing of it reached the provider.
    assert.equal(state.slowWaiters.length, 2);
    releaseSlow();
    const answered = await Promise.all(open);
    assert.deepEqual(
      answered.map((r) => r.headers[':status']),
      [200, 200],
    );
    // The slots are given back with the answers.
    const again = await call('/units/2');
    assert.equal(again.headers[':status'], 200);
    assert.equal(again.body.unit, '2');
  } finally {
    releaseSlow();
    session.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a provider's connection headers do not break the answer", async () => {
  const response = await consumer.peers.call('directory:read', 'GET', '/odd-headers');
  assert.equal(response.status, 200);
  assert.equal(response.headers['http2-settings'], undefined);
  assert.equal(response.headers['host'], undefined);
  assert.deepEqual(await response.json(), { odd: true });
});

/**
 * A TCP relay between the relay and a consumer half that can stop carrying
 * bytes without closing anything — what a channel through chisel looks like
 * when the agent's chisel client reconnects.
 */
async function startStallingProxy(targetPort) {
  const pairs = new Set();
  const server = net.createServer((inbound) => {
    const outbound = net.connect(targetPort, '127.0.0.1');
    const pair = { inbound, outbound, stalled: false };
    pairs.add(pair);
    const carry = (from, to) =>
      from.on('data', (chunk) => {
        if (!pair.stalled) to.write(chunk);
      });
    carry(inbound, outbound);
    carry(outbound, inbound);
    const end = () => {
      pairs.delete(pair);
      inbound.destroy();
      outbound.destroy();
    };
    inbound.on('error', end).on('close', end);
    outbound.on('error', end).on('close', end);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    /** Stop carrying bytes on every connection open now; new ones still work. */
    stallOpen() {
      for (const pair of pairs) pair.stalled = true;
    },
    close() {
      for (const pair of pairs) {
        pair.inbound.destroy();
        pair.outbound.destroy();
      }
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

test('a channel that dies without a FIN fails its calls at once and is replaced', async () => {
  const second = await startConsumer({
    files: 'leave-stall',
    subscribe: false,
    peers: { pingIntervalMs: 200, pingTimeoutMs: 400 },
  });
  const proxy = await startStallingProxy(second.port);
  const channels = createPeerChannelServer({ handle: createPeerGateway(gatewayOptions) });
  const stallRelay = createPeerChannelManager({
    server: channels,
    resolve: async () => ({ consumer: 'leave', port: proxy.port, secret: second.secret }),
    minBackoffMs: 50,
    maxBackoffMs: 200,
  });
  try {
    stallRelay.ensure('leave');
    await waitFor(() => second.peers.connected());
    assert.equal((await second.peers.json('directory:read', 'GET', '/units/1')).unit, '1');

    // An answer under way when the connection stops: the dropped channel
    // fails it, never ends it as a shorter body.
    const partial = await second.peers.call('directory:read', 'GET', '/partial/hold');
    await prefixArrived(partial);

    // The connection stops carrying anything; neither side sees it close.
    proxy.stallOpen();
    const started = Date.now();
    await Promise.all([
      assert.rejects(partial.json(), { name: 'PeerCallError', code: 'truncated' }),
      assert.rejects(
        () => second.peers.json('directory:read', 'GET', '/units/2'),
        (err) => err instanceof PeerCallError && err.code === 'relay_unavailable',
      ),
    ]);
    assert.ok(
      Date.now() - started < 3_000,
      'the answer and the call failed within the PING timeout',
    );

    // The relay attaches anew (a fresh connection carries bytes again): the
    // dead session is dropped on this side too, and calls work again.
    stallRelay.replace('leave');
    await waitFor(async () => {
      try {
        return (await second.peers.json('directory:read', 'GET', '/units/3')).unit === '3';
      } catch {
        return false;
      }
    });
  } finally {
    stallRelay.close();
    await second.peers.close();
    await second.server.close();
    await proxy.close();
  }
});

// --- a consumer's own edges (4.14.1) -------------------------------------------

/** The relay's list of the consumer's edges, as serverd computes it. */
const edgesState = {
  list: [
    {
      scope: 'directory:read',
      provider: 'directory',
      major: 1,
      required: true,
      events: ['unit.renamed'],
      effective: true,
      reason: null,
    },
    {
      scope: 'mailer:send',
      provider: 'mailer',
      major: 1,
      required: false,
      events: [],
      effective: false,
      reason: 'not_granted',
    },
  ],
  listeners: new Set(),
  reads: 0,
};

function edgesChanged() {
  for (const listener of [...edgesState.listeners]) listener();
}

test('a relay that lists no edges: the half stops asking and stays unknown until the next attach', async () => {
  gatewayOptions.edges = undefined;
  gatewayOptions.onEdgesChanged = undefined;
  // Read on the channel: the relay's own path, answered 404 bad_path.
  await assert.rejects(
    () =>
      consumer.peers.call('directory:read', 'POST', '/.lamaste/edges', {
        json: { digest: null, waitMs: 0 },
      }),
    (err) => err instanceof PeerCallError && err.code === 'bad_path' && err.status === 404,
  );
  assert.deepEqual(consumer.peers.edges(), { known: false, confirmedAt: null, consumes: [] });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(consumer.peers.edges().known, false);

  gatewayOptions.edges = (from) => {
    edgesState.reads += 1;
    return from === 'leave' ? edgesState.list : [];
  };
  gatewayOptions.onEdgesChanged = (listener) => {
    edgesState.listeners.add(listener);
    return () => edgesState.listeners.delete(listener);
  };
  relay.replace('leave');
  await waitFor(() => consumer.peers.edges().known);
});

test("the half's edges: one per consumed scope, effective or why not", async () => {
  const snapshot = await waitFor(() => {
    const s = consumer.peers.edges();
    return s.known ? s : null;
  });
  assert.ok(snapshot.confirmedAt && !Number.isNaN(Date.parse(snapshot.confirmedAt)));
  assert.deepEqual(
    snapshot.consumes.map((e) => [e.scope, e.provider, e.effective, e.reason, e.events]),
    [
      ['directory:read', 'directory', true, null, ['unit.renamed']],
      ['mailer:send', 'mailer', false, 'not_granted', []],
    ],
  );
});

test('a change wakes the held read at once; listeners get the new list', async () => {
  // The held read waits up to 25 s; a change must not wait for it.
  await waitFor(() => edgesState.listeners.size > 0);
  const seen = [];
  const off = consumer.peers.onEdgesChanged((s) => seen.push(s));
  edgesState.list = edgesState.list.map((e) =>
    e.scope === 'mailer:send'
      ? { ...e, effective: true, reason: null, events: [] }
      : { ...e, effective: false, reason: 'provider_disabled', events: [] },
  );
  const started = Date.now();
  edgesChanged();
  await waitFor(() => seen.length > 0, 3000);
  assert.ok(Date.now() - started < 3000);
  assert.deepEqual(
    seen[0].consumes.map((e) => [e.scope, e.effective, e.reason]),
    [
      ['directory:read', false, 'provider_disabled'],
      ['mailer:send', true, null],
    ],
  );
  assert.deepEqual(consumer.peers.edges().consumes, seen[0].consumes);

  // A wake with nothing changed answers nothing: the relay reads the list
  // again (once), and the read stays held — nothing confirmed anew.
  await waitFor(() => edgesState.listeners.size > 0);
  const before = seen.length;
  const confirmed = consumer.peers.edges().confirmedAt;
  const reads = edgesState.reads;
  edgesChanged();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(edgesState.reads, reads + 1, 'the relay looked again');
  assert.equal(consumer.peers.edges().confirmedAt, confirmed, 'and answered nothing');
  assert.equal(seen.length, before);
  off();
});

test("a listener that throws is logged by its error's class, never its message", async () => {
  const secretText = 'listener-secret-7f3a';
  const before = logLines.length;
  const seen = [];
  const offThrowing = consumer.peers.onEdgesChanged(() => {
    throw new TypeError(`a message carrying ${secretText}`);
  });
  const off = consumer.peers.onEdgesChanged((s) => seen.push(s));
  const original = edgesState.list;
  await waitFor(() => edgesState.listeners.size > 0);
  edgesState.list = original.map((e) => ({
    ...e,
    effective: false,
    reason: 'consumer_disabled',
    events: [],
  }));
  edgesChanged();
  await waitFor(() => seen.length > 0, 3000);
  const line = await waitFor(() =>
    logLines.slice(before).find((l) => l.msg === 'An edges listener failed'),
  );
  assert.equal(line.level, 'warn');
  assert.deepEqual(line.obj, { plugin: 'leave', error: 'TypeError' });
  assert.ok(!JSON.stringify(logLines).includes(secretText), 'the message is never logged');

  // Back to the list the next tests expect; the other listener still ran.
  offThrowing();
  await waitFor(() => edgesState.listeners.size > 0);
  edgesState.list = original;
  edgesChanged();
  await waitFor(() => seen.length > 1, 3000);
  off();
});

test('a new channel reads the edges at once: the read held on the old one is cancelled', async () => {
  await waitFor(() => edgesState.listeners.size > 0);
  const confirmed = consumer.peers.edges().confirmedAt;
  await new Promise((r) => setTimeout(r, 20));
  const started = Date.now();
  relay.replace('leave');
  // The old channel drains for up to 25 s; the half does not wait for it.
  await waitFor(() => consumer.peers.edges().confirmedAt !== confirmed, 3000);
  assert.ok(Date.now() - started < 3000);
});

test('a newer held read replaces the held one, which is answered at once', async () => {
  await waitFor(() => edgesState.listeners.size > 0);
  const confirmed = consumer.peers.edges().confirmedAt;
  await new Promise((r) => setTimeout(r, 20));
  const { digest } = await (
    await consumer.peers.call('directory:read', 'POST', '/.lamaste/edges', {
      json: { digest: null, waitMs: 0 },
    })
  ).json();
  // This read takes the slot: the half's held read is answered (confirmed
  // anew), and the half's next read takes the slot back — answering this one.
  const started = Date.now();
  const response = await consumer.peers.call('directory:read', 'POST', '/.lamaste/edges', {
    json: { digest, waitMs: 20_000 },
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).digest, digest);
  assert.ok(Date.now() - started < 3000, 'replaced, not held for its wait');
  await waitFor(() => consumer.peers.edges().confirmedAt !== confirmed, 3000);
  await assert.rejects(
    () =>
      consumer.peers.call('directory:read', 'POST', '/.lamaste/edges', {
        json: { digest: 'nope', waitMs: 0 },
      }),
    (err) => err instanceof PeerCallError && err.code === 'bad_request',
  );
});

test('a consumer that no longer qualifies gets no edges after its wait', async () => {
  // Wait until the half's own read is held, then release it with a change
  // that lands while the consumer is not allowed.
  await waitFor(() => edgesState.listeners.size > 0);
  const snapshotBefore = consumer.peers.edges();
  state.consumerAllowed = false;
  edgesState.list = edgesState.list.map((e) => ({ ...e, required: !e.required }));
  edgesChanged();
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(consumer.peers.edges().consumes, snapshotBefore.consumes);
  state.consumerAllowed = true;
  await waitFor(() =>
    consumer.peers
      .edges()
      .consumes.every((e, i) => e.required !== snapshotBefore.consumes[i].required),
  );
});

// ---------------------------------------------------------------------------
// A provider restored from a backup (4.14.2): renewing its stream
// ---------------------------------------------------------------------------

/** The cursor row of the consumer, once it has caught up and no gap is pending. */
async function caughtUp() {
  return waitFor(() => {
    const row = consumer.db
      .prepare('SELECT cursor, stream_id, gap_reason FROM lamaste_peer_cursors')
      .get();
    return row && row.cursor !== null && row.gap_reason === null ? row : null;
  }, 15_000);
}

/**
 * What a restore does to the provider's outbox: the events written after
 * the backup are gone, and the sequence is rolled back with them, so the
 * next events reuse their `seq`. The stream row is the backup's.
 */
function restoreProviderTo(backupHead) {
  provider.db.prepare('DELETE FROM lamaste_peer_outbox WHERE seq > ?').run(backupHead);
  provider.db
    .prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'lamaste_peer_outbox'")
    .run(backupHead);
}

/** Keep the consumer away (its pulls refused), run `fn`, let it back. */
async function whileConsumerAway(fn) {
  state.pullSlotTaken = true;
  try {
    await new Promise((r) => setTimeout(r, 500));
    await fn();
  } finally {
    state.pullSlotTaken = false;
  }
}

test('a restored provider that renews its stream: a consumer away across the restore gets stream_changed', async () => {
  await caughtUp();

  // Without renewal — the case renewStream() closes. The consumer reads two
  // events past the backup, is away while the provider is restored and
  // writes three new ones: the head passes its cursor under the same stream,
  // so it continues from reissued seq values and sees only the last one.
  const backupA = provider.outbox.state().head;
  publish('lost-a1');
  publish('lost-a2');
  await waitFor(() => consumer.received.some((e) => e.key === 'lost-a2'), 15_000);
  const gapsA = consumer.gaps.length;
  await whileConsumerAway(() => {
    restoreProviderTo(backupA);
    publish('restored-a1');
    publish('restored-a2');
    publish('restored-a3');
  });
  await waitFor(() => consumer.received.some((e) => e.key === 'restored-a3'), 15_000);
  assert.equal(consumer.gaps.length, gapsA, 'no gap: the loss is silent');
  assert.equal(
    consumer.received.some((e) => e.key === 'restored-a1' || e.key === 'restored-a2'),
    false,
  );

  // With renewal: the same restore, then renewStream() before the provider
  // serves events again. The consumer's next pull is answered with the gap
  // stream_changed at the head and the new stream — the gateway's events
  // path, unchanged since 4.13, decides it; the relay needs nothing new.
  await caughtUp();
  const backupB = provider.outbox.state().head;
  publish('lost-b1');
  publish('lost-b2');
  await waitFor(() => consumer.received.some((e) => e.key === 'lost-b2'), 15_000);
  const gapsB = consumer.gaps.length;
  const receivedB = consumer.received.length;
  let renewed;
  await whileConsumerAway(() => {
    restoreProviderTo(backupB);
    publish('restored-b1');
    publish('restored-b2');
    publish('restored-b3');
    renewed = provider.outbox.renewStream();
  });
  await waitFor(() => consumer.gaps.length > gapsB, 15_000);
  const gap = consumer.gaps[gapsB];
  assert.equal(gap.reason, 'stream_changed');
  const row = await caughtUp();
  assert.equal(row.stream_id, renewed.streamId);
  assert.equal(row.cursor, renewed.head);
  // Nothing of the restored history crossed as events: the gap's
  // reconcile is how the consumer learns it.
  assert.equal(consumer.received.length, receivedB);

  // And it reads on, on the new stream.
  publish('after-renewal');
  await waitFor(() => consumer.received.some((e) => e.key === 'after-renewal'), 15_000);
});

test('renewing the stream while the consumer is ahead of the restored head: stream_changed too', async () => {
  await caughtUp();
  const backup = provider.outbox.state().head;
  publish('ahead-1');
  publish('ahead-2');
  await waitFor(() => consumer.received.some((e) => e.key === 'ahead-2'), 15_000);
  const gapsBefore = consumer.gaps.length;
  let renewed;
  await whileConsumerAway(() => {
    restoreProviderTo(backup);
    renewed = provider.outbox.renewStream();
  });
  await waitFor(() => consumer.gaps.length > gapsBefore, 15_000);
  assert.equal(consumer.gaps[gapsBefore].reason, 'stream_changed');
  const row = await caughtUp();
  assert.equal(row.stream_id, renewed.streamId);
  assert.equal(row.cursor, renewed.head);
});

test('restored without renewal, the cursor ahead of the head and the floor above it: one stream_changed, then events', async () => {
  await caughtUp();
  const backup = provider.outbox.state().head;
  publish('floor-1');
  publish('floor-2');
  await waitFor(() => consumer.received.some((e) => e.key === 'floor-2'), 15_000);
  // A gap after the backup: its floor (the head then) is above the backup's head.
  const gapsGrant = consumer.gaps.length;
  state.epochSeq += 1;
  await waitFor(() => consumer.gaps.length > gapsGrant, 15_000);
  await caughtUp();
  assert.ok(floors.get('leave directory:read').floor > backup, 'the floor is above the backup');
  const gapsBefore = consumer.gaps.length;
  await whileConsumerAway(() => restoreProviderTo(backup));
  await waitFor(() => consumer.gaps.length > gapsBefore, 15_000);
  assert.equal(consumer.gaps[gapsBefore].reason, 'stream_changed');
  const row = await caughtUp();
  assert.equal(row.cursor, backup);
  assert.equal(floors.get('leave directory:read').floor, backup, 'the floor followed the head');
  // Settled: no gap after the one (before the fix the consumer looped, gap after gap).
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(consumer.gaps.length, gapsBefore + 1);
  publish('after-restore');
  await waitFor(() => consumer.received.some((e) => e.key === 'after-restore'), 15_000);
  assert.equal(consumer.gaps.length, gapsBefore + 1);
});
