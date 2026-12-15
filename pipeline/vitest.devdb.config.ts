// Read-only database checks (*.devdb.ts): check:gtin, check:taxonomy, check:units, check:off-delta,
// check:takeover. Not part of `npm test`. They read the PIPELINE_TARGET's project (`dev`: the
// taxonomy, units and takeover checks need the real catalog). Run one with its npm script, e.g.
// `npm run check:gtin`. The checks that write are in vitest.local.config.ts (P6.12).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.devdb.ts'],
    setupFiles: ['./src/db/devdb-setup.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
