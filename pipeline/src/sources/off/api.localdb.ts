// Local-stack check (P6.12: PIPELINE_TARGET=local only) for the on-scan OFF API lookup (P4B.6, D-121), with OFF mocked: no request
// leaves the machine. Since P4B.7 it also checks that a stored product whose brand string names a
// known brand is linked to it at once; since P5B.10, the code forms sent for a UPC-E and the
// per-caller budget. Uses made-up GTINs (Japan prefix 45, and three UPC-E codes) that no source
// has, and deletes everything it wrote, before and after.
//
//   npm run check:off-lookup --workspace @sarvis/pipeline
import { createClient } from '@supabase/supabase-js';
import { normalizeGtin } from '@sarvis/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getServiceClient } from '../../db/client.ts';
import { loadEnv } from '../../env.ts';
import type { BrandSeed, CompanySeed } from '../../jobs/brand-list.ts';
import { createBrandSeedJob, supabaseBrandSeedDeps } from '../../jobs/brand-seed.ts';
import { runJob } from '../../jobs/runner.ts';
import { createLogger } from '../../log.ts';
import { createSupabaseRunStore } from '../../runs/store.ts';
import { type LookupDeps, lookupOffProduct, offApiCodeUrl, offApiUrl } from './api.ts';
import { callerKey } from './caller.ts';
import { OFF_VERSION } from './map.ts';

/** A valid EAN-13 from 12 digits. */
function ean13(base: string): string {
  for (let d = 0; d <= 9; d++) {
    const n = normalizeGtin(`${base}${d}`);
    if (n.kind === 'gtin') return `${base}${d}`;
  }
  throw new Error(`no check digit for ${base}`);
}

const HIT = ean13('459990000001');
const MISS = ean13('459990000002');
const BUSY = ean13('459990000003');
const DOWN = ean13('459990000004');
const BRANDED = ean13('459990000005');
const LIMITED = ean13('459990000006');
/** UPC-E codes (number system 0) as a scanner reads them; their GTINs are 00098765000052 etc. */
const UPC_HIT = '09876552';
const UPC_MISS = '09876569';
const UPC_LONG = '09876576';
const CODES = [HIT, MISS, BUSY, DOWN, BRANDED, LIMITED];
const UPC_CODES = [UPC_HIT, UPC_MISS, UPC_LONG];
/**
 * A brand with an approved owner, seeded by the check itself (P6.12: the local stack has no real
 * catalog). It plays the part a known brand such as Twix played on dev.
 */
const OWNED_CO = 'p4b7-check-co';
const OWNED_BRAND = 'p4b7-check-bar';
const OWNED_BRAND_NAME = 'P4B7 Check Bar';
const SEED_COMPANIES: CompanySeed[] = [
  {
    slug: OWNED_CO,
    name: 'P4B7 Check Co',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'CA',
    headquarters: 'Nowhere',
    wikipedia_title: null,
    citation: 'https://example.test/p4b7/co',
  },
];
const SEED_BRANDS: BrandSeed[] = [
  {
    slug: OWNED_BRAND,
    name: OWNED_BRAND_NAME,
    owner: OWNED_CO,
    relation: 'owner',
    isPrivateLabel: false,
    existing: false,
    spellings: [],
    citation: 'https://example.test/p4b7/brand',
  },
];

const gtinOf = (code: string) => {
  const n = normalizeGtin(code);
  if (n.kind !== 'gtin') throw new Error(`${code} is not a GTIN`);
  return n.value;
};
const GTINS = [...CODES, ...UPC_CODES].map(gtinOf);

function answer(code: string, brands = 'Sarvis Test Brand') {
  return {
    code,
    status: 1,
    product: {
      code,
      product_name: 'Sarvis Test Matcha Wafers',
      brands,
      categories_tags: ['en:snacks', 'en:biscuits-and-cakes'],
      countries_tags: ['en:japan'],
      labels_tags: ['en:vegetarian'],
      quantity: '120 g',
      product_quantity: 120,
      last_modified_t: 1796000000,
      image_url: `https://images.openfoodfacts.org/images/products/459/990/000/${code.slice(9)}/front_en.3.400.jpg`,
    },
  };
}

/** A fetch that answers from a script and records what was asked. */
function mockFetch(reply: (url: string) => Response | Promise<Response>) {
  const calls: { url: string; ua: string | null }[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    calls.push({ url: u, ua: new Headers(init?.headers).get('User-Agent') });
    return reply(u);
  }) as typeof fetch;
  return { fn, calls };
}

