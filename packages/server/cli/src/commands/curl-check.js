/**
 * lamaste-server curl-check — whether the curl on the PATH (or
 * `--curl <path>`) verifies the server inside the TLS handshake, before it
 * presents a client certificate. Probes it as `lamaste-server` does before
 * calling the panel with the admin certificate (core `probeCurl`), never
 * from a kept verdict. The cloud provisioner runs it on a new server
 * (`--json`). Exits 1 when the curl would be refused.
 */

import chalk from 'chalk';
import { probeCurl } from '@lamalibre/lamaste';
import { emit } from '../ndjson.js';

/**
 * @param {string[]} args
 * @param {{ json: boolean }} options
 */
export async function runCurlCheck(args, { json }) {
  const at = args.indexOf('--curl');
  const curl = at === -1 ? 'curl' : args[at + 1];
  if (!curl) {
    console.error('\n  Error: --curl requires a path.\n');
    process.exit(1);
  }
  const result = await probeCurl(curl);
  const ok = result.problem === null;
  if (json) {
    emit({
      ok,
      curl: result.curlPath,
      version: result.version.split('\n', 1)[0] ?? '',
      problem: result.problem,
      refusal: result.refusal,
      outcomes: result.outcomes,
      libraries: result.libraries,
    });
  } else {
    console.log(`${chalk.bold('curl:')}    ${result.curlPath}`);
    console.log(`${chalk.bold('version:')} ${result.version.split('\n', 1)[0] || '(unreadable)'}`);
    if (result.libraries.length > 0) {
      console.log(`${chalk.bold('linked:')}  ${result.libraries.map((l) => l.path).join(', ')}`);
    }
    for (const o of result.outcomes) {
      const seen = o.failure ?? (o.handshakeSeen ? 'handshake seen' : 'no handshake');
      const presented = o.certificatePresented
        ? chalk.red('client certificate presented')
        : 'nothing presented';
      console.log(
        `  ${o.kind} ${o.protocol}: ${seen}, ${presented}, curl exit ${String(o.curlExit)}`,
      );
    }
    console.log(
      ok
        ? chalk.green('Verifies the server inside the TLS handshake: lamaste-server uses it.')
        : chalk.red(result.refusal ?? 'Refused.'),
    );
  }
  if (!ok) process.exitCode = 1;
}
