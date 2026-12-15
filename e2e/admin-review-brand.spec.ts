// The brand review screen (P5.4; ownership ended P5B.18) at desktop width. Decisions are made only on fixture rows created
// here under the `fixture` source and deleted afterwards; the real queue is opened read only.
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { localAdminEnv } from '../scripts/dev-create-test-user';
import { collectConsoleErrors, tap } from './helpers';
import { ADMIN_STORAGE_STATE } from './users';

test.use({ viewport: { width: 1280, height: 800 } });

const { url, key } = localAdminEnv();
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const anon = createClient(url, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});

const tag = randomUUID().slice(0, 8);
const ids = {
  brand: randomUUID(),
  product: randomUUID(),
  coA: randomUUID(),
  coB: randomUUID(),
  parent: randomUUID(),
  // P5B.1: a brand whose only owner edge (pending) names a pending company.
  hiddenCo: randomUUID(),
  hiddenBrand: randomUUID(),
  hiddenProduct: randomUUID(),
  hiddenEdge: randomUUID(),
  // P5B.18: a sold brand whose approved owner edge is ended on a date.
  soldBrand: randomUUID(),
  soldProduct: randomUUID(),
  soldEdge: randomUUID(),
};
const saleUrl = `https://example.com/e2e-sale-${tag}`;
let candA = 0;
let candB = 0;
let queueId = 0;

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
      { id: ids.coA, slug: `e2e-rb-a-${tag}`, name: `E2E Owner A ${tag}`, ...approved, ...base },
      { id: ids.coB, slug: `e2e-rb-b-${tag}`, name: `E2E Owner B ${tag}`, ...approved, ...base },
      { id: ids.parent, slug: `e2e-rb-p-${tag}`, name: `E2E Parent ${tag}`, ...approved, ...base },
    ]),
  );
  await ok(
    db.from('company_ownership').insert({
      parent_company_id: ids.parent,
      child_company_id: ids.coA,
      relation: 'subsidiary',
      ...approved,
      ...base,
    }),
  );
  await ok(
    db.from('brands').insert({
      id: ids.brand,
      slug: `e2e-rb-brand-${tag}`,
      name: `E2E Brand ${tag}`,
      ...approved,
      ...base,
    }),
  );
  await ok(
    db.from('products').insert({
      id: ids.product,
      external_id: `e2e-rb-${tag}`,
      name: `E2E Product ${tag}`,
      brand_id: ids.brand,
      ...approved,
      ...base,
    }),
  );
  await ok(
    db.from('companies').insert({
      id: ids.hiddenCo,
      slug: `e2e-rb-h-${tag}`,
      name: `E2E Hidden Owner ${tag}`,
      ...base,
    }),
  );
  await ok(
    db.from('brands').insert({
      id: ids.hiddenBrand,
      slug: `e2e-rb-hbrand-${tag}`,
      name: `E2E Hidden Brand ${tag}`,
      ...approved,
      ...base,
    }),
  );
  await ok(
    db.from('products').insert({
      id: ids.hiddenProduct,
      external_id: `e2e-rb-h-${tag}`,
      name: `E2E Hidden Product ${tag}`,
      brand_id: ids.hiddenBrand,
      ...approved,
      ...base,
    }),
  );
  await ok(
    db.from('brand_ownership').insert({
      id: ids.hiddenEdge,
      brand_id: ids.hiddenBrand,
      company_id: ids.hiddenCo,
      relation: 'owner',
      ...base,
    }),
  );
  await ok(
    db.from('brands').insert({
      id: ids.soldBrand,
      slug: `e2e-rb-sold-${tag}`,
      name: `E2E Sold Brand ${tag}`,
      ...approved,
      ...base,
    }),
  );
  await ok(
    db.from('products').insert({
      id: ids.soldProduct,
      external_id: `e2e-rb-s-${tag}`,
      name: `E2E Sold Product ${tag}`,
      brand_id: ids.soldBrand,
      ...approved,
      ...base,
    }),
  );
  await ok(
    db.from('brand_ownership').insert({
      id: ids.soldEdge,
      brand_id: ids.soldBrand,
      company_id: ids.coB,
      relation: 'owner',
      valid_from: '2010-01-01',
      ...approved,
      ...base,
    }),
  );
  const cands = await ok(
    db
      .from('match_candidates')
      .insert(
        [ids.coA, ids.coB].map((c, i) => ({
          kind: 'brand_company',
          subject_type: 'brands',
          subject_id: ids.brand,
          candidate_type: 'companies',
          candidate_id: c,
          score: i === 0 ? 0.8 : 0.6,
          match_method: 'trigram',
          match_method_version: 'e2e@1',
          reason: `fixture candidate ${i}`,
        })),
      )
      .select('id, candidate_id'),
  );
  candA = cands.find((c) => c.candidate_id === ids.coA)!.id;
  candB = cands.find((c) => c.candidate_id === ids.coB)!.id;
  const q = await ok(
    db
      .from('review_queue')
      .insert({
        item_type: 'brand',
        item_table: 'brands',
        item_id: ids.brand,
        priority: 99,
        reason: 'fixture: no owner',
      })
      .select('id')
      .single(),
  );
  queueId = q.id;
});

