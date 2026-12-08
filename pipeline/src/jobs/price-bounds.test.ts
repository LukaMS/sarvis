import { describe, expect, it } from 'vitest';

import { resolveBound } from '../db/price-bounds.ts';
import { createLogger } from '../log.ts';
import { emptyUpsertCounts } from '../runs/progress.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import { statcanMappings } from '../taxonomy/tree.ts';
import { listJobNames } from './index.ts';
import {
  type BoundItem,
  type CategoryNode,
  MIN_OBSERVED,
  type PriceBoundsDeps,
  type Sample,
  type StoredBound,
  createPriceBoundsJob,
  deriveBounds,
  pendingBounds,
  quantile,
  referenceUnit,
} from './price-bounds.ts';
import { JOB_SOURCE_KEY, runJob } from './runner.ts';

const cats: CategoryNode[] = [
  { id: 'dairy', parent_id: null },
  { id: 'milk', parent_id: 'dairy' },
  { id: 'cheese', parent_id: 'dairy' },
  { id: 'cheddar', parent_id: 'cheese' },
];

describe('referenceUnit', () => {
  it('reads the units StatCan uses', () => {
    expect(referenceUnit('200 grams')).toEqual({ basis: 'g', quantity: 200 });
    expect(referenceUnit('2 litres')).toEqual({ basis: 'ml', quantity: 2000 });
    expect(referenceUnit('per kilogram')).toEqual({ basis: 'g', quantity: 1000 });
    expect(referenceUnit('unit')).toEqual({ basis: 'ct', quantity: 1 });
    expect(referenceUnit('1 dozen')).toEqual({ basis: 'ct', quantity: 12 });
    expect(referenceUnit('20 bags')).toEqual({ basis: 'ct', quantity: 20 });
    expect(referenceUnit(null)).toBeNull();
    expect(referenceUnit('some size')).toBeNull();
  });
});

describe('quantile', () => {
  it('interpolates between ranks', () => {
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([0, 10], 0.25)).toBe(2.5);
  });
});

describe('deriveBounds', () => {
  const statcan: Sample[] = [
    { category_id: 'milk', basis: 'ml', unit_price: 0.0015 },
    { category_id: 'milk', basis: 'ml', unit_price: 0.002 },
    { category_id: 'cheddar', basis: 'g', unit_price: 0.012 },
  ];

  it('widens the StatCan range and rolls samples up to every ancestor', () => {
    const rows = deriveBounds(cats, statcan, []);
    const get = (id: string, b: string) =>
      rows.find((r) => r.category_id === id && r.unit_basis === b);
    expect(get('milk', 'ml')).toMatchObject({
      min_unit_price: 0.00015,
      max_unit_price: 0.05,
      basis: 'statcan',
    });
    expect(get('dairy', 'ml')).toMatchObject({ min_unit_price: 0.00007, max_unit_price: 0.1 });
    expect(get('cheese', 'g')).toMatchObject({ min_unit_price: 0.0006, max_unit_price: 0.6 });
    expect(get('milk', 'g')).toBeUndefined();
    expect(get('cheddar', 'g')?.basis).toBe('statcan');
  });

  it('catches a planted 100× and 1/100 price against the milk bound', () => {
    const milk = deriveBounds(cats, statcan, []).find((r) => r.category_id === 'milk')!;
    const usual = 0.0018;
    expect(usual).toBeGreaterThanOrEqual(milk.min_unit_price);
    expect(usual).toBeLessThanOrEqual(milk.max_unit_price);
    expect(usual * 100).toBeGreaterThan(milk.max_unit_price);
    expect(usual / 100).toBeLessThan(milk.min_unit_price);
  });

  it('uses observed prices alone only with enough of them, and records the basis', () => {
    const few: Sample[] = Array.from({ length: MIN_OBSERVED - 1 }, () => ({
      category_id: 'cheddar',
      basis: 'ct',
      unit_price: 2,
    }));
    expect(deriveBounds(cats, [], few)).toEqual([]);
    const enough = [...few, { category_id: 'cheddar', basis: 'ct' as const, unit_price: 4 }];
    const rows = deriveBounds(cats, [], enough);
    expect(rows.map((r) => [r.category_id, r.basis])).toEqual([
      ['cheddar', 'observed_p01_p99'],
      ['cheese', 'observed_p01_p99'],
      ['dairy', 'observed_p01_p99'],
    ]);
    expect(rows[0]).toMatchObject({ min_unit_price: 1, max_unit_price: 6.84 });
  });

  it('takes the union of StatCan and observed ranges', () => {
    const wide: Sample[] = Array.from({ length: MIN_OBSERVED }, (_, i) => ({
      category_id: 'milk',
      basis: 'ml' as const,
      unit_price: 0.05 + i / 1000,
    }));
    const row = deriveBounds(cats, statcan, wide).find((r) => r.category_id === 'milk')!;
    expect(row.basis).toBe('statcan');
    expect(row.min_unit_price).toBe(0.00015);
    expect(row.max_unit_price).toBeGreaterThan(0.1);
  });
});

