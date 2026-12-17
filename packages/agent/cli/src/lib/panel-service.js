/**
 * Panel service config generation, writing, and removal.
 *
 * Service start/stop/loaded checks are delegated to @lamalibre/lamaste/agent
 * (isPanelServiceLoaded, loadPanelService, unloadPanelService).
 *
 * This module retains only the config file generation and filesystem operations
 * needed by the CLI panel command.
 */

import { writeFile, rename, mkdir, unlink, access, readFile, rm } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import path from 'node:path';
import { execa } from 'execa';
import { LAMALIBRE_REGISTRY_FLAG } from '@lamalibre/lamaste';
import {
  isDarwin,
  panelPlistLabel,
  panelPlistPath,
  panelSystemdUnitPath,
  panelSystemdUnitName,
  panelLogFile,
  panelErrorLogFile,
  agentLogsDir,
  agentDataDir,
  runUserSystemctl,
  restartPanelService,
} from '@lamalibre/lamaste/agent';

/**
 * Resolve the absolute path to the installed `lamaste-agentd` binary.
 *
 * The CLI no longer ships a sibling `serverd-entry.js` — `lamaste-agentd`
 * is its own published package and is installed (typically globally) via npm.
 * Service units must point at a real, executable file on disk so launchd /
 * systemd can spawn it without help from the user's shell PATH.
 *
 * Resolution order:
 *   1. LAMALIBRE_LAMASTE_AGENTD_PATH env var (lets ops override for test installs)
 *   2. `which lamaste-agentd` (POSIX) — the npm `bin` entry should be on PATH
 *
 * Throws a descriptive error so `panel --enable` fails loudly when the binary
 * is missing, rather than writing a unit that points at a nonexistent file.
 */
async function resolveAgentdPath() {
  const override = process.env.LAMALIBRE_LAMASTE_AGENTD_PATH;
  if (override) {
    try {
      await access(override, fsConstants.X_OK);
      return override;
    } catch (err) {
      throw new Error(
        `LAMALIBRE_LAMASTE_AGENTD_PATH=${override} is not an executable file: ${err.message}`,
      );
    }
  }

  try {
    const { stdout } = await execa('which', ['lamaste-agentd']);
    const resolved = stdout.trim();
    if (!resolved) throw new Error('which returned empty output');
    await access(resolved, fsConstants.X_OK);
    return resolved;
  } catch (err) {
    throw new Error(
      'lamaste-agentd binary not found on PATH. Install it with ' +
        `\`npm install -g ${LAMALIBRE_REGISTRY_FLAG} @lamalibre/lamaste-agentd\` and try again. ` +
        `(underlying error: ${err instanceof Error ? err.message : String(err)})`,
    );
  }
}

/**
 * Generate the panel service config (plist or systemd unit).
 * @param {string} label - Agent label
 * @param {number} port - HTTP server port
 * @returns {Promise<string>}
 */
export async function generatePanelServiceConfig(label, port) {
  const agentdPath = await resolveAgentdPath();
  if (isDarwin()) {
    return generatePanelPlist(label, port, agentdPath);
  }
  return generatePanelSystemdUnit(label, port, agentdPath);
}

/**
 * Write the panel service config file to the appropriate location.
 * @param {string} content - Config file content
 * @param {string} label - Agent label
 */
export async function writePanelServiceConfig(content, label) {
  if (isDarwin()) {
    return writePanelPlist(content, label);
  }
  return writePanelSystemdUnit(content, label);
}

/**
 * Remove the panel service config file.
 * @param {string} label - Agent label
 */