test.afterAll(async () => {
  const rowIds = [
    ids.brand,
    ids.coA,
    ids.coB,
    ids.parent,
    ids.product,
    ids.hiddenCo,
    ids.hiddenBrand,
    ids.hiddenProduct,
    ids.hiddenEdge,
    ids.soldBrand,
    ids.soldProduct,
    ids.soldEdge,
  ];
  await db
    .from('audit_log')
    .delete()
    .in('row_id', [...rowIds, String(candA), String(candB), String(queueId)]);
  const edges = await db
    .from('brand_ownership')
    .select('id')
    .in('brand_id', [ids.brand, ids.hiddenBrand, ids.soldBrand]);
  const edgeIds = (edges.data ?? []).map((e) => e.id);
  if (edgeIds.length) {
    await db.from('audit_log').delete().in('row_id', edgeIds);
    await db.from('review_queue').delete().in('item_id', edgeIds);
    await db.from('edge_sources').delete().in('brand_ownership_id', edgeIds);
  }
  await db
    .from('review_queue')
    .delete()
    .in('item_id', [ids.brand, String(candA), String(candB)]);
  await db
    .from('brand_ownership')
    .delete()
    .in('brand_id', [ids.brand, ids.hiddenBrand, ids.soldBrand]);
  await db.from('match_candidates').delete().eq('subject_id', ids.brand);
  await db
    .from('review_queue')
    .delete()
    .in('item_id', [ids.hiddenCo, ids.hiddenBrand, ids.soldBrand]);
  await db.from('products').delete().in('id', [ids.product, ids.hiddenProduct, ids.soldProduct]);
  await db.from('brands').delete().in('id', [ids.brand, ids.hiddenBrand, ids.soldBrand]);
  await db.from('company_ownership').delete().eq('parent_company_id', ids.parent);
  await db.from('companies').delete().in('id', [ids.coA, ids.coB, ids.parent, ids.hiddenCo]);
});

