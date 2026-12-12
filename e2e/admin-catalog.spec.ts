// The catalog browser (P5.10) at desktop width: lists with search and filters, detail pages with the
// provenance panel, edge evidence and audit history, and the links from a product to its brand,
// owner and parent. Fixture rows are created under the `fixture` source and deleted afterwards.
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { devAdminEnv } from '../scripts/dev-create-test-user';
import { collectConsoleErrors, signIn, tap } from './helpers';
import { ADMIN_USER, passwordFor } from './users';

test.use({ viewport: { width: 1280, height: 800 } });

const { url, key } = devAdminEnv();
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const tag = randomUUID().slice(0, 8);
const ids = {
  parent: randomUUID(),
  child: randomUUID(),
  brand: randomUUID(),
  loneBrand: randomUUID(),
  product: randomUUID(),
  companyEdge: randomUUID(),
  brandEdge: randomUUID(),
};
const urls = {
  product: `https://example.com/e2e/${tag}/product`,
  brandEdge: `https://example.com/e2e/${tag}/brand-edge`,
  evidence: `https://example.com/e2e/${tag}/evidence`,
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
  const base = {
    source_id: src.id,
    fetched_at: new Date().toISOString(),
    method: 'api',
    method_version: 'fixture@e2e',
  };
  const approved = {
    review_status: 'approved',
    reviewed_at: new Date().toISOString(),
    decision_method: 'auto',
  };
  await ok(
    db.from('companies').insert([
      {
        id: ids.parent,
        slug: `e2e-cat-${tag}-parent`,
        name: `E2E Cat Parent ${tag}`,
        ...approved,
        ...base,
      },
      {
        id: ids.child,
        slug: `e2e-cat-${tag}-child`,
        name: `E2E Cat Child ${tag}`,
        ...approved,
        ...base,
      },
    ]),
  );
  await ok(
    db.from('company_ownership').insert({
      id: ids.companyEdge,
      parent_company_id: ids.parent,
      child_company_id: ids.child,
      relation: 'subsidiary',
      ...approved,
      ...base,
    }),
  );
  await ok(
    db.from('brands').insert([
      {
        id: ids.brand,
        slug: `e2e-cat-${tag}-brand`,
        name: `E2E Cat Brand ${tag}`,
        ...approved,
        ...base,
      },
      {
        id: ids.loneBrand,
        slug: `e2e-cat-${tag}-lone`,
        name: `E2E Cat Lone ${tag}`,
        ...approved,
        ...base,
      },
    ]),
  );
  await ok(
    db.from('brand_ownership').insert({
      id: ids.brandEdge,
      brand_id: ids.brand,
      company_id: ids.child,
      relation: 'owner',
      ...approved,
      ...base,
      source_url: urls.brandEdge,
    }),
  );
  await ok(
    db.from('edge_sources').insert({
      brand_ownership_id: ids.brandEdge,
      source_id: src.id,
      source_url: urls.evidence,
      fetched_at: base.fetched_at,
      last_seen_at: base.fetched_at,
      method: 'api',
      method_version: 'fixture@e2e',
    }),
  );
  await ok(
    db.from('products').insert({
      id: ids.product,
      external_id: `e2e-cat-${tag}`,
      name: `E2E Cat Product ${tag}`,
      brand_id: ids.brand,
      source_url: urls.product,
      locked_fields: ['name'],
      ...approved,
      ...base,
    }),
  );
  await ok(
    db.from('audit_log').insert({
      table_name: 'brands',
      row_id: ids.brand,
      action: 'update',
      note: `e2e note ${tag}`,
      changes: { website: [null, 'https://example.com'] },
    }),
  );
});

test.afterAll(async () => {
  await db.from('audit_log').delete().eq('row_id', ids.brand);
  await db.from('products').delete().eq('id', ids.product);
  await db.from('brand_ownership').delete().eq('id', ids.brandEdge);
  await db.from('company_ownership').delete().eq('id', ids.companyEdge);
  await db.from('brands').delete().in('id', [ids.brand, ids.loneBrand]);
  await db.from('companies').delete().in('id', [ids.parent, ids.child]);
});

