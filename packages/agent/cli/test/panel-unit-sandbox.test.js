/**
 * The curl probe under the agent panel unit's own sandbox, run by systemd
 * (`systemd-run --wait --pipe`, as this user, with the unit's
 * `NoNewPrivileges=`, `ProtectSystem=`, `PrivateTmp=` and `ReadWritePaths=`
 * lines as rendered): agentd calls `assertCurlVerifiesInHandshake` with the
 * agent's data directory as its state directory, and the probe must run
 * there, and the lamaste-tls helper's private copy must stay writable
 * (core `tlsHelperCacheDir`, here under this test's home). A second run drops `PrivateTmp=yes`, so /tmp is read-only as
 * `ProtectSystem=strict` leaves it, and adds `ProtectHome=read-only`, so
 * that only the unit's `ReadWritePaths=` are writable (strict alone leaves
 * /home, /root and /run/user writable — the unit sets no `ProtectHome=`,
 * because npm's cache is in the home directory): the probe must need
 * nothing else. A third gives the probe a state directory outside those
 * paths: refused, naming the environment.
 *
 * The curl is a stand-in (Node) that verifies the server in the handshake
 * and presents its certificate only to a server it verified: what is
 * tested is where the probe writes, not this machine's curl (CI's
 * ubuntu-latest has a curl the probe refuses; core's own tests and the
 * client-tls jobs judge real curls).
 *
 * Needs Linux with systemd as PID 1, `systemd-run`, and root or
 * passwordless sudo (CI's ubuntu runners); skipped otherwise, saying why — except
 * where `LAMASTE_REQUIRE_UNIT_SANDBOX_TEST=1` (CI's test job): there a
 * missing condition fails the test, so the check cannot quietly stop
 * running.
 *
 * A last case runs the helper's own locator (`locateTlsHelper`) inside the
 * unit, with `.lamalibre` and `lamaste` left 0775 as an older Lamaste under
 * umask 002 made them: with the parents read-only it cannot repair them and
 * answers `absent:cache`; after `ensurePanelUnitPaths` (what `lamaste-agent`
 * runs before writing the unit) it verifies and runs its copy. It needs the
 * helper's binary in its platform package (CI's tls-helper jobs on Linux);
 * skipped otherwise — except where `LAMASTE_REQUIRE_UNIT_SANDBOX_HELPER=1`,
 * where a missing binary fails it.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const LABEL = 'sandbox';

function whyNot() {
  if (process.platform !== 'linux') return 'Linux only';
  if (!existsSync('/run/systemd/system')) return 'systemd is not PID 1';
  if (!existsSync('/usr/bin/systemd-run')) return 'no systemd-run';
  const root = typeof process.getuid === 'function' && process.getuid() === 0;
  if (!root && spawnSync('sudo', ['-n', 'true']).status !== 0)
    return 'needs root or passwordless sudo';
  return null;
}
const required = process.env['LAMASTE_REQUIRE_UNIT_SANDBOX_TEST'] === '1';
const missing = whyNot();
const skip = required ? false : (missing ?? false);

let work;
let home;
let sandbox;
let agent;
let script;
let curl;
let service;
let helperDir;
let locateScript;
/** Why the helper case cannot run here, or null. */
let helperMissing = null;
const helperRequired = process.env['LAMASTE_REQUIRE_UNIT_SANDBOX_HELPER'] === '1';

