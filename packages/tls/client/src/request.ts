/**
 * `runRequest`: one HTTP request through the helper, for the CLIs' certificate-presenting calls.
 * It uses undici (an optional peer dependency, loaded only here) with `helperConnector`.
 */

import type { HelperConnectorOptions } from './connector.js';
import { helperConnector } from './connector.js';

export const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

/**
 * undici ^7.8.0 needs Node 20.18.1 or later. The rest of this package runs from 20.4.0 (its
 * `engines`, as core's); only `runRequest` loads undici, so only it checks.
 */
export const UNDICI_NODE_FLOOR = [20, 18, 1] as const;

function nodeAtLeast(floor: readonly [number, number, number]): boolean {
  const have = process.versions.node.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const a = have[i] ?? 0;
    const b = floor[i] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}
export const DEFAULT_MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

export interface RunRequestOptions extends HelperConnectorOptions {
  url: string | URL;
  method?: string | undefined;
  headers?: Record<string, string> | undefined;
  body?: string | Uint8Array | null | undefined;
  /** For the whole request, connection included. */
  timeoutMs?: number | undefined;
  /** A longer response body fails the request. */
  maxResponseBytes?: number | undefined;
  /**
   * The undici module to use (`^7.8.0`), else the one this package resolves from its own
   * location. A caller that depends on undici itself passes its own, so npm's placement of the two
   * packages cannot leave this one without it.
   */
  undici?: typeof import('undici') | undefined;
}

export interface RunRequestResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

export async function runRequest(options: RunRequestOptions): Promise<RunRequestResponse> {
  const url = new URL(options.url);
  if (url.protocol !== 'https:')
    throw new TypeError(`runRequest needs an https URL, not ${url.protocol}`);
  if (!nodeAtLeast(UNDICI_NODE_FLOOR)) {
    throw new Error(
      `runRequest needs Node ${UNDICI_NODE_FLOOR.join('.')} or later (undici 7's own floor), not ${process.versions.node}`,
    );
  }
  let undici: typeof import('undici');
  if (options.undici !== undefined) {
    undici = options.undici;
  } else {
    try {
      undici = await import('undici');
    } catch {
      throw new Error('runRequest needs undici (^7.8.0) installed beside @lamalibre/lamaste-tls');
    }
  }
  const {
    url: _url,
    method,
    headers,
    body,
    timeoutMs,
    maxResponseBytes,
    undici: _undici,
    ...connect
  } = options;
  const limit = maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const agent = new undici.Agent({
    connect: helperConnector(connect) as unknown as import('undici').buildConnector.connector,
    connections: 1,
  });
  try {
    const response = await undici.request(url, {
      method: (method ?? 'GET') as import('undici').Dispatcher.HttpMethod,
      headers: headers ?? {},
      body: body ?? null,
      dispatcher: agent,
      signal: AbortSignal.timeout(timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS),
    });
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += (chunk as Buffer).length;
      if (size > limit) {
        response.body.destroy();
        throw new RangeError(`the response body is larger than ${limit} bytes`);
      }
      chunks.push(chunk as Buffer);
    }
    return { status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) };
  } finally {
    await agent.close().catch(() => agent.destroy());
  }
}
