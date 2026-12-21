// The article review screen (P7.13) at desktop width. Everything is made here on the local stack under
// the `fixture` source (slugs `e2e-ra-`, caught by the stale sweep if a run is interrupted) and removed
// afterwards: a company with a brand, a second company, and article links in every state.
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
const A = { id: randomUUID(), slug: `e2e-ra-${tag}-a`, name: `E2E Foods ${tag}` };
const C = { id: randomUUID(), slug: `e2e-ra-${tag}-c`, name: `E2E Grocers ${tag}` };
const B = { id: randomUUID(), slug: `e2e-ra-${tag}-b`, name: `E2E Snacks ${tag}` };

type Key = 'strike' | 'recycle' | 'spill' | 'merger' | 'award' | 'quarter' | 'offtopic';
const LINKS: Record<
  Key,
  {
    title: string;
    publisher: string;
    at: string;
    of: { company_id?: string; brand_id?: string };
    stance: string;
    categories: string[];
    relevance: number;
    auto?: boolean;
  }
> = {
  strike: {
    title: `Workers at E2E Foods ${tag} plant walk out over pay`,
    publisher: 'E2E Times',
    at: '2026-12-10',
    of: { company_id: A.id },
    stance: 'bad',
    categories: ['labour'],
    relevance: 0.96,
  },
  recycle: {
    title: `E2E Snacks ${tag} moves to recyclable bags`,
    publisher: 'E2E Post',
    at: '2026-12-08',
    of: { brand_id: B.id },
    stance: 'good',
    categories: ['environment'],
    relevance: 0.88,
  },
  spill: {
    title: `River clean-up after a spill near an E2E Foods ${tag} warehouse`,
    publisher: 'E2E Times',
    at: '2026-12-05',
    of: { company_id: A.id },
    stance: 'neutral',
    categories: [],
    relevance: 0.74,
  },
  merger: {
    title: `E2E Grocers ${tag} fined over misleading prices`,
    publisher: 'E2E Post',
    at: '2026-12-01',
    of: { company_id: C.id },
    stance: 'bad',
    categories: ['politics_tax', 'human_rights'],
    relevance: 0.91,
  },
  award: {
    title: `E2E Grocers ${tag} wins a food bank award`,
    publisher: 'E2E Post',
    at: '2026-11-20',
    of: { company_id: C.id },
    stance: 'good',
    categories: [],
    relevance: 0.8,
  },
  quarter: {
    title: `E2E Foods ${tag} reports third-quarter results`,
    publisher: 'E2E Times',
    at: '2026-11-15',
    of: { company_id: A.id },
    stance: 'neutral',
    categories: [],
    relevance: 0.97,
    auto: true,
  },
  offtopic: {
    title: `Ten recipes with E2E Foods ${tag} beans`,
    publisher: 'E2E Kitchen',
    at: '2026-11-10',
    of: { company_id: A.id },
    stance: 'neutral',
    categories: [],
    relevance: 0.95,
    auto: true,
  },
};
const keys = Object.keys(LINKS) as Key[];
const linkIds = {} as Record<Key, number>;
const docUrl = (k: Key) => `https://example.org/e2e-${tag}/${k}`;

async function ok<T>(
  p: PromiseLike<{ data: T; error: { message: string } | null }>,
  what: string,
): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data as NonNullable<T>;
}

const statusOf = async (k: Key) =>
  ok(
    db
      .from('document_entities')
      .select('review_status, decision_method, reviewed_by, stance, categories, method')
      .eq('id', linkIds[k])
      .single(),
    k,
  );

async function clean() {
  const ids = Object.values(linkIds).map(String);
  if (ids.length) {
    await db.from('audit_log').delete().eq('table_name', 'document_entities').in('row_id', ids);
    await db.from('review_queue').delete().eq('item_table', 'document_entities').in('item_id', ids);
  }
  // The links go with their documents.
  await db.from('documents').delete().in('url_normalized', keys.map(docUrl));
  await db.from('brand_ownership').delete().eq('brand_id', B.id);
  await db.from('brands').delete().eq('id', B.id);
  await db.from('companies').delete().in('id', [A.id, C.id]);
}

