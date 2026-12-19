/**
 * `lamaste-server onboarding` turns its arguments into the panel's
 * onboarding calls (the cloud provisioner's path to a new relay), answering
 * one JSON line with the panel's answer whole or the refusal; and
 * `lamaste-server tls-check` (alias `curl-check`) reports the helper, the
 * curl probe and the transport a call with the admin P12 would take,
 * failing when that call would be refused.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { onboardingRequest, runOnboarding } from '../src/commands/onboarding.js';
import { runTlsCheck } from '../src/commands/tls-check.js';

/** What `fn` writes with console.log, and the exit code it leaves. */
async function captured(fn) {
  const lines = [];
  const log = console.log;
  const write = process.stdout.write;
  console.log = (...args) => lines.push(args.join(' '));
  // The command's JSON lines only: the test runner's own output passes on.
  process.stdout.write = (chunk, ...rest) => {
    if (!String(chunk).startsWith('{')) return write.call(process.stdout, chunk, ...rest);
    lines.push(String(chunk).trimEnd());
    return true;
  };
  const before = process.exitCode;
  process.exitCode = undefined;
  try {
    await fn();
    return { lines, exitCode: process.exitCode };
  } finally {
    console.log = log;
    process.stdout.write = write;
    process.exitCode = before;
  }
}

test('each onboarding step is its panel call; anything else is a usage error', () => {
  assert.deepEqual(onboardingRequest(['status']), {
    method: 'GET',
    path: '/api/onboarding/status',
    body: null,
  });
  assert.deepEqual(onboardingRequest(['domain', 'example.com', '--email', 'ops@example.com']), {
    method: 'POST',
    path: '/api/onboarding/domain',
    body: { domain: 'example.com', email: 'ops@example.com' },
  });
  assert.deepEqual(onboardingRequest(['domain', '--email', 'ops@example.com', 'example.com']), {
    method: 'POST',
    path: '/api/onboarding/domain',
    body: { domain: 'example.com', email: 'ops@example.com' },
  });
  assert.equal(onboardingRequest(['verify-dns']).path, '/api/onboarding/verify-dns');
  assert.equal(onboardingRequest(['provision']).method, 'POST');
  for (const bad of [
    [],
    ['nope'],
    ['status', 'x'],
    ['domain', 'example.com'],
    ['domain', '--email', 'a@b.c'],
    ['domain', 'a.com', 'b.com', '--email', 'a@b.c'],
    ['domain', 'example.com', '--email', '--json'],
  ]) {
    assert.ok('error' in onboardingRequest(bad), JSON.stringify(bad));
  }
});

test("onboarding --json: the panel's answer whole, or the refusal with exit 1", async () => {
  const calls = [];
  const ok = await captured(() =>
    runOnboarding(
      ['verify-dns'],
      { json: true },
      {
        request: async (...args) => {
          calls.push(args);
          return { ok: false, records: [] };
        },
      },
    ),
  );
  assert.deepEqual(calls, [['POST', '/api/onboarding/verify-dns', null, { timeoutMs: 60_000 }]]);
  assert.deepEqual(JSON.parse(ok.lines.at(-1)), { ok: true, answer: { ok: false, records: [] } });
  assert.equal(ok.exitCode, undefined);

  const refused = await captured(() =>
    runOnboarding(
      ['status'],
      { json: true },
      {
        request: async () => {
          throw Object.assign(new Error('GET /api/onboarding/status failed (HTTP 410)'), {
            statusCode: 410,
            code: 'gone',
          });
        },
      },
    ),
  );
  assert.deepEqual(JSON.parse(refused.lines.at(-1)), {
    ok: false,
    error: 'GET /api/onboarding/status failed (HTTP 410)',
    statusCode: 410,
    code: 'gone',
  });
  assert.equal(refused.exitCode, 1);

  const usage = await captured(() =>
    runOnboarding(['domain'], { json: true }, { request: () => assert.fail('no call') }),
  );
  assert.equal(JSON.parse(usage.lines.at(-1)).ok, false);
  assert.equal(usage.exitCode, 1);
});

