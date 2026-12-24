/**
 * `agentHalfFrameworkErrors`: the answers to what Fastify's router refuses
 * before any hook runs. Through a real listener and raw sockets, because
 * Fastify writes those answers itself and the connection's fate
 * (`Connection: close`) is part of the contract.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import http2 from 'node:http2';
import net from 'node:net';
import path from 'node:path';
import Fastify, { LogController } from 'fastify';

import { generateHostingSecret } from '../dist/index.js';
import { createCallerAssertionVerifier } from '../dist/agent/index.js';
import {
  FRAMEWORK_ERROR_LOG_MESSAGE,
  agentHalfFrameworkErrors,
  peerRoute,
  peerRouterMismatch,
  peerSurface,
} from '../dist/agent/peer-surface-api.js';

const PLUGIN = 'directory';
/** Three undecodable spellings: a cut UTF-8 sequence, a bad escape, a lone `%`. */
const UNDECODABLE = ['%E0%A4%A', '%zz', '%'];

let dir;
let configPath;

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'framework-errors-'));
  configPath = path.join(dir, `${PLUGIN}.json`);
  const now = new Date().toISOString();
  await writeFile(
    configPath,
    JSON.stringify({
      plugin: PLUGIN,
      port: 21001,
      secret: generateHostingSecret(),
      issuedAt: now,
      fetchedAt: now,
      acknowledged: true,
    }),
  );
});

after(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A verifier that counts its calls. */
function countingVerifier() {
  const inner = createCallerAssertionVerifier({ configPath, plugin: PLUGIN });
  const counts = { verify: 0 };
  return {
    counts,
    verifier: {
      port: () => inner.port(),
      verify(...args) {
        counts.verify += 1;
        return inner.verify(...args);
      },
    },
  };
}

/** A log stream that keeps every line, parsed. */
function logSink() {
  const lines = [];
  return {
    lines,
    stream: {
      write(chunk) {
        for (const line of String(chunk).split('\n')) {
          if (line.trim() !== '') lines.push({ raw: line, parsed: JSON.parse(line) });
        }
      },
    },
  };
}

/**
 * An agent half as a template would build it: Lamaste's frameworkErrors, the
 * peer surface, a peer route, a user-surface route and an admin route; an
 * onRequest hook that counts what reached the hooks; a not-found handler of
 * its own. Listening on a real loopback port.
 */
async function half({ surface = true, routerOptions } = {}) {
  const log = logSink();
  const app = Fastify({
    frameworkErrors: agentHalfFrameworkErrors,
    logController: new LogController({ disableRequestLogging: true }),
    logger: { level: 'info', stream: log.stream },
    ...(routerOptions ? { routerOptions } : {}),
  });
  const { verifier, counts } = countingVerifier();
  if (surface) await app.register(peerSurface({ verifier }));
  const hooked = [];
  app.addHook('onRequest', async (request) => {
    hooked.push(`${request.method} ${request.url}`);
  });
  app.setNotFoundHandler(async (_request, reply) => reply.code(404).send({ error: 'Not found' }));
  if (surface) {
    app.get(
      '/peer/units/:unitId',
      peerRoute(async (request) => ({ unit: request.params.unitId })),
    );
  }
  app.get('/app/units/:unitId', async (request) => ({ unit: request.params.unitId }));
  app.get('/admin/units/:unitId', async (request) => ({ unit: request.params.unitId }));
  await app.listen({ port: 0, host: '127.0.0.1' });
  return { app, port: app.server.address().port, log, hooked, counts };
}

/**
 * One raw HTTP/1.1 request, `Connection: keep-alive`, optionally announcing
 * a body it only partly sends. Resolves with the status line, the headers,
 * the body and whether the server closed the connection.
 */
function rawRequest(port, { method = 'GET', target, partialBody = false }) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    let data = '';
    let settled = false;
    const finish = (closed) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      const [head = '', ...rest] = data.split('\r\n\r\n');
      const [statusLine = '', ...headerLines] = head.split('\r\n');
      const headers = {};
      for (const line of headerLines) {
        const i = line.indexOf(':');
        headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
      }
      resolve({
        statusLine,
        status: Number(statusLine.split(' ')[1]),
        headers,
        body: rest.join('\r\n\r\n'),
        closed,
      });
    };
    // Once the whole answer is in, a server that closes does so at once: a
    // keep-alive connection still open 300 ms later is not closed.
    let timer = setTimeout(() => finish(false), 5000);
    const answered = () => {
      const end = data.indexOf('\r\n\r\n');
      if (end === -1) return false;
      const length = /\r\ncontent-length:\s*(\d+)/i.exec(data.slice(0, end));
      return length !== null && Buffer.byteLength(data.slice(end + 4)) >= Number(length[1]);
    };
    socket.on('connect', () => {
      const lines = [`${method} ${target} HTTP/1.1`, 'Host: half', 'Connection: keep-alive'];
      if (partialBody)
        lines.push('Content-Type: application/octet-stream', 'Content-Length: 1048576');
      socket.write(`${lines.join('\r\n')}\r\n\r\n${partialBody ? 'x'.repeat(1024) : ''}`);
    });
    socket.on('data', (chunk) => {
      data += chunk;
      if (answered()) {
        clearTimeout(timer);
        timer = setTimeout(() => finish(false), 300);
      }
    });
    socket.on('end', () => finish(true));
    socket.on('close', () => finish(true));
    socket.on('error', (err) => (settled ? undefined : reject(err)));
  });
}

