/**
 * Peer request paths and peer scopes, hardened (4.17):
 *
 * - a peer call's request target is refused `400 bad_path` before any scope
 *   or endpoint is matched when the provider's router could read it
 *   otherwise than the relay (`peerRequestPathProblem`) — attack tables,
 *   legitimate paths, and a seeded fuzz checked against WHATWG URL parsing
 *   and against Fastify's own router;
 * - every endpoint a request can reach belongs to exactly one scope of its
 *   plugin (`peerScopeAmbiguities`, enforced by `validateManifest`) —
 *   overlapping and disjoint tables, and a fuzz against brute force.
 *
 * The repository has no property-test library: the fuzz uses a seeded
 * generator, so a failure names its seed and input and reproduces.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';

import {
  PEER_PATH_PROBLEMS,
  PeersBlockSchema,
  ManifestValidationError,
  describePeerScopeAmbiguities,
  matchPeerEndpoint,
  parsePeerEndpointPath,
  peerEndpointAdmitsRoute,
  peerPatternsOverlap,
  peerRequestPathProblem,
  peerScopeAmbiguities,
  validateInstalledManifest,
  validateManifest,
} from '../dist/index.js';
import { createPeerGateway } from '../dist/server/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** mulberry32: a small seeded PRNG, so a fuzz failure reproduces. */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rand, list) {
  return list[Math.floor(rand() * list.length)];
}

/** A scope that admits every path of one, two or more segments. */
const WIDE = PeersBlockSchema.parse({
  provides: {
    'plugin-a:scope-x': {
      description: 'Everything',
      endpoints: [
        { method: 'GET', path: '/:a' },
        { method: 'GET', path: '/:a/:b' },
        { method: 'GET', path: '/:a/*' },
      ],
    },
  },
}).provides['plugin-a:scope-x'];

function manifest(provides) {
  return {
    name: 'plugin-a',
    version: '1.0.0',
    description: 'A plugin with peers',
    hosting: 'agent',
    agent: {},
    peers: { provides },
  };
}

// ---------------------------------------------------------------------------
// (a) Request paths
// ---------------------------------------------------------------------------

