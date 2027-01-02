// P7.9: published-rating fixtures on the local stack, under the `fixture` source, for the company and
// product specs. Makes a rubric, a parent company with a fresh rating (five categories, an overall row
// and their citations), a subsidiary that inherits it, a company rated 25 months ago (stale), and a
// product under the subsidiary. The parent's politics and tax category cites a Competition Bureau release
// through Sarvis's own summary, and US lobbying reports (P7.51). `remove()` deletes every row. Slugs start with `e2e-` so the stale sweep
// (sweep-stale-fixtures.ts) catches the companies, brands and products of an interrupted run.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

import { localAdminEnv } from '../scripts/dev-create-test-user';

type Row = Record<string, unknown>;

export interface RatingFixture {
  tag: string;
  parent: { id: string; slug: string; name: string };
  child: { id: string; slug: string; name: string };
  stale: { id: string; slug: string; name: string };
  productId: string;
  productName: string;
  /** Titles of the citations on the parent's environment category. */
  environmentSourceTitle: string;
  /** The Competition Bureau release cited on the parent's politics and tax category. */
  release: { title: string; url: string; summary: string };
  remove: () => Promise<void>;
}

const CATEGORIES = ['environment', 'animal_welfare', 'labour', 'human_rights', 'politics_tax'];
const RATINGS = ['Good', 'Mixed', 'Poor', 'Mixed', 'Good'];

async function ok<T>(
  p: PromiseLike<{ data: T; error: { message: string } | null }>,
  what: string,
): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data as NonNullable<T>;
}

