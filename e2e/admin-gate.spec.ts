import { expect, test, type Page } from '@playwright/test';

import { collectConsoleErrors, signIn, tap } from './helpers';
import { ADMIN_USER, passwordFor } from './users';

const SIGNED_OUT = { cookies: [], origins: [] };

/** Resolves with the status of the next admin_ping RPC the page makes. */
function adminPingStatus(page: Page): Promise<number> {
  return page
    .waitForResponse((res) => new URL(res.url()).pathname === '/rest/v1/rpc/admin_ping')
    .then((res) => res.status());
}

/** POSTs an RPC straight to PostgREST with the page's access token (or only the anon key). */
async function callRpc(
  page: Page,
  name: string,
  args: Record<string, unknown> = {},
  opts: { signedIn?: boolean } = {},
): Promise<{ status: number; body: unknown }> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error('EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY are not set.');
  let bearer = anonKey;
  if (opts.signedIn !== false) {
    const token = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'));
      return key
        ? (JSON.parse(localStorage.getItem(key) ?? '{}') as { access_token?: string })
        : {};
    });
    if (!token.access_token) throw new Error('No session in localStorage.');
    bearer = token.access_token;
  }
  const res = await page.request.post(`${url}/rest/v1/rpc/${name}`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${bearer}` },
    data: args,
  });
  return { status: res.status(), body: await res.json() };
}

const callAdminPing = (page: Page) => callRpc(page, 'admin_ping');

// The P5.2 review RPCs (D-125), with arguments that would be valid in shape. A random id means an
// admin would get "not found"; anyone else must be refused before that.
const NO_ID = '00000000-0000-4000-8000-0000000e2e00';
const ADMIN_RPCS: [string, Record<string, unknown>][] = [
  ['admin_review_entity', { p_table: 'brands', p_id: NO_ID, p_decision: 'approve' }],
  ['admin_review_edge', { p_table: 'brand_ownership', p_id: NO_ID, p_decision: 'approve' }],
  ['admin_accept_brand_candidate', { p_candidate_id: 0 }],
  ['admin_reject_candidate', { p_candidate_id: 0 }],
  [
    'admin_add_brand_owner',
    { p_brand_id: NO_ID, p_company_id: NO_ID, p_source_url: 'https://example.com' },
  ],
  [
    'admin_add_company_parent',
    { p_child_id: NO_ID, p_parent_id: NO_ID, p_source_url: 'https://example.com' },
  ],
  ['admin_close_edge', { p_table: 'brand_ownership', p_id: NO_ID }],
  [
    'admin_end_edge',
    {
      p_table: 'brand_ownership',
      p_id: NO_ID,
      p_valid_to: '2024-01-01',
      p_source_url: 'https://example.com/a',
    },
  ],
  ['admin_resolve_queue_row', { p_queue_id: 0, p_status: 'dismissed', p_note: 'e2e' }],
  ['admin_brand_review', { p_brand_id: NO_ID }],
  ['admin_company_review', { p_company_id: NO_ID }],
  ['admin_review_queue', {}],
  [
    'admin_review_legacy_fact',
    { p_table: 'company_events', p_id: NO_ID, p_decision: 'dismiss', p_note: 'e2e' },
  ],
  ['admin_dismiss_legacy_scores', { p_company_id: NO_ID, p_note: 'e2e' }],
  ['admin_company_facts', { p_company_id: NO_ID }],
  ['admin_product_review', { p_product_id: NO_ID }],
  [
    'admin_review_legacy_fact',
    { p_table: 'product_features', p_id: NO_ID, p_decision: 'dismiss', p_note: 'e2e' },
  ],
  // P5.11 catalog editor.
  ['admin_edit_company', { p_id: NO_ID, p_field: 'name', p_value: 'e2e' }],
  ['admin_edit_brand', { p_id: NO_ID, p_field: 'name', p_value: 'e2e' }],
  ['admin_edit_product', { p_id: NO_ID, p_field: 'name', p_value: 'e2e' }],
  ['admin_unlock_field', { p_table: 'products', p_id: NO_ID, p_field: 'name' }],
  // P5.12 brand merge.
  ['admin_brand_merge_preview', { p_from: NO_ID, p_into: NO_ID }],
  ['admin_merge_brand', { p_from: NO_ID, p_into: NO_ID }],
  // P5.13 stores.
  ['admin_edit_store', { p_id: NO_ID, p_field: 'name', p_value: 'e2e' }],
  ['admin_unlock_store_field', { p_id: NO_ID, p_field: 'name' }],
  // P5.14 manual entry.
  [
    'admin_save_certification',
    {
      p_id: null,
      p_subject_table: 'companies',
      p_subject_id: NO_ID,
      p_values: {},
      p_source_url: 'https://example.com',
      p_seen_on: '2026-12-01',
    },
  ],
  [
    'admin_save_external_rating',
    {
      p_id: null,
      p_company_id: NO_ID,
      p_values: {},
      p_source_url: 'https://example.com',
      p_seen_on: '2026-12-01',
    },
  ],
  [
    'admin_save_company_event',
    {
      p_id: null,
      p_company_id: NO_ID,
      p_values: {},
      p_source_url: 'https://example.com',
      p_seen_on: '2026-12-01',
    },
  ],
  ['admin_retract_entry', { p_table: 'certifications', p_id: NO_ID, p_note: 'e2e' }],
  ['admin_entries', { p_subject_table: 'companies', p_subject_id: NO_ID }],
  ['admin_recent_entries', {}],
  // P7.5 scoring list.
  ['admin_scoring_targets', { p_limit: 5 }],
  // P7.10 score review.
  ['admin_company_scores', { p_company_id: NO_ID }],
  ['admin_approve_score_event', { p_event_id: NO_ID, p_note: 'e2e' }],
  ['admin_reject_score_event', { p_event_id: NO_ID, p_note: 'e2e' }],
  [
    'admin_edit_score_category',
    { p_event_id: NO_ID, p_category: 'labour', p_rating: 'Good', p_note: 'e2e' },
  ],
  ['admin_remove_score_citation', { p_citation_id: 0, p_note: 'e2e' }],
  // P7.13 article review.
  ['admin_article_links', {}],
  ['admin_review_articles', { p_ids: [0], p_decision: 'approve', p_note: 'e2e' }],
  ['admin_retag_article', { p_id: 0, p_stance: 'bad', p_note: 'e2e' }],
];

/** Every review RPC is refused with 42501 and returns no data. */
async function expectReviewRpcsRefused(page: Page, signedIn: boolean): Promise<void> {
  for (const [name, args] of ADMIN_RPCS) {
    const res = await callRpc(page, name, args, { signedIn });
    expect(res.status, name).toBeGreaterThanOrEqual(401);
    expect(res.status, name).toBeLessThanOrEqual(403);
    expect(res.body, name).toMatchObject({ code: '42501' });
  }
}

test.describe('signed out', () => {
  test.use({ storageState: SIGNED_OUT });

  test('/admin redirects to /auth', async ({ page }) => {
    const consoleErrors = collectConsoleErrors(page);
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-auth')).toBeVisible();
    await expect(page).toHaveURL(/\/auth$/);
    await expect(page.getByTestId('admin-page-quality')).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
  });

  test('the review RPCs refuse the anon key', async ({ page }) => {
    await page.goto('/auth', { waitUntil: 'networkidle' });
    await expectReviewRpcsRefused(page, false);
  });
});

// The default storage state is the shell user, whose role global setup resets to 'user'.
test('a normal user sees "Not authorised" and the server refuses admin_ping', async ({ page }) => {
  const consoleErrors = collectConsoleErrors(page);
  const ping = adminPingStatus(page);

  await page.goto('/admin', { waitUntil: 'networkidle' });
  expect(await ping).toBe(403);
  await expect(page.getByTestId('admin-denied')).toBeVisible();
  await expect(page.getByTestId('admin-denied')).toContainText('Not authorised');
  await expect(page.getByTestId('admin-page-quality')).toHaveCount(0);

  // Calling the RPC directly with the user's own token, bypassing the UI, is refused too.
  const res = await callAdminPing(page);
  expect(res.status).toBe(403);
  expect(res.body).toMatchObject({ code: '42501', message: 'Admin only' });

  // The P5.2 review RPCs refuse a signed-in user and return no data.
  await expectReviewRpcsRefused(page, true);

  await tap(page.getByTestId('admin-denied-home'));
  await expect(page.getByTestId('screen-impact')).toBeVisible();

  // The browser logs the expected 403 as a failed resource load.
  expect(consoleErrors.filter((e) => !e.includes('status of 403'))).toEqual([]);
});

test.describe('admin', () => {
  // Admin pages are desktop width (P5 rule); the dashboard is too dense for a phone viewport.
  test.use({ storageState: SIGNED_OUT, viewport: { width: 1280, height: 800 } });

  test('the admin user sees the admin home', async ({ page }) => {
    const consoleErrors = collectConsoleErrors(page);
    await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
    await expect(page.getByTestId('screen-impact')).toBeVisible();

    const ping = adminPingStatus(page);
    await page.goto('/admin', { waitUntil: 'networkidle' });
    expect(await ping).toBe(200);
    // The page is a lazy chunk, which the dev server bundles on its first request.
    await expect(page.getByTestId('admin-page-quality')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('admin-user')).toContainText(ADMIN_USER.email);
    await expect(page.getByTestId('admin-denied')).toHaveCount(0);
    expect(await callAdminPing(page)).toEqual({ status: 200, body: true });
    // An admin gets past the check: the read RPC answers "no such brand" for a random id.
    const review = await callRpc(page, 'admin_brand_review', { p_brand_id: NO_ID });
    expect(review.body).toMatchObject({ code: 'P0002' });
    // The score review RPCs too (P7.10): no such company, no such event.
    const scores = await callRpc(page, 'admin_company_scores', { p_company_id: NO_ID });
    expect(scores.body).toMatchObject({ code: 'P0002' });
    const approve = await callRpc(page, 'admin_approve_score_event', { p_event_id: NO_ID });
    expect(approve.body).toMatchObject({ code: 'P0002' });
    // And the article review RPCs (P7.13): no such link.
    const link = await callRpc(page, 'admin_review_articles', { p_ids: [0], p_decision: 'hide' });
    expect(link.body).toMatchObject({ code: 'P0002' });
    expect(consoleErrors).toEqual([]);
  });
});
