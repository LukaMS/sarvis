// The score review screen (P7.11) at desktop width. Everything is made here on the local stack under
// the `fixture` source (slugs `e2e-rs-`, caught by the stale sweep if a run is interrupted) and removed
// afterwards: a company with a subsidiary, brands and products, a pending score event, and a second
// company whose event is rejected.
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { localAdminEnv } from '../scripts/dev-create-test-user';
import { collectConsoleErrors, tap } from './helpers';
import { ADMIN_STORAGE_STATE } from './users';

test.use({ viewport: { width: 1280, height: 800 } });

const { url, key } = localAdminEnv();
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const tag = randomUUID().slice(0, 8);
const id = () => randomUUID();
const A = { id: id(), slug: `e2e-rs-${tag}-a`, name: `E2E Scored ${tag}` };
const SUB = { id: id(), slug: `e2e-rs-${tag}-s`, name: `E2E Scored Sub ${tag}` };
const REJ = { id: id(), slug: `e2e-rs-${tag}-r`, name: `E2E Rejected ${tag}` };
const rubricId = id();
const docIds = [id(), id(), id()];
const brandIds = [id(), id()];
const productIds = [id(), id()];
const eventIds: string[] = [];
/** Sarvis's own wording carries its label, and isn't shown as a quote (P7.51, D-201). */
const OWN_WORDS = "Sarvis's summary of the release: E2E the company agreed to end it.";
const CATS = ['environment', 'labour', 'animal_welfare', 'politics_tax', 'human_rights'];

async function ok<T>(
  p: PromiseLike<{ data: T; error: { message: string } | null }>,
  what: string,
): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data as NonNullable<T>;
}

let sourceId = 0;
let base: Record<string, unknown> = {};

/** A pending event for a company: one row per category, `docs` citations each (3 on environment). */
async function makeEvent(companyId: string, ratings: string[]): Promise<string> {
  const event = await ok(
    db
      .from('score_events')
      .insert({ company_id: companyId, rubric_id: rubricId })
      .select('id')
      .single(),
    'event',
  );
  eventIds.push(event.id);
  for (const [i, category] of CATS.entries()) {
    const row = await ok(
      db
        .from('company_scores')
        .insert({
          company_id: companyId,
          rubric_id: rubricId,
          event_id: event.id,
          category,
          rating: ratings[i],
          rationale: `E2E why ${category} is ${ratings[i]}.`,
          confidence: 0.7,
          model: 'e2e-model',
          method: 'ai',
          method_version: 'score-category-v1',
          source_id: sourceId,
          fetched_at: new Date().toISOString(),
        })
        .select('id')
        .single(),
      'score',
    );
    const docs = category === 'environment' ? docIds : docIds.slice(0, 2);
    await ok(
      db.from('score_citations').insert(
        docs.map((d, n) => ({
          score_id: row.id,
          document_id: d,
          quote: category === 'politics_tax' && n === 1 ? OWN_WORDS : `E2E quote ${category} ${n}`,
          stance: ratings[i] === 'Poor' ? 'supports_poor' : 'supports_good',
          added_by_method: 'ai',
        })),
      ),
      'citations',
    );
  }
  await ok(
    db.from('review_queue').insert({
      item_type: 'company_score',
      item_table: 'score_events',
      item_id: event.id,
      priority: 99,
      reason: 'fixture',
    }),
    'queue',
  );
  return event.id;
}

async function clean() {
  const companyIds = [A.id, SUB.id, REJ.id];
  const scores =
    (await db.from('company_scores').select('id').in('company_id', companyIds)).data ?? [];
  const scoreIds = scores.map((r) => r.id);
  const cits = scoreIds.length
    ? ((await db.from('score_citations').select('id').in('score_id', scoreIds)).data ?? [])
    : [];
  const auditIds = [...scoreIds, ...eventIds, ...cits.map((c) => String(c.id)), ...companyIds];
  await db.from('audit_log').delete().in('row_id', auditIds);
  await db
    .from('review_queue')
    .delete()
    .in('item_id', [...eventIds, ...scoreIds]);
  if (scoreIds.length) await db.from('score_citations').delete().in('score_id', scoreIds);
  await db.from('company_scores').delete().in('company_id', companyIds);
  await db.from('score_events').delete().in('company_id', companyIds);
  await db.from('products').delete().in('id', productIds);
  await db.from('brand_ownership').delete().in('brand_id', brandIds);
  await db.from('brands').delete().in('id', brandIds);
  await db.from('company_ownership').delete().eq('child_company_id', SUB.id);
  await db.from('documents').delete().in('id', docIds);
  await db.from('rubrics').delete().eq('id', rubricId);
  await db.from('companies').delete().in('id', companyIds);
}

