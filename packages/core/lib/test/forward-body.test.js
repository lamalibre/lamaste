/**
 * The forwarder and a request body it cannot finish, over HTTP/2 as the
 * peer gateway serves: a client that stalls (408), a body over the limit
 * (413) and an agent half that never reads (504) — the client's stream
 * closed after the relay's answer, its session still carrying requests —
 * and an agent half that reads slowly (200). That progress rather than
 * 'drain' keeps the slow half waiting is pinned in upload-progress.test.js:
 * over loopback the two come together.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import http2 from 'node:http2';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createCallerAssertionVerifier, responderHeaderFor } from '../dist/agent/index.js';
import { forwardRequest } from '../dist/server/index.js';

const HEADERS_MS = 300;
/**
 * The slow reader's relay waits longer: the connection takes data in bursts
 * (macOS's loopback opens its window a few hundred KiB at a time), so the
 * window must be long enough for the half to free one.
 */
const SLOW_HEADERS_MS = 1_500;
const IDLE_MS = 600;
const MIB = 1024 * 1024;

let half;
let halfPort;
let relay;
let relayUrl;
let slowRelay;
let slowRelayUrl;
let smallRelay;
let smallRelayUrl;
/** The small relay's body limit. */
const SMALL_LIMIT = MIB;
let dir;
const PLUGIN = 'fx';
const SECRET = 'a'.repeat(64);

function listen(server) {
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve(server.address().port)),
  );
}

before(async () => {
  // The agent half: echo reads everything, deaf reads nothing, sip reads
  // a chunk at a time with a pause after each.
  dir = await mkdtemp(path.join(tmpdir(), 'forward-body-'));
  const configPath = path.join(dir, 'half.json');
  await writeFile(
    configPath,
    JSON.stringify({
      plugin: PLUGIN,
      port: 0,
      secret: SECRET,
      issuedAt: '2026-12-01T00:00:00.000Z',
      fetchedAt: '2026-12-01T00:00:01.000Z',
      acknowledged: true,
    }),
    { mode: 0o600 },
  );
  const verifier = createCallerAssertionVerifier({ configPath, plugin: PLUGIN });
  half = http.createServer(async (req, res) => {
    let verified;
    try {
      verified = await verifier.verify(req.headers, req.method, req.url);
    } catch (err) {
      res.writeHead(500);
      res.end(err.message);
      return;
    }
    const answer = (bytes) => {
      if (!verified.ok) {
        res.writeHead(401);
        res.end(verified.reason);
        return;
      }
      res.writeHead(200, {
        'content-type': 'application/json',
        ...responderHeaderFor(verified, 200),
      });
      res.end(JSON.stringify({ bytes }));
    };
    let bytes = 0;
    if (req.url === '/admin/deaf') {
      req.pause();
      return;
    }
    if (req.url === '/admin/sip') {
      // Slow for the first 24 MiB — the relay's connection to it full for
      // several headers timeouts — then at full speed: what the connection
      // holds once the whole body is handed over (the kernel's buffers) is
      // read inside the time the relay then waits for the answer.
      req.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > 24 * MIB) return;
        req.pause();
        setTimeout(() => req.resume(), 5);
      });
      req.on('end', () => answer(bytes));
      return;
    }
    req.on('data', (chunk) => (bytes += chunk.length));
    req.on('end', () => answer(bytes));
  });
  halfPort = await listen(half);

  const relayWith = (headersTimeoutMs, maxBodyBytes = 64 * MIB) =>
    http2.createServer((req, res) => {
      void forwardRequest(
        { method: req.method, headers: req.headers, body: req },
        res,
        { plugin: PLUGIN, port: halfPort, secret: SECRET, maxBodyBytes },
        { type: 'admin' },
        req.url,
        { headersTimeoutMs, requestBodyIdleTimeoutMs: IDLE_MS },
        null,
        'peer',
      );
    });
  relay = relayWith(HEADERS_MS);
  relayUrl = `http://127.0.0.1:${await listen(relay)}`;
  slowRelay = relayWith(SLOW_HEADERS_MS);
  slowRelayUrl = `http://127.0.0.1:${await listen(slowRelay)}`;
  smallRelay = relayWith(HEADERS_MS, SMALL_LIMIT);
  smallRelayUrl = `http://127.0.0.1:${await listen(smallRelay)}`;
});

after(async () => {
  relay.close();
  slowRelay.close();
  smallRelay.close();
  half.closeAllConnections();
  half.close();
  await rm(dir, { recursive: true, force: true });
});

/**
 * One request on `session`: `send(stream)` writes the body. Resolves with
 * the status, the body, and whether the relay closed the stream with
 * NO_ERROR within `closeWithinMs` of the answer (`closed`: the RST_STREAM
 * arrived — Node keeps a client stream with unsent writes undestroyed until
 * its owner destroys it, so the 'close' event is not the relay's to give).
 */
