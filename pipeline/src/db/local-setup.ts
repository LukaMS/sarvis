// Runs before every check that writes (vitest.local.config.ts: check:writers,
// check:admin-decisions, check:off-lookup and the pipeline e2e). They write fixture rows, so they
// run on the local stack only (P6.12, D-165): any other PIPELINE_TARGET is refused before a test
// starts. Run them through `node ../scripts/local-stack.mjs` (their npm scripts do), which sets the
// local stack's variables and removes the dev project's.
import { loadEnv, requireTarget } from '../env.ts';
import { ConfigurationError } from '../errors.ts';

const env = loadEnv();
requireTarget(env, 'local', 'This check writes, so it');
if (!env.anonKey) {
  throw new ConfigurationError(
    'SUPABASE_LOCAL_ANON_KEY is not set. Run the check through scripts/local-stack.mjs.',
  );
}
