import { execa } from 'execa';
import { writeFile, readFile, mkdir, cp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { generateServiceUnit, generateSudoersContent } from '../lib/service-config.js';
import { lookupId } from '../lib/accounts.js';
import { ensureBackendCookieMap } from '../lib/backend-cookie.js';
import { ensureRequestPrivacyConf } from '../lib/request-privacy.js';
import {
  ensureHttpRedirect,
  ensureHttpsDefault,
  isDuplicateDefaultServer,
} from '../lib/http-redirect.js';
import { refreshIpPanelVhost } from '../lib/ip-panel-vhost.js';
import { generateCertHelpPage } from '../lib/cert-help-page.js';
import { ensureRootOwnedInstallDir, removeTree, writeFileNoFollow } from '../lib/ownership.js';
import { provisionRelayServices } from '../lib/relay-services.js';
import { installSudoersFile, installSudoersWrappers } from '../lib/wrappers.js';
import {
  MIN_NODE_VERSION,
  NODE_BIN,
  installNodeFromNodeSource,
  installedNodeVersion,
  nodeTooNewError,
  nodeVersionSupported,
  nodeVersionTooNew,
} from '../lib/node-version.js';
import { assertNginxSubModule } from '../lib/nginx-modules.js';
import { deployGatekeeperPackage } from './gatekeeper.js';
import { GATEKEEPER_SERVICE, checkGatekeeper, startGatekeeper } from '../lib/gatekeeper-service.js';
import { deployServerdPackage } from './panel.js';
import { lamalibreNpmEnv, lamalibreRegistry } from '../lib/registry.js';
import { autheliaReady } from '@lamalibre/lamaste/server';
import { checkUsersReload } from '../lib/users-reload-check.js';
import { deployVendoredTlsHelper } from '../lib/tls-helper.js';

const GATEKEEPER_UNIT = `/etc/systemd/system/${GATEKEEPER_SERVICE}.service`;

async function isActive(service) {
  try {
    const { stdout } = await execa('systemctl', ['is-active', service]);
    return stdout.trim() === 'active';
  } catch {
    return false;
  }
}

/**
 * Read the installed serverd's package.json version, or null if not found.
 * @param {string} installDir
 * @returns {Promise<string | null>}
 */
async function getInstalledVersion(installDir) {
  try {
    const pkgPath = join(installDir, 'serverd', 'package.json');
    const raw = await readFile(pkgPath, 'utf8');
    return JSON.parse(raw).version || null;
  } catch {
    return null;
  }
}

/**
 * The version of the panel server this installer carries (vendor/serverd,
 * bundled at pack time), or null if it cannot be read.
 * @param {string} vendorDir
 * @returns {Promise<string | null>}
 */
async function getVendorVersion(vendorDir) {
  try {
    const raw = await readFile(join(vendorDir, 'serverd', 'package.json'), 'utf8');
    return JSON.parse(raw).version || null;
  } catch {
    return null;
  }
}

/**
 * Panel redeployment subtasks — the upgrade path, also run by the panel's
 * self-update (`lamaste-priv self-update`). Updates the panel, CLI, UI, docs
 * and gatekeeper; installs the pinned chisel and Authelia releases, their
 * units, the sudoers rules and the programs they name; restarts what
 * changed. Does not touch OS hardening or mTLS certs. Of the panel's
 * vhosts it refreshes only the IP-based one, which it installed and the
 * panel cannot write (its text; the panel's 2FA owns its link) — the panel
 * reconciles the others itself when it starts. Before anything else
 * changes, it installs the nginx map those vhosts take the backends'
 * `Cookie` from (Authelia's session cookie stripped): a relay whose nginx
 * refuses it stops here, with the running panel untouched.
 *
 * Runs as root and may be started by a compromised panel, so it never
 * writes through a path the lamaste user controls (see lib/ownership.js).
 *
 * @param {object} ctx  Shared installer context.
 * @param {object} task Parent Listr2 task reference.
 * @returns {import('listr2').ListrTask[]}
 */
/**
 * The panel's health over loopback HTTP (no certificate: serverd's own
 * listener on 127.0.0.1:3100), parsed.
 *
 * @returns {Promise<Record<string, unknown>>}
 */
async function panelHealth() {
  const { stdout } = await execa('curl', [
    '-s',
    '--max-time',
    '5',
    'http://127.0.0.1:3100/api/health',
  ]);
  return JSON.parse(stdout);
}

export function redeployTasks(ctx, task) {
  const installDir = ctx.installDir;
  const configDir = ctx.configDir;

  // This installer's own release: serverd, the CLI, server-ui, gatekeeper, docs
  const thisFile = fileURLToPath(import.meta.url);
  const vendorDir = join(dirname(thisFile), '..', '..', 'vendor');

  return task.newListr([
    {
      title: 'Checking versions',
      task: async (_ctx, subtask) => {
        const installed = await getInstalledVersion(installDir);
        const target = await getVendorVersion(vendorDir);
        // Refuses here, before anything changes, when root's npm
        // configuration routes @lamalibre to npmjs.
        const registry = await lamalibreRegistry();
        ctx.installedVersion = installed;
        ctx.vendorVersion = target;
        // First, while the running panel is untouched: the panel this
        // redeploy starts writes every auth vhost with `sub_filter`, which
        // an nginx without the sub module refuses. Fatal — a relay whose
        // nginx lacks it keeps the version it runs (lib/nginx-modules.js).
        const nginxVersion = await assertNginxSubModule();
        subtask.output = `Installed: ${installed || 'unknown'} → ${target || 'unknown'}; @lamalibre from ${registry}; ${nginxVersion}`;
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: "Keeping Authelia's session cookie from tunnel backends",
      task: async (_ctx, subtask) => {
        // First, while the running panel is untouched: the panel this
        // redeploy starts renders every tunnel and agent-panel vhost with
        // `proxy_set_header Cookie $lamaste_backend_cookie;`, which nginx
        // refuses without the map. Fatal — a relay whose nginx rejects it
        // keeps the version it runs.
        const { changed } = await ensureBackendCookieMap();
        subtask.output = changed
          ? 'nginx map installed: backends never receive the authelia_session cookie'
          : 'nginx map already in place';
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Keeping queries out of the access log and Authelia',
      task: async (_ctx, subtask) => {
        // Also while the running panel is untouched: the installer's own
        // sites refreshed below and every vhost the panel this redeploy
        // starts re-renders log with `access_log … lamaste_noquery;`, and
        // the locations that ask Authelia name `$lamaste_request_path` —
        // nginx refuses both without this file. Fatal, as the map above.
        const { changed } = await ensureRequestPrivacyConf();
        subtask.output = changed
          ? 'nginx logs the path of a request, never its query or referrer'
          : 'nginx log format already in place';
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Stopping panel services',
      task: async (_ctx, subtask) => {
        const panelActive = await isActive('lamalibre-lamaste-serverd');
        if (panelActive) await execa('systemctl', ['stop', 'lamalibre-lamaste-serverd']);
        // Gatekeeper runs from the install directory, which may be replaced.
        ctx.gatekeeperWasActive = await isActive(GATEKEEPER_SERVICE);
        if (ctx.gatekeeperWasActive) await execa('systemctl', ['stop', GATEKEEPER_SERVICE]);
        subtask.output = panelActive ? 'Services stopped' : 'Panel was not running';
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Securing the install directory',
      task: async (_ctx, subtask) => {
        // Earlier versions gave the install directory to the lamaste user.
        // Code root runs (the lamaste-server CLI) and code the panel runs
        // must not be writable by the panel: the old tree is moved aside,
        // every component is redeployed into a fresh root-owned directory,
        // and the old tree is removed at the end.
        const { previous } = await ensureRootOwnedInstallDir(installDir);
        ctx.previousInstallDir = previous;
        subtask.output = previous
          ? `Moved the lamaste-owned tree aside (${previous}); redeploying into a root-owned directory`
          : 'Install directory is root-owned';
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Checking Node.js',
      task: async (_ctx, subtask) => {
        // NodeSource's 22.x line moves on its own; the relay needs at least
        // MIN_NODE_VERSION (the hook runner's sandbox uses the stable
        // permission model). A full install checks this too; a redeploy is
        // where an existing relay gets the upgrade.
        const version = await installedNodeVersion();
        if (version !== null && nodeVersionSupported(version)) {
          subtask.output = `Node.js ${version}`;
          return;
        }
        if (version !== null && nodeVersionTooNew(version)) throw nodeTooNewError(version);
        await execa('apt-get', ['update']);
        await installNodeFromNodeSource((line) => {
          subtask.output = line;
        });
        const upgraded = await installedNodeVersion();
        if (upgraded === null || !nodeVersionSupported(upgraded)) {
          throw new Error(
            `Expected Node.js ${MIN_NODE_VERSION}+ at ${NODE_BIN} after the upgrade, got ${upgraded ?? 'none'}`,
          );
        }
        subtask.output = `Node.js upgraded to ${upgraded}`;
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Updating serverd',
      task: async (_ctx, subtask) => {
        // From this installer's own vendor/ — the release it was started
        // for (`create-lamaste@<version>`), never whatever a registry
        // calls latest.
        subtask.output = 'Copying serverd files and installing production dependencies...';
        const version = await deployServerdPackage(vendorDir, installDir);
        subtask.output = `Panel server updated to ${version}`;
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Updating lamaste-server CLI',
      task: async (_ctx, subtask) => {
        // Deploy the operational CLI from the bundled vendor directory —
        // the redeploy path installs the CLI version that shipped with
        // this create-lamaste release rather than querying npm again.
        // Matches the full-install deploy in tasks/panel.js; also
        // (re)installs the lamaste-reset-admin shim so recovery is
        // available even if the shim drifted.
        const cliSrc = join(vendorDir, 'server');
        const cliDest = join(installDir, 'server');

        if (!existsSync(cliSrc)) {
          subtask.output =
            'lamaste-server CLI not bundled — skipping (upgrade create-lamaste to fix)';
          return;
        }

        await mkdir(cliDest, { recursive: true });
        await cp(join(cliSrc, 'package.json'), join(cliDest, 'package.json'), { force: true });
        await rm(join(cliDest, 'bin'), { recursive: true, force: true });
        await rm(join(cliDest, 'src'), { recursive: true, force: true });
        await cp(join(cliSrc, 'bin'), join(cliDest, 'bin'), { recursive: true, force: true });
        await cp(join(cliSrc, 'src'), join(cliDest, 'src'), { recursive: true, force: true });

        subtask.output = 'Installing lamaste-server CLI dependencies...';
        await execa('npm', ['install', '--production', '--ignore-scripts'], {
          cwd: cliDest,
          env: await lamalibreNpmEnv(),
        });

        // The TLS helper the CLI presents the admin certificate through, as
        // the full install places it (tasks/panel.js).
        const helper = await deployVendoredTlsHelper(vendorDir, cliDest);
        const helperLine = helper.placed
          ? `TLS helper ${helper.detail}`
          : `TLS helper not placed from this installer (${helper.detail}); \`lamaste-server tls-check\` shows the transport in use`;

        const serverBin = join(cliDest, 'bin', 'lamaste-server.js');
        await execa('chmod', ['+x', serverBin]);
        await execa('ln', ['-sf', serverBin, '/usr/local/bin/lamaste-server']);

        const shimPath = '/usr/local/bin/lamaste-reset-admin';
        const shim = [
          '#!/usr/bin/env bash',
          '# Shim installed by create-lamaste: delegates to lamaste-server CLI.',
          'exec /usr/local/bin/lamaste-server reset-admin "$@"',
          '',
        ].join('\n');
        await writeFile(shimPath, shim, { mode: 0o755 });

        subtask.output = `lamaste-server CLI updated; lamaste-reset-admin shim refreshed; ${helperLine}`;
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Updating server-ui',
      task: async (_ctx, subtask) => {
        const clientSrc = join(vendorDir, 'server-ui');
        const clientDest = join(installDir, 'server-ui');

        if (!existsSync(clientSrc)) {
          throw new Error(
            `Panel client source not found at ${clientSrc}. Ensure the package is intact.`,
          );
        }

        const prebuiltDist = join(clientSrc, 'dist');
        if (!existsSync(join(prebuiltDist, 'index.html'))) {
          throw new Error(
            'Pre-built lamaste-server-ui dist not found. The package may be corrupted.',
          );
        }

        subtask.output = 'Copying lamaste-server-ui dist...';
        await mkdir(clientDest, { recursive: true });
        const distDest = join(clientDest, 'dist');
        await rm(distDest, { recursive: true, force: true });
        await cp(prebuiltDist, distDest, { recursive: true });

        subtask.output = 'Panel client updated';
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Updating documentation',
      task: async (_ctx, subtask) => {
        const docsSrc = join(vendorDir, 'docs');
        const docsDest = join(installDir, 'docs');

        if (existsSync(docsSrc)) {
          subtask.output = 'Copying version-stamped docs...';
          await rm(docsDest, { recursive: true, force: true });
          await cp(docsSrc, docsDest, { recursive: true });
          subtask.output = 'Documentation updated';
        } else {
          subtask.output = 'No bundled docs found — skipping';
        }
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Updating gatekeeper',
      task: async (_ctx, subtask) => {
        ctx.gatekeeperDeployed = await deployGatekeeperPackage(vendorDir, installDir);
        subtask.output = ctx.gatekeeperDeployed
          ? 'Gatekeeper updated'
          : 'Gatekeeper not bundled — skipping';
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Updating certificate help page',
      task: async (_ctx, subtask) => {
        const helpDir = join(installDir, 'lamaste-server-ui');
        await mkdir(helpDir, { recursive: true });
        await writeFile(join(helpDir, 'cert-help.html'), generateCertHelpPage(ctx));
        subtask.output = 'Certificate help page written';
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Updating panel configuration',
      task: async (_ctx, subtask) => {
        const configPath = join(configDir, 'panel.json');

        if (!existsSync(configPath)) {
          subtask.output = 'No existing config — skipping (full install needed)';
          return;
        }

        subtask.output = 'Merging configuration...';
        const existing = JSON.parse(await readFile(configPath, 'utf8'));

        const config = {
          ...existing,
          ip: ctx.ip,
          dataDir: configDir,
          staticDir: join(installDir, 'server-ui', 'dist'),
        };

        // The config directory belongs to lamaste: write a fresh file and
        // rename it into place, never through what is already there.
        await writeFileNoFollow(configPath, JSON.stringify(config, null, 2) + '\n', {
          mode: 0o600,
          uid: await lookupId('user', 'lamaste'),
          gid: await lookupId('group', 'lamaste'),
        });

        subtask.output = 'Configuration updated';
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Updating chisel and Authelia',
      task: async (_ctx, subtask) => {
        // Authelia is stopped while its files change hands (earlier versions
        // ran it as root: a root process writing its database during the
        // migration would leave root-owned files the new account cannot
        // open) and while its binary is replaced; it is started again below.
        ctx.autheliaWasActive = await isActive('authelia');
        if (ctx.autheliaWasActive) await execa('systemctl', ['stop', 'authelia']);
        const result = await provisionRelayServices(ctx, (line) => {
          subtask.output = line;
        });
        ctx.chiselChanged = result.chiselChanged;
        subtask.output = 'chisel and Authelia up to date';
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Updating systemd unit and sudoers',
      task: async (_ctx, subtask) => {
        subtask.output = 'Writing systemd service unit...';
        const serviceUnit = generateServiceUnit({ installDir, configDir });
        await writeFile('/etc/systemd/system/lamalibre-lamaste-serverd.service', serviceUnit);

        // The programs the sudoers rules name go in first; retired ones go.
        await installSudoersWrappers(join(dirname(thisFile), '..', '..', 'scripts'), (line) => {
          subtask.output = line;
        });

        subtask.output = 'Writing sudoers rules...';
        await installSudoersFile(generateSudoersContent());

        subtask.output = 'Systemd unit and sudoers updated';
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Redirecting plain HTTP to HTTPS',
      task: async (_ctx, subtask) => {
        // Not fatal: another site on this machine may already own port 80's
        // default server. The relay works without the redirect.
        try {
          const { changed } = await ensureHttpRedirect();
          subtask.output = changed
            ? 'Port 80 now redirects every host to https://'
            : 'Port 80 redirect already in place';
        } catch (err) {
          if (!isDuplicateDefaultServer(err, 80)) throw err;
          subtask.skip(`Skipped — another site owns port 80's default server:\n${err.message}`);
        }
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Refusing unknown hostnames over HTTPS',
      task: async (_ctx, subtask) => {
        // Not fatal: nginx refuses it only when another site already owns
        // port 443's default server — which then, not one of the relay's
        // sites, answers names no site serves.
        try {
          const { changed } = await ensureHttpsDefault();
          subtask.output = changed
            ? 'Port 443 now refuses every hostname no site serves at the TLS handshake'
            : 'HTTPS catch-all already in place';
        } catch (err) {
          // The panel raises it to the administrators (lib/https-catch-all.js).
          if (!isDuplicateDefaultServer(err, 443)) throw err;
          subtask.skip(`Skipped — another site owns port 443's default server:\n${err.message}`);
        }
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Refreshing the IP panel vhost',
      task: async (_ctx, subtask) => {
        // Not fatal: the panel keeps working on the vhost it had.
        try {
          const { changed } = await refreshIpPanelVhost(ctx.pkiDir);
          subtask.output = changed
            ? 'IP panel vhost brought up to date'
            : 'IP panel vhost already up to date (or not installed)';
        } catch (err) {
          subtask.skip(`Skipped — ${err.message}`);
        }
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Reloading systemd and restarting panel',
      task: async (_ctx, subtask) => {
        subtask.output = 'Reloading systemd daemon...';
        await execa('systemctl', ['daemon-reload']);

        // A new binary or unit takes effect on restart. try-restart leaves a
        // service that is not running (not yet onboarded, or held down by the
        // panel's fail-closed reconciliation) alone.
        if (ctx.chiselChanged) {
          subtask.output = 'Restarting chisel...';
          await execa('systemctl', ['try-restart', 'chisel']);
        }
        if (ctx.autheliaWasActive) {
          subtask.output = 'Starting Authelia...';
          await execa('systemctl', ['start', 'authelia']);
          // systemctl returns when the process is spawned; the panel, which
          // starts next, talks to Authelia at once.
          if (!(await autheliaReady(execa))) {
            throw new Error(
              'Authelia is not serving requests after the redeploy — see journalctl -u authelia',
            );
          }
        }
        // Gatekeeper is started whenever it is installed — not only when it
        // was running before. Every authenticated or restricted tunnel, every
        // web-surface shell and every page's sign-in redirect asks it, so a
        // relay whose Gatekeeper is installed but stopped answers those with
        // errors: no state of the relay wants it down. (The guard copied
        // Authelia's, which is not running before onboarding; Gatekeeper is
        // enabled and started by every fresh install.) Best effort and before
        // the panel, which talks to it: nothing here may keep the panel from
        // starting — the last step checks and reports (lib/gatekeeper-service.js).
        // A masked unit is left alone; a relay that predates Gatekeeper has
        // no unit and is left as it is.
        if ((ctx.gatekeeperDeployed || ctx.gatekeeperWasActive) && existsSync(GATEKEEPER_UNIT)) {
          subtask.output = 'Starting gatekeeper...';
          ctx.gatekeeperStart = await startGatekeeper();
        }

        subtask.output = 'Starting lamalibre-lamaste-serverd...';
        await execa('systemctl', ['start', 'lamalibre-lamaste-serverd']);

        subtask.output = 'Waiting for service to start...';
        await sleep(3000);

        const { stdout: status } = await execa('systemctl', [
          'is-active',
          'lamalibre-lamaste-serverd',
        ]);
        if (status.trim() !== 'active') {
          const { stdout: logs } = await execa('journalctl', [
            '-u',
            'lamalibre-lamaste-serverd',
            '--no-pager',
            '-n',
            '20',
          ]);
          throw new Error(
            `Panel service failed to start. Status: ${status.trim()}\nRecent logs:\n${logs}`,
          );
        }

        subtask.output = 'Running health check...';
        try {
          const health = await panelHealth();
          subtask.output = `Panel running. Health: ${JSON.stringify(health)}`;
        } catch (error) {
          const { stdout: logs } = await execa('journalctl', [
            '-u',
            'lamalibre-lamaste-serverd',
            '--no-pager',
            '-n',
            '20',
          ]);
          throw new Error(`Panel health check failed.\nRecent logs:\n${logs}\n${error.message}`);
        }
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Removing the previous install directory',
      skip: () => (ctx.previousInstallDir ? false : 'Nothing to remove'),
      task: async (_ctx, subtask) => {
        // coreutils rm: does not follow symlinks the old (lamaste-owned) tree holds.
        await removeTree(ctx.previousInstallDir);
        subtask.output = `Removed ${ctx.previousInstallDir}`;
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Checking that the panel reads Authelia reloading users.yml',
      task: async (_ctx, subtask) => {
        // With the panel serving (before Gatekeeper's check, the last): it wrote users.yml at start and waited
        // for Authelia's reload line (lib/users-reload-check.js) — an Authelia
        // kept newer than the pin is checked here, line format and all.
        const report = await checkUsersReload({ fetchHealth: panelHealth });
        if (!report.ok) throw new Error(report.message);
        subtask.output = report.message;
      },
      rendererOptions: { persistentOutput: true },
    },
    {
      title: 'Checking gatekeeper',
      skip: () => (ctx.gatekeeperStart ? false : 'Gatekeeper not installed by this redeploy'),
      task: async (_ctx, subtask) => {
        // Last, with the panel serving: a Gatekeeper that is masked, will not
        // start or does not answer its health check fails this step — the
        // redeploy ends with that error — and nothing else.
        const report = await checkGatekeeper(ctx.gatekeeperStart);
        if (!report.ok) throw new Error(report.message);
        subtask.output = report.warning ? `${report.message}. ${report.warning}` : report.message;
      },
      rendererOptions: { persistentOutput: true },
    },
  ]);
}