/** The framework-error log lines among a sink's lines. */
function frameworkLines(log) {
  return log.lines.filter((line) => line.parsed.msg === FRAMEWORK_ERROR_LOG_MESSAGE);
}

test('an undecodable target on /peer, /app, /admin or no route: a fixed 400, nothing echoed, the connection closed, no hook', async () => {
  const { app, port, log, hooked, counts } = await half();
  try {
    const cases = [];
    for (const bad of UNDECODABLE) {
      cases.push({
        target: `/peer/units/${bad}`,
        body: { error: 'Not a path on the peer surface' },
      });
      cases.push({ target: `/app/units/${bad}`, body: { error: 'Bad request' } });
      cases.push({ target: `/admin/units/${bad}`, body: { error: 'Bad request' } });
      cases.push({ target: `/nothing/${bad}`, body: { error: 'Bad request' } });
      // Only /peer, /peer/… and /peer?… get the peer surface's words.
      cases.push({ target: `/peers/units/${bad}`, body: { error: 'Bad request' } });
      cases.push({ target: `/${bad}/units`, body: { error: 'Bad request' } });
    }
    for (const { target, body } of cases) {
      for (const partialBody of [false, true]) {
        const before = log.lines.length;
        const res = await rawRequest(port, {
          method: partialBody ? 'POST' : 'GET',
          target,
          partialBody,
        });
        const label = `${target} (${partialBody ? 'with a body' : 'no body'})`;
        assert.equal(res.status, 400, label);
        assert.deepEqual(JSON.parse(res.body), body, label);
        assert.ok(!res.body.includes(target), `${label}: the target is echoed`);
        assert.ok(!res.body.includes('%'), `${label}: part of the target is echoed`);
        assert.ok(!res.body.includes('FST_'), `${label}: Fastify's code is shown`);
        assert.equal(res.headers['connection'], 'close', label);
        assert.equal(res.headers['x-content-type-options'], 'nosniff', label);
        assert.match(res.headers['content-type'], /^application\/json/, label);
        assert.equal(res.closed, true, `${label}: the connection stays open`);

        const lines = log.lines.slice(before);
        const ours = lines.filter((line) => line.parsed.msg === FRAMEWORK_ERROR_LOG_MESSAGE);
        assert.equal(ours.length, 1, `${label}: one log line`);
        const fields = ours[0].parsed;
        assert.equal(fields.level, 40, `${label}: logged at warn`);
        assert.equal(fields.method, partialBody ? 'POST' : 'GET', label);
        assert.equal(fields.statusCode, 400, label);
        assert.equal(fields.code, 'FST_ERR_BAD_URL', label);
        assert.equal(fields.targetLength, target.length, label);
      }
    }
    assert.deepEqual(hooked, [], 'no hook ran for an undecodable target');
    assert.equal(counts.verify, 0, 'no caller was verified');
    for (const line of log.lines) {
      for (const { target } of cases) {
        assert.ok(!line.raw.includes(target), `a log line holds ${target}: ${line.raw}`);
      }
      assert.ok(!line.raw.includes('units/%'), `a log line holds a target: ${line.raw}`);
    }
  } finally {
    await app.close();
  }
});

