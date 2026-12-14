import { describe, expect, it } from 'vitest';

import { ConfigurationError } from '../errors.ts';
import { createLogger } from '../log.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import { BRANDS } from './brand-list.ts';
import { FIX_BRANDS } from './brand-fix-list.ts';
import { listJobNames } from './index.ts';
import {
  BRAND_RESOLVER_VERSION,
  type LinkBrandRow,
  type LinkBrandsDeps,
  type LinkCompanyRow,
  type LinkEdgeRow,
  type LinkProductRow,
  type NewBrand,
  type OwnerEdge,
  type ResolverInput,
  createLinkBrandsJob,
  createResolver,
  namesCompany,
  newBrandSlug,
  seedKeys,
} from './link-brands.ts';
import { JOB_SOURCE_KEY, type JobOptions, runJob } from './runner.ts';

const JOB_SOURCE: SourceRow = {
  id: 'src-derived',
  key: JOB_SOURCE_KEY,
  verdict: 'use',
  enabled: true,
  rate_limit_per_sec: 1,
};
const silent = createLogger({}, () => {});
const full: JobOptions = { mode: 'full', trigger: 'cli' };
const OFF = 'src-off';
const WD = 'src-wd';

const brand = (slug: string, over: Partial<LinkBrandRow> = {}): LinkBrandRow => ({
  id: `b-${slug}`,
  slug,
  name: slug,
  aliases: [],
  wikidata_qid: null,
  status: 'active',
  merged_into_id: null,
  review_status: 'approved',
  source_id: WD,
  locked_fields: [],
  fetched_at: '2026-11-03T00:00:00.000Z',
  ...over,
});

const MONDELEZ_CO: LinkCompanyRow = {
  id: 'c-mdlz',
  slug: 'mondelez-international',
  name: 'Mondelez International',
  // The company shares its Wikidata item with the brand, so it has the same aliases.
  aliases: ['Cadbury', 'Christie', 'Mondelez'],
  wikidata_qid: 'Q1',
  review_status: 'approved',
};

/** A small catalog: a company-named brand, a seed, a merge, an ignored key and a legacy brand. */
function catalog(): ResolverInput {
  return {
    brands: [
      brand('mondelez-international', {
        name: 'Mondelez International',
        aliases: ['Cadbury', 'Christie', 'Mondelez'],
        wikidata_qid: 'Q1',
      }),
      brand('presidents-choice', { name: "President's Choice", aliases: ['PC'], source_id: 'm' }),
      brand('the-canadian-press', { name: 'The Canadian Press', aliases: ['PC'] }),
      brand('thrifty-foods', { name: 'Thrifty Foods' }),
      brand('thriftys', { name: 'Thriftys', status: 'merged', merged_into_id: 'b-thrifty-foods' }),
      brand('clubhouse', { name: 'Clubhouse' }),
      brand('heinz', { name: 'Heinz', aliases: ['Heinz Ketchup'] }),
      brand('kraft-legacy', { name: 'Kraft', review_status: 'pending', source_id: 'legacy' }),
      brand('selection', { name: 'Selection', review_status: 'pending' }),
    ],
    companies: [MONDELEZ_CO],
    ownedBrandIds: new Set(['b-mondelez-international', 'b-presidents-choice', 'b-heinz']),
    edges: [],
    offSourceId: OFF,
    seeded: new Map([
      ['presidentschoice', 'presidents-choice'],
      ['pc', 'presidents-choice'],
    ]),
    ignored: { clubhouse: ['clubhouse'] },
  };
}