/** [request target, the reason it is refused] — every one refused, whatever the scope declares. */
const ATTACKS = [
  // Not origin form.
  ['', 'not_origin_form'],
  ['units/1', 'not_origin_form'],
  ['?q=1', 'not_origin_form'],
  ['*', 'not_origin_form'],
  ['http://elsewhere.invalid/units/1', 'not_origin_form'],
  // Empty segments: refused, never normalised.
  ['/', 'empty_segment'],
  ['//units/1', 'empty_segment'],
  ['/units//1', 'empty_segment'],
  ['/units/1/', 'empty_segment'],
  ['/units/1//', 'empty_segment'],
  ['/units/1/?q=1', 'empty_segment'],
  // Dot segments, raw or encoded, mixed, either case.
  ['/.', 'dot_segment'],
  ['/..', 'dot_segment'],
  ['/units/.', 'dot_segment'],
  ['/units/..', 'dot_segment'],
  ['/units/../admin', 'dot_segment'],
  ['/units/./1', 'dot_segment'],
  ['/units/%2e', 'dot_segment'],
  ['/units/%2E', 'dot_segment'],
  ['/units/%2e%2e', 'dot_segment'],
  ['/units/%2E%2E/admin', 'dot_segment'],
  ['/units/.%2E', 'dot_segment'],
  ['/units/%2e.', 'dot_segment'],
  ['/units/.%2e/x', 'dot_segment'],
  ['/units/%2E./x', 'dot_segment'],
  ['/%2e%2e/%2e%2e/etc', 'dot_segment'],
  ['/files/..?download=1', 'dot_segment'],
  // An escape of an unreserved character: a decoding router reads it as the
  // literal it spells (`/units/%65xport` → the static `/units/export`).
  ['/units/%65xport', 'encoded_unreserved'],
  ['/units/expor%74', 'encoded_unreserved'],
  ['/units/%45XPORT', 'encoded_unreserved'],
  ['/%75nits/42', 'encoded_unreserved'],
  ['/units/%41', 'encoded_unreserved'],
  ['/units/%30', 'encoded_unreserved'],
  ['/units/a%2Db', 'encoded_unreserved'],
  ['/units/a%5fb', 'encoded_unreserved'],
  ['/units/a%7Eb', 'encoded_unreserved'],
  ['/units/a%2eb', 'encoded_unreserved'],
  ['/units/%2e%2e%2e', 'encoded_unreserved'],
  ['/units/...%2e', 'encoded_unreserved'],
  // A segment longer than 100 code units once decoded: Fastify's router
  // falls back from `/units/:id` to `/units/*` (the fuzz counter-example).
  [`/units/${'x'.repeat(101)}`, 'segment_too_long'],
  [`/units/${'%C3%A9'.repeat(101)}`, 'segment_too_long'],
  [`/units/${'%F0%9F%98%80'.repeat(51)}`, 'segment_too_long'], // 102 UTF-16 code units
  [`/${'a'.repeat(101)}/1`, 'segment_too_long'],
  // A semicolon in the path: a router that delimits on it would cut there.
  ['/units/export;x', 'bad_char'],
  ['/units/42;jsessionid=1', 'bad_char'],
  ['/units;/42', 'bad_char'],
  ['/units/;', 'bad_char'],
  // Backslashes, raw or encoded, either case.
  ['/units\\1', 'backslash'],
  ['/units/..\\admin', 'backslash'],
  ['/\\elsewhere.invalid', 'backslash'],
  ['/units/a%5cb', 'backslash'],
  ['/units/a%5Cb', 'backslash'],
  ['/units/%5C..%5Cadmin', 'backslash'],
  // Encoded slashes.
  ['/units/a%2fb', 'encoded_slash'],
  ['/units/a%2Fb', 'encoded_slash'],
  ['/units%2F..%2Fadmin', 'encoded_slash'],
  ['/files/%2Fetc%2Fpasswd', 'encoded_slash'],
  // An encoded percent: a second decoding would read it.
  ['/units/%252e%252e', 'encoded_percent'],
  ['/units/%252f', 'encoded_percent'],
  ['/units/100%25', 'encoded_percent'],
  // Malformed escapes and escapes that are not UTF-8.
  ['/units/%', 'bad_escape'],
  ['/units/%2', 'bad_escape'],
  ['/units/%zz', 'bad_escape'],
  ['/units/%G0', 'bad_escape'],
  ['/units/%%32e', 'bad_escape'],
  ['/units/%C3', 'bad_escape'],
  ['/units/%C3%28', 'bad_escape'],
  ['/units/%C0%AE%C0%AE', 'bad_escape'], // overlong "."
  ['/units/%E0%80%AF', 'bad_escape'], // overlong "/"
  ['/units/%ED%A0%80', 'bad_escape'], // a lone surrogate
  ['/units/%FF', 'bad_escape'],
  ['/units/1?q=%', 'bad_escape'],
  ['/units/1?q=%zz', 'bad_escape'],
  // Control characters, raw or encoded (C0, DEL, C1).
  ['/units/\u0000', 'control'],
  ['/units/a\nb', 'control'],
  ['/units/a\rb', 'control'],
  ['/units/a\tb', 'control'],
  ['/units/\u007f', 'control'],
  ['/units/\u0085', 'control'],
  ['/units/%00', 'control'],
  ['/units/1%00.json', 'control'],
  ['/units/%0a', 'control'],
  ['/units/%0D%0AX-Injected:%201', 'control'],
  ['/units/%1F', 'control'],
  ['/units/%7F', 'control'],
  ['/units/%C2%85', 'control'],
  ['/units/%C2%9F', 'control'],
  ['/units/1?q=\u0000', 'control'],
  ['/units/1?q=a\nb', 'control'],
  // Characters outside RFC 3986 pchar (path) and query.
  ['/units/a b', 'bad_char'],
  ['/units/a"b', 'bad_char'],
  ['/units/<script>', 'bad_char'],
  ['/units/a`b', 'bad_char'],
  ['/units/a{b}', 'bad_char'],
  ['/units/a|b', 'bad_char'],
  ['/units/a^b', 'bad_char'],
  ['/units/[1]', 'bad_char'],
  ['/units/1#frag', 'bad_char'],
  ['/units/1?q=1#frag', 'bad_char'],
  ['/units/1?q=a b', 'bad_char'],
  ['/units/1?q=<x>', 'bad_char'],
  ['/units/é', 'bad_char'],
  ['/units/∕etc', 'bad_char'], // DIVISION SLASH
  ['/units/．．', 'bad_char'], // FULLWIDTH FULL STOP
  ['/units/😀', 'bad_char'],
];

