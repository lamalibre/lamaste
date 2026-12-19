/**
 * One TLS connection through the helper: spawn the verified copy, write the config frame, await
 * the status frame, then a `Duplex` over the child's stdio (tls-client-helper-design.md, "Running
 * it", "The helper's protocol" and "Failures at the process boundary").
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Duplex } from 'node:stream';

import { TlsHelperError } from './errors.js';
import {
  encodeFrame,
  frameTimeouts,
  resolveAddresses,
  unbracket,
  type FrameOptions,
} from './frame.js';
import {
  locateTlsHelper,
  type HelperUnavailable,
  type HelperVerdict,
  type VerifiedHelper,
} from './locate.js';
import { MAX_STATUS, parseStatus, type Status } from './status.js';

/** Beyond the frame's own deadlines, the time a status frame may still take. */
export const STATUS_GRACE_MS = 2_000;

/** stderr is read up to this much; the rest is discarded. */
export const MAX_STDERR = 1024;

const DIAGNOSTIC_RE = /^[a-z_]{1,32}$/;

export interface HelperConnectOptions extends Omit<
  FrameOptions,
  'addresses' | 'serverName' | 'port'
> {
  /** A name (resolved here, never by the helper) or an IP literal. */
  host: string;
  port: number;
  /** What the certificate is verified for; the host by default. */
  serverName?: string | undefined;
  /** A helper already located; `locateTlsHelper()` otherwise. */
  helper?: VerifiedHelper | undefined;
}

export interface HelperSessionInfo {
  protocol: 'TLSv1.2' | 'TLSv1.3';
  alpn: string | null;
  /** The fixed codes the helper wrote on stderr (`landlock_unavailable`). */
  diagnostics: string[];
}

/**
 * The plaintext stream of one connection. It carries the `net.Socket` members undici may call.
 * Destroying it kills the helper; the helper's exit ends or destroys it.
 */
export class HelperSocket extends Duplex {
  readonly alpnProtocol: string | false;
  readonly authorized = true;
  readonly encrypted = true;
  readonly lamasteTls: HelperSessionInfo;
  /** The helper process's id, for diagnostics. */
  readonly helperPid: number | undefined;
  private readonly child: ChildProcessWithoutNullStreams;
  private stdinFailed = false;
  private idleMs = 0;
  private idleTimer: NodeJS.Timeout | null = null;

  constructor(
    child: ChildProcessWithoutNullStreams,
    status: Extract<Status, { ok: true }>,
    diagnostics: string[],
    leftover: Buffer,
  ) {
    super({ allowHalfOpen: false });
    this.child = child;
    this.helperPid = child.pid;
    this.alpnProtocol = status.alpn ?? false;
    this.lamasteTls = { protocol: status.protocol, alpn: status.alpn, diagnostics };
    if (leftover.length > 0) this.push(leftover);
    child.stdout.on('data', (chunk: Buffer) => {
      this.touch();
      if (!this.push(chunk)) child.stdout.pause();
    });
    child.stdin.on('error', () => {
      this.stdinFailed = true;
    });
    child.on('close', (exitCode, signal) => {
      this.clearIdle();
      if (this.destroyed) return;
      if (exitCode === 0 && !this.stdinFailed) {
        this.push(null);
        return;
      }
      const code = this.stdinFailed ? 'helper_exit' : 'truncated';
      const how = signal !== null ? `signal ${signal}` : `exit ${exitCode}`;
      this.destroy(
        new TlsHelperError(
          code,
          code === 'truncated'
            ? `the connection ended without a clean TLS close (helper ${how})`
            : `the helper stopped taking data (${how})`,
          { exitCode, signal },
        ),
      );
    });
    child.stdout.resume();
  }

  override _read(): void {
    this.child.stdout.resume();
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    this.touch();
    if (this.stdinFailed) {
      callback();
      return;
    }
    this.child.stdin.write(chunk, (error) => {
      if (error) this.stdinFailed = true;
      callback();
    });
  }

  override _final(callback: (error?: Error | null) => void): void {
    if (this.stdinFailed || this.child.stdin.writableEnded) {
      callback();
      return;
    }
    this.child.stdin.end(() => callback());
  }

