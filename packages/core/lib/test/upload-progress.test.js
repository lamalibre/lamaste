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

test('a real socket: what the connection took rises while it stays full', async () => {
  // The half: a raw TCP server that reads nothing until told, then 1 MiB at
  // a time. The relay: an http.request with one write in flight and far
  // more queued behind it, so it stays full (`writableNeedDrain`) while the
  // half reads — what the forwarder sees from a half that reads slowly.
  //
  // A socket counts a write as taken once all of it is, and writes made in
  // one tick (or queued behind one in flight) go out together as one, so
  // progress shows in whole writes. The forwarder's are small — it pipes
  // the client's body with backpressure, an HTTP/2 frame at a time — so it
  // sees progress long before the half has read everything buffered. Here
  // the first write is sent on its own, the second a tick later.
  //
  // How much the kernel takes before the half reads depends on the host's
  // socket buffers (Node cannot set them on a TCP socket), so the first
  // write is sized from the host: one more than the kernel takes unread,
  // found by doubling.
  const net = await import('node:net');
  const http = await import('node:http');
  const MIB = 1024 * 1024;
  let conn;
  let accepted;
  const connected = new Promise((resolve) => (accepted = resolve));
  const server = net.createServer((socket) => {
    socket.pause();
    conn = socket;
    accepted();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  /** The half reads one more bite (4 MiB), then stops again. */
  const BITE = 4 * MIB;
  const readBite = () =>
    new Promise((resolve) => {
      let read = 0;
      const onData = (chunk) => {
        read += chunk.length;
        if (read >= BITE) {
          conn.pause();
          conn.off('data', onData);
          resolve();
        }
      };
      conn.on('data', onData);
      conn.resume();
    });
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const req = http.request({
    host: '127.0.0.1',
    port: server.address().port,
    method: 'POST',
    path: '/',
    headers: { 'content-type': 'application/octet-stream' },
  });
  req.on('error', () => {});
  try {
    req.flushHeaders();
    await connected;
    await new Promise((resolve) =>
      req.socket.connecting ? req.socket.once('connect', resolve) : resolve(),
    );
    await pause(50);
    // Blocks written in one tick go out as one socket write; they are all
    // the same buffer, so a large write costs no memory.
    const block = Buffer.alloc(16 * MIB, 'a');
    const writeBlocks = (n) => {
      for (let i = 0; i < n; i += 1) req.write(block);
    };
    let before = bytesTaken(req);
    let blocks = 1;
    for (;;) {
      writeBlocks(blocks);
      await pause(200);
      if (bytesTaken(req) === before) break; // in flight: more than the kernel takes unread
      // The kernel took all of it before the half read a byte: twice as large.
      assert.ok(blocks < 32, `the kernel took ${blocks * 16} MiB unread`);
      before = bytesTaken(req);
      blocks *= 2;
    }
    // The first write in flight; queued behind it, one the kernel cannot
    // take within the bite that completes the first (more than what it
    // holds unread, plus two bites).
    writeBlocks(2 * blocks + Math.ceil((2 * BITE) / block.length));
    await pause(50);
    assert.equal(req.writableNeedDrain, true, 'the connection is full');
    assert.equal(bytesTaken(req), before, 'nothing taken while the first write is in flight');
    // The half reads until the first write has all gone.
    const size = blocks * 16 * MIB;
    let bites = 0;
    while (bytesTaken(req) === before) {
      assert.ok(bites < size / BITE + 16, 'the first write never completed');
      await readBite();
      bites += 1;
      await pause(20);
    }
    // It rose by the whole first write — and the connection is still full:
    // no 'drain', which is why the watch goes by progress.
    // (The write and its chunked-encoding framing.)
    const taken = bytesTaken(req) - before;
    assert.ok(taken >= size && taken < size + 64 * blocks, `took ${taken} of ${size}`);
    assert.equal(req.writableNeedDrain, true, 'still full after the half read');
  } finally {
    req.destroy();
    conn?.destroy();
    server.close();
  }
});
