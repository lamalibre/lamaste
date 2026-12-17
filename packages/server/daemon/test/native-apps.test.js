/**
 * Native apps on the user surface, the panel's side (native-apps-design.md
 * D2, D4; review R1, R5, R7–R10, R12–R16): native clients registered on
 * application hosts and rendered into Authelia and Gatekeeper's projection;
 * the token broker in front of Authelia — pass-through for every other
 * client, grants made at the code exchange, rotation with compare-and-swap,
 * the grace window, reuse, Authelia's 5xx, revocation; the allow-list of the
 * bearer path; and every way a grant ends with the person's standing.
 * Authelia is a users file, a recorder and an in-memory issuer
 * (`fakeIssuer`); Gatekeeper a fake (`fake-gatekeeper.js`).
 */

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';

import http from 'node:http';
import { readdir } from 'node:fs/promises';

import {
  NATIVE_LIFETIME_DAYS,
  NATIVE_REFUSAL_MEMBER,
  NATIVE_REFUSAL_NOT_PERMITTED,
  RELAY_ASSERTION_HEADER,
  RELAY_PANEL_AUDIENCE,
  RELAY_PANEL_PORT,
  nativeBearerChallenge,
  normalizeIdentityBlock,
  signRelayAssertion,
} from '@lamalibre/lamaste';
import { createCallerAssertionVerifier, createSignInEventsHandler } from '@lamalibre/lamaste/agent';

import { createFakeAutheliaStorage } from './fake-authelia-storage.js';
import { installFakeGatekeeper } from './fake-gatekeeper.js';

const D = 'relay.test';
const OTHER = 'other.test';
const HASH = '$2b$12$abcdefghijklmnopqrstuuJ2s4L6rjpDLHi3qL7Nn5D0o3M6a1g2a';
const IDENTITY = normalizeIdentityBlock({ roles: [{ id: 'viewer', label: 'Viewer' }] });
const SITE = { id: 'site-mx', kind: 'site', fqdn: `app.${D}` };
const TUNNEL = { id: 'tunnel-nx', kind: 'tunnel', fqdn: `api.${D}` };
const CLIENT = 'lamaste-native-mobile';
const TUNNEL_CLIENT = 'lamaste-native-ops';

let dir;
let stateDir;
let usersFile;
let users;
let lib;
let app;
let gatekeeper;
/** What the OIDC provider writer was last given: `{ clients, options }`. */
let provider = null;
/** Authelia's OIDC rendering fails while set. */
let failProvider = false;
const providerFails = () => (typeof failProvider === 'function' ? failProvider() : failProvider);

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child: () => quiet };
const person = (displayname, email, groups = []) => ({
  displayname,
  email,
  password: HASH,
  groups,
});

const registryEntry = (name) => ({
  name,
  route: name,
  packageName: `@lamalibre/${name}-server`,
  version: '1.0.0',
  capabilities: [],
  hosting: 'agent',
  agent: {},
  identity: IDENTITY,
  status: 'enabled',
  installedAt: '2026-11-10T00:00:00.000Z',
});

async function saveUsers() {
  await writeFile(usersFile, yaml.dump({ users }, { lineWidth: -1 }), { mode: 0o660 });
  await lib.reconcileDirectory({ confirmDelayMs: 0 });
}

const idOf = async (username) => (await lib.findDirectoryUser(username))?.userId ?? null;

