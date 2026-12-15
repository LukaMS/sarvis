// `node scripts/local-stack.mjs <command> [args...]`: runs a command against the local Supabase stack
// (P6.12, D-165). It reads the stack's URL and keys from `supabase status`, and runs the command with
// PIPELINE_TARGET=local, SUPABASE_LOCAL_URL, SUPABASE_LOCAL_ANON_KEY and SUPABASE_LOCAL_SERVICE_ROLE_KEY
// set, and the dev project's variables removed, so nothing it starts can reach the dev project. The
// checks that write (check:writers, check:raw, check:admin-decisions, check:off-lookup, the pipeline
// e2e) run through it; their commands don't load the repo-root .env.
//
// The stack must be running (`supabase start`). A PIPELINE_TARGET other than `local` in the calling
// environment is refused, not overridden. Exits with the command's exit code. Prints no key.
//
//   node scripts/local-stack.mjs npm run pipeline -- run fixture --sample 5
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: node scripts/local-stack.mjs <command> [args...]');
  process.exit(1);
}

const asked = process.env.PIPELINE_TARGET?.trim();
if (asked && asked !== 'local') {
  console.error(
    `Refusing to run: this command runs only on the local stack, and PIPELINE_TARGET=${asked === 'dev' ? 'dev' : '(not local)'} is set.`,
  );
  process.exit(1);
}

const shell = process.platform === 'win32';
const status = spawnSync('supabase', ['status', '-o', 'json'], {
  cwd: root,
  encoding: 'utf8',
  shell,
});
let stack;
try {
  stack = status.status === 0 ? JSON.parse(status.stdout) : undefined;
} catch {
  stack = undefined;
}
if (!stack?.API_URL || !stack.ANON_KEY || !stack.SERVICE_ROLE_KEY) {
  console.error(
    'The local Supabase stack is not running. Start Docker, then `supabase start` (and `supabase db reset --local` for a clean database).',
  );
  process.exit(1);
}

// The dev project's variables never reach the command (P6.15 renames them).
const env = { ...process.env };
for (const name of [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_DEV_SERVICE_ROLE_KEY',
]) {
  delete env[name];
}
Object.assign(env, {
  PIPELINE_TARGET: 'local',
  SUPABASE_LOCAL_URL: stack.API_URL,
  SUPABASE_LOCAL_ANON_KEY: stack.ANON_KEY,
  SUPABASE_LOCAL_SERVICE_ROLE_KEY: stack.SERVICE_ROLE_KEY,
});

const result =
  command === 'node'
    ? spawnSync(process.execPath, args, { stdio: 'inherit', env })
    : spawnSync(command, args, { stdio: 'inherit', env, shell });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