export async function createRatingFixture(): Promise<RatingFixture> {
  const { url, key } = localAdminEnv();
  const db: SupabaseClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const tag = randomUUID().slice(0, 8);
  const src = await ok(db.from('sources').select('id').eq('key', 'fixture').single(), 'source');
  const now = new Date().toISOString();
  const base = { source_id: src.id, fetched_at: now, method: 'api', method_version: 'fixture@e2e' };
  const approved = { review_status: 'approved', reviewed_at: now, decision_method: 'auto' };

  const mk = (suffix: string, name: string) => ({
    id: randomUUID(),
    slug: `e2e-rt-${tag}-${suffix}`,
    name: `${name} ${tag}`,
  });
  const parent = mk('parent', 'E2E Rated Parent');
  const child = mk('child', 'E2E Rated Child');
  const stale = mk('stale', 'E2E Stale Rated');
  const rubricId = randomUUID();
  const brandId = randomUUID();
  const productId = randomUUID();
  const productName = `E2E Rated Crackers ${tag}`;
  const docIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const environmentSourceTitle = `E2E Sustainability report ${tag}`;
  // As long as the Bureau's longest titles: the page must show it whole.
  const release = {
    title: `E2E Competition Bureau takes action to resolve competition issues with the sale of Husky brand gas stations in southern Ontario and western Canada ${tag}`,
    url: `https://www.canada.ca/en/competition-bureau/news/2022/08/e2e-${tag}.html`,
    summary: "Sarvis's summary of the release: the company agreed to sell gas stations.",
  };
  const lobbyingUrl = `https://lda.gov/api/v1/filings/?client_name=e2e-${tag}&filing_year=2025`;
  const scoreIds: string[] = [];

  async function remove() {
    await db.from('company_scores').delete().in('company_id', [parent.id, child.id, stale.id]);
    await db.from('documents').delete().in('id', docIds);
    await db.from('rubrics').delete().eq('id', rubricId);
    await db.from('products').delete().eq('id', productId);
    await db.from('brand_ownership').delete().eq('brand_id', brandId);
    await db.from('brands').delete().eq('id', brandId);
    await db
      .from('company_ownership')
      .delete()
      .in('child_company_id', [child.id, parent.id, stale.id]);
    await db.from('companies').delete().in('id', [parent.id, child.id, stale.id]);
  }

  try {
    await ok(
      db
        .from('companies')
        .insert([parent, child, stale].map((c) => ({ ...c, ...approved, ...base }))),
      'companies',
    );
    await ok(
      db.from('company_ownership').insert({
        parent_company_id: parent.id,
        child_company_id: child.id,
        relation: 'subsidiary',
        ...approved,
        ...base,
      }),
      'edge',
    );
    await ok(
      db.from('rubrics').insert({
        id: rubricId,
        version: `v9${Math.floor(Math.random() * 90000 + 10000)}`,
        categories: { environment: 'test' },
        grade_thresholds: [[0, 'F']],
        evidence_rules: 'Fixture.',
        published_at: now,
      }),
      'rubric',
    );
    await ok(
      db.from('documents').insert([
        {
          id: docIds[0],
          url: `https://example.org/e2e-${tag}/report`,
          url_normalized: `https://example.org/e2e-${tag}/report`,
          kind: 'report',
          title: environmentSourceTitle,
          publisher: 'Example Org',
          published_at: '2026-01-15T00:00:00Z',
          ...base,
          method: 'manual',
        },
        {
          id: docIds[1],
          url: `https://example.org/e2e-${tag}/news`,
          url_normalized: `https://example.org/e2e-${tag}/news`,
          kind: 'news',
          title: `E2E News ${tag}`,
          publisher: 'Example News',
          published_at: '2026-03-04T00:00:00Z',
          ...base,
          method: 'manual',
        },
        {
          id: docIds[2],
          url: release.url,
          url_normalized: release.url,
          kind: 'other',
          title: release.title,
          publisher: 'Competition Bureau Canada',
          published_at: '2022-08-25T00:00:00Z',
          ...base,
          method: 'manual',
        },
        {
          id: docIds[3],
          url: lobbyingUrl,
          url_normalized: lobbyingUrl,
          kind: 'other',
          title: `US lobbying reports for E2E ${tag}, 2025 (LDA.gov)`,
          publisher: 'US Senate, Office of Public Records (LDA.gov)',
          published_at: '2026-01-20T00:00:00Z',
          ...base,
          fetched_at: '2026-12-22T12:00:00Z',
          method: 'manual',
        },
      ]),
      'documents',
    );

    // An approved score needs a citation by commit, so each is written pending, cited, then approved.
    async function score(
      companyId: string,
      row: Row,
      reviewedAt: string,
      cited: { doc: string; quote?: string }[],
    ) {
      const inserted = await ok(
        db
          .from('company_scores')
          .insert({
            company_id: companyId,
            rubric_id: rubricId,
            confidence: 0.7,
            method: 'manual',
            source_id: src.id,
            fetched_at: now,
            method_version: 'fixture@e2e',
            ...row,
          })
          .select('id')
          .single(),
        'score',
      );
      scoreIds.push(inserted.id);
      await ok(
        db.from('score_citations').insert(
          cited.map(({ doc, quote }) => ({
            score_id: inserted.id,
            document_id: doc,
            quote: quote ?? 'A quoted line.',
            stance: 'supports_good',
            added_by_method: 'manual',
          })),
        ),
        'citations',
      );
      await ok(
        db
          .from('company_scores')
          .update({ review_status: 'approved', reviewed_at: reviewedAt, decision_method: 'auto' })
          .eq('id', inserted.id),
        'approve',
      );
    }

    for (const [i, category] of CATEGORIES.entries()) {
      await score(
        parent.id,
        { category, rating: RATINGS[i], rationale: `Why ${category} is ${RATINGS[i]}.` },
        now,
        category === 'politics_tax'
          ? [{ doc: docIds[2] as string, quote: release.summary }, { doc: docIds[3] as string }]
          : [{ doc: docIds[i === 0 ? 0 : 1] as string }],
      );
    }
    await score(
      parent.id,
      { category: 'overall', score: 63, grade: 'C+', rationale: 'Mixed record overall.' },
      now,
      [{ doc: docIds[0] as string }],
    );
    const old = new Date();
    old.setUTCMonth(old.getUTCMonth() - 25);
    await score(
      stale.id,
      { category: 'overall', score: 40, grade: 'D+', rationale: 'An old rating.' },
      old.toISOString(),
      [{ doc: docIds[0] as string }],
    );

    await ok(
      db.from('brands').insert({
        id: brandId,
        slug: `e2e-rt-${tag}-brand`,
        name: `E2E Rated Brand ${tag}`,
        ...approved,
        ...base,
      }),
      'brand',
    );
    await ok(
      db.from('brand_ownership').insert({
        brand_id: brandId,
        company_id: child.id,
        relation: 'owner',
        ...approved,
        ...base,
      }),
      'brand owner',
    );
    await ok(
      db.from('products').insert({
        id: productId,
        external_id: `e2e-rt-${tag}`,
        name: productName,
        brand_id: brandId,
        status: 'active',
        ...approved,
        ...base,
      }),
      'product',
    );
  } catch (e) {
    await remove();
    throw e;
  }

  return {
    tag,
    parent,
    child,
    stale,
    productId,
    productName,
    environmentSourceTitle,
    release,
    remove,
  };
}