/** [request target, the segment values a router hands a `:param`] — every one admitted. */
const LEGITIMATE = [
  ['/units/42', ['units', '42']],
  ['/units/42?full=1', ['units', '42']],
  ['/units/42?q=a/b?c&d=%20e+f', ['units', '42']],
  ['/units/42?', ['units', '42']],
  ['/people/J%C3%BCrgen', ['people', 'Jürgen']],
  ['/people/%E5%B1%B1%E7%94%B0', ['people', '山田']],
  ['/people/%F0%9F%98%80', ['people', '😀']],
  ['/people/%c3%a9', ['people', 'é']],
  ['/units/a%40b', ['units', 'a@b']],
  ['/units/a%3Fb', ['units', 'a?b']],
  ['/units/a%23b', ['units', 'a#b']],
  ['/units/a%20b', ['units', 'a b']],
  ['/units/a@b:c', ['units', 'a@b:c']],
  ["/units/!$&'()*+,=", ['units', "!$&'()*+,="]],
  ['/units/a%3Bb', ['units', 'a;b']],
  ['/units/42?a=1;b=2', ['units', '42']],
  ['/units/42?q=%00', ['units', '42']],
  ['/units/a.b', ['units', 'a.b']],
  ['/units/...', ['units', '...']],
  ['/units/.hidden', ['units', '.hidden']],
  ['/units/v1.2.3~rc_1-x', ['units', 'v1.2.3~rc_1-x']],
  [`/units/${'x'.repeat(100)}`, ['units', 'x'.repeat(100)]],
  [`/units/${'%C3%A9'.repeat(100)}`, ['units', 'é'.repeat(100)]],
  [`/units/${'%F0%9F%98%80'.repeat(50)}`, ['units', '😀'.repeat(50)]],
];

test('peerRequestPathProblem: every attack path is refused, with its reason', () => {
  for (const [target, reason] of ATTACKS) {
    assert.ok(PEER_PATH_PROBLEMS.includes(reason), reason);
    assert.equal(peerRequestPathProblem(target), reason, JSON.stringify(target));
    // And no scope, however wide, matches it.
    assert.equal(matchPeerEndpoint(WIDE, 1, 'GET', target), null, JSON.stringify(target));
  }
  for (const notAString of [undefined, null, 42, {}, ['/units/1']]) {
    assert.equal(peerRequestPathProblem(notAString), 'not_origin_form');
  }
});

test('peerRequestPathProblem: legitimate paths pass and still match, encoded non-ASCII included', () => {
  const units = PeersBlockSchema.parse({
    provides: {
      'plugin-a:scope-x': {
        description: 'x',
        endpoints: [
          { method: 'GET', path: '/units/:unitId' },
          { method: 'GET', path: '/people/:name' },
        ],
      },
    },
  }).provides['plugin-a:scope-x'];
  for (const [target] of LEGITIMATE) {
    assert.equal(peerRequestPathProblem(target), null, target);
    assert.notEqual(matchPeerEndpoint(units, 1, 'GET', target), null, target);
  }
});

/** The tokens the fuzz builds request targets from: the attack alphabet and its neighbours. */
const TOKENS = [
  'a',
  'units',
  '1',
  '/',
  '/',
  '/',
  '.',
  '..',
  '%',
  '%2e',
  '%2E',
  '%2f',
  '%2F',
  '%5c',
  '%5C',
  '%25',
  '%00',
  '%0a',
  '%7f',
  '%C2%85',
  '%C3%A9',
  '%E5%B1%B1',
  '%C0%AE',
  '%C3',
  '%zz',
  '%2',
  '%40',
  '%3F',
  '%3B',
  '%65',
  '%41',
  '%74',
  '%7E',
  'export',
  'expor',
  'b',
  // Near the segment limit, so long segments land on both sides of it.
  'y'.repeat(48),
  '%C3%A9'.repeat(30),
  '%20',
  '\\',
  ' ',
  '#',
  '?',
  '?',
  '&',
  '=',
  ';',
  ':',
  '@',
  '~',
  '+',
  "'",
  '\u0000',
  '\n',
  'é',
  '．',
];

