import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { gatekeeperFastifyOptions } from '../dist/server/fastify-options.js';

test('Gatekeeper turns Fastify’s request lines off without a deprecated option', async () => {
  // Fastify 5.12 deprecated the top-level disableRequestLogging
  // (FSTDEP023, emitted on every instance that passes it).
  const warnings = [];
  const onWarning = (warning) => warnings.push(warning);
  process.on('warning', onWarning);
  const lines = [];
  try {
    const app = Fastify({
      ...gatekeeperFastifyOptions(),
      logger: { level: 'trace', stream: { write: (line) => lines.push(JSON.parse(line)) } },
    });
    app.get('/authz/tunnel/:fqdn', async () => ({ ok: true }));
    const res = await app.inject({ method: 'GET', url: '/authz/tunnel/app.example.com?u=someone' });
    assert.equal(res.statusCode, 200);
    await app.close();
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off('warning', onWarning);
  }
  assert.deepEqual(
    warnings.filter((w) => w.name === 'FastifyDeprecation').map((w) => w.code),
    [],
  );
  assert.deepEqual(
    lines.filter((l) => /incoming request|request completed/.test(l.msg)),
    [],
    'Fastify wrote its own request lines',
  );
  assert.equal(gatekeeperFastifyOptions().trustProxy, '127.0.0.1');
});
