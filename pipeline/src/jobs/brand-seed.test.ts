import { brandKeyRaw } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import { createLogger } from '../log.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import {
  BRANDS,
  type BrandSeed,
  type CompanySeed,
  NEW_COMPANIES,
  PARENT_EDGES,
  type ParentEdgeSeed,
} from './brand-list.ts';
import {
  type BrandEdgeRow,
  type BrandRow,
  type BrandSeedDeps,
  type CompanyEdgeRow,
  type CompanyRow,
  checkList,
  createBrandSeedJob,
  existingPatch,
} from './brand-seed.ts';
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

describe('the approved list', () => {
  it('has 43 brands (24 new, 19 existing), 2 new companies and 2 parent edges', () => {
    expect(BRANDS).toHaveLength(43);
    expect(BRANDS.filter((b) => !b.existing)).toHaveLength(24);
    expect(NEW_COMPANIES).toHaveLength(2);
    expect(PARENT_EDGES).toHaveLength(2);
  });
  it('passes its own checks: unique slugs, https citations, every spelling a new key', () => {
    expect(() => checkList(BRANDS, NEW_COMPANIES)).not.toThrow();
    for (const c of NEW_COMPANIES) expect(c.citation).toMatch(/^https:\/\//);
    for (const p of PARENT_EDGES) expect(p.citation).toMatch(/^https:\/\//);
  });
  it('gives no two seeded brands the same key', () => {
    const owner = new Map<string, string>();
    for (const b of BRANDS) {
      for (const s of [b.name, ...b.spellings]) {
        const k = brandKeyRaw(s);
        expect(owner.get(k) ?? b.slug, `${s} (${b.slug})`).toBe(b.slug);
        owner.set(k, b.slug);
      }
    }
  });
  it('marks grocer labels private and national brands owned', () => {
    for (const b of BRANDS) {
      expect(b.isPrivateLabel).toBe(b.relation === 'private_label_of');
      if (b.existing) expect(b.isPrivateLabel).toBe(true);
    }
    expect(BRANDS.filter((b) => b.relation === 'owner').map((b) => b.slug)).toEqual([
      'dare',
      'maple-leaf',
      'schneiders',
      'natrel',
      'lactantia',
      'mccain',
    ]);
  });
});

describe('existingPatch', () => {
  const row = {
    name: "President's Choice",
    aliases: ['Choix du Président'],
    is_private_label: false,
    locked_fields: [] as string[],
  };
  it('adds only spellings with a new key, and locks both fields', () => {
    expect(
      existingPatch(row, {
        isPrivateLabel: true,
        spellings: ['Le Choix du Président', 'PC', 'choix du president'],
      }).patch,
    ).toEqual({
      is_private_label: true,
      aliases: ['Choix du Président', 'Le Choix du Président', 'PC'],
      locked_fields: ['is_private_label', 'aliases'],
    });
  });
  it('locks only is_private_label when the seed has no spellings', () => {
    expect(
      existingPatch({ ...row, aliases: [] }, { isPrivateLabel: true, spellings: [] }).patch,
    ).toEqual({
      is_private_label: true,
      aliases: [],
      locked_fields: ['is_private_label'],
    });
  });
  it('is null once everything is there', () => {
    const done = {
      ...row,
      aliases: ['Choix du Président', 'PC'],
      is_private_label: true,
      locked_fields: ['name', 'is_private_label', 'aliases'],
    };
    expect(existingPatch(done, { isPrivateLabel: true, spellings: ['PC'] })).toEqual({
      patch: null,
      kept: [],
    });
  });
  it("keeps an admin's value and names it, and still adds what the admin didn't decide", () => {
    const edited = { ...row, is_private_label: false, locked_fields: ['is_private_label'] };
    expect(
      existingPatch(
        edited,
        { isPrivateLabel: true, spellings: ['PC'] },
        new Set(['is_private_label']),
      ),
    ).toEqual({
      patch: {
        is_private_label: false,
        aliases: ['Choix du Président', 'PC'],
        locked_fields: ['is_private_label', 'aliases'],
      },
      kept: ['is_private_label'],
    });
  });
  it("adds a new spelling when the aliases lock is the job's own", () => {
    const seeded = {
      ...row,
      is_private_label: true,
      locked_fields: ['is_private_label', 'aliases'],
    };
    expect(
      existingPatch(seeded, { isPrivateLabel: true, spellings: ['PC'] }).patch?.aliases,
    ).toEqual(['Choix du Président', 'PC']);
    expect(
      existingPatch(seeded, { isPrivateLabel: true, spellings: ['PC'] }, new Set(['aliases'])),
    ).toEqual({ patch: null, kept: ['aliases'] });
  });
});

// ---------------------------------------------------------------------------------------------
// The job against memory.

const LIST: BrandSeed[] = [
  {
    slug: 'compliments',
    name: 'Compliments',
    owner: 'sobeys',
    relation: 'private_label_of',
    isPrivateLabel: true,
    existing: false,
    spellings: ['Our Compliments'],
    citation: 'https://e',
  },
  {
    slug: 'co-op',
    name: 'Co-op',
    owner: 'fcl',
    relation: 'private_label_of',
    isPrivateLabel: true,
    existing: false,
    spellings: [],
    citation: 'https://f',
  },
  {
    slug: 'farm-boy',
    name: 'Farm Boy',
    owner: 'farm-boy',
    relation: 'private_label_of',
    isPrivateLabel: true,
    existing: true,
    spellings: [],
    citation: 'https://fb',
  },
  {
    slug: 'presidents-choice',
    name: "President's Choice",
    owner: 'loblaw',
    relation: 'private_label_of',
    isPrivateLabel: true,
    existing: true,
    spellings: ['PC'],
    citation: 'https://pc',
  },
];
const NEW: CompanySeed[] = [
  {
    slug: 'fcl',
    name: 'FCL',
    legal_name: 'FCL Ltd',
    kind: 'cooperative',
    ownership_type: 'coop',
    country: 'CA',
    headquarters: 'Saskatoon',
    wikipedia_title: null,
    citation: 'https://f',
  },
];
const PARENTS: ParentEdgeSeed[] = [
  {
    child: 'farm-boy',
    parent: 'empire',
    relation: 'majority_stake',
    share_pct: null,
    valid_from: '2018-12-10',
    citation: 'https://fb',
  },
];

function memory() {
  let n = 0;
  const id = (p: string) => `${p}${++n}`;
  const db = {
    companies: [
      { id: 'c-sobeys', slug: 'sobeys', review_status: 'approved', source_id: 'src-wikidata' },
      { id: 'c-farm-boy', slug: 'farm-boy', review_status: 'approved', source_id: 'src-wikidata' },
      { id: 'c-loblaw', slug: 'loblaw', review_status: 'approved', source_id: 'src-wikidata' },
      { id: 'c-empire', slug: 'empire', review_status: 'approved', source_id: 'src-wikidata' },
    ] as CompanyRow[],
    brands: [
      {
        id: 'b-fb',
        slug: 'farm-boy',
        name: 'Farm Boy',
        aliases: [],
        is_private_label: false,
        locked_fields: [],
        status: 'active',
        review_status: 'approved',
        source_id: 'src-wikidata',
        source_url: 'https://wd',
      },
      {
        id: 'b-pc',
        slug: 'presidents-choice',
        name: "President's Choice",
        aliases: ['Choix du Président'],
        is_private_label: false,
        locked_fields: [],
        status: 'active',
        review_status: 'approved',
        source_id: 'src-wikidata',
        source_url: 'https://wd',
      },
    ] as BrandRow[],
    brandEdges: [
      edge('e1', 'b-fb', 'c-farm-boy', 'owner'),
      edge('e2', 'b-pc', 'c-loblaw', 'owner'),
    ] as BrandEdgeRow[],
    companyEdges: [] as CompanyEdgeRow[],
    approvals: [] as string[],
    patches: 0,
    /** Fields a person edited, by brand id (the audit_log rows with an actor). */
    edits: new Map<string, Set<string>>(),
  };
  const deps: BrandSeedDeps = {
    manualSourceId: async () => 'src-manual',
    loadCompanies: async (slugs) => db.companies.filter((c) => slugs.includes(c.slug)),
    loadBrands: async (slugs) =>
      db.brands
        .filter((b) => slugs.includes(b.slug))
        .map((b) => ({ ...b, aliases: [...b.aliases], locked_fields: [...b.locked_fields] })),
    loadBrandEdges: async (ids) => db.brandEdges.filter((e) => ids.includes(e.brand_id)),
    loadCompanyEdges: async (ids) =>
      db.companyEdges.filter((e) => ids.includes(e.child_company_id)),
    personEdits: async (ids) => new Map([...db.edits].filter(([id]) => ids.includes(id))),
    writeCompanies: async (seeds) => {
      for (const s of seeds) {
        if (!db.companies.some((c) => c.slug === s.slug)) {
          db.companies.push({
            id: `c-${s.slug}`,
            slug: s.slug,
            review_status: 'pending',
            source_id: 'src-manual',
          });
        }
      }
    },
    writeParentEdges: async (seeds) => {
      for (const s of seeds) {
        const child = db.companies.find((c) => c.slug === s.child)!.id;
        const parent = db.companies.find((c) => c.slug === s.parent)!.id;
        const e = db.companyEdges.find(
          (x) => x.child_company_id === child && x.parent_company_id === parent,
        );
        const row = {
          id: e?.id ?? id('ce'),
          parent_company_id: parent,
          child_company_id: child,
          relation: s.relation,
          share_pct: s.share_pct,
          valid_from: s.valid_from,
          valid_to: null,
          review_status: e?.review_status ?? 'pending',
          decision_method: e?.decision_method ?? null,
          reviewed_by: e?.reviewed_by ?? null,
          source_url: s.citation,
        };
        if (e) Object.assign(e, row);
        else db.companyEdges.push(row);
      }
    },
    writeBrands: async (seeds) => {
      for (const s of seeds) {
        const b = db.brands.find((x) => x.slug === s.slug);
        const row = {
          name: s.name,
          aliases: [...s.spellings],
          is_private_label: s.isPrivateLabel,
          source_url: s.citation,
        };
        if (b) {
          // The domain writer leaves locked columns alone.
          for (const [k, v] of Object.entries(row)) {
            if (!b.locked_fields.includes(k)) Object.assign(b, { [k]: v });
          }
        } else {
          db.brands.push({
            id: `b-${s.slug}`,
            slug: s.slug,
            locked_fields: [],
            status: 'active',
            review_status: 'pending',
            source_id: 'src-manual',
            ...row,
          });
        }
      }
    },
    writeBrandEdges: async (seeds) => {
      for (const s of seeds) {
        const brand = db.brands.find((b) => b.slug === s.slug)!.id;
        const company = db.companies.find((c) => c.slug === s.owner)!.id;
        const e = db.brandEdges.find((x) => x.brand_id === brand && x.company_id === company);
        if (e) e.source_url = s.citation;
        else {
          db.brandEdges.push({
            ...edge(id('be'), brand, company, s.relation),
            review_status: 'pending',
            source_url: s.citation,
          });
        }
      }
    },
    approve: async (table, ids) => {
      const rows: { id: string; review_status: string }[] =
        table === 'companies'
          ? db.companies
          : table === 'brands'
            ? db.brands
            : table === 'brand_ownership'
              ? db.brandEdges
              : db.companyEdges;
      const done = rows.filter((r) => ids.includes(r.id) && r.review_status === 'pending');
      for (const r of done) {
        r.review_status = 'approved';
        db.approvals.push(`${table}:${r.id}`);
      }
      return done.map((r) => r.id);
    },
    patchBrand: async (stored, patch) => {
      Object.assign(
        db.brands.find((b) => b.id === stored.id)!,
        patch,
      );
      db.patches++;
      return true;
    },
  };
  return { db, deps };
}

function edge(id: string, brand: string, company: string, relation: string): BrandEdgeRow {
  return {
    id,
    brand_id: brand,
    company_id: company,
    relation,
    valid_from: null,
    valid_to: null,
    review_status: 'approved',
    decision_method: 'auto',
    reviewed_by: null,
    source_url: 'https://wd',
  };
}

const run = (
  deps: BrandSeedDeps,
  opts: JobOptions = full,
  batchSize = 500,
  store = createMemoryRunStore({ sources: [JOB_SOURCE] }),
) =>
  runJob(
    createBrandSeedJob(deps, { brands: LIST, companies: NEW, parents: PARENTS, batchSize }),
    opts,
    { store, log: silent },
  );

const owners = (db: ReturnType<typeof memory>['db'], slug: string) => {
  const b = db.brands.find((x) => x.slug === slug)!;
  return db.brandEdges
    .filter(
      (e) =>
        e.brand_id === b.id &&
        e.valid_to === null &&
        e.review_status === 'approved' &&
        ['owner', 'private_label_of'].includes(e.relation),
    )
    .map((e) => db.companies.find((c) => c.id === e.company_id)!.slug);
};

describe('brand-seed job', () => {
  it('is registered', () => {
    expect(listJobNames()).toContain('brand-seed');
  });

  it('writes the company, parent edge, brands, edges and patches, then a second run changes nothing', async () => {
    const { db, deps } = memory();
    const first = await run(deps);
    expect(first.status).toBe('completed');
    // 1 company + 1 parent edge + 2 brands + 2 brand edges + 2 existing brands.
    expect(first.counts.fetched).toBe(8);
    expect(first.counts.inserted).toBe(6);
    expect(first.counts.updated).toBe(2);
    expect(db.companies.find((c) => c.slug === 'fcl')?.review_status).toBe('approved');
    expect(db.companyEdges).toHaveLength(1);
    expect(db.companyEdges[0]!.review_status).toBe('approved');
    expect(owners(db, 'compliments')).toEqual(['sobeys']);
    expect(owners(db, 'co-op')).toEqual(['fcl']);
    expect(owners(db, 'farm-boy')).toEqual(['farm-boy']);
    expect(db.brands.find((b) => b.slug === 'compliments')).toMatchObject({
      aliases: ['Our Compliments'],
      is_private_label: true,
      review_status: 'approved',
    });
    expect(db.brands.find((b) => b.slug === 'presidents-choice')).toMatchObject({
      aliases: ['Choix du Président', 'PC'],
      is_private_label: true,
      locked_fields: ['is_private_label', 'aliases'],
    });
    expect(db.brands.find((b) => b.slug === 'farm-boy')?.locked_fields).toEqual([
      'is_private_label',
    ]);

    const second = await run(deps);
    expect(second.status).toBe('completed');
    expect(second.counts.fetched).toBe(0);
    expect(second.counts.inserted + second.counts.updated).toBe(0);
  });

  it('works in batches of one the same way', async () => {
    const { db, deps } = memory();
    const r = await run(deps, full, 1);
    expect(r.status).toBe('completed');
    expect(r.counts.inserted).toBe(6);
    expect(owners(db, 'co-op')).toEqual(['fcl']);
    expect((await run(deps)).counts.fetched).toBe(0);
  });

  it('writes nothing on a dry run', async () => {
    const { db, deps } = memory();
    const r = await run(deps, { mode: 'dry_run', trigger: 'cli' });
    expect(r.counts.valid).toBe(8);
    expect(db.brands).toHaveLength(2);
    expect(db.companies).toHaveLength(4);
    expect(db.patches).toBe(0);
  });

  it('rewrites a seeded brand that drifted from the list', async () => {
    const { db, deps } = memory();
    await run(deps);
    db.brands.find((b) => b.slug === 'compliments')!.aliases = [];
    const r = await run(deps);
    expect(r.counts.fetched).toBe(1);
    expect(r.counts.updated).toBe(1);
    expect(db.brands.find((b) => b.slug === 'compliments')!.aliases).toEqual(['Our Compliments']);
  });

  it('fails before writing when an existing brand has another owner', async () => {
    const { db, deps } = memory();
    db.brandEdges.find((e) => e.id === 'e2')!.company_id = 'c-sobeys';
    const r = await run(deps);
    expect(r.status).toBe('failed');
    expect(r.errorSummary).toMatch(/presidents-choice/);
    expect(db.brands).toHaveLength(2);
  });

  it('fails when a new brand slug belongs to another source', async () => {
    const { db, deps } = memory();
    db.brands.push({ ...db.brands[0]!, id: 'b-x', slug: 'compliments' });
    const r = await run(deps);
    expect(r.status).toBe('failed');
    expect(r.errorSummary).toMatch(/compliments/);
  });

  it('fails when the child of a parent edge already has a controlling parent', async () => {
    const { db, deps } = memory();
    db.companyEdges.push({
      id: 'ce-x',
      parent_company_id: 'c-loblaw',
      child_company_id: 'c-farm-boy',
      relation: 'subsidiary',
      share_pct: null,
      valid_from: null,
      valid_to: null,
      review_status: 'approved',
      decision_method: 'auto',
      reviewed_by: null,
      source_url: null,
    });
    const r = await run(deps);
    expect(r.status).toBe('failed');
    expect(r.errorSummary).toMatch(/farm-boy/);
  });

  // P5B.15: an admin's later decision wins over the list, and the job says so.
  describe('after an admin decided', () => {
    const kept = (store: ReturnType<typeof createMemoryRunStore>) =>
      store.events.find((e) => e.event_type === 'admin_decision_kept');

    it("keeps an admin's edit of a seeded brand, reports it, and reads nothing", async () => {
      const { db, deps } = memory();
      await run(deps);
      // admin_edit_brand: the value, the lock, and an audit row with an actor.
      const pc = db.brands.find((b) => b.slug === 'presidents-choice')!;
      pc.is_private_label = false;
      const comp = db.brands.find((b) => b.slug === 'compliments')!;
      comp.name = 'Compliments (Sobeys)';
      comp.locked_fields = ['name'];
      db.edits.set(pc.id, new Set(['is_private_label']));
      db.edits.set(comp.id, new Set(['name']));
      const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
      const r = await run(deps, full, 500, store);
      expect(r.status).toBe('completed');
      expect(r.counts.fetched).toBe(0);
      expect(pc.is_private_label).toBe(false);
      expect(comp.name).toBe('Compliments (Sobeys)');
      const e = kept(store);
      expect(e?.severity).toBe('warn');
      expect(e?.details).toMatchObject({
        kept: [
          {
            row: 'compliments',
            field: 'name',
            stored: 'Compliments (Sobeys)',
            list: 'Compliments',
          },
          { row: 'presidents-choice', field: 'is_private_label', stored: false, list: true },
        ],
      });
    });

    it('rewrites a locked field nobody edited (the lock is the job’s own)', async () => {
      const { db, deps } = memory();
      await run(deps);
      db.brands.find((b) => b.slug === 'presidents-choice')!.is_private_label = false;
      const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
      const r = await run(deps, full, 500, store);
      expect(r.counts.updated).toBe(1);
      expect(db.brands.find((b) => b.slug === 'presidents-choice')!.is_private_label).toBe(true);
      expect(kept(store)).toBeUndefined();
    });

    it('leaves an edge an admin ended, and a parent edge an admin changed', async () => {
      const { db, deps } = memory();
      await run(deps);
      const co = db.brands.find((b) => b.slug === 'co-op')!;
      const e = db.brandEdges.find((x) => x.brand_id === co.id)!;
      Object.assign(e, {
        valid_to: '2026-11-01',
        decision_method: 'admin',
        reviewed_by: 'u-admin',
      });
      Object.assign(db.companyEdges[0]!, {
        share_pct: 51,
        decision_method: 'admin',
        reviewed_by: 'u-admin',
      });
      const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
      const r = await run(deps, full, 500, store);
      expect(r.counts.fetched).toBe(0);
      expect(e.valid_to).toBe('2026-11-01');
      expect(db.companyEdges[0]!.share_pct).toBe(51);
      expect(kept(store)?.details).toMatchObject({
        kept: [
          { row: 'farm-boy → empire', field: 'share_pct', stored: 51, list: null },
          { row: 'co-op → fcl', field: 'valid_to', stored: '2026-11-01', list: null },
        ],
      });
    });

    it("refuses to approve another source's pending company under a listed slug", async () => {
      const { db, deps } = memory();
      db.companies.push({
        id: 'c-fcl',
        slug: 'fcl',
        review_status: 'pending',
        source_id: 'src-wikidata',
      });
      const r = await run(deps);
      expect(r.status).toBe('failed');
      expect(r.errorSummary).toMatch(/fcl.*another source/);
      expect(db.approvals).toEqual([]);
    });
  });
});
