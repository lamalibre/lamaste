import path from 'node:path';
import { Listr } from 'listr2';
import chalk from 'chalk';
import {
  assertSupportedPlatform,
  requireAgentConfig,
  updateAgentConfig,
  readPluginRegistry,
  agentPluginsFile,
  resolveInstalledAgentCli,
  installSyncService,
} from '@lamalibre/lamaste/agent';
import { curlAuthenticatedJson } from '../lib/panel-api.js';
import { convergeWithPanel, describeConverge } from '../lib/converge.js';
import { refreshPanelServiceUnit } from '../lib/panel-service.js';

/**
 * Converge with the panel now and restart the tunnel client, and make sure
 * the sync timer is installed (agents set up before it existed get it here).
 * The timer applies tunnel changes within 30 seconds on its own; `update` is
 * for applying one immediately.
 * @param {{ label: string }} options
 */
export async function runUpdate({ label }) {
  assertSupportedPlatform();

  const config = await requireAgentConfig(label);
  // The sync timer must run an installed program — fail before changing anything.
  const program = await resolveInstalledAgentCli(process.argv[1]);

  const ctx = { result: null };

  const tasks = new Listr(
    [
      {
        title: 'Converging with the panel',
        task: async (_ctx, task) => {
          const { result } = await convergeWithPanel(label, { forceRestart: true });
          ctx.result = result;
          task.output = describeConverge(result);
        },
        rendererOptions: { persistentOutput: true },
      },
      {
        title: 'Installing the sync timer',
        task: async (_ctx, task) => {
          await installSyncService(label, program);
          task.output = 'Tunnel changes on the panel apply within 30 seconds';
        },
        rendererOptions: { persistentOutput: true },
      },
      {
        // A panel unit an older version wrote is brought up to this one's:
        // its sandbox (5.0: PrivateTmp=yes, and the curl probe works within
        // its writable paths) and, before 4.3, its install target.
        title: 'Checking the panel service unit',
        task: async (_ctx, task) => {
          let outcome;
          try {
            outcome = await refreshPanelServiceUnit(label);
          } catch (err) {
            // The tunnels are converged already; a unit that cannot be
            // checked is reported, not a failed update.
            task.skip(
              `Could not check the panel unit: ${err instanceof Error ? err.message : err}`,
            );
            return;
          }
          const { rewritten, reenabled, restarted, pruned, backup } = outcome;
          if (!rewritten && !reenabled && !restarted) {
            task.skip('Panel unit is current');
            return;
          }
          task.output = [
            rewritten ? 'Panel unit rewritten' : 'Panel unit current; finishing its last refresh',
            reenabled ? 'enabled into default.target' : null,
            pruned.length > 0 ? `removed the earlier link ${pruned.join(', ')}` : null,
            restarted ? 'panel restarting' : null,
            backup
              ? `your edits are kept in ${backup} (put customisation in a drop-in, ${path.basename(backup, '.bak')}.d/*.conf)`
              : null,
          ]
            .filter(Boolean)
            .join('; ');
        },
        rendererOptions: { persistentOutput: true },
      },
      {
        title: 'Saving configuration',
        task: async () => {
          await updateAgentConfig(label, (current) => {
            current.updatedAt = new Date().toISOString();
          });
        },
      },
      {
        title: 'Reporting installed plugins',
        task: async (_ctx, task) => {
          const registry = await readPluginRegistry(agentPluginsFile(label));
          const enabledPlugins = registry.plugins.filter((p) => p.status === 'enabled');
          if (enabledPlugins.length === 0) {
            task.skip('No enabled plugins');
            return;
          }
          const pluginReport = enabledPlugins.map((p) => ({
            name: p.name,
            version: p.version,
            capabilities: p.capabilities || [],
          }));
          try {
            await curlAuthenticatedJson(config, [
              '-X',
              'POST',
              '-H',
              'Content-Type: application/json',
              '-d',
              JSON.stringify({ plugins: pluginReport }),
              `${config.panelUrl}/api/agents/plugins/report`,
            ]);
            task.output = `Reported ${enabledPlugins.length} plugin(s)`;
          } catch {
            task.skip('Server does not support plugin reporting yet');
          }
        },
        rendererOptions: { persistentOutput: true },
      },
    ],
    {
      renderer: 'default',
      rendererOptions: { collapseSubtasks: false },
      exitOnError: true,
    },
  );

  await tasks.run();

  console.log('');
  console.log(chalk.green(`  Agent "${label}" updated successfully.`));
  if (ctx.result) {
    console.log(chalk.dim(`  ${describeConverge(ctx.result)}`));
    for (const warning of ctx.result.warnings) console.log(chalk.yellow(`  ${warning}`));
  }
  console.log('');
}
