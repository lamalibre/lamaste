/**
 * An undici `connect` function over the helper: `new Agent({ connect: helperConnector(...) })` is
 * a whole dispatcher whose every connection verifies the server inside the handshake.
 */

import { connectThroughHelper, type HelperConnectOptions, type HelperSocket } from './connect.js';

export type HelperConnectorOptions = Omit<HelperConnectOptions, 'host' | 'port'>;

/** What undici passes a custom connector (the members this one reads). */
export interface ConnectorTarget {
  hostname: string;
  protocol: string;
  port: string | number;
  servername?: string | null | undefined;
}

export type ConnectorCallback = (
  ...args: [error: null, socket: HelperSocket] | [error: Error, socket: null]
) => void;

export function helperConnector(
  options: HelperConnectorOptions,
): (target: ConnectorTarget, callback: ConnectorCallback) => void {
  return (target, callback) => {
    if (target.protocol !== 'https:') {
      callback(new TypeError(`lamaste-tls connects over https only, not ${target.protocol}`), null);
      return;
    }
    const port = target.port === '' || target.port === undefined ? 443 : Number(target.port);
    connectThroughHelper({
      ...options,
      host: target.hostname,
      port,
      serverName: options.serverName ?? (target.servername || undefined),
    }).then(
      (socket) => callback(null, socket),
      (error: Error) => callback(error, null),
    );
  };
}
