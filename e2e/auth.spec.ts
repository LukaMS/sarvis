import { expect, test, type Page } from '@playwright/test';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { ensureTestUser } from '../scripts/dev-create-test-user';
import {
  DEFAULT_REDIRECT,
  generateRecoveryLink,
  recoverySessionJson,
} from '../scripts/dev-recovery-link';
import { collectConsoleErrors, signIn, tap } from './helpers';
import { AUTH_USER, LINK_USER, RESET_USER, passwordFor } from './users';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
/** supabase-js's storage key for the session (app/src/lib/supabase.ts AUTH_STORAGE_KEY). */
const SESSION_KEY = `sb-${SUPABASE_URL ? new URL(SUPABASE_URL).hostname.split('.')[0] : ''}-auth-token`;

const EXPIRED_COPY =
  'That link has expired. Email links work once and expire soon after they are sent. Request a new one below.';

// Start signed out, unlike the other specs.
test.use({ storageState: { cookies: [], origins: [] } });

// Signed out, one page load per test (P5.20): as one ten-load test it passed alone in ~47 s but ran past
// its 90 s budget under the full suite, where each load of the dev server takes several seconds.
test('signed out, Impact opens with a sign-in prompt', async ({ page }) => {
  const consoleErrors = collectConsoleErrors(page);
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('screen-impact')).toBeVisible();
  await expect(page.getByTestId('screen-impact-sign-in')).toBeVisible();
  await expect(page.getByTestId('screen-impact-profile')).toHaveCount(0);
  expect(consoleErrors).toEqual([]);
});

const SIGNED_OUT_OPEN: [string, string][] = [
  ['/product/53a91862-d3ed-4162-ac36-719e606ddc41', 'screen-product'],
  ['/company/kellanova', 'screen-company'],
  ['/about', 'screen-about'],
  ['/help', 'screen-help'],
  ['/privacy', 'screen-privacy'],
];
for (const [path, id] of SIGNED_OUT_OPEN) {
  test(`signed out, ${path} opens`, async ({ page }) => {
    const consoleErrors = collectConsoleErrors(page);
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.getByTestId(id), path).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });
}

for (const path of ['/settings', '/profile', '/admin', '/receipt/sample']) {
  test(`signed out, ${path} lands on /auth`, async ({ page }) => {
    const consoleErrors = collectConsoleErrors(page);
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-auth'), path).toBeVisible();
    await expect(page).toHaveURL(/\/auth$/);
    await expect(page.getByTestId('auth-title')).toHaveText('Sarvis');
    await expect(page.getByTestId('auth-subtitle')).toHaveText('Welcome back');
    expect(consoleErrors).toEqual([]);
  });
}

test('signed out, History asks to sign in, and signing in returns to it', async ({ page }) => {
  test.slow();
  const consoleErrors = collectConsoleErrors(page);

  await page.goto('/', { waitUntil: 'networkidle' });
  await tap(page.getByTestId('tab-history'));
  await expect(page.getByTestId('history-sign-in-prompt')).toBeVisible();
  await tap(page.getByTestId('history-sign-in'));
  await expect(page.getByTestId('screen-auth')).toBeVisible();
  await page.getByTestId('auth-email').fill(AUTH_USER.email);
  await page.getByTestId('auth-password').fill(passwordFor(AUTH_USER));
  await tap(page.getByTestId('auth-submit'));
  await expect(page.getByTestId('screen-history')).toBeVisible();
  await expect(page.getByTestId('history-sign-in-prompt')).toHaveCount(0);

  expect(consoleErrors).toEqual([]);
});

test('a wrong password shows the mapped error', async ({ page }) => {
  // The browser logs the 400 from the token endpoint; that's the expected failure, not an app error.
  const consoleErrors = collectConsoleErrors(page);

  await signIn(page, AUTH_USER.email, 'definitely-not-the-password');
  await expect(page.getByTestId('auth-error')).toHaveText(
    "Incorrect email or password. Double-check both and try again. If you've forgotten your password, use the reset link.",
  );
  await expect(page.getByTestId('screen-auth')).toBeVisible();

  expect(consoleErrors.filter((e) => !e.includes('status of 400'))).toEqual([]);
});