async function call(method, url, payload) {
  return app.inject({
    method,
    url,
    headers: {
      'x-test-role': 'admin',
      ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    payload: payload === undefined ? undefined : JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// An in-memory Authelia issuer behind the broker
// ---------------------------------------------------------------------------

const issuer = {
  /** code → username (one use) */
  codes: new Map(),
  /** refresh token → { username, clientId } (live) */
  refresh: new Map(),
  /** refresh tokens revoked through /api/oidc/revocation */
  revoked: [],
  /** every request: { path, headers, body } */
  calls: [],
  /** 'normal' | '500' | 'down' | 'invalid' */
  mode: 'normal',
  /** answers 500 to refreshes while the discovery stays up */
  failRefresh: false,
  /** run before Authelia answers a refresh (to race a revocation) */
  beforeRefresh: null,
  /** run before Authelia answers a code exchange (to race a client's deletion) */
  beforeCode: null,
};

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function accessToken(username, clientId, fqdn, domain = D) {
  const now = Math.floor(Date.now() / 1000);
  return [
    b64({ alg: 'RS256', typ: 'at+jwt', kid: 'lamaste-oidc' }),
    b64({
      iss: `https://auth.${domain}`,
      aud: [`https://${fqdn}`],
      client_id: clientId,
      preferred_username: username,
      exp: now + 900,
      iat: now,
      nbf: now,
      jti: crypto.randomUUID(),
      scp: ['openid', 'offline_access', 'profile'],
    }),
    crypto.randomBytes(32).toString('base64url'),
  ].join('.');
}

const json = (status, body, headers = {}) => ({
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  body: Buffer.from(JSON.stringify(body)),
});

function hostOf(clientId) {
  return clientId === TUNNEL_CLIENT ? TUNNEL.fqdn : SITE.fqdn;
}

async function fakeIssuer({ method, path: urlPath, headers, body }) {
  issuer.calls.push({ path: urlPath, headers, body: body?.toString('utf-8') ?? '' });
  if (issuer.mode === 'down') throw new Error('connect ECONNREFUSED 127.0.0.1:9091');
  if (method === 'GET') return json(200, { issuer: `https://${headers['x-forwarded-host']}` });
  const form = new URLSearchParams(body.toString('utf-8'));
  const clientId = form.get('client_id');
  if (urlPath === '/api/oidc/revocation') {
    issuer.revoked.push(form.get('token'));
    issuer.refresh.delete(form.get('token'));
    return { status: 200, headers: {}, body: Buffer.alloc(0) };
  }
  if (!clientId?.startsWith('lamaste-native-')) {
    // Another client: echo what arrived, with a header of Authelia's own.
    return json(
      201,
      { echo: body.toString('utf-8'), authorization: headers.authorization ?? null },
      { 'x-authelia': 'yes', 'set-cookie': 'a=b' },
    );
  }
  if (issuer.mode === '500') return json(500, { error: 'server_error' });
  if (form.get('grant_type') === 'authorization_code') {
    if (issuer.beforeCode) await issuer.beforeCode();
    const username = issuer.codes.get(form.get('code'));
    if (!username) return json(400, { error: 'invalid_grant' });
    issuer.codes.delete(form.get('code'));
    const refresh = crypto.randomBytes(32).toString('base64url');
    issuer.refresh.set(refresh, { username, clientId });
    return json(200, {
      access_token: accessToken(username, clientId, hostOf(clientId)),
      refresh_token: form.get('scope') === 'no-offline' ? undefined : refresh,
      token_type: 'bearer',
      expires_in: 899,
    });
  }
  if (form.get('grant_type') === 'refresh_token') {
    if (issuer.beforeRefresh) await issuer.beforeRefresh();
    if (issuer.failRefresh) return json(500, { error: 'server_error' });
    const held = issuer.refresh.get(form.get('refresh_token'));
    if (!held) return json(400, { error: 'invalid_grant' });
    issuer.refresh.delete(form.get('refresh_token'));
    const next = crypto.randomBytes(32).toString('base64url');
    issuer.refresh.set(next, held);
    return json(200, {
      access_token:
        issuer.mode === 'invalid'
          ? accessToken(held.username, 'lamaste-native-elsewhere', hostOf(clientId))
          : accessToken(held.username, clientId, hostOf(clientId)),
      refresh_token: next,
      token_type: 'bearer',
      expires_in: 899,
    });
  }
  return json(400, { error: 'unsupported_grant_type' });
}

/** A request to the broker as nginx sends it. */
function broker(endpoint, form, { host = `auth.${D}`, authorization, userAgent } = {}) {
  return app.inject({
    method: 'POST',
    url: `/api/native-apps/oauth/${endpoint}`,
    headers: {
      host,
      'content-type': 'application/x-www-form-urlencoded',
      ...(authorization ? { authorization } : {}),
      ...(userAgent ? { 'user-agent': userAgent } : {}),
    },
    payload: typeof form === 'string' ? form : new URLSearchParams(form).toString(),
  });
}

/** A native sign-in for `username` through the broker: Authelia's answer. */
async function signIn(username, { clientId = CLIENT, deviceName, scope } = {}) {
  const code = `code-${crypto.randomUUID()}`;
  issuer.codes.set(code, username);
  const res = await broker(
    'token',
    {
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      redirect_uri: `https://${hostOf(clientId)}/oauth/callback`,
      code_verifier: 'v'.repeat(43),
      ...(deviceName ? { device_name: deviceName } : {}),
      ...(scope ? { scope } : {}),
    },
    { userAgent: 'TestApp/1.0 (iOS 18)' },
  );
  return res;
}

const refreshWith = (token, clientId = CLIENT) =>
  broker('token', { grant_type: 'refresh_token', refresh_token: token, client_id: clientId });

/** The broker's refusal of the person (standing failed): `invalid_grant` and the member. */
const NOT_PERMITTED_BODY = Object.freeze({
  error: 'invalid_grant',
  error_description: 'This person may not use this application.',
  [NATIVE_REFUSAL_MEMBER]: NATIVE_REFUSAL_NOT_PERMITTED,
});

const sha = (token) => crypto.createHash('sha256').update(token).digest('hex');
const audits = (action) => lib.listAudit({ action, limit: 200 });
const settle = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lamaste-native-'));
  stateDir = path.join(dir, 'state');
  await mkdir(stateDir);
  usersFile = path.join(dir, 'users.yml');
  process.env.LAMALIBRE_LAMASTE_STATE_DIR = stateDir;
  process.env.LAMALIBRE_LAMASTE_DATA_DIR = stateDir;
  process.env.LAMALIBRE_LAMASTE_PKI_DIR = path.join(stateDir, 'pki');
  process.env.LAMALIBRE_LAMASTE_CONFIG = path.join(stateDir, 'panel.json');
  // The hosts' association files and redirect pages (native-files.js).
  process.env.LAMALIBRE_LAMASTE_NATIVE_FILES_ROOT = path.join(dir, 'native');
  await writeFile(
    process.env.LAMALIBRE_LAMASTE_CONFIG,
    JSON.stringify({
      ip: '203.0.113.10',
      domain: D,
      email: `ops@${D}`,
      dataDir: stateDir,
      onboarding: { status: 'COMPLETED' },
    }),
  );

  lib = {
    ...(await import('../src/lib/state-db.js')),
    ...(await import('../src/lib/config.js')),
    ...(await import('../src/lib/authelia.js')),
    ...(await import('../src/lib/gatekeeper-client.js')),
    ...(await import('../src/lib/directory.js')),
    ...(await import('../src/lib/domains.js')),
    ...(await import('../src/lib/audience.js')),
    ...(await import('../src/lib/plugins.js')),
    ...(await import('../src/lib/audit.js')),
    ...(await import('../src/lib/state.js')),
    ...(await import('../src/lib/native-apps.js')),
    ...(await import('../src/lib/native-grants.js')),
    ...(await import('../src/lib/native-broker.js')),
    ...(await import('../src/lib/notifications.js')),
    ...(await import('../src/lib/native-files.js')),
    ...(await import('../src/lib/sign-in-events.js')),
    ...(await import('../src/lib/plugin-hooks.js')),
    ...(await import('../src/lib/user-surface.js')),
    ...(await import('../src/lib/plugin-oidc.js')),
  };
  await lib.loadConfig();
  lib.setAutheliaForTests({
    domainAccess: async () => ({ changed: false }),
    usersFile,
    restart: async () => {},
    writeTotp: async () => {},
    userStorage: createFakeAutheliaStorage().storage,
    oidcProvider: async (_domains, clients, options) => {
      if (providerFails()) throw new Error('Authelia’s configuration cannot be written');
      provider = { clients, options };
      return { changed: true, clients: clients.length + (options.nativeClients ?? []).length };
    },
  });
  await lib.ensurePrimaryDomain();
  gatekeeper = installFakeGatekeeper(lib);
  lib.setNativeBrokerForTests(fakeIssuer);

  users = {
    admin: person('Admin', `admin@${D}`, ['admins']),
    ayse: person('Ayşe', `ayse@${D}`),
    mehmet: person('Mehmet', `mehmet@${D}`),
    zeynep: person('Zeynep', `zeynep@${D}`),
    ali: person('Ali', `ali@${D}`),
    selin: person('Selin', `selin@${D}`),
  };
  await saveUsers();
  await lib.writePlugins({ plugins: [registryEntry('mx'), registryEntry('nx')] });

  // The application hosts: mx's own site; a restricted tunnel bound to nx.
  // Both plugins hosted (their internal tunnels on agent-a).
  await lib.writeSites([
    {
      id: SITE.id,
      name: 'app',
      fqdn: SITE.fqdn,
      owner: { plugin: 'mx' },
      accessMode: 'authenticated',
    },
  ]);
  await lib.writeTunnels([
    {
      id: TUNNEL.id,
      type: 'app',
      subdomain: 'api',
      fqdn: TUNNEL.fqdn,
      port: 8080,
      agentLabel: 'agent-a',
      accessMode: 'restricted',
      enabled: true,
      userSurface: { routes: ['nx'] },
    },
    ...['mx', 'nx'].map((route, i) => ({
      id: `internal-${route}`,
      type: 'plugin',
      exposure: 'internal',
      pluginRoute: route,
      port: 21000 + i,
      agentLabel: 'agent-a',
      enabled: true,
    })),
  ]);

  // Roles: everyone but zeynep on mx; ayse and mehmet on nx; ayse holds
  // the restricted tunnel's grant, mehmet does not.
  for (const username of ['ayse', 'mehmet', 'ali', 'selin']) {
    gatekeeper.addGrant({
      principalType: 'user',
      principalId: username,
      resourceType: 'plugin',
      resourceId: 'mx',
      context: { roles: ['viewer'] },
    });
  }
  for (const username of ['ayse', 'mehmet']) {
    gatekeeper.addGrant({
      principalType: 'user',
      principalId: username,
      resourceType: 'plugin',
      resourceId: 'nx',
      context: { roles: ['viewer'] },
    });
  }
  gatekeeper.addGrant({
    principalType: 'user',
    principalId: 'ayse',
    resourceType: 'tunnel',
    resourceId: TUNNEL.id,
    context: {},
  });
  await lib.recomputeAudiences({ logger: quiet });

  const { default: Fastify } = await import('fastify');
  const { default: errors } = await import('../src/middleware/errors.js');
  const { default: nativeAppsRoutes } = await import('../src/routes/management/native-apps.js');
  const { default: gatekeeperProxyRoutes } =
    await import('../src/routes/management/gatekeeper-proxy.js');
  const { default: nativeOauthContext } = await import('../src/routes/native-oauth.js');
  app = Fastify({ logger: false });
  app.register(async function protectedContext(scope) {
    await scope.register(errors);
    scope.decorateRequest('certRole', null);
    scope.addHook('onRequest', async (request) => {
      request.certRole = request.headers['x-test-role'] ?? 'unknown';
    });
    scope.decorate('requireRole', (roles) => async (request, reply) => {
      if (request.certRole === 'admin' || roles.includes(request.certRole)) return;
      return reply.code(403).send({ error: 'forbidden' });
    });
    await scope.register(nativeAppsRoutes, { prefix: '/api' });
    await scope.register(gatekeeperProxyRoutes, { prefix: '/api' });
  });
  app.register(nativeOauthContext);
  await app.ready();
});

after(async () => {
  lib.setAutheliaForTests(null);
  lib.setGatekeeperClientForTests(null);
  lib.setNativeBrokerForTests(null);
  lib.stopNativeServices();
  await app?.close();
  await rm(dir, { recursive: true, force: true });
});

beforeEach(() => {
  issuer.mode = 'normal';
  issuer.failRefresh = false;
  issuer.beforeRefresh = null;
  issuer.beforeCode = null;
});

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

test('a native client is registered on an application host, rendered into Authelia and projected for Gatekeeper', async () => {
  const res = await call('POST', '/api/native-apps', {
    slug: 'mobile',
    hostKind: 'site',
    hostId: SITE.id,
    name: 'Mobile',
    redirectPaths: ['/oauth/callback'],
    idleDays: 30,
    absoluteDays: 90,
    associations: { ios: { teamId: 'ABCDE12345', bundleIds: ['com.example.app'] } },
  });
  assert.equal(res.statusCode, 201, res.body);
  const { client } = res.json();
  assert.equal(client.clientId, CLIENT);
  assert.equal(client.fqdn, SITE.fqdn);
  assert.equal(client.domain, D);
  assert.equal(client.served, true);
  assert.equal(client.audience, `https://${SITE.fqdn}`);
  assert.deepEqual(client.redirectUris, [`https://${SITE.fqdn}/oauth/callback`]);
  assert.deepEqual(client.routes, ['mx']);

  assert.deepEqual(
    provider.options.nativeClients.map((c) => [c.clientId, c.fqdn, c.domain, c.idleDays]),
    [[CLIENT, SITE.fqdn, D, 30]],
  );
  const projection = JSON.parse(await readFile(path.join(stateDir, 'native-apps.json'), 'utf-8'));
  assert.deepEqual(projection, {
    v: 1,
    clients: [{ clientId: CLIENT, kind: 'mobile', fqdn: SITE.fqdn, domain: D, enabled: true }],
  });
  assert.equal((await audits('native-app.created')).length, 1);

  const tunnelClient = await call('POST', '/api/native-apps', {
    slug: 'ops',
    hostKind: 'tunnel',
    hostId: TUNNEL.id,
    name: 'Ops',
    redirectPaths: ['/cb'],
  });
  assert.equal(tunnelClient.statusCode, 201, tunnelClient.body);
  assert.equal(tunnelClient.json().client.accessMode, 'restricted');
});

test('registration refusals: no application host, a taken id, a host with a client, a bad schema', async () => {
  const refused = async (body, status, code) => {
    const res = await call('POST', '/api/native-apps', body);
    assert.equal(res.statusCode, status, res.body);
    assert.equal(res.json().code, code);
  };
  const base = { name: 'X', redirectPaths: ['/cb'] };
  await refused(
    { ...base, slug: 'nohost', hostKind: 'tunnel', hostId: 'internal-mx' },
    400,
    'not_an_application_host',
  );
  await refused(
    { ...base, slug: 'nohost', hostKind: 'site', hostId: 'missing' },
    400,
    'not_an_application_host',
  );
  await refused(
    { ...base, slug: 'mobile', hostKind: 'site', hostId: SITE.id },
    409,
    'client_exists',
  );
  await refused(
    { ...base, slug: 'second', hostKind: 'site', hostId: SITE.id },
    409,
    'host_has_client',
  );
  await refused(
    { ...base, slug: 'bad', hostKind: 'site', hostId: SITE.id, redirectPaths: ['/api/x'] },
    400,
    'invalid_request',
  );
  await refused(
    { ...base, slug: 'bad', hostKind: 'site', hostId: SITE.id, idleDays: 100, absoluteDays: 90 },
    400,
    'invalid_request',
  );
});

const DESK = 'lamaste-native-desk';

test('a desktop client beside the mobile one: loopback redirects, its kind projected, listed in the host’s discovery document', async () => {
  const res = await call('POST', '/api/native-apps', {
    kind: 'desktop',
    slug: 'desk',
    hostKind: 'site',
    hostId: SITE.id,
    name: 'Desk',
    loopbackPaths: ['/callback'],
    idleDays: 60,
    absoluteDays: 365,
  });
  assert.equal(res.statusCode, 201, res.body);
  const { client } = res.json();
  assert.equal(client.clientId, DESK);
  assert.equal(client.kind, 'desktop');
  assert.equal(client.served, true);
  assert.equal(client.audience, `https://${SITE.fqdn}`, 'the host’s one audience');
  assert.deepEqual(client.redirectUris, ['http://127.0.0.1/callback']);
  assert.deepEqual(client.loopbackPaths, ['/callback']);
  assert.deepEqual(client.redirectPaths, []);
  assert.deepEqual(client.associations, {});

  // Rendered into Authelia with its loopback URI; the mobile client as it was.
  const rendered = Object.fromEntries(provider.options.nativeClients.map((c) => [c.clientId, c]));
  assert.equal(rendered[DESK].kind, 'desktop');
  assert.deepEqual(rendered[DESK].loopbackPaths, ['/callback']);
  assert.equal(rendered[DESK].redirectPaths, undefined);
  assert.equal(rendered[CLIENT].kind, 'mobile');
  // Gatekeeper's projection names both clients of the host, by kind.
  const projection = JSON.parse(await readFile(path.join(stateDir, 'native-apps.json'), 'utf-8'));
  assert.deepEqual(
    projection.clients
      .filter((c) => c.fqdn === SITE.fqdn)
      .map((c) => [c.clientId, c.kind])
      .sort(),
    [
      [DESK, 'desktop'],
      [CLIENT, 'mobile'],
    ].sort(),
  );
  const [created] = (await audits('native-app.created')).filter((a) => a.details.clientId === DESK);
  assert.equal(created.details.kind, 'desktop');
  // The host's redirect paths and association files are the mobile client's
  // alone; its discovery document (RFC 9728) lists both, mobile first.
  const host = await lib.nativeHostOf(SITE.fqdn);
  assert.deepEqual(host?.redirectPaths, ['/oauth/callback']);
  assert.deepEqual(
    JSON.parse(
      await readFile(path.join(dir, 'native', SITE.fqdn, 'oauth-protected-resource.json'), 'utf-8'),
    ),
    {
      resource: `https://${SITE.fqdn}`,
      authorization_servers: [`https://auth.${D}`],
      bearer_methods_supported: ['header'],
      scopes_supported: ['openid', 'offline_access', 'profile'],
      lamaste_native_clients: [
        {
          client_id: CLIENT,
          kind: 'mobile',
          redirect_uris: [`https://${SITE.fqdn}/oauth/callback`],
        },
        { client_id: DESK, kind: 'desktop', redirect_uris: ['http://127.0.0.1/callback'] },
      ],
    },
  );

  // One of each kind: a second desktop client is refused, naming the kind.
  const second = await call('POST', '/api/native-apps', {
    kind: 'desktop',
    slug: 'desk2',
    hostKind: 'site',
    hostId: SITE.id,
    name: 'Desk 2',
    loopbackPaths: ['/callback'],
  });
  assert.equal(second.statusCode, 409, second.body);
  assert.equal(second.json().code, 'host_has_client');
  assert.match(second.json().error, /desktop/);
  // A desktop client takes no redirect paths or associations.
  const mixed = await call('POST', '/api/native-apps', {
    kind: 'desktop',
    slug: 'mixed',
    hostKind: 'tunnel',
    hostId: TUNNEL.id,
    name: 'Mixed',
    loopbackPaths: ['/callback'],
    redirectPaths: ['/cb'],
  });
  assert.equal(mixed.statusCode, 400, mixed.body);

  // Its kind never changes, nor does it take the other kind's settings.
  for (const change of [{ kind: 'mobile' }, { redirectPaths: ['/cb'] }, { associations: {} }]) {
    const refused = await call('PATCH', `/api/native-apps/${DESK}`, change);
    assert.equal(refused.statusCode, 400, `${JSON.stringify(change)}: ${refused.body}`);
    assert.equal(refused.json().code, 'invalid_request');
  }
  const mobileRefused = await call('PATCH', `/api/native-apps/${CLIENT}`, {
    loopbackPaths: ['/callback'],
  });
  assert.equal(mobileRefused.statusCode, 400, mobileRefused.body);
  const changed = await call('PATCH', `/api/native-apps/${DESK}`, {
    loopbackPaths: ['/done', '/oauth/done'],
  });
  assert.equal(changed.statusCode, 200, changed.body);
  assert.deepEqual(changed.json().client.redirectUris, [
    'http://127.0.0.1/done',
    'http://127.0.0.1/oauth/done',
  ]);
  // The host's discovery document follows at once.
  const documentFile = path.join(dir, 'native', SITE.fqdn, 'oauth-protected-resource.json');
  const listed = async () =>
    JSON.parse(await readFile(documentFile, 'utf-8')).lamaste_native_clients;
  assert.deepEqual((await listed()).find((c) => c.client_id === DESK)?.redirect_uris, [
    'http://127.0.0.1/done',
    'http://127.0.0.1/oauth/done',
  ]);
  // Through the API: a client disabled leaves the document, the host's last
  // one takes the document with it, and enabling brings both back.
  const enable = async (clientId, enabled) => {
    const res = await call('PATCH', `/api/native-apps/${clientId}`, { enabled });
    assert.equal(res.statusCode, 200, res.body);
  };
  await enable(DESK, false);
  assert.deepEqual(
    (await listed()).map((c) => c.client_id),
    [CLIENT],
  );
  await enable(CLIENT, false);
  await assert.rejects(readFile(documentFile, 'utf-8'), { code: 'ENOENT' });
  // Desktop first: the document still lists mobile first.
  await enable(DESK, true);
  assert.deepEqual(
    (await listed()).map((c) => c.client_id),
    [DESK],
  );
  await enable(CLIENT, true);
  assert.deepEqual(
    (await listed()).map((c) => [c.client_id, c.kind]),
    [
      [CLIENT, 'mobile'],
      [DESK, 'desktop'],
    ],
  );
  const [updated] = (await audits('native-app.updated')).filter((a) => a.details.clientId === DESK);
  assert.equal(updated.details.kind, 'desktop');
});

test('a host whose only client is a desktop client serves its discovery document alone, until the client is no longer served', async () => {
  const root = path.join(dir, 'native-desktop-only');
  const fqdn = `pos.${D}`;
  const desktopOnly = {
    clientId: DESK,
    kind: 'desktop',
    fqdn,
    domain: D,
    served: true,
    redirectPaths: [],
    loopbackPaths: ['/callback', '/oauth/done'],
    associations: {},
  };
  let clients = [desktopOnly];
  lib.setNativeFilesDepsForTests({
    root,
    listNativeClients: async () => clients,
    pageInputsOf: async () => ({ brand: null, language: 'en' }),
  });
  try {
    assert.deepEqual(await lib.syncNativeAppFiles({ logger: quiet }), [fqdn]);
    const hostDir = path.join(root, fqdn);
    assert.deepEqual(await readdir(root), [fqdn]);
    // The document alone: no association file, no redirect page.
    assert.deepEqual((await readdir(hostDir)).sort(), [
      'native-host.json',
      'oauth-protected-resource.json',
    ]);
    const file = path.join(hostDir, 'oauth-protected-resource.json');
    const text = await readFile(file, 'utf-8');
    assert.equal(
      text,
      `${JSON.stringify({
        resource: `https://${fqdn}`,
        authorization_servers: [`https://auth.${D}`],
        bearer_methods_supported: ['header'],
        scopes_supported: ['openid', 'offline_access', 'profile'],
        lamaste_native_clients: [
          {
            client_id: DESK,
            kind: 'desktop',
            redirect_uris: ['http://127.0.0.1/callback', 'http://127.0.0.1/oauth/done'],
          },
        ],
      })}\n`,
    );
    const { stat } = await import('node:fs/promises');
    assert.equal((await stat(file)).mode & 0o777, 0o640);
    assert.equal((await stat(hostDir)).mode & 0o777, 0o750);
    // Its vhost: the document's location alone.
    assert.deepEqual(await lib.nativeHostOf(fqdn), {
      dir: hostDir,
      redirectPaths: [],
      appleAppSiteAssociation: false,
      assetLinks: false,
    });
    assert.equal(await lib.nativeGuardOf(fqdn), true, 'Authorization never passed on');
    assert.deepEqual(await lib.syncNativeAppFiles({ logger: quiet }), [], 'nothing rewritten');

    // A mobile client beside it: one document, both kinds, mobile first.
    const mobile = {
      clientId: CLIENT,
      kind: 'mobile',
      fqdn,
      domain: D,
      served: true,
      redirectPaths: ['/oauth/callback'],
      loopbackPaths: [],
      associations: {},
    };
    clients = [desktopOnly, mobile];
    assert.deepEqual(await lib.syncNativeAppFiles({ logger: quiet }), [fqdn]);
    assert.deepEqual((await readdir(hostDir)).sort(), [
      'native-host.json',
      'oauth-protected-resource.json',
      'redirect.html',
    ]);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf-8')).lamaste_native_clients, [
      { client_id: CLIENT, kind: 'mobile', redirect_uris: [`https://${fqdn}/oauth/callback`] },
      {
        client_id: DESK,
        kind: 'desktop',
        redirect_uris: ['http://127.0.0.1/callback', 'http://127.0.0.1/oauth/done'],
      },
    ]);

    // A mobile client alone: the document lists it alone.
    clients = [mobile];
    await lib.syncNativeAppFiles({ logger: quiet });
    assert.deepEqual(
      JSON.parse(await readFile(file, 'utf-8')).lamaste_native_clients.map((c) => c.kind),
      ['mobile'],
    );

    // The last served client going — disabled, its host made public, or
    // deleted — takes the document and the directory with it; the vhost
    // carries no location.
    for (const [why, next] of [
      ['disabled', [{ ...desktopOnly, served: false, reason: 'disabled' }]],
      ['host made public', [{ ...desktopOnly, served: false, reason: 'host_public' }]],
      ['deleted', []],
    ]) {
      clients = [desktopOnly];
      await lib.syncNativeAppFiles({ logger: quiet });
      assert.deepEqual(
        (await readdir(hostDir)).sort(),
        ['native-host.json', 'oauth-protected-resource.json'],
        why,
      );
      clients = next;
      assert.deepEqual(await lib.syncNativeAppFiles({ logger: quiet }), [fqdn], why);
      assert.deepEqual(await readdir(root), [], why);
      assert.equal(await lib.nativeHostOf(fqdn), null, why);
    }
  } finally {
    lib.setNativeFilesDepsForTests(null);
  }
});

test('a host whose files cannot be rendered serves none, and holds up no other host', async () => {
  const root = path.join(dir, 'native-render-failure');
  const good = `pos.${D}`;
  const bad = `till.${D}`;
  const desktopOf = (fqdn, clientId) => ({
    clientId,
    kind: 'desktop',
    fqdn,
    domain: D,
    served: true,
    redirectPaths: [],
    loopbackPaths: ['/callback'],
    associations: {},
  });
  let clients = [desktopOf(good, DESK), desktopOf(bad, 'lamaste-native-till')];
  const errors = [];
  const logger = { ...quiet, error: (obj, msg) => errors.push([obj, msg]) };
  lib.setNativeFilesDepsForTests({
    root,
    listNativeClients: async () => clients,
    pageInputsOf: async () => ({ brand: null, language: 'en' }),
  });
  try {
    assert.deepEqual((await lib.syncNativeAppFiles({ logger })).sort(), [good, bad].sort());
    assert.deepEqual((await readdir(root)).sort(), [good, bad].sort());
    // A temporary file a crash left is removed by the next sync.
    await writeFile(path.join(root, good, 'oauth-protected-resource.json.tmp-0123456789ab'), 'x');
    // The second host's client turns into one the renderer refuses: that host
    // is left without files (nothing stale served), the first is unaffected.
    clients = [desktopOf(good, DESK), desktopOf(bad, 'not-a-native-client')];
    assert.deepEqual(await lib.syncNativeAppFiles({ logger }), [bad]);
    assert.deepEqual(await readdir(root), [good]);
    assert.deepEqual((await readdir(path.join(root, good))).sort(), [
      'native-host.json',
      'oauth-protected-resource.json',
    ]);
    assert.ok(
      errors.some(([obj]) => obj.host === bad),
      'the host that failed is logged by name',
    );
    assert.ok(!JSON.stringify(errors).includes(good), 'nothing is logged about the other host');
    // The vhost goes with the files: no locations (nor resource_metadata) for
    // the host that serves none, the other's unchanged.
    assert.equal(await lib.nativeHostOf(bad), null);
    assert.equal((await lib.nativeHostOf(good))?.dir, path.join(root, good));
    assert.equal(await lib.nativeGuardOf(bad), true, 'Authorization still never passed on');
  } finally {
    lib.setNativeFilesDepsForTests(null);
  }
});

