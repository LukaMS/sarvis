// Runs once before the suite (after the web server is up). Refuses to go on unless the environment is the
// local stack's (P6.14): `npm run e2e` sets it. Creates or resets three confirmed users in the local
// stack's auth service (one of them an admin) with fresh random passwords, then signs the shell user and the admin in through
// the UI and saves both sessions, so specs start signed in (admin specs from the admin session, P5B.2).
import { chromium, type FullConfig } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

import { parseTarget, urlMatchesTarget } from '../pipeline/src/env';
import { localAdminEnv, ensureTestUser } from '../scripts/dev-create-test-user';
import { sweepStaleFixtures } from './sweep-stale-fixtures';
import { ADMIN_STORAGE_STATE, ADMIN_USER, AUTH_USER, SHELL_USER, STORAGE_STATE } from './users';

/**
 * The suite runs on the local stack only (P6.14, D-167): the pipeline target, the service-role client's
 * URL and the URL the app was built with must all be local, and the hosted service-role key absent.
 */
export function assertLocalStack(env: NodeJS.ProcessEnv = process.env): void {
  const refuse = (why: string) => {
    throw new Error(
      `The e2e suite runs on the local stack only: ${why}. Run it with \`npm run e2e\`.`,
    );
  };
  let target: string;
  try {
    target = parseTarget(env);
  } catch {
    target = '(unset)';
  }
  if (target !== 'local') refuse(`PIPELINE_TARGET is ${target === 'dev' ? 'dev' : 'not local'}`);
  if (!urlMatchesTarget('local', env.SUPABASE_LOCAL_URL ?? '')) {
    refuse('SUPABASE_LOCAL_URL is not the local stack');
  }
  if (env.EXPO_PUBLIC_SUPABASE_URL !== env.SUPABASE_LOCAL_URL) {
    refuse("the app is not built with the local stack's URL");
  }
  if (env.SUPABASE_SERVICE_ROLE_KEY)
    refuse("the hosted project's service-role key is in the environment");
}

export default async function globalSetup(config: FullConfig) {
  assertLocalStack();
  const { url, key } = localAdminEnv();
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
