// Dev-project check for the writers (P2.16). Under the `fixture` source and one throwaway run, it
// writes 2 brands, 5 products, 1 store and 3 prices twice, then once more with a changed price,
// an equal later price, a locked name and a changed product. P3.4 adds reference prices, documents
// and a company enrichment, written twice. P3.6 discontinues an unseen product and revives it.
// P3.7 writes a newer then an older reading of one product: only the newer one lands.
// P4.2 sets a brand and category as a job would, re-writes the product, and both survive.
// P4.3 moves one record's code onto another record's GTIN: it goes to product_sources, and its
// old row is merged into the holder.
// Prints the counts, checks provenance on every row, and
// deletes everything it wrote, even when a step fails.
//
//   npm run check:writers --workspace @sarvis/pipeline
//
// It runs under Vitest, not plain Node, because the writers load @sarvis/core at runtime (P2.20).
import { randomUUID } from 'node:crypto';

import type { Database, RecordInputOf, RecordKind, RecordOf } from '@sarvis/core';
import { createClient } from '@supabase/supabase-js';
import { RECORD_SCHEMAS } from '@sarvis/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { logger } from '../log.ts';
import type { WriteContext } from '../runs/driver.ts';
import { createSupabaseRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import { getServiceClient } from './client.ts';
import type { WriteResult } from './keyed.ts';
import { writerFor } from './writers/index.ts';
import { deactivateUnseenProducts } from './writers/products.ts';
import { OWNER_BLOCKED_REASON } from './writers/review.ts';

const enabled = !!process.env.SUPABASE_DEV_SERVICE_ROLE_KEY;
const TAG = 'p216-check';
const BANNER = `${TAG}-banner`;
const STORE = `${TAG}-store`;
const BRANDS = [`${TAG}-brand-a`, `${TAG}-brand-b`];
const COMPANY = `${TAG}-company`;
/** A company and a brand that arrive with a review_reason from a non-legacy source (P3.2). */
const QUEUED_COMPANY = `${TAG}-queued-company`;
const QUEUED_BRAND = `${TAG}-queued-brand`;
/** P3.4: a company that fixture creates and wikipedia enriches, its page, and two StatCan-style vectors. */
const ENRICHED = `${TAG}-enriched-company`;
const WIKI_URL = `https://en.wikipedia.org/wiki/${TAG}-company`;
const NEWS_URL = `https://example.test/news/${TAG}`;
const VECTORS = ['v999000001', 'v999000002'];
/** P4.10: a company two sources name, and a brand whose Wikidata owner changes. */
const EDGE_COMPANY = `${TAG}-edge-company`;
const OWNERS = [`${TAG}-owner-a`, `${TAG}-owner-b`];
const BLOCK_BRAND = `${TAG}-block-brand`;

/** GTIN-14 with a GS1 mod-10 check digit, under an unrestricted 06 prefix. */
function gtin(n: number): string {
  const body = `0062999900${String(n).padStart(3, '0')}`;
  const sum = [...body].reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 3 : 1), 0);
  return body + String((10 - (sum % 10)) % 10);
}
const GTINS = [1, 2, 3, 4, 5].map(gtin);
/** P4.2: products a job has resolved, and the category it set. */
const RESOLVED_GTINS = [6, 7].map(gtin);
const CATEGORY = TAG;
/** P4.3: the holder's GTIN, the stray row's GTIN before its code normalized, and the codes. */
const [HOLDER_GTIN, STRAY_GTIN, PAIR_GTIN] = [8, 9, 10].map(gtin) as [string, string, string];
const COLLISION_IDS = ['holder', 'stray', 'new', 'pair-a', 'pair-b'].map(
  (k) => `${TAG}-collision-${k}`,
);

const prov = (version = 'p216-check@1.0.0') => ({
  source_key: 'fixture',
  source_url: 'https://example.test/fixture',
  fetched_at: new Date().toISOString(),
  method: 'import' as const,
  method_version: version,
});

const parse = <K extends RecordKind>(kind: K, input: RecordInputOf<K>): RecordOf<K> =>
  RECORD_SCHEMAS[kind].parse(input) as RecordOf<K>;

const brands = () =>
  BRANDS.map((slug, i) => parse('brand', { slug, name: `P216 Brand ${'AB'[i]}`, ...prov() }));

const products = (over: Partial<Record<number, Partial<RecordInputOf<'product'>>>> = {}) =>
  GTINS.map((g, i) =>
    parse('product', {
      gtin: g,
      external_id: `${TAG}-${i + 1}`,
      name: `P216 Product ${i + 1}`,
      brand_text: `P216 Brand ${'AB'[i % 2]}`,
      brand_slug: BRANDS[i % 2],
      quantity_text: '540 mL',
      net_quantity: 540,
      net_unit: 'ml',
      unit_parse_status: 'ok',
      label_codes: i === 0 ? ['organic'] : [],
      ...prov(),
      ...over[i],
    }),
  );

const prices = (day: string, amounts: number[]) =>
  amounts.map((price, i) =>
    parse('price_observation', {
      store: { slug: STORE },
      product: { gtin: GTINS[i] as string },
      observed_on: day,
      price,
      price_kind: 'regular',
      ...prov(),
    }),
  );

const counts = ({ rejected, ...c }: WriteResult) => ({ ...c, rejected: rejected.length });

