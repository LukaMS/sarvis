// `node scripts/local-stack.mjs [--fresh] <command> [args...]`: runs a command against the local Supabase
// stack (P6.12, D-165). It reads the stack's URL and keys from `supabase status`, and runs the command with
// PIPELINE_TARGET=local, SUPABASE_LOCAL_URL, SUPABASE_LOCAL_ANON_KEY and SUPABASE_LOCAL_SERVICE_ROLE_KEY
// set, and the dev project's variables removed, so nothing it starts can reach the dev project. The
// checks that write (check:writers, check:raw, check:admin-decisions, check:off-lookup, the pipeline
// e2e) run through it; their commands don't load the repo-root .env. The environment comes from
// scripts/local-stack-env.mjs, which the Playwright e2e uses too (P6.14).
//
// Every run holds the computer-wide lock on the stack (P7.32, scripts/stack-lock.mjs) and waits while
// another folder has it.
//
//   --fresh        First `supabase db reset --local` with this folder's migrations, then the seed, under
//                  the same hold of the lock. Another folder may have left another schema. Starts a new stack
//                  if none is running. The command may be left out.
//   --web [port]   Instead of a command: this folder's own web app (Metro) on the local stack, on the first
//                  free port from 8084 to 8086 (8081 is `npm run web`, 8082 and 8083 are the e2e's). It holds
//                  the lock until it is stopped, and other commands from this folder join it.
//
// Without --fresh the stack must be running. A PIPELINE_TARGET other than `local` in the calling
// environment is refused, not overridden. Exits with the command's exit code. Prints no key.
//
//   node scripts/local-stack.mjs npm run pipeline -- run fixture --sample 5
//   node scripts/local-stack.mjs --fresh npm run test:sql
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';

import {
  LocalStackError,
  ROOT,
  appEnv,
  localStackEnv,
  pinStackVersions,
  readLocalStack,
} from './local-stack-env.mjs';
import { holdStack } from './stack-lock.mjs';

/** In supabase/config.toml's redirect list, so links in auth emails work on them too. */
const WEB_PORTS = [8084, 8085, 8086];

const argv = process.argv.slice(2);
let fresh = false;
let web = false;
let port;
while (argv[0]?.startsWith('--')) {
  const flag = argv.shift();
  if (flag === '--fresh') fresh = true;
  else if (flag === '--web') {
    web = true;
    if (/^\d+$/.test(argv[0] ?? '')) port = Number(argv.shift());
  } else usage(`Unknown option ${flag}`);
}
const [command, ...args] = argv;
if (web && command) usage('--web takes no command');
if (!web && !fresh && !command) usage();

await holdStack({ server: web });

try {
  // Refuses a PIPELINE_TARGET that isn't local before anything is reset.
  if (fresh) reset();
  const env = localStackEnv();
  if (fresh) must('npm', ['run', 'seed:local'], env);
  if (web) await serve(env);
  else if (command) process.exit(run(command, args, { env }));
} catch (e) {
  if (!(e instanceof LocalStackError)) throw e;
  console.error(e.message);
  process.exit(1);
}

/** The database rebuilt from this folder's migrations. */
function reset() {
  localStackEnv(process.env, {});
  pinStackVersions();
  let running = true;
  try {
    readLocalStack();
  } catch (e) {
    if (!(e instanceof LocalStackError)) throw e;
    running = false;
  }
  if (running) {
    must('supabase', ['db', 'reset', '--local']);
    return;
  }
  // Stopped, or half built by a reset that was killed, which `supabase start` alone refuses. Removes what
  // is left of this stack only (config.toml's project_id); a new one replays the migrations as it starts.
  console.log('The local stack is not running, or not completely; starting a new one.');
  run('supabase', ['stop', '--no-backup'], { cwd: ROOT });
  must('supabase', ['start']);
}

/** The app on this folder's code, as Playwright starts it for the e2e: without the repo-root .env. */
async function serve(env) {
  const chosen = port ?? (await firstFree(WEB_PORTS));
  if (!chosen) throw new LocalStackError(`Ports ${WEB_PORTS.join(', ')} are all in use.`);
  console.log(`Web app on the local stack: http://localhost:${chosen} (stop it when you are done)`);
  const cli = ['../node_modules/expo/bin/cli', 'start', '--web', '--port', String(chosen)];
  process.exit(
    run('node', cli, { cwd: join(ROOT, 'app'), env: { ...env, ...appEnv(env), BROWSER: 'none' } }),
  );
}

async function firstFree(ports) {
  for (const candidate of ports) {
    const free = await new Promise((done) => {
      const probe = createServer();
      probe.once('error', () => done(false));
      probe.listen(candidate, () => probe.close(() => done(true)));
    });
    if (free) return candidate;
  }
  return undefined;
}

function run(cmd, cmdArgs, options = {}) {
  const result =
    cmd === 'node'
      ? spawnSync(process.execPath, cmdArgs, { stdio: 'inherit', ...options })
      : spawnSync(cmd, cmdArgs, {
          stdio: 'inherit',
          shell: process.platform === 'win32',
          ...options,
        });
  if (result.error) console.error(result.error.message);
  return result.status ?? 1;
}

/** A step of --fresh: the command isn't run on a half-built database. */
function must(cmd, cmdArgs, env = process.env) {
  const status = run(cmd, cmdArgs, { cwd: ROOT, env });
  if (status !== 0) {
    throw new LocalStackError(`\`${cmd} ${cmdArgs.join(' ')}\` failed; nothing else was run.`);
  }
}

function usage(problem) {
  if (problem) console.error(problem);
  console.error(
    'Usage: node scripts/local-stack.mjs [--fresh] <command> [args...]\n' +
      '       node scripts/local-stack.mjs --fresh\n' +
      '       node scripts/local-stack.mjs [--fresh] --web [port]',
  );
  process.exit(1);
}
