import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import path from 'node:path';
import { AUTHELIA_LOG_DIR } from './service-config.js';
import { writeFileNoFollow } from './ownership.js';

/**
 * Rotation of Authelia's log. The panel confirms every change of users.yml
 * by reading Authelia's reload line in `/var/log/authelia/authelia.log`
 * (`lamaste-priv authelia-reload`), so the file must stay where Authelia
 * writes it: a rotation that renames it leaves Authelia writing into the
 * renamed file while the panel reads a new, empty one — every change of a
 * user unconfirmed until Authelia restarts. Rotated with `copytruncate`
 * instead (the helper reads a truncated log from its start), and bounded:
 * without a rule the log grows without end.
 */

export const AUTHELIA_LOG_FILE = path.join(AUTHELIA_LOG_DIR, 'authelia.log');
export const LOGROTATE_DIR = '/etc/logrotate.d';
export const AUTHELIA_LOGROTATE_NAME = 'lamalibre-lamaste-authelia';

/**
 * The rule. `su`: the directory is Authelia's account's (0750), and
 * logrotate refuses to rotate in a directory others may write without it.
 *
 * @param {{ user: string, group: string }} owner
 */
export function renderAutheliaLogrotate({ user, group }) {
  return `# Installed by create-lamaste. Authelia's log is rotated by copying and
# truncating, never renamed: the panel reads its reload lines in this file.
${AUTHELIA_LOG_FILE} {
    daily
    rotate 14
    maxsize 50M
    missingok
    notifempty
    compress
    delaycompress
    copytruncate
    su ${user} ${group}
}
`;
}

/** A file's text, or null when it is not a regular file there (never through a link). */
async function readRegular(file) {
  let fh;
  try {
    fh = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return null;
  }
  try {
    if (!(await fh.stat()).isFile()) return null;
    return await fh.readFile('utf8');
  } finally {
    await fh.close();
  }
}

/**
 * Whether a logrotate rule's text names Authelia's log, and with which
 * method. Comments are not rules.
 *
 * @param {string} text
 * @returns {{ names: boolean, copytruncate: boolean }}
 */
export function ruleForAutheliaLog(text) {
  const lines = text
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean);
  const names = lines.some(
    (l) => l.split(/\s+/).includes(AUTHELIA_LOG_FILE) || l.includes(`${AUTHELIA_LOG_DIR}/*`),
  );
  return { names, copytruncate: lines.includes('copytruncate') };
}

/**
 * Install the rule (root 0644, atomic, never through a link) — unless
 * another rule already names the log: two rules for one file make
 * logrotate refuse its whole configuration. Such a rule is kept and
 * reported, with a warning when it does not copy and truncate.
 *
 * @param {{ user: string, group: string, dir?: string, fileOwner?: { uid: number, gid: number } }} opts
 *   `fileOwner` root unless given (tests)
 * @returns {Promise<{ changed: boolean, warning?: string, kept?: string }>}
 */
export async function ensureAutheliaLogrotate({
  user,
  group,
  dir = LOGROTATE_DIR,
  fileOwner = { uid: 0, gid: 0 },
}) {
  const ours = path.join(dir, AUTHELIA_LOGROTATE_NAME);
  let names = [];
  try {
    names = await readdir(dir);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    return {
      changed: false,
      warning: `${dir} does not exist — logrotate is not installed; Authelia's log is not rotated`,
    };
  }
  for (const name of names) {
    if (name === AUTHELIA_LOGROTATE_NAME || name.startsWith('.')) continue;
    const text = await readRegular(path.join(dir, name));
    if (text === null) continue;
    const rule = ruleForAutheliaLog(text);
    if (!rule.names) continue;
    const kept = path.join(dir, name);
    return rule.copytruncate
      ? { changed: false, kept }
      : {
          changed: false,
          kept,
          warning: `${kept} rotates Authelia's log without copytruncate: the panel cannot read Authelia's reload lines after a rotation — add copytruncate or remove it`,
        };
  }
  const content = renderAutheliaLogrotate({ user, group });
  if ((await readRegular(ours)) === content) return { changed: false };
  await writeFileNoFollow(ours, content, { mode: 0o644, ...fileOwner });
  return { changed: true };
}
