// The catalog editor (P5.11) at desktop width: field edits on the detail pages lock the field,
// write one audit row by the admin with `source = manual`, and unlock again. Fixture rows are
// created under the `fixture` source and deleted afterwards.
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
const ids = { company: randomUUID(), brand: randomUUID(), product: randomUUID() };
const citation = `https://example.com/e2e/${tag}/registry`;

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
    method: 'api',
    method_version: 'fixture@e2e',
  };
  await ok(
    db.from('companies').insert({
      id: ids.company,
      slug: `e2e-edit-${tag}-co`,
      name: `E2E Edit Co ${tag}`,
      ...base,
    }),
  );
  await ok(
    db.from('brands').insert({
      id: ids.brand,
      slug: `e2e-edit-${tag}-brand`,
      name: `E2E Edit Brand ${tag}`,
      ...base,
    }),
  );
  await ok(
    db.from('products').insert({
      id: ids.product,
      external_id: `e2e-edit-${tag}`,
      name: `E2E Edit Product ${tag}`,
      ...base,
    }),
  );
});

test.afterAll(async () => {
  await db.from('audit_log').delete().in('row_id', Object.values(ids));
  await db.from('company_sources').delete().eq('company_id', ids.company);
  await db.from('products').delete().eq('id', ids.product);
  await db.from('brands').delete().eq('id', ids.brand);
  await db.from('companies').delete().eq('id', ids.company);
});

async function signInAdmin(page: Page) {
  await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
  await expect(page.getByTestId('screen-impact')).toBeVisible();
}

async function auditRows(table: string, id: string) {
  return ok(
    db
      .from('audit_log')
      .select('actor_id, action, changes, note')
      .eq('table_name', table)
      .eq('row_id', id)
      .order('id'),
  );
}