function fuzzTarget(rand) {
  let out = pick(rand, ['/', '/', '/', '', '//']);
  const n = 1 + Math.floor(rand() * 8);
  for (let i = 0; i < n; i++) out += pick(rand, TOKENS);
  return out;
}

test('fuzz: whatever passes reads the same to a WHATWG parser and carries nothing a decoder could turn into structure', () => {
  const seed = 0x5eed_0417;
  const rand = prng(seed);
  let admitted = 0;
  for (let i = 0; i < 20_000; i++) {
    const target = fuzzTarget(rand);
    const problem = peerRequestPathProblem(target);
    const where = `seed ${seed}, case ${i}: ${JSON.stringify(target)}`;
    if (problem !== null) {
      assert.ok(PEER_PATH_PROBLEMS.includes(problem), where);
      continue;
    }
    admitted += 1;
    const q = target.indexOf('?');
    const pathPart = q === -1 ? target : target.slice(0, q);
    // A WHATWG parser — what a proxy or a framework may normalise with —
    // keeps the path exactly: no dot segment resolved, no slash merged, no
    // backslash turned into a slash, nothing re-encoded.
    assert.equal(new URL(target, 'http://relay.invalid').pathname, pathPart, where);
    for (const segment of pathPart.slice(1).split('/')) {
      assert.notEqual(segment, '', where);
      const decoded = decodeURIComponent(segment);
      assert.ok(decoded !== '.' && decoded !== '..', where);
      assert.ok(!/[/\\%]/.test(decoded), where);
      // eslint-disable-next-line no-control-regex
      assert.ok(!/[\u0000-\u001f\u007f-\u009f]/u.test(decoded), where);
    }
  }
  // The fuzz exercised both sides.
  assert.ok(admitted > 500, `only ${admitted} admitted`);
});

test("fuzz: whatever passes is routed by the provider's router (find-my-way) to the endpoint the relay matched", async () => {
  // The provider's routes, literals beside parameters, and the same
  // patterns declared as one scope: for every target that passes, the
  // relay's match and the router's choice must be the same endpoint, and
  // each parameter the router hands over must be its segment decoded.
  const PATTERNS = [
    '/units/export',
    '/units/:a',
    '/units/export/:b',
    '/units/*',
    '/a/b',
    '/a/:b',
    '/export',
    '/:a',
    '/:a/:b',
    '/:a/:b/:c',
    '/:a/:b/:c/*',
  ];
  const declared = PeersBlockSchema.parse({
    provides: {
      'plugin-a:scope-x': {
        description: 'x',
        endpoints: PATTERNS.map((path) => ({ method: 'GET', path })),
      },
    },
  }).provides['plugin-a:scope-x'];
  const app = Fastify();
  const seen = [];
  const route = async (request) => {
    seen.push({ route: request.routeOptions.url, params: { ...request.params } });
    return {};
  };
  for (const pattern of PATTERNS) app.get(`/peer${pattern}`, route);
  await app.ready();
  try {
    const seed = 0x0417_f00d;
    const rand = prng(seed);
    const targets = [
      ...LEGITIMATE.map(([t]) => t),
      '/units/export',
      '/units/export/x',
      '/units/exports',
      '/a/b',
      '/a/c',
      '/export',
    ];
    while (targets.length < 1500) {
      const target = fuzzTarget(rand);
      if (peerRequestPathProblem(target) === null) targets.push(target);
    }
    for (const target of targets) {
      const where = JSON.stringify(target);
      const endpoint = matchPeerEndpoint(declared, 1, 'GET', target);
      assert.notEqual(endpoint, null, where);
      seen.length = 0;
      const res = await app.inject({ method: 'GET', url: `/peer${target}` });
      assert.equal(res.statusCode, 200, where);
      assert.equal(seen.length, 1, where);
      const [{ route: routed, params }] = seen;
      // The same endpoint, literal for literal (peerRoute's own check).
      assert.equal(routed, `/peer${endpoint.slice('GET '.length)}`, where);
      assert.ok(peerEndpointAdmitsRoute(endpoint, 'GET', routed), where);
      const q = target.indexOf('?');
      const segments = (q === -1 ? target : target.slice(0, q)).slice(1).split('/');
      routed
        .slice('/peer/'.length)
        .split('/')
        .forEach((part, i) => {
          if (part.startsWith(':')) {
            assert.equal(params[part.slice(1)], decodeURIComponent(segments[i]), where);
          } else if (part !== '*') {
            // A literal: byte for byte, no escape could spell it.
            assert.equal(segments[i], part, where);
          }
        });
    }
  } finally {
    await app.close();
  }
});

