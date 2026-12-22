import { describe, expect, it } from 'vitest';

import { createLogger } from '../log.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import type { BrandFix } from './brand-fix-list.ts';
import { FIXES, IGNORED_KEYS } from './brand-fix-list.ts';
import {
  type BrandFixDeps,
  type FixCompanyRow,
  type CompanyLink,
  aliasPatch,
  checkFixes,
  createBrandFixJob,
  fieldOf,
  splitLinks,
} from './brand-fix.ts';
import type { BrandEdgeRow, BrandRow } from './brand-seed.ts';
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

const brand = (slug: string, over: Partial<BrandRow> = {}): BrandRow => ({
  id: `b-${slug}`,
  slug,
  name: slug,
  aliases: [],
  is_private_label: false,
  locked_fields: [],
  status: 'active',
  review_status: 'approved',
  source_id: 'src-wikidata',
  source_url: 'https://wd',
  ...over,
});
const company = (slug: string, over: Partial<FixCompanyRow> = {}): FixCompanyRow => ({
  id: `c-${slug}`,
  slug,
  review_status: 'approved',
  status: 'active',
  merged_into_id: null,
  country: 'US',
  website: null,
  legal_name: null,
  locked_fields: [],
  ...over,
});
const edge = (id: string, b: string, c: string): BrandEdgeRow => ({
  id,
  brand_id: `b-${b}`,
  company_id: `c-${c}`,
  relation: 'owner',
  valid_from: null,
  valid_to: null,
  review_status: 'approved',
  decision_method: 'auto',
  reviewed_by: null,
  source_url: 'https://wd',
});

const FIXLIST: BrandFix[] = [
  {
    kind: 'closeOwner',
    brand: 'rockstar',
    owner: 'rockstar-games',
    citation: 'https://a',
    row: '#191',
  },
  {
    kind: 'addOwner',
    brand: 'rockstar',
    owner: 'pepsico-2',
    relation: 'owner',
    citation: 'https://a',
    row: '#191',
  },
  { kind: 'dropAlias', brand: 'clubhouse', alias: 'Club House', citation: 'https://b', row: '#9' },
  { kind: 'setCountry', company: 'alter-eco', country: 'US', citation: 'https://c', row: '#237' },
  { kind: 'mergeBrand', brand: 'kellogs', into: 'kelloggs', citation: 'https://d', row: '#242' },
];

