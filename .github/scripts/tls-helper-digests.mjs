#!/usr/bin/env node
// The SHA-256 of each platform's lamaste-tls binary, as one job output.
//
//   node .github/scripts/tls-helper-digests.mjs <dir>
//
// <dir> holds what the build matrix uploaded, and nothing else: for each
// platform (TLS_PLATFORMS) `lamaste-tls-<platform>` and the build leg's
// `lamaste-tls-<platform>.sha256`. Each binary must hash to its sidecar.
// Prints `digests=<json>` ({ "<platform>": "<hex>" }, all four) to
// $GITHUB_OUTPUT, or to stdout outside Actions.
//
// It runs in a single job right after the matrix, before anything that
// installs a package has run: a matrix job's outputs are one value per name
// for the whole matrix, so each leg reports through its artifact, and this
// job is the one place the four digests become an output later jobs read
// (and cannot change). Zero dependencies.

import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { TLS_PLATFORMS } from './release-packages.mjs';

/**
 * The four digests, or the reasons there are none.
 * @param {string} dir
 * @returns {{ digests: Record<string, string> | null, errors: string[] }}
 */
export function collectDigests(dir) {
  const errors = [];
  const expected = TLS_PLATFORMS.flatMap((p) => [`lamaste-tls-${p}`, `lamaste-tls-${p}.sha256`]);
  const present = readdirSync(dir).sort();
  if (present.join() !== [...expected].sort().join()) {
    return {
      digests: null,
      errors: [`${dir} holds ${present.join(', ') || 'nothing'}, not ${expected.join(', ')}`],
    };
  }
  const digests = {};
  for (const platform of TLS_PLATFORMS) {
    const file = path.join(dir, `lamaste-tls-${platform}`);
    const reported = readFileSync(`${file}.sha256`, 'utf8').trim();
    const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
    if (!/^[0-9a-f]{64}$/.test(reported)) {
      errors.push(`lamaste-tls-${platform}.sha256 is not a SHA-256`);
    } else if (reported !== actual) {
      errors.push(`lamaste-tls-${platform} is ${actual}, its build reported ${reported}`);
    } else {
      digests[platform] = actual;
    }
  }
  return errors.length > 0 ? { digests: null, errors } : { digests, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, ...rest] = process.argv.slice(2);
  if (!dir || rest.length > 0) {
    console.error('usage: tls-helper-digests.mjs <dir>');
    process.exit(2);
  }
  const { digests, errors } = collectDigests(dir);
  if (digests === null) {
    for (const message of errors) console.log(`::error::${message}`);
    process.exit(1);
  }
  for (const platform of TLS_PLATFORMS) console.log(`${platform} ${digests[platform]}`);
  const line = `digests=${JSON.stringify(digests)}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
  else process.stdout.write(line);
}