test('the gateway refuses a bad path 400 bad_path before it looks at the scope, and never logs the path', async () => {
  const lines = [];
  const logger = {
    info: (obj, msg) => lines.push(JSON.stringify([obj, msg])),
    warn: (obj, msg) => lines.push(JSON.stringify([obj, msg])),
    error: (obj, msg) => lines.push(JSON.stringify([obj, msg])),
  };
  let edgeLookups = 0;
  const gateway = createPeerGateway({
    logger,
    edge: async () => {
      edgeLookups += 1;
      return null;
    },
    resolveDelegation: async () => ({ ok: false, code: 'delegation_invalid' }),
    providerTarget: async () => ({ kind: 'unavailable', reason: 'not_hosted' }),
    consumerAllowed: async () => true,
    onDenied: () => true,
  });
  /** One stream: a fake request and response — as much of them as a refusal touches. */
  async function call(url) {
    const answer = { status: 0, headers: {}, body: null };
    const res = {
      headersSent: false,
      closed: false,
      destroyed: false,
      setHeader(name, value) {
        answer.headers[name.toLowerCase()] = value;
      },
      writeHead(status, headers) {
        answer.status = status;
        Object.assign(answer.headers, headers);
        this.headersSent = true;
      },
      end(buffer) {
        answer.body = JSON.parse(String(buffer));
      },
      on() {},
      once() {},
      removeListener() {},
    };
    const req = {
      method: 'GET',
      url,
      headers: { 'x-lamalibre-peer-scope': 'plugin-b:scope-y' },
      on() {},
      once() {},
    };
    await gateway(req, res, 'plugin-a');
    return answer;
  }

  for (const [target, reason] of ATTACKS) {
    if (!target.startsWith('/')) continue; // HTTP/2 itself refuses a :path that is not one.
    const before = edgeLookups;
    const answer = await call(target);
    const where = JSON.stringify(target);
    assert.equal(answer.status, 400, where);
    assert.equal(answer.body.peer.code, 'bad_path', where);
    assert.equal(answer.body.reason, reason, where);
    assert.equal(answer.headers['x-lamalibre-peer-relay'], 'bad_path', where);
    assert.equal(edgeLookups, before, `${where} reached the edge lookup`);
    // The refusal echoes nothing of the target.
    assert.ok(!JSON.stringify(answer.body).includes(target.slice(1) || '\u0000'), where);
  }
  // A path that passes goes on to the edge (none here: 403 not_granted).
  const before = edgeLookups;
  const passed = await call('/people/J%C3%BCrgen');
  assert.equal(passed.status, 403);
  assert.equal(passed.body.peer.code, 'not_granted');
  assert.equal(edgeLookups, before + 1);
  // No log line carries a refused target, raw or escaped.
  const logged = lines.join('\n');
  for (const [target] of ATTACKS) {
    if (target.length < 4) continue;
    assert.ok(!logged.includes(target), `logged ${JSON.stringify(target)}`);
    assert.ok(!logged.includes(JSON.stringify(target).slice(1, -1)), `logged ${target}`);
  }
});

// ---------------------------------------------------------------------------
// (b) One scope per endpoint
// ---------------------------------------------------------------------------

