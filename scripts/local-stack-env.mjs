// The environment for a command that runs on the local Supabase stack (P6.12, D-165), shared by
// scripts/local-stack.mjs (the pipeline's write checks) and scripts/e2e.mjs (the Playwright suite, P6.14).
// It reads the stack's URL and keys from `supabase status` (the stack's own demo keys, not secrets),
// removes the dev project's variables, and sets PIPELINE_TARGET=local with the SUPABASE_LOCAL_* trio.
// Prints no key.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const ROOT = join(import.meta.dirname, '..');

/** The hosted project's variables. None of them reaches a command run on the local stack. */
export const DEV_VARS = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
];

/** The stack's name, from supabase/config.toml: the same in every work folder. */
export function projectId() {
  const config = readFileSync(join(ROOT, 'supabase', 'config.toml'), 'utf8');
  const match = /^project_id\s*=\s*"([^"]+)"/m.exec(config);
  if (!match) throw new Error('No project_id in supabase/config.toml');
  return match[1];
}

/** Dev's Postgres image, as in .github/workflows/ci.yml. */
const POSTGRES_VERSION = '17.11.0.003';

/**
 * The CLI reads its image versions from supabase/.temp/, which is gitignored: a new work folder has none,
 * and `db reset` there would rebuild the database on the CLI's default image. Copies the main folder's.
 */
export function pinStackVersions() {
  const dir = join(ROOT, 'supabase', '.temp');
  mkdirSync(dir, { recursive: true });
  const git = spawnSync('git', ['rev-parse', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' });
  const main = git.status === 0 ? dirname(resolve(ROOT, git.stdout.trim())) : ROOT;
  for (const name of ['postgres', 'gotrue', 'rest', 'storage']) {
    const file = join(dir, `${name}-version`);
    const from = join(main, 'supabase', '.temp', `${name}-version`);
    if (existsSync(file)) continue;
    if (existsSync(from)) copyFileSync(from, file);
    else if (name === 'postgres') writeFileSync(file, POSTGRES_VERSION);
  }
}

/** Thrown with a message meant for the person running the command; the caller prints it and exits 1. */
export class LocalStackError extends Error {}

/** `supabase status` of the running stack: `{ API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL, ... }`. */
export function readLocalStack() {
  const status = spawnSync('supabase', ['status', '-o', 'json'], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  let stack;
  try {
    stack = status.status === 0 ? JSON.parse(status.stdout) : undefined;
  } catch {
    stack = undefined;
  }
  if (!stack?.API_URL || !stack.ANON_KEY || !stack.SERVICE_ROLE_KEY) {
    throw new LocalStackError(
      'The local Supabase stack is not running. Start Docker, then `node scripts/local-stack.mjs --fresh`, which starts it with a clean database and the seed.',
    );
  }
  return stack;
}

/**
 * `base` (normally process.env) with the dev variables removed and the local ones set. A
 * PIPELINE_TARGET other than `local` in `base` is refused, not overridden.
 */
export function localStackEnv(base = process.env, stack = readLocalStack()) {
  const asked = base.PIPELINE_TARGET?.trim();
  if (asked && asked !== 'local') {
    throw new LocalStackError(
      `Refusing to run: this command runs only on the local stack, and PIPELINE_TARGET=${asked === 'dev' ? 'dev' : '(not local)'} is set.`,
    );
  }
  const env = { ...base };
  for (const name of DEV_VARS) delete env[name];
  Object.assign(env, {
    PIPELINE_TARGET: 'local',
    SUPABASE_LOCAL_URL: stack.API_URL,
    SUPABASE_LOCAL_ANON_KEY: stack.ANON_KEY,
    SUPABASE_LOCAL_SERVICE_ROLE_KEY: stack.SERVICE_ROLE_KEY,
  });
  return env;
}

/** The app reads its project from these two (Expo inlines them into the bundle): the local stack's. */
export const appEnv = (env) => ({
  EXPO_PUBLIC_SUPABASE_URL: env.SUPABASE_LOCAL_URL,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: env.SUPABASE_LOCAL_ANON_KEY,
  EXPO_NO_TELEMETRY: '1',
});
