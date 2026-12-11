// Dev-project check for the on-scan OFF API lookup (P4B.6, D-121), with OFF mocked: no request
// leaves the machine. Since P4B.7 it also checks that a stored product whose brand string names a
// known brand is linked to it at once. Uses five made-up GTINs (Japan prefix 45, valid check digits) that no source
// has, and deletes everything it wrote, before and after.
//
//   npm run check:off-lookup --workspace @sarvis/pipeline
import { createClient } from '@supabase/supabase-js';
import { normalizeGtin } from '@sarvis/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getServiceClient } from '../../db/client.ts';
import { type LookupDeps, lookupOffProduct, offApiUrl } from './api.ts';
import { OFF_VERSION } from './map.ts';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const enabled = !!process.env.SUPABASE_DEV_SERVICE_ROLE_KEY && !!url && !!anonKey;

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
const CODES = [HIT, MISS, BUSY, DOWN, BRANDED];
const GTINS = CODES.map((c) => c.padStart(14, '0'));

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

describe.skipIf(!enabled)('OFF API lookup on a scan miss (P4B.6)', () => {
  const db = getServiceClient();
  const anon = createClient(url ?? '', anonKey ?? '', { auth: { persistSession: false } });
  const UA = 'Sarvis/0.0.0 (test@example.com)';
  const deps = (f: typeof fetch, extra: Partial<LookupDeps> = {}): LookupDeps => ({
    db,
    fetch: f,
    userAgent: UA,
    ...extra,
  });

  async function cleanup() {
    const { data: rows, error } = await db.from('products').select('id').in('gtin', GTINS);
    if (error) throw error;
    const ids = (rows ?? []).map((r) => r.id);
    await db.from('off_lookups').delete().in('gtin', GTINS);
    if (ids.length > 0) {
      await db.from('review_queue').delete().eq('item_table', 'products').in('item_id', ids);
      await db.from('product_sources').delete().in('product_id', ids);
      const { error: e } = await db.from('products').delete().in('id', ids);
      if (e) throw e;
    }
  }

  beforeAll(cleanup);
  afterAll(cleanup);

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
    const off = mockFetch(() => Response.json(answer(BRANDED, 'Sarvis Test Maker, Twix')));
    const out = await lookupOffProduct(BRANDED, deps(off.fn));
    expect(out).toMatchObject({ status: 'found', fromOff: true });
    const { data: twix } = await db.from('brands').select('id').eq('slug', 'twix').single();
    const { data: p } = await db
      .from('products')
      .select('brand_id')
      .eq('gtin', GTINS[4] as string)
      .single();
    expect(p?.brand_id).toBe(twix?.id);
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
    expect(page?.[0]).toMatchObject({ brand_slug: 'twix', owner_relation: 'owner' });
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

  it('refuses codes that are not product barcodes', async () => {
    const off = mockFetch(() => Response.json({}));
    expect(await lookupOffProduct('4011', deps(off.fn))).toEqual({ status: 'invalid' });
    expect(await lookupOffProduct('12ab', deps(off.fn))).toEqual({ status: 'invalid' });
    expect(off.calls).toEqual([]);
  });
});