test('a state database that fails while files are synced removes nothing: every host keeps its last files', async () => {
  const root = path.join(dir, 'native-db-failure');
  const mobileOf = (fqdn, clientId) => ({
    clientId,
    kind: 'mobile',
    fqdn,
    domain: D,
    served: true,
    redirectPaths: ['/oauth/callback'],
    loopbackPaths: [],
    associations: {
      android: [
        {
          packageName: 'com.example.app',
          sha256CertFingerprints: [Array.from({ length: 32 }, () => 'AB').join(':')],
        },
      ],
    },
  });
  const hosts = [`pos.${D}`, `till.${D}`];
  const clients = [mobileOf(hosts[0], CLIENT), mobileOf(hosts[1], 'lamaste-native-till')];
  let busy = false;
  lib.setNativeFilesDepsForTests({
    root,
    listNativeClients: async () => clients,
    pageInputsOf: async () => {
      if (busy) throw Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
      return { brand: null, language: 'en' };
    },
  });
  try {
    await lib.syncNativeAppFiles({ logger: quiet });
    const before = {};
    for (const host of hosts) before[host] = (await readdir(path.join(root, host))).sort();
    assert.ok(before[hosts[0]].includes('assetlinks.json'), JSON.stringify(before));
    assert.ok(before[hosts[0]].includes('redirect.html'));
    busy = true;
    await assert.rejects(lib.syncNativeAppFiles({ logger: quiet }), { code: 'SQLITE_BUSY' });
    assert.deepEqual((await readdir(root)).sort(), [...hosts].sort());
    for (const host of hosts) {
      assert.deepEqual((await readdir(path.join(root, host))).sort(), before[host], host);
    }
    // Both hosts still render: their vhosts keep their locations.
    for (const host of hosts) assert.notEqual(await lib.nativeHostOf(host), null, host);
  } finally {
    lib.setNativeFilesDepsForTests(null);
  }
});

test('a client change rewrites its host’s vhost at once, whether its files sync fails; a failed rewrite is retried every tick', async () => {
  const rewrites = [];
  let failRewrite = false;
  lib.setNativeHostVhostRefreshForTests(async (host) => {
    if (failRewrite) throw new Error('nginx -t failed');
    rewrites.push(`${host.kind}:${host.id}`);
  });
  let busy = false;
  lib.setNativeFilesDepsForTests({
    pageInputsOf: async () => {
      if (busy) throw Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
      return { brand: null, language: 'en' };
    },
  });
  try {
    // A served mobile client: every sync reads its domain's page inputs.
    const enabled = await call('PATCH', `/api/native-apps/${CLIENT}`, { enabled: true });
    assert.equal(enabled.statusCode, 200, enabled.body);
    const { hostKind, hostId } = enabled.json().client;
    const host = `${hostKind}:${hostId}`;
    await lib.nativeTick(quiet);

    rewrites.length = 0;
    busy = true;
    const changed = await call('PATCH', `/api/native-apps/${CLIENT}`, { idleDays: 31 });
    assert.equal(changed.statusCode, 200, changed.body);
    const warning = changed.json().warnings?.find((w) => w.step === 'files');
    assert.ok(warning, changed.body);
    assert.match(warning.message, /keeps serving its last files/);
    // Rewritten at once all the same: the backend guard never waits for files.
    assert.deepEqual(rewrites, [host]);

    // Nothing left to rewrite: a tick, its sync failing too, rewrites none.
    rewrites.length = 0;
    await lib.nativeTick(quiet);
    assert.deepEqual(rewrites, []);

    // A rewrite that fails keeps the host pending, with a warning.
    failRewrite = true;
    const again = await call('PATCH', `/api/native-apps/${CLIENT}`, { idleDays: 32 });
    assert.equal(again.statusCode, 200, again.body);
    assert.ok(
      again.json().warnings?.some((w) => w.step === 'vhost'),
      again.body,
    );
    assert.deepEqual(rewrites, []);
    // The next tick rewrites it, though its sync still fails: every render
    // names only files on disk, so nothing waits for a good sync.
    failRewrite = false;
    await lib.nativeTick(quiet);
    assert.deepEqual(rewrites, [host]);
    await lib.nativeTick(quiet);
    assert.deepEqual(rewrites, [host], 'pending only until rewritten');
  } finally {
    failRewrite = false;
    const restored = await call('PATCH', `/api/native-apps/${CLIENT}`, {
      idleDays: NATIVE_LIFETIME_DAYS.idleDefault,
    });
    assert.equal(restored.statusCode, 200, restored.body);
    lib.setNativeFilesDepsForTests(null);
    lib.setNativeHostVhostRefreshForTests(null);
  }
});

test('a tunnel host’s client is signed in only once its installed vhost keeps the token from the backend — across a restart and failed rewrites', async () => {
  const nginx = await import('../src/lib/nginx.js');
  const { servedUserSurfaceRoutes } = await import('../src/lib/user-surface.js');
  const { reconcileUserSurfaceVhosts } = await import('../src/lib/vhost-reconcile.js');
  const name = nginx.appVhostName(TUNNEL.fqdn);
  // The tunnel's vhost as installed before it had a native client.
  const unguarded = nginx.renderTunnelVhost(
    'restricted',
    TUNNEL.fqdn,
    D,
    8080,
    `/etc/letsencrypt/live/${TUNNEL.fqdn}`,
  ).config;
  assert.equal(nginx.hasNativeBackendGuard(unguarded), false);
  const vhosts = new Map([[name, unguarded]]);
  const enabled = new Set([name]);
  let failInstall = true;
  const readInstalledVhost = async (n) => vhosts.get(n) ?? null;
  const isSiteEnabled = async (n) => enabled.has(n);
  const reconcileDeps = {
    readTunnels: lib.readTunnels,
    readInstalledVhost,
    isSiteEnabled,
    async installVhost(n, config) {
      if (failInstall) throw new Error('nginx -t failed');
      vhosts.set(n, config);
    },
    servedUserSurface: servedUserSurfaceRoutes,
    // The files' directory shown under the web root nginx is given.
    nativeHostOf: async (fqdn) => {
      const native = await lib.nativeHostOf(fqdn);
      return native && { ...native, dir: `/var/www/lamaste/native/${fqdn}` };
    },
    nativeGuardOf: lib.nativeGuardOf,
  };
  lib.setNativeVhostDepsForTests({
    readInstalledVhost,
    isSiteEnabled,
    tunnelReconcileDeps: reconcileDeps,
  });
  const planned = async () =>
    (await lib.planNativeClients([{ name: D }])).clients.map((c) => c.clientId);
  const rendered = () => provider.options.nativeClients.map((c) => c.clientId);
  let clientId;
  try {
    // nginx refuses the rewrite: a warning, and Authelia does not know it.
    const created = await call('POST', '/api/native-apps', {
      kind: 'desktop',
      slug: 'guarded',
      hostKind: 'tunnel',
      hostId: TUNNEL.id,
      name: 'Guarded',
      loopbackPaths: ['/callback'],
    });
    assert.equal(created.statusCode, 201, created.body);
    clientId = created.json().client.clientId;
    assert.ok(
      created.json().warnings?.some((w) => w.step === 'vhost'),
      created.body,
    );
    assert.ok(!(await planned()).includes(clientId));
    assert.ok(!rendered().includes(clientId));
    // A tick whose rewrite nginx refuses too: still held, still left out —
    // and Authelia rendered again all the same, correcting a rendering that
    // read the vhost before nginx restored it.
    const renderedBefore = provider;
    await lib.nativeTick(quiet);
    assert.notEqual(provider, renderedBefore, 'Authelia rendered after the refused rewrite');
    assert.ok(!(await planned()).includes(clientId));
    assert.equal(nginx.hasNativeBackendGuard(vhosts.get(name)), false);

    // nginx takes it at the next tick: the guard installed, the client
    // rendered into Authelia by that tick, not a minute later.
    failInstall = false;
    await lib.nativeTick(quiet);
    assert.ok(nginx.hasNativeBackendGuard(vhosts.get(name)));
    assert.ok((await planned()).includes(clientId));
    assert.ok(rendered().includes(clientId));

    // A restart (nothing held in memory) with the vhost on disk unguarded:
    // left out — read from the vhost, not from what the panel remembers.
    vhosts.set(name, unguarded);
    lib.setNativeHostVhostRefreshForTests(null);
    assert.ok(!(await planned()).includes(clientId));
    // The start-up reconcile fails: still left out.
    failInstall = true;
    const refused = await reconcileUserSurfaceVhosts(
      quiet,
      null,
      { ids: [TUNNEL.id] },
      reconcileDeps,
    );
    assert.equal(refused.failed.length, 1);
    assert.ok(!(await planned()).includes(clientId));
    // It installs the guard: signed in with.
    failInstall = false;
    await reconcileUserSurfaceVhosts(quiet, null, { ids: [TUNNEL.id] }, reconcileDeps);
    assert.ok((await planned()).includes(clientId));
    // Unguarded but unlinked: still left out — a link can come back
    // without a rewrite. Shown so, with the reason.
    vhosts.set(name, unguarded);
    enabled.clear();
    assert.ok(!(await planned()).includes(clientId));
    const view = (await call('GET', `/api/native-apps/${clientId}`)).json().client;
    assert.equal(view.served, false);
    assert.equal(view.reason, 'host_guard_pending');
    // No vhost at all passes nothing to a backend: admitted.
    vhosts.delete(name);
    assert.ok((await planned()).includes(clientId));

    // M2: an installed vhost the reconcile leaves as it is (it disagrees
    // on whether it authenticates): the rewrite does not count, the host
    // stays held, its clients wait, and the administrators are told when
    // a retry fails too. After a restart the tick holds it again, from the
    // vhost on disk.
    const publicVhost = nginx.renderTunnelVhost(
      'public',
      TUNNEL.fqdn,
      D,
      8080,
      `/etc/letsencrypt/live/${TUNNEL.fqdn}`,
    ).config;
    vhosts.set(name, publicVhost);
    enabled.add(name);
    const before = (await lib.listNotifications({ limit: 500 })).notifications.length;
    lib.setNativeHostVhostRefreshForTests(null); // a restart: nothing held
    await lib.nativeTick(quiet);
    await lib.nativeTick(quiet);
    assert.equal(vhosts.get(name), publicVhost, 'left as it was');
    assert.ok(!(await planned()).includes(clientId));
    assert.ok(!rendered().includes(clientId));
    const notices = (await lib.listNotifications({ limit: 500 })).notifications;
    assert.equal(notices.length, before + 1, 'told once');
    assert.match(notices[0].message, /Reconfigure the tunnel/);
    await lib.nativeTick(quiet);
    assert.equal((await lib.listNotifications({ limit: 500 })).notifications.length, before + 1);
  } finally {
    failInstall = false;
    lib.setNativeHostVhostRefreshForTests(async () => {});
    if (clientId) {
      assert.equal((await call('DELETE', `/api/native-apps/${clientId}`)).statusCode, 200);
    }
    lib.setNativeHostVhostRefreshForTests(null);
    lib.setNativeVhostDepsForTests(null);
  }
});

test('a live grant whose host’s vhost loses the guard: its tokens neither served nor replayable, the grant kept, refreshed once the guard is back', async () => {
  const nginx = await import('../src/lib/nginx.js');
  const name = nginx.appVhostName(TUNNEL.fqdn);
  const vhosts = new Map();
  lib.setNativeVhostDepsForTests({ readInstalledVhost: async (n) => vhosts.get(n) ?? null });
  // The tick's rewrite of the held host is not what this test is about.
  lib.setNativeHostVhostRefreshForTests(async () => {
    throw new Error('nginx -t failed');
  });
  lib.setServedUserSurfaceHostForTests(async () => ({
    kind: 'tunnel',
    id: TUNNEL.id,
    fqdn: TUNNEL.fqdn,
  }));
  const bearer = (token) =>
    lib.liveBearer(
      { kind: 'bearer', clientId: TUNNEL_CLIENT, tokenSha256: sha(token), exp: 0 },
      'ayse',
      'nx',
    );
  try {
    const a = (await signIn('ayse', { clientId: TUNNEL_CLIENT })).json();
    const b = (await signIn('ayse', { clientId: TUNNEL_CLIENT })).json();
    // Another host's client: none of what follows touches its token.
    const other = (await signIn('ali')).json();
    const otherLive = async () =>
      (await lib.liveAccessToken(sha(other.access_token), CLIENT, 'ali')).ok;
    assert.equal(await otherLive(), true);
    const grantA = (await lib.findRefreshToken(sha(a.refresh_token))).grant.grantId;
    const grantB = (await lib.findRefreshToken(sha(b.refresh_token))).grant.grantId;
    assert.equal((await bearer(a.access_token)).ok, true);

    // The installed vhost loses the guard (a rewrite nginx refused, or one
    // the reconcile leaves as it is).
    vhosts.set(
      name,
      nginx.renderTunnelVhost(
        'public',
        TUNNEL.fqdn,
        D,
        8080,
        `/etc/letsencrypt/live/${TUNNEL.fqdn}`,
      ).config,
    );
    // The bearer path refuses it as a moment (503), and forgets the
    // client's tokens: a replay of the token is unknown.
    assert.deepEqual(await bearer(a.access_token), {
      ok: false,
      reason: 'token_client_not_served',
      unavailable: true,
    });
    assert.deepEqual(await bearer(a.access_token), { ok: false, reason: 'token_unknown' });
    assert.deepEqual(await bearer(b.access_token), { ok: false, reason: 'token_unknown' });
    assert.equal(await otherLive(), true, 'the bearer path forgets only that client’s tokens');
    // A refresh answers unavailable and issues nothing; the grant is live.
    const held = await refreshWith(a.refresh_token, TUNNEL_CLIENT);
    assert.equal(held.statusCode, 503, held.body);
    assert.equal((await lib.getNativeGrant(grantA)).revokedAt, null);

    // A token issued another way (not through this path) is forgotten by
    // the tick's rendering, which ends no grant.
    const db = await lib.getStateDb();
    db.prepare(
      'INSERT INTO native_access_tokens (token_sha256, grant_id, expires_at) VALUES (?, ?, ?)',
    ).run(sha('late-token'), grantB, Date.now() + 600_000);
    await lib.nativeTick(quiet);
    assert.equal(
      db
        .prepare('SELECT 1 FROM native_access_tokens WHERE token_sha256 = ?')
        .get(sha('late-token')),
      undefined,
    );
    assert.equal((await lib.getNativeGrant(grantA)).revokedAt, null);
    assert.equal((await lib.getNativeGrant(grantB)).revokedAt, null);
    // So does a rendering of Authelia.
    db.prepare(
      'INSERT INTO native_access_tokens (token_sha256, grant_id, expires_at) VALUES (?, ?, ?)',
    ).run(sha('later-token'), grantB, Date.now() + 600_000);
    await lib.syncOidcClients(quiet);
    assert.equal(
      db
        .prepare('SELECT 1 FROM native_access_tokens WHERE token_sha256 = ?')
        .get(sha('later-token')),
      undefined,
    );
    assert.equal(await otherLive(), true, 'a rendering forgets only that client’s tokens');

    // The guard back: the refresh issues a token the bearer path serves.
    vhosts.delete(name);
    const back = await refreshWith(a.refresh_token, TUNNEL_CLIENT);
    assert.equal(back.statusCode, 200, back.body);
    assert.equal((await bearer(back.json().access_token)).ok, true);
  } finally {
    lib.setServedUserSurfaceHostForTests(null);
    lib.setNativeHostVhostRefreshForTests(null);
    lib.setNativeVhostDepsForTests(null);
  }
});

test('a tick whose rewrite installs the guard still forgets the tokens the backend may have seen', async () => {
  const nginx = await import('../src/lib/nginx.js');
  const name = nginx.appVhostName(TUNNEL.fqdn);
  const vhosts = new Map();
  lib.setNativeVhostDepsForTests({ readInstalledVhost: async (n) => vhosts.get(n) ?? null });
  // The rewrite takes effect: the guard is installed.
  lib.setNativeHostVhostRefreshForTests(async () => {
    vhosts.delete(name);
  });
  try {
    const issued = (await signIn('ayse', { clientId: TUNNEL_CLIENT })).json();
    const grantId = (await lib.findRefreshToken(sha(issued.refresh_token))).grant.grantId;
    const other = (await signIn('ali')).json();
    vhosts.set(
      name,
      nginx.renderTunnelVhost(
        'public',
        TUNNEL.fqdn,
        D,
        8080,
        `/etc/letsencrypt/live/${TUNNEL.fqdn}`,
      ).config,
    );
    await lib.nativeTick(quiet);
    assert.equal(vhosts.has(name), false, 'the tick rewrote it');
    assert.deepEqual(await lib.liveAccessToken(sha(issued.access_token), TUNNEL_CLIENT, 'ayse'), {
      ok: false,
      reason: 'unknown',
    });
    assert.equal((await lib.getNativeGrant(grantId)).revokedAt, null);
    assert.equal((await lib.liveAccessToken(sha(other.access_token), CLIENT, 'ali')).ok, true);
    // Served again: its refresh issues a token.
    assert.equal((await refreshWith(issued.refresh_token, TUNNEL_CLIENT)).statusCode, 200);
  } finally {
    lib.setNativeHostVhostRefreshForTests(null);
    lib.setNativeVhostDepsForTests(null);
  }
});