/** [description, provides] — each refused at install. */
const OVERLAPPING = [
  [
    'the same method and path under two scopes',
    {
      'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path: '/units/:id' }] },
      'plugin-a:scope-y': { description: 'y', endpoints: [{ method: 'GET', path: '/units/:id' }] },
    },
  ],
  [
    'the same path, parameters named differently',
    {
      'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path: '/units/:id' }] },
      'plugin-a:scope-y': {
        description: 'y',
        endpoints: [{ method: 'GET', path: '/units/:unitId' }],
      },
    },
  ],
  [
    'a parameter shadowing a literal of another scope',
    {
      'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path: '/units/:id' }] },
      'plugin-a:scope-y': {
        description: 'y',
        endpoints: [{ method: 'GET', path: '/units/export' }],
      },
    },
  ],
  [
    'a final * over another scope (an overlapping prefix)',
    {
      'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path: '/files/*' }] },
      'plugin-a:scope-y': {
        description: 'y',
        endpoints: [{ method: 'GET', path: '/files/private/:id' }],
      },
    },
  ],
  [
    'two final * at different depths',
    {
      'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path: '/files/*' }] },
      'plugin-a:scope-y': { description: 'y', endpoints: [{ method: 'GET', path: '/files/a/*' }] },
    },
  ],
  [
    'parameters on both sides crossing literals',
    {
      'plugin-a:scope-x': {
        description: 'x',
        endpoints: [{ method: 'POST', path: '/:kind/archive' }],
      },
      'plugin-a:scope-y': {
        description: 'y',
        endpoints: [{ method: 'POST', path: '/units/:action' }],
      },
    },
  ],
  [
    'GET in one scope, HEAD on the same path in another (GET admits HEAD)',
    {
      'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path: '/units/:id' }] },
      'plugin-a:scope-y': { description: 'y', endpoints: [{ method: 'HEAD', path: '/units/1' }] },
    },
  ],
  [
    'served in different majors (one handler per route, whatever the major)',
    {
      'plugin-a:scope-x': {
        description: 'x',
        majors: [1],
        endpoints: [{ method: 'GET', path: '/units/:id' }],
      },
      'plugin-a:scope-y': {
        description: 'y',
        majors: [2],
        endpoints: [{ method: 'GET', path: '/units/:id' }],
      },
    },
  ],
];

/** [description, provides] — each accepted. */
const DISJOINT = [
  [
    'different literals',
    {
      'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path: '/units/:id' }] },
      'plugin-a:scope-y': {
        description: 'y',
        endpoints: [{ method: 'GET', path: '/people/:id' }],
      },
    },
  ],
  [
    'the same path, another method',
    {
      'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path: '/units/:id' }] },
      'plugin-a:scope-y': {
        description: 'y',
        endpoints: [
          { method: 'PUT', path: '/units/:id' },
          { method: 'DELETE', path: '/units/:id' },
        ],
      },
    },
  ],
  [
    'different lengths',
    {
      'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path: '/units/:id' }] },
      'plugin-a:scope-y': {
        description: 'y',
        endpoints: [{ method: 'GET', path: '/units/:id/members' }],
      },
    },
  ],
  [
    'a final * never matches nothing after it',
    {
      'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path: '/files/*' }] },
      'plugin-a:scope-y': { description: 'y', endpoints: [{ method: 'GET', path: '/files' }] },
    },
  ],
  [
    'overlaps within one scope stay allowed (the most specific wins)',
    {
      'plugin-a:scope-x': {
        description: 'x',
        endpoints: [
          { method: 'GET', path: '/units/:id' },
          { method: 'GET', path: '/units/export' },
          { method: 'GET', path: '/units/*' },
        ],
      },
      'plugin-a:scope-y': {
        description: 'y',
        endpoints: [{ method: 'POST', path: '/units/:id' }],
      },
    },
  ],
];

test('overlapping scopes are refused at install, naming the plugin and the endpoints', () => {
  for (const [what, provides] of OVERLAPPING) {
    assert.ok(peerScopeAmbiguities(provides).length > 0, what);
    assert.throws(
      () => validateManifest(manifest(provides)),
      (err) => {
        assert.ok(err instanceof ManifestValidationError, what);
        assert.equal(err.issues[0].path, 'peers.provides', what);
        assert.match(err.message, /Plugin "plugin-a"/, what);
        assert.match(err.message, /plugin-a:scope-x/, what);
        assert.match(err.message, /plugin-a:scope-y/, what);
        assert.match(err.message, /exactly one scope/, what);
        return true;
      },
      what,
    );
  }
});

test('disjoint scopes — and a single scope — still install', () => {
  for (const [what, provides] of DISJOINT) {
    assert.deepEqual(peerScopeAmbiguities(provides), [], what);
    assert.doesNotThrow(() => validateManifest(manifest(provides)), what);
  }
  // A manifest without peers, and one that only consumes.
  const plain = manifest({});
  delete plain.peers;
  assert.doesNotThrow(() => validateManifest(plain));
  assert.doesNotThrow(() =>
    validateManifest({
      ...plain,
      hosting: 'agent',
      agent: {},
      peers: { consumes: { 'plugin-b:scope-y': { required: true, reason: 'Needs it' } } },
    }),
  );
});

test('an installed manifest that overlaps is read (the relay withholds its scopes instead)', () => {
  const [, provides] = OVERLAPPING[2];
  const parsed = validateInstalledManifest(manifest(provides));
  assert.equal(parsed.name, 'plugin-a');
  assert.ok(peerScopeAmbiguities(parsed.peers.provides).length > 0);
});

test('ambiguities are named deterministically, whatever the declaration order', () => {
  const a = {
    'plugin-a:scope-y': {
      description: 'y',
      endpoints: [
        { method: 'GET', path: '/units/export' },
        { method: 'GET', path: '/units/:id/members' },
      ],
    },
    'plugin-a:scope-x': {
      description: 'x',
      endpoints: [
        { method: 'GET', path: '/units/*' },
        { method: 'GET', path: '/units/:id' },
      ],
    },
  };
  const b = {
    'plugin-a:scope-x': {
      description: 'x',
      endpoints: [...a['plugin-a:scope-x'].endpoints].reverse(),
    },
    'plugin-a:scope-y': {
      description: 'y',
      endpoints: [...a['plugin-a:scope-y'].endpoints].reverse(),
    },
  };
  const found = peerScopeAmbiguities(a);
  assert.deepEqual(found, peerScopeAmbiguities(b));
  assert.deepEqual(found, [
    {
      first: { scope: 'plugin-a:scope-x', endpoint: 'GET /units/*' },
      second: { scope: 'plugin-a:scope-y', endpoint: 'GET /units/:id/members' },
    },
    {
      first: { scope: 'plugin-a:scope-x', endpoint: 'GET /units/*' },
      second: { scope: 'plugin-a:scope-y', endpoint: 'GET /units/export' },
    },
    {
      first: { scope: 'plugin-a:scope-x', endpoint: 'GET /units/:id' },
      second: { scope: 'plugin-a:scope-y', endpoint: 'GET /units/export' },
    },
  ]);
  const message = describePeerScopeAmbiguities('plugin-a', found);
  assert.match(
    message,
    /"GET \/units\/:id" \(plugin-a:scope-x\) and "GET \/units\/export" \(plugin-a:scope-y\)/,
  );
});

test('fuzz: peerPatternsOverlap agrees with brute force over every request path', () => {
  // Patterns over a two-literal alphabet up to three segments; requests: every
  // path of one to four segments over those literals and one other value.
  const values = ['a', 'b', 'z'];
  const requests = [];
  const extend = (prefix, depth) => {
    if (depth > 0) requests.push(`/${prefix.join('/')}`);
    if (depth === 4) return;
    for (const v of values) extend([...prefix, v], depth + 1);
  };
  extend([], 0);
  const segment = ['a', 'b', ':p', ':q', '*'];
  const patterns = [];
  const build = (prefix, depth) => {
    if (depth > 0) patterns.push(`/${prefix.join('/')}`);
    if (depth === 3 || prefix.at(-1) === '*') return;
    for (const s of segment) {
      if (s.startsWith(':') && prefix.includes(s)) continue;
      build([...prefix, s], depth + 1);
    }
  };
  build([], 0);
  const valid = patterns.filter((p) => !('error' in parsePeerEndpointPath(p)));
  assert.ok(valid.length > 50);
  const scopeOf = (path) =>
    PeersBlockSchema.parse({
      provides: { 'plugin-a:scope-x': { description: 'x', endpoints: [{ method: 'GET', path }] } },
    }).provides['plugin-a:scope-x'];
  const matches = new Map(
    valid.map((p) => {
      const scope = scopeOf(p);
      return [p, new Set(requests.filter((r) => matchPeerEndpoint(scope, 1, 'GET', r) !== null))];
    }),
  );
  for (const p of valid) {
    for (const q of valid) {
      const brute = [...matches.get(p)].some((r) => matches.get(q).has(r));
      const said = peerPatternsOverlap(parsePeerEndpointPath(p), parsePeerEndpointPath(q));
      assert.equal(said, brute, `${p} vs ${q}`);
    }
  }
});
