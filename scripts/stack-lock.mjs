// One lock for the local Supabase stack, for the whole computer (P7.32, D-180). Tasks run at the same time
// in different work folders, but the stack has one database on fixed ports: a `db reset`, a fixture sweep or
// the e2e's port in one folder would break a run in another. So local-stack.mjs, e2e.mjs, test-sql.mjs and
// db-types.mjs all start with `await holdStack()`.
//
// How it works: the first process takes the lock (a JSON file in the system temp folder, named after the
// stack's project_id), then runs the same script again as its child and waits for it. The child finds the
// lock's token in its environment, and so does everything it starts, so a command never waits for itself.
// The outer process does nothing else, so it can always answer Ctrl+C and release the lock.
//
// A second user waits, and says who holds the lock and for how long. A lock whose process is gone is taken
// over, once the script it was running is gone too. Stop a run as a whole (Ctrl+C, a session's stop button,
// `taskkill /T`): if only the outer process is killed on Windows, programs that the script had started
// through cmd can run on for a while without the lock.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { ROOT, projectId } from './local-stack-env.mjs';

/** Holds the lock's token in every process started under the lock. */
const TOKEN_VAR = 'SARVIS_STACK_LOCK';
const POLL_MS = 1_000;
const REPORT_MS = 30_000;
/** A lock file nobody finished writing, or a takeover nobody finished, is left over after this long. */
const LEFTOVER_MS = 10_000;
/** After Ctrl+C the command gets this long to clean up before it is killed. */
const GRACE_MS = 10_000;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export const lockFile = () => join(tmpdir(), `supabase-stack-${projectId()}.lock`);

/**
 * Call first in a script that uses the stack. Returns once this process may use it: at once when a parent
 * holds the lock, or when this folder's own web server does (`server`, see below). Otherwise it takes the
 * lock, runs the script again under it, and exits with that run's exit code, so nothing after the call runs
 * in the outer process.
 *
 * `server: true` marks a web server that stays up while its folder works on it (`--web`): commands from the
 * same folder join it instead of waiting for it.
 */
export async function holdStack({ server = false, path = lockFile() } = {}) {
  const token = process.env[TOKEN_VAR];
  let lock = readLock(path);
  // The parent adds the child's pid to the file just as the child starts.
  for (let i = 0; token && lock?.unreadable && i < 20; i++) {
    await sleep(100);
    lock = readLock(path);
  }
  if (
    (token && lock?.token === token) ||
    (lock?.server && sameFolder(lock.folder) && holds(lock))
  ) {
    // Ctrl+C reaches every process in the console. The commands stop; this one stays until they have, so
    // that the outer process doesn't release the lock too early.
    process.on('SIGINT', () => {});
    return;
  }
  const mine = await takeLock({ path, server });
  process.exit(await runUnder(mine, path));
}

/** Waits for the lock and takes it. */
async function takeLock({ path, server }) {
  const mine = {
    token: randomUUID(),
    pid: process.pid,
    takenAt: 0,
    folder: ROOT,
    command: describeCommand(),
    server,
  };
  const waitingSince = Date.now();
  let reportedAt = 0;
  for (;;) {
    mine.takenAt = Date.now();
    if (create(path, JSON.stringify(mine))) break;
    const lock = readLock(path);
    if (!lock) {
      // Released just now, or Windows is still deleting it.
    } else if (!holds(lock)) {
      if (clearLeftover(path, lock.raw)) {
        if (!lock.unreadable) {
          console.error(
            `Local stack: the lock was left by a process that is gone (${who(lock)}). The database may be half done; \`--fresh\` resets it.`,
          );
        }
        continue;
      }
    } else if (Date.now() - reportedAt >= REPORT_MS) {
      reportedAt = Date.now();
      console.error(
        lock.unreadable
          ? `Local stack: waiting for the lock (${path}).`
          : `Local stack: waiting. In use for ${duration(Date.now() - lock.takenAt)} by ${who(lock)}.`,
      );
    }
    await sleep(POLL_MS);
  }
  if (reportedAt > 0) {
    console.error(`Local stack: free after ${duration(Date.now() - waitingSince)}, starting.`);
  }
  return mine;
}

