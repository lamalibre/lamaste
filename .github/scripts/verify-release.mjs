#!/usr/bin/env node
// Check a packed release before it becomes the GitHub Release: the job that
// runs this installs nothing and runs no package's code, so what it accepts
// does not depend on the job that packed (which ran `npm ci` with install
// scripts).
//
//   node .github/scripts/verify-release.mjs <version> --dir <dir> --tls-verified <file>
//
// <file> holds the SHA-256 of each platform's lamaste-tls binary as the
// build reported it (`{ "<platform>": "<hex>" }`) and the release job
// verified against its attestation. Checked:
//   - <dir> holds release-manifest.json and the tarballs it lists, nothing
//     else; the manifest is of <version>, lists exactly this checkout's
//     release packages, in publish order (publishOrder), and every tarball
//     matches its integrity and names its package at <version>
//     (readReleaseDir);
//   - the helper's client carries a digests.json of exactly the verified
//     digests, and each platform package's one binary has its verified
//     digest (tlsReleaseErrors).
// Zero dependencies.

import { readFileSync } from 'node:fs';

import {
  TLS_CLIENT,
  VERSION_RE,
  readReleaseDir,
  tarballEntries,
  tlsReleaseErrors,
} from './release-packages.mjs';

let version;
let dir;
let tlsVerified;
for (const args = process.argv.slice(2); args.length > 0; ) {
  const arg = args.shift();
  if (arg === '--dir') dir = args.shift();
  else if (arg === '--tls-verified') tlsVerified = args.shift();
  else if (version === undefined) version = arg;
  else version = null;
}
if (!version || !VERSION_RE.test(version) || !dir || !tlsVerified) {
  console.error('usage: verify-release.mjs <version> --dir <dir> --tls-verified <file>');
  process.exit(2);
}
let verified;
try {
  verified = JSON.parse(readFileSync(tlsVerified, 'utf8'));
} catch (err) {
  console.error(`${tlsVerified}: ${err.message}`);
  process.exit(2);
}

const { tarballs, errors } = readReleaseDir(dir, version, { exact: true, ordered: true });
if (errors.length === 0) {
  const client = tarballs.get(TLS_CLIENT);
  const packed = tarballEntries(client).find((e) => e.path === 'package/digests.json');
  errors.push(
    ...(packed === undefined
      ? [`${TLS_CLIENT} carries no digests.json`]
      : tlsReleaseErrors(tarballs, packed.bytes, verified)),
  );
}
if (errors.length > 0) {
  for (const message of errors) console.log(`::error::${message}`);
  process.exit(1);
}
console.log(`${tarballs.size} packages of ${version} verified in ${dir}`);