test('a valid sign-in lands on Impact, survives a reload, and sign-out returns to /auth', async ({
  page,
}) => {
  test.slow(); // Four full page loads; under a full parallel run they can pass 30 s.
  const consoleErrors = collectConsoleErrors(page);

  await signIn(page, AUTH_USER.email, passwordFor(AUTH_USER));
  await expect(page.getByTestId('screen-impact')).toBeVisible();
  await expect(page).not.toHaveURL(/\/auth$/);

  // The session is persisted, so a reload stays signed in.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('screen-impact')).toBeVisible();

  // Signed in, /auth sends you back to the tabs.
  await page.goto('/auth', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('screen-impact')).toBeVisible();

  await tap(page.getByTestId('screen-impact-profile'));
  await expect(page.getByTestId('profile-email')).toHaveText(AUTH_USER.email);
  await tap(page.getByTestId('profile-sign-out'));
  // Signed out, the user is a guest on Impact with a Sign in button.
  await expect(page.getByTestId('screen-impact-sign-in')).toBeVisible();

  // Signed out for good: a reload stays a guest.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('screen-impact-sign-in')).toBeVisible();

  expect(consoleErrors).toEqual([]);
});

test('the sign-up form validates its fields', async ({ page }) => {
  const consoleErrors = collectConsoleErrors(page);

  await page.goto('/auth', { waitUntil: 'networkidle' });
  await tap(page.getByTestId('auth-toggle-mode'));
  await expect(page.getByTestId('auth-subtitle')).toHaveText('Create your account');
  await expect(page.getByTestId('auth-name')).toBeVisible();
  await expect(page.getByTestId('auth-hint')).toHaveText('At least 8 characters.');
  await expect(page.getByTestId('auth-submit')).toHaveText('Create Account');
  await expect(page.getByTestId('auth-forgot')).toHaveCount(0);

  const error = page.getByTestId('auth-error');

  await tap(page.getByTestId('auth-submit'));
  await expect(error).toHaveText('Enter your email address.');

  await page.getByTestId('auth-email').fill('not-an-email');
  await expect(error).toHaveCount(0); // Editing clears the stale error.
  await tap(page.getByTestId('auth-submit'));
  await expect(error).toHaveText(
    "That email doesn't look right. Use a full address like you@example.com.",
  );

  await page.getByTestId('auth-email').fill('new-user@example.com');
  await tap(page.getByTestId('auth-submit'));
  await expect(error).toHaveText('Enter your password.');

  await page.getByTestId('auth-password').fill('short');
  await tap(page.getByTestId('auth-submit'));
  await expect(error).toHaveText('Your password needs at least 8 characters.');

  // Switching back to sign-in clears the error and hides the sign-up fields.
  await tap(page.getByTestId('auth-toggle-mode'));
  await expect(error).toHaveCount(0);
  await expect(page.getByTestId('auth-name')).toHaveCount(0);
  await expect(page.getByTestId('auth-subtitle')).toHaveText('Welcome back');

  expect(consoleErrors).toEqual([]);
});

interface ResetRequest {
  /** The PKCE challenge the app sent: only the verifier it stored on this browser matches it. */
  challenge: string;
  /** Where the auth server would send the browser back. */
  redirectTo: string;
}

/**
 * Asks for a reset from /auth (P1.18, D-028). The app stores its PKCE verifier as it would for real;
 * only the email is stubbed, so no mail is sent. The dev project can't send a PKCE link any other way:
 * the admin API only makes implicit-flow links.
 */