/** Runs this script again with the lock's token, releases the lock when it ends, and returns its exit code. */
async function runUnder(mine, path) {
  process.on('exit', () => release(path, mine.token));
  const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: 'inherit',
    env: { ...process.env, [TOKEN_VAR]: mine.token },
  });
  let stopped = false;
  const stop = (signal) => {
    if (stopped) return;
    stopped = true;
    // Ctrl+C already reached the child; the other signals came to this process alone.
    if (signal !== 'SIGINT' && process.platform !== 'win32') child.kill(signal);
    setTimeout(() => killTree(child.pid), GRACE_MS).unref();
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, stop);

  return await new Promise((done) => {
    child.on('error', (e) => {
      console.error(e.message);
      done(1);
    });
    child.on('spawn', () => {
      writeFileSync(path, JSON.stringify({ ...mine, childPid: child.pid, childAt: Date.now() }));
    });
    child.on('exit', (code) => done(stopped ? 130 : (code ?? 1)));
  });
}

function killTree(pid) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)]);
  else process.kill(pid, 'SIGKILL');
}

/** Creates the file, or returns false if it exists (or Windows is still deleting it). */
function create(path, text) {
  try {
    writeFileSync(path, text, { flag: 'wx' });
    return true;
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    if (process.platform === 'win32' && ['EPERM', 'EBUSY'].includes(e.code)) return false;
    throw e;
  }
}

/** The lock with its raw text, `{ unreadable, ageMs, raw }` for one that is half written, or null. */
export function readLock(path) {
  let raw;
  let ageMs;
  try {
    raw = readFileSync(path, 'utf8');
    ageMs = Date.now() - statSync(path).mtimeMs;
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    return { unreadable: true, ageMs: 0, raw: null };
  }
  try {
    return { ...JSON.parse(raw), raw };
  } catch {
    return { unreadable: true, ageMs, raw };
  }
}

/** Is the lock's process, or the command it was running, still there? */
function holds(lock) {
  if (lock.unreadable) return lock.ageMs < LEFTOVER_MS;
  if (isRunning(lock.pid, lock.takenAt)) return true;
  // A web server doesn't write, so one that lost its parent doesn't keep the others waiting.
  return !lock.server && !!lock.childPid && isRunning(lock.childPid, lock.childAt);
}

/** Pids known to belong to the process that took the lock, not to a later one with the same number. */
const verified = new Set();

function isRunning(pid, since) {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if (e.code !== 'EPERM') return false;
  }
  const key = `${pid}@${since}`;
  if (verified.has(key)) return true;
  // Windows reuses pids, also after a restart: a process that started later isn't the holder.
  const startedAt = processStart(pid);
  if (startedAt !== null && startedAt > since + 5_000) return false;
  verified.add(key);
  return true;
}

/** When the process started (ms since 1970), or null if the system doesn't say. */
function processStart(pid) {
  if (process.platform === 'win32') {
    const res = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `([DateTimeOffset](Get-Process -Id ${Number(pid)}).StartTime).ToUnixTimeMilliseconds()`,
      ],
      { encoding: 'utf8', windowsHide: true },
    );
    return Number(res.stdout?.trim()) || null;
  }
  const res = spawnSync('ps', ['-o', 'etimes=', '-p', String(pid)], { encoding: 'utf8' });
  const seconds = res.stdout?.trim();
  return seconds ? Date.now() - Number(seconds) * 1_000 : null;
}

/**
 * Removes a dead process's lock, if it is still the one that was read. Two waiting processes can find it at
 * the same moment, and the slower one must not remove the lock the faster one has just taken; so only the
 * one that creates the `.takeover` file may remove anything.
 */
function clearLeftover(path, raw) {
  const guard = `${path}.takeover`;
  if (!create(guard, '')) {
    try {
      if (Date.now() - statSync(guard).mtimeMs > LEFTOVER_MS) rmSync(guard, { force: true });
    } catch {
      // The other one has finished.
    }
    return false;
  }
  try {
    if (readLock(path)?.raw !== raw) return false;
    rmSync(path, { force: true });
    return true;
  } finally {
    rmSync(guard, { force: true });
  }
}

function release(path, token) {
  if (readLock(path)?.token === token) rmSync(path, { force: true });
}

const sameFolder = (folder) =>
  process.platform === 'win32' ? folder.toLowerCase() === ROOT.toLowerCase() : folder === ROOT;

const who = (lock) =>
  `\`${lock.command}\` in ${lock.folder} (pid ${lock.pid}${lock.childPid ? `, running ${lock.childPid}` : ''})`;

/** The command as shown to a waiting process, without a password in it. */
function describeCommand() {
  const args = process.argv.slice(2).join(' ');
  return `${basename(process.argv[1])} ${args}`
    .trim()
    .replace(/(--\S*(?:password|key|token|secret)\S*?)[= ]\S+/gi, '$1 ***');
}

function duration(ms) {
  const s = Math.round(ms / 1_000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}