function memory() {
  const db = {
    companies: [
      company('rockstar-games'),
      company('pepsico-2'),
      company('alter-eco', { country: 'FR' }),
    ],
    brands: [
      brand('rockstar'),
      brand('clubhouse', { name: 'GB Clubhouse', aliases: ['Club House', 'Clubhouse Foods'] }),
      brand('kellogs'),
      brand('kelloggs'),
    ],
    edges: [edge('e1', 'rockstar', 'rockstar-games')],
    audits: [] as string[],
    links: [] as CompanyLink[],
    withEdges: [] as string[],
    /** Fields a person edited, by row id (audit_log rows with an actor). */
    edits: new Map<string, Set<string>>(),
  };
  const editsOf = async (ids: readonly string[]) =>
    new Map([...db.edits].filter(([id]) => ids.includes(id)));
  const deps = {
    manualSourceId: async () => 'src-manual',
    loadCompanies: async (slugs: readonly string[]) =>
      db.companies.filter((c) => slugs.includes(c.slug)),
    loadFixCompanies: async (slugs: readonly string[]) =>
      db.companies.filter((c) => slugs.includes(c.slug)),
    loadBrands: async (slugs: readonly string[]) => db.brands.filter((b) => slugs.includes(b.slug)),
    loadBrandEdges: async (ids: readonly string[]) =>
      db.edges.filter((e) => ids.includes(e.brand_id)),
    loadCompanyEdges: async () => [],
    personEdits: editsOf,
    personCompanyEdits: editsOf,
    writeCompanies: async () => {},
    writeParentEdges: async () => {},
    writeBrands: async () => {},
    writeBrandEdges: async (
      seeds: { slug: string; owner: string; relation: string; citation: string }[],
    ) => {
      for (const s of seeds) {
        db.edges.push({
          ...edge(`e${db.edges.length + 1}`, s.slug, s.owner),
          relation: s.relation,
          review_status: 'pending',
          source_url: s.citation,
        });
      }
    },
    approve: async (_t: string, ids: readonly string[]) => {
      const done = db.edges.filter((e) => ids.includes(e.id) && e.review_status === 'pending');
      for (const e of done) e.review_status = 'approved';
      return done.map((e) => e.id);
    },
    patchBrand: async () => true,
    closeCompanyEdge: async () => true,
    activateBrand: async () => true,
    closeEdge: async (e: BrandEdgeRow) => {
      const row = db.edges.find((x) => x.id === e.id)!;
      if (row.review_status !== 'approved') return false;
      row.review_status = 'rejected';
      db.audits.push(`close:${e.id}`);
      return true;
    },
    patchAliases: async (b: BrandRow, patch: { aliases: string[]; locked_fields: string[] }) => {
      Object.assign(
        db.brands.find((x) => x.id === b.id)!,
        patch,
      );
      return true;
    },
    patchField: async (c: FixCompanyRow, f: Parameters<BrandFixDeps['patchField']>[1]) => {
      const row = db.companies.find((x) => x.id === c.id)!;
      const { field, value } = fieldOf(f);
      row[field] = value;
      row.locked_fields = [...row.locked_fields, field];
      return true;
    },
    loadCompanyLinks: async (ids: readonly string[]) =>
      db.links.filter((l) => ids.includes(l.company_id)).map((l) => ({ ...l })),
    companiesWithEdges: async () => new Set(db.withEdges),
    mergeCompany: async (item: Parameters<BrandFixDeps['mergeCompany']>[0]) => {
      for (const l of item.move) db.links.find((x) => x.id === l.id)!.company_id = item.into.id;
      const row = db.companies.find((x) => x.id === item.company.id)!;
      Object.assign(row, { status: 'merged', merged_into_id: item.into.id });
      return true;
    },
    mergeBrand: async (b: BrandRow) => {
      db.brands.find((x) => x.id === b.id)!.status = 'merged';
      return true;
    },
  } as unknown as BrandFixDeps;
  return { db, deps };
}

const run = (
  deps: BrandFixDeps,
  fixes: BrandFix[] = FIXLIST,
  opts: JobOptions = full,
  batchSize = 500,
  store = createMemoryRunStore({ sources: [JOB_SOURCE] }),
) =>
  runJob(
    createBrandFixJob(deps, { fixes, batchSize, companies: [], brands: [], parents: [] }),
    opts,
    { store, log: silent },
  );

describe('brand-fix list', () => {
  it('is registered and consistent', () => {
    expect(listJobNames()).toContain('brand-fix');
    expect(() => checkFixes(FIXES)).not.toThrow();
    for (const [key, slugs] of Object.entries(IGNORED_KEYS)) {
      expect(key).toMatch(/\S/);
      expect(slugs.length).toBeGreaterThan(0);
    }
  });
  it('rejects a fix with no https citation and duplicates', () => {
    const f = FIXLIST[2]!;
    expect(() => checkFixes([{ ...f, citation: 'x' } as BrandFix])).toThrow(/https/);
    expect(() => checkFixes([f, f])).toThrow(/Duplicate/);
  });
});