test('a bearer token the panel finds no longer live is answered with the challenge nginx gives: the host’s metadata where its installed vhost names it', async () => {
  const { relaySigner } = await import('../src/lib/relay-signing.js');
  const key = await relaySigner.current();
  const root = path.join(dir, 'native-challenge');
  const served = {
    clientId: TUNNEL_CLIENT,
    kind: 'desktop',
    fqdn: TUNNEL.fqdn,
    domain: D,
    served: true,
    redirectPaths: [],
    loopbackPaths: ['/callback'],
    associations: {},
  };
  let clients = [served];
  lib.setNativeFilesDepsForTests({
    root,
    listNativeClients: async () => clients,
    pageInputsOf: async () => ({ brand: null, language: 'en' }),
  });
  lib.setServedUserSurfaceHostForTests(async (route) => (route === 'nx' ? TUNNEL : null));
  // The vhosts nginx has installed: what the panel's challenge follows.
  const nginx = await import('../src/lib/nginx.js');
  const installed = new Map();
  lib.setInstalledVhostReaderForTests(async (name) => installed.get(name) ?? null);
  /** Install the tunnel's vhost as the generator renders it, with or without its native locations. */
  const installVhost = async (withNative) => {
    const native = withNative ? await lib.nativeHostOf(TUNNEL.fqdn) : null;
    assert.equal(Boolean(native), withNative, 'the files the vhost names are on disk');
    // The test's files live in a temporary root; the vhost names the web root's.
    if (native) native.dir = `/var/www/lamaste/native/${TUNNEL.fqdn}`;
    const { name, config } = nginx.renderTunnelVhost(
      'authenticated',
      TUNNEL.fqdn,
      D,
      20020,
      undefined,
      {
        userSurface: [{ route: 'nx', maxBodySizeMb: 10 }],
        native,
        nativeGuard: true,
      },
    );
    installed.set(name, config);
  };
  const url = '/api/nx/app/echo';
  const relayed = (token) => ({
    method: 'GET',
    headers: {
      [RELAY_ASSERTION_HEADER]: signRelayAssertion(
        {
          aud: RELAY_PANEL_AUDIENCE,
          port: RELAY_PANEL_PORT,
          caller: {
            type: 'user',
            username: 'ayse',
            credential: {
              kind: 'bearer',
              clientId: TUNNEL_CLIENT,
              tokenSha256: sha(token),
              exp: Math.floor(Date.now() / 1000) + 600,
            },
          },
          method: 'GET',
          target: { route: 'nx', path: url },
        },
        key,
      ),
    },
    raw: { url },
    log: quiet,
  });
  try {
    await lib.syncNativeAppFiles({ logger: quiet });
    const issued = (await signIn('ayse', { clientId: TUNNEL_CLIENT })).json();

    // The host's first native client: its files are written, but the
    // rewrite that adds its native locations failed or is held — nginx
    // still routes /.well-known/oauth-protected-resource to the backend and
    // answers with the plain challenge. So does the panel.
    await installVhost(false);
    const held = await lib.verifyUserSurfaceRelay(relayed('not-a-token-the-broker-issued'));
    assert.equal(held.invalidToken, true);
    assert.equal(held.nativeHost, null, 'a held rewrite: no metadata named');
    assert.equal(nativeBearerChallenge(held.nativeHost), 'Bearer error="invalid_token"');

    await installVhost(true);
    const { grant } = await lib.findRefreshToken(sha(issued.refresh_token));
    // Every way a token stops being live is the one refusal: an unknown
    // token, then its grant revoked.
    for (const [why, token, change] of [
      ['unknown token', 'not-a-token-the-broker-issued', async () => {}],
      [
        'grant revoked',
        issued.access_token,
        () => lib.revokeNativeGrants({ grantId: grant.grantId }, 'revoked_by_admin'),
      ],
    ]) {
      await change();
      const refused = await lib.verifyUserSurfaceRelay(relayed(token));
      assert.equal(refused.ok, false, why);
      assert.equal(refused.invalidToken, true, why);
      assert.equal(refused.nativeHost, TUNNEL.fqdn, why);
      // What core's forwarder sends, byte for byte what the vhost's own 401
      // carries (nginx-vhosts.test.js pins the vhost line).
      assert.equal(
        nativeBearerChallenge(refused.nativeHost),
        `Bearer error="invalid_token", resource_metadata="https://${TUNNEL.fqdn}/.well-known/oauth-protected-resource"`,
        why,
      );
    }

    // The host serving no native client any more: until its vhost is
    // rewritten nginx still names the metadata, and so does the panel; once
    // the vhost without native locations is installed, neither does.
    clients = [{ ...served, served: false, reason: 'disabled' }];
    await lib.syncNativeAppFiles({ logger: quiet });
    assert.equal(
      (await lib.verifyUserSurfaceRelay(relayed(issued.access_token))).nativeHost,
      TUNNEL.fqdn,
    );
    await installVhost(false);
    const plain = await lib.verifyUserSurfaceRelay(relayed(issued.access_token));
    assert.equal(plain.invalidToken, true);
    assert.equal(plain.nativeHost, null);
    assert.equal(nativeBearerChallenge(plain.nativeHost), 'Bearer error="invalid_token"');

    // No installed vhost, or a route no host serves: no host to name.
    installed.clear();
    assert.equal(await lib.nativeHostOfRoute('nx', quiet), null);
    assert.equal(await lib.nativeHostOfRoute('elsewhere', quiet), null);
  } finally {
    lib.setNativeFilesDepsForTests(null);
    lib.setServedUserSurfaceHostForTests(null);
    lib.setInstalledVhostReaderForTests(null);
  }
});

test('Gatekeeper’s projection that cannot be parsed blocks no rendering: kept as nothing, written anew', async () => {
  const file = path.join(stateDir, 'native-apps.json');
  const projected = async () =>
    JSON.parse(await readFile(file, 'utf-8')).clients.map((c) => c.clientId);
  const warnings = [];
  const logger = { ...quiet, warn: (...args) => warnings.push(args) };
  try {
    await lib.syncOidcClients(quiet);
    const { clients } = JSON.parse(await readFile(file, 'utf-8'));
    for (const corrupt of [
      '{not json',
      JSON.stringify({ v: 9, clients: 'x' }),
      '[]',
      // Not a projection this panel writes, whatever it lists.
      JSON.stringify({ v: 2, clients }),
    ]) {
      // Authelia failing: the narrowed write keeps nothing (fail closed).
      await writeFile(file, corrupt);
      failProvider = true;
      await assert.rejects(lib.syncOidcClients(logger));
      assert.deepEqual(await projected(), []);
      // Authelia rendered: the projection is whole again.
      failProvider = false;
      await writeFile(file, corrupt);
      await lib.syncOidcClients(logger);
      assert.ok((await projected()).includes(CLIENT));
    }
    assert.ok(warnings.some((w) => /projection could not be read/.test(String(w.at(-1)))));
  } finally {
    failProvider = false;
    await lib.syncOidcClients(quiet);
  }
});

test('the narrowed write reads the projection as Gatekeeper does: an entry it would refuse is not kept', async () => {
  const file = path.join(stateDir, 'native-apps.json');
  await lib.syncOidcClients(quiet);
  const current = JSON.parse(await readFile(file, 'utf-8'));
  const entry = current.clients.find((c) => c.clientId === CLIENT);
  assert.ok(entry);
  const others = current.clients.filter((c) => c.clientId !== CLIENT);
  const cases = {
    // Two answers to "whose client is this host's mobile client".
    'a host and kind listed twice': [entry, { ...entry, clientId: 'lamaste-native-twin' }],
    // The same client listed twice.
    'a client listed twice': [entry, entry],
    // A host not under its domain.
    'a host not under its domain': [{ ...entry, domain: 'elsewhere.test' }],
  };
  try {
    for (const [name, listed] of Object.entries(cases)) {
      await writeFile(file, JSON.stringify({ ...current, clients: [...others, ...listed] }));
      failProvider = true;
      await assert.rejects(lib.syncOidcClients(quiet));
      const narrowed = JSON.parse(await readFile(file, 'utf-8')).clients;
      assert.ok(!narrowed.some((c) => c.clientId === CLIENT), name);
      failProvider = false;
    }
  } finally {
    failProvider = false;
    await lib.syncOidcClients(quiet);
  }
});

test('a waiting client’s tokens are forgotten before Gatekeeper’s projection is written: a write that fails skips nothing', async () => {
  const nginx = await import('../src/lib/nginx.js');
  const name = nginx.appVhostName(TUNNEL.fqdn);
  const vhosts = new Map();
  lib.setNativeVhostDepsForTests({ readInstalledVhost: async (n) => vhosts.get(n) ?? null });
  const file = path.join(stateDir, 'native-apps.json');
  const saved = await readFile(file, 'utf-8');
  try {
    const issued = (await signIn('ayse', { clientId: TUNNEL_CLIENT })).json();
    vhosts.set(
      name,
      nginx.renderTunnelVhost(
        'public',
        TUNNEL.fqdn,
        D,
        8080,
        `/etc/letsencrypt/live/${TUNNEL.fqdn}`,
      ).config,
    );
    // The projection cannot be read (EISDIR): both writes fail.
    await rm(file);
    await mkdir(file);
    await assert.rejects(lib.syncOidcClients(quiet));
    assert.deepEqual(await lib.liveAccessToken(sha(issued.access_token), TUNNEL_CLIENT, 'ayse'), {
      ok: false,
      reason: 'unknown',
    });
  } finally {
    lib.setNativeVhostDepsForTests(null);
    await rm(file, { recursive: true, force: true });
    await writeFile(file, saved, { mode: 0o600 });
    await lib.syncOidcClients(quiet);
  }
});

test('a client projected at another hostname is not kept by the narrowed write while Authelia fails', async () => {
  const file = path.join(stateDir, 'native-apps.json');
  await lib.syncOidcClients(quiet);
  const current = JSON.parse(await readFile(file, 'utf-8'));
  const entry = current.clients.find((c) => c.clientId === TUNNEL_CLIENT);
  assert.ok(entry);
  // As it was before its host moved: same id, another hostname.
  await writeFile(
    file,
    JSON.stringify({
      ...current,
      clients: current.clients.map((c) =>
        c.clientId === TUNNEL_CLIENT ? { ...c, fqdn: `old.${D}` } : c,
      ),
    }),
  );
  try {
    failProvider = true;
    await assert.rejects(lib.syncOidcClients(quiet));
    const narrowed = JSON.parse(await readFile(file, 'utf-8')).clients;
    assert.ok(!narrowed.some((c) => c.clientId === TUNNEL_CLIENT), 'neither old nor new host');
    assert.ok(narrowed.some((c) => c.clientId === CLIENT));
  } finally {
    failProvider = false;
    await lib.syncOidcClients(quiet);
  }
  assert.ok(
    JSON.parse(await readFile(file, 'utf-8')).clients.some(
      (c) => c.clientId === TUNNEL_CLIENT && c.fqdn === TUNNEL.fqdn,
    ),
  );
});

