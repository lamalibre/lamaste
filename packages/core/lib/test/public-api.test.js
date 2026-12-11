/**
 * The public API of `@lamalibre/lamaste` changes only on purpose: the build
 * must export exactly the names `public-api.json` holds — see
 * scripts/public-api.mjs. A name added without recording it fails as surely
 * as a name taken away.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SNAPSHOT, WRITE_COMMAND, exportedNames, missingNames } from '../scripts/public-api.mjs';

test('the build exports exactly the names of the snapshot', () => {
  const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
  const current = exportedNames();
  assert.deepEqual(
    missingNames(current, snapshot),
    [],
    `The build exports names public-api.json lacks. Record them: ${WRITE_COMMAND}`,
  );
  assert.deepEqual(
    missingNames(snapshot, current),
    [],
    `The build no longer exports names public-api.json holds. Restore them, or (in a major, or a documented relay-internal change) record the removal: ${WRITE_COMMAND} --remove`,
  );
});

test('a name missing from the build is reported with its subpath', () => {
  assert.deepEqual(missingNames({ './server': ['a', 'b'], '.': ['c'] }, { './server': ['a'] }), [
    './server b',
    '. c',
  ]);
});

test('a name the snapshot lacks is reported, a whole new subpath included', () => {
  assert.deepEqual(missingNames({ './agent': ['x'], './new': ['y'] }, { './agent': [] }), [
    './agent x',
    './new y',
  ]);
});
