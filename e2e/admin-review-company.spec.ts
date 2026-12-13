// The company review screen (P5.6) at desktop width. Decisions are made only on fixture rows
// created here under the `fixture` source and deleted afterwards; a real company is opened read only.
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
const ids = {
  co: randomUUID(),
  parent: randomUUID(),
  edge: randomUUID(),
  cert: randomUUID(),
  score: randomUUID(),
  event: randomUUID(),
};
const slug = `e2e-rc-${tag}`;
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
    method: 'api',
    method_version: 'fixture@e2e',
  };
  const legacy = { ...base, method: 'legacy-import' };
  const approved = {
    review_status: 'approved',
    reviewed_at: new Date().toISOString(),
    decision_method: 'auto',
  };
  await ok(
    db.from('companies').insert([
      { id: ids.co, slug, name: `E2E Company ${tag}`, ...approved, ...base },
      { id: ids.parent, slug: `${slug}-p`, name: `E2E Parent ${tag}`, ...approved, ...base },
    ]),
  );
  await ok(
    db.from('company_ownership').insert({
      id: ids.edge,
      parent_company_id: ids.parent,
      child_company_id: ids.co,
      relation: 'subsidiary',
      ...base,
    }),
  );
  await ok(
    db.from('certifications').insert({
      id: ids.cert,
      company_id: ids.co,
      scheme: 'b_corp',
      ...legacy,
    }),
  );
  await ok(
    db.from('company_scores').insert({
      id: ids.score,
      company_id: ids.co,
      category: 'environment',
      rating: 'Good',
      ...legacy,
    }),
  );
  await ok(
    db.from('company_events').insert({
      id: ids.event,
      company_id: ids.co,
      kind: 'award',
      title: `E2E award ${tag}`,
      ...legacy,
    }),
  );
  const rows = await ok(
    db
      .from('review_queue')
      .insert(
        [
          { item_type: 'company_ownership', item_table: 'company_ownership', item_id: ids.edge },
          { item_type: 'legacy_fact', item_table: 'certifications', item_id: ids.cert },
          { item_type: 'legacy_fact', item_table: 'company_scores', item_id: ids.score },
          { item_type: 'legacy_fact', item_table: 'company_events', item_id: ids.event },
        ].map((r) => ({ ...r, priority: 99, reason: 'fixture' })),
      )
      .select('id'),
  );
  queueIds.push(...rows.map((r) => r.id));
});

test.afterAll(async () => {
  const rowIds = [ids.co, ids.parent, ids.edge, ids.cert, ids.score, ids.event];
  await db.from('audit_log').delete().in('row_id', rowIds);
  await db.from('review_queue').delete().in('item_id', rowIds);
  await db.from('certifications').delete().eq('id', ids.cert);
  await db.from('company_scores').delete().eq('id', ids.score);
  await db.from('company_events').delete().eq('id', ids.event);
  await db.from('edge_sources').delete().eq('company_ownership_id', ids.edge);
  await db.from('company_ownership').delete().eq('id', ids.edge);
  await db.from('companies').delete().in('id', [ids.co, ids.parent]);
});