test('resolving one client reads only its own tunnel’s vhost, and a site’s none', async () => {
  // A second tunnel with a native client of its own (its row copied).
  const SECOND = { id: 'tunnel-second', fqdn: `second.${D}` };
  const tunnels = await lib.readTunnels();
  const first = tunnels.find((t) => t.id === TUNNEL.id);
  const db = await lib.getStateDb();
  const reads = [];
  try {
    await lib.writeTunnels([
      ...tunnels,
      {
        ...first,
        id: SECOND.id,
        subdomain: 'second',
        fqdn: SECOND.fqdn,
        userSurface: { routes: [] },
      },
    ]);
    const row = db.prepare('SELECT * FROM native_clients WHERE client_id = ?').get(TUNNEL_CLIENT);
    const second = { ...row, client_id: 'lamaste-native-second', host_id: SECOND.id };
    const columns = Object.keys(second);
    db.prepare(
      `INSERT INTO native_clients (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    ).run(...columns.map((c) => second[c]));
    lib.setNativeVhostDepsForTests({
      readInstalledVhost: async (n) => {
        reads.push(n);
        return null;
      },
    });
    await lib.findResolvedNativeClient(TUNNEL_CLIENT);
    assert.deepEqual(reads, [(await import('../src/lib/nginx.js')).appVhostName(TUNNEL.fqdn)]);
    reads.length = 0;
    await lib.findResolvedNativeClient(CLIENT);
    assert.deepEqual(reads, []);
    // Both tunnels when every host is resolved.
    reads.length = 0;
    await lib.readHostState();
    assert.equal(reads.length, 2);
    // A scope it does not know is refused, never read as none.
    await assert.rejects(lib.readHostState({ vhosts: 'some' }), TypeError);
    await assert.rejects(lib.readHostState({ vhosts: { tunnel: 7 } }), TypeError);
  } finally {
    lib.setNativeVhostDepsForTests(null);
    db.prepare('DELETE FROM native_clients WHERE client_id = ?').run('lamaste-native-second');
    await lib.writeTunnels(tunnels);
  }
});

test('a forget that fails is logged and holds up no rendering', async () => {
  const nginx = await import('../src/lib/nginx.js');
  const name = nginx.appVhostName(TUNNEL.fqdn);
  const vhosts = new Map([
    [
      name,
      nginx.renderTunnelVhost(
        'public',
        TUNNEL.fqdn,
        D,
        8080,
        `/etc/letsencrypt/live/${TUNNEL.fqdn}`,
      ).config,
    ],
  ]);
  lib.setNativeVhostDepsForTests({ readInstalledVhost: async (n) => vhosts.get(n) ?? null });
  lib.setNativeTokenForgetForTests(async () => {
    throw new Error('database is locked');
  });
  const errors = [];
  const logger = { ...quiet, error: (...args) => errors.push(args) };
  const file = path.join(stateDir, 'native-apps.json');
  try {
    // Something to complete: the projection narrowed to nothing.
    await writeFile(file, JSON.stringify({ v: 1, clients: [] }));
    provider = null;
    await lib.syncOidcClients(logger);
    assert.ok(errors.some((e) => /could not be forgotten/.test(String(e.at(-1)))));
    assert.ok(provider, 'Authelia rendered');
    const projected = JSON.parse(await readFile(file, 'utf-8')).clients.map((c) => c.clientId);
    assert.ok(projected.includes(CLIENT), 'the full projection written');
    assert.ok(!projected.includes(TUNNEL_CLIENT));
  } finally {
    lib.setNativeTokenForgetForTests(null);
    lib.setNativeVhostDepsForTests(null);
    await lib.syncOidcClients(quiet);
  }
});

test('rotating a plugin client’s secret forgets a waiting client’s tokens and narrows the projection, Authelia failing or not', async () => {
  const nginx = await import('../src/lib/nginx.js');
  const name = nginx.appVhostName(TUNNEL.fqdn);
  const vhosts = new Map();
  lib.setNativeVhostDepsForTests({ readInstalledVhost: async (n) => vhosts.get(n) ?? null });
  const pkg = path.join(stateDir, 'node_modules', '@lamalibre', 'rx-server');
  await mkdir(pkg, { recursive: true });
  await writeFile(
    path.join(pkg, 'package.json'),
    JSON.stringify({ name: '@lamalibre/rx-server', version: '0.1.0' }),
  );
  await writeFile(
    path.join(pkg, 'lamaste-plugin.json'),
    JSON.stringify({
      name: 'rx',
      version: '0.1.0',
      capabilities: [],
      oidcClients: [
        {
          id: 'rx-service',
          confidential: true,
          grantTypes: ['client_credentials'],
          scopes: ['rx_read'],
          audience: ['https://rx.{domain}'],
        },
      ],
    }),
  );
  const plugins = await lib.readPlugins();
  await lib.writePlugins({
    plugins: [
      ...plugins.plugins,
      {
        name: 'rx',
        route: 'rx',
        packageName: '@lamalibre/rx-server',
        version: '0.1.0',
        capabilities: [],
        status: 'enabled',
        installedAt: '2026-11-10T00:00:00.000Z',
      },
    ],
  });
  const file = path.join(stateDir, 'native-apps.json');
  try {
    const issued = (await signIn('ayse', { clientId: TUNNEL_CLIENT })).json();
    // The rotation's own sync renders as things are; then the tunnel's
    // vhost loses the guard, and the rotation's rendering fails.
    let calls = 0;
    failProvider = () => {
      calls += 1;
      if (calls === 1) {
        vhosts.set(
          name,
          nginx.renderTunnelVhost(
            'public',
            TUNNEL.fqdn,
            D,
            8080,
            `/etc/letsencrypt/live/${TUNNEL.fqdn}`,
          ).config,
        );
        return false;
      }
      return true;
    };
    await assert.rejects(lib.rotatePluginOidcClientSecret('rx', 'rx-service', quiet));
    assert.equal(calls, 2, 'the rotation rendered');
    assert.deepEqual(await lib.liveAccessToken(sha(issued.access_token), TUNNEL_CLIENT, 'ayse'), {
      ok: false,
      reason: 'unknown',
    });
    const projected = JSON.parse(await readFile(file, 'utf-8')).clients.map((c) => c.clientId);
    assert.ok(!projected.includes(TUNNEL_CLIENT), 'narrowed though Authelia failed');
    assert.ok(projected.includes(CLIENT));
  } finally {
    failProvider = false;
    lib.setNativeVhostDepsForTests(null);
    await lib.writePlugins(plugins);
    await rm(pkg, { recursive: true, force: true });
    await lib.syncOidcClients(quiet);
  }
});

test('a client Authelia stops serving leaves Gatekeeper’s projection before Authelia is rendered, even when that rendering fails', async () => {
  const nginx = await import('../src/lib/nginx.js');
  const name = nginx.appVhostName(TUNNEL.fqdn);
  const vhosts = new Map();
  lib.setNativeVhostDepsForTests({ readInstalledVhost: async (n) => vhosts.get(n) ?? null });
  const projected = async () =>
    JSON.parse(await readFile(path.join(stateDir, 'native-apps.json'), 'utf-8')).clients.map(
      (c) => c.clientId,
    );
  try {
    await lib.syncOidcClients(quiet);
    assert.ok((await projected()).includes(TUNNEL_CLIENT));
    vhosts.set(
      name,
      nginx.renderTunnelVhost(
        'public',
        TUNNEL.fqdn,
        D,
        8080,
        `/etc/letsencrypt/live/${TUNNEL.fqdn}`,
      ).config,
    );
    failProvider = true;
    await assert.rejects(lib.syncOidcClients(quiet));
    assert.ok(!(await projected()).includes(TUNNEL_CLIENT), 'removed before Authelia was told');
    assert.ok((await projected()).includes(CLIENT), 'the others kept');
    // A client Authelia does not serve yet is not projected before it does.
    vhosts.delete(name);
    await assert.rejects(lib.syncOidcClients(quiet));
    assert.ok(!(await projected()).includes(TUNNEL_CLIENT), 'not added before Authelia serves it');
    failProvider = false;
    await lib.syncOidcClients(quiet);
    assert.ok((await projected()).includes(TUNNEL_CLIENT));
  } finally {
    failProvider = false;
    lib.setNativeVhostDepsForTests(null);
    await lib.syncOidcClients(quiet);
  }
});

test('a vhost that cannot be read leaves only its own host’s clients out', async () => {
  const nginx = await import('../src/lib/nginx.js');
  const name = nginx.appVhostName(TUNNEL.fqdn);
  lib.setNativeVhostDepsForTests({
    readInstalledVhost: async (n) => {
      if (n === name)
        throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
      return null;
    },
  });
  const warnings = [];
  const logger = { ...quiet, warn: (obj, msg) => warnings.push({ obj, msg }) };
  try {
    const planned = (await lib.planNativeClients([{ name: D }], logger)).clients.map(
      (c) => c.clientId,
    );
    assert.ok(!planned.includes(TUNNEL_CLIENT));
    assert.ok(planned.includes(CLIENT), 'another host’s client is still planned');
    assert.ok(warnings.some((w) => w.obj.host === TUNNEL.fqdn && /could not be read/.test(w.msg)));
    assert.equal((await lib.getNativeClient(TUNNEL_CLIENT)).reason, 'host_guard_pending');
  } finally {
    lib.setNativeVhostDepsForTests(null);
  }
});

test('a host whose rewrite fails is raised when the tick’s retry fails, once a day, and again after a success', async () => {
  let failing = true;
  lib.setNativeHostVhostRefreshForTests(async () => {
    if (failing) throw new Error('nginx -t failed');
  });
  const notices = async () =>
    (await lib.listNotifications({ limit: 500 })).notifications.filter((n) =>
      /could not be rewritten for its native clients/.test(n.message),
    ).length;
  try {
    const start = await notices();
    // The change's own attempts fail: held, nobody told.
    const changed = await call('PATCH', `/api/native-apps/${TUNNEL_CLIENT}`, { idleDays: 31 });
    assert.equal(changed.statusCode, 200, changed.body);
    assert.equal(await notices(), start, 'no notice from the change’s own attempts');
    // The tick's retry fails too: told — once, not on every tick.
    await lib.nativeTick(quiet);
    assert.equal(await notices(), start + 1);
    await lib.nativeTick(quiet);
    assert.equal(await notices(), start + 1, 'once a day');
    // A rewrite that takes effect clears it…
    failing = false;
    await lib.nativeTick(quiet);
    // …so a later failure is raised at its first retry, within the day.
    failing = true;
    const again = await call('PATCH', `/api/native-apps/${TUNNEL_CLIENT}`, { idleDays: 32 });
    assert.equal(again.statusCode, 200, again.body);
    assert.equal(await notices(), start + 1);
    await lib.nativeTick(quiet);
    assert.equal(await notices(), start + 2);
  } finally {
    failing = false;
    const restored = await call('PATCH', `/api/native-apps/${TUNNEL_CLIENT}`, {
      idleDays: NATIVE_LIFETIME_DAYS.idleDefault,
    });
    assert.equal(restored.statusCode, 200, restored.body);
    lib.setNativeHostVhostRefreshForTests(null);
  }
});

test('a hold made while a rewrite of its host is under way is kept when that rewrite ends', async () => {
  const rewrites = [];
  let failing = false;
  let pauseNext = false;
  let entered;
  const inRewrite = new Promise((resolve) => (entered = resolve));
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  lib.setNativeHostVhostRefreshForTests(async (host) => {
    if (pauseNext) {
      pauseNext = false;
      entered();
      await gate;
    }
    if (failing) throw new Error('nginx -t failed');
    rewrites.push(`${host.kind}:${host.id}`);
  });
  try {
    // Held: its rewrite failed.
    failing = true;
    const first = await call('PATCH', `/api/native-apps/${CLIENT}`, { idleDays: 31 });
    assert.equal(first.statusCode, 200, first.body);
    const host = `${first.json().client.hostKind}:${first.json().client.hostId}`;
    // A tick starts rewriting it and is held up there…
    failing = false;
    pauseNext = true;
    const tick = lib.nativeTick(quiet);
    await inRewrite;
    // …while another change holds it again, its own rewrite failing.
    failing = true;
    const second = await call('PATCH', `/api/native-apps/${CLIENT}`, { idleDays: 32 });
    assert.equal(second.statusCode, 200, second.body);
    // The first rewrite succeeds: the second change's hold is kept.
    failing = false;
    release();
    await tick;
    rewrites.length = 0;
    await lib.nativeTick(quiet);
    assert.deepEqual(rewrites, [host]);
  } finally {
    failing = false;
    const restored = await call('PATCH', `/api/native-apps/${CLIENT}`, {
      idleDays: NATIVE_LIFETIME_DAYS.idleDefault,
    });
    assert.equal(restored.statusCode, 200, restored.body);
    lib.setNativeHostVhostRefreshForTests(null);
  }
});

test('a web surface’s move, holding the tunnel and sites locks, rewrites no vhost under them — the tick does', async () => {
  const { withTunnelLock } = await import('@lamalibre/lamaste/server');
  const rewrites = [];
  const record = async (host) => {
    rewrites.push(`${host.kind}:${host.id}`);
  };
  lib.setNativeHostVhostRefreshForTests(record);
  const created = await call('POST', '/api/native-apps', {
    kind: 'desktop',
    slug: 'mover',
    hostKind: 'tunnel',
    hostId: TUNNEL.id,
    name: 'Mover',
    loopbackPaths: ['/callback'],
  });
  assert.equal(created.statusCode, 201, created.body);
  const { clientId } = created.json().client;
  try {
    // The real rewrites from here on: each takes the tunnel or sites lock.
    lib.setNativeHostVhostRefreshForTests(null);
    // Files out of date, so the move's sync changes the host's files.
    await rm(path.join(dir, 'native', TUNNEL.fqdn, 'native-host.json'));
    const tunnel = { kind: 'tunnel', id: TUNNEL.id };
    const move = withTunnelLock(() =>
      lib.withSitesLock(() =>
        lib.moveNativeClientHost(tunnel, tunnel, { actor: 'admin', logger: quiet }),
      ),
    );
    let timer;
    const outcome = await Promise.race([
      move.then(() => 'done'),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve('deadlock'), 5000);
      }),
    ]);
    clearTimeout(timer);
    assert.equal(outcome, 'done', 'the move returns while it holds the locks');

    // The tick rewrites the host whose files the move's sync changed.
    lib.setNativeHostVhostRefreshForTests(record);
    rewrites.length = 0;
    await lib.nativeTick(quiet);
    assert.deepEqual(rewrites, [`tunnel:${TUNNEL.id}`]);

    // A move that changes no file: its destination is held all the same,
    // and rewritten by the tick.
    lib.setNativeHostVhostRefreshForTests(null);
    await withTunnelLock(() =>
      lib.withSitesLock(() =>
        lib.moveNativeClientHost(tunnel, tunnel, { actor: 'admin', logger: quiet }),
      ),
    );
    lib.setNativeHostVhostRefreshForTests(record);
    rewrites.length = 0;
    await lib.nativeTick(quiet);
    assert.deepEqual(rewrites, [`tunnel:${TUNNEL.id}`]);
  } finally {
    lib.setNativeHostVhostRefreshForTests(record);
    assert.equal((await call('DELETE', `/api/native-apps/${clientId}`)).statusCode, 200);
    lib.setNativeHostVhostRefreshForTests(null);
  }
});

test('a vhost names only the files a sync wrote: the guard at once, the locations from disk', async () => {
  const { renderTunnelVhost } = await import('../src/lib/nginx.js');
  const { existsSync, readFileSync, unlinkSync, writeFileSync } = await import('node:fs');
  const root = path.join(dir, 'native-snapshot');
  const SERVED_ROOT = '/var/www/lamaste/native';
  const pos = `pos.${D}`;
  const till = `till.${D}`;
  const mobileOf = (fqdn, clientId) => ({
    clientId,
    kind: 'mobile',
    fqdn,
    domain: D,
    served: true,
    redirectPaths: ['/oauth/callback'],
    loopbackPaths: [],
    associations: {
      ios: { teamId: 'ABCDE12345', bundleIds: ['com.example.app'] },
      android: [
        {
          packageName: 'com.example.app',
          sha256CertFingerprints: [Array.from({ length: 32 }, () => 'AB').join(':')],
        },
      ],
    },
  });
  // What the panel renders for a tunnel host, as tunnel-deps.js does — the
  // files' directory shown under the web root nginx is given.
  const render = async (fqdn) => {
    const native = await lib.nativeHostOf(fqdn);
    return renderTunnelVhost('authenticated', fqdn, D, 8080, undefined, {
      userSurface: [{ route: 'shop', maxBodySizeMb: 10 }],
      native: native && { ...native, dir: `${SERVED_ROOT}/${fqdn}` },
      nativeGuard: await lib.nativeGuardOf(fqdn),
    }).config;
  };
  // Every file the vhost names exists in the panel's directory.
  const assertNamesOnlyFiles = (config, why) => {
    const named = [...config.matchAll(/alias (\S+);/g)]
      .map((m) => m[1])
      .filter((p) => p.startsWith(`${SERVED_ROOT}/`));
    for (const file of named) {
      assert.ok(existsSync(path.join(root, file.slice(SERVED_ROOT.length + 1))), `${why}: ${file}`);
    }
    return named.length;
  };
  const GUARD = 'proxy_set_header Authorization "";';
  let clients = [mobileOf(till, 'lamaste-native-till')];
  let busy = false;
  lib.setNativeFilesDepsForTests({
    root,
    listNativeClients: async () => clients,
    pageInputsOf: async () => {
      if (busy) throw Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
      return { brand: null, language: 'en' };
    },
  });
  try {
    await lib.syncNativeAppFiles({ logger: quiet });

    // Created while the sync fails: the guard at once, no native location,
    // no resource_metadata — nothing of it is on disk yet.
    clients = [mobileOf(till, 'lamaste-native-till'), mobileOf(pos, CLIENT)];
    busy = true;
    await assert.rejects(lib.syncNativeAppFiles({ logger: quiet }), { code: 'SQLITE_BUSY' });
    let config = await render(pos);
    assert.ok(config.includes(GUARD), 'the guard does not wait for the files');
    assert.equal(assertNamesOnlyFiles(config, 'created, sync failed'), 0);
    assert.ok(!config.includes('oauth-protected-resource'), 'no document, none advertised');
    // A good sync: every location, each naming a file on disk.
    busy = false;
    assert.ok((await lib.syncNativeAppFiles({ logger: quiet })).includes(pos));
    config = await render(pos);
    assert.equal(assertNamesOnlyFiles(config, 'synced'), 4, config);
    assert.ok(config.includes('location = /oauth/callback'));
    assert.ok(config.includes('resource_metadata='));
    assert.ok(config.includes(GUARD));

    // Disabled while the sync fails: the host keeps its last files and its
    // locations — the redirect paths from its record, not from the clients.
    clients = [
      mobileOf(till, 'lamaste-native-till'),
      { ...mobileOf(pos, CLIENT), served: false, redirectPaths: ['/elsewhere'] },
    ];
    busy = true;
    await assert.rejects(lib.syncNativeAppFiles({ logger: quiet }), { code: 'SQLITE_BUSY' });
    config = await render(pos);
    assert.equal(assertNamesOnlyFiles(config, 'disabled, sync failed'), 4);
    assert.ok(config.includes('location = /oauth/callback'));
    assert.ok(!config.includes('/elsewhere'));
    // Deleted, and the host made again under its name with another client,
    // while the sync fails: the old client's files are on disk, named by no
    // location; the guard follows the new client.
    clients = [mobileOf(till, 'lamaste-native-till'), mobileOf(pos, 'lamaste-native-other')];
    config = await render(pos);
    assert.equal(assertNamesOnlyFiles(config, 'made again, sync failed'), 0);
    assert.ok(existsSync(path.join(root, pos, 'apple-app-site-association')));
    assert.ok(config.includes(GUARD));
    // With a desktop client beside it: the mobile client deleted, its own
    // files are named no more, the shared discovery document still is.
    const deskOf = (fqdn, clientId) => ({
      clientId,
      kind: 'desktop',
      fqdn,
      domain: D,
      served: true,
      redirectPaths: [],
      loopbackPaths: ['/callback'],
      associations: {},
    });
    clients = [mobileOf(till, 'lamaste-native-till'), mobileOf(pos, CLIENT), deskOf(pos, DESK)];
    busy = false;
    await lib.syncNativeAppFiles({ logger: quiet });
    busy = true;
    clients = [mobileOf(till, 'lamaste-native-till'), deskOf(pos, DESK)];
    config = await render(pos);
    assert.equal(assertNamesOnlyFiles(config, 'mobile deleted, sync failed'), 1);
    assert.ok(config.includes('oauth-protected-resource'));
    assert.ok(!config.includes('/oauth/callback'));
    assert.ok(existsSync(path.join(root, pos, 'redirect.html')), 'still on disk');
    // Deleted: none either.
    clients = [mobileOf(till, 'lamaste-native-till')];
    config = await render(pos);
    assert.equal(assertNamesOnlyFiles(config, 'deleted, sync failed'), 0);
    // A good sync removes them; the vhost then names none.
    busy = false;
    assert.ok((await lib.syncNativeAppFiles({ logger: quiet })).includes(pos));
    assert.equal(await lib.nativeHostOf(pos), null);
    config = await render(pos);
    assert.equal(assertNamesOnlyFiles(config, 'deleted, synced'), 0);
    assert.ok(!config.includes('resource_metadata='));

    // A file the record does not list — one a crash between the record and
    // the removal of stale files left — is named by no location.
    const tillRecord = path.join(root, till, 'native-host.json');
    const recorded = JSON.parse(readFileSync(tillRecord, 'utf-8'));
    writeFileSync(
      tillRecord,
      JSON.stringify({
        ...recorded,
        mobile: {
          ...recorded.mobile,
          files: recorded.mobile.files.filter((f) => f !== 'assetlinks.json'),
        },
      }),
    );
    assert.equal(assertNamesOnlyFiles(await render(till), 'not recorded'), 3);
    assert.equal((await lib.nativeHostOf(till)).assetLinks, false);
    writeFileSync(tillRecord, JSON.stringify(recorded));
    // Whatever renders it (the start-up reconcile included), a file gone
    // from disk is named by no location.
    unlinkSync(path.join(root, till, 'assetlinks.json'));
    config = await render(till);
    assert.equal(assertNamesOnlyFiles(config, 'a file gone'), 3);
    assert.ok(!config.includes('assetlinks.json'));
    // A directory a panel before the record wrote: the redirect paths come
    // from the clients, only while its redirect page is there.
    unlinkSync(path.join(root, till, 'native-host.json'));
    assert.deepEqual((await lib.nativeHostOf(till)).redirectPaths, ['/oauth/callback']);
    unlinkSync(path.join(root, till, 'redirect.html'));
    assert.deepEqual((await lib.nativeHostOf(till)).redirectPaths, []);
    assertNamesOnlyFiles(await render(till), 'no redirect page');
  } finally {
    lib.setNativeFilesDepsForTests(null);
  }
});

test('a desktop client’s sign-in, refresh and reuse go through the broker as a mobile client’s', async () => {
  const issued = await signIn('ali', { clientId: DESK, deviceName: 'Checkout PC' });
  assert.equal(issued.statusCode, 200, issued.body);
  const first = issued.json();
  const found = await lib.findRefreshToken(sha(first.refresh_token));
  assert.equal(found.grant.clientId, DESK);
  assert.equal(found.grant.deviceName, 'Checkout PC');
  // Its access token is on the allow-list for its own client only.
  assert.equal((await lib.liveAccessToken(sha(first.access_token), DESK, 'ali')).ok, true);
  assert.deepEqual(await lib.liveAccessToken(sha(first.access_token), CLIENT, 'ali'), {
    ok: false,
    reason: 'wrong_client',
  });

  const rotated = (await refreshWith(first.refresh_token, DESK)).json();
  assert.ok(rotated.refresh_token && rotated.refresh_token !== first.refresh_token);
  const db = await lib.getStateDb();
  db.prepare('UPDATE native_refresh_tokens SET grace_until = ? WHERE sha256 = ?').run(
    Date.now() - 1,
    sha(first.refresh_token),
  );
  const reuse = await refreshWith(first.refresh_token, DESK);
  assert.equal(reuse.statusCode, 400);
  assert.equal((await lib.getNativeGrant(found.grant.grantId)).revokedReason, 'reuse');

  // Deleted: gone from Authelia and the projection; the mobile client stays.
  assert.equal((await call('DELETE', `/api/native-apps/${DESK}`)).statusCode, 200);
  assert.ok(!provider.options.nativeClients.some((c) => c.clientId === DESK));
  const projection = JSON.parse(await readFile(path.join(stateDir, 'native-apps.json'), 'utf-8'));
  assert.ok(!projection.clients.some((c) => c.clientId === DESK));
  assert.ok(projection.clients.some((c) => c.clientId === CLIENT));
  // The host's discovery document no longer lists it.
  const metadata = JSON.parse(
    await readFile(path.join(dir, 'native', SITE.fqdn, 'oauth-protected-resource.json'), 'utf-8'),
  );
  assert.deepEqual(
    metadata.lamaste_native_clients.map((c) => c.client_id),
    [CLIENT],
  );
});

// ---------------------------------------------------------------------------
// The broker
// ---------------------------------------------------------------------------

test('another client’s request reaches Authelia byte for byte, and its answer comes back as it came', async () => {
  const body =
    'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code&client_id=mx-cli&device_code=x';
  const before = issuer.calls.length;
  const res = await broker('token', body, { authorization: 'Basic bXgtY2xpOnNlY3JldA==' });
  assert.equal(res.statusCode, 201);
  assert.equal(res.headers['x-authelia'], 'yes');
  assert.deepEqual(res.json(), { echo: body, authorization: 'Basic bXgtY2xpOnNlY3JldA==' });
  const sent = issuer.calls[before];
  assert.equal(sent.path, '/api/oidc/token');
  assert.equal(sent.headers['x-forwarded-host'], `auth.${D}`);
  assert.equal(sent.headers['x-forwarded-proto'], 'https');
  // Not a portal of an active domain: nothing reaches Authelia.
  const elsewhere = await broker('token', body, { host: `panel.${D}` });
  assert.equal(elsewhere.statusCode, 404);
  assert.equal(issuer.calls.length, before + 1);
});

test('a native sign-in makes a grant: hashes only, the device named, the sign-in announced', async () => {
  const seen = [];
  const listener = (event) => seen.push(event);
  lib.nativeSignIns.on('sign-in', listener);
  const res = await signIn('ayse', { deviceName: 'Ayşe’s phone' });
  lib.nativeSignIns.off('sign-in', listener);
  assert.equal(res.statusCode, 200, res.body);
  const issued = res.json();
  assert.ok(issued.refresh_token && issued.access_token);
  // device_name is Lamaste's: Authelia never saw it.
  assert.doesNotMatch(issuer.calls.at(-1).body, /device_name/);

  const found = await lib.findRefreshToken(sha(issued.refresh_token));
  assert.equal(found.token.state, 'current');
  assert.equal(found.grant.deviceName, 'Ayşe’s phone');
  assert.equal(found.grant.userAgent, 'TestApp/1.0 (iOS 18)');
  const ayse = await idOf('ayse');
  assert.deepEqual(await lib.liveAccessToken(sha(issued.access_token), CLIENT, 'ayse'), {
    ok: true,
    grantId: found.grant.grantId,
    userId: ayse,
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].userId, ayse);
  // Nothing stored holds a token.
  const db = await lib.getStateDb();
  const dump = JSON.stringify([
    db.prepare('SELECT * FROM native_grants').all(),
    db.prepare('SELECT * FROM native_refresh_tokens').all(),
    db.prepare('SELECT * FROM native_access_tokens').all(),
  ]);
  assert.ok(!dump.includes(issued.refresh_token) && !dump.includes(issued.access_token));
});

test('a sign-in without offline_access, or by someone without standing, makes no grant and revokes what Authelia issued', async () => {
  const noOffline = await signIn('ayse', { scope: 'no-offline' });
  assert.equal(noOffline.statusCode, 400);
  assert.equal(noOffline.json().error, 'invalid_scope');

  // zeynep holds no role on mx.
  const revokedBefore = issuer.revoked.length;
  const refused = await signIn('zeynep');
  assert.equal(refused.statusCode, 400);
  assert.deepEqual(refused.json(), NOT_PERMITTED_BODY, 'the person refused, said so');
  assert.equal(issuer.revoked.length, revokedBefore + 1, 'the refresh token revoked at Authelia');
  assert.deepEqual(await lib.listNativeGrants({ userId: await idOf('zeynep') }), []);

  // mehmet has a role on nx but not the restricted tunnel's grant.
  const noGrant = await signIn('mehmet', { clientId: TUNNEL_CLIENT });
  assert.equal(noGrant.statusCode, 400);
  assert.deepEqual(noGrant.json(), NOT_PERMITTED_BODY);
  // ayse holds it.
  assert.equal((await signIn('ayse', { clientId: TUNNEL_CLIENT })).statusCode, 200);
});

test('client classification (R1, R5): Basic auth, a known token without client_id, another domain, an unknown native id', async () => {
  const { refresh_token: token } = (await signIn('ali')).json();
  const basic = `Basic ${Buffer.from(`${CLIENT}:`).toString('base64')}`;
  const before = issuer.calls.length;
  // A native client named over Basic, no client_id: native, and refused.
  const viaBasic = await broker(
    'token',
    { grant_type: 'refresh_token', refresh_token: token },
    { authorization: basic },
  );
  assert.equal(viaBasic.statusCode, 401);
  assert.equal(viaBasic.json().error, 'invalid_client');
  // The known token under another client's Basic: native still.
  const disguised = await broker(
    'token',
    { grant_type: 'refresh_token', refresh_token: token },
    { authorization: `Basic ${Buffer.from('mx-cli:').toString('base64')}` },
  );
  assert.equal(disguised.statusCode, 401);
  assert.equal(issuer.calls.length, before, 'nothing reached Authelia');
  // An unknown lamaste-native id is never passed through.
  const unknown = await broker('token', {
    grant_type: 'authorization_code',
    code: 'x',
    client_id: 'lamaste-native-nobody',
  });
  assert.equal(unknown.statusCode, 401);
  assert.equal(issuer.calls.length, before);
  // A token still good afterwards: nothing was spent.
  assert.equal((await refreshWith(token)).statusCode, 200);
});

test('a native client of one domain is refused at another domain’s portal (R5)', async () => {
  await lib.addDomain(OTHER, { actor: 'test', logger: quiet }).catch(() => {});
  const db = await lib.getStateDb();
  db.prepare("UPDATE domains SET status = 'active', activated_at = ? WHERE name = ?").run(
    new Date().toISOString(),
    OTHER,
  );
  const code = 'code-cross';
  issuer.codes.set(code, 'ali');
  const res = await broker(
    'token',
    { grant_type: 'authorization_code', code, client_id: CLIENT, code_verifier: 'v'.repeat(43) },
    { host: `auth.${OTHER}` },
  );
  assert.equal(res.statusCode, 401);
  assert.equal(res.json().error, 'invalid_client');
  assert.ok(issuer.codes.has(code), 'the code never reached Authelia');
  // One domain again: a new user joins it (the later tests make one).
  await lib.removeDomain(OTHER, { actor: 'test', logger: quiet });
});

test('refresh: rotation, the grace window (R8), then reuse ends the grant (audited, notified)', async () => {
  const first = (await signIn('selin')).json();
  const second = await refreshWith(first.refresh_token);
  assert.equal(second.statusCode, 200);
  const rotated = second.json();
  assert.notEqual(rotated.refresh_token, first.refresh_token);
  const grantId = (await lib.findRefreshToken(sha(rotated.refresh_token))).grant.grantId;
  assert.equal((await lib.findRefreshToken(sha(first.refresh_token))).token.state, 'spent');
  assert.equal((await lib.liveAccessToken(sha(rotated.access_token), CLIENT, 'selin')).ok, true);

  // A lost answer: the spent token within 30 s gets the same answer.
  const again = await refreshWith(first.refresh_token);
  assert.equal(again.statusCode, 200);
  assert.deepEqual(again.json(), rotated);

  // After the window it is a reuse.
  const db = await lib.getStateDb();
  db.prepare('UPDATE native_refresh_tokens SET grace_until = ? WHERE sha256 = ?').run(
    Date.now() - 1,
    sha(first.refresh_token),
  );
  const reuse = await refreshWith(first.refresh_token);
  assert.equal(reuse.statusCode, 400);
  assert.equal(reuse.json().error, 'invalid_grant');
  const grant = await lib.getNativeGrant(grantId);
  assert.equal(grant.revokedReason, 'reuse');
  assert.equal((await lib.liveAccessToken(sha(rotated.access_token), CLIENT, 'selin')).ok, false);
  assert.equal((await refreshWith(rotated.refresh_token)).statusCode, 400, 'its current token too');
  assert.equal(
    (await audits('native-app.grant.reuse-detected')).filter((a) => a.details.grantId === grantId)
      .length,
    1,
  );
  assert.ok((await lib.listNotifications()).notifications.some((n) => n.source === 'native-apps'));
});

test('two refreshes at once with one token: one rotation, the second gets its answer', async () => {
  const { refresh_token: token } = (await signIn('ali')).json();
  const [a, b] = await Promise.all([refreshWith(token), refreshWith(token)]);
  assert.equal(a.statusCode, 200);
  assert.equal(b.statusCode, 200);
  assert.deepEqual(a.json(), b.json());
  const found = await lib.findRefreshToken(sha(a.json().refresh_token));
  assert.equal(found.grant.revokedAt, null);
});

test('a revocation racing a refresh wins: the new token is revoked at Authelia (R7)', async () => {
  const { refresh_token: token } = (await signIn('ali')).json();
  const grantId = (await lib.findRefreshToken(sha(token))).grant.grantId;
  issuer.beforeRefresh = async () => {
    issuer.beforeRefresh = null;
    await lib.revokeNativeGrants({ grantId }, 'revoked_by_admin');
  };
  const revokedBefore = issuer.revoked.length;
  const res = await refreshWith(token);
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().error, 'invalid_grant');
  assert.equal(issuer.revoked.length, revokedBefore + 1);
  assert.equal((await lib.getNativeGrant(grantId)).revokedReason, 'revoked_by_admin');
});

test('Authelia’s 5xx (R9): down keeps the grant; up three times ends it', async () => {
  const { refresh_token: token } = (await signIn('ali')).json();
  const grantId = (await lib.findRefreshToken(sha(token))).grant.grantId;
  issuer.mode = 'down';
  for (let i = 0; i < 4; i += 1) assert.equal((await refreshWith(token)).statusCode, 503);
  assert.equal((await lib.getNativeGrant(grantId)).revokedAt, null);
  issuer.mode = 'normal';
  issuer.failRefresh = true;
  assert.equal((await refreshWith(token)).statusCode, 503);
  assert.equal((await refreshWith(token)).statusCode, 503);
  assert.equal((await refreshWith(token)).statusCode, 400);
  assert.equal((await lib.getNativeGrant(grantId)).revokedReason, 'issuer_refused');
});

test('Authelia refusing the current token ends the grant; an unknown token never reaches it', async () => {
  const { refresh_token: token } = (await signIn('ali')).json();
  const grantId = (await lib.findRefreshToken(sha(token))).grant.grantId;
  issuer.refresh.delete(token);
  assert.equal((await refreshWith(token)).statusCode, 400);
  assert.equal((await lib.getNativeGrant(grantId)).revokedReason, 'issuer_refused');
  const before = issuer.calls.length;
  assert.equal((await refreshWith('never-issued')).statusCode, 400);
  assert.equal(issuer.calls.length, before);
});

test('an access token Authelia gives another client never makes a rotation', async () => {
  const { refresh_token: token } = (await signIn('ali')).json();
  issuer.mode = 'invalid';
  const res = await refreshWith(token);
  assert.equal(res.statusCode, 400);
  const grant = (await lib.findRefreshToken(sha(token))).grant;
  assert.equal(grant.revokedReason, 'issuer_refused');
});

test('lifetimes: idle and absolute end a grant at refresh and on the bearer path (R10)', async () => {
  const idle = (await signIn('ali')).json();
  const idleGrant = (await lib.findRefreshToken(sha(idle.refresh_token))).grant;
  const abs = (await signIn('ali')).json();
  const absGrant = (await lib.findRefreshToken(sha(abs.refresh_token))).grant;
  const db = await lib.getStateDb();
  db.prepare('UPDATE native_grants SET last_used_at = ? WHERE grant_id = ?').run(
    Date.now() - ((await lib.getNativeClient(CLIENT)).idleDays + 1) * 86_400_000,
    idleGrant.grantId,
  );
  db.prepare('UPDATE native_grants SET absolute_expires_at = ? WHERE grant_id = ?').run(
    Date.now() - 1,
    absGrant.grantId,
  );
  assert.deepEqual(await lib.liveAccessToken(sha(idle.access_token), CLIENT, 'ali'), {
    ok: false,
    reason: 'grant_expired',
  });
  assert.equal((await refreshWith(idle.refresh_token)).statusCode, 400);
  assert.equal((await refreshWith(abs.refresh_token)).statusCode, 400);
  assert.equal((await lib.getNativeGrant(idleGrant.grantId)).revokedReason, 'idle_expired');
  assert.equal((await lib.getNativeGrant(absGrant.grantId)).revokedReason, 'absolute_expired');
});

test('the allow-list: another client, another user, an unknown token', async () => {
  const { access_token: at } = (await signIn('ali')).json();
  assert.deepEqual(await lib.liveAccessToken(sha(at), TUNNEL_CLIENT, 'ali'), {
    ok: false,
    reason: 'wrong_client',
  });
  assert.deepEqual(await lib.liveAccessToken(sha(at), CLIENT, 'ayse'), {
    ok: false,
    reason: 'wrong_user',
  });
  assert.deepEqual(await lib.liveAccessToken(sha('x'), CLIENT, 'ali'), {
    ok: false,
    reason: 'unknown',
  });
});

test('the revocation endpoint ends the app’s grant, answers 200, and tells Authelia', async () => {
  const issued = (await signIn('ali')).json();
  const grantId = (await lib.findRefreshToken(sha(issued.refresh_token))).grant.grantId;
  const res = await broker('revocation', {
    token: issued.refresh_token,
    token_type_hint: 'refresh_token',
    client_id: CLIENT,
  });
  assert.equal(res.statusCode, 200);
  assert.equal((await lib.getNativeGrant(grantId)).revokedReason, 'revoked_by_client');
  assert.ok(issuer.revoked.includes(issued.refresh_token));
  // Another client's id on a known token revokes nothing (RFC 7009).
  const other = (await signIn('ali')).json();
  const otherGrant = (await lib.findRefreshToken(sha(other.refresh_token))).grant.grantId;
  await broker('revocation', { token: other.refresh_token, client_id: TUNNEL_CLIENT });
  assert.equal((await lib.getNativeGrant(otherGrant)).revokedAt, null);
});

test('native rate limits apply to native requests only (R16)', async () => {
  lib.setNativeBrokerForTests(fakeIssuer);
  const passBody = 'grant_type=x&client_id=mx-cli';
  for (let i = 0; i < 130; i += 1) {
    assert.equal((await broker('token', passBody)).statusCode, 201);
  }
  let limited = 0;
  for (let i = 0; i < 125; i += 1) {
    const res = await refreshWith('never-issued');
    if (res.statusCode === 429) limited += 1;
  }
  assert.ok(limited > 0, 'native requests from one address are limited');
  lib.setNativeBrokerForTests(fakeIssuer);
});

// ---------------------------------------------------------------------------
// Standing
// ---------------------------------------------------------------------------

test('disabling or removing a person ends their grants at once (offboarding)', async () => {
  const issued = (await signIn('ali')).json();
  const grantId = (await lib.findRefreshToken(sha(issued.refresh_token))).grant.grantId;
  users.ali = { ...users.ali, disabled: true };
  await saveUsers();
  assert.equal((await lib.getNativeGrant(grantId)).revokedReason, 'standing:disabled');
  assert.equal((await lib.liveAccessToken(sha(issued.access_token), CLIENT, 'ali')).ok, false);
  delete users.ali.disabled;
  await saveUsers();
});

test('losing the last role ends the grant after the recompute; a host grant revoked through the proxy ends it too', async () => {
  const mx = (await signIn('selin')).json();
  const mxGrant = (await lib.findRefreshToken(sha(mx.refresh_token))).grant.grantId;
  const role = gatekeeper.grants.find((g) => g.principalId === 'selin' && g.resourceId === 'mx');
  gatekeeper.grants.splice(gatekeeper.grants.indexOf(role), 1);
  await lib.recomputeAudiences({ logger: quiet });
  await lib.scheduleNativeStandingCheck({});
  assert.equal((await lib.getNativeGrant(mxGrant)).revokedReason, 'standing:no_role');

  const nx = (await signIn('ayse', { clientId: TUNNEL_CLIENT })).json();
  const nxGrant = (await lib.findRefreshToken(sha(nx.refresh_token))).grant.grantId;
  const hostGrant = gatekeeper.grants.find(
    (g) => g.principalId === 'ayse' && g.resourceType === 'tunnel',
  );
  const res = await call('DELETE', `/api/gatekeeper/grants/${hostGrant.grantId}`);
  assert.ok(res.statusCode < 400, res.body);
  await settle();
  await lib.scheduleNativeStandingCheck({ checkHostGrant: true });
  assert.equal((await lib.getNativeGrant(nxGrant)).revokedReason, 'standing:no_grant');
});

test('Gatekeeper unreachable never ends a grant, and a refresh then answers 503', async () => {
  gatekeeper.addGrant({
    principalType: 'user',
    principalId: 'ayse',
    resourceType: 'tunnel',
    resourceId: TUNNEL.id,
    context: {},
  });
  const nx = (await signIn('ayse', { clientId: TUNNEL_CLIENT })).json();
  const grantId = (await lib.findRefreshToken(sha(nx.refresh_token))).grant.grantId;
  gatekeeper.state.unreachable = true;
  try {
    assert.equal(await lib.runNativeStandingCheck({ checkHostGrant: true }), 0);
    assert.equal((await refreshWith(nx.refresh_token, TUNNEL_CLIENT)).statusCode, 503);
    assert.equal((await lib.getNativeGrant(grantId)).revokedAt, null);
  } finally {
    gatekeeper.state.unreachable = false;
  }
});

test('leaving the domain ends the grant (the recompute after a membership change)', async () => {
  const issued = (await signIn('ayse')).json();
  const grantId = (await lib.findRefreshToken(sha(issued.refresh_token))).grant.grantId;
  await lib.removeDomainMember(D, 'ayse', { actor: 'test', logger: quiet });
  await settle();
  await lib.scheduleNativeStandingCheck({});
  assert.equal((await lib.getNativeGrant(grantId)).revokedReason, 'standing:not_member');
  await lib.addDomainMember(D, 'ayse', { actor: 'test', logger: quiet });
});

test('erasing a removed person forgets their grants and queued events', async () => {
  users.erasable = person('E', `e@${D}`);
  await saveUsers();
  gatekeeper.addGrant({
    principalType: 'user',
    principalId: 'erasable',
    resourceType: 'plugin',
    resourceId: 'mx',
    context: { roles: ['viewer'] },
  });
  await lib.recomputeAudiences({ logger: quiet });
  const issued = (await signIn('erasable')).json();
  const userId = await idOf('erasable');
  const db = await lib.getStateDb();
  db.prepare(
    "INSERT INTO native_sign_in_events (plugin, user_id, at, client_id) VALUES ('mx', ?, ?, ?)",
  ).run(userId, Date.now(), CLIENT);
  delete users.erasable;
  await saveUsers();
  const ended = (await lib.listNativeGrants({ userId, status: 'all' }))[0];
  assert.equal(ended.endedReason, 'standing:removed');
  await lib.eraseDirectoryUser(userId, { actor: 'test', logger: quiet });
  assert.deepEqual(await lib.listNativeGrants({ userId, status: 'all' }), []);
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM native_sign_in_events WHERE user_id = ?').get(userId).n,
    0,
  );
  assert.equal(await lib.findRefreshToken(sha(issued.refresh_token)), null);
});

// ---------------------------------------------------------------------------
// The API, disabling and deleting
// ---------------------------------------------------------------------------

test('grants are listed per client and per person, and an administrator ends one or all of a person’s', async () => {
  const one = (await signIn('mehmet', { deviceName: 'Phone' })).json();
  await signIn('mehmet', { deviceName: 'Tablet' });
  const mehmet = await idOf('mehmet');
  const listed = await call('GET', `/api/native-apps/${CLIENT}/grants?userId=${mehmet}`);
  assert.equal(listed.statusCode, 200);
  const grants = listed.json().grants;
  assert.deepEqual(grants.map((g) => g.deviceName).sort(), ['Phone', 'Tablet']);
  assert.ok(grants.every((g) => g.username === 'mehmet' && g.status === 'live'));
  const byUser = await call('GET', '/api/users/mehmet/native-grants');
  assert.equal(byUser.json().grants.length, 2);

  const phone = grants.find((g) => g.deviceName === 'Phone');
  const del = await call('DELETE', `/api/native-apps/${CLIENT}/grants/${phone.grantId}`);
  assert.deepEqual(del.json(), { ok: true, ended: 1 });
  assert.equal((await lib.getNativeGrant(phone.grantId)).revokedReason, 'revoked_by_admin');
  assert.equal((await refreshWith(one.refresh_token)).statusCode, 400);
  const all = await call('POST', `/api/native-apps/${CLIENT}/grants/revoke`, { userId: mehmet });
  assert.deepEqual(all.json(), { ok: true, ended: 1 });
  assert.equal(
    (await call('GET', `/api/native-apps/${CLIENT}/grants?status=ended&userId=${mehmet}`)).json()
      .grants.length,
    2,
  );
  assert.equal(
    (await call('GET', `/api/native-apps/${CLIENT}/grants?status=nope`)).statusCode,
    400,
  );
});

test('disabling a client ends its grants and takes it out of Authelia and the projection', async () => {
  const issued = (await signIn('ali')).json();
  const grantId = (await lib.findRefreshToken(sha(issued.refresh_token))).grant.grantId;
  const res = await call('PATCH', `/api/native-apps/${CLIENT}`, { enabled: false });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().client.served, false);
  assert.equal((await lib.getNativeGrant(grantId)).revokedReason, 'client_disabled');
  assert.ok(!provider.options.nativeClients.some((c) => c.clientId === CLIENT));
  const projection = JSON.parse(await readFile(path.join(stateDir, 'native-apps.json'), 'utf-8'));
  assert.ok(!projection.clients.some((c) => c.clientId === CLIENT));
  // A disabled client signs no one in.
  assert.equal((await signIn('ali')).statusCode, 401);
  assert.equal(
    (await call('PATCH', `/api/native-apps/${CLIENT}`, { enabled: true })).json().client.served,
    true,
  );
  const bad = await call('PATCH', `/api/native-apps/${CLIENT}`, { idleDays: 200 });
  assert.equal(bad.statusCode, 400);
});

test('a refusal of the person carries lamaste_error; a bad code, a spent or unknown token, a disabled client do not', async () => {
  assert.equal(NATIVE_REFUSAL_MEMBER, 'lamaste_error');
  assert.equal(NATIVE_REFUSAL_NOT_PERMITTED, 'not_permitted');
  const db = await lib.getStateDb();
  const setStatus = (username, status) =>
    db.prepare('UPDATE directory_users SET status = ? WHERE username = ?').run(status, username);

  // A code Authelia does not know: its answer as it came, no member.
  const badCode = await broker('token', {
    grant_type: 'authorization_code',
    code: 'never-issued',
    client_id: CLIENT,
    redirect_uri: `https://${SITE.fqdn}/oauth/callback`,
    code_verifier: 'v'.repeat(43),
  });
  assert.equal(badCode.statusCode, 400);
  assert.deepEqual(badCode.json(), { error: 'invalid_grant' });

  // An unknown refresh token: the broker's own invalid_grant, no member.
  const unknown = await refreshWith('never-issued-either');
  assert.equal(unknown.statusCode, 400);
  assert.equal(unknown.json().error, 'invalid_grant');
  assert.equal(NATIVE_REFUSAL_MEMBER in unknown.json(), false);

  // The person stops being active between the standing and the grant
  // (Gatekeeper asked for the restricted host's holders meanwhile): no
  // grant, the tokens revoked at Authelia, the person refused.
  gatekeeper.state.beforeRequest = async (method, apiPath) => {
    if (method !== 'GET' || !apiPath.includes('resourceType=tunnel')) return;
    gatekeeper.state.beforeRequest = null;
    setStatus('ayse', 'disabled');
  };
  const revokedBefore = issuer.revoked.length;
  const stateDb = await lib.getStateDb();
  const ayseId = await idOf('ayse');
  const grantsOfAyse = () =>
    stateDb
      .prepare('SELECT COUNT(*) AS n FROM native_grants WHERE client_id = ? AND user_id = ?')
      .get(TUNNEL_CLIENT, ayseId).n;
  const grantsBefore = grantsOfAyse();
  try {
    const raced = await signIn('ayse', { clientId: TUNNEL_CLIENT });
    assert.equal(gatekeeper.state.beforeRequest, null, 'the race was played');
    assert.equal(raced.statusCode, 400, raced.body);
    assert.deepEqual(raced.json(), NOT_PERMITTED_BODY);
    assert.equal(issuer.revoked.length, revokedBefore + 1, 'the refresh token revoked');
    assert.equal(grantsOfAyse(), grantsBefore, 'no grant was created');
  } finally {
    gatekeeper.state.beforeRequest = null;
    setStatus('ayse', 'active');
  }

  // At a refresh, a standing the broker finds failed: the grant ends, and
  // the person is refused the same way.
  const issued = (await signIn('ali')).json();
  const grantId = (await lib.findRefreshToken(sha(issued.refresh_token))).grant.grantId;
  setStatus('ali', 'disabled');
  try {
    const refused = await refreshWith(issued.refresh_token);
    assert.equal(refused.statusCode, 400);
    assert.deepEqual(refused.json(), NOT_PERMITTED_BODY);
    assert.equal((await lib.getNativeGrant(grantId)).revokedReason, 'standing:disabled');
    // That token again: a grant already ended, plain invalid_grant.
    const after = await refreshWith(issued.refresh_token);
    assert.equal(after.statusCode, 400);
    assert.equal(NATIVE_REFUSAL_MEMBER in after.json(), false);
  } finally {
    setStatus('ali', 'active');
  }

  // A spent token within its grace window, the person no longer active:
  // no grace answer, the person refused.
  const first = (await signIn('ali')).json();
  assert.equal((await refreshWith(first.refresh_token)).statusCode, 200);
  setStatus('ali', 'disabled');
  try {
    const graced = await refreshWith(first.refresh_token);
    assert.equal(graced.statusCode, 400);
    assert.deepEqual(graced.json(), NOT_PERMITTED_BODY);
    const { grant } = await lib.findRefreshToken(sha(first.refresh_token));
    assert.equal(grant.revokedReason, 'standing:disabled');
  } finally {
    setStatus('ali', 'active');
  }

  // A spent token after its window is a reuse: plain invalid_grant.
  const spent = (await signIn('ali')).json();
  assert.equal((await refreshWith(spent.refresh_token)).statusCode, 200);
  db.prepare('UPDATE native_refresh_tokens SET grace_until = ? WHERE sha256 = ?').run(
    Date.now() - 1,
    sha(spent.refresh_token),
  );
  const reuse = await refreshWith(spent.refresh_token);
  assert.equal(reuse.statusCode, 400);
  assert.equal(NATIVE_REFUSAL_MEMBER in reuse.json(), false);

  // A disabled client is not the person: plain invalid_grant at refresh.
  const other = (await signIn('ali')).json();
  db.prepare('UPDATE native_clients SET enabled = 0 WHERE client_id = ?').run(CLIENT);
  try {
    const clientOff = await refreshWith(other.refresh_token);
    assert.equal(clientOff.statusCode, 400);
    assert.equal(clientOff.json().error, 'invalid_grant');
    assert.equal(NATIVE_REFUSAL_MEMBER in clientOff.json(), false);
    const { grant } = await lib.findRefreshToken(sha(other.refresh_token));
    assert.equal(grant.revokedReason, 'client_disabled');
  } finally {
    db.prepare('UPDATE native_clients SET enabled = 1 WHERE client_id = ?').run(CLIENT);
  }
});