describe('aliasPatch', () => {
  const b = {
    slug: 'clubhouse',
    name: 'GB Clubhouse',
    aliases: ['Club House', 'Other'],
    locked_fields: [],
  };
  it('drops the alias by key and locks aliases', () => {
    expect(aliasPatch(b, 'club-house')).toEqual({ aliases: ['Other'], locked_fields: ['aliases'] });
  });
  it('is null once dropped and locked', () => {
    expect(
      aliasPatch({ ...b, aliases: ['Other'], locked_fields: ['aliases'] }, 'Club House'),
    ).toBeNull();
  });
  it('refuses to drop the name', () => {
    expect(() => aliasPatch(b, 'GB Clubhouse')).toThrow(/name/);
  });
});

describe('brand-fix closeParent', () => {
  it('rejects the old parent edge once; a second run reads nothing', async () => {
    const { db, deps } = memory();
    db.companies.push(company('carambar-and-co'), company('eurazeo'));
    const cEdges = [
      {
        id: 'p1',
        parent_company_id: 'c-eurazeo',
        child_company_id: 'c-carambar-and-co',
        relation: 'subsidiary',
        share_pct: null,
        valid_from: null,
        valid_to: null,
        review_status: 'approved',
        decision_method: 'auto',
        reviewed_by: null,
        source_url: 'https://old',
      },
    ];
    deps.loadCompanyEdges = async () => cEdges;
    deps.closeCompanyEdge = async (e) => {
      const row = cEdges.find((x) => x.id === e.id)!;
      if (row.review_status !== 'approved') return false;
      row.review_status = 'rejected';
      return true;
    };
    const fixes: BrandFix[] = [
      {
        kind: 'closeParent',
        child: 'carambar-and-co',
        parent: 'eurazeo',
        citation: 'https://a',
        row: 'P43-4',
      },
    ];
    const first = await run(deps, fixes);
    expect(first.counts.fetched).toBe(1);
    expect(cEdges[0]!.review_status).toBe('rejected');
    expect((await run(deps, fixes)).counts.fetched).toBe(0);
  });
});

type CEdge = Awaited<ReturnType<BrandFixDeps['loadCompanyEdges']>>[number];
const cEdge = (id: string, child: string, parent: string, over: Partial<CEdge> = {}): CEdge => ({
  id,
  parent_company_id: `c-${parent}`,
  child_company_id: `c-${child}`,
  relation: 'subsidiary',
  share_pct: null,
  valid_from: null,
  valid_to: null,
  review_status: 'approved',
  decision_method: 'auto',
  reviewed_by: null,
  source_url: 'https://old',
  ...over,
});
const withCompanyEdges = (cEdges: CEdge[], ...slugs: string[]) => {
  const { db, deps } = memory();
  db.companies.push(...slugs.map((s) => company(s)));
  deps.loadCompanyEdges = async () => cEdges;
  deps.closeCompanyEdge = async (e) => {
    cEdges.find((x) => x.id === e.id)!.review_status = 'rejected';
    return true;
  };
  return deps;
};
const closeFix = (child: string, parent: string, relation?: string): BrandFix => ({
  kind: 'closeParent',
  child,
  parent,
  relation,
  citation: 'https://a',
  row: 'P715',
});

