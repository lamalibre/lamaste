#!/usr/bin/env node
// Pack one release of this repository's @lamalibre packages — the bytes
// that are attached to the GitHub Release (the durable copy) and published
// to Feria by publish-to-feria.mjs. Run after `npm ci && npm run build` at
// the release tag:
//
//   node .github/scripts/pack-release.mjs <version> --out <dir> --tls-verified <file>
//
// <file> holds the SHA-256 of each platform's lamaste-tls binary as the
// release job verified it against its attestation (`{ "<platform>": "<hex>" }`),
// before anything was installed or built; digests.json and every packed
// helper binary must equal those.
//
// Every release package (release-packages.mjs) must be at <version>, and
// every dependency of one on another must be exactly `^<version>`. Each is
// packed with `npm pack --workspace` (its prepack runs: create-lamaste
// bundles its vendor/, agentd its panel); the integrity npm reports must
// match the bytes written. A package outside the workspaces (the TLS
// helper's platform packages) is packed as a folder. The helper's packages
// are then checked on their packed bytes (tlsReleaseErrors): the client
// carries the digests.json the release job wrote, each platform package its
// one binary with the digest listed. <dir> receives the tarballs and
// release-manifest.json, its packages in publish order (publishOrder):
//
//   { "version": "4.14.0", "packages": [ { "name", "version", "file",
//     "integrity", "shasum", "size" } ] }

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import {
  MANIFEST,
  VERSION_RE,
  TLS_CLIENT,
  dependencyFloorErrors,
  integrityOf,
  isWorkspaceDir,
  publishOrder,
  releasePackages,
  shasumOf,
  tarballManifest,
  tlsReleaseErrors,
} from './release-packages.mjs';

let version;
let out;
let tlsVerified;
for (const args = process.argv.slice(2); args.length > 0; ) {
  const arg = args.shift();
  if (arg === '--out') out = args.shift();
  else if (arg === '--tls-verified') tlsVerified = args.shift();
  else if (version === undefined) version = arg;
  else version = null;
}
if (!version || !VERSION_RE.test(version) || !out || !tlsVerified) {
  console.error('usage: pack-release.mjs <version> --out <dir> --tls-verified <file>');
  process.exit(2);
}
let verified;
try {
  verified = JSON.parse(readFileSync(tlsVerified, 'utf8'));
} catch (err) {
  console.error(`${tlsVerified}: ${err.message}`);
  process.exit(2);
}
out = path.resolve(out);
mkdirSync(out, { recursive: true });
if (readdirSync(out).length > 0) {
  console.error(`${out} is not empty — pack a release into an empty directory`);
  process.exit(2);
}

const packages = releasePackages();
const wrong = packages.filter((p) => p.version !== version);
if (wrong.length > 0) {
  for (const p of wrong)
    console.log(`::error::${p.name} (${p.dir}) is at ${p.version}, not ${version}`);
  process.exit(1);
}

// A release package's dependency on another is `^<version>`, exactly (see
// dependencyFloorErrors: a redeploy keeps the installed tree).
const floors = dependencyFloorErrors(packages, version);
if (floors.length > 0) {
  for (const message of floors) console.log(`::error::${message}`);
  process.exit(1);
}

const { workspaces = [] } = JSON.parse(readFileSync('package.json', 'utf8'));
const manifest = { version, packages: [] };
const tarballs = new Map();
for (const { entry } of publishOrder(packages)) {
  const { name, dir } = entry;
  // A folder is named with ./ so that npm never reads it as a GitHub user/repo.
  const target = isWorkspaceDir(dir, workspaces) ? `--workspace=${dir}` : `./${dir}`;
  // stdout is npm's JSON; prepack scripts report on stderr.
  const stdout = execFileSync('npm', ['pack', target, '--pack-destination', out, '--json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [packed] = JSON.parse(stdout);
  const file = path.join(out, packed.filename);
  const bytes = readFileSync(file);
  const integrity = integrityOf(bytes);
  if (packed.integrity !== integrity) {
    console.log(`::error::${name}: npm reported ${packed.integrity}, the file is ${integrity}`);
    process.exit(1);
  }
  const inside = tarballManifest(bytes);
  if (inside.name !== name || inside.version !== version) {
    console.log(`::error::${packed.filename} carries ${inside.name}@${inside.version}`);
    process.exit(1);
  }
  tarballs.set(name, bytes);
  manifest.packages.push({
    name,
    version,
    file: packed.filename,
    integrity,
    shasum: shasumOf(bytes),
    size: bytes.length,
  });
  console.log(`packed ${name}@${version} ${packed.filename} ${integrity}`);
}
const client = packages.find((p) => p.name === TLS_CLIENT);
if (client === undefined) {
  console.log(`::error::${TLS_CLIENT} is not a release package`);
  process.exit(1);
}
const tls = tlsReleaseErrors(
  tarballs,
  readFileSync(path.join(client.dir, 'digests.json')),
  verified,
);
if (tls.length > 0) {
  for (const message of tls) console.log(`::error::${message}`);
  process.exit(1);
}

writeFileSync(path.join(out, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`${manifest.packages.length} packages and ${MANIFEST} in ${out}`);
