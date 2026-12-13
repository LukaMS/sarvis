// Runs once before the suite (after the web server is up). Creates or resets three confirmed users on the
// dev project (one of them an admin) with fresh random passwords, then signs the shell user and the admin in through
// the UI and saves both sessions, so specs start signed in (admin specs from the admin session, P5B.2).
import { chromium, type FullConfig } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

import { devAdminEnv, ensureTestUser } from '../scripts/dev-create-test-user';
import { sweepStaleFixtures } from './sweep-stale-fixtures';
import { ADMIN_STORAGE_STATE, ADMIN_USER, AUTH_USER, SHELL_USER, STORAGE_STATE } from './users';

export default async function globalSetup(config: FullConfig) {
  const { url, key } = devAdminEnv();
  await sweepStaleFixtures(
    createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }),
  );

  for (const user of [SHELL_USER, AUTH_USER, ADMIN_USER]) {
    const password = randomBytes(18).toString('base64url');
    await ensureTestUser({
      email: user.email,
      password,
      displayName: user.displayName,
      role: 'role' in user ? user.role : 'user',
    });
    // Workers inherit env set here; the passwords never touch disk.
    process.env[user.passwordEnv] = password;
  }

  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) throw new Error('baseURL is not set in playwright.config.ts');

  const browser = await chromium.launch();
  for (const [user, path] of [
    [SHELL_USER, STORAGE_STATE],
    [ADMIN_USER, ADMIN_STORAGE_STATE],
  ] as const) {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await page.goto('/auth', { waitUntil: 'networkidle' });
    await page.getByTestId('auth-email').fill(user.email);
    await page.getByTestId('auth-password').fill(process.env[user.passwordEnv] ?? '');
    await page.getByTestId('auth-submit').click();
    await page.getByTestId('screen-impact').waitFor();
    await context.storageState({ path });
    await context.close();
  }
  await browser.close();
}