test.beforeAll(async () => {
  const src = await ok(db.from('sources').select('id').eq('key', 'fixture').single(), 'source');
  sourceId = src.id;
  const now = new Date().toISOString();
  base = { source_id: sourceId, fetched_at: now, method: 'api', method_version: 'fixture@e2e' };
  const approved = { review_status: 'approved', reviewed_at: now, decision_method: 'auto' };
  try {
    await ok(
      db.from('companies').insert([A, SUB, REJ].map((c) => ({ ...c, ...approved, ...base }))),
      'companies',
    );
    await ok(
      db.from('company_ownership').insert({
        parent_company_id: A.id,
        child_company_id: SUB.id,
        relation: 'subsidiary',
        ...approved,
        ...base,
      }),
      'edge',
    );
    await ok(
      db.from('brands').insert(
        brandIds.map((b, i) => ({
          id: b,
          slug: `e2e-rs-${tag}-b${i}`,
          name: `E2E Brand ${i} ${tag}`,
          ...approved,
          ...base,
        })),
      ),
      'brands',
    );
    await ok(
      db.from('brand_ownership').insert(
        brandIds.map((b, i) => ({
          brand_id: b,
          company_id: i === 0 ? A.id : SUB.id,
          relation: 'owner',
          ...approved,
          ...base,
        })),
      ),
      'brand owners',
    );
    await ok(
      db.from('products').insert(
        productIds.map((p, i) => ({
          id: p,
          external_id: `e2e-rs-${tag}-${i}`,
          name: `E2E Product ${i} ${tag}`,
          brand_id: brandIds[i],
          status: 'active',
          ...approved,
          ...base,
        })),
      ),
      'products',
    );
    await ok(
      db.from('rubrics').insert({
        id: rubricId,
        version: `v9${Math.floor(Math.random() * 90000 + 10000)}`,
        categories: { environment: 'test' },
        grade_thresholds: [
          [95, 'A+'],
          [90, 'A'],
          [85, 'A-'],
          [80, 'B+'],
          [75, 'B'],
          [70, 'B-'],
          [60, 'C+'],
          [50, 'C'],
          [40, 'C-'],
          [30, 'D+'],
          [20, 'D'],
          [10, 'D-'],
          [0, 'F'],
        ],
        evidence_rules: 'Fixture.',
        published_at: now,
      }),
      'rubric',
    );
    await ok(
      db.from('documents').insert(
        docIds.map((d, i) => ({
          id: d,
          url: `https://example.org/e2e-${tag}/doc${i}`,
          url_normalized: `https://example.org/e2e-${tag}/doc${i}`,
          kind: 'report',
          title: `E2E Document ${i} ${tag}`,
          publisher: `E2E Publisher ${i}`,
          published_at: '2026-02-10T00:00:00Z',
          ...base,
          method: 'manual',
        })),
      ),
      'documents',
    );
    await makeEvent(A.id, ['Good', 'Mixed', 'Poor', 'Mixed', 'Good']);
    await makeEvent(REJ.id, ['Good', 'Good', 'Good', 'Mixed', 'Mixed']);
  } catch (e) {
    await clean();
    throw e;
  }
});

test.afterAll(clean);

