/**
 * The forwarder's watch on an agent half it sends a request body to:
 * progress, not 'drain', keeps it waiting (N2). Real sockets on one machine
 * cannot show the difference reliably — loopback windows open in bursts that
 * empty the buffer — so the connection is a stand-in here; the slow reader
 * over real sockets is in forward-body.test.js.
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
