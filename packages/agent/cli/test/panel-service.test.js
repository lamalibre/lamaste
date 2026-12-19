/**
 * The agent panel's systemd user unit: what it renders (its sandbox, its
 * install target) and how an installed unit from an older version is
 * brought up to it (`refreshPanelServiceUnit`) — a 4.16 unit without
 * `PrivateTmp=yes`, and a pre-4.3 unit enabled into multi-user.target,
 * which a user manager does not have — and how what a refresh still owes
 * is retried. Runs as Linux against a stand-in `systemctl` that records its
 * arguments and keeps the unit's state.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const LABEL = 'vm1';
let work;
let calls;
let service;
let agent;
let unitPath;
let unitName;
let agentd;
let unitState;
/** The helper's directory under this test's home. */
let helperDir;

async function systemctlCalls() {
  try {
    return (await readFile(calls, 'utf8')).trim().split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

before(async () => {
  work = await mkdtemp(path.join(tmpdir(), 'lamaste-panel-unit-'));
  process.env.HOME = path.join(work, 'home');
  Object.defineProperty(process, 'platform', { value: 'linux' });

  const bin = path.join(work, 'bin');
  await mkdir(bin);
  calls = path.join(work, 'systemctl-calls');
  // A stand-in that keeps the unit's state in files under `unitState`
  // (`enabled`, `active`, `invocation` — see setUnit): `is-enabled` /
  // `is-active` answer it and exit non-zero unless enabled / active, as
  // systemctl does; `show` answers the invocation; `disable` / `enable`
  // change it. PANEL_UNIT_FAIL_ONCE names a command that fails once.
  unitState = path.join(work, 'unit-state');
  await mkdir(unitState);
  await writeFile(
    path.join(bin, 'systemctl'),
    '#!/bin/sh\n' +
      `echo "$*" >> "${calls}"\n` +
      `S="${unitState}"\n` +
      'cmd="$2"\n' +
      'if [ -n "$PANEL_UNIT_FAIL_ONCE" ] && [ "$cmd" = "$PANEL_UNIT_FAIL_ONCE" ] && [ ! -e "$S/failed-$cmd" ]; then : > "$S/failed-$cmd"; echo "Failed to $cmd unit" >&2; exit 1; fi\n' +
      'case "$cmd" in\n' +
      '  is-enabled) v=$(cat "$S/enabled"); echo "$v"; [ "$v" = enabled ]; exit $?;;\n' +
      '  is-active) v=$(cat "$S/active"); echo "$v"; [ "$v" = active ]; exit $?;;\n' +
      '  show) cat "$S/invocation"; exit 0;;\n' +
      '  disable) echo disabled > "$S/enabled";;\n' +
      '  enable) echo enabled > "$S/enabled";;\n' +
      'esac\n' +
      'exit 0\n',
  );
  await chmod(path.join(bin, 'systemctl'), 0o755);
  agentd = path.join(bin, 'lamaste-agentd');
  await writeFile(agentd, '#!/bin/sh\n');
  await chmod(agentd, 0o755);
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  process.env.LAMALIBRE_LAMASTE_AGENTD_PATH = agentd;

  agent = await import('@lamalibre/lamaste/agent');
  unitPath = agent.panelSystemdUnitPath(LABEL);
  unitName = agent.panelSystemdUnitName(LABEL);
  // Every writer keeps the helper's directory under this test's home: by
  // default it is the account's own (core `tlsHelperCacheDir`, from the
  // password database, never $HOME), which a test must not touch.
  const real = await import('../src/lib/panel-service.js');
  const tlsHelperHome = process.env.HOME;
  helperDir = path.join(tlsHelperHome, '.lamalibre', 'lamaste', 'tls-helper');
  service = {
    ...real,
    generatePanelServiceConfig: (label, port, options = {}) =>
      real.generatePanelServiceConfig(label, port, { tlsHelperHome, ...options }),
    writePanelServiceConfig: (content, label, options = {}) =>
      real.writePanelServiceConfig(content, label, { tlsHelperHome, ...options }),
    refreshPanelServiceUnit: (label, deps = {}) =>
      real.refreshPanelServiceUnit(label, { tlsHelperHome, ...deps }),
    panelUnitSandbox: (label, shape = {}) =>
      real.panelUnitSandbox(label, { tlsHelperHome, ...shape }),
  };
});

after(async () => {
  await rm(work, { recursive: true, force: true });
});

/** The unit 4.16 wrote, byte for byte (its generatePanelSystemdUnit). */
function unitOf416(port = 9393, agentdPath = agentd, wantedBy = 'default.target') {
  return unitOf(port, agentdPath, wantedBy, [
    `ReadWritePaths=${agent.agentLogsDir(LABEL)} ${agent.agentDataDir(LABEL)}`,
  ]);
}

/** The unit 5.0 wrote, byte for byte: a private /tmp, no helper directory. */
function unitOf50(port = 9393, agentdPath = agentd) {
  return unitOf(port, agentdPath, 'default.target', [
    'PrivateTmp=yes',
    `ReadWritePaths=${agent.agentLogsDir(LABEL)} ${agent.agentDataDir(LABEL)}`,
  ]);
}

function unitOf(port, agentdPath, wantedBy, sandboxTail) {
  return `[Unit]
Description=Lamaste Agent Panel Server (${LABEL})
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart="${agentdPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" "--label" "${LABEL}" "--port" "${port}"
Restart=always
RestartSec=5
StandardOutput=append:${agent.panelLogFile(LABEL)}
StandardError=append:${agent.panelErrorLogFile(LABEL)}
Environment=PATH=/usr/local/bin:/usr/bin:/bin
NoNewPrivileges=true
ProtectSystem=strict
${sandboxTail.join('\n')}

[Install]
WantedBy=${wantedBy}
`;
}

async function install(content) {
  await mkdir(path.dirname(unitPath), { recursive: true });
  await writeFile(unitPath, content);
  await rm(calls, { force: true });
}

/** The stand-in unit's state; failures armed by PANEL_UNIT_FAIL_ONCE are re-armed. */
async function setUnit({ enabled = 'enabled', active = 'active', invocation = 'inv-1' } = {}) {
  await writeFile(path.join(unitState, 'enabled'), `${enabled}\n`);
  await writeFile(path.join(unitState, 'active'), `${active}\n`);
  await writeFile(path.join(unitState, 'invocation'), `${invocation}\n`);
  for (const cmd of ['disable', 'enable'])
    await rm(path.join(unitState, `failed-${cmd}`), { force: true });
}

const unitIs = async (what) => (await readFile(path.join(unitState, what), 'utf8')).trim();

/** A restart as systemd does it: a new invocation (unless `launched` only — a detached restart that failed). */
function restartRecorder({ launchedOnly = false } = {}) {
  const restarted = [];
  let n = 1;
  return {
    restarted,
    restart: async (label) => {
      restarted.push(label);
      if (!launchedOnly) {
        n += 1;
        await writeFile(path.join(unitState, 'invocation'), `inv-restarted-${n}\n`);
      }
    },
  };
}

test('a new panel unit is enabled into default.target', async () => {
  const unit = await service.generatePanelServiceConfig(LABEL, 9393);
  assert.match(unit, /^\[Install\]\nWantedBy=default\.target$/m);
  assert.doesNotMatch(unit, /multi-user\.target/);
});

test('the panel unit’s sandbox: a private /tmp, writable only its logs, the agent’s data directory and the helper’s copy', async () => {
  const unit = await service.generatePanelServiceConfig(LABEL, 9393);
  const sandbox = unit
    .split('\n')
    .filter((l) =>
      /^(NoNewPrivileges|Protect\w+|Private\w+|ReadWritePaths|ReadOnlyPaths)=/.test(l),
    );
  assert.deepEqual(sandbox, [
    'NoNewPrivileges=true',
    'ProtectSystem=strict',
    'PrivateTmp=yes',
    `ReadWritePaths=${agent.agentLogsDir(LABEL)} ${agent.agentDataDir(LABEL)} -${helperDir}`,
  ]);
  assert.equal(agent.tlsHelperCacheDir(process.env.HOME), helperDir);
  // agentd keeps its curl verdicts, and makes the curl probe's working
  // directory, in the agent's data directory (its panel-api `baseDir`).
  assert.deepEqual(service.panelUnitSandbox(LABEL), sandbox);
});

test('the invocation is read back from a unit’s ExecStart', async () => {
  const unit = await service.generatePanelServiceConfig(LABEL, 9494);
  assert.deepEqual(service.panelUnitInvocation(unit, LABEL), { agentdPath: agentd, port: 9494 });
  assert.deepEqual(
    service.panelUnitInvocation(unitOf416(9393, '/opt/with "quote"/lamaste-agentd'), LABEL),
    { agentdPath: '/opt/with "quote"/lamaste-agentd', port: 9393 },
  );
  for (const bad of [
    'ExecStart=/usr/bin/lamaste-agentd --label vm1 --port 9393',
    'ExecStart="relative/agentd" "--label" "vm1" "--port" "9393"',
    'ExecStart="/a" "--label" "other" "--port" "9393"',
    'ExecStart="/a" "--label" "vm1" "--port" "70000"',
    'ExecStart="/a" "--label" "vm1" "--port" "9393" "--extra"',
  ]) {
    assert.equal(service.panelUnitInvocation(`[Service]\n${bad}\n`, LABEL), null, bad);
  }
});

const pendingPath = () => path.join(agent.agentDataDir(LABEL), 'panel-unit-pending.json');
const strayLink = () => path.join(path.dirname(unitPath), 'multi-user.target.wants', unitName);
const readPending = async () => JSON.parse(await readFile(pendingPath(), 'utf8'));
const nothing = { rewritten: false, reenabled: false, restarted: false, pruned: [], backup: null };

test('a running, enabled 4.16 unit is rewritten, re-enabled and restarted, keeping its port and agentd', async () => {
  const oldAgentd = path.join(work, 'old', 'lamaste-agentd');
  await install(unitOf416(9494, oldAgentd));
  await setUnit();
  const { restarted, restart } = restartRecorder();
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), {
    rewritten: true,
    reenabled: true,
    restarted: true,
    pruned: [],
    backup: null,
  });
  const unit = await readFile(unitPath, 'utf8');
  assert.match(unit, /^PrivateTmp=yes$/m);
  assert.match(unit, /^ExecStart=".*\/old\/lamaste-agentd" "--label" "vm1" "--port" "9494"$/m);
  // Exactly what this version writes for that agentd and port.
  process.env.LAMALIBRE_LAMASTE_AGENTD_PATH = oldAgentd;
  await mkdir(path.dirname(oldAgentd), { recursive: true });
  await writeFile(oldAgentd, '#!/bin/sh\n', { mode: 0o755 });
  try {
    assert.equal(unit, await service.generatePanelServiceConfig(LABEL, 9494));
  } finally {
    process.env.LAMALIBRE_LAMASTE_AGENTD_PATH = agentd;
  }
  assert.deepEqual(await systemctlCalls(), [
    `--user is-enabled ${unitName}`,
    `--user is-active ${unitName}`,
    `--user show --property=InvocationID --value ${unitName}`,
    '--user daemon-reload',
    `--user enable ${unitName}`,
    `--user is-active ${unitName}`,
    `--user show --property=InvocationID --value ${unitName}`,
  ]);
  assert.deepEqual(restarted, [LABEL]);
  // The restart is launched, not yet seen: the record waits for it.
  assert.deepEqual((await readPending()).restart, { invocation: 'inv-1' });

  // The next refresh sees the panel under a new invocation: confirmed, the
  // record gone, nothing restarted again.
  await rm(calls, { force: true });
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), nothing);
  assert.equal(existsSync(pendingPath()), false);
  assert.deepEqual(restarted, [LABEL]);

  // Then a current unit is left alone.
  await rm(calls, { force: true });
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), nothing);
  assert.deepEqual(await systemctlCalls(), []);
  assert.equal(existsSync(`${unitPath}.bak`), false, 'a unit 4.16 wrote is not kept');
});

