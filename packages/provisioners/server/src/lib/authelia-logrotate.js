import { constants } from 'node:fs';
import { mkdtemp, open, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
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
 * Whether a logrotate rule's text asks for `copytruncate` (comments are not
 * rules). Which rules rotate the log is logrotate's to say
 * ({@link rulesCoveringAutheliaLog}); how one rotates it is read here.
 *
 * @param {string} text
 */
export function ruleCopiesAndTruncates(text) {
  return text
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .includes('copytruncate');
}

/**
 * Whether logrotate's debug output for one rule file rotates Authelia's
 * log: logrotate itself expands the file's patterns (globs, braces,
 * `olddir`), so a rule naming `/var/log/*\/*.log` counts as surely as one
 * naming the path.
 *
 * @param {string} output `logrotate -d` stdout and stderr
 */
export function debugOutputCoversAutheliaLog(output) {
  return output.split('\n').some((line) => line.trim() === `considering log ${AUTHELIA_LOG_FILE}`);
}

/**
 * @typedef {(args: string[]) => Promise<{ exitCode: number | undefined, all?: string, failed?: boolean, code?: string }>} RunLogrotate
 */

/** logrotate, never reading or writing the system's state file. */
async function realRunLogrotate(args) {
  const { execa } = await import('execa');
  return execa('logrotate', args, { reject: false, all: true, timeout: 30_000 });
}

/**
 * The files of `dir` (other than ours) whose rules logrotate says rotate
 * Authelia's log: each run alone through `logrotate -d` (a dry run; a
 * throw-away state file). `null` when logrotate cannot be run.
 *
 * @param {{ dir: string, files: string[], run: RunLogrotate, stateFile: string }} opts
 * @returns {Promise<string[] | null>}
 */
export async function rulesCoveringAutheliaLog({ dir, files, run, stateFile }) {
  const covering = [];
  for (const name of files) {
    const file = path.join(dir, name);
    const result = await run(['-d', '-s', stateFile, file]);
    if (result.code === 'ENOENT' || (result.failed && result.exitCode === undefined)) return null;
    if (debugOutputCoversAutheliaLog(result.all ?? '')) covering.push(file);
  }
  return covering;
}

/**
 * Create Authelia's log, empty, when it does not exist yet (a fresh relay
 * before Authelia's first start): logrotate expands a rule's globs only
 * against files that exist, so an operator's `/var/log/*\/*.log` would not
 * be seen covering it, ours would be installed beside it, and the two rules
 * for one file would stop logrotate altogether once Authelia writes it.
 * Created exclusively and never through a link (O_CREAT|O_EXCL|O_NOFOLLOW),
 * so a log Authelia makes meanwhile is never replaced; Authelia's account
 * owns it, 0600, as Authelia makes it.
 *
 * @param {string} file
 * @param {{ uid: number, gid: number }} owner
 * @returns {Promise<boolean>} whether it was created
 */
export async function ensureAutheliaLogExists(file, { uid, gid }) {
  let fh;
  try {
    fh = await open(
      file,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
  } catch (err) {
    if (err.code === 'EEXIST') return false;
    throw err;
  }
  try {
    await fh.chown(uid, gid);
    await fh.chmod(0o600);
    await fh.sync();
  } finally {
    await fh.close();
  }
  return true;
}

/**
 * Install the rule (root 0644, atomic, never through a link) — unless
 * another rule already rotates the log, as logrotate itself says: two
 * rules for one file make logrotate refuse its whole configuration. Such a
 * rule is kept and reported, with a warning when it does not copy and
 * truncate. When logrotate cannot be run, ours is installed (it is the
 * one logrotate will read).
 *
 * @param {{ user: string, group: string, dir?: string, fileOwner?: { uid: number, gid: number },
 *   run?: RunLogrotate, logFile?: string, logOwner?: { uid: number, gid: number } }} opts
 *   `fileOwner` root unless given, `run` logrotate unless given (tests); `logOwner`
 *   Authelia's account, whose log is created when absent
 * @returns {Promise<{ changed: boolean, warning?: string, kept?: string }>}
 */
export async function ensureAutheliaLogrotate({
  user,
  group,
  dir = LOGROTATE_DIR,
  fileOwner = { uid: 0, gid: 0 },
  run = realRunLogrotate,
  logFile = AUTHELIA_LOG_FILE,
  logOwner,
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
  // Regular files only, as logrotate's include reads them (it skips
  // dot files and backup suffixes itself; a file it would not read
  // answers nothing here either).
  const candidates = [];
  for (const name of names) {
    if (name === AUTHELIA_LOGROTATE_NAME || name.startsWith('.')) continue;
    if ((await readRegular(path.join(dir, name))) !== null) candidates.push(name);
  }
  // The log exists before logrotate is asked (ensureAutheliaLogExists).
  if (logOwner) await ensureAutheliaLogExists(logFile, logOwner);
  const scratch = await mkdtemp(path.join(tmpdir(), 'lamaste-logrotate-'));
  let covering;
  try {
    covering = await rulesCoveringAutheliaLog({
      dir,
      files: candidates,
      run,
      stateFile: path.join(scratch, 'state'),
    });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  // logrotate not runnable (covering null): ours, the rule it reads once it is.
  if (covering !== null && covering.length > 0) {
    const kept = covering[0];
    const text = (await readRegular(kept)) ?? '';
    if (ours !== kept && (await readRegular(ours)) !== null) {
      // Ours from an earlier install beside the operator's: two rules for
      // one file — logrotate would refuse its whole configuration.
      await rm(ours, { force: true });
    }
    return ruleCopiesAndTruncates(text)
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
