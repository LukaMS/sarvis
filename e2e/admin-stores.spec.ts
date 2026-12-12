// Stores and prices (P5.13) at desktop width: the stores list, a store's page with its prices and
// provenance, the banner edit (locks the field, one audit row naming the admin), clearing the
// banner, and the prices and reference tabs. Fixture rows are under the `fixture` source and are
// deleted afterwards.
import { createClient } from '@supabase/supabase-js';
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { devAdminEnv } from '../scripts/dev-create-test-user';
import { collectConsoleErrors, signIn, tap } from './helpers';
import { ADMIN_USER, passwordFor } from './users';

test.use({ viewport: { width: 1280, height: 800 } });

const { url, key } = devAdminEnv();
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const tag = randomUUID().slice(0, 8);
const ids = {
  b1: randomUUID(),
  b2: randomUUID(),
  store: randomUUID(),
  product: randomUUID(),
};
const storeName = `E2E Store ${tag}`;

async function ok<T>(
  p: PromiseLike<{ data: T; error: { message: string } | null }>,
): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

test.beforeAll(async () => {
  const src = await ok(db.from('sources').select('id').eq('key', 'fixture').single());
  const now = new Date().toISOString();
  const base = { source_id: src.id, fetched_at: now, method: 'api', method_version: 'fixture@e2e' };
  await ok(
    db.from('banners').insert([
      { id: ids.b1, slug: `e2e-st-${tag}-one`, name: `E2E Banner One ${tag}`, ...base },
      { id: ids.b2, slug: `e2e-st-${tag}-two`, name: `E2E Banner Two ${tag}`, ...base },
    ]),
  );
  await ok(
    db.from('stores').insert({
      id: ids.store,
      slug: `e2e-st-${tag}-store`,
      name: storeName,
      city: 'Testville',
      province: 'ON',
      banner_id: ids.b1,
      ...base,
    }),
  );
  await ok(
    db.from('products').insert({
      id: ids.product,
      external_id: `e2e-st-${tag}-p`,
      name: `E2E Priced Product ${tag}`,
      ...base,
    }),
  );
  await ok(
    db.from('price_observations').insert({
      store_id: ids.store,
      product_id: ids.product,
      observed_on: '2026-12-01',
      price: 3.49,
      price_kind: 'regular',
      unit_price: 0.0035,
      unit_basis: 'g',
      source_url: `https://example.com/e2e/${tag}/price`,
      ...base,
      method: 'import',
    }),
  );
});

test.afterAll(async () => {
  await db.from('audit_log').delete().eq('row_id', ids.store);
  await db.from('price_observations').delete().eq('store_id', ids.store);
  await db.from('products').delete().eq('id', ids.product);
  await db.from('stores').delete().eq('id', ids.store);
  await db.from('banners').delete().in('id', [ids.b1, ids.b2]);
});

async function signInAdmin(page: Page) {
  await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
  await expect(page.getByTestId('screen-impact')).toBeVisible();
}

test.describe('admin stores and prices', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('browses, edits a store banner and its audit row', async ({ page }) => {
    test.setTimeout(150_000);
    const consoleErrors = collectConsoleErrors(page);
    await signInAdmin(page);

    // Banners tab, then the stores list narrowed by search.
    await page.goto('/admin/stores', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('banners-table')).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: '.screenshots/p513-banners.png' });
    await tap(page.getByTestId('stores-tab-stores'));
    await page.getByTestId('stores-search').getByRole('textbox').fill(tag);
    const row = page.getByTestId(`stores-table-row-${ids.store}`);
    await expect(row).toContainText(storeName, { timeout: 20_000 });
    await expect(row).toContainText(`E2E Banner One ${tag}`);
    await page.screenshot({ path: '.screenshots/p513-stores.png' });
    await tap(row);

    // The store's page: fields, provenance and the price seen here with its source link.
    await expect(page.getByTestId('admin-page-store-detail')).toHaveText(storeName, {
      timeout: 20_000,
    });
    await expect(page.getByTestId('store-detail-provenance')).toContainText('fixture');
    await expect(page.getByTestId('store-detail-prices')).toContainText(
      `E2E Priced Product ${tag}`,
      {
        timeout: 20_000,
      },
    );
    await expect(page.getByTestId('store-detail-prices')).toContainText('$3.49');
    await expect(page.getByTestId('store-detail-prices')).toContainText('$0.00350 / g');

    // Banner edit: locks and audits.
    await tap(page.getByTestId('store-edit-edit-banner_id'));
    await tap(page.getByTestId(`store-edit-modal-choice-${ids.b2}`));
    await page.getByTestId('store-edit-modal-note').fill('e2e banner fix');
    await page.screenshot({ path: '.screenshots/p513-edit-banner.png' });
    await tap(page.getByTestId('store-edit-modal-save'));
    await expect(page.getByTestId('store-edit-value-banner_id')).toHaveText(
      `E2E Banner Two ${tag}`,
      { timeout: 20_000 },
    );
    await expect(page.getByTestId('store-edit-locked-banner_id')).toBeVisible();
    const stored = await ok(
      db.from('stores').select('banner_id, locked_fields').eq('id', ids.store).single(),
    );
    expect(stored.banner_id).toBe(ids.b2);
    expect(stored.locked_fields).toEqual(['banner_id']);
    const audit = await ok(
      db
        .from('audit_log')
        .select('actor_id, action, note, changes')
        .eq('table_name', 'stores')
        .eq('row_id', ids.store),
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'update', note: 'e2e banner fix' });
    expect(audit[0]?.actor_id).toBeTruthy();
    expect(audit[0]?.changes).toMatchObject({
      banner_id: [ids.b1, ids.b2],
      method: 'manual',
      source: 'manual',
    });

    // "No banner" is a choice too and stays locked; unlock hands the field back to imports.
    await tap(page.getByTestId('store-edit-edit-banner_id'));
    await tap(page.getByTestId('store-edit-modal-choice-none'));
    await tap(page.getByTestId('store-edit-modal-save'));
    await expect(page.getByTestId('store-edit-value-banner_id')).toHaveText('No banner', {
      timeout: 20_000,
    });
    await tap(page.getByTestId('store-edit-unlock-banner_id'));
    await tap(page.getByTestId('store-unlock-modal-confirm'));
    await expect(page.getByTestId('store-edit-locked-banner_id')).toHaveCount(0, {
      timeout: 20_000,
    });
    await page.screenshot({ path: '.screenshots/p513-store-detail.png', fullPage: true });

    // The prices tab scoped to the store, then the reference prices tab.
    await page.goto(`/admin/stores?tab=prices&store=${ids.store}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('prices-table')).toContainText(`E2E Priced Product ${tag}`, {
      timeout: 20_000,
    });
    await page.screenshot({ path: '.screenshots/p513-prices.png' });
    await page.goto('/admin/stores?tab=reference', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('reference-table')).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: '.screenshots/p513-reference.png' });
    expect(consoleErrors).toEqual([]);
  });
});
