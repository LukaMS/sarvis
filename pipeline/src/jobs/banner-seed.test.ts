import { describe, expect, it } from 'vitest';

import { ConfigurationError } from '../errors.ts';
import { createLogger } from '../log.ts';
import { emptyUpsertCounts } from '../runs/progress.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import { BANNERS, type BannerSeed, NEW_OPERATORS, type OperatorSeed } from './banner-list.ts';
import {
  type BannerPayload,
  type BannerRow,
  type BannerSeedDeps,
  type CompanyRow,
  type StoreRow,
  aliasIndex,
  createBannerSeedJob,
  foldName,
  matchBanner,
} from './banner-seed.ts';
import { listJobNames } from './index.ts';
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

describe('foldName', () => {
  it('drops case, accents and apostrophes, reads & as and, breaks on punctuation', () => {
    expect(foldName("LONGO'S")).toBe('longos');
    expect(foldName('Longo’s')).toBe('longos');
    expect(foldName('Marché  Adonis')).toBe('marche adonis');
    expect(foldName('Save-On-Foods')).toBe('save on foods');
    expect(foldName('T&T')).toBe('t and t');
    expect(foldName('大統華 T&T Supermarket')).toBe('大統華 t and t supermarket');
  });
});

describe('the approved list', () => {
  it('has 40 banners with unique slugs, each named among its own spellings', () => {
    expect(BANNERS).toHaveLength(40);
    expect(new Set(BANNERS.map((b) => b.slug)).size).toBe(40);
    for (const b of BANNERS) expect(b.aliases[0]).toBe(b.name);
  });
  it('shares no spelling between two banners', () => {
    expect(() => aliasIndex(BANNERS)).not.toThrow();
  });
  it('cites every banner and new operator over https', () => {
    for (const b of BANNERS) expect(b.citation).toMatch(/^https:\/\//);
    for (const o of NEW_OPERATORS) expect(o.citation).toMatch(/^https:\/\//);
  });
});

describe('matchBanner', () => {
  const index = aliasIndex(BANNERS);
  const slug = (name: string) => matchBanner(name, index)?.slug ?? null;

  it('matches a name that is a spelling, or starts with one at a word break', () => {
    expect(slug('No Frills')).toBe('no-frills');
    expect(slug('NOFRILLS')).toBe('no-frills');
    expect(slug('Thrifty Foods James Bay')).toBe('thrifty-foods');
    expect(slug('Calgary Co-op Dalhousie Centre')).toBe('calgary-co-op');
    expect(slug('大統華 T&T Supermarket')).toBe('t-and-t');
    expect(slug('Walmart Supercentre')).toBe('walmart');
  });
  it('prefers the longest spelling', () => {
    expect(slug('Costco Business Center')).toBe('costco-business-centre');
    expect(slug('Costco')).toBe('costco');
    expect(slug('Shoppers Drug Mart')).toBe('shoppers-drug-mart');
  });
  it('never matches inside a word or a later word', () => {
    expect(slug('Metropolitan Grocers')).toBeNull();
    expect(slug('Winners')).toBeNull();
    expect(slug('Mediterranean Market')).toBeNull();
    expect(slug('Hudson’s Bay')).toBeNull();
  });
  it('refuses two banners that share a spelling', () => {
    const clash: BannerSeed[] = [
      { slug: 'a', name: 'A', operator: 'x', aliases: ['Fresh Co'], citation: 'https://a' },
      {
        slug: 'b',
        name: 'B',
        operator: 'x',
        aliases: ['FreshCo', 'fresh-co'],
        citation: 'https://b',
      },
    ];
    expect(() => aliasIndex(clash)).toThrow(ConfigurationError);
  });
});

// ---------------------------------------------------------------------------------------------
// The job against memory.

const LIST: BannerSeed[] = [
  {
    slug: 'no-frills',
    name: 'No Frills',
    operator: 'loblaw',
    aliases: ['No Frills'],
    citation: 'https://l',
  },
  {
    slug: 'metro',
    name: 'Metro',
    operator: 'metro-inc',
    aliases: ['Metro'],
    citation: 'https://m',
  },
  {
    slug: 'dollar-tree',
    name: 'Dollar Tree',
    operator: 'dollar-tree',
    aliases: ['Dollar Tree'],
    citation: 'https://d',
  },
];
const OPS: OperatorSeed[] = [
  {
    slug: 'dollar-tree',
    name: 'Dollar Tree',
    legal_name: 'Dollar Tree, Inc.',
    country: 'US',
    wikipedia_title: 'Dollar Tree',
    citation: 'https://d',
  },
];

function memory(stores: StoreRow[], companies: CompanyRow[]) {
  const db = {
    companies: [...companies],
    banners: [] as BannerRow[],
    links: new Map<string, string>(),
    audit: 0,
  };
  let n = 0;
  const deps: BannerSeedDeps = {
    manualSourceId: async () => 'src-manual',
    loadCompanies: async (slugs) => db.companies.filter((c) => slugs.includes(c.slug)),
    loadBanners: async () => db.banners.map((b) => ({ ...b, aliases: [...b.aliases] })),
    scanStores: async (after, limit) =>
      stores
        .filter((s) => !db.links.has(s.id) && (after === null || s.id > after))
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, limit),
    createOperators: async (seeds) => {
      for (const s of seeds)
        db.companies.push({
          id: `c-${s.slug}`,
          slug: s.slug,
          review_status: 'pending',
          source_id: 'src-manual',
        });
      return seeds.length;
    },
    approveOperators: async (ids) => {
      const done = db.companies.filter((c) => ids.includes(c.id) && c.review_status === 'pending');
      for (const c of done) c.review_status = 'approved';
      db.audit += done.length;
      return done.map((c) => c.id);
    },
    upsertBanners: async (payloads: readonly BannerPayload[]) => {
      const counts = emptyUpsertCounts();
      for (const p of payloads) {
        const row: BannerRow = {
          id: db.banners.find((b) => b.slug === p.slug)?.id ?? `b${++n}`,
          slug: p.slug,
          name: p.name,
          operator_company_id: p.operator_company_id,
          aliases: [...p.aliases],
          country: p.country,
          source_url: p.source_url,
        };
        const i = db.banners.findIndex((b) => b.slug === p.slug);
        if (i < 0) {
          db.banners.push(row);
          counts.inserted++;
        } else {
          db.banners[i] = row;
          counts.updated++;
        }
      }
      return counts;
    },
    linkStores: async (links) => {
      let done = 0;
      for (const l of links) {
        if (db.links.has(l.id)) continue;
        db.links.set(l.id, l.bannerId);
        db.audit++;
        done++;
      }
      return done;
    },
  };
  return { db, deps };
}

const STORES: StoreRow[] = [
  { id: 's1', name: 'No Frills' },
  { id: 's2', name: 'IKEA' },
  { id: 's3', name: 'Metro' },
  { id: 's4', name: 'Dollar Tree' },
  { id: 's5', name: 'METRO Plus Toronto' },
];
const COMPANIES: CompanyRow[] = [
  { id: 'c-loblaw', slug: 'loblaw', review_status: 'approved', source_id: 'src-wikidata' },
  { id: 'c-metro', slug: 'metro-inc', review_status: 'approved', source_id: 'src-wikidata' },
];

const run = (deps: BannerSeedDeps, opts: JobOptions = full, batchSize = 500) =>
  runJob(createBannerSeedJob(deps, { banners: LIST, operators: OPS, batchSize }), opts, {
    store: createMemoryRunStore({ sources: [JOB_SOURCE] }),
    log: silent,
  });

describe('banner-seed job', () => {
  it('is registered', () => {
    expect(listJobNames()).toContain('banner-seed');
  });

  it('writes the operator, the banners and the links, then a second run changes nothing', async () => {
    const { db, deps } = memory(STORES, COMPANIES);
    const first = await run(deps);
    expect(first.status).toBe('completed');
    // 1 operator + 3 banners + 4 stores read; IKEA matches nothing.
    expect(first.counts.fetched).toBe(8);
    expect(first.counts.inserted).toBe(4);
    expect(first.counts.updated).toBe(4);
    expect(db.companies.find((c) => c.slug === 'dollar-tree')?.review_status).toBe('approved');
    const ids = new Map(db.banners.map((b) => [b.slug, b.id]));
    expect(db.banners.find((b) => b.slug === 'dollar-tree')?.operator_company_id).toBe(
      'c-dollar-tree',
    );
    expect(db.links.get('s1')).toBe(ids.get('no-frills'));
    expect(db.links.get('s3')).toBe(ids.get('metro'));
    expect(db.links.get('s5')).toBe(ids.get('metro'));
    expect(db.links.get('s4')).toBe(ids.get('dollar-tree'));
    expect(db.links.has('s2')).toBe(false);

    const second = await run(deps);
    expect(second.status).toBe('completed');
    expect(second.counts.fetched).toBe(0);
    expect(second.counts.inserted + second.counts.updated).toBe(0);
  });

  it('works in small batches the same way', async () => {
    const { db, deps } = memory(STORES, COMPANIES);
    const r = await run(deps, full, 2);
    expect(r.status).toBe('completed');
    expect(r.counts.inserted).toBe(4);
    expect(db.links.size).toBe(4);
  });

  it('writes nothing on a dry run', async () => {
    const { db, deps } = memory(STORES, COMPANIES);
    const r = await run(deps, { mode: 'dry_run', trigger: 'cli' });
    expect(r.counts.valid).toBe(8);
    expect(db.banners).toHaveLength(0);
    expect(db.links.size).toBe(0);
    expect(db.companies).toHaveLength(2);
  });

  it('rewrites a banner that drifted from the list', async () => {
    const { db, deps } = memory(STORES, COMPANIES);
    await run(deps);
    db.banners.find((b) => b.slug === 'metro')!.aliases = ['Metro', 'Metro Plus'];
    const r = await run(deps);
    expect(r.counts.fetched).toBe(1);
    expect(r.counts.updated).toBe(1);
    expect(db.banners.find((b) => b.slug === 'metro')!.aliases).toEqual(['Metro']);
  });

  it('fails before writing when an operator is not approved', async () => {
    const { db, deps } = memory(STORES, [
      COMPANIES[0]!,
      { ...COMPANIES[1]!, review_status: 'pending' },
    ]);
    const r = await run(deps);
    expect(r.status).toBe('failed');
    expect(r.errorSummary).toMatch(/metro-inc/);
    expect(db.banners).toHaveLength(0);
  });

  it("refuses to approve another source's pending company under an operator's slug", async () => {
    const op = OPS[0]!.slug;
    const { db, deps } = memory(STORES, [
      ...COMPANIES,
      { id: 'c-other', slug: op, review_status: 'pending', source_id: 'src-wikidata' },
    ]);
    const r = await run(deps);
    expect(r.status).toBe('failed');
    expect(r.errorSummary).toMatch(/another source/);
    expect(db.companies.find((c) => c.id === 'c-other')!.review_status).toBe('pending');
    expect(db.audit).toBe(0);
  });
});