function call(session, path, send, closeWithinMs = 2_000) {
  return new Promise((resolve, reject) => {
    const stream = session.request({ ':method': 'POST', ':path': path });
    let status = 0;
    let body = '';
    let ended = false;
    let closed = false;
    stream.on('response', (headers) => (status = headers[':status']));
    stream.on('data', (chunk) => (body += chunk));
    stream.on('error', () => {});
    stream.on('close', () => (closed = true));
    const relayClosed = () => closed || (stream.closed && stream.rstCode === 0);
    stream.on('end', () => {
      ended = true;
      const until = Date.now() + closeWithinMs;
      const wait = () => {
        if (relayClosed() || Date.now() > until) {
          const result = { status, body, closed: relayClosed() };
          if (!stream.destroyed) stream.destroy();
          resolve(result);
          return;
        }
        setTimeout(wait, 10);
      };
      wait();
    });
    send(stream).catch(reject);
    setTimeout(() => {
      if (!ended) reject(new Error(`no answer on ${path} (status ${status})`));
    }, 20_000).unref();
  });
}

/** Write `total` bytes as fast as the stream takes them, unless it closes. */
async function pour(stream, total, chunkSize = 256 * 1024) {
  for (let sent = 0; sent < total && !stream.closed && !stream.destroyed; sent += chunkSize) {
    if (!stream.write(Buffer.alloc(chunkSize, 'b'))) {
      await new Promise((r) => {
        stream.once('drain', r);
        stream.once('close', r);
      });
    }
  }
  if (!stream.closed && !stream.destroyed) stream.end();
}

/**
 * Write until the stream closes, and never end it: a client still sending
 * when it is answered, so only the relay can close its stream. Stops after
 * `cap` bytes (left unended) so a relay that never answers fails the test
 * on its timeout, not the machine's memory.
 */
async function pourUntilClosed(stream, cap = 256 * MIB, chunkSize = 256 * 1024) {
  for (let sent = 0; sent < cap && !stream.closed && !stream.destroyed; sent += chunkSize) {
    if (!stream.write(Buffer.alloc(chunkSize, 'c'))) {
      await new Promise((r) => {
        stream.once('drain', r);
        stream.once('close', r);
      });
    }
  }
}

/** A plain request on the same session: it goes through. */
async function stillCarries(session) {
  const next = await call(session, '/admin/echo', async (stream) => {
    stream.end(Buffer.alloc(1024, 'n'));
  });
  assert.equal(next.status, 200, next.body);
  assert.equal(JSON.parse(next.body).bytes, 1024);
}

test('HTTP/2: a stalled body is answered 408, its stream closed, and the session carries the next request', async () => {
  const session = http2.connect(relayUrl);
  try {
    const stalled = await call(session, '/admin/echo', async (stream) => {
      // One KiB, then silence past the idle timeout; the body never ends.
      stream.write(Buffer.alloc(1024, 'x'));
    });
    assert.equal(stalled.status, 408, stalled.body);
    assert.match(stalled.body, /stalled/);
    assert.equal(stalled.closed, true, 'the stream is closed after the answer');
    await stillCarries(session);
  } finally {
    session.close();
  }
});

test('HTTP/2: a body over the limit, still being sent, is answered 413, its stream closed, and the session carries the next request', async () => {
  const session = http2.connect(smallRelayUrl);
  try {
    // No declared length: the forwarder counts what streams through and
    // stops at the limit, while the client is still sending — it never
    // ends the body, so the stream closes only if the relay closes it.
    const large = await call(session, '/admin/echo', (stream) => pourUntilClosed(stream));
    assert.equal(large.status, 413, large.body);
    assert.match(large.body, /body limit/);
    assert.equal(large.closed, true, 'the stream is closed after the answer');
    await stillCarries(session);
  } finally {
    session.close();
  }
});

test('HTTP/2: a half that never reads is answered 504, the stream closed, and the session carries the next request', async () => {
  const session = http2.connect(relayUrl);
  try {
    // The client is still sending when answered: only the relay can close
    // its stream.
    const deaf = await call(session, '/admin/deaf', (stream) => pourUntilClosed(stream));
    assert.equal(deaf.status, 504, deaf.body);
    assert.match(deaf.body, /did not read/);
    assert.equal(deaf.closed, true, 'the stream is closed after the answer');
    await stillCarries(session);
  } finally {
    session.close();
  }
});

test('a half that reads slowly is not cut off: every byte, 200', async () => {
  const session = http2.connect(slowRelayUrl);
  try {
    const started = Date.now();
    const sip = await call(session, '/admin/sip', (stream) => pour(stream, 32 * MIB));
    const took = Date.now() - started;
    assert.equal(sip.status, 200, sip.body);
    assert.equal(JSON.parse(sip.body).bytes, 32 * MIB);
    // Long enough that the connection was full for several headers timeouts.
    assert.ok(took > 3 * SLOW_HEADERS_MS, `took ${took} ms`);
  } finally {
    session.close();
  }
});