before(async () => {
  if (missing && required) throw new Error(`the unit sandbox test cannot run here: ${missing}`);
  if (skip) return;
  // Not under /tmp: the unit's PrivateTmp=yes would hide it.
  work = await mkdtemp(path.join(os.homedir(), '.lamaste-unit-sandbox-'));
  await chmod(work, 0o755);
  home = path.join(work, 'home');
  process.env.HOME = home;
  process.env.LAMALIBRE_LAMASTE_AGENTD_PATH = process.execPath;
  agent = await import('@lamalibre/lamaste/agent');
  service = await import('../src/lib/panel-service.js');
  // The helper's directory under this test's home, not the account's own.
  helperDir = agent.tlsHelperCacheDir(home);
  const unit = await service.generatePanelServiceConfig(LABEL, 9393, { tlsHelperHome: home });
  sandbox = unit
    .split('\n')
    .filter((l) =>
      /^(NoNewPrivileges|Protect\w+|Private\w+|ReadWritePaths|ReadOnlyPaths)=/.test(l),
    );
  assert.ok(sandbox.includes('ProtectSystem=strict'), unit);
  await mkdir(agent.agentLogsDir(LABEL), { recursive: true, mode: 0o700 });
  await mkdir(agent.agentDataDir(LABEL), { recursive: true, mode: 0o700 });
  await mkdir(helperDir, { recursive: true, mode: 0o700 });

  curl = path.join(work, 'bin', 'curl');
  await mkdir(path.dirname(curl), { mode: 0o755 });
  await writeFile(curl, standInCurl(), { mode: 0o755 });

  const core = import.meta.resolve('@lamalibre/lamaste');
  script = path.join(work, 'probe.mjs');
  await writeFile(
    script,
    `import { readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { assertCurlVerifiesInHandshake } from ${JSON.stringify(core)};
const curlPath = process.argv[2];
const stateDir = process.argv[3];
const helperDir = process.argv[4];
const out = {};
try {
  writeFileSync(helperDir + '/.sandbox-' + process.pid, '');
  unlinkSync(helperDir + '/.sandbox-' + process.pid);
  out.helperWritable = true;
} catch (err) {
  out.helperWritable = false;
  out.helperError = err.code;
}
try {
  writeFileSync('/tmp/lamaste-sandbox-' + process.pid, '');
  unlinkSync('/tmp/lamaste-sandbox-' + process.pid);
  out.tmpWritable = true;
} catch (err) {
  out.tmpWritable = false;
  out.tmpError = err.code;
}
try {
  await assertCurlVerifiesInHandshake(curlPath, { stateDir });
  out.ok = true;
} catch (err) {
  out.ok = false;
  out.error = err.message;
}
try {
  out.entries = readdirSync(stateDir).sort();
} catch (err) {
  out.entries = err.code;
}
console.log(JSON.stringify(out));
`,
  );

  // The helper's locator, as agentd runs it: this test's home, every step re-run.
  const tlsClient = import.meta.resolve('@lamalibre/lamaste-tls');
  locateScript = path.join(work, 'locate.mjs');
  await writeFile(
    locateScript,
    `import { locateTlsHelper } from ${JSON.stringify(tlsClient)};
const verdict = await locateTlsHelper({ home: process.argv[2], force: true });
console.log(JSON.stringify(verdict));
`,
  );
  // Is there a helper to locate at all? Asked under another home, so this
  // home's chain stays as the case sets it.
  const probeHome = path.join(work, 'probe-home');
  await mkdir(probeHome, { mode: 0o700 });
  const { locateTlsHelper } = await import('@lamalibre/lamaste-tls');
  const found = await locateTlsHelper({ home: probeHome, force: true });
  if (found.status !== 'verified')
    helperMissing = `no verified helper here (${found.status}:${found.reason}: ${found.detail})`;
});

/**
 * A curl that verifies the server first and presents its certificate only
 * to a server it verified (core's tests' `strict` stand-in): `-V` answers
 * a version; a run without `--cacert` (the probe reading its shared
 * objects, Linux) connects and waits to be stopped.
 */
function standInCurl() {
  return `#!${process.execPath}
const fs = require('node:fs');
const tls = require('node:tls');
const args = process.argv.slice(2);
if (args[0] === '-V') { console.log('curl 8.5.0 (x) libcurl/8.5.0 OpenSSL/3.0.13'); process.exit(0); }
const url = new URL(args[args.length - 1]);
if (!args.includes('--cacert')) {
  require('node:net').connect(Number(url.port), url.hostname).on('error', () => process.exit(7));
  setTimeout(() => process.exit(28), 20000);
  return;
}
const get = (flag) => args[args.indexOf(flag) + 1];
const ca = fs.readFileSync(get('--cacert'));
const identity = { cert: fs.readFileSync(get('--cert')), key: fs.readFileSync(get('--key')) };
const connect = (options, done) => {
  const socket = tls.connect({ host: url.hostname, port: Number(url.port), ca, ...options });
  socket.on('secureConnect', () => { socket.end(); setTimeout(() => done(true), 50); });
  socket.on('error', () => done(false));
};
connect({ rejectUnauthorized: true }, (verified) => {
  if (!verified) process.exit(60);
  connect({ rejectUnauthorized: true, ...identity }, () => process.exit(0));
});
`;
}

after(async () => {
  if (work) await rm(work, { recursive: true, force: true });
});

/**
 * The unit's sandbox with /tmp read-only and nothing writable but its
 * `ReadWritePaths=`.
 */
function onlyItsWritablePaths() {
  return [...sandbox.filter((p) => !p.startsWith('PrivateTmp=')), 'ProtectHome=read-only'];
}

/** Run the probe script under `properties`, as this user, through systemd. */
function underSystemd(properties, stateDir) {
  return runUnderSystemd(properties, [script, curl, stateDir, helperDir]);
}