describe('createResolver', () => {
  it("answers a rejected brand's name and aliases with no brand, after a usable name (D-153)", () => {
    const base = catalog();
    const input = {
      ...base,
      brands: [
        ...base.brands,
        brand('organic', {
          name: 'Organic',
          aliases: ['Bio'],
          source_id: OFF,
          review_status: 'rejected',
        }),
        brand('heinz-off', { name: 'Heinz', source_id: OFF, review_status: 'rejected' }),
      ],
    };
    const r = createResolver(input);
    expect(r.resolve('organic')).toMatchObject({ kind: 'none', rejected: { slug: 'organic' } });
    expect(r.resolve('bio')).toMatchObject({ kind: 'none' });
    expect(r.isOwned('organic')).toBe(false);
    // A usable brand with the name still wins.
    expect(r.resolve('heinz')).toMatchObject({ kind: 'brand', brand: { slug: 'heinz' } });
  });

  it('sends a seeded key to the seeded brand even when another brand has it (D-099)', () => {
    const t = createResolver(catalog()).resolve('pc');
    expect(t).toMatchObject({ kind: 'brand', via: 'seed', brand: { slug: 'presidents-choice' } });
  });

  it('matches a name, and a merged brand through its target with a new spelling', () => {
    const r = createResolver(catalog());
    expect(r.resolve('heinz')).toMatchObject({ via: 'name', addSpelling: false });
    expect(r.resolve('thriftys')).toMatchObject({
      kind: 'brand',
      via: 'merged',
      brand: { slug: 'thrifty-foods' },
      addSpelling: true,
    });
  });

  it("splits a company-named brand's alias into its own brand owned by the company (H-2)", () => {
    const r = createResolver(catalog());
    for (const key of ['cadbury', 'christie']) {
      expect(r.resolve(key)).toMatchObject({
        kind: 'new',
        owner: { slug: 'mondelez-international' },
      });
      expect(r.isOwned(key)).toBe(true);
    }
    // The company's own name stays on the company-named brand.
    expect(r.resolve('mondelez')).toMatchObject({ kind: 'brand', via: 'alias' });
  });

  it("keeps a plain brand's alias on that brand", () => {
    expect(createResolver(catalog()).resolve('heinzketchup')).toMatchObject({
      kind: 'brand',
      via: 'alias',
      brand: { slug: 'heinz' },
    });
  });

  it('never links an ignored key, a legacy brand or a pending Wikidata brand', () => {
    const r = createResolver(catalog());
    expect(r.resolve('clubhouse')).toMatchObject({ kind: 'new', owner: null });
    expect(r.resolve('kraft')).toMatchObject({ kind: 'new', owner: null });
    expect(r.resolve('selection')).toMatchObject({ kind: 'new', owner: null });
    expect(r.isOwned('kraft')).toBe(false);
  });

  it("matches an OFF brand the job wrote by name, and asks for its edge if it's missing", () => {
    const input = catalog();
    const cad = brand('cadbury', { name: 'Cadbury', source_id: OFF });
    const r = createResolver({ ...input, brands: [...input.brands, cad] });
    expect(r.resolve('cadbury')).toMatchObject({
      via: 'name',
      brand: { slug: 'cadbury' },
      needEdge: { slug: 'mondelez-international' },
    });
    const edges: LinkEdgeRow[] = [{ brand_id: cad.id, company_id: MONDELEZ_CO.id }];
    const r2 = createResolver({ ...input, brands: [...input.brands, cad], edges });
    expect(r2.resolve('cadbury')).toMatchObject({ needEdge: null });
  });

  it('prefers an owned, active brand when two share a name, and reports the key', () => {
    const input = catalog();
    const r = createResolver({
      ...input,
      brands: [...input.brands, brand('heinz-2', { name: 'Heinz', status: 'defunct' })],
    });
    expect(r.resolve('heinz')).toMatchObject({ brand: { slug: 'heinz' } });
    expect(r.ambiguous.get('heinz')).toEqual(['heinz', 'heinz-2']);
  });

  it('throws when a seeded brand is missing', () => {
    const r = createResolver({ ...catalog(), seeded: new Map([['nope', 'missing-brand']]) });
    expect(() => r.resolve('nope')).toThrow(ConfigurationError);
  });

  // P6.18 (D-158): the first unattended Wikidata run moved 270 products from `kelloggs` to
  // `kellanova` (relabelled "Kellogg's", a name tie it won on slug order) and 8 from
  // `cooks-venture` to a new `cooks` item.
  describe('stays (D-158)', () => {
    const kelloggs = brand('kelloggs', { name: "Kellogg's", wikidata_qid: 'Q130326112' });
    const kellanova = brand('kellanova', { name: "Kellogg's", wikidata_qid: 'Q856897' });
    const venture = brand('cooks-venture', {
      name: 'Cooks Venture',
      aliases: ["Cook's"],
      wikidata_qid: 'Q135483847',
    });
    const offCooks = brand('cooks-off', { name: 'Cooks Off', source_id: OFF });
    const input = (): ResolverInput => {
      const base = catalog();
      return {
        ...base,
        brands: [...base.brands, kelloggs, kellanova, venture, offCooks],
        ownedBrandIds: new Set([...base.ownedBrandIds, 'b-kellanova']),
      };
    };

    it('keeps a product on its Wikidata brand when that brand still carries the key', () => {
      const r = createResolver(input());
      const t = r.resolve('kelloggs');
      expect(t).toMatchObject({ brand: { slug: 'kellanova' }, via: 'name' });
      expect(r.stays('b-kelloggs', 'kelloggs', t)).toBe(true);
      // A product with no brand, or on an OFF brand without an item, still moves.
      expect(r.stays(null, 'kelloggs', t)).toBe(false);
      expect(r.stays('b-cooks-off', 'kelloggs', t)).toBe(false);
    });

    it('lets IGNORED_KEYS undo a wrong name tie', () => {
      const r = createResolver({ ...input(), ignored: { kelloggs: ['kellanova'] } });
      const t = r.resolve('kelloggs');
      expect(t).toMatchObject({ brand: { slug: 'kelloggs' } });
      // Products already on `kellanova` go back: it no longer carries the key.
      expect(r.stays('b-kellanova', 'kelloggs', t)).toBe(false);
    });

    it('never moves a product off its Wikidata brand by an alias alone', () => {
      const base = input();
      const cooks = brand('cooks', { name: 'Cooks Dept', aliases: ['Cooks'], wikidata_qid: 'Q9' });
      const r = createResolver({ ...base, brands: [...base.brands, cooks] });
      const t = r.resolve('cooks');
      expect(t).toMatchObject({ brand: { slug: 'cooks' }, via: 'alias' });
      expect(r.stays('b-cooks-venture', 'cooks', t)).toBe(true);
      // A split brand is an alias match too.
      const split = r.resolve('christie');
      expect(split).toMatchObject({ kind: 'new', owner: { slug: 'mondelez-international' } });
      expect(r.stays('b-kelloggs', 'christie', split)).toBe(true);
    });

    it('still follows a seed, a merge and a rejection, and leaves an unusable brand', () => {
      const base = input();
      const r = createResolver({
        ...base,
        brands: [
          ...base.brands,
          brand('pending-wd', { name: 'Thriftys', wikidata_qid: 'Q7', review_status: 'pending' }),
        ],
      });
      expect(r.stays('b-kelloggs', 'pc', r.resolve('pc'))).toBe(false);
      const merged = r.resolve('thriftys');
      expect(merged).toMatchObject({ via: 'merged' });
      expect(r.stays('b-kelloggs', 'thriftys', merged)).toBe(false);
      expect(r.stays('b-pending-wd', 'thriftys', merged)).toBe(false);
      expect(r.stays('b-kelloggs', 'x', { kind: 'none', rejected: kelloggs })).toBe(false);
    });
  });
});

