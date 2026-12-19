/**
 * The routes lamaste-agentd forwards to the panel (tunnel create, update and
 * delete; certificate rotation) pass the panel's answer on as it came: its
 * status and its JSON body. Before 5.1 a panel refusal (curl `-f`, exit 22)
 * reached the caller as a 500 carrying curl's message, so a 404 or a 409
 * could not be told from a failure of the daemon.
 *
 * Against the real server and its route table, with a stand-in panel client.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const LABEL = 'forward-agent';
const PANEL = 'https://panel.example.test';
const TUNNEL = '6f1d1c3e-8a4b-4c2d-9e5f-0a1b2c3d4e5f';

let home;
let server;
let token;
/** What the stand-in panel answers next, and the calls it was given. */
let answer = { status: 200, body: {} };
const calls = [];
const panel = {
  async panelForwardJson(config, request) {
    calls.push({ panelUrl: config.panelUrl, ...request });
    if (answer instanceof Error) throw answer;
    return answer;
  },
};

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

before(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'lamaste-agentd-forward-'));
  process.env.HOME = home;
  const agent = await import('@lamalibre/lamaste/agent');
  await mkdir(agent.agentDataDir(LABEL), { recursive: true, mode: 0o700 });
  await writeFile(
    agent.agentConfigPath(LABEL),
    JSON.stringify({ label: LABEL, panelUrl: PANEL, authMethod: 'p12' }),
  );
  const { startPanelServer } = await import('../src/server.js');
  server = await startPanelServer(LABEL, { port: await freePort(), panelApi: panel });
  const tokenFile = path.join(home, '.lamalibre', 'lamaste', 'agentd.token');
  token = JSON.parse(await readFile(tokenFile, 'utf-8')).token;
});

after(async () => {
  await server?.close();
  await rm(home, { recursive: true, force: true });
});

function call(method, url, payload) {
  return server.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}` },
    ...(payload !== undefined ? { payload } : {}),
  });
}

const ROUTES = [
  {
    method: 'POST',
    url: '/api/tunnels',
    payload: { subdomain: 'app', port: 8080 },
    panel: { method: 'POST', url: `${PANEL}/api/tunnels`, json: { subdomain: 'app', port: 8080 } },
  },
  {
    method: 'PATCH',
    url: `/api/tunnels/${TUNNEL}`,
    payload: { enabled: false },
    panel: { method: 'PATCH', url: `${PANEL}/api/tunnels/${TUNNEL}`, json: { enabled: false } },
  },
  {
    method: 'DELETE',
    url: `/api/tunnels/${TUNNEL}`,
    panel: { method: 'DELETE', url: `${PANEL}/api/tunnels/${TUNNEL}` },
  },
  {
    method: 'POST',
    url: '/api/certificate/rotate',
    panel: { method: 'POST', url: `${PANEL}/api/certs/mtls/rotate` },
  },
];

test("each forwarded route passes the panel's status and body on", async () => {
  for (const route of ROUTES) {
    for (const [status, body] of [
      [200, { ok: true }],
      [404, { error: 'Tunnel not found' }],
      [409, { error: 'Subdomain already in use' }],
    ]) {
      calls.length = 0;
      answer = { status, body };
      const response = await call(route.method, route.url, route.payload);
      assert.equal(response.statusCode, status, `${route.method} ${route.url} → ${status}`);
      assert.deepEqual(response.json(), body);
      assert.deepEqual(calls, [{ panelUrl: PANEL, ...route.panel }]);
    }
  }
});

test('a call that got no answer from the panel is a failure of the daemon, not a panel status', async () => {
  answer = new Error('connect ECONNREFUSED');
  const response = await call('DELETE', `/api/tunnels/${TUNNEL}`);
  assert.equal(response.statusCode, 500);
});
