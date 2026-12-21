// The lock on the local stack (P7.32, scripts/stack-lock.mjs), with real processes and lock files of its
// own: no test here takes the computer's real lock or needs the stack.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const MODULE = new URL('../../scripts/stack-lock.mjs', import.meta.url).href;
/** Far above any pid the system hands out. */
const DEAD_PID = 2 ** 30;

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A lock of the test's own, and a script that holds it: user.mjs <name> <ms> <exit code> [nested]. */
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'stack-lock-test-'));
  dirs.push(dir);
  const lock = join(dir, 'stack.lock');
  const log = join(dir, 'log');
  const script = join(dir, 'user.mjs');
  writeFileSync(log, '');
  writeFileSync(
    script,
    `import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { holdStack } from ${JSON.stringify(MODULE)};
const [name, ms, code, nested] = process.argv.slice(2);
await holdStack({ path: ${JSON.stringify(lock)} });
const log = (text) => appendFileSync(${JSON.stringify(log)}, text + '\\n');
log('start ' + name);
if (nested) spawnSync(process.execPath, [process.argv[1], 'nested', '0', '0'], { stdio: 'inherit' });
await new Promise((done) => setTimeout(done, Number(ms)));
log('end ' + name);
process.exit(Number(code));
`,
  );

  const use = (...args: string[]) =>
    new Promise<{ code: number | null; stderr: string }>((done) => {
      const child = spawn(process.execPath, [script, ...args], {
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', (chunk) => (stderr += chunk));
      child.on('close', (code) => done({ code, stderr }));
    });
  const lines = () => readFileSync(log, 'utf8').trim().split('\n');
  return { lock, use, lines };
}

/** Every start is followed by its own end: nobody ran while somebody else did. */
function expectOneAtATime(seen: string[], names: string[]) {
  expect(seen).toHaveLength(names.length * 2);
  for (let i = 0; i < seen.length; i += 2) {
    expect(seen[i + 1]).toBe(seen[i]!.replace('start', 'end'));
  }
  expect(seen.filter((l) => l.startsWith('start')).sort()).toEqual(
    names.map((n) => `start ${n}`).sort(),
  );
}

describe.concurrent('holdStack', { timeout: 30_000 }, () => {
  it('runs one at a time, passes the exit code on and removes the lock', async () => {
    const { lock, use, lines } = setup();
    const results = await Promise.all([use('a', '1500', '0'), use('b', '1500', '3')]);
    expect(results.map((r) => r.code)).toEqual([0, 3]);
    expectOneAtATime(lines(), ['a', 'b']);
    expect(results.map((r) => r.stderr).join('')).toMatch(
      /waiting\. In use for \d+ s by `user\.mjs/,
    );
    expect(existsSync(lock)).toBe(false);
  });

  it("doesn't make a command wait for the one that started it", async () => {
    const { use, lines } = setup();
    const { code, stderr } = await use('outer', '0', '0', 'nested');
    expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
    expect(lines()).toEqual(['start outer', 'start nested', 'end nested', 'end outer']);
  });

  it("takes over a dead process's lock, one at a time when several wait for it", async () => {
    const { lock, use, lines } = setup();
    writeFileSync(
      lock,
      JSON.stringify({
        token: 'x',
        pid: DEAD_PID,
        takenAt: Date.now(),
        folder: '/x',
        command: 'gone',
      }),
    );
    const results = await Promise.all(['a', 'b', 'c'].map((name) => use(name, '300', '0')));
    expect(results.map((r) => r.code)).toEqual([0, 0, 0]);
    expect(results.map((r) => r.stderr).join('')).toContain('left by a process that is gone');
    expectOneAtATime(lines(), ['a', 'b', 'c']);
    expect(existsSync(lock)).toBe(false);
  });

  it('waits for the command of a dead process, then takes over', async () => {
    const { lock, use } = setup();
    const orphan = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 3000)'], {
      stdio: 'ignore',
    });
    const now = Date.now();
    let orphanEnded = 0;
    orphan.on('exit', () => (orphanEnded = Date.now()));
    writeFileSync(
      lock,
      JSON.stringify({
        token: 'x',
        pid: DEAD_PID,
        takenAt: now,
        folder: '/x',
        command: 'gone',
        childPid: orphan.pid,
        childAt: now,
      }),
    );
    expect((await use('a', '0', '0')).code).toBe(0);
    expect(orphanEnded).toBeGreaterThan(0);
  });

  it("isn't fooled by a later process with the holder's pid", async () => {
    const { lock, use } = setup();
    // This test's own pid is alive, but it started long after the lock was taken.
    writeFileSync(
      lock,
      JSON.stringify({ token: 'x', pid: process.pid, takenAt: 1, folder: '/x', command: 'gone' }),
    );
    expect((await use('a', '0', '0')).code).toBe(0);
  });

  it('clears a half-written lock once it is old', async () => {
    const { lock, use } = setup();
    writeFileSync(lock, '{"tok');
    const old = new Date(Date.now() - 60_000);
    utimesSync(lock, old, old);
    expect((await use('a', '0', '0')).code).toBe(0);
    expect(existsSync(lock)).toBe(false);
  });
});
