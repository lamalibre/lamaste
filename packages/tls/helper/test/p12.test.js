// The P12 rule: the helper accepts exactly the union of what any supported Node accepts. The
// manifest records each Node's verdict (node-verdicts.cjs checks this Node against it); here the
// helper's own verdict is checked against the union. Accepted = the frame reaches connect.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runHelper } from './support.js';

const fixtures = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'p12',
);
const manifest = JSON.parse(readFileSync(path.join(fixtures, 'manifest.json'), 'utf8'));
const anchor = readFileSync(path.join(fixtures, 'ca.pem'), 'utf8');

async function closedPort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
}

test('every fixture: accepted exactly when some supported Node accepts it', async () => {
  const port = await closedPort();
  const der = (pem) =>
    Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64').toString('base64');
  for (const fixture of manifest.fixtures) {
    assert.equal(
      fixture.accept,
      Object.values(fixture.node).some(Boolean),
      `${fixture.file}: accept is the union`,
    );
    const data = readFileSync(path.join(fixtures, fixture.file)).toString('base64');
    const frame = {
      v: 1,
      connect: { addresses: ['127.0.0.1'], port },
      serverName: '127.0.0.1',
      trust: { anchors: [der(anchor)] },
      identity: { kind: 'p12', data, password: fixture.password },
      alpn: [],
      timeoutsMs: { connect: 2000, handshake: 2000 },
    };
    const result = await runHelper(frame);
    const expected = fixture.accept ? 'connect' : 'identity';
    assert.equal(
      result.status?.code,
      expected,
      `${fixture.file} (${fixture.args}): ${JSON.stringify(result.status)}`,
    );
  }
});