describe.skipIf(!enabled)('writers against the dev project', () => {
  const db = enabled ? getServiceClient() : (undefined as never);
  let ctx: WriteContext & { runId: string };

  async function write<K extends RecordKind>(kind: K, records: RecordOf<K>[]) {
    const result = await writerFor(db, kind).upsert(records, ctx);
    if (result.rejected.length > 0) logger.warn('rejected', { kind, rejected: result.rejected });
    return result;
  }

  /**
   * edge_sources through PostgREST as anon, a plain user and an admin (P4.10). The two users are
   * throwaway dev accounts, deleted afterwards. supabase/tests/edge_sources.sql has the same
   * checks in SQL, plus the constraints.
   */
  async function edgeSourcesRls(edgeId: string) {
    const client = () =>
      createClient<Database>(
        process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
        process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
        { auth: { persistSession: false, autoRefreshToken: false } },
      );
    const password = `p410-${randomUUID()}`;
    const ids: string[] = [];
    const signedIn = async (role: 'user' | 'admin') => {
      const email = `${TAG}-${role}-${randomUUID().slice(0, 8)}@test.invalid`;
      const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
      if (created.error || !created.data.user)
        throw new Error(`createUser: ${created.error?.message}`);
      ids.push(created.data.user.id);
      if (role === 'admin') {
        const r = await db
          .from('profiles')
          .update({ role: 'admin' })
          .eq('id', created.data.user.id);
        if (r.error) throw new Error(`profiles: ${r.error.message}`);
      }
      const c = client();
      const s = await c.auth.signInWithPassword({ email, password });
      if (s.error) throw new Error(`signIn: ${s.error.message}`);
      return c;
    };
    try {
      const anon = await client()
        .from('edge_sources')
        .select('id')
        .eq('brand_ownership_id', edgeId);
      const user = await signedIn('user');
      const userRead = await user
        .from('edge_sources')
        .select('id')
        .eq('brand_ownership_id', edgeId);
      const now = new Date().toISOString();
      const userInsert = await user.from('edge_sources').insert({
        brand_ownership_id: edgeId,
        source_id: ctx.source.id,
        fetched_at: now,
        last_seen_at: now,
        method: 'manual',
        method_version: 'p410-rls',
      });
      const admin = await signedIn('admin');
      const adminRead = await admin
        .from('edge_sources')
        .select('id')
        .eq('brand_ownership_id', edgeId);
      return {
        anon: anon.error ? 'denied' : `${anon.data?.length} rows`,
        user: userRead.error ? userRead.error.message : userRead.data?.length,
        userInsert: userInsert.error ? 'denied' : 'allowed',
        admin: adminRead.error ? adminRead.error.message : adminRead.data?.length,
      };
    } finally {
      for (const id of ids) await db.auth.admin.deleteUser(id);
    }
  }

  async function round(
    label: string,
    p: RecordOf<'product'>[],
    pr: RecordOf<'price_observation'>[],
  ) {
    const out = {
      brands: counts(await write('brand', brands())),
      products: counts(await write('product', p)),
      prices: counts(await write('price_observation', pr)),
    };
    logger.info(label, out);
    return out;
  }

  beforeAll(async () => {
    const store = createSupabaseRunStore(db);
    const source = (await store.loadSource('fixture')) as SourceRow;
    const runId = await store.createRun({
      source_id: source.id,
      job: 'writers-check',
      job_version: '1.0.0',
      mode: 'sample',
      sample_size: 5,
      triggered_by: 'cli',
      git_sha: null,
      actions_run_url: null,
    });
    ctx = { runId, source, rawObjectId: null };
    // No banner writer yet: the test banner is inserted directly, with fixture provenance.
    const banner = await db.from('banners').insert({
      slug: BANNER,
      name: 'P216 Banner',
      source_id: source.id,
      fetched_at: new Date().toISOString(),
      method: 'manual',
      method_version: 'p216-check@1.0.0',
    });
    if (banner.error) throw new Error(banner.error.message);
    const st = await write('store', [
      parse('store', {
        slug: STORE,
        banner_slug: BANNER,
        name: 'P216 Store',
        city: 'Toronto',
        province: 'ON',
        ...prov(),
      }),
    ]);
    expect(st.inserted).toBe(1);
  });

  afterAll(async () => {
    if (!ctx) return;
    // P4.3 rows: product_sources first, then the merged row, which points at the holder.
    const collision = [
      await db.from('product_sources').delete().in('external_id', COLLISION_IDS),
      await db
        .from('products')
        .delete()
        .not('merged_into_id', 'is', null)
        .in('external_id', COLLISION_IDS),
      await db.from('products').delete().in('external_id', COLLISION_IDS),
    ];
    const ids =
      (
        await db
          .from('products')
          .select('id')
          .in('gtin', [...GTINS, ...RESOLVED_GTINS])
      ).data?.map((r) => r.id) ?? [];
    const queued = [
      ...((await db.from('companies').select('id').eq('slug', QUEUED_COMPANY)).data ?? []),
      ...((await db.from('brands').select('id').eq('slug', QUEUED_BRAND)).data ?? []),
    ].map((r) => r.id);
    // P4.10: the blocked edges' queue rows, then the brands and companies (edges and
    // edge_sources cascade).
    const p410Brands = (
      await db
        .from('brands')
        .select('id')
        .in('slug', [BLOCK_BRAND, BRANDS[1] as string])
    ).data?.map((r) => r.id);
    const p410Edges =
      (
        await db
          .from('brand_ownership')
          .select('id')
          .in('brand_id', p410Brands ?? [])
      ).data?.map((r) => r.id) ?? [];
    const p410 = [
      await db.from('review_queue').delete().in('item_id', p410Edges),
      await db.from('brands').delete().eq('slug', BLOCK_BRAND),
      await db
        .from('companies')
        .delete()
        .in('slug', [EDGE_COMPANY, ...OWNERS]),
    ];
    const steps = [
      ...p410,
      // The enriched company first: it points at its Wikipedia document. company_sources cascades.
      await db.from('companies').delete().eq('slug', ENRICHED),
      await db.from('documents').delete().in('url_normalized', [WIKI_URL, NEWS_URL]),
      await db.from('reference_prices').delete().in('vector_id', VECTORS),
      await db.from('review_queue').delete().in('item_id', queued),
      await db.from('companies').delete().eq('slug', QUEUED_COMPANY),
      await db.from('brands').delete().eq('slug', QUEUED_BRAND),
      await db.from('price_observations').delete().in('product_id', ids),
      await db.from('products').delete().in('id', ids),
      await db.from('categories').delete().eq('slug', CATEGORY),
      await db.from('match_candidates').delete().eq('run_id', ctx.runId),
      await db.from('brands').delete().in('slug', BRANDS),
      await db.from('companies').delete().eq('slug', COMPANY),
      await db.from('stores').delete().eq('slug', STORE),
      await db.from('banners').delete().eq('slug', BANNER),
      await db.from('ingestion_runs').delete().eq('id', ctx.runId),
    ];
    const left = {
      collision:
        ((
          await db
            .from('products')
            .select('id', { count: 'exact', head: true })
            .in('external_id', COLLISION_IDS)
        ).count ?? 0) +
        ((
          await db
            .from('product_sources')
            .select('id', { count: 'exact', head: true })
            .in('external_id', COLLISION_IDS)
        ).count ?? 0),
      products: (
        await db
          .from('products')
          .select('id', { count: 'exact', head: true })
          .in('gtin', [...GTINS, ...RESOLVED_GTINS])
      ).count,
      brands: (
        await db.from('brands').select('id', { count: 'exact', head: true }).in('slug', BRANDS)
      ).count,
      prices: (
        await db
          .from('price_observations')
          .select('id', { count: 'exact', head: true })
          .eq('ingestion_run_id', ctx.runId)
      ).count,
      stores: (
        await db.from('stores').select('id', { count: 'exact', head: true }).eq('slug', STORE)
      ).count,
      banners: (
        await db.from('banners').select('id', { count: 'exact', head: true }).eq('slug', BANNER)
      ).count,
      p34: (
        await db
          .from('company_sources')
          .select('id', { count: 'exact', head: true })
          .eq('ingestion_run_id', ctx.runId)
      ).count,
      documents: (
        await db
          .from('documents')
          .select('id', { count: 'exact', head: true })
          .in('url_normalized', [WIKI_URL, NEWS_URL])
      ).count,
      referencePrices: (
        await db
          .from('reference_prices')
          .select('id', { count: 'exact', head: true })
          .in('vector_id', VECTORS)
      ).count,
      queued: (
        await db
          .from('review_queue')
          .select('id', { count: 'exact', head: true })
          .in('item_id', [...queued, ...p410Edges])
      ).count,
      p410: (
        await db
          .from('edge_sources')
          .select('id', { count: 'exact', head: true })
          .eq('ingestion_run_id', ctx.runId)
      ).count,
      p410Entities:
        ((
          await db
            .from('companies')
            .select('id', { count: 'exact', head: true })
            .in('slug', [EDGE_COMPANY, ...OWNERS])
        ).count ?? 0) +
        ((
          await db
            .from('brands')
            .select('id', { count: 'exact', head: true })
            .eq('slug', BLOCK_BRAND)
        ).count ?? 0),
    };
    logger.info('cleaned up', {
      errors: [...collision, ...steps].filter((s) => s.error).map((s) => s.error?.message),
      left,
    });
    expect(Object.values(left).every((n) => n === 0)).toBe(true);
  });

  it('writes, re-writes unchanged, appends a changed price and keeps a locked field', async () => {
    const day1 = '2026-10-28';
    const run1 = await round('run 1', products(), prices(day1, [3.49, 2.99, 5.25]));
    expect(run1.brands).toMatchObject({ inserted: 2, rejected: 0 });
    expect(run1.products).toMatchObject({ inserted: 5, rejected: 0 });
    expect(run1.prices).toMatchObject({ inserted: 3, rejected: 0 });

    const run2 = await round('run 2 (same input)', products(), prices(day1, [3.49, 2.99, 5.25]));
    expect(run2.brands).toMatchObject({ inserted: 0, updated: 0, unchanged: 2 });
    expect(run2.products).toMatchObject({ inserted: 0, updated: 0, unchanged: 5 });
    expect(run2.prices).toMatchObject({ inserted: 0, updated: 0, unchanged: 3 });

    // An admin edits product 1's name, which locks it.
    const locked = await db
      .from('products')
      .update({ name: 'P216 Product 1 (admin)', locked_fields: ['name'] })
      .eq('gtin', GTINS[0] as string);
    expect(locked.error).toBeNull();

    // Run 3: the source renames product 1 (locked) and changes product 2's size text; price 1
    // changes, price 2 is equal a day later, price 3 is re-read as it was.
    const run3 = await round(
      'run 3 (changes)',
      products({ 0: { name: 'P216 Product One' }, 1: { quantity_text: '540 ml' } }),
      [...prices('2026-10-29', [3.79, 2.99]), ...prices(day1, [3.49, 2.99, 5.25]).slice(2)],
    );
    expect(run3.products).toMatchObject({
      inserted: 0,
      updated: 1,
      unchanged: 3,
      skipped_locked: 1,
    });
    expect(run3.prices).toMatchObject({ inserted: 1, updated: 0, unchanged: 2 });

    const rows = await db
      .from('products')
      .select(
        'gtin, name, quantity_text, brand_id, label_codes, locked_fields, source_id, fetched_at, method, method_version, ingestion_run_id',
      )
      .in('gtin', GTINS)
      .order('gtin');
    const p1 = rows.data?.[0];
    expect(p1?.name).toBe('P216 Product 1 (admin)');
    expect(rows.data?.[1]?.quantity_text).toBe('540 ml');
    expect(rows.data?.every((r) => r.brand_id !== null)).toBe(true);
    expect(p1?.label_codes).toEqual([1]);

    const history = await db
      .from('price_observations')
      .select(
        'product_id, observed_on, last_confirmed_on, price, source_id, fetched_at, method, method_version, ingestion_run_id',
      )
      .eq('ingestion_run_id', ctx.runId)
      .order('product_id')
      .order('observed_on');
    logger.info('price rows', {
      rows: history.data?.map(({ observed_on, last_confirmed_on, price }) => ({
        observed_on,
        last_confirmed_on,
        price,
      })),
    });
    expect(history.data).toHaveLength(4);
    const confirmed = history.data?.filter((r) => r.last_confirmed_on === '2026-10-29');
    expect(confirmed).toHaveLength(1);
    expect(confirmed?.[0]?.price).toBe(2.99);

    const brandRows = await db
      .from('brands')
      .select('slug, source_id, fetched_at, method, method_version')
      .in('slug', BRANDS);
    const all = [...(rows.data ?? []), ...(history.data ?? []), ...(brandRows.data ?? [])];
    const missing = all.filter(
      (r) => !r.source_id || !r.fetched_at || !r.method || !r.method_version,
    );
    logger.info('provenance', {
      rows: all.length,
      missingProvenance: missing.length,
      example: rows.data?.[1],
    });
    expect(all).toHaveLength(5 + 4 + 2);
    expect(missing).toHaveLength(0);
  });

  it('writes companies, edges, listings (proposing the named product) and identifiers idempotently', async () => {
    const records = () => ({
      company: [
        parse('company', { slug: COMPANY, name: 'P216 Company', country: 'CA', ...prov() }),
      ],
      brand_ownership: [
        parse('brand_ownership', {
          brand_slug: BRANDS[0] as string,
          company_slug: COMPANY,
          relation: 'owner',
          ...prov(),
        }),
      ],
      store_listing: [
        parse('store_listing', {
          banner_slug: BANNER,
          external_sku: `${TAG}-sku-1`,
          listing_name: 'P216 PRODUCT 1',
          size_text: '540 mL',
          product: { gtin: GTINS[0] as string },
          first_seen_at: '2026-10-28T12:00:00Z',
          last_seen_at: '2026-10-28T12:00:00Z',
          ...prov(),
        }),
        parse('store_listing', {
          banner_slug: BANNER,
          listing_name: 'P216 Loose Apples',
          first_seen_at: '2026-10-28T12:00:00Z',
          last_seen_at: '2026-10-28T12:00:00Z',
          ...prov(),
        }),
      ],
      product_identifier: [
        parse('product_identifier', {
          product: { gtin: GTINS[1] as string },
          scheme: 'store_sku',
          value: `${TAG}-sku-2`,
          banner_slug: BANNER,
          ...prov(),
        }),
      ],
    });
    const once = async (label: string) => {
      const r = records();
      const out = {
        company: counts(await write('company', r.company)),
        brand_ownership: counts(await write('brand_ownership', r.brand_ownership)),
        store_listing: counts(await write('store_listing', r.store_listing)),
        product_identifier: counts(await write('product_identifier', r.product_identifier)),
      };
      logger.info(label, out);
      return out;
    };
    const first = await once('other writers, run 1');
    for (const c of Object.values(first))
      expect(c).toMatchObject({ inserted: c.inserted, rejected: 0 });
    expect(first.store_listing.inserted).toBe(2);
    const second = await once('other writers, run 2');
    for (const c of Object.values(second))
      expect(c).toMatchObject({ inserted: 0, updated: 0, rejected: 0 });

    const edge = await db
      .from('brand_ownership')
      .select('review_status, method')
      .eq(
        'company_id',
        (await db.from('companies').select('id').eq('slug', COMPANY).single()).data?.id as string,
      );
    expect(edge.data).toEqual([{ review_status: 'pending', method: 'import' }]);
    const candidates = await db
      .from('match_candidates')
      .select('kind, match_method, status, score')
      .eq('run_id', ctx.runId);
    logger.info('match candidates', { rows: candidates.data });
    expect(candidates.data).toEqual([
      { kind: 'listing_product', match_method: 'gtin_exact', status: 'pending', score: 1 },
    ]);
    const listings = await db
      .from('store_listings')
      .select('listing_name, product_id, match_candidate_id')
      .eq('source_id', ctx.source.id)
      .order('listing_name');
    expect(listings.data?.map((l) => [l.product_id, l.match_candidate_id !== null])).toEqual([
      [null, false],
      [null, true],
    ]);
  });

  it('queues a non-legacy company and brand with a review_reason once, under their own types', async () => {
    const reason = 'P3.2 check: queued from a non-legacy source';
    const once = async () => ({
      company: counts(
        await write('company', [
          parse('company', {
            slug: QUEUED_COMPANY,
            name: 'P32 Queued Company',
            review_reason: reason,
            ...prov(),
          }),
        ]),
      ),
      brand: counts(
        await write('brand', [
          parse('brand', {
            slug: QUEUED_BRAND,
            name: 'P32 Queued Brand',
            review_reason: reason,
            ...prov(),
          }),
        ]),
      ),
    });
    const first = await once();
    const second = await once();
    logger.info('queued entities', { first, second });
    expect(first.company).toMatchObject({ inserted: 1, rejected: 0 });
    expect(second.company).toMatchObject({ inserted: 0, updated: 0, unchanged: 1 });

    const company = (await db.from('companies').select('id').eq('slug', QUEUED_COMPANY).single())
      .data?.id as string;
    const brand = (await db.from('brands').select('id').eq('slug', QUEUED_BRAND).single()).data
      ?.id as string;
    const queue = await db
      .from('review_queue')
      .select('item_type, item_table, item_id, reason, status')
      .in('item_id', [company, brand])
      .order('item_table');
    logger.info('review_queue rows', { rows: queue.data });
    expect(queue.data).toEqual([
      { item_type: 'brand', item_table: 'brands', item_id: brand, reason, status: 'open' },
      { item_type: 'company', item_table: 'companies', item_id: company, reason, status: 'open' },
    ]);
  });
  it('keeps the creating source on edges, companies and owner changes (P4.10)', async () => {
    type Prov = Omit<ReturnType<typeof prov>, 'method'> & { method: 'import' | 'api' };
    const as = (source_key: string, version: string): Prov => ({
      ...prov(version),
      source_key,
      source_url: `https://example.test/${source_key}/${TAG}`,
      method: 'api',
    });
    const sec = as('sec-edgar', 'sec-edgar@0.0.0-check');
    const wd = as('wikidata', 'wikidata@0.0.0-check');
    const company = (src: Prov, over = {}) =>
      parse('company', { slug: EDGE_COMPANY, name: 'P410 Company', ...src, ...over });
    const edge = (src: Prov) =>
      parse('brand_ownership', {
        brand_slug: BRANDS[1] as string,
        company_slug: EDGE_COMPANY,
        relation: 'owner',
        ...src,
      });

    // 1. Fixture creates the company and the edge; SEC then names both, twice.
    expect(await write('company', [company(prov())])).toMatchObject({ inserted: 1 });
    expect(await write('brand_ownership', [edge(prov())])).toMatchObject({ inserted: 1 });
    const confirm1 = counts(await write('brand_ownership', [edge(sec)]));
    const confirm2 = counts(await write('brand_ownership', [edge(sec)]));
    logger.info('second source on an edge', { confirm1, confirm2 });
    expect(confirm1).toMatchObject({ inserted: 0, updated: 1, unchanged: 0, rejected: 0 });
    expect(confirm2).toMatchObject({ inserted: 0, updated: 0, unchanged: 1, rejected: 0 });

    const companyId = (await db.from('companies').select('id').eq('slug', EDGE_COMPANY).single())
      .data?.id as string;
    const edgeRow = (
      await db
        .from('brand_ownership')
        .select('id, source_id, source_url, method, method_version')
        .eq('company_id', companyId)
        .single()
    ).data;
    const evidence = (
      await db
        .from('edge_sources')
        .select(
          'brand_ownership_id, company_ownership_id, source_id, source_url, method, method_version, ingestion_run_id',
        )
        .eq('brand_ownership_id', edgeRow?.id as string)
    ).data;
    const secId = (await db.from('sources').select('id').eq('key', 'sec-edgar').single()).data
      ?.id as string;
    logger.info('edge and its evidence', { edge: edgeRow, evidence });
    expect(edgeRow).toMatchObject({
      source_id: ctx.source.id,
      source_url: 'https://example.test/fixture',
      method: 'import',
      method_version: 'p216-check@1.0.0',
    });
    expect(evidence).toEqual([
      {
        brand_ownership_id: edgeRow?.id,
        company_ownership_id: null,
        source_id: secId,
        source_url: `https://example.test/sec-edgar/${TAG}`,
        method: 'api',
        method_version: 'sec-edgar@0.0.0-check',
        ingestion_run_id: ctx.runId,
      },
    ]);
    const rls = await edgeSourcesRls(edgeRow?.id as string);
    logger.info('edge_sources RLS', rls);
    expect(rls).toEqual({ anon: 'denied', user: 0, userInsert: 'denied', admin: 1 });

    // 2. SEC names the company with a new website: the field changes, the +prov block stays.
    const enriched = counts(
      await write('company', [company(sec, { website: 'https://p410.example.test/' })]),
    );
    expect(enriched).toMatchObject({ updated: 1, rejected: 0 });
    const companyRow = (
      await db
        .from('companies')
        .select('website, source_id, source_url, method, method_version')
        .eq('id', companyId)
        .single()
    ).data;
    logger.info('company after a second source', { companyRow });
    expect(companyRow).toEqual({
      website: 'https://p410.example.test/',
      source_id: ctx.source.id,
      source_url: 'https://example.test/fixture',
      method: 'import',
      method_version: 'p216-check@1.0.0',
    });

    // 3. Wikidata gives a brand owner A (approved by rule), then a new current owner B.
    for (const slug of OWNERS)
      await write('company', [parse('company', { slug, name: slug, ...prov() })]);
    await write('brand', [parse('brand', { slug: BLOCK_BRAND, name: 'P410 Block', ...prov() })]);
    const owner = (company_slug: string) =>
      parse('brand_ownership', {
        brand_slug: BLOCK_BRAND,
        company_slug,
        relation: 'owner',
        ...wd,
      });
    const first = await write('brand_ownership', [owner(OWNERS[0] as string)]);
    expect(first.events ?? []).toEqual([]);
    const second = await write('brand_ownership', [owner(OWNERS[1] as string)]);
    logger.info('blocked owner change', { counts: counts(second), events: second.events });
    expect(second).toMatchObject({ inserted: 1, rejected: [] });
    expect(second.events).toHaveLength(1);
    expect(second.events?.[0]).toMatchObject({
      severity: 'warn',
      eventType: 'owner_change_blocked',
      details: { table: 'brand_ownership', count: 1 },
    });

    const brandId = (await db.from('brands').select('id').eq('slug', BLOCK_BRAND).single()).data
      ?.id as string;
    const edges = (
      await db
        .from('brand_ownership')
        .select('id, company_id, review_status')
        .eq('brand_id', brandId)
    ).data;
    const slugOf = new Map(
      ((await db.from('companies').select('id, slug').in('slug', OWNERS)).data ?? []).map((c) => [
        c.id,
        c.slug,
      ]),
    );
    const status = Object.fromEntries(
      (edges ?? []).map((e) => [slugOf.get(e.company_id), e.review_status]),
    );
    expect(status).toEqual({ [OWNERS[0] as string]: 'approved', [OWNERS[1] as string]: 'pending' });
    const pendingId = edges?.find((e) => e.review_status === 'pending')?.id as string;
    const queue = (
      await db
        .from('review_queue')
        .select('item_type, item_table, item_id, reason, status')
        .in('item_id', edges?.map((e) => e.id) ?? [])
    ).data;
    logger.info('blocked edge queue rows', { queue });
    expect(queue).toEqual([
      {
        item_type: 'brand_ownership',
        item_table: 'brand_ownership',
        item_id: pendingId,
        reason: OWNER_BLOCKED_REASON,
        status: 'open',
      },
    ]);
    expect(second.events?.[0]?.details).toMatchObject({ examples: [{ edge_id: pendingId }] });

    // A re-run queues nothing new and reports the still-blocked pick again.
    const again = await write('brand_ownership', [owner(OWNERS[1] as string)]);
    expect(again).toMatchObject({ inserted: 0, updated: 0, unchanged: 1 });
    expect(again.events?.[0]?.details).toMatchObject({ count: 1 });
    expect(
      (
        await db
          .from('review_queue')
          .select('id', { count: 'exact', head: true })
          .eq('item_id', pendingId)
      ).count,
    ).toBe(1);
  });

  it('writes reference prices, documents and a company enrichment idempotently (P3.4)', async () => {
    const wiki = (version = 'wikipedia@0.0.0-check') => ({
      ...prov(version),
      source_key: 'wikipedia',
      source_url: WIKI_URL,
      method: 'api' as const,
    });
    const referencePrices = () =>
      VECTORS.map((vector_id, i) =>
        parse('reference_price', {
          vector_id,
          product_label: `P34 reference ${i + 1}, per kilogram`,
          unit: 'per kilogram',
          geography: 'Canada',
          ref_month: '2026-08-01',
          value: [12.49, 13.5][i] as number,
          ...prov(),
        }),
      );
    const documents = (summary = 'P34 Company is a test company.', revision = 1001) => [
      parse('document', {
        url: WIKI_URL,
        url_normalized: WIKI_URL,
        kind: 'wikipedia',
        title: 'P34 Company',
        language: 'en',
        wikipedia_revision_id: revision,
        summary,
        ...wiki(),
      }),
      parse('document', {
        url: `${NEWS_URL}?utm_source=x`,
        url_normalized: NEWS_URL,
        kind: 'news',
        title: 'P34 news story',
        domain: 'example.test',
        ...prov(),
      }),
    ];
    const enrichment = () => [
      parse('company_enrichment', {
        match: { slug: ENRICHED },
        external_id: 'P34_Company',
        fields: {
          wikipedia_title: 'P34 Company',
          wikipedia_revision_id: 1001,
          wikipedia_document_url: WIKI_URL,
          // Locked below: must stay as the creating source wrote it.
          website: 'https://changed.example.test/',
        },
        ...wiki(),
      }),
    ];

    // The company another source (fixture) created, with its website locked by an admin.
    const made = await write('company', [
      parse('company', {
        slug: ENRICHED,
        name: 'P34 Company',
        website: 'https://p34.example.test/',
        ...prov(),
      }),
    ]);
    expect(made).toMatchObject({ inserted: 1, rejected: [] });
    const locked = await db
      .from('companies')
      .update({ locked_fields: ['website'] })
      .eq('slug', ENRICHED);
    expect(locked.error).toBeNull();

    const once = async (label: string) => {
      const out = {
        reference_price: counts(await write('reference_price', referencePrices())),
        document: counts(await write('document', documents())),
        company_enrichment: counts(await write('company_enrichment', enrichment())),
      };
      logger.info(label, out);
      return out;
    };
    const first = await once('P3.4 writers, pass 1');
    expect(first.reference_price).toMatchObject({ inserted: 2, updated: 0, rejected: 0 });
    expect(first.document).toMatchObject({ inserted: 2, updated: 0, rejected: 0 });
    expect(first.company_enrichment).toMatchObject({ inserted: 0, updated: 1, rejected: 0 });
    const second = await once('P3.4 writers, pass 2');
    for (const c of Object.values(second))
      expect(c).toMatchObject({ inserted: 0, updated: 0, skipped_locked: 0, rejected: 0 });
    expect(second.reference_price.unchanged).toBe(2);
    expect(second.document.unchanged).toBe(2);
    expect(second.company_enrichment.unchanged).toBe(1);

    // Provenance on every new row.
    const fixtureId = ctx.source.id;
    const wikipediaId = (await db.from('sources').select('id').eq('key', 'wikipedia').single()).data
      ?.id as string;
    const refs = await db
      .from('reference_prices')
      .select('vector_id, value, source_id, source_url, method, method_version, ingestion_run_id')
      .in('vector_id', VECTORS)
      .order('vector_id');
    logger.info('reference_prices', { rows: refs.data });
    expect(refs.data).toEqual(
      VECTORS.map((vector_id, i) => ({
        vector_id,
        value: [12.49, 13.5][i],
        source_id: fixtureId,
        source_url: 'https://example.test/fixture',
        method: 'import',
        method_version: 'p216-check@1.0.0',
        ingestion_run_id: ctx.runId,
      })),
    );
    const docs = await db
      .from('documents')
      .select('id, url_normalized, kind, summary, wikipedia_revision_id, source_id, method')
      .in('url_normalized', [WIKI_URL, NEWS_URL])
      .order('kind');
    logger.info('documents', { rows: docs.data });
    expect(docs.data?.map((d) => [d.kind, d.source_id, d.summary !== null])).toEqual([
      ['news', fixtureId, false],
      ['wikipedia', wikipediaId, true],
    ]);
    const wikiDoc = docs.data?.find((d) => d.kind === 'wikipedia');

    // The enrichment filled in the unlocked fields and left the company's own +prov alone.
    const company = await db
      .from('companies')
      .select(
        'id, website, wikipedia_title, wikipedia_revision_id, wikipedia_document_id, source_id, method, method_version',
      )
      .eq('slug', ENRICHED)
      .single();
    logger.info('enriched company', { row: company.data });
    expect(company.data).toMatchObject({
      website: 'https://p34.example.test/',
      wikipedia_title: 'P34 Company',
      wikipedia_revision_id: 1001,
      wikipedia_document_id: wikiDoc?.id,
      source_id: fixtureId,
      method: 'import',
      method_version: 'p216-check@1.0.0',
    });
    const companySources = await db
      .from('company_sources')
      .select(
        'source_id, external_id, source_url, method, method_version, fields, ingestion_run_id',
      )
      .eq('company_id', company.data?.id as string);
    logger.info('company_sources', { rows: companySources.data });
    expect(companySources.data).toEqual([
      {
        source_id: wikipediaId,
        external_id: 'P34_Company',
        source_url: WIKI_URL,
        method: 'api',
        method_version: 'wikipedia@0.0.0-check',
        fields: ['wikipedia_document_id', 'wikipedia_revision_id', 'wikipedia_title'],
        ingestion_run_id: ctx.runId,
      },
    ]);

    // A new revision updates the page's summary in place, and the enrichment follows it.
    const revised = counts(await write('document', documents('P34 Company, revised.', 1002)));
    expect(revised).toMatchObject({ inserted: 0, updated: 1, unchanged: 1, rejected: 0 });
    const after = await db
      .from('documents')
      .select('id, summary, wikipedia_revision_id')
      .eq('url_normalized', WIKI_URL)
      .single();
    expect(after.data).toEqual({
      id: wikiDoc?.id,
      summary: 'P34 Company, revised.',
      wikipedia_revision_id: 1002,
    });
  });

  it('discontinues an unseen product, refuses a mass deactivation and revives on sight (P3.6)', async () => {
    const sourceId = ctx.source.id;
    // The share math below assumes the 5 test products are the fixture source's only active ones.
    const active = await db
      .from('products')
      .select('external_id')
      .eq('source_id', sourceId)
      .eq('status', 'active');
    const wanted = products().map((p) => p.external_id);
    const leftovers = (active.data ?? [])
      .map((r) => r.external_id)
      .filter((id) => !wanted.includes(id));
    // Names what is in the way (an interrupted e2e run); e2e global setup sweeps those after an hour.
    expect(leftovers, 'other active fixture-source products (stale e2e rows?)').toEqual([]);
    expect(active.data?.map((r) => r.external_id).sort()).toEqual(wanted);
    const missing = `${TAG}-5`;
    const seen = new Set(
      products().flatMap((p) => (p.external_id === missing ? [] : [p.external_id])),
    );

    // 1 of 5 is over the 10% default, so the default refuses and changes nothing.
    await expect(deactivateUnseenProducts(db, sourceId, seen)).rejects.toThrow(
      /Refused to discontinue 1 of 5/,
    );
    expect(await deactivateUnseenProducts(db, sourceId, seen, 1)).toBe(1);
    expect(await deactivateUnseenProducts(db, sourceId, seen, 1)).toBe(0);
    const gone = await db
      .from('products')
      .select('status, content_hash')
      .eq('external_id', missing)
      .single();
    expect(gone.data).toEqual({ status: 'discontinued', content_hash: null });

    // Seen again: the cleared hash makes the writer rewrite the row as active.
    const back = counts(await write('product', products().slice(4)));
    expect(back).toMatchObject({ inserted: 0, updated: 1, unchanged: 0, rejected: 0 });
    const revived = await db
      .from('products')
      .select('status, content_hash')
      .eq('external_id', missing)
      .single();
    expect(revived.data?.status).toBe('active');
    expect(revived.data?.content_hash).not.toBeNull();
    logger.info('deactivation', { discontinued: 1, revived: back.updated });
  });

  it('never writes an older reading over a newer one (P3.7)', async () => {
    const at = (iso: string, name: string) =>
      products({ 3: { name, source_modified_at: iso } }).slice(3, 4);
    const stored = async () =>
      (
        await db
          .from('products')
          .select('name, source_modified_at')
          .eq('external_id', `${TAG}-4`)
          .single()
      ).data;

    const newer = counts(await write('product', at('2026-10-30T05:00:00.000Z', 'P37 Newer')));
    expect(newer).toMatchObject({ inserted: 0, updated: 1, unchanged: 0, rejected: 0 });
    // An older delta file arriving after the export: counted unchanged, the row keeps the newer data.
    const older = counts(await write('product', at('2026-10-17T05:00:00.000Z', 'P37 Older')));
    expect(older).toMatchObject({ inserted: 0, updated: 0, unchanged: 1, rejected: 0 });
    expect(await stored()).toEqual({
      name: 'P37 Newer',
      source_modified_at: '2026-10-30T05:00:00+00:00',
    });
    // The same time with other content still updates: only a strictly older reading is skipped.
    const same = counts(await write('product', at('2026-10-30T05:00:00.000Z', 'P37 Same time')));
    expect(same).toMatchObject({ updated: 1, unchanged: 0 });
    logger.info('older reading', { newer: newer.updated, older: older.unchanged });
  });

  it('keeps a resolved brand and category through an OFF-style re-write (P4.2)', async () => {
    const record = (i: number, over: Partial<RecordInputOf<'product'>> = {}) =>
      parse('product', {
        gtin: RESOLVED_GTINS[i] as string,
        external_id: `${TAG}-resolved-${i}`,
        name: `P42 Product ${i}`,
        brand_text: 'P42 Brand',
        ...prov(),
        ...over,
      });
    const stored = async () =>
      (
        await db
          .from('products')
          .select('name, brand_id, category_id')
          .eq('gtin', RESOLVED_GTINS[0] as string)
          .single()
      ).data;
    const idOf = async (table: 'brands' | 'categories', slug: string) =>
      (await db.from(table).select('id').eq('slug', slug).single()).data?.id as string;

    // One batch with and without a slug: the writer leaves the column out for one row only.
    const first = await write('product', [
      record(0),
      record(1, { brand_slug: BRANDS[0] as string }),
    ]);
    expect(counts(first)).toMatchObject({ inserted: 2, rejected: 0 });
    expect(await stored()).toMatchObject({ brand_id: null, category_id: null });
    const other = await db
      .from('products')
      .select('brand_id')
      .eq('gtin', RESOLVED_GTINS[1] as string)
      .single();
    const brandA = await idOf('brands', BRANDS[0] as string);
    expect(other.data?.brand_id).toBe(brandA);

    // A job sets both columns directly, and the content hash stays as the import wrote it.
    const category = await db
      .from('categories')
      .insert({ slug: CATEGORY, name: 'P42 Category', level: 0 })
      .select('id')
      .single();
    if (category.error) throw new Error(category.error.message);
    const resolved = { brand_id: brandA, category_id: category.data.id };
    const job = await db
      .from('products')
      .update(resolved)
      .eq('gtin', RESOLVED_GTINS[0] as string);
    if (job.error) throw new Error(job.error.message);

    const same = counts(await write('product', [record(0)]));
    expect(same).toMatchObject({ inserted: 0, updated: 0, unchanged: 1, rejected: 0 });
    expect(await stored()).toMatchObject(resolved);

    const renamed = { name: 'P42 Renamed' };
    const changed = counts(await write('product', [record(0, renamed)]));
    expect(changed).toMatchObject({ inserted: 0, updated: 1, unchanged: 0, rejected: 0 });
    expect(await stored()).toEqual({ ...renamed, ...resolved });

    const again = counts(await write('product', [record(0, renamed)]));
    expect(again).toMatchObject({ updated: 0, unchanged: 1 });

    // An unknown slug isn't an opinion either.
    const unknown = counts(
      await write('product', [record(0, { ...renamed, brand_slug: `${TAG}-no-such-brand` })]),
    );
    expect(unknown).toMatchObject({ updated: 0, unchanged: 1, rejected: 0 });
    expect(await stored()).toEqual({ ...renamed, ...resolved });

    // A slug the source does name still writes.
    const brandB = await idOf('brands', BRANDS[1] as string);
    const named = { ...renamed, brand_slug: BRANDS[1] as string };
    const explicit = counts(await write('product', [record(0, named)]));
    expect(explicit).toMatchObject({ updated: 1, rejected: 0 });
    expect(await stored()).toEqual({ ...renamed, ...resolved, brand_id: brandB });
    const settled = counts(await write('product', [record(0, named)]));
    expect(settled).toMatchObject({ updated: 0, unchanged: 1 });
    logger.info('resolved columns', { changed: changed.updated, unchanged: again.unchanged });
  });

  it('sends a record whose code now normalizes to a GTIN another row holds to product_sources (P4.3)', async () => {
    const [holderId, strayId, newId, pairA, pairB] = COLLISION_IDS as [
      string,
      string,
      string,
      string,
      string,
    ];
    const record = (external_id: string, g: string, name: string) =>
      parse('product', { gtin: g, external_id, name, brand_text: 'P43 Brand', ...prov() });
    const row = async (external_id: string) =>
      (
        await db
          .from('products')
          .select('id, gtin, name, status, merged_into_id')
          .eq('external_id', external_id)
          .maybeSingle()
      ).data;
    const sources = async () =>
      (
        await db
          .from('product_sources')
          .select('product_id, external_id')
          .in('external_id', COLLISION_IDS)
          .order('external_id')
      ).data ?? [];

    // Before: the UPC-A row, and the UPC-E row stored under its EAN-8 reading.
    const first = counts(
      await write('product', [
        record(holderId, HOLDER_GTIN, 'P43 Holder'),
        record(strayId, STRAY_GTIN, 'P43 Stray'),
      ]),
    );
    expect(first).toMatchObject({ inserted: 2, rejected: 0 });
    const holder = await row(holderId);

    // The UPC-E code now normalizes to the holder's GTIN.
    const moved = counts(await write('product', [record(strayId, HOLDER_GTIN, 'P43 Stray')]));
    expect(moved).toMatchObject({ inserted: 1, updated: 1, rejected: 0 });
    expect(await row(holderId)).toEqual(holder);
    expect(await row(strayId)).toMatchObject({
      gtin: null,
      status: 'merged',
      merged_into_id: holder?.id,
    });

    // A new code from the same source under the same GTIN: beside the holder, which keeps its name.
    const added = counts(await write('product', [record(newId, HOLDER_GTIN, 'P43 New')]));
    expect(added).toMatchObject({ inserted: 1, updated: 0, rejected: 0 });
    expect(await row(newId)).toBeNull();
    expect(await sources()).toEqual([
      { product_id: holder?.id, external_id: newId },
      { product_id: holder?.id, external_id: strayId },
    ]);

    // Two codes for one GTIN no row holds yet, in one batch: the first writes it.
    const pair = counts(
      await write('product', [
        record(pairA, PAIR_GTIN, 'P43 Pair A'),
        record(pairB, PAIR_GTIN, 'P43 Pair B'),
      ]),
    );
    expect(pair).toMatchObject({ inserted: 2, updated: 0, rejected: 0 });
    const a = await row(pairA);
    expect(a).toMatchObject({ gtin: PAIR_GTIN, name: 'P43 Pair A' });
    expect(await row(pairB)).toBeNull();
    expect((await sources()).find((r) => r.external_id === pairB)).toEqual({
      product_id: a?.id,
      external_id: pairB,
    });

    const again = counts(
      await write('product', [
        record(holderId, HOLDER_GTIN, 'P43 Holder'),
        record(strayId, HOLDER_GTIN, 'P43 Stray'),
        record(newId, HOLDER_GTIN, 'P43 New'),
        record(pairA, PAIR_GTIN, 'P43 Pair A'),
        record(pairB, PAIR_GTIN, 'P43 Pair B'),
      ]),
    );
    expect(again).toMatchObject({ inserted: 0, updated: 0, unchanged: 5, rejected: 0 });
    logger.info('same-source collision', { moved, added, again });
  });
});
