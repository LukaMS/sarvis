// Local-stack check for P5B.15 (P6.12: it writes, so PIPELINE_TARGET=local only) (D-153): the seed jobs and link-brands respect what an admin
// decided. Everything runs on fixture rows tagged `p5b15-check`, with a throwaway admin account,
// and is deleted afterwards, even when a step fails.
//
//   1. brand-seed with a fixture list writes a company, a brand and its edge; a second run reads 0.
//      An admin renames the brand through `admin_edit_brand`; the next run reads 0, the name
//      stays, and the run reports `admin_decision_kept`.
//   2. A fixture brand an admin rejected through `admin_review_entity`: link-brands (scan limited
//      to the fixture products) makes 0 new brands and clears the product it had linked; a second
//      run reads 0.
//   3. The database halves of the other fixes: the guarded alias patch (a stale read writes
//      nothing), superseding a candidate dismisses its open queue row and reviving it makes it
//      pending, and a rejected legacy product gives its GTIN up with an audit row.
//   4. brand-fix merges a duplicate company (P7.15): its rows move with an audit row each, a clash
//      stays, the old slug opens the survivor for an anonymous user, and a second run reads 0.
//
//   npm run check:admin-decisions --workspace @sarvis/pipeline
import { randomUUID } from 'node:crypto';

import type { Database } from '@sarvis/core';
import { RECORD_SCHEMAS } from '@sarvis/core';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getServiceClient } from '../db/client.ts';
import { writerFor } from '../db/writers/index.ts';
import { releaseLegacyGtins } from '../db/writers/products.ts';
import { loadEnv } from '../env.ts';
import { createLogger } from '../log.ts';
import type { WriteContext } from '../runs/driver.ts';
import { createSupabaseRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import { supabaseBrandCandidatesDeps } from './brand-candidates.ts';
import type { BrandFix } from './brand-fix-list.ts';
import { createBrandFixJob, supabaseBrandFixDeps } from './brand-fix.ts';
import type { BrandSeed, CompanySeed } from './brand-list.ts';
import { createBrandSeedJob, supabaseBrandSeedDeps } from './brand-seed.ts';
import { createLinkBrandsJob, supabaseLinkBrandsDeps } from './link-brands.ts';
import { type JobOptions, runJob } from './runner.ts';

const TAG = 'p5b15-check';
const CO = `${TAG}-co`;
const SEEDED = `${TAG}-seeded`;
const REJECTED = `${TAG}-rejected`;
const REJECTED_NAME = 'P5B15 Rejected Check';
const PRODUCT_IDS = [`${TAG}-p1`, `${TAG}-p2`];
const LEGACY_ID = `${TAG}-legacy`;
const TWIN = `${TAG}-twin`;
const SURVIVOR = `${TAG}-survivor`;
const PARENT = `${TAG}-parent`;
const DOC_URL = 'https://example.test/p5b15/doc';
const full: JobOptions = { mode: 'full', trigger: 'cli' };
const silent = createLogger({}, () => {});
/**
 * link-brands without the private-label seed list: the check's products name none of its keys, and
 * the seeded brands exist only where brand-seed has run (P6.12: not on a fresh local stack).
 */
const NO_SEEDS = { seeded: new Map<string, string>() };

const COMPANIES: CompanySeed[] = [
  {
    slug: CO,
    name: 'P5B15 Check Co',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'CA',
    headquarters: 'Nowhere',
    wikipedia_title: null,
    citation: 'https://example.test/p5b15/co',
  },
];
const BRANDS: BrandSeed[] = [
  {
    slug: SEEDED,
    name: 'P5B15 Seeded Check',
    owner: CO,
    relation: 'owner',
    isPrivateLabel: false,
    existing: false,
    spellings: [],
    citation: 'https://example.test/p5b15/brand',
  },
];

/** GTIN-14 with a GS1 mod-10 check digit, under an unrestricted 06 prefix. */
function gtin(n: number): string {
  const body = `0062999915${String(n).padStart(3, '0')}`;
  const sum = [...body].reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 3 : 1), 0);
  return body + String((10 - (sum % 10)) % 10);
}

