/**
 * The provisioner completes a new relay's onboarding through
 * `lamaste-server onboarding … --json` on it, which presents the admin
 * certificate through Lamaste's own transport. Its last line is read: the
 * panel's answer whole (verify-dns answers an `ok` of its own), or why not;
 * anything unreadable is a failure, never a success.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseOnboardingAnswer } from '../dist/provisioner.js';

test("the panel's answer is kept whole, its own ok included", () => {
  assert.deepEqual(
    parseOnboardingAnswer('noise\n{"ok":true,"answer":{"ok":false,"records":[]}}\n'),
    {
      ok: true,
      answer: { ok: false, records: [] },
      error: '',
    },
  );
  assert.deepEqual(parseOnboardingAnswer('{"ok":true,"answer":null}'), {
    ok: true,
    answer: null,
    error: '',
  });
});

test('a refusal carries its reason; an unreadable answer is a failure', () => {
  assert.deepEqual(
    parseOnboardingAnswer('{"ok":false,"error":"lamaste-tls is refused","statusCode":409}'),
    { ok: false, answer: null, error: 'lamaste-tls is refused' },
  );
  for (const out of ['', 'not json', '{"ok":"yes"}', '{"ok":false}', '[1]']) {
    const parsed = parseOnboardingAnswer(out);
    assert.equal(parsed.ok, false, out);
    assert.match(parsed.error, /no readable answer/);
  }
});
