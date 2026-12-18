/**
 * The installer refuses an Authelia binary that no longer logs its reloads
 * of users.yml as the panel reads them (src/lib/binaries.js): the panel
 * confirms every change of a user by those lines (core
 * server/authelia-reload.ts), so an upgrade of Authelia must not silently
 * leave them unconfirmed.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { AUTHELIA_RELOAD_MESSAGES, missingAutheliaReloadMessages } from '../src/lib/binaries.js';

function binary(parts) {
  const dir = mkdtempSync(join(tmpdir(), 'lamaste-authelia-bin-'));
  const file = join(dir, 'authelia');
  writeFileSync(file, Buffer.concat(parts));
  return { file, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('the messages are the two the panel matches: a reload and a failed one', () => {
  assert.deepEqual(
    [...AUTHELIA_RELOAD_MESSAGES],
    ['Reloaded successfully', 'Error occurred during reload'],
  );
});

test('a binary carrying both messages passes — wherever they fall, across reads included', async () => {
  const [reloaded, failed] = AUTHELIA_RELOAD_MESSAGES.map((m) => Buffer.from(m));
  const mb = 1024 * 1024;
  // The failure message straddles the end of the first 1 MiB read.
  const b = binary([randomBytes(mb - 10), failed, randomBytes(3 * mb), reloaded, randomBytes(100)]);
  try {
    assert.deepEqual(await missingAutheliaReloadMessages(b.file), []);
  } finally {
    b.done();
  }
});

test('a binary without one of them is named for it', async () => {
  const [reloaded] = AUTHELIA_RELOAD_MESSAGES.map((m) => Buffer.from(m));
  const b = binary([randomBytes(4096), reloaded, randomBytes(4096)]);
  try {
    assert.deepEqual(await missingAutheliaReloadMessages(b.file), ['Error occurred during reload']);
  } finally {
    b.done();
  }
  // A misspelt reload message is not the message.
  const none = binary([Buffer.from('Reloaded successfuly; Error occurred during reload')]);
  try {
    assert.deepEqual(await missingAutheliaReloadMessages(none.file), ['Reloaded successfully']);
  } finally {
    none.done();
  }
});