test('the same instance without the handler: Fastify echoes the target (what the handler replaces)', async () => {
  const app = Fastify({ logger: false });
  app.get('/app/units/:unitId', async () => 'route');
  await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    const res = await rawRequest(app.server.address().port, { target: '/app/units/%zz' });
    assert.equal(res.status, 400);
    assert.ok(res.body.includes('/app/units/%zz'), 'Fastify itself echoes the target');
  } finally {
    await app.close();
  }
});

test('an over-long parameter: a fixed 400 on /app and /admin with no hook run; the guard refuses it on /peer; with or without the surface', async () => {
  const long = 'a'.repeat(150);
  // Fastify's default maxParamLength (100), and the same set explicitly.
  for (const routerOptions of [undefined, { maxParamLength: 100 }]) {
    for (const surface of [true, false]) {
      const { app, port, log, hooked, counts } = await half({ surface, routerOptions });
      const label = (target) =>
        `${target.slice(0, 20)}… (peer surface: ${surface}, routerOptions: ${JSON.stringify(routerOptions)})`;
      try {
        if (surface) {
          // The peer surface's /peer/* catch-all takes it, after the guard.
          const target = `/peer/units/${long}`;
          const peer = await rawRequest(port, { target });
          assert.equal(peer.status, 400, label(target));
          assert.deepEqual(JSON.parse(peer.body), { error: 'Not a path on the peer surface' });
          assert.ok(!peer.body.includes(long), label(target));
          assert.equal(counts.verify, 0, 'the guard refused it before any verification');
          // The guard answered, after the router: no framework error.
          assert.deepEqual(frameworkLines(log), [], `${label(target)}: a framework error`);
        }
        for (const prefix of ['/app/units', '/admin/units']) {
          const target = `${prefix}/${long}`;
          const before = log.lines.length;
          for (const partialBody of [false, true]) {
            const res = await rawRequest(port, {
              method: partialBody ? 'POST' : 'GET',
              target,
              partialBody,
            });
            // POST has no route here: a parameter route only matches GET,
            // so the not-found handler answers it, after the hooks.
            if (partialBody) {
              assert.equal(res.status, 404, label(target));
              continue;
            }
            assert.equal(res.status, 400, label(target));
            assert.deepEqual(JSON.parse(res.body), { error: 'Bad request' }, label(target));
            assert.ok(!res.body.includes(long), `${label(target)}: the parameter is echoed`);
            assert.ok(!res.body.includes('FST_'), label(target));
            assert.equal(res.headers['connection'], 'close', label(target));
            assert.equal(res.headers['x-content-type-options'], 'nosniff', label(target));
            assert.equal(res.closed, true, label(target));
          }
          const ours = log.lines
            .slice(before)
            .filter((line) => line.parsed.msg === FRAMEWORK_ERROR_LOG_MESSAGE);
          assert.equal(ours.length, 1, `${label(target)}: one log line`);
          assert.equal(ours[0].parsed.code, 'FST_ERR_MAX_PARAM_LENGTH');
          assert.equal(ours[0].parsed.statusCode, 400);
          assert.equal(ours[0].parsed.method, 'GET');
          assert.equal(ours[0].parsed.targetLength, target.length);
          assert.ok(!hooked.includes(`GET ${target}`), `${label(target)}: a hook ran`);
          assert.ok(
            hooked.includes(`POST ${target}`),
            `${label(target)}: the POST reached the hooks`,
          );
        }
        for (const line of log.lines) {
          assert.ok(!line.raw.includes(long), `a log line holds the parameter: ${line.raw}`);
        }
      } finally {
        await app.close();
      }
    }
  }
});

test('without the handler, this Fastify answers an over-long parameter 414 itself, echoing it (what the handler replaces)', async () => {
  const app = Fastify({ logger: false, routerOptions: { maxParamLength: 100 } });
  const hooked = [];
  app.addHook('onRequest', async (request) => {
    hooked.push(request.url);
  });
  app.get('/app/units/:unitId', async () => 'route');
  await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    const long = 'a'.repeat(101);
    const res = await rawRequest(app.server.address().port, { target: `/app/units/${long}` });
    assert.equal(res.status, 414);
    assert.ok(res.body.includes(long), 'Fastify itself echoes the parameter');
    assert.match(res.body, /FST_ERR_MAX_PARAM_LENGTH/);
    assert.deepEqual(hooked, [], 'no hook ran');
  } finally {
    await app.close();
  }
});

