// `node scripts/local-stack.mjs <command> [args...]`: runs a command against the local Supabase stack
// (P6.12, D-165). It reads the stack's URL and keys from `supabase status`, and runs the command with
// PIPELINE_TARGET=local, SUPABASE_LOCAL_URL, SUPABASE_LOCAL_ANON_KEY and SUPABASE_LOCAL_SERVICE_ROLE_KEY
// set, and the dev project's variables removed, so nothing it starts can reach the dev project. The
// checks that write (check:writers, check:raw, check:admin-decisions, check:off-lookup, the pipeline
// e2e) run through it; their commands don't load the repo-root .env. The environment comes from
// scripts/local-stack-env.mjs, which the Playwright e2e uses too (P6.14).
//
// The stack must be running (`supabase start`). A PIPELINE_TARGET other than `local` in the calling
// environment is refused, not overridden. Exits with the command's exit code. Prints no key.
//
//   node scripts/local-stack.mjs npm run pipeline -- run fixture --sample 5
import { spawnSync } from 'node:child_process';

import { LocalStackError, localStackEnv } from './local-stack-env.mjs';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: node scripts/local-stack.mjs <command> [args...]');
  process.exit(1);
}

let env;
try {
  env = localStackEnv();
} catch (e) {
  if (!(e instanceof LocalStackError)) throw e;
  console.error(e.message);
  process.exit(1);
}

const shell = process.platform === 'win32';
const result =
  command === 'node'
    ? spawnSync(process.execPath, args, { stdio: 'inherit', env })
    : spawnSync(command, args, { stdio: 'inherit', env, shell });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
