/**
 * lamaste-server tls-check (alias: curl-check) — how the CLI's calls with the
 * admin certificate would verify the panel, without making one (core
 * `checkTlsTransports`):
 *
 * - the lamaste-tls helper, located afresh: verified (its install path, the
 *   private copy that runs, its digest and version), absent or refused, and
 *   on Linux how much of its sandbox (Landlock) the kernel applies. The CLI
 *   runs as root, so its cache is root's and every directory above it must
 *   be root's;
 * - the curl on the PATH (or `--curl <path>`), probed afresh, never from a
 *   kept verdict (core `probeCurl`);
 * - which transport a call with the admin P12 would take.
 *
 * Exits 1 when that call would be refused. The probe runs in a private
 * directory of its own, as each panel call's does.
 */

import chalk from 'chalk';
import { checkTlsTransports } from '@lamalibre/lamaste';
import { withRequestDir } from '../panel-api.js';

/** @param {import('@lamalibre/lamaste').TlsTransportDecision} decision */
function describeDecision(decision) {
  if (decision.transport === 'helper') return chalk.green('the lamaste-tls helper');
  if (decision.transport === 'none') return chalk.red(`refused: ${decision.detail}`);
  return chalk.yellow(`the probed curl (helper absent:${decision.why.reason})`);
}

/**
 * @param {string[]} args
 * @param {{ json: boolean }} options
 * @param {{ check?: typeof checkTlsTransports }} [deps]
 */
export async function runTlsCheck(args, { json }, deps = {}) {
  const at = args.indexOf('--curl');
  // The curl on the PATH unless one is named: calls always use the one on the PATH.
  const curl = at === -1 ? undefined : args[at + 1];
  if (at !== -1 && !curl) {
    console.error('\n  Error: --curl requires a path.\n');
    process.exit(1);
  }
  const report = await withRequestDir((workDir) =>
    (deps.check ?? checkTlsTransports)({ workDir, ...(curl !== undefined ? { curl } : {}) }),
  );
  const ok = report.p12.transport !== 'none';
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
        p12: report.p12,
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
    console.log(chalk.bold('Calls that present the admin certificate'));
    console.log(`  P12:      ${describeDecision(report.p12)}`);
  }
  if (!ok) process.exitCode = 1;
}
