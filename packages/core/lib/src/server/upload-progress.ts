/**
 * How the forwarder judges an agent half that is sent a request body faster
 * than it reads it (`openUpstream` in forward-core.ts).
 *
 * While the connection to the half is full (`writableNeedDrain`), the wait
 * is the half's, never the client's, and it is bounded — by progress, not
 * by 'drain'. 'drain' comes only once everything buffered has gone; a half
 * that reads slowly may take part of it in every window and never all of
 * it, and it is still reading. Progress is what the connection has taken:
 * `bytesWritten` less what is still buffered in the socket (`bytesWritten`
 * alone also counts that). Only `timeoutMs` with none is a stall.
 *
 * Over loopback on macOS the two coincide (the receiving kernel opens its
 * window in bursts larger than what is buffered); elsewhere — a tunnel
 * client's own channel window, other kernels' window updates — the
 * connection can take less than all of it.
 *
 * Progress shows in whole socket writes: a socket counts a write as taken
 * only once all of it is, and the writes made in one tick (or queued
 * behind one in flight) go out together as one. The forwarder pipes the
 * body with backpressure, so its writes stay small; a change that buffered
 * the upstream writes into large ones would hide a slow half's progress
 * until each had all gone, and the watch would cut it off.
 */

import type { EventEmitter } from 'node:events';

/** The part of a request to the agent half the watch reads. */
export interface UploadProgressTarget extends EventEmitter {
  readonly writableNeedDrain: boolean;
  readonly socket: { readonly bytesWritten: number; readonly writableLength: number } | null;
}

export interface UploadProgressWatch {
  /** Called whenever the body moves on: arms the watch if the connection is full. */
  check(): void;
  /** The body is all sent, or the request is settled. */
  stop(): void;
}

/** What the connection has taken so far. */
export function bytesTaken(target: UploadProgressTarget): number {
  const socket = target.socket;
  return socket ? socket.bytesWritten - socket.writableLength : 0;
}

export function watchUploadProgress(
  target: UploadProgressTarget,
  timeoutMs: number,
  onStall: () => void,
): UploadProgressWatch {
  let timer: NodeJS.Timeout | undefined;
  let mark = 0;
  let stopped = false;
  const expire = (): void => {
    timer = undefined;
    if (stopped || !target.writableNeedDrain) return;
    const now = bytesTaken(target);
    if (now > mark) {
      mark = now;
      timer = setTimeout(expire, timeoutMs);
      return;
    }
    stopped = true;
    onStall();
  };
  const onDrain = (): void => {
    clearTimeout(timer);
    timer = undefined;
  };
  target.on('drain', onDrain);
  return {
    check() {
      if (stopped || timer !== undefined || !target.writableNeedDrain) return;
      mark = bytesTaken(target);
      timer = setTimeout(expire, timeoutMs);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      timer = undefined;
      target.off('drain', onDrain);
    },
  };
}