describe('OFF API lookup on a scan miss (P4B.6)', () => {
  const db = getServiceClient();
  const { supabaseUrl, anonKey } = loadEnv();
  const anon = createClient(supabaseUrl, anonKey ?? '', { auth: { persistSession: false } });
  const UA = 'Sarvis/0.0.0 (test@example.com)';
  // Keys made with a secret of this run, so a re-run within the hour starts with fresh budgets.
  const secret = `check-off-lookup-${Date.now()}`;
  const callers: string[] = [];
  const key = async (id: string) => {
    const k = await callerKey('ip', id, secret);
    callers.push(k);
    return k;
  };
  const deps = (f: typeof fetch, extra: Partial<LookupDeps> = {}): LookupDeps => ({
    db,
    fetch: f,
    userAgent: UA,
    caller: () => key('caller-a'),
    // The global minute cap counts real lookups too; this check is mocked, so it isn't the subject.
    perMinute: 100,
    ...extra,
  });

  const seedRunIds: string[] = [];

  async function seedOwnedBrand() {
    const r = await runJob(
      createBrandSeedJob(supabaseBrandSeedDeps(db), {
        brands: SEED_BRANDS,
        companies: SEED_COMPANIES,
        parents: [],
      }),
      { mode: 'full', trigger: 'cli' },
      { store: createSupabaseRunStore(db), log: createLogger({}, () => {}) },
    );
    seedRunIds.push(r.runId);
    if (r.status !== 'completed') throw new Error(`seeding the check brand: ${r.status}`);
  }

  async function removeOwnedBrand() {
    const brandIds = (await db.from('brands').select('id').eq('slug', OWNED_BRAND)).data!.map(
      (r) => r.id,
    );
    const companyIds = (await db.from('companies').select('id').eq('slug', OWNED_CO)).data!.map(
      (r) => r.id,
    );
    const edgeIds = (
      await db.from('brand_ownership').select('id').in('brand_id', brandIds)
    ).data!.map((r) => String(r.id));
    const rowIds = [...brandIds, ...companyIds, ...edgeIds];
    const steps = [
      await db.from('review_queue').delete().in('item_id', rowIds),
      await db.from('audit_log').delete().in('row_id', rowIds),
      await db.from('brand_ownership').delete().in('brand_id', brandIds),
      await db.from('brands').delete().in('id', brandIds),
      await db.from('companies').delete().in('id', companyIds),
      await db.from('ingestion_runs').delete().in('id', seedRunIds),
    ];
    const failed = steps.filter((s) => s.error).map((s) => s.error!.message);
    if (failed.length > 0) throw new Error(`removing the check brand: ${failed.join('; ')}`);
  }

  async function cleanup() {
    const { data: rows, error } = await db.from('products').select('id').in('gtin', GTINS);
    if (error) throw error;
    const ids = (rows ?? []).map((r) => r.id);
    await db.from('off_lookups').delete().in('gtin', GTINS);
    if (callers.length > 0) await db.from('off_lookup_calls').delete().in('caller', callers);
    if (ids.length > 0) {
      await db.from('review_queue').delete().eq('item_table', 'products').in('item_id', ids);
      await db.from('product_sources').delete().in('product_id', ids);
      const { error: e } = await db.from('products').delete().in('id', ids);
      if (e) throw e;
    }
  }

  beforeAll(async () => {
    await cleanup();
    await removeOwnedBrand();
    await seedOwnedBrand();
  });
  afterAll(async () => {
    await cleanup();
    await removeOwnedBrand();
  });

  it('stores a product OFF has, and a second scan makes no OFF call', async () => {
    const off = mockFetch(() => Response.json(answer(HIT)));
    const first = await lookupOffProduct(HIT, deps(off.fn));
    expect(first).toMatchObject({ status: 'found', fromOff: true });
    expect(off.calls).toEqual([{ url: offApiUrl(GTINS[0] as string), ua: UA }]);

    const { data: p, error } = await db
      .from('products')
      .select(
        'id, gtin, external_id, name, brand_text, net_quantity, net_unit, status, review_status, decision_method, method, method_version, source_id, ingestion_run_id, image_key, label_codes',
      )
      .eq('gtin', GTINS[0] as string)
      .single();
    if (error) throw error;
    const { data: src } = await db.from('sources').select('id').eq('key', 'off-api').single();
    expect(p).toMatchObject({
      external_id: HIT,
      name: 'Sarvis Test Matcha Wafers',
      brand_text: 'Sarvis Test Brand',
      net_quantity: 120,
      net_unit: 'g',
      status: 'active',
      review_status: 'approved',
      decision_method: 'auto',
      method: 'api',
      method_version: `off@${OFF_VERSION}`,
      source_id: src?.id,
      ingestion_run_id: null,
    });
    expect(first.status === 'found' && first.productId).toBe(p.id);

    const { data: log } = await db
      .from('off_lookups')
      .select('*')
      .eq('gtin', GTINS[0] as string)
      .single();
    expect(log).toMatchObject({ outcome: 'found', product_id: p.id, http_status: 200, calls: 1 });
    expect((log?.response as { product: { code: string } }).product.code).toBe(HIT);

    // The app reads it as anyone would.
    const { data: shown } = await anon.rpc('find_product_by_gtin', { p_gtin: GTINS[0] as string });
    expect(shown).toBe(p.id);
    const { data: page } = await anon.rpc('get_product', { p_id: p.id });
    expect(page?.[0]).toMatchObject({ name: 'Sarvis Test Matcha Wafers' });
    expect(page?.[0]?.source_name).toContain('Open Food Facts');

    const again = mockFetch(() => Response.json(answer(HIT)));
    expect(await lookupOffProduct(HIT, deps(again.fn))).toEqual({
      status: 'found',
      productId: p.id,
      fromOff: false,
    });
    expect(again.calls).toEqual([]);

    // An unknown brand string is left for link-brands: no brand row is created.
    const { data: after } = await db.from('products').select('brand_id').eq('id', p.id).single();
    expect(after?.brand_id).toBeNull();
    const { count: made } = await db
      .from('brands')
      .select('id', { count: 'exact', head: true })
      .ilike('name', 'Sarvis Test Brand');
    expect(made).toBe(0);
  });

  it('links a known brand at once, picking the part with an owner (P4B.7)', async () => {
    const off = mockFetch(() =>
      Response.json(answer(BRANDED, `Sarvis Test Maker, ${OWNED_BRAND_NAME}`)),
    );
    const out = await lookupOffProduct(BRANDED, deps(off.fn));
    expect(out).toMatchObject({ status: 'found', fromOff: true });
    const { data: owned } = await db.from('brands').select('id').eq('slug', OWNED_BRAND).single();
    const { data: p } = await db
      .from('products')
      .select('brand_id')
      .eq('gtin', GTINS[4] as string)
      .single();
    expect(owned?.id).toBeTruthy();
    expect(p?.brand_id).toBe(owned?.id);
    const { data: log } = await db
      .from('off_lookups')
      .select('reason')
      .eq('gtin', GTINS[4] as string)
      .single();
    expect(log?.reason).toBeNull();
    // The app shows the brand and its owner.
    const { data: page } = await anon.rpc('get_product', {
      p_id: out.status === 'found' ? out.productId : '',
    });
    expect(page?.[0]).toMatchObject({ brand_slug: OWNED_BRAND, owner_relation: 'owner' });
    expect(page?.[0]?.chain).toEqual([expect.objectContaining({ kind: 'company' })]);
  });

  it('caches a code OFF does not have', async () => {
    const off = mockFetch(() =>
      Response.json({ status: 0, status_verbose: 'product not found' }, { status: 404 }),
    );
    expect(await lookupOffProduct(MISS, deps(off.fn))).toEqual({
      status: 'not_found',
      reason: 'not_in_off',
      cached: false,
    });
    expect(await lookupOffProduct(MISS, deps(off.fn))).toEqual({
      status: 'not_found',
      reason: 'cached',
      cached: true,
    });
    expect(off.calls).toHaveLength(1);
    const { count } = await db
      .from('products')
      .select('id', { count: 'exact', head: true })
      .eq('gtin', GTINS[1] as string);
    expect(count).toBe(0);
  });

  it('answers busy at the per-minute cap without calling OFF', async () => {
    const off = mockFetch(() => Response.json(answer(BUSY)));
    expect(await lookupOffProduct(BUSY, deps(off.fn, { perMinute: 0 }))).toEqual({
      status: 'busy',
    });
    expect(off.calls).toEqual([]);
  });

  it('records a failed call and holds the code back for a minute', async () => {
    const down = mockFetch(() => {
      throw new TypeError('fetch failed');
    });
    expect(await lookupOffProduct(DOWN, deps(down.fn))).toMatchObject({ status: 'error' });
    const server = mockFetch(() => new Response('oops', { status: 503 }));
    expect(await lookupOffProduct(DOWN, deps(server.fn))).toEqual({ status: 'busy' });
    expect(server.calls).toEqual([]);
    const { data: log } = await db
      .from('off_lookups')
      .select('outcome, reason')
      .eq('gtin', GTINS[3] as string)
      .single();
    expect(log).toMatchObject({ outcome: 'error' });
    expect(log?.reason).toContain('fetch failed');
  });

  it('asks OFF for a scanned UPC-E as its 8 digits, and stores it under the GTIN (P5B.10)', async () => {
    const off = mockFetch((u) =>
      u.includes(`/${UPC_HIT}.json`)
        ? Response.json(answer(UPC_HIT))
        : Response.json({ status: 0 }, { status: 404 }),
    );
    const out = await lookupOffProduct(UPC_HIT, deps(off.fn));
    expect(out).toMatchObject({ status: 'found', fromOff: true });
    expect(off.calls.map((c) => c.url)).toEqual([offApiCodeUrl(UPC_HIT)]);
    const { data: p } = await db
      .from('products')
      .select('id, gtin, external_id')
      .eq('gtin', gtinOf(UPC_HIT))
      .single();
    expect(p).toMatchObject({ gtin: '00098765000052', external_id: UPC_HIT });
    const { data: log } = await db
      .from('off_lookups')
      .select('outcome, asked')
      .eq('gtin', gtinOf(UPC_HIT))
      .single();
    expect(log).toEqual({ outcome: 'found', asked: [UPC_HIT] });
    // The claim was charged two requests: both forms might have been asked.
    const { data: calls } = await db
      .from('off_lookup_calls')
      .select('requests')
      .in('caller', callers)
      .eq('requests', 2);
    expect(calls?.length).toBeGreaterThanOrEqual(1);
  });

  it('asks the EAN-13 when the 8 digits miss', async () => {
    const long = '0098765000076';
    const off = mockFetch((u) =>
      u.includes(`/${long}.json`)
        ? Response.json(answer(long))
        : Response.json({ status: 0 }, { status: 404 }),
    );
    expect(await lookupOffProduct(UPC_LONG, deps(off.fn))).toMatchObject({ status: 'found' });
    expect(off.calls.map((c) => c.url)).toEqual([offApiCodeUrl(UPC_LONG), offApiCodeUrl(long)]);
    const { data: log } = await db
      .from('off_lookups')
      .select('asked')
      .eq('gtin', gtinOf(UPC_LONG))
      .single();
    expect(log?.asked).toEqual([UPC_LONG, long]);
  });

  it('caches a UPC-E miss only after both forms were asked', async () => {
    const off = mockFetch(() => Response.json({ status: 0 }, { status: 404 }));
    expect(await lookupOffProduct(UPC_MISS, deps(off.fn))).toMatchObject({
      status: 'not_found',
      reason: 'not_in_off',
    });
    expect(off.calls.map((c) => c.url)).toEqual([
      offApiCodeUrl(UPC_MISS),
      offApiCodeUrl('0098765000069'),
    ]);
    expect(await lookupOffProduct(UPC_MISS, deps(off.fn))).toMatchObject({ cached: true });
    expect(off.calls).toHaveLength(2);
  });

  it('refuses a caller over its budget while another caller gets through (P5B.10)', async () => {
    const off = mockFetch(() => Response.json(answer(LIMITED)));
    expect(await lookupOffProduct(LIMITED, deps(off.fn, { callerPerHour: 0 }))).toEqual({
      status: 'busy',
      reason: 'caller_limit',
    });
    expect(off.calls).toEqual([]);
    const other = await lookupOffProduct(
      LIMITED,
      deps(off.fn, { callerPerHour: 1, caller: () => key('caller-b') }),
    );
    expect(other).toMatchObject({ status: 'found', fromOff: true });
    expect(off.calls).toHaveLength(1);
  });

  it('refuses codes that are not product barcodes', async () => {
    const off = mockFetch(() => Response.json({}));
    expect(await lookupOffProduct('4011', deps(off.fn))).toEqual({ status: 'invalid' });
    expect(await lookupOffProduct('12ab', deps(off.fn))).toEqual({ status: 'invalid' });
    expect(off.calls).toEqual([]);
  });
});
