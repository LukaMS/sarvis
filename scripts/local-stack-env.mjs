// The environment for a command that runs on the local Supabase stack (P6.12, D-165), shared by
// scripts/local-stack.mjs (the pipeline's write checks) and scripts/e2e.mjs (the Playwright suite, P6.14).
// It reads the stack's URL and keys from `supabase status` (the stack's own demo keys, not secrets),
// removes the dev project's variables, and sets PIPELINE_TARGET=local with the SUPABASE_LOCAL_* trio.
// Prints no key.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

export const ROOT = join(import.meta.dirname, '..');

/** The dev project's variables. None of them reaches a command run on the local stack (P6.15 renames them). */
export const DEV_VARS = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_DEV_SERVICE_ROLE_KEY',
];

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
      'The local Supabase stack is not running. Start Docker, then `supabase start` (and `supabase db reset --local` for a clean database).',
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
