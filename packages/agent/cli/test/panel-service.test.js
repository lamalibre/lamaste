/**
 * The agent panel's systemd user unit: what it renders (its sandbox, its
 * install target) and how an installed unit from an older version is
 * brought up to it (`refreshPanelServiceUnit`) — a 4.16 unit without
 * `PrivateTmp=yes`, and a pre-4.3 unit enabled into multi-user.target,
 * which a user manager does not have. Runs as Linux against a stand-in
 * `systemctl` that records its arguments.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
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
  // `is-enabled` / `is-active` answer PANEL_UNIT_STATE / PANEL_UNIT_ACTIVE
  // and exit non-zero unless enabled / active, as systemctl does.
  await writeFile(
    path.join(bin, 'systemctl'),
    '#!/bin/sh\n' +
      `echo "$*" >> "${calls}"\n` +
      'if [ "$2" = is-enabled ]; then echo "$PANEL_UNIT_STATE"; [ "$PANEL_UNIT_STATE" = enabled ]; exit $?; fi\n' +
      'if [ "$2" = is-active ]; then echo "$PANEL_UNIT_ACTIVE"; [ "$PANEL_UNIT_ACTIVE" = active ]; exit $?; fi\n' +
      // PANEL_UNIT_REENABLE_FAILS names a file: while it is missing, a
      // reenable makes it and fails — once.
      'if [ "$2" = reenable ] && [ -n "$PANEL_UNIT_REENABLE_FAILS" ] && [ ! -e "$PANEL_UNIT_REENABLE_FAILS" ]; then : > "$PANEL_UNIT_REENABLE_FAILS"; echo "Failed to enable unit" >&2; exit 1; fi\n' +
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
  service = await import('../src/lib/panel-service.js');
});

after(async () => {
  await rm(work, { recursive: true, force: true });
});

/** The unit 4.16 wrote, byte for byte (its generatePanelSystemdUnit). */
function unitOf416(port = 9393, agentdPath = agentd, wantedBy = 'default.target') {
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
ReadWritePaths=${agent.agentLogsDir(LABEL)} ${agent.agentDataDir(LABEL)}

[Install]
WantedBy=${wantedBy}
`;
}

async function install(content) {
  await mkdir(path.dirname(unitPath), { recursive: true });
  await writeFile(unitPath, content);
  await rm(calls, { force: true });
}

function restartRecorder() {
  const restarted = [];
  return { restarted, restart: async (label) => void restarted.push(label) };
}

test('a new panel unit is enabled into default.target', async () => {
  const unit = await service.generatePanelServiceConfig(LABEL, 9393);
  assert.match(unit, /^\[Install\]\nWantedBy=default\.target$/m);
  assert.doesNotMatch(unit, /multi-user\.target/);
});

test('the panel unit’s sandbox: a private /tmp, writable only its logs and the agent’s data directory', async () => {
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
    `ReadWritePaths=${agent.agentLogsDir(LABEL)} ${agent.agentDataDir(LABEL)}`,
  ]);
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

test('a running, enabled 4.16 unit is rewritten, re-enabled and restarted, keeping its port and agentd', async () => {
  const oldAgentd = path.join(work, 'old', 'lamaste-agentd');
  await install(unitOf416(9494, oldAgentd));
  process.env.PANEL_UNIT_STATE = 'enabled';
  process.env.PANEL_UNIT_ACTIVE = 'active';
  const { restarted, restart } = restartRecorder();
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), {
    rewritten: true,
    reenabled: true,
    restarted: true,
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
    '--user daemon-reload',
    `--user reenable ${unitName}`,
  ]);
  assert.deepEqual(restarted, [LABEL]);

  // Idempotent: a current unit is left alone.
  await rm(calls, { force: true });
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), {
    rewritten: false,
    reenabled: false,
    restarted: false,
    backup: null,
  });
  assert.deepEqual(await systemctlCalls(), []);
  assert.equal(existsSync(`${unitPath}.bak`), false, 'a unit 4.16 wrote is not kept');
  assert.equal(existsSync(pendingPath()), false);
  assert.deepEqual(restarted, [LABEL]);
});

test('a stopped, disabled pre-4.3 unit is rewritten into default.target and left stopped and disabled', async () => {
  await install(unitOf416(9393, agentd, 'multi-user.target'));
  process.env.PANEL_UNIT_STATE = 'disabled';
  process.env.PANEL_UNIT_ACTIVE = 'inactive';
  const { restarted, restart } = restartRecorder();
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), {
    rewritten: true,
    reenabled: false,
    restarted: false,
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
  assert.deepEqual(await service.refreshPanelServiceUnit(LABEL), {
    rewritten: false,
    reenabled: false,
    restarted: false,
    backup: null,
  });
});

const pendingPath = () => path.join(agent.agentDataDir(LABEL), 'panel-unit-pending.json');

test('a re-enable that fails is retried by the next refresh, though the unit is current by then', async () => {
  await install(unitOf416(9393, agentd, 'multi-user.target'));
  process.env.PANEL_UNIT_STATE = 'enabled';
  process.env.PANEL_UNIT_ACTIVE = 'active';
  process.env.PANEL_UNIT_REENABLE_FAILS = path.join(work, 'reenable-failed');
  await rm(process.env.PANEL_UNIT_REENABLE_FAILS, { force: true });
  const { restarted, restart } = restartRecorder();
  try {
    await assert.rejects(service.refreshPanelServiceUnit(LABEL, { restart }));
    // The new unit is in place, the re-enable and the restart still owed.
    assert.equal(
      await readFile(unitPath, 'utf8'),
      await service.generatePanelServiceConfig(LABEL, 9393),
    );
    assert.deepEqual(restarted, []);
    assert.deepEqual(JSON.parse(await readFile(pendingPath(), 'utf8')), {
      reenable: true,
      restart: true,
      at: JSON.parse(await readFile(pendingPath(), 'utf8')).at,
    });
    assert.equal(((await stat(pendingPath())).mode & 0o777).toString(8), '600');

    await rm(calls, { force: true });
    assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), {
      rewritten: false,
      reenabled: true,
      restarted: true,
      backup: null,
    });
    assert.deepEqual(await systemctlCalls(), [
      `--user is-active ${unitName}`,
      '--user daemon-reload',
      `--user reenable ${unitName}`,
    ]);
    assert.deepEqual(restarted, [LABEL]);
    assert.equal(existsSync(pendingPath()), false);

    // Then nothing is owed.
    await rm(calls, { force: true });
    assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), {
      rewritten: false,
      reenabled: false,
      restarted: false,
      backup: null,
    });
    assert.deepEqual(await systemctlCalls(), []);
  } finally {
    delete process.env.PANEL_UNIT_REENABLE_FAILS;
  }
});

test('a restart that fails is retried while the panel runs; one stopped since owes none', async () => {
  for (const [activeAtRetry, expectRestart] of [
    ['active', true],
    ['inactive', false],
  ]) {
    await install(unitOf416());
    process.env.PANEL_UNIT_STATE = 'disabled';
    process.env.PANEL_UNIT_ACTIVE = 'active';
    let fails = true;
    const restarted = [];
    const restart = async (label) => {
      if (fails) {
        fails = false;
        throw new Error('launching the restart failed');
      }
      restarted.push(label);
    };
    await assert.rejects(service.refreshPanelServiceUnit(LABEL, { restart }), /restart failed/);
    process.env.PANEL_UNIT_ACTIVE = activeAtRetry;
    assert.deepEqual(await service.refreshPanelServiceUnit(LABEL, { restart }), {
      rewritten: false,
      reenabled: false,
      restarted: expectRestart,
      backup: null,
    });
    assert.deepEqual(restarted, expectRestart ? [LABEL] : []);
    assert.equal(existsSync(pendingPath()), false, activeAtRetry);
  }
});

test('a unit edited by hand is kept as <unit>.bak, and its refresh says so', async () => {
  const edited = unitOf416().replace(
    'Environment=PATH=/usr/local/bin:/usr/bin:/bin\n',
    'Environment=PATH=/usr/local/bin:/usr/bin:/bin\nEnvironment=HTTPS_PROXY=http://proxy.example:3128\n',
  );
  await install(edited);
  await rm(`${unitPath}.bak`, { force: true });
  process.env.PANEL_UNIT_STATE = 'enabled';
  process.env.PANEL_UNIT_ACTIVE = 'inactive';
  const result = await service.refreshPanelServiceUnit(LABEL, restartRecorder());
  assert.deepEqual(result, {
    rewritten: true,
    reenabled: true,
    restarted: false,
    backup: `${unitPath}.bak`,
  });
  assert.equal(await readFile(`${unitPath}.bak`, 'utf8'), edited);
  assert.equal(
    await readFile(unitPath, 'utf8'),
    await service.generatePanelServiceConfig(LABEL, 9393),
  );
  await rm(`${unitPath}.bak`, { force: true });
});

test('removing the panel unit forgets what a refresh still owed it', async () => {
  await mkdir(path.dirname(pendingPath()), { recursive: true });
  await writeFile(pendingPath(), '{"reenable":true,"restart":true}\n');
  await service.removePanelServiceConfig(LABEL);
  assert.equal(existsSync(pendingPath()), false);
  // And a refresh that finds no unit forgets it too.
  await writeFile(pendingPath(), '{"reenable":true,"restart":true}\n');
  await service.refreshPanelServiceUnit(LABEL);
  assert.equal(existsSync(pendingPath()), false);
});