test('a failed asynchronous constraint: a fixed 500, logged without the target', async () => {
  const log = logSink();
  const app = Fastify({
    frameworkErrors: agentHalfFrameworkErrors,
    logController: new LogController({ disableRequestLogging: true }),
    logger: { level: 'info', stream: log.stream },
    constraints: {
      tenant: {
        name: 'tenant',
        storage() {
          const handlers = new Map();
          return {
            get: (value) => handlers.get(value) ?? null,
            set: (value, store) => handlers.set(value, store),
          };
        },
        deriveConstraint(_req, _ctx, done) {
          done(new Error('secret detail of the constraint'));
        },
        validate() {},
        mustMatchWhenDerived: true,
      },
    },
  });
  app.get('/app/units/:unitId', { constraints: { tenant: 'a' } }, async () => 'route');
  await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    const target = '/app/units/7';
    const res = await rawRequest(app.server.address().port, { target });
    assert.equal(res.status, 500);
    assert.deepEqual(JSON.parse(res.body), { error: 'Internal server error' });
    assert.equal(res.closed, true);
    assert.equal(res.headers['connection'], 'close');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    const ours = frameworkLines(log);
    assert.equal(ours.length, 1);
    assert.equal(ours[0].parsed.code, 'FST_ERR_ASYNC_CONSTRAINT');
    assert.equal(ours[0].parsed.statusCode, 500);
    assert.equal(ours[0].parsed.targetLength, target.length);
    for (const line of log.lines) assert.ok(!line.raw.includes(target), line.raw);
  } finally {
    await app.close();
  }
});

test('peerRouterMismatch accepts agentHalfFrameworkErrors itself and refuses a copy or a wrapper', async () => {
  const { verifier } = countingVerifier();

  const app = Fastify({ frameworkErrors: agentHalfFrameworkErrors, logger: false });
  assert.equal(peerRouterMismatch(app), null);
  await app.register(peerSurface({ verifier })).ready();
  await app.close();

  const copies = {
    // Same source, another function: cannot be told apart by what it does.
    copy: new Function(`return (${String(agentHalfFrameworkErrors)})`)(),
    wrapper: (error, request, reply) => agentHalfFrameworkErrors(error, request, reply),
    bound: agentHalfFrameworkErrors.bind(null),
  };
  for (const [name, frameworkErrors] of Object.entries(copies)) {
    assert.notEqual(frameworkErrors, agentHalfFrameworkErrors, name);
    const other = Fastify({ frameworkErrors, logger: false });
    assert.match(
      peerRouterMismatch(other) ?? '',
      /frameworkErrors other than agentHalfFrameworkErrors/,
      name,
    );
    await assert.rejects(
      other.register(peerSurface({ verifier })).ready(),
      /frameworkErrors/,
      name,
    );
    await other.close().catch(() => {});
  }
});

test("with Fastify's request logging left on, its own line holds the URL; Lamaste's never does", async () => {
  const log = logSink();
  const app = Fastify({
    frameworkErrors: agentHalfFrameworkErrors,
    logger: { level: 'info', stream: log.stream },
  });
  app.get('/app/units/:unitId', async () => 'route');
  await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    const target = '/app/units/%zzSECRET?q=SECRET2';
    const res = await rawRequest(app.server.address().port, { target });
    assert.equal(res.status, 400);
    assert.ok(!res.body.includes('SECRET'));
    const ours = frameworkLines(log);
    assert.equal(ours.length, 1);
    assert.ok(!ours[0].raw.includes('SECRET'), ours[0].raw);
    // What the docs tell an agent half to turn off: Fastify's line, written
    // before the handler is called, names the URL with its query.
    const incoming = log.lines.filter((line) => line.parsed.msg === 'incoming request');
    assert.equal(incoming.length, 1);
    assert.ok(incoming[0].raw.includes('SECRET2'), incoming[0].raw);
  } finally {
    await app.close();
  }
});