describe('brand-fix closeParent on a pair with several edges (P7.15)', () => {
  it('rejects the pending twin too, so the next Wikidata run cannot approve it', async () => {
    const cEdges = [
      cEdge('dated', 'tropicana', 'pepsi', { valid_from: '1998-01-01' }),
      cEdge('twin', 'tropicana', 'pepsi', { review_status: 'pending', decision_method: null }),
      cEdge('ended', 'tropicana', 'pepsi', { valid_from: '1990-01-01', valid_to: '1995-01-01' }),
    ];
    const deps = withCompanyEdges(cEdges, 'tropicana', 'pepsi');
    const fixes = [closeFix('tropicana', 'pepsi')];
    expect((await run(deps, fixes)).counts).toMatchObject({ fetched: 2, updated: 2 });
    expect(cEdges.map((e) => e.review_status)).toEqual(['rejected', 'rejected', 'approved']);
    expect((await run(deps, fixes)).counts.fetched).toBe(0);
  });

  it('closes only the named relation', async () => {
    const cEdges = [
      cEdge('whole', 'sabra', 'pepsi', { relation: 'majority_stake', decision_method: 'admin' }),
      cEdge('half', 'sabra', 'pepsi', { relation: 'minority_stake' }),
    ];
    const deps = withCompanyEdges(cEdges, 'sabra', 'pepsi');
    await run(deps, [closeFix('sabra', 'pepsi', 'minority_stake')]);
    expect(cEdges.map((e) => e.review_status)).toEqual(['approved', 'rejected']);
  });

  it('leaves the pair alone, twin included, when a person approved the parent', async () => {
    const cEdges = [
      cEdge('mine', 'tropicana', 'pepsi', { decision_method: 'admin', reviewed_by: 'u-admin' }),
      cEdge('twin', 'tropicana', 'pepsi', { review_status: 'pending', decision_method: null }),
    ];
    const deps = withCompanyEdges(cEdges, 'tropicana', 'pepsi');
    expect((await run(deps, [closeFix('tropicana', 'pepsi')])).counts.fetched).toBe(0);
    expect(cEdges.map((e) => e.review_status)).toEqual(['approved', 'pending']);
  });
});

describe('brand-fix setField (P7.15)', () => {
  const fix: BrandFix = {
    kind: 'setField',
    company: 'alter-eco',
    field: 'website',
    value: 'https://alter.test',
    citation: 'https://a',
    row: 'P715',
  };
  it('sets and locks the field once', async () => {
    const { db, deps } = memory();
    expect((await run(deps, [fix])).counts.updated).toBe(1);
    expect(db.companies.find((c) => c.slug === 'alter-eco')).toMatchObject({
      website: 'https://alter.test',
      country: 'FR',
      locked_fields: ['website'],
    });
    expect((await run(deps, [fix])).counts.fetched).toBe(0);
  });
  it('keeps a value a person entered', async () => {
    const { db, deps } = memory();
    const c = db.companies.find((x) => x.slug === 'alter-eco')!;
    Object.assign(c, { website: 'https://person.test', locked_fields: ['website'] });
    db.edits.set(c.id, new Set(['website']));
    expect((await run(deps, [fix])).counts.fetched).toBe(0);
    expect(c.website).toBe('https://person.test');
  });
});

describe('brand-fix mergeCompany (P7.15)', () => {
  const fix: BrandFix = {
    kind: 'mergeCompany',
    company: 'pepsico',
    into: 'pepsico-2',
    citation: 'https://a',
    row: 'P715',
  };
  const link = (id: string, slug: string, key: string | null): CompanyLink => ({
    table: 'certifications',
    id,
    company_id: `c-${slug}`,
    key,
  });
  const twins = () => {
    const m = memory();
    m.db.companies.push(company('pepsico', { review_status: 'pending' }));
    m.db.links.push(link('l1', 'pepsico', 'a'), link('l2', 'pepsico', 'b'));
    m.db.links.push(link('l3', 'pepsico-2', 'b'), link('l4', 'pepsico', null));
    return m;
  };

  it('splits the links by what the survivor already holds', () => {
    const { move, stay } = splitLinks(twins().db.links, 'c-pepsico', 'c-pepsico-2');
    expect(move.map((l) => l.id)).toEqual(['l1', 'l4']);
    expect(stay.map((l) => l.id)).toEqual(['l2']);
  });
  it('merges a pending duplicate once; a kept clash does not reopen it', async () => {
    const { db, deps } = twins();
    expect((await run(deps, [fix])).counts).toMatchObject({ fetched: 1, updated: 1 });
    expect(db.companies.find((c) => c.slug === 'pepsico')).toMatchObject({
      status: 'merged',
      merged_into_id: 'c-pepsico-2',
    });
    expect((await run(deps, [fix])).counts.fetched).toBe(0);
  });
  it('finishes a merge that stopped before its links moved', async () => {
    const { db, deps } = twins();
    const from = db.companies.find((c) => c.slug === 'pepsico')!;
    Object.assign(from, { status: 'merged', merged_into_id: 'c-pepsico-2' });
    expect((await run(deps, [fix])).counts.fetched).toBe(1);
    expect(db.links.find((l) => l.id === 'l1')!.company_id).toBe('c-pepsico-2');
  });
  it('refuses a duplicate with ownership edges, or one merged elsewhere', async () => {
    const a = twins();
    a.db.withEdges.push('c-pepsico');
    expect((await run(a.deps, [fix])).errorSummary).toMatch(/edges/);
    const b = twins();
    Object.assign(
      b.db.companies.find((c) => c.slug === 'pepsico')!,
      {
        status: 'merged',
        merged_into_id: 'c-alter-eco',
      },
    );
    expect((await run(b.deps, [fix])).errorSummary).toMatch(/merged/);
  });
});

