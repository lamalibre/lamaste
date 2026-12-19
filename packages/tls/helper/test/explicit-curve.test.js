// EC keys with explicit curve parameters in the anchor or the server certificate: the helper
// refuses each such chain before presenting the client certificate, as Node's own client refuses
// it (`tests/fixtures/explicit-curve.cjs check` proves that on every Node of the engines range).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import tls from 'node:tls';
import { OPENSSL, Pki, frame, listen, runHelper } from './support.js';

const require = createRequire(import.meta.url);
const {
  CASES,
  EXPLICIT_CLIENT_REFUSAL,
  SERVER_NAME,
  makeChain,
  nodeVerdict,
} = require('../tests/fixtures/explicit-curve.cjs');

process.env.LAMASTE_TLS_TEST_OPENSSL ||= OPENSSL;

for (const testCase of CASES) {
  const named = !testCase.root && !testCase.leaf;
  test(`${testCase.name}: ${named ? 'accepted (the control)' : 'refused, nothing presented, as Node refuses it'}`, async () => {
    const chain = makeChain(testCase);
    const pki = new Pki();
    const clients = pki.ca('clients');
    const agent = pki.issue(clients, 'agent', {});
    let presented = false;
    const server = await listen(
      tls.createServer(
        {
          key: chain.leafKey,
          cert: chain.leafCert,
          ca: clients.cert,
          requestCert: true,
          rejectUnauthorized: false,
        },
        (socket) => {
          presented ||= Boolean(socket.getPeerCertificate()?.subject);
          socket.on('error', () => {});
          socket.end();
        },
      ),
    );
    const result = await runHelper(
      frame({
        port: server.address().port,
        serverName: SERVER_NAME,
        anchors: [chain.rootCert],
        identity: { kind: 'pem', certChain: agent.cert, key: agent.key },
      }),
      { afterOk: () => {} },
    );
    const node = await nodeVerdict(chain);
    if (named) {
      assert.equal(result.status?.ok, true, JSON.stringify(result.status));
      assert.equal(node, 'ok');
    } else {
      assert.equal(result.status?.ok, false, JSON.stringify(result.status));
      assert.ok(['untrusted', 'tls'].includes(result.status.code), JSON.stringify(result.status));
      assert.equal(presented, false, 'a client certificate was presented');
      assert.match(node, EXPLICIT_CLIENT_REFUSAL, `Node's client did not refuse it: ${node}`);
    }
  });
}