test("the documented form: no line of Fastify's for a refused target, and no deprecation", async () => {
  const warnings = [];
  const onWarning = (warning) => warnings.push(warning);
  process.on('warning', onWarning);
  const { app, log } = await half();
  try {
    const res = await rawRequest(app.server.address().port, {
      target: '/app/units/%zzSECRET?q=SECRET2',
    });
    assert.equal(res.status, 400);
    assert.deepEqual(
      log.lines.filter((line) => /incoming request|request completed/.test(line.parsed.msg)),
      [],
    );
    assert.ok(log.lines.every((line) => !line.raw.includes('SECRET')));
  } finally {
    await app.close();
    process.off('warning', onWarning);
  }
  assert.deepEqual(
    warnings.filter((w) => w.name === 'FastifyDeprecation').map((w) => w.code),
    [],
  );
});

test('the deprecated top-level disableRequestLogging still turns the line off until Fastify 6', async () => {
  // Fastify 5.12 deprecated it (FSTDEP023) for logController; a half that
  // still passes it keeps the line out of its log and gets the warning.
  const warnings = [];
  const onWarning = (warning) => warnings.push(warning);
  process.on('warning', onWarning);
  const log = logSink();
  const app = Fastify({
    frameworkErrors: agentHalfFrameworkErrors,
    disableRequestLogging: true,
    logger: { level: 'info', stream: log.stream },
  });
  app.get('/app/units/:unitId', async () => ({ ok: true }));
  await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    const res = await rawRequest(app.server.address().port, {
      target: '/app/units/%zzSECRET?q=SECRET2',
    });
    assert.equal(res.status, 400);
    assert.equal(frameworkLines(log).length, 1);
    assert.ok(log.lines.every((line) => !line.raw.includes('SECRET')));
    assert.deepEqual(
      log.lines.filter((line) => line.parsed.msg === 'incoming request'),
      [],
    );
  } finally {
    await app.close();
    process.off('warning', onWarning);
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(
    warnings.some((w) => w.name === 'FastifyDeprecation' && w.code === 'FSTDEP023'),
    'Fastify warns about the deprecated option',
  );
});

test('an error code it does not know: a fixed 500, nothing of the error shown', async () => {
  const log = logSink();
  const app = Fastify({
    logController: new LogController({ disableRequestLogging: true }),
    logger: { level: 'info', stream: log.stream },
  });
  // A real request and reply: how a future Fastify call site would hand one over.
  app.get('/app/units/:unitId', (request, reply) =>
    agentHalfFrameworkErrors(new Error('detail naming /app/units/7'), request, reply),
  );
  await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    const res = await rawRequest(app.server.address().port, { target: '/app/units/7' });
    assert.equal(res.status, 500);
    assert.deepEqual(JSON.parse(res.body), { error: 'Internal server error' });
    assert.equal(res.closed, true);
    const ours = frameworkLines(log);
    assert.equal(ours.length, 1);
    assert.equal(ours[0].parsed.code, 'unknown');
    assert.ok(!ours[0].raw.includes('/app/units/7'), ours[0].raw);
  } finally {
    await app.close();
  }
});

test('over HTTP/2: the same fixed answer, nosniff, and no Connection header (which HTTP/2 refuses)', async () => {
  const warnings = [];
  const onWarning = (warning) => warnings.push(String(warning));
  process.on('warning', onWarning);
  const app = Fastify({ http2: true, frameworkErrors: agentHalfFrameworkErrors, logger: false });
  app.get('/app/units/:unitId', async () => 'route');
  await app.listen({ port: 0, host: '127.0.0.1' });
  const client = http2.connect(`http://127.0.0.1:${app.server.address().port}`);
  try {
    const answer = await new Promise((resolve, reject) => {
      const stream = client.request({ ':method': 'GET', ':path': '/app/units/%zz' });
      let headers;
      let body = '';
      stream.on('response', (h) => {
        headers = h;
      });
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        body += chunk;
      });
      stream.on('end', () => resolve({ headers, body }));
      stream.on('error', reject);
    });
    assert.equal(answer.headers[':status'], 400);
    assert.deepEqual(JSON.parse(answer.body), { error: 'Bad request' });
    assert.equal(answer.headers['x-content-type-options'], 'nosniff');
    assert.equal(answer.headers['connection'], undefined);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(
      warnings.filter((w) => /connection header/i.test(w)),
      [],
      'Node warned about a Connection header',
    );
  } finally {
    process.off('warning', onWarning);
    client.close();
    await app.close();
  }
});
