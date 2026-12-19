// Records, or checks, whether this Node accepts each fixture: `tls.createSecureContext({ pfx })`
// with the fixture's password. Usage: node node-verdicts.cjs record|check
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');

const dir = __dirname;
const manifestPath = path.join(dir, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const major = process.versions.node.split('.')[0];
const mode = process.argv[2];
const mismatches = [];
for (const fixture of manifest.fixtures) {
  let accepted;
  try {
    tls.createSecureContext({
      pfx: fs.readFileSync(path.join(dir, fixture.file)),
      passphrase: fixture.password,
    });
    accepted = true;
  } catch {
    accepted = false;
  }
  if (mode === 'record') {
    fixture.node = { ...(fixture.node ?? {}), [major]: accepted };
    fixture.accept = Object.values(fixture.node).some(Boolean);
  } else if (fixture.node?.[major] !== accepted) {
    mismatches.push(
      `${fixture.file} (${fixture.args}): Node ${major} ${accepted ? 'accepts' : 'refuses'}, manifest says ${fixture.node?.[major]}`,
    );
  }
}
if (mode === 'record') {
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`recorded Node ${major}`);
} else if (mode === 'check') {
  if (mismatches.length > 0) {
    console.error(mismatches.join('\n'));
    process.exit(1);
  }
  console.log(`Node ${major} agrees with the manifest on ${manifest.fixtures.length} fixtures`);
} else {
  console.error('usage: node node-verdicts.cjs record|check');
  process.exit(2);
}