test.describe('admin', () => {
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test('accepting a candidate approves its edge, supersedes the other and shows the chain', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto(`/admin/review/brand/${ids.brand}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('brand-review-title')).toHaveText(`E2E Brand ${tag}`, {
      timeout: 20_000,
    });
    await expect(page.getByTestId(`brand-review-candidate-${candA}`)).toBeVisible();
    await expect(page.getByTestId(`brand-review-candidate-${candB}`)).toBeVisible();
    await expect(page.getByTestId('brand-review-userview-chain')).toHaveText('No owner shown.');
    await page.screenshot({ path: '.screenshots/p54-brand-fixture.png' });

    await tap(page.getByTestId(`brand-review-candidate-accept-${candA}`));
    await expect(page.getByTestId('brand-review-confirm')).toBeVisible();
    await page.screenshot({ path: '.screenshots/p54-brand-confirm.png' });
    await tap(page.getByTestId('brand-review-confirm-ok'));
    await expect(page.getByTestId('brand-review-confirm')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('brand-review-userview-chain')).toContainText(
      `E2E Owner A ${tag} → E2E Parent ${tag}`,
      { timeout: 20_000 },
    );
    await expect(page.getByTestId('admin-toast')).toContainText('Accepted');
    await page.screenshot({ path: '.screenshots/p54-brand-accepted.png' });

    // The database agrees.
    const edge = await ok(
      db
        .from('brand_ownership')
        .select('id, company_id, review_status')
        .eq('brand_id', ids.brand)
        .single(),
    );
    expect(edge).toMatchObject({ company_id: ids.coA, review_status: 'approved' });
    const cands = await ok(
      db.from('match_candidates').select('id, status').eq('subject_id', ids.brand),
    );
    expect(Object.fromEntries(cands.map((c) => [c.id, c.status]))).toMatchObject({
      [candA]: 'accepted',
      [candB]: 'superseded',
    });
    const q = await ok(db.from('review_queue').select('status').eq('id', queueId).single());
    expect(q.status).not.toBe('open');
    const admin = await ok(db.from('profiles').select('id').eq('role', 'admin').limit(50));
    const audit = await ok(db.from('audit_log').select('actor_id').eq('row_id', edge.id));
    expect(audit.length).toBeGreaterThan(0);
    expect(admin.map((a) => a.id)).toContain(audit[0]!.actor_id);

    // Anon sees the new chain through get_product.
    const { data } = await anon.rpc('get_product', { p_id: ids.product });
    expect((data?.[0]?.chain as { name: string }[]).map((c) => c.name)).toEqual([
      `E2E Owner A ${tag}`,
      `E2E Parent ${tag}`,
    ]);

    // Closing the owner as wrong needs a note, then leaves the brand without one.
    await tap(page.getByTestId(`brand-review-edge-close-${edge.id}`));
    await tap(page.getByTestId('brand-review-confirm-ok'));
    await expect(page.getByTestId('brand-review-confirm-error')).toBeVisible();
    await page.getByTestId('brand-review-confirm-note').fill('e2e: wrong owner');
    await tap(page.getByTestId('brand-review-confirm-ok'));
    await expect(page.getByTestId('brand-review-userview-chain')).toHaveText('No owner shown.', {
      timeout: 20_000,
    });
    expect(consoleErrors).toEqual([]);
  });

  test('an owner whose company is pending stays hidden until the company is approved', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    const anonChain = async () => {
      const { data, error } = await anon.rpc('get_product', { p_id: ids.hiddenProduct });
      if (error) throw new Error(error.message);
      return {
        relation: data?.[0]?.owner_relation ?? null,
        names: (data?.[0]?.chain as { name: string }[]).map((c) => c.name),
      };
    };
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto(`/admin/review/brand/${ids.hiddenBrand}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId(`brand-review-edge-hidden-${ids.hiddenEdge}`)).toContainText(
      'pending: the owner stays hidden',
      { timeout: 20_000 },
    );

    // Approving the edge says the owner stays hidden, and it does.
    await tap(page.getByTestId(`brand-review-edge-approve-${ids.hiddenEdge}`));
    await expect(page.getByTestId('brand-review-confirm')).toContainText(
      'the owner stays hidden until the company is approved',
    );
    await page.screenshot({ path: '.screenshots/p5b1-brand-confirm.png' });
    await tap(page.getByTestId('brand-review-confirm-ok'));
    await expect(page.getByTestId('brand-review-confirm')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('brand-review-userview-chain')).toHaveText('No owner shown.', {
      timeout: 20_000,
    });
    await expect(page.getByTestId(`brand-review-edge-hidden-${ids.hiddenEdge}`)).toBeVisible();
    await page.screenshot({ path: '.screenshots/p5b1-brand-approved-hidden.png' });
    expect(await anonChain()).toEqual({ relation: null, names: [] });

    // The link opens the company; approving it shows the owner.
    await tap(page.getByTestId(`brand-review-edge-company-${ids.hiddenEdge}`));
    await expect(page).toHaveURL(new RegExp(`/admin/review/company/${ids.hiddenCo}`));
    await expect(page.getByTestId('company-review-title')).toHaveText(`E2E Hidden Owner ${tag}`, {
      timeout: 20_000,
    });
    await tap(page.getByTestId('company-review-approve'));
    await tap(page.getByTestId('company-review-confirm-ok'));
    await expect(page.getByTestId('company-review-confirm')).toHaveCount(0, { timeout: 20_000 });
    expect(await anonChain()).toEqual({ relation: 'owner', names: [`E2E Hidden Owner ${tag}`] });

    // Rejecting the company says the brand loses its owner, and it does (the edge stays).
    await tap(page.getByTestId('company-review-reject'));
    await expect(page.getByTestId('company-review-confirm')).toContainText(
      '1 brand loses its visible owner',
    );
    await page.screenshot({ path: '.screenshots/p5b1-company-reject-confirm.png' });
    await tap(page.getByTestId('company-review-confirm-ok'));
    await expect(page.getByTestId('company-review-confirm')).toHaveCount(0, { timeout: 20_000 });
    expect(await anonChain()).toEqual({ relation: null, names: [] });
    const edge = await ok(
      db.from('brand_ownership').select('review_status').eq('id', ids.hiddenEdge).single(),
    );
    expect(edge.review_status).toBe('approved');
    const search = await anon.rpc('search_products', { q: `E2E Hidden Product ${tag}` });
    const found = (search.data ?? []) as {
      product_id: string;
      owner_company_slug: string | null;
    }[];
    expect(found.map((r) => r.product_id)).toContain(ids.hiddenProduct);
    expect(found.find((r) => r.product_id === ids.hiddenProduct)?.owner_company_slug).toBeNull();
    expect(consoleErrors).toEqual([]);
  });

  test("a sold brand's ownership is ended on a date with a citation and stays as history", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto(`/admin/review/brand/${ids.soldBrand}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('brand-review-userview-chain')).toContainText(
      `E2E Owner B ${tag}`,
      { timeout: 20_000 },
    );

    await tap(page.getByTestId(`brand-review-edge-end-${ids.soldEdge}`));
    await expect(page.getByTestId('brand-review-end')).toContainText('goes back to the queue');
    // No date, then a date before the start: refused in the form.
    await tap(page.getByTestId('brand-review-end-submit'));
    await expect(page.getByTestId('brand-review-end-error')).toContainText('YYYY-MM-DD');
    await page.getByTestId('brand-review-end-date').fill('2009-12-31');
    await page.getByTestId('brand-review-end-url').fill(saleUrl);
    await tap(page.getByTestId('brand-review-end-submit'));
    await expect(page.getByTestId('brand-review-end-error')).toContainText('2010-01-01');
    await page.getByTestId('brand-review-end-date').fill('2024-05-31');
    await page.getByTestId('brand-review-end-note').fill('e2e: sold');
    await page.screenshot({ path: '.screenshots/p5b18-brand-end-dialog.png' });
    await tap(page.getByTestId('brand-review-end-submit'));
    await expect(page.getByTestId('brand-review-end')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId(`brand-review-edge-${ids.soldEdge}`)).toContainText(
      'ended 2024-05-31',
      { timeout: 20_000 },
    );
    await expect(page.getByTestId('brand-review-userview-chain')).toHaveText('No owner shown.', {
      timeout: 20_000,
    });
    await expect(page.getByTestId('brand-review-queue')).toContainText('ended on 2024-05-31');
    await expect(page.getByTestId('brand-review-add-owner')).toBeEnabled();
    await page.screenshot({ path: '.screenshots/p5b18-brand-ended.png' });

    // The database agrees: still approved, with the end date; the brand is queued again; the
    // audit row names the admin and keeps the citation.
    const edge = await ok(
      db.from('brand_ownership').select('review_status, valid_to').eq('id', ids.soldEdge).single(),
    );
    expect(edge).toEqual({ review_status: 'approved', valid_to: '2024-05-31' });
    const q = await ok(
      db
        .from('review_queue')
        .select('item_type, status')
        .eq('item_table', 'brands')
        .eq('item_id', ids.soldBrand),
    );
    expect(q).toEqual([{ item_type: 'brand', status: 'open' }]);
    const audit = await ok(
      db.from('audit_log').select('actor_id, changes, note').eq('row_id', ids.soldEdge),
    );
    expect(audit).toHaveLength(1);
    expect((audit[0]!.changes as { citation_url?: string }).citation_url).toBe(saleUrl);
    const admin = await ok(db.from('profiles').select('id').eq('role', 'admin').limit(50));
    expect(admin.map((a) => a.id)).toContain(audit[0]!.actor_id);
    const { data } = await anon.rpc('get_product', { p_id: ids.soldProduct });
    expect(data?.[0]?.chain).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('a real brand from the queue opens read only, with next and previous', async ({ page }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto('/admin/review', { waitUntil: 'networkidle' });
    await tap(page.getByTestId('queue-filter-chip-brand'));
    const rows = page.locator('[data-testid^="queue-table-row-"]');
    await expect(rows.first()).toBeVisible({ timeout: 20_000 });
    await tap(rows.first());
    await expect(page).toHaveURL(/\/admin\/review\/brand\//);
    await expect(page.getByTestId('brand-review-facts')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('brand-review-candidates')).toBeVisible();
    await expect(page.getByTestId('brand-review-next')).toBeEnabled({ timeout: 30_000 });
    const before = page.url();
    await tap(page.getByTestId('brand-review-next'));
    await expect(page).not.toHaveURL(before);
    await expect(page.getByTestId('brand-review-facts')).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: '.screenshots/p54-brand-real.png' });
    expect(consoleErrors).toEqual([]);
  });
});
