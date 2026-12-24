import { execa } from 'execa';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Whether the panel serves after `systemctl start` — the fresh install's
 * and the redeploy's one wait for it.
 *
 * The unit is `Type=simple`: `systemctl start` returns once the process is
 * spawned, and how long serverd then takes to listen depends on the
 * machine and on what starts beside it (a redeploy starts Authelia and
 * Gatekeeper just before it, on a small VPS several seconds). A fixed
 * sleep followed by one health request failed a redeploy whose panel came
 * up a few seconds later. So the wait polls: the unit's state on every
 * round (a unit that fails — a crash at start — ends the wait at once,
 * nothing comes of waiting longer) and the health endpoint, until it
 * answers or the deadline passes.
 */

export const PANEL_UNIT = 'lamalibre-lamaste-serverd';
export const PANEL_HEALTH_URL = 'http://127.0.0.1:3100/api/health';
/** How long the panel may take to answer its health check after its start. */
export const PANEL_READY_TIMEOUT_MS = 90_000;
const POLL_MS = 500;

/**
 * The unit's state as `systemctl is-active` prints it (`active`,
 * `activating`, `failed`, `inactive`, …). Never throws.
 *
 * @param {{ run?: typeof execa }} [deps]
 * @returns {Promise<string>}
 */
export async function panelUnitState({ run = execa } = {}) {
  const { stdout } = await run('systemctl', ['is-active', PANEL_UNIT], { reject: false });
  return String(stdout ?? '').trim() || 'unknown';
}

/**
 * The panel's health over loopback HTTP (no certificate: serverd's own
 * listener on 127.0.0.1:3100), parsed. Throws while it does not answer.
 *
 * @param {{ run?: typeof execa }} [deps]
 * @returns {Promise<Record<string, unknown>>}
 */
export async function panelHealth({ run = execa } = {}) {
  const { stdout } = await run('curl', ['-s', '--max-time', '5', PANEL_HEALTH_URL]);
  const health = JSON.parse(stdout);
  if (health === null || typeof health !== 'object' || Array.isArray(health)) {
    throw new Error(`unexpected health answer: ${String(stdout).slice(0, 200)}`);
  }
  return health;
}

/**
 * Wait until the panel answers its health check.
 *
 * `{ ok: true, health }` as soon as it answers; `{ ok: false, reason:
 * 'failed', state }` when the unit is no longer starting or running
 * (`failed`, `inactive`) — checked before each request, so a panel that
 * crashed at start is reported at once; `{ ok: false, reason: 'timeout',
 * state, error }` when the deadline passes first, with the last health
 * request's error.
 *
 * @param {{ unitState?: () => Promise<string>, fetchHealth?: () => Promise<Record<string, unknown>>,
 *   wait?: (ms: number) => Promise<unknown>, now?: () => number, timeoutMs?: number, intervalMs?: number }} [deps]
 * @returns {Promise<{ ok: true, health: Record<string, unknown> }
 *   | { ok: false, reason: 'failed' | 'timeout', state: string, error?: string }>}
 */
export async function waitForPanel({
  unitState = panelUnitState,
  fetchHealth = panelHealth,
  wait = sleep,
  now = Date.now,
  timeoutMs = PANEL_READY_TIMEOUT_MS,
  intervalMs = POLL_MS,
} = {}) {
  const deadline = now() + timeoutMs;
  let lastError = '';
  for (;;) {
    const state = await unitState();
    if (state !== 'active' && state !== 'activating' && state !== 'reloading') {
      return { ok: false, reason: 'failed', state };
    }
    try {
      return { ok: true, health: await fetchHealth() };
    } catch (err) {
      lastError = String(err?.message ?? err);
    }
    if (now() >= deadline) return { ok: false, reason: 'timeout', state, error: lastError };
    await wait(intervalMs);
  }
}

/**
 * Wait for the panel and turn a failure into the step's error, with the
 * unit's recent logs. Returns the health answer.
 *
 * @param {{ run?: typeof execa } & Parameters<typeof waitForPanel>[0]} [deps]
 * @returns {Promise<Record<string, unknown>>}
 */
export async function assertPanelReady(deps = {}) {
  const run = deps.run ?? execa;
  const result = await waitForPanel(deps);
  if (result.ok) return result.health;
  const { stdout: logs } = await run('journalctl', ['-u', PANEL_UNIT, '--no-pager', '-n', '20'], {
    reject: false,
  });
  const timeoutMs = deps.timeoutMs ?? PANEL_READY_TIMEOUT_MS;
  if (result.reason === 'failed') {
    throw new Error(
      `Panel service failed to start. Status: ${result.state}\nRecent logs:\n${logs ?? ''}`,
    );
  }
  throw new Error(
    `Panel health check failed: ${PANEL_UNIT} is ${result.state} but did not answer ${PANEL_HEALTH_URL} ` +
      `within ${Math.round(timeoutMs / 1000)} s.\nRecent logs:\n${logs ?? ''}\n${result.error ?? ''}`,
  );
}
