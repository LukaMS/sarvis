// The product review screen (P5.7) at desktop width. Decisions are made only on fixture rows
// created here under the `fixture` source and deleted afterwards; a real legacy product is opened read only.
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { devAdminEnv } from '../scripts/dev-create-test-user';
import { collectConsoleErrors, signIn, tap } from './helpers';
import { ADMIN_USER, passwordFor } from './users';

test.use({ viewport: { width: 1280, height: 800 } });

const { url, key } = devAdminEnv();
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const anon = createClient(url, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});

const tag = randomUUID().slice(0, 8);
const ids = { product: randomUUID(), feature: randomUUID(), step: randomUUID() };
const queueIds: number[] = [];

async function ok<T>(
  p: PromiseLike<{ data: T; error: { message: string } | null }>,
): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

test.beforeAll(async () => {
  const src = await ok(db.from('sources').select('id').eq('key', 'fixture').single());
  const base = {
    source_id: src.id,
    fetched_at: new Date().toISOString(),
    method: 'legacy-import',
    method_version: 'fixture@e2e',
  };
  await ok(
    db.from('products').insert({
      id: ids.product,
      external_id: `e2e-rp-${tag}`,
      name: `E2E Product ${tag}`,
      ...base,
    }),
  );
  await ok(
    db.from('product_features').insert({
      id: ids.feature,
      product_id: ids.product,
      icon: 'leaf',
      title: `E2E feature ${tag}`,
      ...base,
    }),
  );
  await ok(
    db.from('transparency_steps').insert({
      id: ids.step,
      product_id: ids.product,
      step: 'sourcing',
      title: `E2E step ${tag}`,
      ...base,
    }),
  );
  const rows = await ok(
    db
      .from('review_queue')
      .insert(
        [
          { item_type: 'legacy_fact', item_table: 'products', item_id: ids.product },
          { item_type: 'legacy_fact', item_table: 'product_features', item_id: ids.feature },
          { item_type: 'legacy_fact', item_table: 'transparency_steps', item_id: ids.step },
        ].map((r) => ({ ...r, priority: 99, reason: 'fixture' })),
      )
      .select('id'),
  );
  queueIds.push(...rows.map((r) => r.id));
});

test.afterAll(async () => {
  const rowIds = [ids.product, ids.feature, ids.step];
  await db.from('audit_log').delete().in('row_id', rowIds);
  await db.from('review_queue').delete().in('item_id', rowIds);
  await db.from('product_features').delete().eq('id', ids.feature);
  await db.from('transparency_steps').delete().eq('id', ids.step);
  await db.from('products').delete().eq('id', ids.product);
});

test.describe('admin', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('dismissing a feature and approving the product resolves rows and audits them', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto(`/admin/review/product/${ids.product}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('product-review-title')).toHaveText(`E2E Product ${tag}`, {
      timeout: 20_000,
    });
    await expect(page.getByTestId(`product-review-fact-${ids.feature}`)).toBeVisible();
    await expect(page.getByTestId(`product-review-fact-${ids.step}`)).toBeVisible();
    await expect(page.getByTestId('product-review-hidden')).toBeVisible();
    await expect(page.getByTestId('product-review-user-hidden')).toBeVisible();
    await page.screenshot({ path: '.screenshots/p57-product-fixture.png' });

    // Before: anon sees neither the product nor the feature.
    expect((await anon.rpc('get_product', { p_id: ids.product })).data).toEqual([]);

    // Dismiss the feature: a note is required.
    await tap(page.getByTestId(`product-review-fact-dismiss-${ids.feature}`));
    await tap(page.getByTestId('product-review-confirm-ok'));
    await expect(page.getByTestId('product-review-confirm-error')).toBeVisible();
    await page.getByTestId('product-review-confirm-note').fill('e2e: not true');
    await page.screenshot({ path: '.screenshots/p57-product-confirm.png' });
    await tap(page.getByTestId('product-review-confirm-ok'));
    await expect(page.getByTestId('product-review-confirm')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId(`product-review-fact-dismiss-${ids.feature}`)).toHaveCount(0);

    // Approve the step, then the product.
    await tap(page.getByTestId(`product-review-fact-approve-${ids.step}`));
    await page.getByTestId('product-review-confirm-note').fill('e2e: checked');
    await tap(page.getByTestId('product-review-confirm-ok'));
    await expect(page.getByTestId('product-review-confirm')).toHaveCount(0, { timeout: 20_000 });
    await tap(page.getByTestId('product-review-approve'));
    await tap(page.getByTestId('product-review-confirm-ok'));
    await expect(page.getByTestId('product-review-confirm')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('product-review-hidden')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('product-review-user-hidden')).toHaveCount(0);
    await page.screenshot({ path: '.screenshots/p57-product-decided.png' });

    // The database agrees.
    const feature = await ok(
      db.from('product_features').select('review_status').eq('id', ids.feature).single(),
    );
    const step = await ok(
      db.from('transparency_steps').select('review_status').eq('id', ids.step).single(),
    );
    const product = await ok(
      db.from('products').select('review_status').eq('id', ids.product).single(),
    );
    expect([feature.review_status, step.review_status, product.review_status]).toEqual([
      'rejected',
      'approved',
      'approved',
    ]);
    const q = await ok(db.from('review_queue').select('status').in('id', queueIds));
    expect(q.every((r) => r.status !== 'open')).toBe(true);
    const admins = await ok(db.from('profiles').select('id').eq('role', 'admin').limit(50));
    for (const rowId of [ids.product, ids.feature, ids.step]) {
      const audit = await ok(db.from('audit_log').select('actor_id').eq('row_id', rowId));
      expect(audit).toHaveLength(1);
      expect(admins.map((a) => a.id)).toContain(audit[0]!.actor_id);
    }

    // Anon sees the product through get_product, the approved step, and not the dismissed feature.
    const seen = await anon.rpc('get_product', { p_id: ids.product });
    expect(seen.data?.[0]?.name).toBe(`E2E Product ${tag}`);
    expect((await anon.from('product_features').select('id').eq('id', ids.feature)).data).toEqual(
      [],
    );
    expect(
      (await anon.from('transparency_steps').select('id').eq('id', ids.step)).data,
    ).toHaveLength(1);
    expect(consoleErrors).toEqual([]);
  });

  test('a real legacy product from the queue opens read only', async ({ page }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto('/admin/review', { waitUntil: 'networkidle' });
    await tap(page.getByTestId('queue-filter-chip-legacy_fact'));
    await tap(page.getByTestId('queue-legacy-chip-legacy_fact:products'));
    const rows = page.locator('[data-testid^="queue-table-row-"]');
    await expect(rows.first()).toBeVisible({ timeout: 20_000 });
    await page.waitForLoadState('networkidle');
    await expect(rows.filter({ hasText: 'brand' })).toHaveCount(0, { timeout: 20_000 });
    await tap(rows.first());
    await expect(page).toHaveURL(/\/admin\/review\/product\//);
    await expect(page.getByTestId('product-review-facts')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('product-review-features')).toBeVisible();
    await expect(page.getByTestId('product-review-steps')).toBeVisible();
    await expect(page.getByTestId('product-review-similar')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: '.screenshots/p57-product-real.png' });
    expect(consoleErrors).toEqual([]);
  });
});