test.describe('admin catalog', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('finds a product, follows its chain, and shows provenance that matches SQL', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
    await expect(page.getByTestId('screen-impact')).toBeVisible();

    // Products: search by name, then by a real barcode.
    await page.goto('/admin/products', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-products')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('products-search-search').fill(`e2e cat product ${tag}`);
    await expect(page.getByTestId(`products-table-row-${ids.product}`)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('products-table-range')).toHaveCount(0);
    await page.screenshot({ path: '.screenshots/p510-products.png' });

    const real = await ok(
      db.from('products').select('id, gtin').not('gtin', 'is', null).limit(1).single(),
    );
    await page.getByTestId('products-search-search').fill(real.gtin as string);
    await expect(page.getByTestId(`products-table-row-${real.id}`)).toBeVisible({
      timeout: 20_000,
    });

    // The product's detail: provenance matches the stored row.
    await page.getByTestId('products-search-search').fill(`e2e cat product ${tag}`);
    await tap(page.getByTestId(`products-table-row-${ids.product}`));
    await expect(page.getByTestId('admin-page-product-detail')).toHaveText(
      `E2E Cat Product ${tag}`,
      { timeout: 20_000 },
    );
    const stored = await ok(
      db.from('products').select('source_url, locked_fields').eq('id', ids.product).single(),
    );
    await expect(page.getByTestId('product-detail-provenance-source-url')).toHaveText(
      stored.source_url as string,
    );
    await expect(page.getByTestId('product-detail-provenance')).toContainText('fixture');
    await expect(page.getByTestId('product-detail-provenance')).toContainText('fixture@e2e');
    await expect(page.getByTestId('product-detail-provenance')).toContainText('name');
    await expect(page.getByTestId('product-detail-owner')).toHaveText(`E2E Cat Child ${tag}`);
    await expect(page.getByTestId('product-detail-parent')).toHaveText(`E2E Cat Parent ${tag}`);
    await page.screenshot({ path: '.screenshots/p510-product-detail.png', fullPage: true });

    // Product -> brand: the owner edge with its evidence and the brand's history.
    await tap(page.getByTestId('product-detail-brand'));
    await expect(page.getByTestId('admin-page-brand-detail')).toHaveText(`E2E Cat Brand ${tag}`, {
      timeout: 20_000,
    });
    await expect(page.getByTestId(`brand-detail-owners-${ids.brandEdge}`)).toContainText(
      `E2E Cat Child ${tag}`,
    );
    await expect(page.getByTestId(`brand-detail-owners-${ids.brandEdge}-url`)).toHaveText(
      urls.brandEdge,
    );
    await expect(page.getByText(urls.evidence)).toBeVisible();
    await expect(page.getByTestId('brand-detail-audit')).toContainText(`e2e note ${tag}`);
    await expect(page.getByTestId('brand-detail-audit')).toContainText(
      'website: ∅ → https://example.com',
    );
    await expect(page.getByTestId(`brand-detail-product-${ids.product}`)).toBeVisible();
    await page.screenshot({ path: '.screenshots/p510-brand-detail.png', fullPage: true });

    // Brand -> owner -> its parent.
    await tap(page.getByTestId(`brand-detail-owners-${ids.brandEdge}-link`));
    await expect(page.getByTestId('admin-page-company-detail')).toHaveText(`E2E Cat Child ${tag}`, {
      timeout: 20_000,
    });
    await expect(page.getByTestId('company-detail-ultimate')).toContainText(
      `E2E Cat Parent ${tag}`,
    );
    await expect(page.getByTestId(`company-detail-parents-${ids.companyEdge}`)).toContainText(
      `E2E Cat Parent ${tag}`,
    );
    await expect(page.getByTestId(`company-detail-brands-${ids.brandEdge}`)).toContainText(
      `E2E Cat Brand ${tag}`,
    );
    await page.screenshot({ path: '.screenshots/p510-company-detail.png', fullPage: true });
    await tap(page.getByTestId(`company-detail-parents-${ids.companyEdge}-link`));
    await expect(page.getByTestId('admin-page-company-detail')).toHaveText(
      `E2E Cat Parent ${tag}`,
      {
        timeout: 20_000,
      },
    );
    await expect(page.getByTestId(`company-detail-subsidiaries-${ids.companyEdge}`)).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('company and brand lists filter by owner and parent', async ({ page }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
    await expect(page.getByTestId('screen-impact')).toBeVisible();

    await page.goto('/admin/companies', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-companies')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('companies-search-search').fill(`e2e cat`);
    await page.getByTestId('companies-search-search').fill(`${tag}`);
    await expect(page.getByTestId(`companies-table-row-${ids.parent}`)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId(`companies-table-row-${ids.child}`)).toBeVisible();
    await tap(page.getByTestId('filter-has-parent-chip-yes'));
    await expect(page.getByTestId(`companies-table-row-${ids.child}`)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId(`companies-table-row-${ids.parent}`)).toHaveCount(0);
    await tap(page.getByTestId('filter-has-parent-chip-no'));
    await expect(page.getByTestId(`companies-table-row-${ids.parent}`)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId(`companies-table-row-${ids.child}`)).toHaveCount(0);
    await page.screenshot({ path: '.screenshots/p510-companies.png' });

    await page.goto('/admin/brands', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-brands')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('brands-search-search').fill(`${tag}`);
    await tap(page.getByTestId('filter-has-owner-chip-no'));
    await expect(page.getByTestId(`brands-table-row-${ids.loneBrand}`)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId(`brands-table-row-${ids.brand}`)).toHaveCount(0);
    await tap(page.getByTestId('filter-has-owner-chip-yes'));
    await expect(page.getByTestId(`brands-table-row-${ids.brand}`)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId(`brands-table-row-${ids.loneBrand}`)).toHaveCount(0);
    await page.screenshot({ path: '.screenshots/p510-brands.png' });
    expect(consoleErrors).toEqual([]);
  });
});
