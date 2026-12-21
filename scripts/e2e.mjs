// `npm run e2e`: the Playwright suite on the local Supabase stack (P6.14, D-167). No test signs in to or
// writes to the dev project: the environment comes from scripts/local-stack-env.mjs (the stack's own demo
// keys from `supabase status`, the dev variables removed, PIPELINE_TARGET=local), the app is exported with
// the local URL and anon key, and the export is checked for the dev project's ref before any test runs.
// The repo-root .env is not read. The stack must be running with the seed loaded (`supabase start`,
// `supabase db reset --local`, `npm run seed:local`), and waits while another folder uses it
// (scripts/stack-lock.mjs); `node scripts/local-stack.mjs --fresh npm run e2e` does all of that.
//
// It exports the web app once (P5B.2), then runs the app specs with 4 workers and the admin specs with 2
// (D-137; measured in P6.14), both against the export on port 8082. The `dev` project (specs for
// routes that exist only in a dev build, e.g. /dev/gallery) runs against a Metro that Playwright starts on
// port 8083 with the same environment (never a Metro you have running on 8081). Every project runs even
// when an earlier one failed, so one flaky spec doesn't hide the other results (P5.20); the exit code is 1
// if any failed. Extra arguments go to every run; with spec files named, a project that has none of them
// passes instead of failing with "No tests found" (P5B.1).
// E2E_METRO=1 runs every project against that Metro instead of the export (to debug one spec).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DEV_PROJECT_REF } from '../pipeline/src/env.ts';
import { LocalStackError, ROOT, appEnv, localStackEnv } from './local-stack-env.mjs';
import { holdStack } from './stack-lock.mjs';

/**
 * Admin project workers. P6.14 measured the admin project on the local stack at 1, 2 and 4 workers:
 * 128 s, 75 s and 80 s (D-145 kept 1 for RPC time on dev). E2E_ADMIN_WORKERS overrides it.
 */
const ADMIN_WORKERS = process.env.E2E_ADMIN_WORKERS ?? '2';

const extra = process.argv.slice(2);
if (extra.length > 0) extra.push('--pass-with-no-tests');
const shell = process.platform === 'win32';
const allMetro = !!process.env.E2E_METRO;

// One run at a time on this computer: the stack, port 8082 and the fixture sweep are shared.
await holdStack();

let env;
try {
  env = localStackEnv();
} catch (e) {
  if (!(e instanceof LocalStackError)) throw e;
  console.error(e.message);
  process.exit(1);
}
Object.assign(env, appEnv(env));

await requireSeed(env);

if (!allMetro) {
  const dist = join(ROOT, '.e2e-dist');
  const exported = spawnSync(
    process.execPath,
    ['../node_modules/expo/bin/cli', 'export', '-p', 'web', '--output-dir', '../.e2e-dist'],
    { cwd: join(ROOT, 'app'), stdio: 'inherit', env },
  );
  if (exported.status !== 0) {
    console.error('\nweb export failed');
    process.exit(1);
  }
  checkExport(dist, env.SUPABASE_LOCAL_URL);
}

const runs = [
  { args: ['--project=mobile-web'] },
  { args: ['--project=admin', `--workers=${ADMIN_WORKERS}`] },
  { args: ['--project=dev', '--workers=2'], metro: true },
];

const failed = [];
const times = [];
for (const { args, metro } of runs) {
  const started = Date.now();
  const result = spawnSync('npx', ['playwright', 'test', ...args, ...extra], {
    stdio: 'inherit',
    shell,
    cwd: ROOT,
    env: metro ? { ...env, E2E_METRO: '1' } : env,
  });
  const project = args[0].replace('--project=', '');
  times.push(`${project} ${Math.round((Date.now() - started) / 1000)} s`);
  if (result.status !== 0) failed.push(project);
}

console.log(`\ne2e time per project: ${times.join(', ')}`);
if (failed.length > 0) {
  console.error(`e2e failed in: ${failed.join(', ')}`);
  process.exit(1);
}

/** The specs read seed rows (P6.13); an empty catalog fails them all, so say so once, up front. */
async function requireSeed(e) {
  const res = await fetch(`${e.SUPABASE_LOCAL_URL}/rest/v1/products?select=id&limit=1`, {
    headers: {
      apikey: e.SUPABASE_LOCAL_SERVICE_ROLE_KEY,
      authorization: `Bearer ${e.SUPABASE_LOCAL_SERVICE_ROLE_KEY}`,
    },
  }).catch((err) => {
    console.error(`The local stack's API didn't answer: ${err.message}`);
    process.exit(1);
  });
  const rows = res.ok ? await res.json() : [];
  if (!res.ok || rows.length === 0) {
    console.error(
      'The local stack has no catalog. Reset it and load the seed: `node scripts/local-stack.mjs --fresh`.',
    );
    process.exit(1);
  }
}

/** The export must talk to the local stack only: its URL is in the bundle, and the dev ref is not. */
function checkExport(dist, localUrl) {
  const dir = join(dist, '_expo', 'static', 'js', 'web');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.js')) : [];
  let local = false;
  for (const f of files) {
    const text = readFileSync(join(dir, f), 'utf8');
    if (text.includes(DEV_PROJECT_REF)) {
      console.error(`\nThe web export names the dev project (${f}); refusing to run the e2e.`);
      process.exit(1);
    }
    if (text.includes(localUrl)) local = true;
  }
  if (!local) {
    console.error(
      `\nThe web export doesn't hold the local stack's URL (${localUrl}); refusing to run.`,
    );
    process.exit(1);
  }
}