describe('resolveBound', () => {
  const parents = new Map(cats.map((c) => [c.id, c.parent_id]));
  const bounds = new Map([['dairy|g', { min: 1, max: 2 }]]);
  it('walks up to the nearest ancestor with a bound for the basis', () => {
    expect(resolveBound('cheddar', 'g', bounds, parents)).toEqual({ min: 1, max: 2 });
    expect(resolveBound('cheddar', 'ml', bounds, parents)).toBeNull();
  });
});

describe('pendingBounds', () => {
  const row = {
    category_id: 'milk',
    unit_basis: 'ml' as const,
    min_unit_price: 0.1,
    max_unit_price: 1,
    basis: 'statcan' as const,
  };
  const stored = (over: Partial<StoredBound> = {}): StoredBound => ({ ...row, ...over });
  it('skips equal rows and manual overrides, and keeps new and changed ones', () => {
    expect(pendingBounds([row], [stored()])).toEqual([]);
    expect(pendingBounds([row], [stored({ basis: 'manual', max_unit_price: 9 })])).toEqual([]);
    expect(pendingBounds([row], [stored({ max_unit_price: 2 })])).toHaveLength(1);
    expect(pendingBounds([row], [])[0]).toMatchObject({ id: 'milk|ml', stored: null });
  });
});

describe('the job', () => {
  const source: SourceRow = {
    id: 'src',
    key: JOB_SOURCE_KEY,
    verdict: 'use',
    enabled: true,
    rate_limit_per_sec: 1,
  };
  const memory = () => {
    const stored: StoredBound[] = [];
    const deps: PriceBoundsDeps = {
      loadCategories: async () => cats,
      loadReferenceSamples: async () => ({
        samples: [{ category_id: 'milk', basis: 'ml', unit_price: 0.002 }],
        unusable: 3,
      }),
      loadObservedSamples: async () => [],
      loadStored: async () => stored.map((s) => ({ ...s })),
      write: async (items: readonly BoundItem[]) => {
        const counts = emptyUpsertCounts();
        for (const i of items) {
          stored.push({ ...i.row });
          counts[i.stored ? 'updated' : 'inserted']++;
        }
        return counts;
      },
    };
    return { deps, stored };
  };
  const run = (deps: PriceBoundsDeps, dryRun = false) =>
    runJob(
      createPriceBoundsJob(deps),
      { mode: dryRun ? 'dry_run' : 'full', trigger: 'cli' },
      { store: createMemoryRunStore({ sources: [source] }), log: createLogger({}, () => {}) },
    );

  it('is registered', () => {
    expect(listJobNames()).toContain('price-bounds');
  });

  it('writes the bounds once and a re-run reads nothing', async () => {
    const { deps, stored } = memory();
    const first = await run(deps);
    expect(first.counts.inserted).toBe(2);
    expect(stored.map((s) => s.category_id).sort()).toEqual(['dairy', 'milk']);
    const second = await run(deps);
    expect(second.counts.fetched).toBe(0);
    expect(second.counts.inserted + second.counts.updated).toBe(0);
  });

  it('writes nothing in a dry run', async () => {
    const { deps, stored } = memory();
    await run(deps, true);
    expect(stored).toEqual([]);
  });
});

describe('the StatCan mapping', () => {
  it('names a category for every StatCan label', () => {
    expect(statcanMappings().every((m) => m.slug.length > 0)).toBe(true);
  });
});