test('a deleted host takes its client with it (host_deleted)', async () => {
  const issued = (await signIn('ayse', { clientId: TUNNEL_CLIENT })).json();
  const grantId = (await lib.findRefreshToken(sha(issued.refresh_token))).grant.grantId;
  await lib.writeTunnels((await lib.readTunnels()).filter((t) => t.id !== TUNNEL.id));
  assert.deepEqual(await lib.reconcileNativeClientHosts(quiet), [TUNNEL_CLIENT]);
  assert.equal((await call('GET', `/api/native-apps/${TUNNEL_CLIENT}`)).statusCode, 404);
  assert.equal(await lib.getNativeGrant(grantId), null);
  const deleted = await audits('native-app.deleted');
  assert.equal(deleted[0].details.reason, 'host_deleted');
});

test('deleting a client ends and forgets its grants', async () => {
  const issued = (await signIn('ali')).json();
  const res = await call('DELETE', `/api/native-apps/${CLIENT}`);
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(await lib.findRefreshToken(sha(issued.refresh_token)), null);
  assert.deepEqual((await call('GET', '/api/native-apps')).json().clients, []);
  assert.deepEqual(provider.options.nativeClients, []);
});

// ---------------------------------------------------------------------------
// The host's files (D6) and sign-in events (D7)
// ---------------------------------------------------------------------------