test.describe('admin', () => {
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test('review, edit, remove a source and approve; a second event shows the differences', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors = collectConsoleErrors(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();

    // The queue lists the company with its score chip and opens the score screen.
    await page.goto('/admin/review', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('queue-filter-chip-company_score')).toBeVisible({
      timeout: 20_000,
    });
    await tap(page.getByTestId('queue-filter-chip-company_score'));
    await page.getByTestId('queue-filter-search').fill(A.slug);
    await tap(page.getByTestId(`queue-table-row-company-${A.id}`));
    await expect(page.getByTestId('admin-score-review')).toHaveText(`Scores · ${A.name}`, {
      timeout: 20_000,
    });

    await expect(page.getByTestId('score-review-coverage')).toContainText('Covers 2 products', {
      timeout: 20_000,
    });
    await expect(page.getByTestId('score-review-coverage')).toContainText(SUB.name);
    await expect(page.getByTestId('score-review-facts')).toContainText('e2e-model');
    await expect(page.getByTestId('score-review-facts')).toContainText('score-category-v1');
    for (const c of CATS) await expect(page.getByTestId(`score-cat-${c}`)).toBeVisible();
    await expect(page.getByTestId('score-cat-environment-rating')).toHaveText('Good');
    await expect(
      page
        .getByTestId('score-cat-environment')
        .locator('[data-testid^="score-cit-"][data-testid$="-remove"]'),
    ).toHaveCount(3);
    await expect(page.getByTestId('score-cat-environment-change')).toHaveCount(0);
    const quotes = page
      .getByTestId('score-cat-politics_tax')
      .locator('[data-testid^="score-cit-"][data-testid$="-quote"]');
    await expect(quotes).toHaveText(['“E2E quote politics_tax 0”', OWN_WORDS]);
    await expect(page.getByTestId('score-review-overall-new')).toContainText('60');
    await expect(page.getByTestId('score-review-overall-published')).toHaveText(
      'Nothing published yet.',
    );
    await page.screenshot({ path: '.screenshots/p711-score-unpublished.png' });

    // Remove one of environment's three sources.
    const removes = page.getByTestId('score-cat-environment').locator('[data-testid$="-remove"]');
    await tap(removes.first());
    await tap(page.getByTestId('score-review-confirm-ok'));
    await expect(page.getByTestId('score-review-confirm')).toHaveCount(0, { timeout: 20_000 });
    await expect(removes).toHaveCount(2, { timeout: 20_000 });

    // Edit labour from Mixed to Poor.
    await tap(page.getByTestId('score-cat-labour-edit'));
    await tap(page.getByTestId('score-edit-Poor'));
    await tap(page.getByTestId('score-edit-save'));
    await expect(page.getByTestId('score-edit')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('score-cat-labour-rating')).toHaveText('Poor', {
      timeout: 20_000,
    });

    // Approve: the confirm step names the product count.
    await tap(page.getByTestId('score-approve'));
    await expect(page.getByTestId('score-review-confirm')).toContainText('2 products');
    await tap(page.getByTestId('score-review-confirm-ok'));
    await expect(page.getByTestId('score-review-decided')).toContainText('approved', {
      timeout: 20_000,
    });
    await expect(page.getByTestId('score-approve')).toHaveCount(0);

    const rows = await ok(
      db
        .from('company_scores')
        .select('category, rating, score, grade, review_status')
        .eq('company_id', A.id)
        .eq('review_status', 'approved'),
      'approved rows',
    );
    expect(rows.length).toBe(6);
    // Good, Poor, Poor, Mixed, Good: 250 / 5 = 50.
    expect(rows.find((r) => r.category === 'overall')).toMatchObject({ score: 50, grade: 'C' });

    // The public company page shows the result.
    await page.goto(`/company/${A.slug}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('company-rating')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('company-rating-grade')).toHaveText('C');
    await expect(page.getByTestId('company-rating-labour-pill')).toHaveText('Poor');

    // A newer event, compared with the published version.
    await makeEvent(A.id, ['Poor', 'Poor', 'Poor', 'Mixed', 'Good']);
    await page.goto(`/admin/review/score/${A.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('score-cat-environment-change')).toHaveText('Changed', {
      timeout: 20_000,
    });
    await expect(page.getByTestId('score-cat-labour-change')).toHaveText('Unchanged');
    await expect(page.getByTestId('score-cat-environment-published')).toContainText('Good');
    await expect(page.getByTestId('score-review-overall-published')).toContainText('50');
    await page.screenshot({ path: '.screenshots/p711-score-published.png' });

    expect(errors).toEqual([]);
  });

  test('rejecting needs a note and keeps the rows as rejected', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectConsoleErrors(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto(`/admin/review/score/${REJ.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-score-review')).toHaveText(`Scores · ${REJ.name}`, {
      timeout: 20_000,
    });
    await tap(page.getByTestId('score-reject'));
    await tap(page.getByTestId('score-review-confirm-ok'));
    await expect(page.getByTestId('score-review-confirm-error')).toBeVisible();
    await page.getByTestId('score-review-confirm-note').fill('e2e: not enough support');
    await tap(page.getByTestId('score-review-confirm-ok'));
    await expect(page.getByTestId('score-review-decided')).toContainText('rejected', {
      timeout: 20_000,
    });
    const rows = await ok(
      db.from('company_scores').select('review_status').eq('company_id', REJ.id),
      'rows',
    );
    expect(rows.length).toBe(5);
    expect(new Set(rows.map((r) => r.review_status))).toEqual(new Set(['rejected']));
    expect(errors).toEqual([]);
  });
});
