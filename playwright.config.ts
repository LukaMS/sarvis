// Web e2e tests on the local Supabase stack (P6.14, D-167). Run them with `npm run e2e` (scripts/e2e.mjs),
// which sets the local stack's environment and exports the web app; this file reads no .env, and global
// setup refuses an environment that isn't the local stack's.
import { defineConfig, devices } from '@playwright/test';

import { STORAGE_STATE } from './e2e/users';

// `npm run e2e` exports the web app once and serves it on its own port (P5B.2): pages load in about a
// second, not the 3 to 12 s of Metro's 7 MB dev bundle. E2E_METRO=1 runs against Metro instead, for
// debugging one spec and for the `dev` project, whose routes (/dev/gallery) exist only when __DEV__ is
// true. That Metro is started here on 8083 with the local stack's environment, never reused: a Metro on
// 8081 started with `npm run web` reads the repo-root .env, which points at the dev project.
const METRO = !!process.env.E2E_METRO;
const PORT = METRO ? 8083 : 8082;
const BASE_URL = `http://localhost:${PORT}`;

const DEV_SPECS = /gallery\.spec\.ts/;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // The dev server renders each page on one Node thread. At the default 8 workers, page loads queue for
  // ~5 s each and the multi-reload auth specs hit the 30 s timeout; 4 is faster overall and stable.
  workers: 4,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: BASE_URL,
    storageState: STORAGE_STATE,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      // Specs for routes that exist only in a dev build. `npm run e2e` runs them against Metro.
      name: 'dev',
      testMatch: DEV_SPECS,
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
    {
      // Baseline screenshots in docs/baseline/ are 390 × 844.
      name: 'mobile-web',
      testIgnore: [/admin-.*\.spec\.ts/, DEV_SPECS],
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
    {
      // The admin specs run after the app specs, with 2 workers (`npm run e2e`, P5.18, D-137). On the dev
      // database their RPCs needed one file at a time; on the local stack P6.14 measured 1, 2 and 4
      // workers and kept 2. Each sets its own 1280 x 800.
      name: 'admin',
      testMatch: /admin-.*\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: METRO
    ? {
        // Not `npm run web`: that loads the repo-root .env.
        command: `node ../node_modules/expo/bin/cli start --web --port ${PORT}`,
        cwd: 'app',
        url: BASE_URL,
        reuseExistingServer: false,
        timeout: 180_000,
        env: { BROWSER: 'none' },
      }
    : {
        // The export that scripts/e2e.mjs just built, with Expo Router's dynamic-route fallback.
        command: `node scripts/e2e-static-server.mjs .e2e-dist ${PORT}`,
        url: BASE_URL,
        reuseExistingServer: false,
        timeout: 30_000,
      },
});
