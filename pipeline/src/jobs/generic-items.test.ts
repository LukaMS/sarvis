import { describe, expect, it } from 'vitest';

import { flattenTaxonomy } from '../taxonomy/tree.ts';
import { createLogger } from '../log.ts';
import { emptyUpsertCounts } from '../runs/progress.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import {
  type CategoryRow,
  type GenericItemsDeps,
  type StoredGeneric,
  checkSeeds,
  createGenericItemsJob,
  diffGeneric,
  isFrozen,
} from './generic-items.ts';
import { GENERIC_ITEMS, type GenericItemSeed } from './generic-items-list.ts';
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

const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const taxonomy = new Map<string, CategoryRow>(
  flattenTaxonomy().map((r) => [
    r.slug,
    { id: `cat-${r.slug}`, slug: r.slug, level: r.level, sold_loose: r.soldLoose },
  ]),
);

describe('the seed list', () => {
  it('is well formed against the taxonomy', () => {
    expect(() => checkSeeds(GENERIC_ITEMS, taxonomy)).not.toThrow();
    expect(listJobNames()).toContain('generic-items');
  });

  it('has 150 to 300 items and covers produce, meat, seafood, bakery, deli and bulk', () => {
    expect(GENERIC_ITEMS.length).toBeGreaterThanOrEqual(150);
    expect(GENERIC_ITEMS.length).toBeLessThanOrEqual(300);
    const aisles = new Set(GENERIC_ITEMS.map((s) => s.category.split('/')[0]));
    for (const a of ['produce', 'meat-seafood', 'deli', 'bakery']) expect(aisles).toContain(a);
    expect(GENERIC_ITEMS.some((s) => s.key.startsWith('bulk-'))).toBe(true);
  });

  it('gives every item both names and a clean key', () => {
    for (const s of GENERIC_ITEMS) {
      expect(s.key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(s.name.trim()).not.toBe('');
      expect(s.nameFr.trim()).not.toBe('');
      expect(s.aliases.length).toBeLessThanOrEqual(40);
    }
  });

  it('never gives one receipt spelling to two items, or to an item as its own name', () => {
    const owner = new Map<string, string>();
    for (const s of GENERIC_ITEMS) {
      for (const text of [s.name, s.nameFr, ...s.aliases]) {
        const f = fold(text);
        const prev = owner.get(f);
        if (prev && prev !== s.key) throw new Error(`"${f}" belongs to ${prev} and ${s.key}`);
        owner.set(f, s.key);
      }
      for (const a of s.aliases) expect(a).toBe(a.trim());
    }
  });
});

describe('checkSeeds', () => {
  const seed = (over: Partial<GenericItemSeed> = {}): GenericItemSeed => ({
    key: 'bananas',
    category: 'produce/fruits/bananas',
    name: 'Bananas',
    nameFr: 'Bananes',
    aliases: [],
    ...over,
  });
  it('rejects a duplicate key, a missing category, and a leaf that is not sold loose', () => {
    expect(() => checkSeeds([seed(), seed()], taxonomy)).toThrow(/twice/);
    expect(() => checkSeeds([seed({ category: 'produce/nope/x' })], taxonomy)).toThrow(
      /no category/,
    );
    expect(() => checkSeeds([seed({ category: 'produce/fruits' })], taxonomy)).toThrow(
      /sold-loose leaf/,
    );
    const packaged = [...taxonomy.values()].find((c) => c.level === 2 && !c.sold_loose)!;
    expect(() => checkSeeds([seed({ category: packaged.slug })], taxonomy)).toThrow(
      /sold-loose leaf/,
    );
  });
});

describe('diffGeneric', () => {
  const seed = GENERIC_ITEMS[0]!;
  const stored = (over: Partial<StoredGeneric> = {}): StoredGeneric => ({
    id: 'p1',
    external_id: `generic:${seed.key}`,
    name: seed.name,
    name_fr: seed.nameFr,
    aliases: [...seed.aliases],
    category_id: 'c1',
    is_generic: true,
    gtin: null,
    brand_id: null,
    status: 'active',
    review_status: 'approved',
    locked_fields: [],
    ...over,
  });
  it('is empty for a current row and names only the columns that differ', () => {
    expect(diffGeneric(stored(), seed, 'c1')).toEqual({});
    expect(diffGeneric(stored({ name: 'Old' }), seed, 'c1')).toEqual({ name: seed.name });
    expect(diffGeneric(stored({ category_id: 'c0' }), seed, 'c1')).toEqual({ category_id: 'c1' });
  });
  it('skips a locked column and freezes an admin-decided row', () => {
    expect(diffGeneric(stored({ name: 'Old', locked_fields: ['name'] }), seed, 'c1')).toEqual({});
    expect(isFrozen(stored({ status: 'rejected' }))).toBe(true);
    expect(isFrozen(stored({ review_status: 'pending' }))).toBe(true);
    expect(isFrozen(stored())).toBe(false);
  });
});

describe('the job', () => {
  const seeds: GenericItemSeed[] = [
    {
      key: 'apples',
      category: 'produce/fruits/apples',
      name: 'Apples',
      nameFr: 'Pommes',
      aliases: ['apple'],
    },
    {
      key: 'bananas',
      category: 'produce/fruits/bananas',
      name: 'Bananas',
      nameFr: 'Bananes',
      aliases: [],
    },
    {
      key: 'pears',
      category: 'produce/fruits/pears',
      name: 'Pears',
      nameFr: 'Poires',
      aliases: ['pear'],
    },
  ];
  function memory(initial: StoredGeneric[] = []) {
    const rows = new Map(initial.map((r) => [r.external_id, r]));
    const deps: GenericItemsDeps = {
      loadCategories: async (slugs) =>
        slugs.flatMap((s) => (taxonomy.get(s) ? [taxonomy.get(s)!] : [])),
      loadStored: async () => [...rows.values()],
      write: async (items) => {
        const c = emptyUpsertCounts();
        for (const { item, patch } of items) {
          const ext = `generic:${item.seed.key}`;
          if (patch === null) {
            rows.set(ext, {
              id: `id-${item.seed.key}`,
              external_id: ext,
              name: item.seed.name,
              name_fr: item.seed.nameFr,
              aliases: [...item.seed.aliases],
              category_id: item.categoryId,
              is_generic: true,
              gtin: null,
              brand_id: null,
              status: 'active',
              review_status: 'approved',
              locked_fields: [],
            });
            c.inserted++;
          } else {
            rows.set(ext, { ...rows.get(ext)!, ...(patch as Partial<StoredGeneric>) });
            c.updated++;
          }
        }
        return c;
      },
    };
    return { rows, deps };
  }
  const run = (deps: GenericItemsDeps, opts: JobOptions = full) =>
    runJob(createGenericItemsJob(deps, { seeds, batchSize: 2 }), opts, {
      store: createMemoryRunStore({ sources: [JOB_SOURCE] }),
      log: silent,
    });

  it('inserts the list, then a second run reads nothing', async () => {
    const m = memory();
    const first = await run(m.deps);
    expect(first.counts.inserted).toBe(3);
    expect(m.rows.size).toBe(3);
    const second = await run(m.deps);
    expect(second.counts.inserted + second.counts.updated).toBe(0);
    expect(second.counts.fetched ?? 0).toBe(0);
  });

  it('changes only a row that differs, and leaves an admin-decided one alone', async () => {
    const m = memory();
    await run(m.deps);
    m.rows.set('generic:apples', { ...m.rows.get('generic:apples')!, name: 'Old apples' });
    m.rows.set('generic:pears', { ...m.rows.get('generic:pears')!, status: 'rejected', name: 'x' });
    const r = await run(m.deps);
    expect(r.counts.updated).toBe(1);
    expect(m.rows.get('generic:apples')!.name).toBe('Apples');
    expect(m.rows.get('generic:pears')!.name).toBe('x');
  });

  it('a dry run writes nothing', async () => {
    const m = memory();
    await run(m.deps, { mode: 'dry_run', trigger: 'cli' });
    expect(m.rows.size).toBe(0);
  });
});