describe('brand-fix job', () => {
  it('closes, re-points, drops, sets and merges; a second run changes nothing', async () => {
    const { db, deps } = memory();
    const first = await run(deps);
    expect(first.status).toBe('completed');
    // The close and the add are one item.
    expect(first.counts.fetched).toBe(4);
    expect(db.edges.find((e) => e.id === 'e1')!.review_status).toBe('rejected');
    const current = db.edges.filter(
      (e) => e.brand_id === 'b-rockstar' && e.review_status === 'approved',
    );
    expect(current.map((e) => e.company_id)).toEqual(['c-pepsico-2']);
    expect(db.brands.find((b) => b.slug === 'clubhouse')).toMatchObject({
      aliases: ['Clubhouse Foods'],
      locked_fields: ['aliases'],
    });
    expect(db.companies.find((c) => c.slug === 'alter-eco')).toMatchObject({
      country: 'US',
      locked_fields: ['country'],
    });
    expect(db.brands.find((b) => b.slug === 'kellogs')!.status).toBe('merged');
    const second = await run(deps);
    expect(second.counts.fetched).toBe(0);
  });

  it('works in batches of one', async () => {
    const { db, deps } = memory();
    expect((await run(deps, FIXLIST, full, 1)).status).toBe('completed');
    expect(db.edges.find((e) => e.id === 'e1')!.review_status).toBe('rejected');
  });

  it('writes nothing on a dry run', async () => {
    const { db, deps } = memory();
    const r = await run(deps, FIXLIST, { mode: 'dry_run', trigger: 'cli' });
    expect(r.counts.valid).toBe(4);
    expect(db.edges).toHaveLength(1);
    expect(db.edges[0]!.review_status).toBe('approved');
  });

  it('fails before writing when addOwner would leave a second current owner', async () => {
    const { db, deps } = memory();
    const r = await run(deps, [FIXLIST[1]!]);
    expect(r.status).toBe('failed');
    expect(r.errorSummary).toMatch(/another current owner/);
    expect(db.edges).toHaveLength(1);
  });

  it('fails when the owner company is pending or a brand is missing', async () => {
    const { db, deps } = memory();
    db.companies.find((c) => c.slug === 'pepsico-2')!.review_status = 'pending';
    expect((await run(deps, FIXLIST)).errorSummary).toMatch(/pepsico-2/);
    db.companies.find((c) => c.slug === 'pepsico-2')!.review_status = 'approved';
    db.brands.splice(0, 1);
    expect((await run(deps, FIXLIST)).errorSummary).toMatch(/rockstar/);
  });

  it('closes and re-points a brand in one step, so a sample of 1 never leaves it ownerless', async () => {
    const { db, deps } = memory();
    const r = await run(deps, FIXLIST.slice(0, 2), {
      mode: 'sample',
      trigger: 'cli',
      sampleSize: 1,
    });
    expect(r.status).toBe('completed');
    expect(r.counts.fetched).toBe(1);
    const current = db.edges.filter(
      (e) => e.brand_id === 'b-rockstar' && e.review_status === 'approved',
    );
    expect(current.map((e) => e.company_id)).toEqual(['c-pepsico-2']);
  });

  // P5B.15: an admin's later decision wins over the list, and the job says so.
  describe('after an admin decided', () => {
    const kept = (store: ReturnType<typeof createMemoryRunStore>) =>
      store.events.find((e) => e.event_type === 'admin_decision_kept')?.details?.kept;

    it('leaves an edge a person approved, and holds that brand’s add', async () => {
      const { db, deps } = memory();
      Object.assign(db.edges[0]!, { decision_method: 'admin', reviewed_by: 'u-admin' });
      const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
      const r = await run(deps, FIXLIST, full, 500, store);
      expect(r.status).toBe('completed');
      expect(r.counts.fetched).toBe(3);
      expect(db.edges.map((e) => [e.company_id, e.review_status])).toEqual([
        ['c-rockstar-games', 'approved'],
      ]);
      expect(kept(store)).toEqual([
        {
          row: 'rockstar → rockstar-games',
          field: 'review_status',
          stored: 'approved',
          list: 'rejected',
        },
      ]);
      expect((await run(deps)).counts.fetched).toBe(0);
    });

    it('keeps an alias, a country and a status a person edited', async () => {
      const { db, deps } = memory();
      const club = db.brands.find((b) => b.slug === 'clubhouse')!;
      club.locked_fields = ['aliases'];
      const alter = db.companies.find((c) => c.slug === 'alter-eco')!;
      alter.locked_fields = ['country'];
      db.edits.set(club.id, new Set(['aliases']));
      db.edits.set(alter.id, new Set(['country']));
      db.brands.push(brand('tetley', { status: 'defunct', locked_fields: ['status'] }));
      db.edits.set('b-tetley', new Set(['status']));
      const fixes: BrandFix[] = [
        ...FIXLIST.slice(2, 4),
        { kind: 'activateBrand', brand: 'tetley', citation: 'https://t', row: '#1' },
      ];
      const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
      const r = await run(deps, fixes, full, 500, store);
      expect(r.counts.fetched).toBe(0);
      expect(club.aliases).toEqual(['Club House', 'Clubhouse Foods']);
      expect(alter.country).toBe('FR');
      expect(kept(store)).toEqual([
        {
          row: 'clubhouse',
          field: 'aliases',
          stored: ['Club House', 'Clubhouse Foods'],
          list: ['Clubhouse Foods'],
        },
        { row: 'alter-eco', field: 'country', stored: 'FR', list: 'US' },
        { row: 'tetley', field: 'status', stored: 'defunct', list: 'active' },
      ]);
    });

    it('still drops an alias when the aliases lock is not a person’s', async () => {
      const { db, deps } = memory();
      const club = db.brands.find((b) => b.slug === 'clubhouse')!;
      club.locked_fields = ['aliases'];
      expect((await run(deps, [FIXLIST[2]!])).counts.updated).toBe(1);
      expect(club.aliases).toEqual(['Clubhouse Foods']);
    });

    it('does not redo an add a person rejected', async () => {
      const { db, deps } = memory();
      db.edges.push({
        ...edge('e2', 'rockstar', 'pepsico-2'),
        review_status: 'rejected',
        decision_method: 'admin',
        reviewed_by: 'u-admin',
      });
      const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
      const r = await run(deps, FIXLIST.slice(0, 2), full, 500, store);
      expect(r.status).toBe('completed');
      expect(r.counts.fetched).toBe(0);
      expect(db.edges[0]!.review_status).toBe('approved');
      expect(kept(store)).toEqual([
        {
          row: 'rockstar → pepsico-2',
          field: 'review_status',
          stored: 'rejected',
          list: 'approved',
        },
      ]);
    });
  });
});
