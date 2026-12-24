// CI's helper job and the release's test job must build the same thing
// before they test the lamaste-tls helper: 5.1.0 was tagged but never
// released because the release job's build had drifted from CI's (it built
// neither SDK, and sdks.test.js found no dist). Both now call one script;
// this test fails when a job builds on its own again, or when a test of the
// client needs a workspace the script does not build.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import yaml from 'js-yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = '.github/scripts/build-tls-helper-tests.sh';
const HELPER_TESTS = 'npm run test:helper -w packages/tls/client';
// A step that installs or builds anything is the shared script's business.
const BUILDS = /\bnpm\s+(ci|install|i|run\s+build)\b|digests\.mjs\s+install-host/;

function read(rel) {
  return readFileSync(path.join(root, rel), 'utf8');
}

function helperTestJobs(workflow) {
  const { jobs } = yaml.load(read(workflow));
  return Object.entries(jobs).filter(([, job]) =>
    (job.steps ?? []).some(
      (step) => typeof step.run === 'string' && step.run.includes(HELPER_TESTS),
    ),
  );
}

for (const workflow of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
  test(`${workflow}: the helper tests run after the shared build, and nothing else builds`, () => {
    const jobs = helperTestJobs(workflow);
    assert.equal(jobs.length, 1, `${workflow} has one job that runs the helper tests`);
    const [[name, job]] = jobs;
    const runs = job.steps.map((step) => (typeof step.run === 'string' ? step.run : ''));

    const built = runs.findIndex((run) => run.trim() === `bash ${SCRIPT} "$LAMASTE_TLS_HELPER"`);
    assert.notEqual(built, -1, `${workflow} ${name} runs bash ${SCRIPT} "$LAMASTE_TLS_HELPER"`);
    const tested = runs.findIndex((run) => run.includes(HELPER_TESTS));
    assert.ok(built < tested, `${workflow} ${name} builds before the helper tests`);

    runs.forEach((run, i) => {
      if (i === built) return;
      assert.doesNotMatch(
        run,
        BUILDS,
        `${workflow} ${name} step ${i + 1} builds outside ${SCRIPT}`,
      );
    });
  });
}

test('the shared build builds every workspace the client’s tests load', () => {
  const script = read(SCRIPT);
  const built = new Set([...script.matchAll(/-w\s+(packages\/\S+)/g)].map((m) => m[1]));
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
