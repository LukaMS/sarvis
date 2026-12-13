// Web e2e tests against Expo web. `npm run e2e` starts the dev server unless one is already running.
import { defineConfig, devices } from '@playwright/test';

import { STORAGE_STATE } from './e2e/users';

// The repo-root .env holds the dev Supabase URL and the service-role key global setup needs.
try {
  process.loadEnvFile('.env');
} catch {
  // No .env: global setup fails with a message naming the missing variables.
}

// `npm run e2e` exports the web app once and serves it on its own port (P5B.2): pages load in about a
// second, not the 3 to 12 s of Metro's 7 MB dev bundle, and a running Metro on 8081 is left alone.
// E2E_METRO=1 runs against Metro instead, for debugging one spec and for the `dev` project, whose
// routes (/dev/gallery) exist only when __DEV__ is true.
const METRO = !!process.env.E2E_METRO;
const PORT = METRO ? 8081 : 8082;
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
      // The admin specs run one file at a time, after the app specs (`npm run e2e`, P5.18, D-137). Their RPCs
      // (review queue, quality stats) are heavy, and beside each other or the app specs' search and matcher
      // calls the small dev database pushed some past its 8 s statement timeout. Each sets its own 1280 x 800.
      name: 'admin',
      testMatch: /admin-.*\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: METRO
    ? {
        command: 'npm run web',
        url: BASE_URL,
        reuseExistingServer: !process.env.CI,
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
