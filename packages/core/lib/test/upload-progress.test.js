/**
 * The forwarder's watch on an agent half it sends a request body to:
 * progress, not 'drain', keeps it waiting (N2). The watch's timing is
 * tested on a stand-in connection; what it reads — `bytesTaken` rising
 * while the connection stays full, with no 'drain' — on a real socket; the
 * slow reader through the whole forwarder is in forward-body.test.js.
 */

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import { bytesTaken, watchUploadProgress } from '../dist/server/upload-progress.js';

function connection() {
  const target = new EventEmitter();
  target.writableNeedDrain = true;
  // 64 KiB buffered in the socket, none of it taken yet.
  target.socket = { bytesWritten: 65_536, writableLength: 65_536 };
  /** The half reads `n` bytes: the socket hands them over, the rest stays buffered. */
  target.take = (n) => {
    target.socket.writableLength -= n;
  };
  return target;
}

test('what the connection took: bytes written less what the socket still buffers', () => {
  const target = connection();
  assert.equal(bytesTaken(target), 0);
  target.take(4096);
  assert.equal(bytesTaken(target), 4096);
  assert.equal(bytesTaken({ socket: null }), 0);
});

test('a half that takes part of the body in every window is never cut off, though it never drains', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const target = connection();
  let stalled = false;
  const watch = watchUploadProgress(target, 1_000, () => (stalled = true));
  watch.check();
  for (let i = 0; i < 20; i += 1) {
    t.mock.timers.tick(600);
    target.take(1024);
  }
  t.mock.timers.tick(999);
  assert.equal(stalled, false);
  watch.stop();
});

test('a window in which the connection takes nothing is a stall', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const target = connection();
  let stalled = 0;
  const watch = watchUploadProgress(target, 1_000, () => (stalled += 1));
  watch.check();
  t.mock.timers.tick(500);
  target.take(1024);
  t.mock.timers.tick(500); // progress in the first window
  assert.equal(stalled, 0);
  t.mock.timers.tick(999);
  assert.equal(stalled, 0);
  t.mock.timers.tick(1); // a whole window without any
  assert.equal(stalled, 1);
  t.mock.timers.tick(10_000);
  watch.check();
  t.mock.timers.tick(10_000);
  assert.equal(stalled, 1, 'once');
});

test("'drain' ends the wait; the next full connection starts a new one", (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const target = connection();
  let stalled = false;
  const watch = watchUploadProgress(target, 1_000, () => (stalled = true));
  watch.check();
  t.mock.timers.tick(900);
  target.writableNeedDrain = false;
  target.emit('drain');
  t.mock.timers.tick(5_000);
  assert.equal(stalled, false);
  target.writableNeedDrain = true;
  watch.check();
  t.mock.timers.tick(1_000);
  assert.equal(stalled, true);
});

test('not armed while the connection has room, and never after stop', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const target = connection();
  let stalled = false;
  const watch = watchUploadProgress(target, 1_000, () => (stalled = true));
  target.writableNeedDrain = false;
  watch.check();
  t.mock.timers.tick(5_000);
  assert.equal(stalled, false);
  target.writableNeedDrain = true;
  watch.check();
  watch.stop();
  t.mock.timers.tick(5_000);
  assert.equal(stalled, false);
  assert.equal(target.listenerCount('drain'), 0);
});

test(
  'a real socket: what the connection took rises while it stays full',
  { timeout: 120_000 },
  async () => {
    // N2 on a real socket: the count of what the connection took rises while
    // the connection stays full — no 'drain' between writing and the rise.
    // That is what the forwarder's watch relies on; who made room (the
    // half's reads, or the kernel growing its buffers) does not matter.
    //
    // The half: a raw TCP server that reads only when told, a bite at a
    // time. The relay: an http.request with one block written on its own
    // and, a tick later, a long tail queued behind it. A socket counts a
    // write as taken once all of it is, and writes queued behind one in
    // flight go out together as one, so the tail can only be taken whole —
    // which empties the buffer and fires 'drain'. A rise seen before any
    // 'drain' therefore leaves part of the tail queued, and uncounted.
    //
    // How much the kernel takes unread depends on the host's buffers (Node
    // cannot set them on a TCP socket, and Linux grows them as data comes):
    // an attempt that ends in 'drain' proves nothing and is made again with
    // a tail twice as long. No timing decides the outcome.
    const net = await import('node:net');
    const http = await import('node:http');
    const MIB = 1024 * 1024;
    const BITE = 4 * MIB;
    let conn;
    let accepted;
    const connected = new Promise((resolve) => (accepted = resolve));
    const server = net.createServer((socket) => {
      socket.pause();
      conn = socket;
      accepted();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    let readTotal = 0;
    /**
     * The half reads one more bite — or what is left of what the socket was
     * handed (its `bytesWritten` counts what is still buffered), so it never
     * waits for bytes that will not come — then stops again.
     */
    const readBite = (socket) =>
      new Promise((resolve) => {
        const want = Math.min(BITE, socket.bytesWritten - readTotal);
        if (want <= 0) return resolve();
        let read = 0;
        const onData = (chunk) => {
          read += chunk.length;
          readTotal += chunk.length;
          if (read >= want) {
            conn.pause();
            conn.off('data', onData);
            resolve();
          }
        };
        conn.on('data', onData);
        conn.resume();
      });
    const tick = () => new Promise((r) => setImmediate(r));
    const req = http.request({
      host: '127.0.0.1',
      port: server.address().port,
      method: 'POST',
      path: '/',
      headers: { 'content-type': 'application/octet-stream' },
    });
    req.on('error', () => {});
    let drains = 0;
    req.on('drain', () => (drains += 1));
    // Every block is this one buffer: a long tail costs no memory.
    const block = Buffer.alloc(16 * MIB, 'a');
    try {
      req.flushHeaders();
      await connected;
      if (req.socket.connecting) await new Promise((r) => req.socket.once('connect', r));
      await tick();
      let tailBlocks = 4;
      for (let attempt = 1; ; attempt += 1) {
        assert.ok(tailBlocks <= 128, 'every attempt ended in drain, up to a 2 GiB tail');
        const drainsBefore = drains;
        const before = bytesTaken(req);
        // The first block on its own; the tail a tick later, queued behind it.
        req.write(block);
        await tick();
        for (let i = 0; i < tailBlocks; i += 1) req.write(block);
        // The half reads until the count moves, or the buffer empties.
        let rose = false;
        for (let bites = 0; bites < 1024; bites += 1) {
          if (bytesTaken(req) !== before || drains !== drainsBefore) {
            rose = bytesTaken(req) !== before;
            break;
          }
          await readBite(req.socket);
          await tick();
        }
        if (drains !== drainsBefore || !rose) {
          // Everything went at once: nothing shown. A longer tail.
          tailBlocks *= 2;
          continue;
        }
        // It rose with no 'drain', and the connection is still full. The
        // rise is whole writes (several may complete in one tick before
        // the half reads), never what is still queued: of what this
        // attempt wrote, at least one block is not counted (the
        // chunked-encoding framing is a few bytes a write).
        const taken = bytesTaken(req) - before;
        const written = (1 + tailBlocks) * block.length;
        assert.ok(taken >= block.length, `attempt ${attempt}: took ${taken}`);
        assert.ok(
          taken <= written - block.length + 64 * (1 + tailBlocks),
          `attempt ${attempt}: took ${taken} of ${written}, counting what is still queued`,
        );
        assert.equal(req.writableNeedDrain, true, 'still full');
        break;
      }
    } finally {
      req.destroy();
      conn?.destroy();
      server.close();
    }
  },
);