async function requestReset(page: Page, email: string): Promise<ResetRequest> {
  let request: ResetRequest | null = null;
  await page.route('**/auth/v1/recover**', async (route) => {
    const body = route.request().postDataJSON() as { code_challenge?: string };
    request = {
      challenge: body.code_challenge ?? '',
      redirectTo: new URL(route.request().url()).searchParams.get('redirect_to') ?? '',
    };
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/auth', { waitUntil: 'networkidle' });
  await page.getByTestId('auth-email').fill(email);
  await tap(page.getByTestId('auth-forgot'));
  await expect(page.getByTestId('auth-info')).toContainText('Password reset link sent');
  await page.unroute('**/auth/v1/recover**');
  expect(request).not.toBeNull();
  const sent = request as unknown as ResetRequest;
  expect(sent.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return sent;
}

/**
 * Stands in for the auth server's code exchange: answers with a real session for `email` only when the
 * code matches and the verifier hashes to the challenge, as the server does. Returns the email link's
 * landing URL.
 */
async function serveCodeExchange(page: Page, reset: ResetRequest, email: string): Promise<string> {
  const code = randomUUID();
  const session = await recoverySessionJson(email);
  await page.route(
    (url) =>
      url.pathname.endsWith('/auth/v1/token') && url.searchParams.get('grant_type') === 'pkce',
    async (route) => {
      const { auth_code, code_verifier } = route.request().postDataJSON() as {
        auth_code: string;
        code_verifier: string;
      };
      const matches =
        auth_code === code &&
        createHash('sha256').update(code_verifier).digest('base64url') === reset.challenge;
      await route.fulfill(
        matches
          ? { status: 200, contentType: 'application/json', body: session }
          : {
              status: 400,
              contentType: 'application/json',
              body: JSON.stringify({ code: 400, error_code: 'bad_code_verifier', msg: 'mismatch' }),
            },
      );
    },
  );
  return `${reset.redirectTo}${reset.redirectTo.includes('?') ? '&' : '?'}code=${code}`;
}

/** A real recovery link that sends the browser back to the server under test (8082 or Metro's 8081). */
function recoveryLink(email: string): Promise<string> {
  const base = test.info().project.use.baseURL;
  return generateRecoveryLink(email, base ? `${base}/` : DEFAULT_REDIRECT);
}

/** Collects `window.alert` texts and accepts them. */
function collectAlerts(page: Page): string[] {
  const alerts: string[] = [];
  page.on('dialog', async (dialog) => {
    alerts.push(dialog.message());
    await dialog.accept();
  });
  return alerts;
}

test.describe('password reset', () => {
  // These tests share RESET_USER, and each issues it a recovery token, so they run one after another.
  test.describe.configure({ mode: 'serial' });

  test('a reset link opens Set a new password; the new password works and the old one does not', async ({
    page,
  }) => {
    test.slow(); // Several full page loads through the single-threaded dev server.
    const consoleErrors = collectConsoleErrors(page);
    const oldPassword = randomBytes(18).toString('base64url');
    const newPassword = randomBytes(18).toString('base64url');
    await ensureTestUser({
      email: RESET_USER.email,
      password: oldPassword,
      displayName: RESET_USER.displayName,
    });

    const link = await serveCodeExchange(
      page,
      await requestReset(page, RESET_USER.email),
      RESET_USER.email,
    );
    await page.goto(link, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-reset-password')).toBeVisible();
    await expect(page.getByTestId('reset-password-title')).toHaveText('Set a new password');
    await expect(page.getByTestId('screen-reset-password')).toContainText(RESET_USER.email);
    // The code doesn't stay in the address bar.
    expect(page.url()).not.toContain('code=');

    // While recovering, the rest of the app stays shut, across a reload too.
    await page.goto('/settings', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-reset-password')).toBeVisible();
    await expect(page.getByTestId('screen-settings')).toHaveCount(0);

    await page.getByTestId('reset-password-input').fill('short');
    await tap(page.getByTestId('reset-password-submit'));
    await expect(page.getByTestId('reset-password-error')).toHaveText(
      'Your password needs at least 8 characters.',
    );

    const alerts = collectAlerts(page);
    await page.getByTestId('reset-password-input').fill(newPassword);
    await tap(page.getByTestId('reset-password-submit'));
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    expect(alerts).toEqual(['Password updated\n\nUse your new password next time you sign in.']);

    // Sign out, then only the new password signs in.
    await tap(page.getByTestId('screen-impact-profile'));
    await tap(page.getByTestId('profile-sign-out'));
    await expect(page.getByTestId('screen-impact-sign-in')).toBeVisible();
    await signIn(page, RESET_USER.email, oldPassword);
    await expect(page.getByTestId('auth-error')).toContainText('Incorrect email or password.');
    await signIn(page, RESET_USER.email, newPassword);
    await expect(page.getByTestId('screen-impact')).toBeVisible();

    // The only failure is the old password's 400 from the token endpoint.
    expect(consoleErrors.filter((e) => !e.includes('status of 400'))).toEqual([]);
  });

  test('Cancel signs out; used, foreign-browser and implicit links are refused on /auth', async ({
    page,
  }) => {
    test.slow();
    const consoleErrors = collectConsoleErrors(page);
    await ensureTestUser({
      email: RESET_USER.email,
      password: randomBytes(18).toString('base64url'),
      displayName: RESET_USER.displayName,
    });

    const link = await serveCodeExchange(
      page,
      await requestReset(page, RESET_USER.email),
      RESET_USER.email,
    );
    await page.goto(link, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-reset-password')).toBeVisible();

    // Cancel ends the recovery session without changing the password.
    await tap(page.getByTestId('reset-password-cancel'));
    await expect(page.getByTestId('screen-auth')).toBeVisible();

    // The verifier was used up, so the same link can't sign in again.
    await page.goto(link, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-auth')).toBeVisible();
    await expect(page.getByTestId('auth-error')).toContainText(
      'Open that link where you asked for it',
    );
    expect(page.url()).not.toContain('code=');
    // Typing clears it, like any other error.
    await page.getByTestId('auth-email').fill(RESET_USER.email);
    await expect(page.getByTestId('auth-error')).toHaveCount(0);
    await page.unrouteAll();

    // A real used link: the auth server sends the browser back with an error.
    const used = await recoveryLink(RESET_USER.email);
    await fetch(used, { redirect: 'manual' });
    await page.goto(used, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('auth-error')).toHaveText(EXPIRED_COPY);
    expect(page.url()).not.toContain('error_description');

    // A real unused implicit-flow link (tokens in the fragment) no longer signs anyone in.
    await page.goto(await recoveryLink(RESET_USER.email), { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-auth')).toBeVisible();
    await expect(page.getByTestId('auth-error')).toContainText('That link is out of date');
    expect(page.url()).not.toContain('access_token');

    expect(consoleErrors).toEqual([]);
  });

  test("a link for another user doesn't change the signed-in account", async ({ page }) => {
    test.slow();
    const consoleErrors = collectConsoleErrors(page);
    const alerts = collectAlerts(page);
    const password = randomBytes(18).toString('base64url');
    await ensureTestUser({ email: LINK_USER.email, password, displayName: LINK_USER.displayName });
    await ensureTestUser({
      email: RESET_USER.email,
      password: randomBytes(18).toString('base64url'),
      displayName: RESET_USER.displayName,
    });

    // This browser asks for RESET_USER's reset, then LINK_USER signs in.
    const reset = await requestReset(page, RESET_USER.email);
    await signIn(page, LINK_USER.email, password);
    await expect(page.getByTestId('screen-impact')).toBeVisible();

    async function expectStillLinkUser() {
      await tap(page.getByTestId('screen-impact-profile'));
      await expect(page.getByTestId('profile-email')).toHaveText(LINK_USER.email);
      await page.goto('/', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('screen-impact')).toBeVisible();
    }

    // RESET_USER's PKCE link: redeemed, found to be someone else's, revoked, refused.
    const logouts: number[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/auth/v1/logout')) logouts.push(res.status());
    });
    await page.goto(await serveCodeExchange(page, reset, RESET_USER.email), {
      waitUntil: 'networkidle',
    });
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await expect.poll(() => alerts.length).toBe(1);
    expect(alerts[0]).toContain('That link is for another account');
    await expect.poll(() => logouts).toEqual([204]);
    expect(page.url()).not.toContain('code=');
    await expectStillLinkUser();

    // RESET_USER's tokens in a URL: refused without being used.
    await page.goto(await recoveryLink(RESET_USER.email), { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await expect.poll(() => alerts.length).toBe(2);
    expect(alerts[1]).toContain('That link is out of date');
    expect(page.url()).not.toContain('access_token');
    await expectStillLinkUser();

    expect(consoleErrors).toEqual([]);
  });

  test('an offline start keeps the session and offers Try again', async ({ page }) => {
    test.slow();
    const consoleErrors = collectConsoleErrors(page);
    const password = randomBytes(18).toString('base64url');
    await ensureTestUser({ email: LINK_USER.email, password, displayName: LINK_USER.displayName });
    await signIn(page, LINK_USER.email, password);
    await expect(page.getByTestId('screen-impact')).toBeVisible();

    // The stored access token has run out, so start-up must refresh it, and the network is down.
    await page.evaluate((key) => {
      const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as { expires_at: number };
      stored.expires_at = Math.floor(Date.now() / 1000) - 60;
      localStorage.setItem(key, JSON.stringify(stored));
    }, SESSION_KEY);
    await page.route(`${SUPABASE_URL}/**`, (route) => route.abort('internetdisconnected'));
    await page.reload();

    await expect(page.getByTestId('screen-offline')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('screen-offline')).toContainText("You're offline");
    await expect(page.getByTestId('screen-auth')).toHaveCount(0);

    // Back online, Try again opens the app with the same account.
    await page.unrouteAll();
    await tap(page.getByTestId('screen-offline-state-retry'));
    await expect(page.getByTestId('screen-impact')).toBeVisible({ timeout: 45_000 });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await tap(page.getByTestId('screen-impact-profile'));
    await expect(page.getByTestId('profile-email')).toHaveText(LINK_USER.email);

    // The blocked requests are the only errors.
    expect(consoleErrors.filter((e) => !e.includes('ERR_INTERNET_DISCONNECTED'))).toEqual([]);
  });
});