describe('seedKeys', () => {
  it('reads every name and spelling of both seed lists, one slug per key', () => {
    const keys = seedKeys([BRANDS, FIX_BRANDS]);
    expect(keys.get('pc')).toBe('presidents-choice');
    expect(keys.get('lechoixdupresident')).toBe('presidents-choice');
  });

  it('throws when two slugs claim a key', () => {
    const a = { ...BRANDS[0]!, slug: 'a', name: 'Same', spellings: [] };
    const b = { ...BRANDS[0]!, slug: 'b', name: 'same', spellings: [] };
    expect(() => seedKeys([[a, b]])).toThrow(ConfigurationError);
  });
});

describe('namesCompany', () => {
  it('reads a prefix of the company name as the company, and anything else as a brand', () => {
    expect(namesCompany('mondelez', ['Mondelez International'])).toBe(true);
    expect(namesCompany('pepsi', ['PepsiCo'])).toBe(true);
    expect(namesCompany('barillagroupspa', ['Barilla Group'])).toBe(true);
    expect(namesCompany('cadbury', ['Mondelez International'])).toBe(false);
    expect(namesCompany('lu', ['Mondelez International'])).toBe(false);
  });
});

describe('newBrandSlug', () => {
  it('slugs the display name, with -2 on a collision, and hashes a name with no Latin letters', () => {
    expect(newBrandSlug("Longo's", 'longos', new Set())).toBe('longos');
    expect(newBrandSlug('Club House', 'clubhouse', new Set(['club-house']))).toBe('club-house-2');
    expect(newBrandSlug('康师傅', '康师傅', new Set())).toMatch(/^brand-[0-9a-f]{10}$/);
  });
});

// ---------------------------------------------------------------------------------------------

