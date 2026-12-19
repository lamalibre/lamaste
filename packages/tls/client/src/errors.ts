/**
 * Every failure of a connection through the helper. `lamasteTlsCode` is the helper's own code
 * (`untrusted`, `pin`, …) or one of the process boundary's (`helper_timeout`, `helper_exit`,
 * `helper_protocol`, `truncated`), or `absent` / `refused` when no verified helper could run.
 */

import type { HelperUnavailable } from './locate.js';

/** The codes a status frame carries (protocol version 1). */
export const HELPER_CODES = [
  'untrusted',
  'pin',
  'name',
  'expired',
  'connect',
  'timeout',
  'identity',
  'config',
  'tls',
] as const;
export type HelperCode = (typeof HELPER_CODES)[number];

/** What happened at the process boundary rather than in the helper. */
export type BoundaryCode = 'helper_timeout' | 'helper_exit' | 'helper_protocol' | 'truncated';

export type LamasteTlsCode = HelperCode | BoundaryCode | 'absent' | 'refused';

export interface TlsHelperErrorDetails {
  reason?: string | undefined;
  errno?: string | undefined;
  exitCode?: number | null | undefined;
  signal?: NodeJS.Signals | null | undefined;
  helper?: HelperUnavailable | undefined;
}

export class TlsHelperError extends Error {
  /** A stable code for callers to match on; the helper's own code is `lamasteTlsCode`. */
  readonly code = 'ERR_LAMASTE_TLS';
  readonly lamasteTlsCode: LamasteTlsCode;
  readonly reason: string | undefined;
  readonly errno: string | undefined;
  readonly exitCode: number | null | undefined;
  readonly signal: NodeJS.Signals | null | undefined;
  /** For `absent` and `refused`: the verdict that kept the helper from running. */
  readonly helper: HelperUnavailable | undefined;

  constructor(code: LamasteTlsCode, message: string, details: TlsHelperErrorDetails = {}) {
    super(message);
    this.name = 'TlsHelperError';
    this.lamasteTlsCode = code;
    this.reason = details.reason;
    this.errno = details.errno;
    this.exitCode = details.exitCode;
    this.signal = details.signal;
    this.helper = details.helper;
  }
}