test.describe('admin catalog editor', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('renames a fixture brand, edits its aliases, and unlocks the name', async ({ page }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signInAdmin(page);
    await page.goto(`/admin/brands/${ids.brand}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-brand-detail')).toHaveText(`E2E Edit Brand ${tag}`, {
      timeout: 20_000,
    });

    // Rename: the old name becomes an alias, name and aliases lock.
    await tap(page.getByTestId('brand-detail-edit-edit-name'));
    await page.getByTestId('brand-detail-edit-modal-input').fill(`E2E Edit Brand Fixed ${tag}`);
    await page.getByTestId('brand-detail-edit-modal-note').fill('e2e rename');
    await page.screenshot({ path: '.screenshots/p511-brand-edit-modal.png' });
    await tap(page.getByTestId('brand-detail-edit-modal-save'));
    await expect(page.getByTestId('admin-page-brand-detail')).toHaveText(
      `E2E Edit Brand Fixed ${tag}`,
      { timeout: 20_000 },
    );
    await expect(page.getByTestId('brand-detail-edit-locked-name')).toBeVisible();
    await expect(page.getByTestId('brand-detail-edit-value-aliases')).toHaveText(
      `E2E Edit Brand ${tag}`,
    );
    let row = await ok(
      db.from('brands').select('name, aliases, locked_fields').eq('id', ids.brand).single(),
    );
    expect(row).toEqual({
      name: `E2E Edit Brand Fixed ${tag}`,
      aliases: [`E2E Edit Brand ${tag}`],
      locked_fields: ['name', 'aliases'],
    });
    let audit = await auditRows('brands', ids.brand);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.actor_id).toBeTruthy();
    expect(audit[0]?.note).toBe('e2e rename');
    expect(audit[0]?.changes).toMatchObject({
      name: [`E2E Edit Brand ${tag}`, `E2E Edit Brand Fixed ${tag}`],
      source: 'manual',
      method: 'manual',
    });
    await expect(page.getByTestId('brand-detail-audit')).toContainText('e2e rename');

    // Aliases: one per line.
    await tap(page.getByTestId('brand-detail-edit-edit-aliases'));
    await page
      .getByTestId('brand-detail-edit-modal-input')
      .fill(`EEB ${tag}\nE2E Edit Brand ${tag}`);
    await tap(page.getByTestId('brand-detail-edit-modal-save'));
    await expect(page.getByTestId('brand-detail-edit-value-aliases')).toHaveText(
      `EEB ${tag}, E2E Edit Brand ${tag}`,
      { timeout: 20_000 },
    );

    // Unlock the name: the value stays, the lock goes, one more audit row.
    await tap(page.getByTestId('brand-detail-edit-unlock-name'));
    await tap(page.getByTestId('brand-detail-edit-unlock-modal-confirm'));
    await expect(page.getByTestId('brand-detail-edit-locked-name')).toHaveCount(0, {
      timeout: 20_000,
    });
    row = await ok(
      db.from('brands').select('name, aliases, locked_fields').eq('id', ids.brand).single(),
    );
    expect(row.name).toBe(`E2E Edit Brand Fixed ${tag}`);
    expect(row.locked_fields).toEqual(['aliases']);
    audit = await auditRows('brands', ids.brand);
    expect(audit).toHaveLength(3);
    expect(audit[2]?.changes).toMatchObject({ unlocked: 'name' });
    await page.screenshot({ path: '.screenshots/p511-brand-detail.png', fullPage: true });
    expect(consoleErrors).toEqual([]);
  });

  test('a company country needs a citation, which lands on the manual source row', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signInAdmin(page);
    await page.goto(`/admin/companies/${ids.company}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-company-detail')).toHaveText(`E2E Edit Co ${tag}`, {
      timeout: 20_000,
    });
    await tap(page.getByTestId('company-detail-edit-edit-country'));
    await page.getByTestId('company-detail-edit-modal-input').fill('ca');
    await tap(page.getByTestId('company-detail-edit-modal-save'));
    await expect(page.getByTestId('company-detail-edit-modal-error')).toContainText(
      'citation URL is required',
    );
    await page.getByTestId('company-detail-edit-modal-url').fill(citation);
    await tap(page.getByTestId('company-detail-edit-modal-save'));
    await expect(page.getByTestId('company-detail-edit-value-country')).toHaveText('CA', {
      timeout: 20_000,
    });
    await expect(page.getByTestId('company-detail-edit-locked-country')).toBeVisible();
    const manual = await ok(
      db
        .from('company_sources')
        .select('source_url, fields, method, sources(key)')
        .eq('company_id', ids.company)
        .single(),
    );
    expect(manual).toMatchObject({
      source_url: citation,
      fields: ['country'],
      method: 'manual',
      sources: { key: 'manual' },
    });
    await page.screenshot({ path: '.screenshots/p511-company-detail.png', fullPage: true });
    expect(consoleErrors).toEqual([]);
  });

  test('edits a product size with its parse and a category from the taxonomy', async ({ page }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signInAdmin(page);
    await page.goto(`/admin/products/${ids.product}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-product-detail')).toHaveText(
      `E2E Edit Product ${tag}`,
      { timeout: 20_000 },
    );

    await tap(page.getByTestId('product-detail-edit-edit-quantity_text'));
    await page.getByTestId('product-detail-edit-modal-input').fill('6 x 355 mL');
    await expect(page.getByTestId('product-detail-edit-modal-parse')).toHaveText(
      'Parsed: 2130 ml, pack of 6',
    );
    await page.screenshot({ path: '.screenshots/p511-product-size-modal.png' });
    await tap(page.getByTestId('product-detail-edit-modal-save'));
    await expect(page.getByTestId('product-detail-edit-value-quantity_text')).toHaveText(
      '6 x 355 mL (2130 ml)',
      { timeout: 20_000 },
    );

    await tap(page.getByTestId('product-detail-edit-edit-category_id'));
    await page.getByTestId('product-detail-edit-modal-search').fill('milk');
    const hit = page.locator('[data-testid^="product-detail-edit-modal-hit-"]').first();
    await expect(hit).toBeVisible({ timeout: 20_000 });
    const categoryId = (await hit.getAttribute('data-testid'))!.replace(
      'product-detail-edit-modal-hit-',
      '',
    );
    await tap(hit);
    await tap(page.getByTestId('product-detail-edit-modal-save'));
    await expect(page.getByTestId('product-detail-edit-locked-category_id')).toBeVisible({
      timeout: 20_000,
    });

    const p = await ok(
      db
        .from('products')
        .select(
          'quantity_text, net_quantity, net_unit, pack_count, unit_parse_status, category_id, category_rule, locked_fields',
        )
        .eq('id', ids.product)
        .single(),
    );
    expect(p).toMatchObject({
      quantity_text: '6 x 355 mL',
      net_quantity: 2130,
      net_unit: 'ml',
      pack_count: 6,
      unit_parse_status: 'ok',
      category_id: categoryId,
      category_rule: 90,
    });
    expect(p.locked_fields).toEqual(
      expect.arrayContaining([
        'quantity_text',
        'net_quantity',
        'net_unit',
        'pack_count',
        'unit_parse_status',
        'category_id',
        'category_rule',
      ]),
    );
    expect(await auditRows('products', ids.product)).toHaveLength(2);
    await page.screenshot({ path: '.screenshots/p511-product-detail.png', fullPage: true });
    expect(consoleErrors).toEqual([]);
  });
});