/** A tls-check report: the helper `helper`, the P12 decision `p12`. */
function report(helper, p12) {
  return {
    helper,
    sandbox: null,
    curl: {
      curlPath: '/usr/bin/curl',
      version: 'curl 8.5.0 (x86_64-pc-linux-gnu)\nmore',
      problem: null,
      refusal: null,
      outcomes: [],
      libraries: [],
    },
    p12,
    keychain: { transport: 'curl', why: { kind: 'keychain' } },
  };
}

test('tls-check: the helper and the P12 transport; exit 1 only when that call is refused', async () => {
  const verified = {
    status: 'verified',
    path: '/root/.cache/x/lamaste-tls',
    installPath: '/opt/x/lamaste-tls',
    digest: 'ab'.repeat(32),
    version: '5.0.0',
    protocol: 1,
    platform: 'linux-x64',
  };
  let workDir;
  const ok = await captured(() =>
    runTlsCheck(
      [],
      { json: true },
      {
        check: async (options) => {
          workDir = options.workDir;
          assert.ok(!('curl' in options), 'the curl on the PATH unless one is named');
          return report(verified, { transport: 'helper' });
        },
      },
    ),
  );
  const line = JSON.parse(ok.lines.at(-1));
  assert.equal(line.ok, true);
  assert.deepEqual(line.helper, verified);
  assert.deepEqual(line.p12, { transport: 'helper' });
  assert.equal(line.curl.version, 'curl 8.5.0 (x86_64-pc-linux-gnu)');
  assert.ok(!('keychain' in line), 'the admin certificate is a P12');
  assert.match(workDir, /lamalibre-lamaste-panel-/);
  assert.equal(ok.exitCode, undefined);

  const refused = await captured(() =>
    runTlsCheck(
      ['--curl', '/opt/curl'],
      { json: false },
      {
        check: async (options) => {
          assert.equal(options.curl, '/opt/curl');
          return report(
            { status: 'refused', reason: 'digest', detail: 'another binary' },
            { transport: 'none', reason: 'helper-refused', detail: 'lamaste-tls is refused' },
          );
        },
      },
    ),
  );
  assert.ok(refused.lines.some((l) => l.includes('refused:digest')));
  assert.ok(refused.lines.some((l) => l.includes('Calls that present the admin certificate')));
  assert.equal(refused.exitCode, 1);
});

test("curl-check keeps 5.0's line: ok false for a refused curl or a refused helper, curl its path", async () => {
  // What the published 5.0 cloud provisioner reads on a new server, and requires:
  // `ok === true && typeof curl === 'string'` before it presents the P12 through that curl.
  const probed = (problem) => ({
    curlPath: '/usr/bin/curl',
    version: 'curl 8.18.0 (x86_64-pc-linux-gnu)\nmore',
    problem,
    refusal: problem === null ? null : 'curl presents its certificate before it verifies',
    outcomes: [{ kind: 'verify', protocol: 'TLSv1.3' }],
    libraries: [{ path: '/lib/libcurl.so.4' }],
  });
  const helperVerified = {
    status: 'verified',
    path: '/root/.cache/x/lamaste-tls',
    installPath: '/opt/x/lamaste-tls',
    digest: 'ab'.repeat(32),
    version: '5.0.0',
    protocol: 1,
    platform: 'linux-x64',
  };

  // A helper that would carry the call does not make a refused curl `ok`.
  const refused = await captured(() =>
    runTlsCheck(
      [],
      { json: true, command: 'curl-check' },
      {
        check: async () => ({
          ...report(helperVerified, { transport: 'helper' }),
          curl: probed('presents_before_verifying'),
        }),
      },
    ),
  );
  const line = JSON.parse(refused.lines.at(-1));
  assert.deepEqual(Object.keys(line), [
    'ok',
    'curl',
    'version',
    'problem',
    'refusal',
    'outcomes',
    'libraries',
  ]);
  assert.deepEqual(line, {
    ok: false,
    curl: '/usr/bin/curl',
    version: 'curl 8.18.0 (x86_64-pc-linux-gnu)',
    problem: 'presents_before_verifying',
    refusal: 'curl presents its certificate before it verifies',
    outcomes: [{ kind: 'verify', protocol: 'TLSv1.3' }],
    libraries: [{ path: '/lib/libcurl.so.4' }],
  });
  assert.equal(refused.exitCode, 1);

  // A refused helper is `ok: false` whatever the curl: nothing presents on a refused install.
  // Reported in 5.0's fields and types, so a 5.0 provisioner stops with the message.
  const helperRefused = await captured(() =>
    runTlsCheck(
      [],
      { json: true, command: 'curl-check' },
      {
        check: async () => ({
          ...report(
            { status: 'refused', reason: 'digest', detail: 'another binary' },
            { transport: 'none', reason: 'helper-refused', detail: 'refused' },
          ),
          curl: probed(null),
        }),
      },
    ),
  );
  const tampered = JSON.parse(helperRefused.lines.at(-1));
  assert.deepEqual(Object.keys(tampered), [
    'ok',
    'curl',
    'version',
    'problem',
    'refusal',
    'outcomes',
    'libraries',
  ]);
  assert.equal(tampered.ok, false);
  assert.equal(tampered.curl, '/usr/bin/curl');
  assert.equal(tampered.problem, 'tls_helper_refused');
  assert.match(tampered.refusal, /lamaste-tls is refused \(digest: another binary\)/);
  assert.equal(helperRefused.exitCode, 1);

  // An absent helper changes nothing: a curl that verifies is `ok`.
  const absent = await captured(() =>
    runTlsCheck(
      [],
      { json: true, command: 'curl-check' },
      {
        check: async () => ({
          ...report(
            { status: 'absent', reason: 'package', detail: 'not installed' },
            { transport: 'curl', why: { kind: 'absent', reason: 'package' } },
          ),
          curl: probed(null),
        }),
      },
    ),
  );
  const line2 = JSON.parse(absent.lines.at(-1));
  assert.deepEqual(line2, {
    ok: true,
    curl: '/usr/bin/curl',
    version: 'curl 8.18.0 (x86_64-pc-linux-gnu)',
    problem: null,
    refusal: null,
    outcomes: [{ kind: 'verify', protocol: 'TLSv1.3' }],
    libraries: [{ path: '/lib/libcurl.so.4' }],
  });
  assert.equal(absent.exitCode, undefined);
});