test.beforeAll(async () => {
  const src = await ok(db.from('sources').select('id').eq('key', 'fixture').single(), 'source');
  const now = new Date().toISOString();
  const base = { source_id: src.id, fetched_at: now, method: 'api', method_version: 'fixture@e2e' };
  const approved = { review_status: 'approved', reviewed_at: now, decision_method: 'auto' };
  try {
    await ok(
      db.from('companies').insert([A, C].map((c) => ({ ...c, ...approved, ...base }))),
      'companies',
    );
    await ok(db.from('brands').insert({ ...B, ...approved, ...base }), 'brand');
    await ok(
      db
        .from('brand_ownership')
        .insert({ brand_id: B.id, company_id: A.id, relation: 'owner', ...approved, ...base }),
      'brand owner',
    );
    const docs = await ok(
      db
        .from('documents')
        .insert(
          keys.map((k) => ({
            url: docUrl(k),
            url_normalized: docUrl(k),
            kind: 'news',
            title: LINKS[k].title,
            publisher: LINKS[k].publisher,
            domain: 'example.org',
            published_at: `${LINKS[k].at}T00:00:00Z`,
            ...base,
          })),
        )
        .select('id, url'),
      'documents',
    );
    for (const k of keys) {
      const l = LINKS[k];
      const row = await ok(
        db
          .from('document_entities')
          .insert({
            document_id: docs.find((d) => d.url === docUrl(k))?.id,
            ...l.of,
            relevance: l.relevance,
            stance: l.stance,
            categories: l.categories,
            model: 'e2e/model',
            ...base,
            method: 'ai',
            method_version: 'tag-document-v1',
            ...(l.auto ? approved : {}),
          })
          .select('id')
          .single(),
        `link ${k}`,
      );
      linkIds[k] = row.id;
    }
    await ok(
      db.from('review_queue').insert(
        keys
          .filter((k) => !LINKS[k].auto)
          .map((k) => ({
            item_type: 'document_entity',
            item_table: 'document_entities',
            item_id: String(linkIds[k]),
            reason: 'fixture',
          })),
      ),
      'queue',
    );
  } catch (e) {
    await clean();
    throw e;
  }
});

test.afterAll(clean);