  override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    this.clearIdle();
    if (this.child.exitCode === null && this.child.signalCode === null) this.child.kill('SIGKILL');
    callback(error);
  }

  private clearIdle(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private touch(): void {
    if (this.idleMs === 0 || this.destroyed) return;
    this.clearIdle();
    this.idleTimer = setTimeout(() => this.emit('timeout'), this.idleMs);
    this.idleTimer.unref?.();
  }

  /** As `net.Socket#setTimeout`: emits `timeout` after `ms` without data either way. */
  setTimeout(ms: number, callback?: () => void): this {
    this.idleMs = ms;
    if (callback) this.once('timeout', callback);
    if (ms === 0) this.clearIdle();
    else this.touch();
    return this;
  }

  setNoDelay(): this {
    return this;
  }

  setKeepAlive(): this {
    return this;
  }

  ref(): this {
    this.child.ref();
    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr]) {
      (stream as unknown as { ref?: () => void }).ref?.();
    }
    return this;
  }

  unref(): this {
    this.child.unref();
    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr]) {
      (stream as unknown as { unref?: () => void }).unref?.();
    }
    return this;
  }
}

function helperFailure(status: Extract<Status, { ok: false }>): TlsHelperError {
  const detail = [status.reason, status.errno].filter(Boolean).join(', ');
  return new TlsHelperError(
    status.code,
    `lamaste-tls refused the connection: ${status.code}${detail ? ` (${detail})` : ''}`,
    { reason: status.reason, errno: status.errno },
  );
}

/** Thrown when the copy vanished before it ran: it is written again and the spawn retried. */
class CopyMissing extends Error {}

/**
 * A spawn that failed, as the verdict step 6 would have given: `ENOENT` is the copy pruned in
 * between (written again by the caller), `ENOEXEC` a binary the kernel does not run
 * (`refused:protocol`), anything else an environment that will not run it (`absent:exec`).
 */
function spawnFailure(file: string, error: unknown): Error {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === 'ENOENT') return new CopyMissing(`${file} does not exist`);
  const verdict: HelperUnavailable =
    code === 'ENOEXEC'
      ? {
          status: 'refused',
          reason: 'protocol',
          detail: `${file} is not a program this system runs`,
        }
      : {
          status: 'absent',
          reason: 'exec',
          detail: `${file} cannot be run here (${code ?? 'error'})`,
        };
  return new TlsHelperError(
    verdict.status,
    `lamaste-tls is ${verdict.status}:${verdict.reason}: ${verdict.detail}`,
    {
      reason: verdict.reason,
      errno: code,
      helper: verdict,
    },
  );
}

/**
 * Runs `file connect` with `frame` and answers the stream once the helper reports `ok`. `frame`
 * is zero-filled once written. Exported for the process-boundary tests, which pass stand-ins.
 */