/**
 * The real program, run as an operator or a 5.0 provisioner runs it. Its request directory goes
 * in a temporary directory of its own: other test files count theirs in the shared one.
 */
function runBin(args) {
  const tmp = mkdtempSync(path.join(tmpdir(), 'lamaste-server-bin-'));
  let result;
  try {
    result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('../bin/lamaste-server.js', import.meta.url)), ...args],
      { encoding: 'utf8', timeout: 120_000, env: { ...process.env, TMPDIR: tmp } },
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  assert.equal(result.error, undefined);
  const lines = result.stdout.trim().split('\n');
  return { line: JSON.parse(lines.at(-1)), status: result.status };
}

test('the program: curl-check --json gives 5.0’s line, tls-check --json the new report', () => {
  const legacy = runBin(['--json', 'curl-check']);
  assert.deepEqual(Object.keys(legacy.line), [
    'ok',
    'curl',
    'version',
    'problem',
    'refusal',
    'outcomes',
    'libraries',
  ]);
  assert.equal(typeof legacy.line.ok, 'boolean');
  assert.equal(typeof legacy.line.curl, 'string');
  assert.equal(typeof legacy.line.version, 'string');
  assert.ok(legacy.line.problem === null || typeof legacy.line.problem === 'string');
  assert.ok(legacy.line.refusal === null || typeof legacy.line.refusal === 'string');
  assert.ok(Array.isArray(legacy.line.outcomes) && Array.isArray(legacy.line.libraries));
  assert.equal(legacy.status, legacy.line.ok ? 0 : 1);

  const current = runBin(['--json', 'tls-check']);
  assert.deepEqual(Object.keys(current.line), ['ok', 'helper', 'sandbox', 'curl', 'p12']);
  assert.equal(typeof current.line.ok, 'boolean');
  assert.equal(typeof current.line.curl, 'object');
  assert.equal(typeof current.line.curl.path, 'string');
  assert.equal(typeof current.line.helper.status, 'string');
  assert.equal(typeof current.line.p12.transport, 'string');
  assert.equal(current.line.ok, current.line.p12.transport !== 'none');
  assert.equal(current.status, current.line.ok ? 0 : 1);
  // The same machine, so the same curl and the same verdict on a refused helper.
  assert.equal(current.line.curl.path, legacy.line.curl);
  if (current.line.helper.status === 'refused') assert.equal(legacy.line.ok, false);
});
