/**
 * Panel service config generation, writing, and removal.
 *
 * Service start/stop/loaded checks are delegated to @lamalibre/lamaste/agent
 * (isPanelServiceLoaded, loadPanelService, unloadPanelService).
 *
 * This module retains only the config file generation and filesystem operations
 * needed by the CLI panel command.
 */

import { randomBytes } from 'node:crypto';
import { writeFile, rename, mkdir, unlink, access, readFile, rm, lstat } from 'node:fs/promises';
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
  prepareTlsHelperCacheDir,
  tlsHelperCacheDir,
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
 * Options of the panel unit's writers. `tlsHelperHome` is the home whose
 * `.lamalibre/lamaste/tls-helper` the unit keeps writable — the account's
 * own (core `tlsHelperCacheDir`, from the password database) unless a test
 * names another.
 *
 * @typedef {{ tlsHelperHome?: string }} PanelUnitOptions
 */

/**
 * Generate the panel service config (plist or systemd unit).
 * @param {string} label - Agent label
 * @param {number} port - HTTP server port
 * @param {PanelUnitOptions} [options]
 * @returns {Promise<string>}
 */
export async function generatePanelServiceConfig(label, port, { tlsHelperHome } = {}) {
  const agentdPath = await resolveAgentdPath();
  if (isDarwin()) {
    return generatePanelPlist(label, port, agentdPath);
  }
  return generatePanelSystemdUnit(label, port, agentdPath, tlsHelperHome);
}

/**
 * Write the panel service config file to the appropriate location.
 * @param {string} content - Config file content
 * @param {string} label - Agent label
 * @param {PanelUnitOptions} [options]
 */
