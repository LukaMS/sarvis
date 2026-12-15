// Runs before every read-only database check (vitest.devdb.config.ts: check:gtin, check:taxonomy,
// check:units, check:off-delta, check:takeover). They read the PIPELINE_TARGET's project, which is
// `dev` for the ones that need the real catalog. A check that can't reach it must fail, not skip
// and exit 0: a green `check:*` has to mean the check ran (P5B.13). The checks that write run on
// the local stack only (local-setup.ts, P6.12).
import { loadEnv } from '../env.ts';
import { ConfigurationError } from '../errors.ts';

const env = loadEnv();
if (!env.anonKey) {
  throw new ConfigurationError(
    'Database checks need the target’s anon key (EXPO_PUBLIC_SUPABASE_ANON_KEY for dev). Copy .env.example to .env and fill it in.',
  );
}