/** A native client on the site again (the tests above deleted theirs). */
async function siteClient(extra = {}) {
  const res = await call('POST', '/api/native-apps', {
    slug: 'mobile',
    hostKind: 'site',
    hostId: SITE.id,
    name: 'Mobile',
    redirectPaths: ['/oauth/callback', '/auth/done'],
    ...extra,
  });
  assert.equal(res.statusCode, 201, res.body);
  return res.json().client;
}

test('a served client’s host gets its association files and redirect page — only the redirect paths claimed', async () => {
  await siteClient({
    associations: {
      ios: { teamId: 'ABCDE12345', bundleIds: ['com.example.app'] },
      android: [
        {
          packageName: 'com.example.app',
          sha256CertFingerprints: [Array.from({ length: 32 }, () => 'AB').join(':')],
        },
      ],
    },
  });
  const dirOf = path.join(dir, 'native', SITE.fqdn);
  assert.deepEqual((await readdir(dirOf)).sort(), [
    'apple-app-site-association',
    'assetlinks.json',
    'native-host.json',
    'oauth-protected-resource.json',
    'redirect.html',
  ]);
  const metadata = JSON.parse(
    await readFile(path.join(dirOf, 'oauth-protected-resource.json'), 'utf-8'),
  );
  assert.equal(metadata.resource, `https://${SITE.fqdn}`);
  assert.deepEqual(metadata.authorization_servers, [`https://auth.${D}`]);
  assert.deepEqual(metadata.lamaste_native_clients, [
    {
      client_id: CLIENT,
      kind: 'mobile',
      redirect_uris: [`https://${SITE.fqdn}/oauth/callback`, `https://${SITE.fqdn}/auth/done`],
    },
  ]);
  const aasa = JSON.parse(await readFile(path.join(dirOf, 'apple-app-site-association'), 'utf-8'));
  assert.deepEqual(aasa.applinks.details, [
    {
      appIDs: ['ABCDE12345.com.example.app'],
      components: [{ '/': '/oauth/callback' }, { '/': '/auth/done' }],
    },
  ]);
  assert.deepEqual(aasa.webcredentials.apps, ['ABCDE12345.com.example.app']);
  const links = JSON.parse(await readFile(path.join(dirOf, 'assetlinks.json'), 'utf-8'));
  assert.equal(links[0].target.package_name, 'com.example.app');
  const page = await readFile(path.join(dirOf, 'redirect.html'), 'utf-8');
  assert.doesNotMatch(page, /<script/i);

  assert.deepEqual(await lib.nativeHostOf(SITE.fqdn), {
    dir: dirOf,
    redirectPaths: ['/oauth/callback', '/auth/done'],
    appleAppSiteAssociation: true,
    assetLinks: true,
  });
  assert.equal(await lib.nativeHostOf(TUNNEL.fqdn), null);

  // iOS only now: the Android file goes; nothing rewritten that did not change.
  await call('PATCH', `/api/native-apps/${CLIENT}`, {
    associations: { ios: { teamId: 'ABCDE12345', bundleIds: ['com.example.app'] } },
  });
  assert.deepEqual((await readdir(dirOf)).sort(), [
    'apple-app-site-association',
    'native-host.json',
    'oauth-protected-resource.json',
    'redirect.html',
  ]);
  assert.deepEqual(await lib.syncNativeAppFiles({ logger: quiet }), [], 'nothing changed');

  // Disabled: the host serves none of it.
  await call('PATCH', `/api/native-apps/${CLIENT}`, { enabled: false });
  assert.deepEqual(await readdir(path.join(dir, 'native')), []);
  assert.equal(await lib.nativeHostOf(SITE.fqdn), null);
  assert.equal((await call('DELETE', `/api/native-apps/${CLIENT}`)).statusCode, 200);
});

