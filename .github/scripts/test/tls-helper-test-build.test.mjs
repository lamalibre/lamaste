// CI's helper job and the release's test job must build the same thing
// before they test the lamaste-tls helper: 5.1.0 was tagged but never
// released because the release job's build had drifted from CI's (it built
// neither SDK, and sdks.test.js found no dist). Both now call one script;
// this test fails when a job runs anything but the shared build and the
// commands on its allowlist, or when a test of the client needs a workspace
// the script does not build.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import yaml from 'js-yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = '.github/scripts/build-tls-helper-tests.sh';
const SHARED_BUILD = `bash ${SCRIPT} "$LAMASTE_TLS_HELPER"`;
const HELPER_TESTS = 'npm run test:helper -w packages/tls/client';

// What a helper-test job may run besides the shared build: an allowlist, not
// a list of build commands, because a build can be spelled in more ways than
// a pattern catches (`npm run-script build`, `npm --workspace x run build`,
// `npx tsc`, a script run by `node`). Each entry matches one simple command,
// after `sudo`, `env` and leading variable assignments are taken off and each
// command substitution has been checked on its own and replaced by `$SUB`.
const ALLOWED = [
  // Each entry matches one whole command, as the jobs run it today. The few
  // left open past their first words run no other program and write nothing
  // but the job's environment file: echo, test and [ are shell built-ins;
  // grep and jq only read (jq has no way to run a program).
  /^echo (?:"[^"]*"|'[^']*'|[^'">|&;])*?(?: >> "\$GITHUB_ENV")?$/,
  /^test (?:"[^"]*"|-n|=|\s)+$/,
  /^\[ (?:"[^"]*"|-ge|=|\w+|\s)+ \]$/,
  /^grep -Eq '[^']*'$/,
  /^jq -r (?:--arg \w+ "\$\w+" )?(?:'[^']*'|[\w./]+)(?: [\w./]+)?(?: <<<"\$\w+")?$/,
  /^file "\$bin"$/,
  /^cut -d' ' -f1$/,
  /^uname -r$/,
  /^shasum -a 256 "\$file"$/,
  /^chmod 0755 "\$file"$/,
  // Landlock's ABI version, through the syscall (CI's helper job).
  /^python3 -c 'import ctypes; print\(ctypes\.CDLL\(None, use_errno=True\)\.syscall\(444, None, 0, 1\)\)'$/,
  /^command -v (?:node|openssl)$/,
  /^brew --prefix openssl@3$/,
  /^openssl version$/,
  // The tests: test files only, so no --import, --require or -e runs other code.
  /^(?:node|"\$SUB") --test --test-timeout=\d+(?: [\w./*-]+\.test\.js)+$/, // "$SUB": "$(command -v node)", under sudo
  /^node tests\/fixtures\/[\w/.-]+\.cjs check$/,
  /^npm run test:helper -w packages\/tls\/client$/,
  // "$bin" is the helper under test or the openssl the tests use, asked only
  // for its version and (the helper) its sandbox.
  /^"\$bin" (?:--version|version|sandbox)$/,
];
// CI builds and lints the helper it then tests. The release tests the binary
// its build jobs made and the digests job recorded, so it builds none.
// (EXPR: a `${{ … }}` expression, which GitHub fills in before the shell runs.)
const ALLOWED_IN = {
  '.github/workflows/ci.yml': [
    /^rustup (?:toolchain install|target add EXPR)$/,
    /^rustc --version$/,
    /^apt-get update$/,
    /^apt-get install -y musl-tools$/,
    /^cargo clippy --all-targets --locked -- -D warnings$/,
    /^cargo test (?:--release )?--locked$/,
    /^cargo build --release --locked --target EXPR$/,
  ],
  '.github/workflows/release.yml': [],
};
// Actions a helper-test job may use: none of them builds a workspace.
const ALLOWED_ACTIONS = [
  'actions/checkout',
  'actions/download-artifact',
  'actions/setup-node',
  'Swatinem/rust-cache',
];

function read(rel) {
  return readFileSync(path.join(root, rel), 'utf8');
}

/**
 * The bodies of `line`'s top-level `$( … )` substitutions (not inside single
 * quotes, where the shell substitutes nothing), and `line` with each replaced
 * by `$SUB`.
 */
function substitutions(line) {
  const bodies = [];
  let backtick = false;
  let out = '';
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && quote !== "'") {
      out += c + (line[i + 1] ?? '');
      i++;
      continue;
    }
    if (c === '`' && quote !== "'") {
      // An old-style substitution: refused outright, no job uses one.
      backtick = true;
      out += c;
      continue;
    }
    if (quote === null && (c === "'" || c === '"')) quote = c;
    else if (c === quote) quote = null;
    if (quote !== "'" && c === '$' && line[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      for (; j < line.length && depth > 0; j++) {
        if (line[j] === '(') depth++;
        else if (line[j] === ')') depth--;
      }
      assert.equal(depth, 0, `an unbalanced command substitution in: ${line}`);
      bodies.push(line.slice(i + 2, j - 1));
      out += '$SUB';
      i = j - 1;
      continue;
    }
    out += c;
  }
  return { bodies, backtick, line: out };
}

/** `line` cut at the shell's command separators outside quotes: `&&`, `||`, `;`, `|`, `&`. */
function splitCommands(line) {
  const parts = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && quote !== "'") {
      cur += c + (line[i + 1] ?? '');
      i++;
    } else if (quote !== null) {
      if (c === quote) quote = null;
      cur += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      cur += c;
    } else if (line.startsWith('&&', i) || line.startsWith('||', i)) {
      parts.push(cur);
      cur = '';
      i++;
    } else if (
      c === ';' ||
      c === '|' ||
      (c === '&' && line[i - 1] !== '>' && line[i + 1] !== '>')
    ) {
      parts.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  parts.push(cur);
  return parts;
}

const ASSIGNMENT =
  /^(?:"[A-Za-z_]\w*=[^"]*"|'[A-Za-z_]\w*=[^']*'|[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*))(?:\s+|$)/;

/** One simple command, with the keywords and the environment set-up before it taken off. */
function bare(command) {
  let rest = command.trim();
  for (;;) {
    const before = rest;
    rest = rest.replace(/^(?:if|then|else|elif|fi|do|done|!)(?:\s+|$)/, '');
    rest = rest.replace(/^(?:sudo|env)(?:\s+|$)/, '');
    rest = rest.replace(ASSIGNMENT, '');
    if (rest === before) return rest;
  }
}

/** Every simple command a step's `run` executes, those in command substitutions included. */
export function commandsOf(run) {
  const commands = [];
  const visit = (text) => {
    for (const raw of text.replace(/\\\n/g, ' ').split('\n')) {
      if (/^\s*#/.test(raw)) continue;
      const { bodies, backtick, line } = substitutions(raw);
      if (backtick) commands.push(`backtick substitution: ${raw.trim()}`);
      bodies.forEach(visit);
      for (const part of splitCommands(line)) {
        const command = bare(part.replace(/\s+/g, ' '));
        if (command !== '') commands.push(command);
      }
    }
  };
  // GitHub replaces each `${{ … }}` before the shell sees the script.
  visit(run.replace(/\$\{\{[^}]*\}\}/g, 'EXPR'));
  return commands;
}

/** The commands of `run` that the allowlist for `workflow` refuses. */
export function refusedCommands(workflow, run) {
  const allowed = [...ALLOWED, ...(ALLOWED_IN[workflow] ?? [])];
  return commandsOf(run).filter((command) => !allowed.some((re) => re.test(command)));
}

function helperTestJobs(workflow) {
  const { jobs } = yaml.load(read(workflow));
  return Object.entries(jobs).filter(([, job]) =>
    (job.steps ?? []).some(
      (step) => typeof step.run === 'string' && step.run.includes(HELPER_TESTS),
    ),
  );
}

for (const workflow of Object.keys(ALLOWED_IN)) {
  test(`${workflow}: the helper tests run after the shared build, and nothing else builds`, () => {
    const jobs = helperTestJobs(workflow);
    assert.equal(jobs.length, 1, `${workflow} has one job that runs the helper tests`);
    const [[name, job]] = jobs;
    const runs = job.steps.map((step) => (typeof step.run === 'string' ? step.run.trim() : ''));

    const built = runs.indexOf(SHARED_BUILD);
    assert.notEqual(built, -1, `${workflow} ${name} runs ${SHARED_BUILD}`);
    assert.equal(built, runs.lastIndexOf(SHARED_BUILD), `${workflow} ${name} builds once`);
    const tested = runs.findIndex((run) => run.includes(HELPER_TESTS));
    assert.ok(built < tested, `${workflow} ${name} builds before the helper tests`);

    job.steps.forEach((step, i) => {
      if (i === built) return;
      if (typeof step.uses === 'string') {
        const action = step.uses.split('@')[0];
        assert.ok(
          ALLOWED_ACTIONS.includes(action),
          `${workflow} ${name} step ${i + 1} uses ${action}, which the helper-test allowlist does not name`,
        );
      }
      if (typeof step.run !== 'string') return;
      assert.deepEqual(
        refusedCommands(workflow, step.run),
        [],
        `${workflow} ${name} step ${i + 1} runs commands outside ${SCRIPT} that the helper-test allowlist does not name`,
      );
    });
  });
}

test('the allowlist refuses the ways a build can be spelled', () => {
  const builds = [
    'npm ci',
    'npm install',
    'npm i',
    'npm run build -w packages/sdks/tickets',
    'npm run-script build',
    'npm --workspace packages/sdks/tickets run build',
    'npm -w packages/sdks/tickets run build',
    'npx tsc -p packages/sdks/tickets',
    'pnpm build',
    'yarn build',
    'tsc -b',
    'node packages/tls/client/scripts/digests.mjs install-host --binary "$LAMASTE_TLS_HELPER"',
    `node -e "require('child_process').execSync('npm run build')"`,
    'bash .github/scripts/another-build.sh',
    'sudo npm ci',
    'sudo env "PATH=$PATH" npm ci',
    'CI=1 npm ci',
    'echo ok && npm ci',
    'echo ok; npm ci',
    'echo ok | npm ci',
    'echo ok & npm ci',
    'true || npm ci',
    'echo "$(npm ci)"',
    'x="$(npm run build)"',
    'if [ -n "$X" ]; then npm ci; fi',
    'npm ci \\\n  --ignore-scripts',
    `${HELPER_TESTS} && npm run build`,
    'echo `npm ci`',
    'echo "`npm run build`"',
    `python3 -c "import os; os.system('npm ci')"`,
    'node --test --import ./build.mjs a.test.js',
    'node --test -e "1"',
    '"$bin" install',
    'echo x > package.json',
    'jq -n "input" > package.json',
  ];
  for (const run of [...builds, 'cargo build --release --locked']) {
    assert.notDeepEqual(
      refusedCommands('.github/workflows/release.yml', run),
      [],
      `the release's allowlist refuses: ${run}`,
    );
  }
  for (const run of builds) {
    assert.notDeepEqual(
      refusedCommands('.github/workflows/ci.yml', run),
      [],
      `CI's allowlist refuses: ${run}`,
    );
  }
  // Quoting, redirections and comments run nothing more.
  for (const run of [
    HELPER_TESTS,
    '# npm ci, in a comment, runs nothing',
    `grep -Eq 'statically linked|static-pie linked'`,
    `echo '$(npm ci) is only text here'`,
    'bin=target/${{ matrix.target }}/release/lamaste-tls',
    'echo "LAMASTE_TLS_TEST_OPENSSL=$bin" >> "$GITHUB_ENV"',
    'echo "a | b; c && d" >> "$GITHUB_ENV"',
    'sudo env "PATH=$PATH" LAMASTE_REQUIRE_HELPER_TRANSPORT=1 \\\n  "$(command -v node)" --test --test-timeout=120000 test/panel-api.test.js',
  ]) {
    assert.deepEqual(refusedCommands('.github/workflows/release.yml', run), [], run);
  }
});

/** The workspaces the script's `npm run build` commands build: comments and other commands do not count. */
export function builtWorkspaces(script) {
  const built = new Set();
  for (const raw of script.replace(/\\\n/g, ' ').split('\n')) {
    const line = raw.replace(/\s#.*$/, '').trim();
    if (!/^npm run build(\s|$)/.test(line)) continue;
    for (const m of line.matchAll(/(?:-w|--workspace)(?:\s+|=)(packages\/\S+)/g)) built.add(m[1]);
  }
  return built;
}

test('only a build command of the script counts as building a workspace', () => {
  const built = builtWorkspaces(
    [
      '# npm run build -w packages/sdks/identity',
      'echo npm run build -w packages/sdks/tickets',
      'npm test -w packages/core/lib',
      'npm run build -w packages/tls/client # -w packages/sdks/other',
      'npm run build \\',
      '  -w packages/sdks/a --workspace=packages/sdks/b',
    ].join('\n'),
  );
  assert.deepEqual([...built].sort(), [
    'packages/sdks/a',
    'packages/sdks/b',
    'packages/tls/client',
  ]);
});

test('the shared build builds every workspace the client’s tests load', () => {
  const built = builtWorkspaces(read(SCRIPT));
  // The client and core (its transport, core-transport.test.js).
  for (const dir of ['packages/tls/client', 'packages/core/lib']) {
    assert.ok(built.has(dir), `${SCRIPT} builds ${dir}`);
  }
  // Every SDK sdks.test.js loads from its dist.
  const sdks = [
    ...read('packages/tls/client/test/sdks.test.js').matchAll(/dir:\s*'(packages\/[^']+)'/g),
  ].map((m) => m[1]);
  assert.ok(sdks.length > 0, 'sdks.test.js names the SDKs it loads');
  for (const dir of sdks)
    assert.ok(built.has(dir), `${SCRIPT} builds ${dir}, which sdks.test.js loads`);
});
