'use strict';
// TEMPORARY (removed once its output is on the PR): the old test Pki, made with the openssl it is
// given, exactly as test/support.js made it before 07597ce; each certificate dumped; the chain
// given to Node's client and to the helper. Usage: node intel-evidence.cjs <openssl> <helper>
// <dir> [dump]

const { execFileSync, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');

const [openssl, helperArg, dir, dump] = process.argv.slice(2);
const helper = helperArg === '-' ? '-' : path.resolve(helperArg);
const run = (args) =>
  execFileSync(openssl, args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');

if (!fs.existsSync(path.join(dir, 'panel.pem'))) {
  fs.mkdirSync(dir, { recursive: true });
  // Pki.ca('root'), as before 07597ce.
  run([
    'req',
    '-x509',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:P-256',
    '-nodes',
    '-days',
    '3650',
    '-subj',
    '/CN=root',
    '-keyout',
    'root.key',
    '-out',
    'root.pem',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
    '-addext',
    'keyUsage=critical,keyCertSign',
  ]);
  // Pki.issue(root, 'panel', { san: 'DNS:panel.test' }), as before 07597ce.
  fs.writeFileSync(
    path.join(dir, 'panel.ext'),
    '[e]\nbasicConstraints=critical,CA:FALSE\nsubjectAltName=DNS:panel.test\n',
  );
  fs.writeFileSync(
    path.join(dir, 'panel.cnf'),
    [
      '[ca]',
      'default_ca=d',
      '[d]',
      'database=panel.index',
      'new_certs_dir=.',
      'serial=panel.serial',
      'default_md=sha256',
      'policy=p',
      'unique_subject=no',
      '[p]',
      'commonName=supplied',
      '',
    ].join('\n'),
  );
  fs.writeFileSync(path.join(dir, 'panel.index'), '');
  fs.writeFileSync(path.join(dir, 'panel.serial'), '01\n');
  run([
    'req',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:P-256',
    '-nodes',
    '-subj',
    '/CN=panel',
    '-keyout',
    'panel.key',
    '-out',
    'panel.csr',
  ]);
  run([
    'ca',
    '-batch',
    '-notext',
    '-config',
    'panel.cnf',
    '-cert',
    'root.pem',
    '-keyfile',
    'root.key',
    '-in',
    'panel.csr',
    '-out',
    'panel.pem',
    '-extfile',
    'panel.ext',
    '-extensions',
    'e',
    '-days',
    '3650',
  ]);
}

if (dump) {
  console.log(`== ${run(['version']).trim()}`);
  for (const name of ['root', 'panel']) {
    console.log(`== x509 -text: ${name}`);
    console.log(run(['x509', '-in', `${name}.pem`, '-noout', '-text']));
    console.log(`== pkey -text_pub: ${name}.key`);
    console.log(run(['pkey', '-in', `${name}.key`, '-noout', '-text_pub']));
  }
}

function nodeClient(port) {
  return new Promise((resolve) => {
    const c = tls.connect(
      { host: '127.0.0.1', port, ca: read('root.pem'), servername: 'panel.test' },
      () => {
        c.destroy();
        resolve('ok');
      },
    );
    c.on('error', (e) => resolve(`${e.code || ''} ${e.message}`.trim()));
  });
}

function helperClient(port) {
  return new Promise((resolve) => {
    const anchor = new crypto.X509Certificate(read('root.pem')).raw.toString('base64');
    const config = {
      v: 1,
      connect: { addresses: ['127.0.0.1'], port },
      serverName: 'panel.test',
      trust: { anchors: [anchor] },
      identity: { kind: 'none' },
      alpn: ['http/1.1'],
      timeoutsMs: { connect: 5000, handshake: 5000 },
    };
    const child = spawn(helper, ['connect'], {
      env: {},
      cwd: '/',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let out = Buffer.alloc(0);
    let done = false;
    child.stdout.on('data', (chunk) => {
      out = Buffer.concat([out, chunk]);
      if (!done && out.length >= 4 && out.length >= 4 + out.readUInt32BE(0)) {
        done = true;
        resolve(out.subarray(4, 4 + out.readUInt32BE(0)).toString());
        child.stdin.end();
      }
    });
    child.on('close', (code) => done || resolve(`exit ${code}, no status`));
    const body = Buffer.from(JSON.stringify(config));
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(body.length);
    child.stdin.on('error', () => {});
    child.stdin.write(Buffer.concat([prefix, body]));
  });
}

let server;
try {
  server = tls.createServer({ key: read('panel.key'), cert: read('panel.pem') }, (s) => {
    s.on('error', () => {});
    s.end();
  });
} catch (e) {
  console.log(`${process.version} server could not load the chain: ${e.code || ''} ${e.message}`);
  process.exit(0);
}
server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  console.log(
    `== ${process.version} (${process.versions.openssl}) Node client: ${await nodeClient(port)}`,
  );
  if (helper !== '-') console.log(`== helper: ${await helperClient(port)}`);
  server.close();
});