const product = (id: string, brandText: string, over: Partial<LinkProductRow> = {}) => ({
  id,
  external_id: `0000${id}`,
  brand_text: brandText,
  brand_id: null,
  locked_fields: [],
  fetched_at: '2026-12-01T00:00:00.000Z',
  ...over,
});

function memory(input: ResolverInput, products: LinkProductRow[]) {
  const brands = [...input.brands];
  const edges = [...input.edges];
  const written: { brands: NewBrand[]; edges: OwnerEdge[]; spellings: string[] } = {
    brands: [],
    edges: [],
    spellings: [],
  };
  const deps: LinkBrandsDeps = {
    offSourceId: async () => OFF,
    loadBrands: async () => brands.map((b) => ({ ...b })),
    loadCompanies: async () => [...input.companies],
    ownedBrandIds: async () => new Set([...input.ownedBrandIds, ...edges.map((e) => e.brand_id)]),
    loadEdges: async () => edges,
    brandStrings: async () => [
      { brand: 'Cadbury', products: 3 },
      { brand: 'CADBURY', products: 1 },
      { brand: 'Club House', products: 2 },
      { brand: 'Clubhouse', products: 1 },
    ],
    async scan(after, limit) {
      return products
        .filter((p) => after === null || p.id > after)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, limit);
    },
    async writeBrands(nbs) {
      written.brands.push(...nbs);
      for (const nb of nbs) {
        brands.push(brand(nb.slug, { name: nb.name, source_id: OFF, id: `b-${nb.slug}` }));
      }
      return new Map(nbs.map((nb) => [nb.slug, `b-${nb.slug}`]));
    },
    async writeEdges(es) {
      written.edges.push(...es);
      for (const e of es) edges.push({ brand_id: `b-${e.brandSlug}`, company_id: e.owner.id });
    },
    async addSpelling(b, spelling) {
      written.spellings.push(`${b.slug}:${spelling}`);
      const stored = brands.find((x) => x.id === b.id)!;
      stored.aliases = [...stored.aliases, spelling];
      stored.locked_fields = [...stored.locked_fields, 'aliases'];
      return true;
    },
    async linkProducts(pairs) {
      let n = 0;
      for (const { id, brandId } of pairs) {
        const p = products.find((x) => x.id === id)!;
        if (p.locked_fields.includes('brand_id') || p.brand_id === brandId) continue;
        p.brand_id = brandId;
        n++;
      }
      return n;
    },
    async unlinkProducts(ids) {
      let n = 0;
      for (const p of products.filter((x) => ids.includes(x.id))) {
        if (p.locked_fields.includes('brand_id') || p.brand_id === null) continue;
        p.brand_id = null;
        n++;
      }
      return n;
    },
  };
  return { deps, written, brands };
}

const jobOpts = (input: ResolverInput) => ({
  seeded: input.seeded,
  ignored: input.ignored,
  batchSize: 2,
});

