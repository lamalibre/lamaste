/**
 * lamaste-agent curl-check — whether the curl on the PATH (or
 * `--curl <path>`) verifies the server inside the TLS handshake, before it
 * presents a client certificate. Probes it as every call that presents the
 * agent's certificate does (core `probeCurl`: a loopback listener whose
 * certificate curl cannot verify, over TLS 1.2 and 1.3), never from a kept
 * verdict. Exits 1 when the agent would refuse that curl. Its working
 * directory is made in the agent's state directory, as the agent's calls do.
 */

import chalk from 'chalk';
import { probeCurl } from '@lamalibre/lamaste';
import { LAMASTE_DIR } from '@lamalibre/lamaste/agent';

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
  // In the agent's state directory, as the agent's own calls probe.
  const result = await probeCurl(curl, { workDir: LAMASTE_DIR });
  const ok = result.problem === null;
  if (json) {
    console.log(
      JSON.stringify({
        ok,
        curl: result.curlPath,
        version: result.version.split('\n', 1)[0] ?? '',
        problem: result.problem,
        refusal: result.refusal,
        outcomes: result.outcomes,
        libraries: result.libraries,
      }),
    );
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
        ? chalk.green('Verifies the server inside the TLS handshake: the agent uses it.')
        : chalk.red(result.refusal ?? 'Refused.'),
    );
  }
  if (!ok) process.exitCode = 1;
}