test.describe('admin', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('approving the parent edge and dismissing legacy facts resolves rows and audits them', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto(`/admin/review/company/${ids.co}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('company-review-title')).toHaveText(`E2E Company ${tag}`, {
      timeout: 20_000,
    });
    await expect(page.getByTestId(`company-review-edge-${ids.edge}`)).toBeVisible();
    await expect(page.getByTestId(`company-review-fact-${ids.cert}`)).toBeVisible();
    await expect(page.getByTestId(`company-review-fact-${ids.score}`)).toBeVisible();
    await expect(page.getByTestId(`company-review-fact-approve-${ids.score}`)).toHaveCount(0);
    await page.screenshot({ path: '.screenshots/p56-company-fixture.png' });

    // P5B.1: the reject dialog says what users lose; this company owns no brands.
    await tap(page.getByTestId('company-review-reject'));
    await expect(page.getByTestId('company-review-confirm')).toContainText(
      'It owns no brands, so no brand loses its owner.',
    );
    await tap(page.getByTestId('company-review-confirm-cancel'));
    await expect(page.getByTestId('company-review-confirm')).toHaveCount(0);

    // Before: anon sees no parent.
    const before = await anon.rpc('get_company', { p_slug: slug });
    expect(before.data?.[0]?.parents).toEqual([]);

    // Approve the parent edge.
    await tap(page.getByTestId(`company-review-edge-approve-${ids.edge}`));
    await tap(page.getByTestId('company-review-confirm-ok'));
    await expect(page.getByTestId('company-review-confirm')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('company-review-chain')).toContainText(`E2E Parent ${tag}`, {
      timeout: 20_000,
    });

    // Dismiss the certification: a note is required.
    await tap(page.getByTestId(`company-review-fact-dismiss-${ids.cert}`));
    await tap(page.getByTestId('company-review-confirm-ok'));
    await expect(page.getByTestId('company-review-confirm-error')).toBeVisible();
    await page.getByTestId('company-review-confirm-note').fill('e2e: no evidence');
    await tap(page.getByTestId('company-review-confirm-ok'));
    await expect(page.getByTestId('company-review-confirm')).toHaveCount(0, { timeout: 20_000 });

    // Approve the event; dismiss every legacy score of this company.
    await tap(page.getByTestId(`company-review-fact-approve-${ids.event}`));
    await page.getByTestId('company-review-confirm-note').fill('e2e: checked');
    await tap(page.getByTestId('company-review-confirm-ok'));
    await expect(page.getByTestId('company-review-confirm')).toHaveCount(0, { timeout: 20_000 });
    await tap(page.getByTestId('company-review-dismiss-scores'));
    await expect(page.getByTestId('company-review-confirm-note')).toHaveValue(/Phase 7/);
    await page.screenshot({ path: '.screenshots/p56-company-confirm.png' });
    await tap(page.getByTestId('company-review-confirm-ok'));
    await expect(page.getByTestId('company-review-dismiss-scores')).toHaveCount(0, {
      timeout: 20_000,
    });
    await page.screenshot({ path: '.screenshots/p56-company-decided.png' });

    // The database agrees.
    const edge = await ok(
      db.from('company_ownership').select('review_status, reviewed_by').eq('id', ids.edge).single(),
    );
    expect(edge.review_status).toBe('approved');
    const cert = await ok(
      db.from('certifications').select('review_status').eq('id', ids.cert).single(),
    );
    const score = await ok(
      db.from('company_scores').select('review_status').eq('id', ids.score).single(),
    );
    const event = await ok(
      db.from('company_events').select('review_status').eq('id', ids.event).single(),
    );
    expect([cert.review_status, score.review_status, event.review_status]).toEqual([
      'rejected',
      'rejected',
      'approved',
    ]);
    const q = await ok(db.from('review_queue').select('status').in('id', queueIds));
    expect(q.every((r) => r.status !== 'open')).toBe(true);
    const admins = await ok(db.from('profiles').select('id').eq('role', 'admin').limit(50));
    for (const rowId of [ids.edge, ids.cert, ids.score, ids.event]) {
      const audit = await ok(db.from('audit_log').select('actor_id').eq('row_id', rowId));
      expect(audit).toHaveLength(1);
      expect(admins.map((a) => a.id)).toContain(audit[0]!.actor_id);
    }

    // Anon sees the parent through get_company, and neither the dismissed certification nor score.
    const after = await anon.rpc('get_company', { p_slug: slug });
    expect((after.data?.[0]?.parents as { name: string }[]).map((p) => p.name)).toEqual([
      `E2E Parent ${tag}`,
    ]);
    const certs = await anon.from('certifications').select('id').eq('id', ids.cert);
    expect(certs.data).toEqual([]);
    const scores = await anon.from('company_scores').select('id').eq('id', ids.score);
    expect(scores.data).toEqual([]);
    const events = await anon.from('company_events').select('id').eq('id', ids.event);
    expect(events.data).toHaveLength(1);
    expect(consoleErrors).toEqual([]);
  });

  test('a real company from the queue opens read only', async ({ page }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto('/admin/review', { waitUntil: 'networkidle' });
    await tap(page.getByTestId('queue-filter-chip-legacy_fact'));
    await tap(page.getByTestId('queue-legacy-chip-legacy_fact:companies'));
    const rows = page.locator('[data-testid^="queue-table-row-"]');
    await expect(rows.first()).toBeVisible({ timeout: 20_000 });
    await page.waitForLoadState('networkidle');
    await expect(rows.filter({ hasText: 'brand' })).toHaveCount(0, { timeout: 20_000 });
    const company = rows.first();
    await tap(company);
    await expect(page).toHaveURL(/\/admin\/review\/company\//);
    await expect(page.getByTestId('company-review-facts')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('company-review-parents')).toBeVisible();
    await expect(page.getByTestId('company-review-scores')).toBeVisible();
    await page.screenshot({ path: '.screenshots/p56-company-real.png' });
    expect(consoleErrors).toEqual([]);
  });
});