/** Run a Node script with `scriptArgs` under `properties`, as this user, through systemd. */
function runUnderSystemd(properties, scriptArgs) {
  const user = os.userInfo().username;
  const args = [
    '--quiet',
    '--wait',
    '--pipe',
    '--collect',
    `--uid=${user}`,
    `--setenv=HOME=${home}`,
    `--setenv=PATH=${process.env.PATH}`,
    ...properties.map((p) => `--property=${p}`),
    process.execPath,
    ...scriptArgs,
  ];
  const root = typeof process.getuid === 'function' && process.getuid() === 0;
  const run = root
    ? spawnSync('systemd-run', args, { encoding: 'utf8', timeout: 120_000 })
    : spawnSync('sudo', ['-n', 'systemd-run', ...args], { encoding: 'utf8', timeout: 120_000 });
  assert.equal(run.status, 0, `systemd-run failed: ${run.stderr}`);
  const line = run.stdout.trim().split('\n').at(-1) ?? '';
  return JSON.parse(line);
}

test(
  'the probe runs under the panel unit’s sandbox, in the agent’s data directory',
  { skip },
  async () => {
    const out = underSystemd(sandbox, agent.agentDataDir(LABEL));
    assert.equal(out.ok, true, out.error);
    assert.equal(out.tmpWritable, true, 'PrivateTmp=yes: a /tmp of its own');
    // The lamaste-tls helper makes, repairs and prunes its private copy there.
    assert.equal(out.helperWritable, true, out.helperError);
    assert.ok(out.entries.includes('curl-verdicts.json'), JSON.stringify(out.entries));
    assert.ok(!out.entries.some((n) => n.startsWith('.curl-probe-')), JSON.stringify(out.entries));
  },
);

test(
  'with /tmp read-only and only the unit’s writable paths, the probe still runs',
  { skip },
  async () => {
    await rm(path.join(agent.agentDataDir(LABEL), 'curl-verdicts.json'), { force: true });
    const out = underSystemd(onlyItsWritablePaths(), agent.agentDataDir(LABEL));
    assert.equal(out.tmpWritable, false, 'ProtectSystem=strict leaves /tmp read-only');
    assert.equal(out.tmpError, 'EROFS');
    assert.equal(out.helperWritable, true, out.helperError);
    assert.equal(out.ok, true, out.error);
    assert.ok(out.entries.includes('curl-verdicts.json'), JSON.stringify(out.entries));
    assert.ok(!out.entries.some((n) => n.startsWith('.curl-probe-')), JSON.stringify(out.entries));
  },
);

test(
  'a state directory outside the unit’s writable paths: refused, naming the environment',
  { skip },
  async () => {
    // The agent's root (~/.lamalibre/lamaste), above its data directory: not writable in the unit.
    const outside = path.join(agent.LAMASTE_DIR, 'not-writable-here');
    const out = underSystemd(onlyItsWritablePaths(), outside);
    assert.equal(out.ok, false);
    assert.match(out.error, /^Could not run the check of /);
    // A read-only parent: node's recursive mkdir reports EROFS or ENOENT.
    assert.match(out.error, /could not be made in .*: (EROFS|ENOENT)/);
    assert.match(out.error, /not a finding about curl/);
    assert.doesNotMatch(out.error, /presented a client certificate/);
  },
);

test(
  'the helper’s locator inside the unit: parents an older Lamaste left 0775 are repaired before the unit is written',
  { skip },
  async (t) => {
    // Known only once `before` has asked for a helper, so decided here.
    if (helperMissing) {
      if (helperRequired) throw new Error(`the helper case cannot run here: ${helperMissing}`);
      t.skip(helperMissing);
      return;
    }
    const lamaste = path.dirname(helperDir);
    const lamalibre = path.dirname(lamaste);
    await rm(helperDir, { recursive: true, force: true });
    await mkdir(helperDir, { recursive: true, mode: 0o700 });
    await chmod(lamalibre, 0o775);
    await chmod(lamaste, 0o775);

    // Nothing writable but the unit's paths: the locator cannot repair the parents.
    const before = runUnderSystemd(onlyItsWritablePaths(), [locateScript, home]);
    assert.equal(before.status, 'absent', JSON.stringify(before));
    assert.equal(before.reason, 'cache', JSON.stringify(before));

    await service.ensurePanelUnitPaths(LABEL, home);
    assert.equal((await stat(lamalibre)).mode & 0o777, 0o755);
    assert.equal((await stat(lamaste)).mode & 0o777, 0o755);
    assert.equal((await stat(helperDir)).mode & 0o777, 0o700);

    for (const properties of [sandbox, onlyItsWritablePaths()]) {
      const after = runUnderSystemd(properties, [locateScript, home]);
      assert.equal(after.status, 'verified', JSON.stringify(after));
      assert.equal(path.dirname(after.path), helperDir, JSON.stringify(after));
    }
  },
);