test.describe('admin', () => {
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test('filter, open, approve and reject in bulk, retag, and hide a link the rule showed', async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    const errors = collectConsoleErrors(page);
    // The article itself is a stand-in: nothing leaves this machine.
    await context.route('https://example.org/**', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<title>article</title>' }),
    );
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();

    const rows = page.locator('[data-testid^="articles-table-row-"]');
    const row = (k: Key) => page.getByTestId(`articles-table-row-${linkIds[k]}`);
    const select = (k: Key) => tap(page.getByTestId(`articles-select-${linkIds[k]}`));
    const search = page.getByTestId('articles-filter-search');

    // The queue lists the company under Articles and opens its links.
    await page.goto('/admin/review', { waitUntil: 'networkidle' });
    await tap(page.getByTestId('queue-filter-chip-document_entity'));
    await page.getByTestId('queue-filter-search').fill(C.slug);
    await expect(page.getByTestId(`queue-table-row-company-${C.id}`)).toContainText('2 article');
    await tap(page.getByTestId(`queue-table-row-company-${C.id}`));
    await expect(page.getByTestId('admin-page-articles')).toHaveText(`Articles · ${C.name}`, {
      timeout: 20_000,
    });
    await expect(rows).toHaveCount(2);
    await tap(page.getByTestId('articles-all-companies'));
    await expect(page.getByTestId('admin-page-articles')).toHaveText('Articles');

    // By company, newest first: A's strike (and its brand's link) before C's.
    await search.fill(tag);
    await expect(rows).toHaveCount(5, { timeout: 20_000 });
    expect(await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).toEqual(
      (['strike', 'recycle', 'spill', 'merger', 'award'] as Key[]).map(
        (k) => `articles-table-row-${linkIds[k]}`,
      ),
    );
    await expect(row('recycle')).toContainText(A.name);
    await expect(row('recycle')).toContainText(`Brand: ${B.name}`);
    await expect(row('recycle')).toContainText('E2E Post');
    await expect(row('merger')).toContainText('Politics and tax, Human rights');
    await expect(row('strike')).toContainText('0.96');
    await expect(row('strike')).toContainText('e2e/model');
    await expect(page.getByTestId('articles-approve')).toBeDisabled();
    await page.screenshot({ path: '.screenshots/p713-articles-review.png' });

    // The headline opens the article in a new tab.
    const popup = context.waitForEvent('page');
    await tap(page.getByTestId(`articles-open-${linkIds.strike}`));
    const article = await popup;
    await article.waitForURL(docUrl('strike'));
    await article.close();
    await expect(page.getByTestId('admin-page-articles')).toBeVisible();

    // Filters: stance, publisher.
    await tap(page.getByTestId('articles-filter-chip-bad'));
    await expect(rows).toHaveCount(2);
    await tap(page.getByTestId('articles-publisher-chip-E2E Times'));
    await expect(rows).toHaveCount(1);
    await expect(row('strike')).toBeVisible();
    await tap(page.getByTestId('articles-publisher-chip-all'));
    await tap(page.getByTestId('articles-filter-chip-all'));
    await expect(rows).toHaveCount(5);

    // Approve two at once.
    await select('strike');
    await select('recycle');
    await expect(page.getByTestId('articles-selected')).toHaveText('2 selected');
    await tap(page.getByTestId('articles-approve'));
    await expect(page.getByTestId('articles-confirm')).toContainText('tagged 1 bad, 1 good');
    await page.screenshot({ path: '.screenshots/p713-articles-approve.png' });
    await tap(page.getByTestId('articles-confirm-ok'));
    await expect(rows).toHaveCount(3, { timeout: 20_000 });
    await expect(page.getByTestId('articles-selected')).toHaveText('Select all on this page');
    for (const k of ['strike', 'recycle'] as Key[]) {
      const r = await statusOf(k);
      expect(r).toMatchObject({ review_status: 'approved', decision_method: 'admin' });
      expect(r.reviewed_by).not.toBeNull();
    }

    // Reject two, with a note.
    await select('merger');
    await select('award');
    await tap(page.getByTestId('articles-reject'));
    await page.getByTestId('articles-confirm-note').fill('e2e: about another company');
    await tap(page.getByTestId('articles-confirm-ok'));
    await expect(rows).toHaveCount(1, { timeout: 20_000 });
    expect(await statusOf('merger')).toMatchObject({ review_status: 'rejected' });
    expect(await statusOf('award')).toMatchObject({ review_status: 'rejected' });
    const audit = await ok(
      db
        .from('audit_log')
        .select('row_id, note')
        .eq('table_name', 'document_entities')
        .in('row_id', [String(linkIds.merger), String(linkIds.award)]),
      'audit',
    );
    expect(audit.map((a) => a.note)).toEqual(Array(2).fill('e2e: about another company'));

    // Retag the last one: unchanged tags are refused, then neutral becomes bad, environment.
    await tap(page.getByTestId(`articles-retag-${linkIds.spill}`));
    await tap(page.getByTestId('articles-retag-save'));
    await expect(page.getByTestId('articles-retag-error')).toBeVisible();
    await tap(page.getByTestId('articles-retag-stance-bad'));
    await tap(page.getByTestId('articles-retag-cat-environment'));
    await page.screenshot({ path: '.screenshots/p713-articles-retag.png' });
    await tap(page.getByTestId('articles-retag-save'));
    await expect(page.getByTestId('articles-table-empty')).toBeVisible({ timeout: 20_000 });
    expect(await statusOf('spill')).toMatchObject({
      review_status: 'approved',
      decision_method: 'admin',
      stance: 'bad',
      categories: ['environment'],
      method: 'manual',
    });
    const open = await ok(
      db
        .from('review_queue')
        .select('id')
        .eq('status', 'open')
        .eq('item_table', 'document_entities')
        .in('item_id', Object.values(linkIds).map(String)),
      'open queue rows',
    );
    expect(open).toEqual([]);

    // Shown by rule: hide one; the public can't read it any more.
    const shownToAnon = async () =>
      (
        await ok(
          anon.from('document_entities').select('id').eq('id', linkIds.offtopic),
          'anon read',
        )
      ).length;
    expect(await shownToAnon()).toBe(1);
    await tap(page.getByTestId('articles-view-rule'));
    await expect(rows).toHaveCount(2, { timeout: 20_000 });
    await expect(page.getByTestId('articles-reject')).toHaveCount(0);
    await select('offtopic');
    await page.screenshot({ path: '.screenshots/p713-articles-rule.png' });
    await tap(page.getByTestId('articles-hide'));
    await expect(page.getByTestId('articles-confirm')).toContainText('no longer be shown');
    await tap(page.getByTestId('articles-confirm-ok'));
    await expect(rows).toHaveCount(1, { timeout: 20_000 });
    expect(await statusOf('offtopic')).toMatchObject({
      review_status: 'rejected',
      decision_method: 'admin',
    });
    expect(await shownToAnon()).toBe(0);

    // The approved view holds the three approved links.
    await tap(page.getByTestId('articles-view-approved'));
    await expect(rows).toHaveCount(3, { timeout: 20_000 });
    await expect(row('spill')).toContainText('retagged');

    expect(errors).toEqual([]);
  });
});