export async function removePanelServiceConfig(label) {
  const filePath = isDarwin() ? panelPlistPath(label) : panelSystemdUnitPath(label);
  try {
    await unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  if (!isDarwin()) {
    // A refresh's steps still owed are owed to a unit that is gone.
    await rm(panelUnitPendingPath(label), { force: true });
    try {
      await runUserSystemctl(['daemon-reload']);
    } catch {
      // best-effort
    }
  }
}

// ---------------------------------------------------------------------------
// macOS — plist
// ---------------------------------------------------------------------------

function generatePanelPlist(label, port, agentdPath) {
  const xmlEsc = (str) =>
    String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  const serviceLabel = panelPlistLabel(label);
  const logFile = panelLogFile(label);
  const errorLogFile = panelErrorLogFile(label);

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${xmlEsc(serviceLabel)}</string>

    <key>ProgramArguments</key>
    <array>
        <string>${xmlEsc(agentdPath)}</string>
        <string>--label</string>
        <string>${xmlEsc(label)}</string>
        <string>--port</string>
        <string>${port}</string>
    </array>

    <key>KeepAlive</key>
    <true/>

    <key>RunAtLoad</key>
    <true/>

    <key>StandardOutPath</key>
    <string>${xmlEsc(logFile)}</string>

    <key>StandardErrorPath</key>
    <string>${xmlEsc(errorLogFile)}</string>

    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
    </dict>
</dict>
</plist>
`;
}

async function writePanelPlist(content, label) {
  const filePath = panelPlistPath(label);
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  // Ensure logs directory exists for launchd stdout/stderr
  await mkdir(agentLogsDir(label), { recursive: true });
  const tmp = filePath + '.tmp';
  await writeFile(tmp, content, 'utf8');
  await rename(tmp, filePath);
}

// ---------------------------------------------------------------------------
// Linux — systemd
// ---------------------------------------------------------------------------

/**
 * The target a user unit is enabled into. A user manager has no
 * multi-user.target (that is the system manager's): a unit enabled into it
 * gets a `.wants/` link nothing pulls in, so it never starts at boot — not
 * even with lingering. default.target is what a user manager reaches.
 */
const PANEL_UNIT_INSTALL_TARGET = 'default.target';

/**
 * The panel unit's sandbox. `ProtectSystem=strict` makes every path
 * read-only except those named in `ReadWritePaths`: the agent's logs
 * directory (stdout/stderr) and its data directory
 * (`~/.lamalibre/lamaste/agents/<label>`: config, plugins, curl configs,
 * the curl verdicts and the curl probe's working directory — core
 * `assertCurlVerifiesInHandshake` with that directory as `stateDir`).
 * `PrivateTmp=yes` gives the daemon a /tmp of its own, empty and not shared
 * with other processes; nothing the daemon needs lives there.
 *
 * @param {string} label
 * @returns {string[]}
 */
export function panelUnitSandbox(label) {
  return [
    'NoNewPrivileges=true',
    'ProtectSystem=strict',
    'PrivateTmp=yes',
    `ReadWritePaths=${agentLogsDir(label)} ${agentDataDir(label)}`,
  ];
}

/** @param {string} s */
const systemdQuote = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * The arguments of an `ExecStart=` line written by {@link generatePanelSystemdUnit}
 * (each one double-quoted), or null when the line is not of that shape.
 *
 * @param {string} line
 * @returns {string[] | null}
 */
function parseQuotedExecStart(line) {
  const rest = line.slice('ExecStart='.length);
  const args = [];
  const re = /\s*"((?:[^"\\]|\\.)*)"/y;
  let at = 0;
  while (at < rest.length) {
    re.lastIndex = at;
    const m = re.exec(rest);
    if (!m) return rest.slice(at).trim() === '' ? args : null;
    args.push(m[1].replace(/\\(.)/g, '$1'));
    at = re.lastIndex;
  }
  return args;
}

/**
 * The agentd path and port a panel unit runs, read from its `ExecStart=`.
 *
 * @param {string} content
 * @param {string} label
 * @returns {{ agentdPath: string, port: number } | null}
 */
export function panelUnitInvocation(content, label) {
  const line = content.split('\n').find((l) => l.startsWith('ExecStart='));
  if (!line) return null;
  const args = parseQuotedExecStart(line);
  if (!args || args.length !== 5) return null;
  const [agentdPath, labelFlag, unitLabel, portFlag, portText] = args;
  if (labelFlag !== '--label' || unitLabel !== label || portFlag !== '--port') return null;
  if (!agentdPath || !path.isAbsolute(agentdPath)) return null;
  if (!/^\d{1,5}$/.test(portText ?? '')) return null;
  const port = Number(portText);
  if (port < 1 || port > 65535) return null;
  return { agentdPath, port };
}

/**
 * The units earlier versions wrote for an agentd and port, byte for byte:
 * 4.0–4.2 (`WantedBy=multi-user.target`) and 4.3–4.16 (`default.target`),
 * both without `PrivateTmp=yes`. A unit that is none of these, nor this
 * version's, was edited by hand.
 */
function earlierPanelSystemdUnits(label, port, agentdPath) {
  const sandbox = panelUnitSandbox(label).filter((l) => l !== 'PrivateTmp=yes');
  return ['multi-user.target', PANEL_UNIT_INSTALL_TARGET].map((target) =>
    renderPanelSystemdUnit(label, port, agentdPath, sandbox, target),
  );
}

function generatePanelSystemdUnit(label, port, agentdPath) {
  return renderPanelSystemdUnit(
    label,
    port,
    agentdPath,
    panelUnitSandbox(label),
    PANEL_UNIT_INSTALL_TARGET,
  );
}

function renderPanelSystemdUnit(label, port, agentdPath, sandbox, installTarget) {
  const logFile = panelLogFile(label);
  const errorLogFile = panelErrorLogFile(label);
  const execStart = [agentdPath, '--label', label, '--port', String(port)]
    .map(systemdQuote)
    .join(' ');

  return `[Unit]
Description=Lamaste Agent Panel Server (${label})
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=${execStart}
Restart=always
RestartSec=5
StandardOutput=append:${logFile}
StandardError=append:${errorLogFile}
Environment=PATH=/usr/local/bin:/usr/bin:/bin
${sandbox.join('\n')}

[Install]
WantedBy=${installTarget}
`;
}

/**
 * Where a refresh records the steps a rewritten unit is still owed (its
 * re-enable, its restart) until they are done: the unit file is current from
 * the moment it is renamed in, so without this record a step that failed
 * would never be retried. In the agent's data directory, 0600.
 *
 * @param {string} label
 */
function panelUnitPendingPath(label) {
  return path.join(agentDataDir(label), 'panel-unit-pending.json');
}

/** @returns {Promise<{ reenable: boolean, restart: boolean } | null>} */
async function readPanelUnitPending(label) {
  let text;
  try {
    text = await readFile(panelUnitPendingPath(label), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  // A record that cannot be read owes every step: re-enabling an enabled
  // unit and restarting a running panel are harmless, a missed one is not.
  return {
    reenable: parsed?.reenable !== false,
    restart: parsed?.restart !== false,
  };
}

async function writePanelUnitPending(label, pending) {
  const file = panelUnitPendingPath(label);
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, `${JSON.stringify({ ...pending, at: new Date().toISOString() })}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  await rename(tmp, file);
}

/** @param {string[]} args */
async function systemctlAnswer(args) {
  try {
    const { stdout } = await runUserSystemctl(args);
    return String(stdout).trim();
  } catch (err) {
    // `is-enabled` / `is-active` exit non-zero for a disabled / inactive
    // unit and still print the state.
    const out = err && typeof err === 'object' && 'stdout' in err ? err.stdout : '';
    return String(out ?? '').trim();
  }
}

/**
 * Bring an installed panel unit up to the one this version writes, keeping
 * the agentd path and port it runs. Units from older versions differ in
 * their sandbox (before 5.0: no `PrivateTmp=yes`) or their install target
 * (before 4.3: `WantedBy=multi-user.target`, which a user manager does not
 * have, so the panel never started at boot). An enabled unit is re-enabled
 * (its boot-time link follows the new `[Install]`), and a running panel is
 * restarted through the service manager in a detached child (core
 * `restartPanelService`, safe from inside the panel daemon), so the
 * running daemon gets the new sandbox.
 *
 * Those steps are recorded before the new unit is renamed in and the record
 * removed once they are done, so a step that failed (a re-enable, a
 * restart) is retried by the next refresh although the file is current. A
 * unit that differs from what an earlier version wrote in more than those
 * fields was edited by hand: it is kept beside the new one as
 * `<unit>.bak`, and `backup` names it — customisation belongs in a drop-in
 * (`<unit>.d/*.conf`), which a refresh never touches. A unit that is
 * missing or current, with nothing owed, is left alone; one whose
 * `ExecStart=` lamaste-agent did not write is refused. Linux only.
 *
 * @param {string} label - Agent label
 * @param {{ restart?: (label: string) => Promise<unknown> }} [deps]
 * @returns {Promise<{ rewritten: boolean, reenabled: boolean, restarted: boolean, backup: string | null }>}
 */
export async function refreshPanelServiceUnit(label, { restart = restartPanelService } = {}) {
  const unchanged = { rewritten: false, reenabled: false, restarted: false, backup: null };
  if (isDarwin()) return unchanged;
  const filePath = panelSystemdUnitPath(label);
  let content;
  try {
    content = await readFile(filePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') {
      await rm(panelUnitPendingPath(label), { force: true });
      return unchanged;
    }
    throw err;
  }
  const invocation = panelUnitInvocation(content, label);
  if (!invocation) {
    throw new Error(
      `${filePath} was not written by lamaste-agent (its ExecStart= names no agentd and port). ` +
        'Write it again with `lamaste-agent panel --disable` then `lamaste-agent panel --enable`.',
    );
  }
  const { port, agentdPath } = invocation;
  const desired = generatePanelSystemdUnit(label, port, agentdPath);
  const unit = panelSystemdUnitName(label);

  if (content === desired) {
    const owed = await readPanelUnitPending(label);
    if (owed === null) return unchanged;
    // A panel stopped since then starts with the current unit: no restart owed.
    const stillActive = owed.restart && (await systemctlAnswer(['is-active', unit])) === 'active';
    const done = await completePanelUnitSteps(label, unit, {
      reenable: owed.reenable,
      restart: stillActive,
      restartPanel: restart,
    });
    return { rewritten: false, ...done, backup: null };
  }

  const enabled = (await systemctlAnswer(['is-enabled', unit])) === 'enabled';
  const active = (await systemctlAnswer(['is-active', unit])) === 'active';

  let backup = null;
  if (!earlierPanelSystemdUnits(label, port, agentdPath).includes(content)) {
    backup = `${filePath}.bak`;
    const tmpBackup = `${backup}.tmp`;
    await writeFile(tmpBackup, content, { encoding: 'utf8', mode: 0o600 });
    await rename(tmpBackup, backup);
  }

  await writePanelUnitPending(label, { reenable: enabled, restart: active });
  const tmp = filePath + '.tmp';
  await writeFile(tmp, desired, { encoding: 'utf8', mode: 0o644 });
  await rename(tmp, filePath);
  const done = await completePanelUnitSteps(label, unit, {
    reenable: enabled,
    restart: active,
    restartPanel: restart,
  });
  return { rewritten: true, ...done, backup };
}

/**
 * The steps a rewritten unit is owed, then the record of them removed. A
 * step that throws leaves the record, so the next refresh retries them.
 */
async function completePanelUnitSteps(label, unit, { reenable, restart, restartPanel }) {
  await runUserSystemctl(['daemon-reload']);
  // reenable = disable (removes every link to the unit, a stray
  // multi-user.target.wants/ one included) + enable (per the new [Install]).
  if (reenable) await runUserSystemctl(['reenable', unit]);
  if (restart) await restartPanel(label);
  await rm(panelUnitPendingPath(label), { force: true });
  return { reenabled: reenable, restarted: restart };
}

async function writePanelSystemdUnit(content, label) {
  const logsDir = agentLogsDir(label);
  await mkdir(logsDir, { recursive: true });

  const filePath = panelSystemdUnitPath(label);
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = filePath + '.tmp';
  await writeFile(tmp, content, { encoding: 'utf8', mode: 0o644 });
  await rename(tmp, filePath);

  await runUserSystemctl(['daemon-reload']);
  await warnIfLingerDisabled();
}

/**
 * User-scoped systemd services stop when the user's last login session ends
 * unless lingering is enabled. When the panel unit is written we probe the
 * current user's linger state with `loginctl show-user` and, if disabled,
 * print a one-line notice pointing at the `loginctl enable-linger` command.
 * We never attempt the enable ourselves — it requires root, and the agent
 * CLI is expected to run unprivileged.
 */
async function warnIfLingerDisabled() {
  if (isDarwin()) return;
  try {
    const user = process.env.USER || process.env.LOGNAME;
    if (!user) return;
    const { stdout } = await execa('loginctl', ['show-user', user, '--property=Linger', '--value']);
    if (stdout.trim() === 'yes') return;
    process.stderr.write(
      `  Note: user lingering is disabled. The agent panel service will stop when you log out.\n` +
        `        Run: sudo loginctl enable-linger ${user}\n`,
    );
  } catch {
    // loginctl not available (not systemd-logind, non-systemd init) — nothing to warn about.
  }
}
