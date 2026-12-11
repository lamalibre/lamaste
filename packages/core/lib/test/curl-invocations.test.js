/**
 * Every curl call that presents a client certificate runs the binary the
 * probe verified, `-q` first (core `curlCommand` / `VerifiedCurl.command`,
 * the desktop's `curl_tls::curl_command` / `VerifiedCurl::command`): a
 * `.curlrc` (`insecure`, `ssl-backend`, `proxy-insecure`) or another curl
 * first on the PATH cannot reach such a call.
 *
 * The name `curl` is therefore written only in the builders (core
 * `curl-probe.ts`, the desktop's `curl_tls.rs`), which resolve it and
 * verify the binary, and at the call sites listed here: each runs curl by
 * name, from the PATH, and presents no certificate — or passes the name to
 * the probe, or is not a program run at all. This test finds every `'curl'`,
 * `"curl"` and `` `curl` `` literal in the repository's sources, however it
 * is used afterwards (a variable holding it included), by the function it
 * is written in, and fails on one it does not list: a new one must be added
 * here with the reason it presents no certificate, or go through the
 * builder.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

/** The builders: where curl is resolved by name and verified. */
const BUILDERS = new Set([
  'packages/core/lib/src/curl-probe.ts',
  'packages/clients/desktop/src-tauri/src/curl_tls.rs',
]);

/** `file function` → literals there; none presents a client certificate. */
const SITES = {
  // `curl-check`'s default: the name the probe resolves and verifies.
  'packages/agent/cli/src/commands/curl-check.js runCurlCheck': 1,
  'packages/server/cli/src/commands/curl-check.js runCurlCheck': 1,
  // The default binary handed to `assertCurlVerifiesInHandshake`.
  'packages/core/lib/src/agent/panel-curl-tls.ts authenticatedPanelCurlTls': 1,
  // The enrollment POST: the token is the credential, no certificate exists
  // yet (`-q` first, its arguments pass `assertNoCurlCertificateOption`).
  'packages/agent/cli/src/lib/panel-api.js curlPostUnauthenticated': 1,
  // The local agentd (Bearer token) and plugin host; refuses arguments that
  // carry an identity (`refuse_certificate_options`).
  'packages/clients/desktop/src-tauri/src/api.rs run_curl': 1,
  // A test of the session cookie over plain HTTP: no certificate.
  'packages/clients/desktop/src-tauri/src/api.rs the_session_cookie_reaches_the_panel_from_the_config_file': 1,
  // Droplet discovery's reachability hint (`probe_args`) and the first-use
  // health check (`tls_args`): no certificate.
  'packages/clients/desktop/src-tauri/src/cloud.rs discover_servers': 1,
  'packages/clients/desktop/src-tauri/src/cloud.rs add_managed_server': 1,
  // The local install's health check over loopback: no certificate.
  'packages/clients/desktop/src-tauri/src/local_install.rs check_local_server_health': 1,
  // Tests of the pin against a local listener: no certificate.
  'packages/clients/desktop/src-tauri/src/panel_tls.rs curl_reaches_the_pinned_panel_and_sends_nothing_to_another_key': 2,
  // Release downloads (chisel, Authelia) and the NodeSource setup script,
  // public URLs: no certificate.
  'packages/core/lib/src/agent/chisel-binary.ts ensureAgentChiselBinary': 1,
  'packages/provisioners/server/src/lib/binaries.js fetchToFile': 1,
  'packages/provisioners/server/src/lib/node-version.js installNodeFromNodeSource': 1,
  // The installer's metadata lookup of the public IP and loopback health
  // checks: no certificate.
  'packages/provisioners/server/src/lib/env.js detectIP': 1,
  'packages/provisioners/server/src/tasks/gatekeeper.js gatekeeperTasks': 1,
  'packages/provisioners/server/src/tasks/panel.js panelTasks': 1,
  'packages/provisioners/server/src/tasks/redeploy.js redeployTasks': 1,
  'packages/server/daemon/src/routes/onboarding/provision.js runProvisioning': 1,
  // The apt package, not a program run.
  'packages/provisioners/server/src/tasks/harden.js hardenTasks': 1,
};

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

/**
 * The `curl` literals of a source, by the function they are written in (the
 * last `fn`/`function` declared before them). Whole comment lines are
 * skipped: prose names curl in backticks.
 */
function curlLiteralSites(file, text) {
  const code = text
    .split('\n')
    .map((line) => (/^\s*(\/\/|\/\*|\*)/.test(line) ? '' : line))
    .join('\n');
  const sites = {};
  for (const literal of code.matchAll(/(['"`])curl\1/g)) {
    const declared = [
      ...code.slice(0, literal.index).matchAll(/\b(?:fn|function)\s+([A-Za-z_]\w*)/g),
    ];
    const site = `${file} ${declared.at(-1)?.[1] ?? '(top level)'}`;
    sites[site] = (sites[site] ?? 0) + 1;
  }
  return sites;
}

test('the name curl is written only in the builders and at the listed call sites', (t) => {
  const files = sources();
  if (files === null) {
    t.skip('not a git checkout');
    return;
  }
  const found = {};
  for (const file of files) {
    if (BUILDERS.has(file)) continue;
    Object.assign(found, curlLiteralSites(file, readFileSync(path.join(ROOT, file), 'utf8')));
  }
  assert.deepEqual(found, SITES);
});

test('a curl literal is found however it is spelled or used, by its function', () => {
  const js = [
    "const top = 'curl';",
    'async function a() { await execa("curl", []); }',
    'function b() { const bin = `curl`; return spawn(bin); }',
    "// execa('curl') in a comment",
    " * 'curl' in a block comment",
  ].join('\n');
  assert.deepEqual(curlLiteralSites('x.js', js), {
    'x.js a': 1,
    'x.js b': 1,
    'x.js (top level)': 1,
  });
  const rs = 'fn c() {\n    let p = std::path::Path::new("curl");\n}\n/// `curl` in prose';
  assert.deepEqual(curlLiteralSites('x.rs', rs), { 'x.rs c': 1 });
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
