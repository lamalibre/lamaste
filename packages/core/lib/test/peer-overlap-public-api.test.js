// The overlap rule as SDKs reach it: through the package's public entry,
// never a dist path. One implementation, the one install refuses with.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  describePeerScopeAmbiguities,
  peerEndpointsOverlap,
  peerScopeAmbiguities,
  validateManifest,
} from '@lamalibre/lamaste';

test('peerEndpointsOverlap: one request could match both, by method and path', () => {
  const cases = [
    [{ method: 'GET', path: '/units/:unitId' }, { method: 'GET', path: '/units/export' }, true],
    [{ method: 'GET', path: '/units/:a' }, { method: 'HEAD', path: '/units/:b' }, true],
    [{ method: 'GET', path: '/files/*' }, { method: 'GET', path: '/files/private/:id' }, true],
    [{ method: 'GET', path: '/units/:a' }, { method: 'POST', path: '/units/:a' }, false],
    [{ method: 'GET', path: '/units/export' }, { method: 'GET', path: '/units/import' }, false],
    [{ method: 'GET', path: '/units/:a' }, { method: 'GET', path: '/units/:a/parts' }, false],
    [{ method: 'GET', path: '/files/*' }, { method: 'GET', path: '/files' }, false],
  ];
  for (const [a, b, expected] of cases) {
    assert.equal(peerEndpointsOverlap(a, b), expected, `${a.path} / ${b.path}`);
    assert.equal(peerEndpointsOverlap(b, a), expected, 'symmetric');
  }
});

test('peerEndpointsOverlap: an invalid declaration throws, never "no overlap"', () => {
  const ok = { method: 'GET', path: '/units' };
  for (const bad of [
    { method: 'TRACE', path: '/units' },
    { method: 'GET', path: 'units' },
    { method: 'GET', path: '/units/../x' },
    { method: 'GET', path: '/*/units' },
  ]) {
    assert.throws(() => peerEndpointsOverlap(ok, bad), TypeError, JSON.stringify(bad));
    assert.throws(() => peerEndpointsOverlap(bad, ok), TypeError, JSON.stringify(bad));
  }
});

test('peerScopeAmbiguities agrees with what an install refuses', () => {
  const provides = {
    'plugin-a:read': {
      description: 'Read',
      majors: [1],
      endpoints: [{ method: 'GET', path: '/units/:unitId' }],
      events: [],
    },
    'plugin-a:admin': {
      description: 'Admin',
      majors: [1],
      endpoints: [{ method: 'GET', path: '/units/export' }],
      events: [],
    },
  };
  const found = peerScopeAmbiguities(provides);
  assert.deepEqual(found, [
    {
      first: { scope: 'plugin-a:admin', endpoint: 'GET /units/export' },
      second: { scope: 'plugin-a:read', endpoint: 'GET /units/:unitId' },
    },
  ]);
  assert.match(describePeerScopeAmbiguities('plugin-a', found), /plugin-a.*exactly one scope/);
  delete provides['plugin-a:admin'];
  assert.deepEqual(peerScopeAmbiguities(provides), []);
  assert.equal(typeof validateManifest, 'function');
});

test('peerScopeAmbiguities fails closed on what it cannot read', () => {
  const read = { description: 'R', majors: [1], events: [] };
  for (const provides of [
    null,
    'x',
    [],
    { 'plugin-a:read': { endpoints: 'x' } },
    { 'plugin-a:read': {} },
    { 'plugin-a:read': null },
    { 'plugin-a:read': { ...read, endpoints: [null] } },
    { 'plugin-a:read': { ...read, endpoints: [{ method: 'GET', path: 'units' }] } },
    { 'plugin-a:read': { ...read, endpoints: [{ method: 'TRACE', path: '/units' }] } },
    // Not plain objects: their entries are where Object.keys does not look.
    new Map([['plugin-a:read', { ...read, endpoints: [{ method: 'GET', path: '/units' }] }]]),
    new (class Provides {})(),
    new Date(0),
  ]) {
    assert.throws(() => peerScopeAmbiguities(provides), TypeError, JSON.stringify(provides));
  }
  assert.deepEqual(peerScopeAmbiguities({}), []);
  assert.deepEqual(peerScopeAmbiguities(Object.create(null)), []);
});
