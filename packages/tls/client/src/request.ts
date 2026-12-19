/**
 * `runRequest`: one HTTP request through the helper, for the CLIs' certificate-presenting calls.
 * It uses undici (an optional peer dependency, loaded only here) with `helperConnector`.
 */

import type { HelperConnectorOptions } from './connector.js';
import { helperConnector } from './connector.js';

export const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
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
  let undici: typeof import('undici');
  try {
    undici = await import('undici');
  } catch {
    throw new Error('runRequest needs undici (^7.8.0) installed beside @lamalibre/lamaste-tls');
  }
  const { url: _url, method, headers, body, timeoutMs, maxResponseBytes, ...connect } = options;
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