test('a 5.0 unit gains the helper’s directory, is restarted and kept no .bak; the directory is made first', async () => {
  await rm(helperDir, { recursive: true, force: true });
  // What an older Lamaste left under umask 002: the helper's locator would
  // repair these, but cannot inside the unit (its parents are read-only).
  const lamalibre = path.dirname(path.dirname(helperDir));
  await chmod(lamalibre, 0o775);
  await chmod(path.dirname(helperDir), 0o775);
  await rm(`${unitPath}.bak`, { force: true });
  await install(unitOf50());
  await setUnit();
  const { restarted, restart } = restartRecorder();
  const result = await service.refreshPanelServiceUnit(LABEL, { restart });
  assert.equal(result.rewritten, true);
  assert.equal(result.restarted, true);
  assert.equal(result.backup, null);
  assert.deepEqual(restarted, [LABEL]);
  assert.equal(existsSync(`${unitPath}.bak`), false, 'a unit 5.0 wrote is not kept');
  assert.match(
    await readFile(unitPath, 'utf8'),
    new RegExp(`^ReadWritePaths=.* -${helperDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'),
  );
  assert.equal((await stat(helperDir)).mode & 0o777, 0o700);
  assert.equal((await stat(path.dirname(helperDir))).mode & 0o777, 0o755, 'repaired');
  assert.equal((await stat(lamalibre)).mode & 0o777, 0o755, 'repaired');
  await rm(calls, { force: true });
  await service.refreshPanelServiceUnit(LABEL, { restart });
});

test('a stopped, disabled pre-4.3 unit is rewritten into default.target and left stopped and disabled', async () => {
  await install(unitOf416(9393, agentd, 'multi-user.target'));
  await setUnit({ enabled: 'disabled', active: 'inactive' });
  const { restarted, restart } = restartRecorder();
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), {
    rewritten: true,
    reenabled: false,
    restarted: false,
    pruned: [],
    backup: null,
  });
  const unit = await readFile(unitPath, 'utf8');
  assert.match(unit, /^WantedBy=default\.target$/m);
  assert.doesNotMatch(unit, /multi-user\.target/);
  assert.match(unit, /^PrivateTmp=yes$/m);
  assert.deepEqual(await systemctlCalls(), [
    `--user is-enabled ${unitName}`,
    `--user is-active ${unitName}`,
    '--user daemon-reload',
  ]);
  assert.deepEqual(restarted, []);
  assert.equal(await unitIs('enabled'), 'disabled');
  assert.equal(existsSync(pendingPath()), false);
});

test('an enabled pre-4.3 unit loses the multi-user.target link it was given, keeps a user’s other links, and stays enabled throughout', async () => {
  await install(unitOf416(9393, agentd, 'multi-user.target'));
  await setUnit({ active: 'inactive' });
  const unitDir = path.dirname(unitPath);
  await mkdir(path.dirname(strayLink()), { recursive: true });
  await symlink(unitPath, strayLink());
  const keep = path.join(unitDir, 'default.target.wants', unitName);
  // A link the user added (`systemctl --user add-wants graphical-session.target …`).
  const users = path.join(unitDir, 'graphical-session.target.wants', unitName);
  for (const link of [keep, users]) {
    await mkdir(path.dirname(link), { recursive: true });
    await symlink(unitPath, link);
  }
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, restartRecorder()), {
    rewritten: true,
    reenabled: true,
    restarted: false,
    pruned: [strayLink()],
    backup: null,
  });
  assert.equal(existsSync(strayLink()), false);
  assert.equal((await lstat(keep)).isSymbolicLink(), true);
  assert.equal((await lstat(users)).isSymbolicLink(), true, 'a user’s link is kept');
  // Never disabled on the way; the manager reloaded after the link went.
  const made = await systemctlCalls();
  assert.equal(
    made.some((c) => / disable /.test(`${c} `)),
    false,
  );
  assert.deepEqual(made.slice(-2), [`--user enable ${unitName}`, '--user daemon-reload']);
  // Nothing more on the next refresh.
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, restartRecorder()), nothing);
  await rm(keep);
  await rm(users);
});

test('a unit lamaste-agent did not write is refused and left as it is', async () => {
  const foreign = '[Service]\nExecStart=/usr/local/bin/something-else\n';
  await install(foreign);
  await assert.rejects(service.refreshPanelServiceUnit(LABEL), /was not written by lamaste-agent/);
  assert.equal(await readFile(unitPath, 'utf8'), foreign);
  assert.deepEqual(await systemctlCalls(), []);
});

test('no unit, nothing to refresh', async () => {
  await rm(unitPath, { force: true });
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL), nothing);
});

test('an enable that fails is retried by the next refresh, though the unit is current by then', async () => {
  await install(unitOf416(9393, agentd, 'multi-user.target'));
  await setUnit();
  process.env.PANEL_UNIT_FAIL_ONCE = 'enable';
  const { restarted, restart } = restartRecorder();
  try {
    await assert.rejects(service.refreshPanelServiceUnit(LABEL, { restart }));
    // The new unit is in place, the enable and the restart still owed.
    assert.equal(
      await readFile(unitPath, 'utf8'),
      await service.generatePanelServiceConfig(LABEL, 9393),
    );
    assert.deepEqual(restarted, []);
    const owed = await readPending();
    assert.deepEqual(
      { v: owed.v, enable: owed.enable, restart: owed.restart },
      { v: 2, enable: { expect: 'enabled' }, restart: { invocation: 'inv-1' } },
    );
    assert.equal(((await stat(pendingPath())).mode & 0o777).toString(8), '600');

    await rm(calls, { force: true });
    assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), {
      rewritten: false,
      reenabled: true,
      restarted: true,
      pruned: [],
      backup: null,
    });
    assert.deepEqual(restarted, [LABEL]);
    // Confirmed by the next one, then nothing is owed.
    assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), nothing);
    assert.equal(existsSync(pendingPath()), false);
    await rm(calls, { force: true });
    assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), nothing);
    assert.deepEqual(await systemctlCalls(), []);
  } finally {
    delete process.env.PANEL_UNIT_FAIL_ONCE;
  }
});

test('an enable owed to a unit the user disabled since is not done: it stays disabled', async () => {
  await install(unitOf416(9393, agentd, 'multi-user.target'));
  await setUnit({ active: 'inactive' });
  process.env.PANEL_UNIT_FAIL_ONCE = 'enable';
  try {
    await assert.rejects(service.refreshPanelServiceUnit(LABEL, restartRecorder()));
    assert.equal(await unitIs('enabled'), 'enabled', 'a failed enable changes nothing');
    // The user disables it.
    await writeFile(path.join(unitState, 'enabled'), 'disabled\n');
    await rm(calls, { force: true });
    assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, restartRecorder()), nothing);
    assert.equal(await unitIs('enabled'), 'disabled');
    assert.equal((await systemctlCalls()).includes(`--user enable ${unitName}`), false);
    assert.equal(existsSync(pendingPath()), false);
  } finally {
    delete process.env.PANEL_UNIT_FAIL_ONCE;
  }
});

test('a restart launched that never took place is launched again; one that took place is not', async () => {
  // Launched, but the detached restart failed: the panel keeps its invocation.
  await install(unitOf416());
  await setUnit({ enabled: 'disabled' });
  const failed = restartRecorder({ launchedOnly: true });
  assert.equal((await service.refreshPanelServiceUnit(LABEL, failed)).restarted, true);
  assert.equal(await unitIs('invocation'), 'inv-1');
  const again = restartRecorder();
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, again), {
    ...nothing,
    restarted: true,
  });
  assert.deepEqual(again.restarted, [LABEL]);
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, again), nothing);
  assert.deepEqual(again.restarted, [LABEL]);
  assert.equal(existsSync(pendingPath()), false);

  // Launching threw, but the panel was restarted since (by anything): done.
  await install(unitOf416());
  await setUnit({ enabled: 'disabled' });
  await assert.rejects(
    service.refreshPanelServiceUnit(LABEL, {
      restart: async () => {
        throw new Error('launching the restart failed');
      },
    }),
    /restart failed/,
  );
  await writeFile(path.join(unitState, 'invocation'), 'inv-started-later\n');
  const none = restartRecorder();
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, none), nothing);
  assert.deepEqual(none.restarted, []);
  assert.equal(existsSync(pendingPath()), false);

  // Stopped since: it starts with the current unit, no restart owed.
  await install(unitOf416());
  await setUnit({ enabled: 'disabled' });
  await service.refreshPanelServiceUnit(LABEL, restartRecorder({ launchedOnly: true }));
  await writeFile(path.join(unitState, 'active'), 'inactive\n');
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, none), nothing);
  assert.deepEqual(none.restarted, []);
  assert.equal(existsSync(pendingPath()), false);
});

test('a running panel whose invocation cannot be read is unknown: no restart, the record kept', async () => {
  await install(unitOf416());
  await setUnit({ enabled: 'disabled' });
  const launched = restartRecorder({ launchedOnly: true });
  assert.equal((await service.refreshPanelServiceUnit(LABEL, launched)).restarted, true);
  // `systemctl show` answers nothing (it failed, or the manager is busy).
  await writeFile(path.join(unitState, 'invocation'), '\n');
  const none = restartRecorder();
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, none), nothing);
  assert.deepEqual(none.restarted, []);
  assert.deepEqual((await readPending()).restart, { invocation: 'inv-1' });
  // Once it can be read again, the record decides: still the old one, restarted.
  await writeFile(path.join(unitState, 'invocation'), 'inv-1\n');
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, none), {
    ...nothing,
    restarted: true,
  });
  assert.deepEqual(none.restarted, [LABEL]);
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, none), nothing);
  assert.equal(existsSync(pendingPath()), false);
});

test('a record that is not a regular file of this user nobody else writes owes nothing, and never throws', async () => {
  const current = await service.generatePanelServiceConfig(LABEL, 9393);
  const owing = `${JSON.stringify({ v: 2, enable: { expect: 'enabled' }, restart: { invocation: 'inv-1' } })}\n`;
  await mkdir(path.dirname(pendingPath()), { recursive: true });
  const elsewhere = path.join(work, 'elsewhere.json');
  await writeFile(elsewhere, owing, { mode: 0o600 });
  for (const [name, make] of [
    ['a symbolic link', () => symlink(elsewhere, pendingPath())],
    ['a directory', () => mkdir(pendingPath())],
    [
      'a file others may write',
      async () => {
        await writeFile(pendingPath(), owing);
        await chmod(pendingPath(), 0o622);
      },
    ],
    ['not JSON', () => writeFile(pendingPath(), '{"v":2,', { mode: 0o600 })],
    [
      'an older shape',
      () => writeFile(pendingPath(), '{"reenable":true,"restart":true}\n', { mode: 0o600 }),
    ],
    [
      'a field of the wrong type',
      () =>
        writeFile(pendingPath(), '{"v":2,"enable":{"expect":1},"restart":null}\n', { mode: 0o600 }),
    ],
  ]) {
    await install(current);
    await setUnit();
    await rm(pendingPath(), { recursive: true, force: true });
    await make();
    const { restarted, restart } = restartRecorder();
    assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), nothing, name);
    assert.deepEqual(await systemctlCalls(), [], name);
    assert.deepEqual(restarted, [], name);
  }
  await rm(pendingPath(), { recursive: true, force: true });
  // The same record as a regular 0600 file of this user is read.
  await writeFile(pendingPath(), owing, { mode: 0o600 });
  await setUnit();
  const { restarted, restart } = restartRecorder();
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), {
    rewritten: false,
    reenabled: true,
    restarted: true,
    pruned: [],
    backup: null,
  });
  assert.deepEqual(restarted, [LABEL]);
  await service.refreshPanelServiceUnit(LABEL, { restart });
  assert.equal(existsSync(pendingPath()), false);
});

test('the record and the kept unit are written through fresh temporary files: a planted one is never followed', async () => {
  await install(unitOf416());
  await setUnit();
  // A link where a fixed temporary name would have been.
  const target = path.join(work, 'planted-target');
  await writeFile(target, 'untouched\n');
  await symlink(target, `${pendingPath()}.tmp`);
  await symlink(target, `${unitPath}.tmp`);
  await service.refreshPanelServiceUnit(LABEL, restartRecorder());
  assert.equal(await readFile(target, 'utf8'), 'untouched\n');
  assert.equal(
    await readFile(unitPath, 'utf8'),
    await service.generatePanelServiceConfig(LABEL, 9393),
  );
  const dir = await readdir(path.dirname(pendingPath()));
  assert.deepEqual(
    dir.filter((f) => /panel-unit-pending\.json\..+\.tmp$/.test(f)),
    [],
  );
  await rm(`${pendingPath()}.tmp`);
  await rm(`${unitPath}.tmp`);
  await service.refreshPanelServiceUnit(LABEL, restartRecorder());
});

test('a unit edited by hand is kept as <unit>.bak, and its refresh says so', async () => {
  const edited = unitOf416().replace(
    'Environment=PATH=/usr/local/bin:/usr/bin:/bin\n',
    'Environment=PATH=/usr/local/bin:/usr/bin:/bin\nEnvironment=HTTPS_PROXY=http://proxy.example:3128\n',
  );
  await install(edited);
  await rm(`${unitPath}.bak`, { force: true });
  await setUnit({ active: 'inactive' });
  const result = await service.refreshPanelServiceUnit(LABEL, restartRecorder());
  assert.deepEqual(result, {
    rewritten: true,
    reenabled: true,
    restarted: false,
    pruned: [],
    backup: `${unitPath}.bak`,
  });
  assert.equal(await readFile(`${unitPath}.bak`, 'utf8'), edited);
  assert.equal(((await stat(`${unitPath}.bak`)).mode & 0o777).toString(8), '600');
  assert.equal(
    await readFile(unitPath, 'utf8'),
    await service.generatePanelServiceConfig(LABEL, 9393),
  );
  await rm(`${unitPath}.bak`, { force: true });
});

test('removing the panel unit forgets what a refresh still owed it', async () => {
  const owing = '{"v":2,"enable":null,"restart":{"invocation":"inv-1"}}\n';
  await mkdir(path.dirname(pendingPath()), { recursive: true });
  await writeFile(pendingPath(), owing, { mode: 0o600 });
  await service.removePanelServiceConfig(LABEL);
  assert.equal(existsSync(pendingPath()), false);
  // And a refresh that finds no unit forgets it too.
  await writeFile(pendingPath(), owing, { mode: 0o600 });
  await service.refreshPanelServiceUnit(LABEL);
  assert.equal(existsSync(pendingPath()), false);
});