describe('admin decisions on the local stack (P5B.15)', () => {
  const db = getServiceClient();
  const store = createSupabaseRunStore(db);
  const runIds: string[] = [];
  const userIds: string[] = [];
  let admin: ReturnType<typeof createClient<Database>>;
  let ctx: WriteContext & { runId: string };

  const seed = async () => {
    const r = await runJob(
      createBrandSeedJob(supabaseBrandSeedDeps(db), {
        brands: BRANDS,
        companies: COMPANIES,
        parents: [],
      }),
      full,
      { store, log: silent },
    );
    runIds.push(r.runId);
    return r;
  };
  const brandRow = async (slug: string) =>
    (await db.from('brands').select('*').eq('slug', slug).single()).data!;

  beforeAll(async () => {
    const password = `p5b15-${randomUUID()}`;
    const email = `${TAG}-admin-${randomUUID().slice(0, 8)}@test.invalid`;
    const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error || !created.data.user)
      throw new Error(`createUser: ${created.error?.message}`);
    userIds.push(created.data.user.id);
    const p = await db.from('profiles').update({ role: 'admin' }).eq('id', created.data.user.id);
    if (p.error) throw new Error(`profiles: ${p.error.message}`);
    admin = createClient<Database>(loadEnv().supabaseUrl, loadEnv().anonKey ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const s = await admin.auth.signInWithPassword({ email, password });
    if (s.error) throw new Error(`signIn: ${s.error.message}`);

    const source = (await store.loadSource('fixture')) as SourceRow;
    const runId = await store.createRun({
      source_id: source.id,
      job: 'admin-decisions-check',
      job_version: '1.0.0',
      mode: 'sample',
      sample_size: 1,
      triggered_by: 'cli',
      git_sha: null,
      actions_run_url: null,
    });
    runIds.push(runId);
    ctx = { runId, source, rawObjectId: null };
  });

  it('brand-seed keeps an admin edit and reports it; each second run reads 0', async () => {
    const first = await seed();
    expect(first.status).toBe('completed');
    expect(first.counts).toMatchObject({ fetched: 3, inserted: 3 });
    expect((await seed()).counts.fetched).toBe(0);

    const b = await brandRow(SEEDED);
    expect(b.review_status).toBe('approved');
    const edit = await admin.rpc('admin_edit_brand', {
      p_id: b.id,
      p_field: 'name',
      p_value: 'P5B15 Seeded Check (edited)',
      p_note: 'P5B.15 check',
    });
    expect(edit.error).toBeNull();

    const after = await seed();
    expect(after.status).toBe('completed');
    expect(after.counts.fetched).toBe(0);
    expect((await brandRow(SEEDED)).name).toBe('P5B15 Seeded Check (edited)');
    const events = await db
      .from('ingestion_run_events')
      .select('severity, event_type, details')
      .eq('run_id', after.runId)
      .eq('event_type', 'admin_decision_kept');
    expect(events.data).toHaveLength(1);
    expect(events.data![0]).toMatchObject({
      severity: 'warn',
      details: {
        kept: [
          {
            row: SEEDED,
            field: 'name',
            stored: 'P5B15 Seeded Check (edited)',
            list: 'P5B15 Seeded Check',
          },
          // The rename keeps the old name as an alias and locks aliases (admin_rename_aliases).
          { row: SEEDED, field: 'aliases', stored: ['P5B15 Seeded Check'], list: [] },
        ],
      },
    });
  });

  it('link-brands makes no replacement for a rejected brand and unlinks its product', async () => {
    const prov = {
      source_key: 'fixture',
      source_url: 'https://example.test/p5b15',
      fetched_at: new Date().toISOString(),
      method: 'import' as const,
      method_version: 'p5b15-check@1.0.0',
    };
    const wb = await writerFor(db, 'brand').upsert(
      [RECORD_SCHEMAS.brand.parse({ slug: REJECTED, name: REJECTED_NAME, ...prov })],
      ctx,
    );
    expect(wb.rejected).toEqual([]);
    const wp = await writerFor(db, 'product').upsert(
      PRODUCT_IDS.map((external_id, i) =>
        RECORD_SCHEMAS.product.parse({
          gtin: gtin(i + 1),
          external_id,
          name: `P5B15 Product ${i + 1}`,
          brand_text: i === 0 ? REJECTED_NAME : REJECTED_NAME.toUpperCase(),
          ...prov,
        }),
      ),
      ctx,
    );
    expect(wp.rejected).toEqual([]);
    const brand = await brandRow(REJECTED);
    // An earlier link, as link-brands would have made it before the reject.
    await db.from('products').update({ brand_id: brand.id }).eq('external_id', PRODUCT_IDS[0]!);
    const reject = await admin.rpc('admin_review_entity', {
      p_table: 'brands',
      p_id: brand.id,
      p_decision: 'reject',
      p_note: 'P5B.15 check: not a brand',
    });
    expect(reject.error).toBeNull();

    const deps = supabaseLinkBrandsDeps(db);
    const ids = (
      await db.from('products').select('id').in('external_id', PRODUCT_IDS).order('id')
    ).data!.map((r) => r.id);
    // Only the fixture products: the real catalog is not this check's to change.
    const scoped = {
      ...deps,
      scan: async (after: string | null, limit: number) => {
        let q = db
          .from('products')
          .select('id, external_id, brand_text, brand_id, locked_fields, fetched_at')
          .in('id', ids)
          .order('id')
          .limit(limit);
        if (after !== null) q = q.gt('id', after);
        const { data } = await q;
        return (data ?? []).map((r) => ({
          ...r,
          brand_text: r.brand_text ?? '',
          locked_fields: r.locked_fields ?? [],
        }));
      },
    };
    const brandsBefore = (await db.from('brands').select('id', { count: 'exact', head: true }))
      .count;
    const r1 = await runJob(createLinkBrandsJob(scoped, NO_SEEDS), full, { store, log: silent });
    runIds.push(r1.runId);
    expect(r1.status).toBe('completed');
    expect(r1.counts).toMatchObject({ fetched: 1, inserted: 0, updated: 1 });
    const brandsAfter = (await db.from('brands').select('id', { count: 'exact', head: true }))
      .count;
    expect(brandsAfter).toBe(brandsBefore);
    const linked = await db.from('products').select('brand_id').in('external_id', PRODUCT_IDS);
    expect(linked.data!.map((p) => p.brand_id)).toEqual([null, null]);
    const r2 = await runJob(createLinkBrandsJob(scoped, NO_SEEDS), full, { store, log: silent });
    runIds.push(r2.runId);
    expect(r2.counts.fetched).toBe(0);
  });

  it('the guarded alias patch writes nothing from a stale read', async () => {
    const fix = supabaseBrandFixDeps(db);
    const b = await brandRow(REJECTED);
    const fixRow = {
      kind: 'dropAlias',
      brand: REJECTED,
      alias: 'x',
      citation: 'https://e',
      row: 'chk',
    };
    const stale = { ...b, aliases: ['Something else'] };
    expect(
      await fix.patchAliases(
        stale as never,
        { aliases: [], locked_fields: ['aliases'] },
        fixRow as never,
        ctx as never,
      ),
    ).toBe(false);
    const quoted = { ...b, aliases: [] as string[] };
    await db
      .from('brands')
      .update({ aliases: ['Quote "x", y'] })
      .eq('id', b.id);
    expect(
      await fix.patchAliases(
        { ...quoted, aliases: ['Quote "x", y'] } as never,
        { aliases: [], locked_fields: [...b.locked_fields, 'aliases'] },
        fixRow as never,
        ctx as never,
      ),
    ).toBe(true);
    expect((await brandRow(REJECTED)).aliases).toEqual([]);
  });

  it('superseding dismisses the queue row; reviving makes the candidate pending', async () => {
    const b = await brandRow(SEEDED);
    const co = (await db.from('companies').select('id').eq('slug', CO).single()).data!;
    const cand = await db
      .from('match_candidates')
      .insert({
        kind: 'brand_company',
        subject_type: 'brands',
        subject_id: b.id,
        candidate_type: 'companies',
        candidate_id: co.id,
        score: 0.5,
        match_method: 'trigram',
        match_method_version: 'brand-candidates@1.0.0',
        features: {},
        reason: 'P5B.15 check',
        run_id: ctx.runId,
      })
      .select('id')
      .single();
    expect(cand.error).toBeNull();
    const id = cand.data!.id;
    const q = await db.from('review_queue').insert({
      item_type: 'match_candidate',
      item_table: 'match_candidates',
      item_id: String(id),
      reason: 'P5B.15 check',
    });
    expect(q.error).toBeNull();
    const deps = supabaseBrandCandidatesDeps(db);
    expect(await deps.supersede([id])).toBe(1);
    const queue = await db.from('review_queue').select('status').eq('item_id', String(id));
    expect(queue.data!.map((r) => r.status)).toEqual(['dismissed']);
    const [stored] = await deps.stored([b.id]);
    expect(stored).toMatchObject({ status: 'superseded', decision_method: 'auto' });
    const revived = await deps.revive(
      [
        {
          id,
          subjectId: b.id,
          candidate: {
            companyId: co.id,
            score: 0.6,
            method: 'trigram',
            reason: 'P5B.15 check again',
            features: {},
          },
        },
      ],
      ctx.runId,
    );
    expect(revived).toBe(1);
    const [again] = await deps.stored([b.id]);
    expect(again).toMatchObject({ status: 'pending', decision_method: null });
  });

  it('a rejected legacy product gives its GTIN up, with an audit row', async () => {
    const code = gtin(9);
    const ins = await db
      .from('products')
      .insert({
        gtin: code,
        external_id: LEGACY_ID,
        name: 'P5B15 Legacy',
        source_id: ctx.source.id,
        source_url: 'https://example.test/p5b15',
        fetched_at: new Date().toISOString(),
        method: 'legacy-import',
        method_version: 'p5b15-check@1.0.0',
        review_status: 'rejected',
        decision_method: 'admin',
        reviewed_at: new Date().toISOString(),
      })
      .select('*')
      .single();
    expect(ins.error).toBeNull();
    const held = ins.data!;
    const payload = {
      gtin: code,
      source_id: ctx.source.id,
      external_id: `${TAG}-off-record`,
      method_version: 'p5b15-check@1.0.0',
    } as never;
    expect(await releaseLegacyGtins(db, [{ held, payload }])).toHaveLength(1);
    const row = await db.from('products').select('gtin, review_status').eq('id', held.id).single();
    expect(row.data).toEqual({ gtin: null, review_status: 'rejected' });
    const audit = await db
      .from('audit_log')
      .select('changes')
      .eq('table_name', 'products')
      .eq('row_id', held.id);
    expect(audit.data).toHaveLength(1);
    // A second release finds nothing to free.
    expect(await releaseLegacyGtins(db, [{ held, payload }])).toHaveLength(0);
  });

  it('brand-fix merges a duplicate company and closes a parent with its pending twin', async () => {
    const prov = {
      source_id: ctx.source.id,
      fetched_at: new Date().toISOString(),
      method: 'legacy-import',
      method_version: 'p5b15-check@1.0.0',
    };
    const must = <T>(r: { data: T; error: { message: string } | null }): NonNullable<T> => {
      if (r.error || r.data === null) throw new Error(r.error?.message ?? 'no row');
      return r.data as NonNullable<T>;
    };
    const co = (slug: string, name: string, over: object = {}) => ({
      slug,
      name,
      review_status: 'approved',
      reviewed_at: prov.fetched_at,
      decision_method: 'auto',
      ...prov,
      ...over,
    });
    const legacy = {
      review_status: 'pending',
      reviewed_at: null,
      decision_method: null,
      description: 'Unreviewed text',
    };
    const cos = must(
      await db
        .from('companies')
        .insert([
          co(TWIN, 'P5B15 Twin', legacy),
          co(SURVIVOR, 'P5B15 Survivor', { description: null }),
          co(PARENT, 'P5B15 Parent', { description: null }),
        ])
        .select('id, slug'),
    );
    const id = (slug: string) => cos.find((c) => c.slug === slug)!.id;
    const [twin, survivor] = [id(TWIN), id(SURVIVOR)];
    const doc = must(
      await db
        .from('documents')
        .insert({ url: DOC_URL, url_normalized: DOC_URL, kind: 'news', ...prov })
        .select('id')
        .single(),
    );
    const link = { document_id: doc.id, relevance: 1, stance: 'neutral', ...prov };
    must(
      await db
        .from('document_entities')
        .insert({ company_id: twin, ...link })
        .select('id'),
    );
    must(
      await db
        .from('company_scores')
        .insert({ company_id: twin, category: 'overall', rating: 'Mixed', ...prov })
        .select('id'),
    );
    const event = { kind: 'award', title: 'P5B15 event', ...prov };
    must(
      await db
        .from('company_events')
        .insert([
          { company_id: twin, ...event },
          { company_id: survivor, ...event },
          { company_id: twin, ...event, title: 'P5B15 other event' },
        ])
        .select('id'),
    );
    const cert = { company_id: twin, scheme: 'fairtrade', ...prov };
    must(await db.from('certifications').insert(cert).select('id'));
    must(
      await db
        .from('review_queue')
        .insert({ item_type: 'legacy_fact', item_table: 'companies', item_id: twin })
        .select('id'),
    );
    const edge = {
      parent_company_id: id(PARENT),
      child_company_id: survivor,
      relation: 'subsidiary',
      ...prov,
    };
    const approved = {
      review_status: 'approved',
      reviewed_at: prov.fetched_at,
      decision_method: 'auto',
    };
    must(
      await db
        .from('company_ownership')
        .insert({ ...edge, ...approved, valid_from: '1998-01-01' })
        .select('id'),
    );
    must(await db.from('company_ownership').insert(edge).select('id'));

    const by = { citation: 'https://example.test/p5b15', row: 'check' };
    const fixes: BrandFix[] = [
      { kind: 'mergeCompany', company: TWIN, into: SURVIVOR, ...by },
      { kind: 'closeParent', child: SURVIVOR, parent: PARENT, ...by },
      {
        kind: 'setField',
        company: SURVIVOR,
        field: 'website',
        value: 'https://survivor.test',
        ...by,
      },
    ];
    const fix = async () => {
      const r = await runJob(
        createBrandFixJob(supabaseBrandFixDeps(db), {
          fixes,
          companies: [],
          brands: [],
          parents: [],
        }),
        full,
        { store, log: silent },
      );
      runIds.push(r.runId);
      return r;
    };
    const first = await fix();
    expect(first.errorSummary).toBeNull();
    expect(first.counts).toMatchObject({ fetched: 4, updated: 4 });

    const rows = must(await db.from('companies').select('*').in('id', [twin, survivor]));
    expect(rows.find((r) => r.id === twin)).toMatchObject({
      status: 'merged',
      merged_into_id: survivor,
      review_status: 'approved',
      description: null,
    });
    expect(rows.find((r) => r.id === survivor)).toMatchObject({
      website: 'https://survivor.test',
      locked_fields: ['website'],
    });
    const moved = async (table: 'document_entities' | 'company_scores' | 'certifications') =>
      must(await db.from(table).select('id').eq('company_id', survivor)).length;
    expect(await moved('document_entities')).toBe(1);
    expect(await moved('company_scores')).toBe(1);
    expect(await moved('certifications')).toBe(1);
    // The clashing event stays on the merged row; the other one moved.
    const events = must(
      await db.from('company_events').select('company_id').like('title', 'P5B15%'),
    );
    expect(events.filter((e) => e.company_id === survivor)).toHaveLength(2);
    expect(events.filter((e) => e.company_id === twin)).toHaveLength(1);
    const edges = must(
      await db.from('company_ownership').select('review_status').eq('child_company_id', survivor),
    );
    expect(edges.map((e) => e.review_status)).toEqual(['rejected', 'rejected']);
    const queue = must(await db.from('review_queue').select('status').eq('item_id', twin));
    expect(queue).toEqual([{ status: 'dismissed' }]);
    const audit = must(await db.from('audit_log').select('action, changes').eq('row_id', twin));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'merge',
      changes: { description: ['Unreviewed text', null] },
    });

    const anon = createClient<Database>(loadEnv().supabaseUrl, loadEnv().anonKey ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const page = await anon.rpc('get_company', { p_slug: TWIN });
    expect(page.error).toBeNull();
    expect(JSON.stringify(page.data)).toContain(SURVIVOR);
    expect(JSON.stringify(page.data)).not.toContain('Unreviewed text');

    expect((await fix()).counts.fetched).toBe(0);
  });

  afterAll(async () => {
    const brandIds = (
      await db.from('brands').select('id').in('slug', [SEEDED, REJECTED])
    ).data!.map((r) => r.id);
    const companyIds = (
      await db.from('companies').select('id').in('slug', [CO, TWIN, SURVIVOR, PARENT])
    ).data!.map((r) => r.id);
    const productIds = (
      await db
        .from('products')
        .select('id')
        .in('external_id', [...PRODUCT_IDS, LEGACY_ID])
    ).data!.map((r) => r.id);
    const edgeIds = (
      await db.from('brand_ownership').select('id').in('brand_id', brandIds)
    ).data!.map((r) => String(r.id));
    const candIds = (
      await db.from('match_candidates').select('id').in('subject_id', brandIds)
    ).data!.map((r) => String(r.id));
    const ofCompanies = async (
      table: 'document_entities' | 'company_scores' | 'company_events' | 'certifications',
    ) =>
      (await db.from(table).select('id').in('company_id', companyIds)).data!.map((r) =>
        String(r.id),
      );
    const linkIds = [
      ...(await ofCompanies('document_entities')),
      ...(await ofCompanies('company_scores')),
      ...(await ofCompanies('company_events')),
      ...(await ofCompanies('certifications')),
      ...(
        await db.from('company_ownership').select('id').in('child_company_id', companyIds)
      ).data!.map((r) => String(r.id)),
    ];
    const rowIds = [...linkIds, ...brandIds, ...companyIds, ...productIds, ...edgeIds, ...candIds];
    const steps = [
      await db.from('review_queue').delete().in('item_id', rowIds),
      await db.from('audit_log').delete().in('row_id', rowIds),
      await db.from('match_candidates').delete().in('id', candIds.map(Number)),
      await db.from('product_sources').delete().in('product_id', productIds),
      await db.from('products').delete().in('id', productIds),
      await db.from('brand_ownership').delete().in('brand_id', brandIds),
      await db.from('brands').delete().in('id', brandIds),
      await db.from('document_entities').delete().in('company_id', companyIds),
      await db.from('documents').delete().eq('url', DOC_URL),
      await db.from('company_scores').delete().in('company_id', companyIds),
      await db.from('company_events').delete().in('company_id', companyIds),
      await db.from('certifications').delete().in('company_id', companyIds),
      await db.from('company_ownership').delete().in('child_company_id', companyIds),
      await db.from('companies').delete().eq('slug', TWIN),
      await db.from('companies').delete().in('id', companyIds),
      await db.from('ingestion_runs').delete().in('id', runIds),
    ];
    for (const id of userIds) await db.auth.admin.deleteUser(id);
    const failed = steps.filter((s) => s.error).map((s) => s.error!.message);
    expect(failed).toEqual([]);
  });
});
