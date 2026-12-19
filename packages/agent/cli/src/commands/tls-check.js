/**
 * lamaste-agent tls-check (alias: curl-check) — how this machine's calls that
 * present the agent's certificate would verify the panel, without making one
 * (core `checkTlsTransports`):
 *
 * - the lamaste-tls helper, located afresh: verified (its install path, the
 *   private copy that runs, its digest and version), absent or refused, and
 *   on Linux how much of its sandbox (Landlock) the kernel applies;
 * - the curl on the PATH (or `--curl <path>`), probed afresh, never from a
 *   kept verdict (core `probeCurl`), and `/usr/bin/curl` when that is another
 *   file: a keychain identity's calls run macOS's own curl, the only one its
 *   key's access list admits;
 * - which transport a P12 identity and a keychain identity would take.
 *
 * Exits 1 when a call would be refused: for a P12 identity, and on macOS for
 * a keychain identity too. The probe's working directory is made in the
 * agent's state directory, as the agent's own calls make it.
 */

import chalk from 'chalk';
import { checkTlsTransports } from '@lamalibre/lamaste';
import { LAMASTE_DIR } from '@lamalibre/lamaste/agent';

/** @param {import('@lamalibre/lamaste').TlsTransportDecision} decision */
function describeDecision(decision) {
  if (decision.transport === 'helper') return chalk.green('the lamaste-tls helper');
  if (decision.transport === 'none') return chalk.red(`refused: ${decision.detail}`);
  const why =
    decision.why.kind === 'keychain'
      ? 'a keychain identity'
      : `helper absent:${decision.why.reason}`;
  return chalk.yellow(`the probed curl (${why})`);
}

/**
 * @param {string[]} args
 * @param {{ json: boolean }} options
 */
export async function runTlsCheck(args, { json }) {
  const at = args.indexOf('--curl');
  // The curl on the PATH unless one is named: calls always use the one on the PATH.
  const curl = at === -1 ? undefined : args[at + 1];
  if (at !== -1 && !curl) {
    console.error('\n  Error: --curl requires a path.\n');
    process.exit(1);
  }
  const report = await checkTlsTransports({
    workDir: LAMASTE_DIR,
    ...(curl !== undefined ? { curl } : {}),
  });
  const ok =
    report.p12.transport !== 'none' &&
    (process.platform !== 'darwin' || report.keychain.transport !== 'none');
  const { helper, sandbox, curl: probed } = report;
  if (json) {
    console.log(
      JSON.stringify({
        ok,
        helper,
        sandbox,
        curl: {
          path: probed.curlPath,
          version: probed.version.split('\n', 1)[0] ?? '',
          problem: probed.problem,
          refusal: probed.refusal,
          outcomes: probed.outcomes,
          libraries: probed.libraries,
        },
        // The curl a keychain identity's calls run: macOS's own, whatever the PATH says.
        keychainCurl: {
          path: report.keychainCurl.curlPath,
          problem: report.keychainCurl.problem,
          refusal: report.keychainCurl.refusal,
        },
        p12: report.p12,
        keychain: report.keychain,
      }),
    );
  } else {
    console.log(chalk.bold('lamaste-tls helper'));
    if (helper.status === 'verified') {
      console.log(`  verdict:  ${chalk.green('verified')}`);
      console.log(
        `  version:  ${helper.version} (protocol ${helper.protocol}, ${helper.platform})`,
      );
      console.log(`  install:  ${helper.installPath}`);
      console.log(`  copy:     ${helper.path}`);
      console.log(`  sha256:   ${helper.digest}`);
    } else {
      const colour = helper.status === 'refused' ? chalk.red : chalk.yellow;
      console.log(`  verdict:  ${colour(`${helper.status}:${helper.reason}`)}`);
      console.log(`  detail:   ${helper.detail}`);
      if (helper.installPath) console.log(`  install:  ${helper.installPath}`);
    }
    if (sandbox !== null) {
      console.log(
        `  sandbox:  ${typeof sandbox === 'string' ? sandbox : chalk.red(`unknown (${sandbox.error})`)}`,
      );
    }
    console.log(chalk.bold('The curl probe'));
    console.log(`  path:     ${probed.curlPath}`);
    console.log(`  version:  ${probed.version.split('\n', 1)[0] || '(unreadable)'}`);
    if (probed.libraries.length > 0) {
      console.log(`  linked:   ${probed.libraries.map((l) => l.path).join(', ')}`);
    }
    for (const o of probed.outcomes) {
      const seen = o.failure ?? (o.handshakeSeen ? 'handshake seen' : 'no handshake');
      const presented = o.certificatePresented
        ? chalk.red('client certificate presented')
        : 'nothing presented';
      console.log(
        `  ${o.kind} ${o.protocol}: ${seen}, ${presented}, curl exit ${String(o.curlExit)}`,
      );
    }
    console.log(
      `  verdict:  ${
        probed.refusal === null
          ? chalk.green('verifies the server inside the TLS handshake')
          : chalk.red(probed.refusal)
      }`,
    );
    if (report.keychainCurl !== probed) {
      console.log(chalk.bold('The keychain identity’s curl'));
      console.log(`  path:     ${report.keychainCurl.curlPath}`);
      console.log(
        `  verdict:  ${
          report.keychainCurl.refusal === null
            ? chalk.green('verifies the server inside the TLS handshake')
            : chalk.red(report.keychainCurl.refusal)
        }`,
      );
    }
    console.log(chalk.bold('Calls that present the agent certificate'));
    console.log(`  P12:      ${describeDecision(report.p12)}`);
    console.log(`  keychain: ${describeDecision(report.keychain)}`);
  }
  if (!ok) process.exitCode = 1;
}
