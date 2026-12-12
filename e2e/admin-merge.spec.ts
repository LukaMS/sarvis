// The brand merge (P5.12) at desktop width: from the brand detail page, pick the brand to keep, read
// the preview, merge; the products and the owner edge move, the duplicate's name becomes an alias,
// the duplicate is merged with one audit row. The brand review screen opens the same dialog.
// Fixture rows are created under the `fixture` source and deleted afterwards.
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
  company: randomUUID(),
  dup: randomUUID(),
  keep: randomUUID(),
  other: randomUUID(),
  edge: randomUUID(),
  p1: randomUUID(),
  p2: randomUUID(),
};
const names = {
  dup: `E2E Merge Dup ${tag}`,
  keep: `E2E Merge Keep ${tag}`,
  other: `E2E Merge Other ${tag}`,
};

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
  const approved = { review_status: 'approved', reviewed_at: now, decision_method: 'auto' };
  await ok(
    db.from('companies').insert({
      id: ids.company,
      slug: `e2e-merge-${tag}-co`,
      name: `E2E Merge Co ${tag}`,
      ...base,
    }),
  );
  await ok(
    db.from('brands').insert([
      { id: ids.dup, slug: `e2e-merge-${tag}-dup`, name: names.dup, ...base, ...approved },
      { id: ids.keep, slug: `e2e-merge-${tag}-keep`, name: names.keep, ...base, ...approved },
      { id: ids.other, slug: `e2e-merge-${tag}-other`, name: names.other, ...base, ...approved },
    ]),
  );
  await ok(
    db.from('brand_ownership').insert({
      id: ids.edge,
      brand_id: ids.dup,
      company_id: ids.company,
      relation: 'owner',
      source_url: `https://example.com/e2e/${tag}/owner`,
      ...base,
      ...approved,
    }),
  );
  await ok(
    db.from('products').insert([
      {
        id: ids.p1,
        external_id: `e2e-merge-${tag}-1`,
        name: `E2E Merge P1 ${tag}`,
        brand_id: ids.dup,
        ...base,
      },
      {
        id: ids.p2,
        external_id: `e2e-merge-${tag}-2`,
        name: `E2E Merge P2 ${tag}`,
        brand_id: ids.dup,
        ...base,
      },
    ]),
  );
});

test.afterAll(async () => {
  await db.from('audit_log').delete().in('row_id', Object.values(ids));
  await db.from('products').delete().in('id', [ids.p1, ids.p2]);
  await db.from('brand_ownership').delete().eq('id', ids.edge);
  await db.from('brands').delete().eq('id', ids.dup);
  await db.from('brands').delete().in('id', [ids.keep, ids.other]);
  await db.from('companies').delete().eq('id', ids.company);
});

async function signInAdmin(page: Page) {
  await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
  await expect(page.getByTestId('screen-impact')).toBeVisible();
}

async function pickKeep(page: Page, dialog: string, keepId: string) {
  await page.getByTestId(`${dialog}-search`).fill(`E2E Merge Keep ${tag}`);
  await tap(page.getByTestId(`${dialog}-hit-${keepId}`));
  await expect(page.getByTestId(`${dialog}-preview`)).toBeVisible({ timeout: 20_000 });
}

test.describe('admin brand merge', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the review screen opens the merge dialog with its preview', async ({ page }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signInAdmin(page);
    await page.goto(`/admin/review/brand/${ids.other}`, { waitUntil: 'networkidle' });
    await tap(page.getByTestId('brand-review-merge'));
    await pickKeep(page, 'brand-review-merge-dialog', ids.keep);
    await expect(page.getByTestId('brand-review-merge-dialog-line-0')).toHaveText(
      '• No products to move.',
    );
    await page.screenshot({ path: '.screenshots/p512-review-merge.png' });
    await tap(page.getByTestId('brand-review-merge-dialog-cancel'));
    const other = await ok(db.from('brands').select('status').eq('id', ids.other).single());
    expect(other.status).toBe('active');
    expect(consoleErrors).toEqual([]);
  });

  test('merges a duplicate from the brand detail page', async ({ page }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signInAdmin(page);
    await page.goto(`/admin/brands/${ids.dup}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-brand-detail')).toHaveText(names.dup, {
      timeout: 20_000,
    });
    await tap(page.getByTestId('brand-detail-merge'));
    const d = 'brand-detail-merge-dialog';
    await pickKeep(page, d, ids.keep);
    const preview = page.getByTestId(`${d}-preview`);
    await expect(preview).toContainText(`2 products move to ${names.keep}.`);
    await expect(preview).toContainText(`the alias "${names.dup}"`);
    await expect(preview).toContainText(`Edge owner E2E Merge Co ${tag} (approved) moves to`);
    await page.getByTestId(`${d}-url`).fill(`https://example.com/e2e/${tag}/same`);
    await page.getByTestId(`${d}-note`).fill('e2e merge');
    await page.screenshot({ path: '.screenshots/p512-merge-dialog.png' });
    await tap(page.getByTestId(`${d}-confirm`));

    await expect(page).toHaveURL(new RegExp(`/admin/brands/${ids.keep}$`), { timeout: 20_000 });
    await expect(page.getByTestId('admin-page-brand-detail')).toHaveText(names.keep, {
      timeout: 20_000,
    });
    await expect(page.getByTestId('brand-detail-edit-value-aliases')).toHaveText(names.dup);
    await expect(page.getByTestId('brand-detail-products')).toContainText('Products (2)');
    await page.screenshot({ path: '.screenshots/p512-survivor.png', fullPage: true });

    const dup = await ok(
      db.from('brands').select('status, merged_into_id').eq('id', ids.dup).single(),
    );
    expect(dup).toEqual({ status: 'merged', merged_into_id: ids.keep });
    const products = await ok(db.from('products').select('brand_id').in('id', [ids.p1, ids.p2]));
    expect(products.map((p) => p.brand_id)).toEqual([ids.keep, ids.keep]);
    const edge = await ok(
      db.from('brand_ownership').select('brand_id, review_status').eq('id', ids.edge).single(),
    );
    expect(edge).toEqual({ brand_id: ids.keep, review_status: 'approved' });
    const audit = await ok(
      db
        .from('audit_log')
        .select('actor_id, action, note, changes')
        .eq('table_name', 'brands')
        .eq('row_id', ids.dup),
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'merge', note: 'e2e merge' });
    expect(audit[0]?.actor_id).toBeTruthy();
    expect(audit[0]?.changes).toMatchObject({
      products: 2,
      merged_into: `e2e-merge-${tag}-keep`,
      source_url: `https://example.com/e2e/${tag}/same`,
      method: 'manual',
    });

    // The duplicate's page says it's merged and offers no second merge.
    await page.goto(`/admin/brands/${ids.dup}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('brand-detail-merged')).toContainText(names.keep, {
      timeout: 20_000,
    });
    await expect(page.getByTestId('brand-detail-merge')).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
  });
});