export async function writePanelServiceConfig(content, label, { tlsHelperHome } = {}) {
  if (isDarwin()) {
    return writePanelPlist(content, label);
  }
  return writePanelSystemdUnit(content, label, tlsHelperHome);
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
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // Ensure logs directory exists for launchd stdout/stderr
  await mkdir(agentLogsDir(label), { recursive: true, mode: 0o700 });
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
 * directory (stdout/stderr), its data directory
 * (`~/.lamalibre/lamaste/agents/<label>`: config, plugins, curl configs,
 * the curl verdicts and the curl probe's working directory — core
 * `assertCurlVerifiesInHandshake` with that directory as `stateDir`), and
 * the lamaste-tls helper's private copy (core `tlsHelperCacheDir`), which
 * the daemon's calls to the panel make, repair and prune — read-only, the
 * helper would be `absent:cache` and every call would take curl. `-`: a
 * directory that does not exist does not fail the unit (the helper makes
 * it, and `lamaste-agent` makes it before writing the unit).
 * `PrivateTmp=yes` gives the daemon a /tmp of its own, empty and not shared
 * with other processes; nothing the daemon needs lives there.
 *
 * @param {string} label
 * An account without a home in the password database names no helper
 * directory: the helper could keep no copy there anyway (`absent:cache`).
 *
 * @param {string} label
 * @param {{ privateTmp?: boolean, tlsHelper?: boolean, tlsHelperHome?: string }} [shape] -
 *   Earlier versions' units: without `PrivateTmp=yes` (before 5.0), without
 *   the helper's directory (before 5.1)
 * @returns {string[]}
 */
export function panelUnitSandbox(
  label,
  { privateTmp = true, tlsHelper = true, tlsHelperHome } = {},
) {
  const helperDir = tlsHelper ? helperCacheDirOf(tlsHelperHome) : null;
  return [
    'NoNewPrivileges=true',
    'ProtectSystem=strict',
    ...(privateTmp ? ['PrivateTmp=yes'] : []),
    `ReadWritePaths=${[
      agentLogsDir(label),
      agentDataDir(label),
      ...(helperDir !== null ? [`-${helperDir}`] : []),
    ].join(' ')}`,
  ];
}

/**
 * The helper's directory under `home` (the account's own by default), or
 * null for an account without a home.
 *
 * @param {string | undefined} home
 * @returns {string | null}
 */
function helperCacheDirOf(home) {
  try {
    return tlsHelperCacheDir(home);
  } catch {
    return null;
  }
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
 * both without `PrivateTmp=yes`, and 5.0 (without the lamaste-tls helper's
 * directory). A unit that is none of these, nor this version's, was edited
 * by hand.
 */
function earlierPanelSystemdUnits(label, port, agentdPath) {
  const before50 = panelUnitSandbox(label, { privateTmp: false, tlsHelper: false });
  return [
    ...['multi-user.target', PANEL_UNIT_INSTALL_TARGET].map((target) =>
      renderPanelSystemdUnit(label, port, agentdPath, before50, target),
    ),
    renderPanelSystemdUnit(
      label,
      port,
      agentdPath,
      panelUnitSandbox(label, { tlsHelper: false }),
      PANEL_UNIT_INSTALL_TARGET,
    ),
  ];
}

function generatePanelSystemdUnit(label, port, agentdPath, tlsHelperHome) {
  return renderPanelSystemdUnit(
    label,
    port,
    agentdPath,
    panelUnitSandbox(label, { tlsHelperHome }),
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
 * Where a refresh records the steps a rewritten unit is still owed until
 * they are done: the unit file is current from the moment it is renamed in,
 * so without this record a step that failed would never be retried. In the
 * agent's data directory, 0600. Version 2:
 *
 * - `enable` — `{ expect }`: the unit is to be enabled anew (its boot
 *   link follows the new `[Install]`, a stray link of an older one is
 *   removed). `expect` is the unit's `is-enabled` answer when the record was
 *   written (`enabled`). The steps never pass through another state — enable
 *   first, then the stray links go — so a retry finds another answer only
 *   when someone changed the unit's enablement since, a user's
 *   `systemctl --user disable`, and then owes no enable.
 * - `restart` — `{ invocation }`: the running panel is to be restarted, so
 *   it takes the new sandbox; `invocation` is its systemd `InvocationID`
 *   then. A panel running under another invocation was started after the
 *   rewrite: the restart is done, however it came about. One inactive owes
 *   none. The record is kept after a restart is launched (detached — it may
 *   fail after this process has gone) until a refresh sees the new
 *   invocation.
 *
 * @param {string} label
 */
function panelUnitPendingPath(label) {
  return path.join(agentDataDir(label), 'panel-unit-pending.json');
}

/**
 * The steps a rewritten unit is still owed, or null for none. Only a regular
 * file of this user that nobody else may write, of the shape
 * {@link panelUnitPendingPath} describes, is read; anything else — a link,
 * another owner, a file that does not parse, an older shape — owes nothing
 * beyond what the unit's state shows now, and is never thrown.
 *
 * @returns {Promise<{ enable: { expect: string } | null, restart: { invocation: string } | null } | null>}
 */
async function readPanelUnitPending(label) {
  const file = panelUnitPendingPath(label);
  try {
    const info = await lstat(file);
    if (!info.isFile() || (info.mode & 0o022) !== 0) return null;
    if (typeof process.getuid === 'function' && info.uid !== process.getuid()) return null;
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    if (parsed === null || typeof parsed !== 'object' || parsed.v !== 2) return null;
    const { enable, restart } = parsed;
    const enableOk =
      enable === null ||
      (typeof enable === 'object' && typeof enable.expect === 'string' && enable.expect !== '');
    const restartOk =
      restart === null ||
      (typeof restart === 'object' &&
        typeof restart.invocation === 'string' &&
        restart.invocation !== '');
    if (!enableOk || !restartOk) return null;
    return {
      enable: enable && { expect: enable.expect },
      restart: restart && { invocation: restart.invocation },
    };
  } catch {
    return null;
  }
}

/** Write `content` to `file` by rename, from a fresh temporary file only this call created. */
async function writeFileAtomic(file, content, mode) {
  const tmp = `${file}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, content, { encoding: 'utf8', mode, flag: 'wx' });
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

/** Record what is still owed; with nothing owed, remove the record. */
async function writePanelUnitPending(label, pending) {
  const file = panelUnitPendingPath(label);
  if (pending.enable === null && pending.restart === null) {
    await rm(file, { force: true });
    return;
  }
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFileAtomic(
    file,
    `${JSON.stringify({ v: 2, ...pending, at: new Date().toISOString() })}\n`,
    0o600,
  );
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
 * Those steps are recorded before the new unit is renamed in
 * ({@link panelUnitPendingPath}), so a step that failed is retried by the
 * next refresh although the file is current — a re-enable only while the
 * unit's enablement is as it was (one a user disabled stays disabled), a
 * restart only while the panel still runs under its invocation from before
 * the rewrite (a restart launched but failed is launched again; one that
 * took place is confirmed, and the record removed). A
 * unit that differs from what an earlier version wrote in more than those
 * fields was edited by hand: it is kept beside the new one as
 * `<unit>.bak`, and `backup` names it — customisation belongs in a drop-in
 * (`<unit>.d/*.conf`), which a refresh never touches. A unit that is
 * missing or current, with nothing owed, is left alone; one whose
 * `ExecStart=` lamaste-agent did not write is refused. Linux only.
 *
 * @param {string} label - Agent label
 * @param {{ restart?: (label: string) => Promise<unknown> } & PanelUnitOptions} [deps]
 * @returns {Promise<{ rewritten: boolean, reenabled: boolean, restarted: boolean, pruned: string[], backup: string | null }>}
 */
export async function refreshPanelServiceUnit(
  label,
  { restart = restartPanelService, tlsHelperHome } = {},
) {
  const unchanged = {
    rewritten: false,
    reenabled: false,
    restarted: false,
    pruned: [],
    backup: null,
  };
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
  const desired = generatePanelSystemdUnit(label, port, agentdPath, tlsHelperHome);
  const unit = panelSystemdUnitName(label);

  if (content === desired) {
    const owed = await readPanelUnitPending(label);
    if (owed === null) return unchanged;
    const done = await completePanelUnitSteps(label, unit, owed, {
      retry: true,
      restartPanel: restart,
    });
    return { rewritten: false, ...done, backup: null };
  }

  const enabledState = await systemctlAnswer(['is-enabled', unit]);
  const active = (await systemctlAnswer(['is-active', unit])) === 'active';
  const runningAs = active ? await panelInvocation(unit) : '';

  let backup = null;
  if (!earlierPanelSystemdUnits(label, port, agentdPath).includes(content)) {
    backup = `${filePath}.bak`;
    await writeFileAtomic(backup, content, 0o600);
  }

  const owed = {
    enable: enabledState === 'enabled' ? { expect: enabledState } : null,
    // A running panel whose invocation cannot be read is restarted now and
    // owes no confirmation: nothing would tell a later refresh it happened.
    restart: active && runningAs !== '' ? { invocation: runningAs } : null,
  };
  await writePanelUnitPending(label, owed);
  await ensurePanelUnitPaths(label, tlsHelperHome);
  await writeFileAtomic(filePath, desired, 0o644);
  const done = await completePanelUnitSteps(label, unit, owed, {
    retry: false,
    restartNow: active,
    restartPanel: restart,
  });
  return { rewritten: true, ...done, backup };
}

/**
 * The one link an earlier version made that the current unit's `[Install]`
 * no longer names: `multi-user.target.wants/<unit>` in the user unit
 * directory, which units written before 4.3 were enabled into (a target a
 * user manager does not have). Removed when it is a symbolic link; any other
 * link to the unit — one a user added (`systemctl --user add-wants …`) — is
 * left alone.
 *
 * @returns {Promise<string[]>} the links removed
 */
async function removeEarlierPanelLinks(label, unit) {
  const link = path.join(
    path.dirname(panelSystemdUnitPath(label)),
    'multi-user.target.wants',
    unit,
  );
  let info;
  try {
    info = await lstat(link);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  if (!info.isSymbolicLink()) return [];
  await unlink(link);
  return [link];
}

/** The panel's systemd `InvocationID` (a new one at each start), or '' when it has none. */
async function panelInvocation(unit) {
  return systemctlAnswer(['show', '--property=InvocationID', '--value', unit]);
}

/**
 * The steps a rewritten unit is owed, the record kept current after each
 * one, so a step that throws leaves exactly what is still owed for the
 * next refresh. On a retry (`retry`), an enable is owed only while the
 * unit's enablement is what the record expected, and a restart only while
 * the panel runs under the invocation it ran under before the rewrite.
 *
 * @returns {Promise<{ reenabled: boolean, restarted: boolean }>}
 */
async function completePanelUnitSteps(
  label,
  unit,
  owed,
  { retry, restartNow = false, restartPanel },
) {
  const record = { enable: owed.enable, restart: owed.restart };
  await runUserSystemctl(['daemon-reload']);

  let reenabled = false;
  /** @type {string[]} */
  let pruned = [];
  if (record.enable) {
    if (retry && (await systemctlAnswer(['is-enabled', unit])) !== record.enable.expect) {
      // Someone changed the unit's enablement since: theirs stands.
      record.enable = null;
    } else {
      // enable links the unit per the new [Install]; then the link a pre-4.3
      // [Install] made (multi-user.target.wants/, a target a user manager
      // does not have) goes. The unit stays enabled throughout.
      await runUserSystemctl(['enable', unit]);
      pruned = await removeEarlierPanelLinks(label, unit);
      if (pruned.length > 0) await runUserSystemctl(['daemon-reload']);
      reenabled = true;
      record.enable = null;
    }
    await writePanelUnitPending(label, record);
  }

  let restarted = false;
  if (record.restart) {
    const active = (await systemctlAnswer(['is-active', unit])) === 'active';
    const now = active ? await panelInvocation(unit) : '';
    if (!active) {
      // Stopped: it starts with the current unit, no restart owed.
      record.restart = null;
    } else if (now === '') {
      // Running, but its invocation could not be read: unknown — neither
      // done nor owed for certain. Nothing is restarted; the record stays
      // for the next refresh to decide.
    } else if (now !== record.restart.invocation) {
      // Started after the rewrite: the restart is done.
      record.restart = null;
    } else {
      await restartPanel(label);
      restarted = true;
    }
    await writePanelUnitPending(label, record);
  } else if (restartNow) {
    await restartPanel(label);
    restarted = true;
  }
  return { reenabled, restarted, pruned };
}

/**
 * The directories the panel unit names in `ReadWritePaths`, made (0700)
 * before a unit naming them is written: systemd's namespace needs them to
 * exist when the unit starts (the helper's carries `-`, so one removed later
 * does not fail it, and the helper makes it again).
 *
 * The helper's directory is made and repaired by the helper's own code (core
 * `prepareTlsHelperCacheDir`): its locator drops the group and other write
 * bits an older Lamaste left on `.lamalibre` and `lamaste`, but inside the
 * unit those parents are read-only (`ProtectSystem=strict`), so the repair
 * has to happen here or agentd's calls would be `absent:cache` and take
 * curl. A directory the repair cannot make usable (another owner, a home
 * others can write to) is said, not fatal: the panel still runs, on curl.
 *
 * Exported for the unit sandbox test, which runs the helper's locator under
 * systemd before and after it.
 *
 * @param {string} label
 * @param {string} [tlsHelperHome]
 */
export async function ensurePanelUnitPaths(label, tlsHelperHome) {
  await mkdir(agentLogsDir(label), { recursive: true, mode: 0o700 });
  await mkdir(agentDataDir(label), { recursive: true, mode: 0o700 });
  const helper = prepareTlsHelperCacheDir(
    tlsHelperHome === undefined ? {} : { home: tlsHelperHome },
  );
  if (helper.status === 'unusable') {
    process.stderr.write(
      `  Note: the lamaste-tls helper cannot keep its copy for the panel service: ${helper.detail}.\n` +
        '        The panel calls the relay through curl until this is fixed; `lamaste-agent tls-check` reports it.\n',
    );
  }
}

async function writePanelSystemdUnit(content, label, tlsHelperHome) {
  await ensurePanelUnitPaths(label, tlsHelperHome);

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
