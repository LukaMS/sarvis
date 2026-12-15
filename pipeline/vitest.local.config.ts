// Checks that write (*.localdb.ts and test/e2e): check:writers, check:admin-decisions,
// check:off-lookup and the pipeline e2e. Not part of `npm test`. They run on the local Supabase
// stack only (P6.12, D-165), through scripts/local-stack.mjs, which their npm scripts call:
// `supabase start`, then e.g. `npm run check:writers --workspace @sarvis/pipeline`.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.localdb.ts', 'test/e2e/**/*.test.ts'],
    setupFiles: ['./src/db/local-setup.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