test('a sign-in reaches the plugins of the host that declare signInEvents — sealed, acknowledged, at least once', async () => {
  // mx declares sign-in events; its version approved.
  const identity = normalizeIdentityBlock({
    roles: [{ id: 'viewer', label: 'Viewer' }],
    signInEvents: true,
  });
  const plugins = await lib.readPlugins();
  await lib.writePlugins({
    plugins: plugins.plugins.map((p) => (p.name === 'mx' ? { ...p, identity } : p)),
  });
  const mx = await lib.findPlugin('mx');
  await lib.recordApprovedSet(mx, lib.installedApproval(mx).digest, mx.version, 'admin');
  assert.equal(await lib.installedVersionApproved(mx), true);

  // The agent half: core's verifier and sign-in handler on loopback.
  const secret = crypto.randomBytes(32).toString('hex');
  const received = [];
  let failing = false;
  const configPath = path.join(dir, 'mx-half.json');
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const out = await handler.handle({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks),
      });
      res.writeHead(out.status, out.headers);
      res.end(out.bodyText);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await writeFile(
    configPath,
    JSON.stringify({
      plugin: 'mx',
      port,
      secret,
      issuedAt: '2026-11-10T00:00:00.000Z',
      fetchedAt: '2026-11-10T00:00:00.000Z',
      acknowledged: true,
    }),
    { mode: 0o600 },
  );
  const handler = createSignInEventsHandler({
    verifier: createCallerAssertionVerifier({ configPath, plugin: 'mx' }),
    onEvents: (events) => {
      if (failing) throw new Error('kept nowhere');
      received.push(...events);
    },
  });
  let clock = Date.now();
  lib.setSignInEventsDepsForTests({
    now: () => clock,
    hostingOf: async () => ({
      plugin: 'mx',
      port,
      current: { secret, issuedAt: '2026-11-10T00:00:00.000Z' },
      acknowledgedIssuedAt: '2026-11-10T00:00:00.000Z',
    }),
  });
  try {
    await siteClient();
    const ayse = await idOf('ayse');
    const zeynep = await idOf('zeynep');
    // ayse is in mx's audience; zeynep holds no role there.
    assert.deepEqual(await lib.queueSignInEvent({ clientId: CLIENT, userId: ayse, at: clock }), [
      'mx',
    ]);
    assert.deepEqual(
      await lib.queueSignInEvent({ clientId: CLIENT, userId: zeynep, at: clock }),
      [],
    );
    // A client of no served host tells no one.
    assert.deepEqual(
      await lib.queueSignInEvent({ clientId: 'lamaste-native-none', userId: ayse, at: clock }),
      [],
    );
    // Queuing starts the delivery; this one waits behind it (one per plugin).
    const after = await lib.deliverSignInEvents('mx', { logger: quiet, force: true });
    assert.equal(after.status, 'idle', JSON.stringify(after));
    assert.equal(received.length, 1);
    assert.equal(received[0].userId, ayse);
    assert.deepEqual(received[0].client, { kind: 'native', clientId: CLIENT });
    assert.equal(received[0].at, new Date(clock).toISOString());
    const db = await lib.getStateDb();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM native_sign_in_events').get().n, 0);

    // The half fails: the event stays queued, and the next try waits.
    failing = true;
    await lib.queueSignInEvent({ clientId: CLIENT, userId: ayse, at: clock });
    assert.equal(
      (await lib.deliverSignInEvents('mx', { logger: quiet, force: true })).status,
      'failed',
    );
    assert.equal((await lib.deliverSignInEvents('mx', { logger: quiet })).status, 'waiting');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM native_sign_in_events').get().n, 1);

    // Seven days later it is dropped undelivered, counted in the audit.
    clock += 8 * 86_400_000;
    assert.equal(
      (await lib.deliverSignInEvents('mx', { logger: quiet, force: true })).status,
      'idle',
    );
    const [dropped] = await audits('plugin.sign-in-events.dropped');
    assert.equal(dropped.details.count, 1);
    assert.equal(received.length, 1);
  } finally {
    lib.setSignInEventsDepsForTests(null);
    server.close();
    await call('DELETE', `/api/native-apps/${CLIENT}`);
  }
});

// ---------------------------------------------------------------------------
// Security review (2026-11-10): H1, M1, L1, L2, L5
// ---------------------------------------------------------------------------

/** A request to the broker with a body and headers of the test's choosing. */
function rawBroker(endpoint, payload, headers) {
  return app.inject({
    method: 'POST',
    url: `/api/native-apps/oauth/${endpoint}`,
    headers: { host: `auth.${D}`, ...headers },
    payload,
  });
}

test('H1: anything but a form is refused for every client before it is classified', async () => {
  await siteClient();
  const { refresh_token: token } = (await signIn('ali')).json();
  const before = issuer.calls.length;
  const nativeForm = `grant_type=refresh_token&refresh_token=${token}&client_id=${CLIENT}`;
  const boundary = 'x-boundary';
  const multipart =
    `--${boundary}\r\nContent-Disposition: form-data; name="grant_type"\r\n\r\nrefresh_token\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="refresh_token"\r\n\r\n${token}\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="client_id"\r\n\r\n${CLIENT}\r\n` +
    `--${boundary}--\r\n`;
  const cases = [
    ['multipart', multipart, { 'content-type': `multipart/form-data; boundary=${boundary}` }],
    ['no type', nativeForm, {}],
    ['text/plain', nativeForm, { 'content-type': 'text/plain' }],
    [
      'json',
      JSON.stringify({ grant_type: 'refresh_token' }),
      { 'content-type': 'application/json' },
    ],
    [
      'a form, gzip-encoded',
      nativeForm,
      { 'content-type': 'application/x-www-form-urlencoded', 'content-encoding': 'gzip' },
    ],
    // A plugin client's request in another type is refused too: no body
    // the broker cannot read reaches Authelia.
    [
      'another client, multipart',
      multipart.replaceAll(CLIENT, 'mx-cli'),
      { 'content-type': `multipart/form-data; boundary=${boundary}` },
    ],
  ];
  for (const [label, payload, headers] of cases) {
    for (const endpoint of ['token', 'revocation']) {
      const res = await rawBroker(endpoint, payload, headers);
      assert.equal(res.statusCode, 400, `${label} (${endpoint}): ${res.body}`);
      assert.equal(res.json().error, 'invalid_request', label);
    }
  }
  assert.equal(issuer.calls.length, before, 'nothing reached Authelia');

  // The form type in another case, with parameters: a form.
  const mixed = await rawBroker('token', nativeForm, {
    'content-type': 'Application/X-WWW-Form-Urlencoded; charset=UTF-8',
  });
  assert.equal(mixed.statusCode, 200, mixed.body);
  const next = mixed.json().refresh_token;

  // A native refresh token under another client's id: native (the token is
  // known), never passed on.
  const disguised = await broker('token', {
    grant_type: 'refresh_token',
    refresh_token: next,
    client_id: 'mx-cli',
  });
  assert.equal(disguised.statusCode, 400);
  assert.equal(disguised.json().error, 'invalid_grant');
  // A client assertion naming the native client: native, and refused (public client).
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const assertion = `${enc({ alg: 'RS256' })}.${enc({ iss: CLIENT, sub: CLIENT })}.sig`;
  const asserted = await broker('token', {
    grant_type: 'refresh_token',
    refresh_token: 'unknown',
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: assertion,
  });
  assert.equal(asserted.statusCode, 401);
  assert.equal(asserted.json().error, 'invalid_client');
  // A Basic header the broker cannot read: refused, not passed on.
  const unreadable = await broker(
    'token',
    { grant_type: 'refresh_token', refresh_token: 'x' },
    { authorization: 'Basic not*base64' },
  );
  assert.equal(unreadable.statusCode, 401);
  assert.equal(issuer.calls.length, before + 1, 'only the form reached Authelia');
  assert.equal((await refreshWith(next)).statusCode, 200, 'the grant lived through it all');
});

test('L1: a client deleted while Authelia answered a code exchange: its tokens revoked there, invalid_client', async () => {
  const code = `code-${crypto.randomUUID()}`;
  issuer.codes.set(code, 'ali');
  const revokedBefore = issuer.revoked.length;
  issuer.beforeCode = async () => {
    const db = await lib.getStateDb();
    db.prepare('UPDATE native_clients SET enabled = 0 WHERE client_id = ?').run(CLIENT);
  };
  try {
    const res = await broker('token', {
      grant_type: 'authorization_code',
      code,
      client_id: CLIENT,
      redirect_uri: `https://${SITE.fqdn}/oauth/callback`,
      code_verifier: 'v'.repeat(43),
    });
    assert.equal(res.statusCode, 401, res.body);
    assert.equal(res.json().error, 'invalid_client');
    assert.equal(issuer.revoked.length, revokedBefore + 1, 'the issued refresh token revoked');
  } finally {
    const db = await lib.getStateDb();
    db.prepare('UPDATE native_clients SET enabled = 1 WHERE client_id = ?').run(CLIENT);
  }
});

test('L2: a grace answer is given only on the client’s portal, within the grant’s lifetimes', async () => {
  const first = (await signIn('ali')).json();
  const rotated = await refreshWith(first.refresh_token);
  assert.equal(rotated.statusCode, 200);
  assert.equal((await refreshWith(first.refresh_token)).statusCode, 200, 'the grace answer');

  // At another domain's portal: refused, the grant untouched.
  await lib.addDomain(OTHER, { actor: 'test', logger: quiet }).catch(() => {});
  const db = await lib.getStateDb();
  db.prepare("UPDATE domains SET status = 'active', activated_at = ? WHERE name = ?").run(
    new Date().toISOString(),
    OTHER,
  );
  try {
    const elsewhere = await broker(
      'token',
      { grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: CLIENT },
      { host: `auth.${OTHER}` },
    );
    assert.equal(elsewhere.statusCode, 401, elsewhere.body);
    assert.equal(elsewhere.json().error, 'invalid_client');
  } finally {
    await lib.removeDomain(OTHER, { actor: 'test', logger: quiet });
  }
  const { grant } = await lib.findRefreshToken(sha(first.refresh_token));
  assert.equal(grant.revokedAt, null);

  // Past its absolute lifetime: no grace answer, and the grant ends.
  db.prepare('UPDATE native_grants SET absolute_expires_at = ? WHERE grant_id = ?').run(
    Date.now() - 1000,
    grant.grantId,
  );
  const expired = await refreshWith(first.refresh_token);
  assert.equal(expired.statusCode, 400);
  assert.equal((await lib.getNativeGrant(grant.grantId)).revokedReason, 'absolute_expired');
});

test('M1: a client on a public or disabled host is not served; the guard keeps Authorization from its backend', async () => {
  const client = {
    clientId: 'lamaste-native-x',
    hostKind: 'tunnel',
    hostId: 't-x',
    enabled: true,
    redirectPaths: ['/cb'],
  };
  const tunnel = {
    id: 't-x',
    type: 'app',
    fqdn: `x.${D}`,
    agentLabel: 'agent-a',
    accessMode: 'authenticated',
    enabled: true,
  };
  const resolve = (entry, unguarded = new Set()) =>
    lib.resolveNativeClient(client, { tunnels: [entry], sites: [], domains: [D], unguarded });
  assert.equal(resolve(tunnel).served, true);
  // A state that does not say which hosts lack the guard admits nothing.
  for (const tunnels of [[tunnel], []]) {
    assert.throws(
      () => lib.resolveNativeClient(client, { tunnels, sites: [], domains: [D] }),
      TypeError,
    );
  }
  assert.equal(resolve(tunnel, new Set([tunnel.fqdn])).reason, 'host_guard_pending');
  assert.equal(resolve({ ...tunnel, accessMode: 'public' }).reason, 'host_public');
  assert.equal(resolve({ ...tunnel, enabled: false }).reason, 'host_disabled');

  const { renderTunnelVhost } = await import('../src/lib/nginx.js');
  const { createRequire } = await import('node:module');
  const { fileURLToPath } = await import('node:url');
  const { validateVhost } = createRequire(import.meta.url)(
    fileURLToPath(new URL('../../../provisioners/server/scripts/lamaste-priv', import.meta.url)),
  );
  const guard = /proxy_set_header Authorization "";\s+proxy_hide_header WWW-Authenticate;/;
  for (const mode of ['public', 'authenticated', 'restricted']) {
    const plain = renderTunnelVhost(mode, `x.${D}`, D, 8080).config;
    assert.doesNotMatch(plain, guard, `${mode}: no client, no guard`);
    const guarded = renderTunnelVhost(mode, `x.${D}`, D, 8080, undefined, {
      nativeGuard: true,
    }).config;
    assert.match(guarded, guard, `${mode}: a client, served or not — the guard`);
    assert.doesNotThrow(() => validateVhost(guarded), mode);
  }
});

test('L5: sign-in events of a person who left the plugin’s audience are dropped at delivery, never sent', async () => {
  const sent = [];
  lib.setSignInEventsDepsForTests({
    hostingOf: async () => ({
      plugin: 'mx',
      port: 1,
      current: { secret: 'a'.repeat(64), issuedAt: '2026-11-10T00:00:00.000Z' },
      acknowledgedIssuedAt: '2026-11-10T00:00:00.000Z',
    }),
    call: async ({ body }) => {
      const out = body('n'.repeat(32));
      sent.push(out);
      return { ok: true, status: 200, body: { acknowledged: out.to } };
    },
  });
  try {
    const ali = await idOf('ali');
    // Queued while ali holds a role; a delivery that cannot run yet.
    const db = await lib.getStateDb();
    db.prepare(
      'INSERT INTO native_sign_in_events (plugin, user_id, at, client_id) VALUES (?, ?, ?, ?)',
    ).run('mx', ali, Date.now(), CLIENT);
    // ali loses the role: no longer in mx's audience.
    const role = gatekeeper.grants.find((g) => g.principalId === 'ali' && g.resourceId === 'mx');
    gatekeeper.grants.splice(gatekeeper.grants.indexOf(role), 1);
    await lib.recomputeAudiences({ logger: quiet });
    const result = await lib.deliverSignInEvents('mx', { logger: quiet, force: true });
    assert.equal(result.status, 'delivered', JSON.stringify(result));
    assert.equal(result.dropped, 1);
    assert.equal(sent.length, 0, 'nothing sent of a person the plugin no longer knows');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM native_sign_in_events').get().n, 0);
  } finally {
    lib.setSignInEventsDepsForTests(null);
  }
});