export function openHelperStream(
  file: string,
  frame: Buffer,
  statusDeadlineMs: number,
): Promise<HelperSocket> {
  return new Promise((resolve, reject) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(file, ['connect'], { env: {}, cwd: '/', stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      frame.fill(0);
      reject(spawnFailure(file, error));
      return;
    }
    const diagnostics: string[] = [];
    let stderr = Buffer.alloc(0);
    let settled = false;
    let pending = Buffer.alloc(0);

    const settle = (outcome: HelperSocket | Error, kill: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdout.removeListener('data', onData);
      child.removeListener('close', onClose);
      if (outcome instanceof HelperSocket) {
        resolve(outcome);
        return;
      }
      if (kill && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      child.stdin.destroy();
      child.stdout.resume();
      reject(outcome);
    };

    const timer = setTimeout(() => {
      settle(
        new TlsHelperError(
          'helper_timeout',
          `lamaste-tls gave no status within ${statusDeadlineMs} ms`,
        ),
        true,
      );
    }, statusDeadlineMs);

    const onData = (chunk: Buffer): void => {
      pending = Buffer.concat([pending, chunk]);
      if (pending.length < 4) return;
      const length = pending.readUInt32BE(0);
      if (length > MAX_STATUS) {
        settle(
          new TlsHelperError('helper_protocol', `lamaste-tls sent a ${length}-byte status`),
          true,
        );
        return;
      }
      if (pending.length < 4 + length) return;
      const status = parseStatus(pending.subarray(4, 4 + length));
      const leftover = pending.subarray(4 + length);
      if (status === null) {
        settle(
          new TlsHelperError(
            'helper_protocol',
            'lamaste-tls sent a status this client does not know',
          ),
          true,
        );
        return;
      }
      if (!status.ok) {
        // Its verdict is given: nothing more is read from it or written to it.
        settle(helperFailure(status), true);
        return;
      }
      child.stdout.pause();
      settle(new HelperSocket(child, status, diagnostics, Buffer.from(leftover)), false);
    };

    const onClose = (exitCode: number | null, signal: NodeJS.Signals | null): void => {
      const how = signal !== null ? `signal ${signal}` : `exit ${exitCode}`;
      settle(
        new TlsHelperError('helper_exit', `lamaste-tls ended before its status (${how})`, {
          exitCode,
          signal,
        }),
        false,
      );
    };

    child.once('error', (error: NodeJS.ErrnoException) => {
      frame.fill(0);
      settle(spawnFailure(file, error), true);
    });
    child.once('spawn', () => {
      child.stdin.write(frame, () => frame.fill(0));
    });
    child.stdin.on('error', () => {
      // EPIPE: the helper exited; its status or exit says why.
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length >= MAX_STDERR) return;
      stderr = Buffer.concat([stderr, chunk]).subarray(0, MAX_STDERR);
      diagnostics.length = 0;
      for (const line of stderr.toString('latin1').split('\n')) {
        if (DIAGNOSTIC_RE.test(line)) diagnostics.push(line);
      }
    });
    child.stdout.on('data', onData);
    child.on('close', onClose);
  });
}

/**
 * A TLS connection through the helper: the server verified inside the handshake, before the
 * client certificate is sent. Throws `TlsHelperError` (`absent` / `refused` when no verified
 * helper can run here).
 */
export function connectThroughHelper(options: HelperConnectOptions): Promise<HelperSocket> {
  return connectWith(locateTlsHelper, options);
}

/** `connectThroughHelper` with the locator given (tests). */
export async function connectWith(
  locate: (options: { force?: boolean }) => Promise<HelperVerdict>,
  options: HelperConnectOptions,
): Promise<HelperSocket> {
  let helper: VerifiedHelper;
  if (options.helper !== undefined) {
    helper = options.helper;
  } else {
    const verdict = await locate({});
    if (verdict.status !== 'verified') {
      throw new TlsHelperError(
        verdict.status,
        `lamaste-tls is ${verdict.status}:${verdict.reason}: ${verdict.detail}`,
        { reason: verdict.reason, helper: verdict },
      );
    }
    helper = verdict;
  }
  const addresses = await resolveAddresses(options.host);
  const timeouts = frameTimeouts(options);
  const frameOptions: FrameOptions = {
    addresses,
    port: options.port,
    serverName: options.serverName ?? unbracket(options.host),
    trust: options.trust,
    identity: options.identity,
    alpn: options.alpn,
    timeouts,
  };
  const deadline = timeouts.connect + timeouts.handshake + STATUS_GRACE_MS;
  try {
    return await openHelperStream(helper.path, encodeFrame(frameOptions), deadline);
  } catch (error) {
    if (!(error instanceof CopyMissing)) throw error;
    if (options.helper !== undefined) {
      const verdict: HelperUnavailable = {
        status: 'absent',
        reason: 'exec',
        detail: `${helper.path} no longer exists`,
        installPath: helper.installPath,
      };
      throw new TlsHelperError('absent', `lamaste-tls is absent:exec: ${verdict.detail}`, {
        reason: 'exec',
        helper: verdict,
      });
    }
  }
  // The copy was pruned by another version's process between verification and spawn.
  const verdict = await locate({ force: true });
  if (verdict.status !== 'verified') {
    throw new TlsHelperError(
      verdict.status,
      `lamaste-tls is ${verdict.status}:${verdict.reason}: ${verdict.detail}`,
      { reason: verdict.reason, helper: verdict },
    );
  }
  return openHelperStream(verdict.path, encodeFrame(frameOptions), deadline);
}
