// Runs before every dev-database check (vitest.devdb.config.ts). A check that can't reach the dev
// project must fail, not skip and exit 0: a green `check:*` has to mean the check ran (P5B.13).
const missing = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_DEV_SERVICE_ROLE_KEY',
].filter((name) => !process.env[name]);

if (missing.length > 0) {
  throw new Error(
    `Dev-database checks need ${missing.join(', ')} (copy .env.example to .env and fill it in).`,
  );
}