describe('link-brands job', () => {
  const products = () => [
    product('p1', 'Cadbury'),
    product('p2', 'CADBURY, Mondelez'),
    product('p3', 'PC'),
    product('p4', "Thrifty's"),
    product('p5', 'Club House'),
    product('p6', 'Unknown'),
    product('p7', 'Heinz', { locked_fields: ['brand_id'] }),
    product('p8', 'Dunkaroos, Heinz'),
  ];

  it('creates and links brands, splits aliases, adds spellings; a second run changes nothing', async () => {
    const input = catalog();
    const ps = products();
    const m = memory(input, ps);
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    const r1 = await runJob(createLinkBrandsJob(m.deps, jobOpts(input)), full, {
      store,
      log: silent,
    });

    expect(r1.status).toBe('completed');
    // 2 brands (Cadbury, Club House) + 1 edge; 6 products and 1 spelling; p6 has no brand.
    expect(r1.counts).toMatchObject({
      fetched: 7,
      inserted: 3,
      updated: 7,
      skipped_locked: 1,
    });
    expect(m.written.brands.map((b) => [b.slug, b.name])).toEqual([
      ['cadbury', 'Cadbury'],
      ['club-house', 'Club House'],
    ]);
    expect(m.written.edges).toMatchObject([
      { brandSlug: 'cadbury', owner: { slug: 'mondelez-international' } },
    ]);
    expect(m.written.spellings).toEqual(["thrifty-foods:Thrifty's"]);
    const by = Object.fromEntries(ps.map((p) => [p.id, p.brand_id]));
    expect(by).toEqual({
      p1: 'b-cadbury',
      p2: 'b-cadbury',
      p3: 'b-presidents-choice',
      p4: 'b-thrifty-foods',
      p5: 'b-club-house',
      p6: null,
      p7: null,
      // Heinz has an owner, so it names the product over Dunkaroos (D-096).
      p8: 'b-heinz',
    });

    const r2 = await runJob(createLinkBrandsJob(m.deps, jobOpts(input)), full, {
      store,
      log: silent,
    });
    // Only the locked product is read again.
    expect(r2.counts).toMatchObject({ fetched: 1, inserted: 0, updated: 0, skipped_locked: 1 });
  });

  it('keeps products on their Wikidata brand through a name tie it would lose (D-158)', async () => {
    const base = catalog();
    const input: ResolverInput = {
      ...base,
      brands: [
        ...base.brands,
        brand('kelloggs', { name: "Kellogg's", wikidata_qid: 'Q130326112' }),
        brand('kellanova', { name: "Kellogg's", wikidata_qid: 'Q856897' }),
      ],
      ownedBrandIds: new Set([...base.ownedBrandIds, 'b-kellanova']),
    };
    const ps = [product('k1', "Kellogg's", { brand_id: 'b-kelloggs' }), product('k2', "Kellogg's")];
    const m = memory(input, ps);
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    const r = await runJob(createLinkBrandsJob(m.deps, jobOpts(input)), full, {
      store,
      log: silent,
    });
    expect(r.status).toBe('completed');
    // k1 stays; a product with no brand still takes the tie's winner.
    expect(ps.map((p) => p.brand_id)).toEqual(['b-kelloggs', 'b-kellanova']);
    const summary = store.events.find((e) => e.event_type === 'link_brands_summary');
    expect(summary?.details).toMatchObject({ kept: 1 });
  });

  it('a dry run writes nothing; a sample stops at N products', async () => {
    const input = catalog();
    const dry = memory(input, products());
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    const r1 = await runJob(
      createLinkBrandsJob(dry.deps, jobOpts(input)),
      { ...full, mode: 'dry_run' },
      { store, log: silent },
    );
    expect(r1.counts).toMatchObject({ fetched: 7, valid: 7, inserted: 0, updated: 0 });
    expect(dry.written).toEqual({ brands: [], edges: [], spellings: [] });

    const sample = memory(input, products());
    const r2 = await runJob(
      createLinkBrandsJob(sample.deps, jobOpts(input)),
      { ...full, mode: 'sample', sampleSize: 3 },
      { store, log: silent },
    );
    expect(r2.counts.fetched).toBe(3);
  });

  it('writes OFF brands as derived with the resolver version', () => {
    expect(BRAND_RESOLVER_VERSION).toBe('brand-resolver@1.2.0');
  });

  it('makes no replacement for a brand an admin rejected, and unlinks its products', async () => {
    const input = catalog();
    const ps = products();
    const m = memory(input, ps);
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    await runJob(createLinkBrandsJob(m.deps, jobOpts(input)), full, { store, log: silent });
    expect(ps.find((p) => p.id === 'p5')!.brand_id).toBe('b-club-house');
    // admin_review_decide(reject) sets review_status only.
    m.brands.find((b) => b.slug === 'club-house')!.review_status = 'rejected';
    ps.push(
      product('p9', 'CLUB HOUSE'),
      product('p10', 'Club House', { locked_fields: ['brand_id'], brand_id: 'b-club-house' }),
    );

    const r = await runJob(createLinkBrandsJob(m.deps, jobOpts(input)), full, {
      store,
      log: silent,
    });
    expect(r.status).toBe('completed');
    expect(m.written.brands.map((b) => b.slug)).toEqual(['cadbury', 'club-house']);
    expect(ps.find((p) => p.id === 'p5')!.brand_id).toBeNull();
    expect(ps.find((p) => p.id === 'p9')!.brand_id).toBeNull();
    expect(ps.find((p) => p.id === 'p10')!.brand_id).toBe('b-club-house');
    // p5 unlinked; p7 and p10 locked.
    expect(r.counts).toMatchObject({ fetched: 3, inserted: 0, updated: 1, skipped_locked: 2 });

    const again = await runJob(createLinkBrandsJob(m.deps, jobOpts(input)), full, {
      store,
      log: silent,
    });
    expect(again.counts).toMatchObject({ fetched: 2, inserted: 0, updated: 0, skipped_locked: 2 });
  });

  it('is registered', () => {
    expect(listJobNames()).toContain('link-brands');
  });
});
