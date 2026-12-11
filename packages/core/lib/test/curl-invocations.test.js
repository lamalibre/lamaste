/**
 * Every curl call that presents a client certificate runs the binary the
 * probe verified, `-q` first (core `curlCommand` / `VerifiedCurl.command`,
 * the desktop's `curl_tls::curl_command` / `VerifiedCurl::command`): a
 * `.curlrc` (`insecure`, `ssl-backend`, `proxy-insecure`) or another curl
 * first on the PATH cannot reach such a call.
 *
 * A call that runs `curl` by name, from the PATH, is therefore one that
 * presents no certificate. This test lists every such call in the
 * repository's sources and fails on one it does not know: a new call by
 * name must be added here with the reason it presents no certificate, or
 * go through the builder.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

/** Calls of `curl` by name, per file: none presents a client certificate. */
const BY_NAME = {
  // The enrollment POST: the token is the credential, no certificate exists yet.
  'packages/agent/cli/src/lib/panel-api.js': 1,
  // Droplet discovery's reachability hint and the first-use health check (`probe_args`, `tls_args`): no certificate.
  'packages/clients/desktop/src-tauri/src/cloud.rs': 2,
  // The local install's health check over loopback: no certificate.
  'packages/clients/desktop/src-tauri/src/local_install.rs': 1,
  // `run_curl`: the local agentd (Bearer token) and plugin host; `CurlAuth::run` runs the verified curl.
  'packages/clients/desktop/src-tauri/src/api.rs': 1,
  // Tests of the pin against a local listener: no certificate.
  'packages/clients/desktop/src-tauri/src/panel_tls.rs': 2,
  // Release downloads (chisel, Authelia), SHA-256 checked: no certificate.
  'packages/core/lib/src/agent/chisel-binary.ts': 1,
  'packages/provisioners/server/src/lib/binaries.js': 1,
  // The installer's metadata lookup of the public IP and loopback health checks: no certificate.
  'packages/provisioners/server/src/lib/env.js': 1,
  'packages/provisioners/server/src/tasks/gatekeeper.js': 1,
  'packages/provisioners/server/src/tasks/panel.js': 1,
  'packages/provisioners/server/src/tasks/redeploy.js': 1,
  'packages/server/daemon/src/routes/onboarding/provision.js': 1,
};

const BY_NAME_RE =
  /execa\(\s*['"]curl['"]|execFile(?:Sync)?\(\s*['"]curl['"]|spawn(?:Sync)?\(\s*['"]curl['"]|Command::new\(\s*"curl"\s*\)|Path::new\(\s*"curl"\s*\)/g;

function sources() {
  let listed;
  try {
    listed = execFileSync('git', ['ls-files', '-z', 'packages'], { cwd: ROOT, encoding: 'utf8' });
  } catch {
    return null;
  }
  return listed
    .split('\0')
    .filter((f) => /\.(js|mjs|cjs|ts|rs)$/.test(f))
    .filter((f) => !/(^|\/)(test|tests|vendor|dist|node_modules)\//.test(f))
    .filter((f) => !/\.test\.(js|ts)$/.test(f));
}

test('curl is run by name only where no client certificate is presented', (t) => {
  const files = sources();
  if (files === null) {
    t.skip('not a git checkout');
    return;
  }
  const found = {};
  for (const file of files) {
    const text = readFileSync(path.join(ROOT, file), 'utf8');
    const count = (text.match(BY_NAME_RE) ?? []).length;
    if (count > 0) found[file] = count;
  }
  assert.deepEqual(found, BY_NAME);
});

test('the calls that present a certificate run the verified curl', () => {
  const presenting = [
    'packages/agent/cli/src/lib/panel-api.js',
    'packages/agent/daemon/src/panel-api.js',
    'packages/server/cli/src/panel-api.js',
    'packages/provisioners/admin/src/upgrade.js',
    'packages/provisioners/agent/src/upgrade.js',
  ];
  for (const file of presenting) {
    const text = readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(text, /curl\.command\(/, file);
  }
  const api = readFileSync(
    path.join(ROOT, 'packages/clients/desktop/src-tauri/src/api.rs'),
    'utf8',
  );
  // The authentication file reaches curl only with the verified binary.
  assert.match(api, /fn auth_args\(/);
  assert.doesNotMatch(api, /pub\(crate\) fn auth_args\(/);
  assert.equal((api.match(/\.auth_args\(\)/g) ?? []).length, 2);
  const cloud = readFileSync(
    path.join(ROOT, 'packages/clients/desktop/src-tauri/src/cloud.rs'),
    'utf8',
  );
  assert.doesNotMatch(cloud, /auth_args\(/);
  // The droplet's curl, as `lamaste-server curl-check` verified it, `-q` first.
  const provisioner = readFileSync(
    path.join(ROOT, 'packages/sdks/cloud/src/provisioner.ts'),
    'utf8',
  );
  assert.match(provisioner, /`'\$\{curl\}' -q /);
});
