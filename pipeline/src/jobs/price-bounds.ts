// The price-bounds job (P4.22, D-114): builds `price_sanity_bounds`, the unit-price range a price
// in each category and unit basis (g, ml, ct) must fall in, for validation before a price is written.
//
// Two inputs, both unit prices (price per gram, millilitre or item):
//   - StatCan monthly averages (`reference_prices` with a category): the range of every month,
//     both geographies, widened by STATCAN_MARGIN. An average hides loose and premium prices and
//     sales, so the margins are wide: a sale isn't an error, a 100× price is.
//   - Observed shelf prices (`price_observations`, member prices excluded), from the product's own
//     parsed size: p01 and p99, widened by OBSERVED_MARGIN, only with MIN_OBSERVED or more readings.
// A category's samples count for each of its ancestors too, so a category with no data of its own
// reads its parent's bound (the lookup walks up). Where both inputs exist the bound is their
// union and `basis` says `statcan`; with observed prices alone it says `observed_p01_p99`. A
// `manual` row is an admin override and is never rewritten.
//
// Items are the bounds that are missing or differ from the stored row, in id order, so a re-run
// with no new data reads nothing. Rows no longer derived are left alone.
import { parseSize, unitPrice } from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { type AnyRow, from, selectIn } from '../db/query.ts';
import { DatabaseError } from '../errors.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import type { SourceEvent } from '../sources/source.ts';
import type { Job } from './job.ts';

export const PRICE_BOUNDS_JOB_NAME = 'price-bounds';
export const PRICE_BOUNDS_JOB_VERSION = '1.0.0';

export type Basis = 'g' | 'ml' | 'ct';
/**
 * StatCan range × these. A category with StatCan data of its own: the lowest average ÷ 10 to the
 * highest × 25 (an average hides loose and premium forms: dried apples cost ~9× the fresh apple
 * a gram). A category that only reads its descendants' data (an aisle, or a category StatCan
 * doesn't price: teas, face creams): ÷ 20 to × 50. D-114 has the failures that set these.
 */
export const STATCAN_MARGIN = { min: 0.1, max: 25 } as const;
export const STATCAN_INHERITED_MARGIN = { min: 0.05, max: 50 } as const;
/** Observed p01 and p99 × these. */
export const OBSERVED_MARGIN = { min: 0.5, max: 2 } as const;
/** Fewest observed unit prices in a category and basis to use their percentiles. */
export const MIN_OBSERVED = 30;
/** numeric(12,5): the smallest unit price a bound can hold. */
const MIN_BOUND = 0.00001;

export interface CategoryNode {
  id: string;
  parent_id: string | null;
}
export interface Sample {
  category_id: string;
  basis: Basis;
  unit_price: number;
}
export interface BoundRow {
  category_id: string;
  unit_basis: Basis;
  min_unit_price: number;
  max_unit_price: number;
  basis: 'statcan' | 'observed_p01_p99';
}
export interface StoredBound {
  category_id: string;
  unit_basis: Basis;
  min_unit_price: number;
  max_unit_price: number;
  basis: string;
}
export interface BoundItem {
  id: string;
  row: BoundRow;
  stored: StoredBound | null;
}

/**
 * A StatCan `unit` ("200 grams", "per kilogram", "unit", "1 dozen", "20 bags") as an amount of a
 * base unit. Null for text the size parser can't read.
 */
export function referenceUnit(unit: string | null): { basis: Basis; quantity: number } | null {
  if (unit == null) return null;
  const text = unit.trim().toLowerCase();
  if (text === 'per kilogram') return { basis: 'g', quantity: 1000 };
  if (text === 'unit') return { basis: 'ct', quantity: 1 };
  if (text === '1 dozen') return { basis: 'ct', quantity: 12 };
  const p = parseSize(text);
  if (p.unit_parse_status !== 'ok' || p.net_unit == null || p.net_quantity == null) return null;
  return { basis: p.net_unit, quantity: p.net_quantity };
}

/** The p-th quantile (0–1) of sorted values, linear between ranks. */
export function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const at = (sorted.length - 1) * p;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

// Floor and ceil at 5 decimals, after absorbing float noise (6.84 × 1e5 is 684000.0000000001).
const floor5 = (x: number) => Math.floor(Math.round(x * 1e10) / 1e5) / 1e5;
const ceil5 = (x: number) => Math.ceil(Math.round(x * 1e10) / 1e5) / 1e5;
const key = (categoryId: string, basis: Basis) => `${categoryId}|${basis}`;

/** The bounds the samples imply, for every category (and ancestor) with data. Sorted by key. */
export function deriveBounds(
  categories: readonly CategoryNode[],
  statcan: readonly Sample[],
  observed: readonly Sample[],
): BoundRow[] {
  const parent = new Map(categories.map((c) => [c.id, c.parent_id]));
  const rollUp = (samples: readonly Sample[]) => {
    const groups = new Map<
      string,
      { category_id: string; basis: Basis; values: number[]; direct: boolean }
    >();
    for (const s of samples) {
      const seen = new Set<string>();
      for (
        let id: string | null | undefined = s.category_id;
        id && !seen.has(id);
        id = parent.get(id)
      ) {
        seen.add(id);
        const k = key(id, s.basis);
        const g = groups.get(k) ?? { category_id: id, basis: s.basis, values: [], direct: false };
        g.values.push(s.unit_price);
        if (id === s.category_id) g.direct = true;
        groups.set(k, g);
      }
    }
    return groups;
  };
  const sc = rollUp(statcan);
  const ob = rollUp(observed);
  const rows: BoundRow[] = [];
  for (const k of new Set([...sc.keys(), ...ob.keys()])) {
    const s = sc.get(k);
    const o = ob.get(k);
    let lo = Infinity;
    let hi = -Infinity;
    let basis: BoundRow['basis'] | null = null;
    if (s) {
      const margin = s.direct ? STATCAN_MARGIN : STATCAN_INHERITED_MARGIN;
      lo = Math.min(...s.values) * margin.min;
      hi = Math.max(...s.values) * margin.max;
      basis = 'statcan';
    }
    if (o && o.values.length >= MIN_OBSERVED) {
      const sorted = [...o.values].sort((a, b) => a - b);
      lo = Math.min(lo, quantile(sorted, 0.01) * OBSERVED_MARGIN.min);
      hi = Math.max(hi, quantile(sorted, 0.99) * OBSERVED_MARGIN.max);
      basis ??= 'observed_p01_p99';
    }
    if (!basis) continue;
    const g = (s ?? o)!;
    const min = Math.max(MIN_BOUND, floor5(lo));
    const max = Math.max(ceil5(hi), min + MIN_BOUND);
    rows.push({
      category_id: g.category_id,
      unit_basis: g.basis,
      min_unit_price: min,
      max_unit_price: max,
      basis,
    });
  }
  return rows.sort((a, b) =>
    key(a.category_id, a.unit_basis).localeCompare(key(b.category_id, b.unit_basis)),
  );
}

/** The derived bounds that have no stored row or differ from it, except over a `manual` row. */
export function pendingBounds(
  rows: readonly BoundRow[],
  stored: readonly StoredBound[],
): BoundItem[] {
  const byKey = new Map(stored.map((s) => [key(s.category_id, s.unit_basis), s]));
  const items: BoundItem[] = [];
  for (const row of rows) {
    const id = key(row.category_id, row.unit_basis);
    const old = byKey.get(id) ?? null;
    if (old?.basis === 'manual') continue;
    if (
      old &&
      old.basis === row.basis &&
      Number(old.min_unit_price) === row.min_unit_price &&
      Number(old.max_unit_price) === row.max_unit_price
    ) {
      continue;
    }
    items.push({ id, row, stored: old });
  }
  return items;
}

export interface PriceBoundsDeps {
  loadCategories(): Promise<CategoryNode[]>;
  /** StatCan unit prices per category, with how many reference rows had no category or unit. */
  loadReferenceSamples(): Promise<{ samples: Sample[]; unusable: number }>;
  loadObservedSamples(): Promise<Sample[]>;
  loadStored(): Promise<StoredBound[]>;
  write(items: readonly BoundItem[]): Promise<UpsertCounts>;
}

export function createPriceBoundsJob(deps: PriceBoundsDeps): Job<BoundItem, BoundItem> {
  let pending: BoundItem[] = [];
  let summary: SourceEvent | null = null;

  return {
    name: PRICE_BOUNDS_JOB_NAME,
    version: PRICE_BOUNDS_JOB_VERSION,
    batchSize: 200,

    async prepare() {
      const [categories, reference, observed, stored] = await Promise.all([
        deps.loadCategories(),
        deps.loadReferenceSamples(),
        deps.loadObservedSamples(),
        deps.loadStored(),
      ]);
      const rows = deriveBounds(categories, reference.samples, observed);
      pending = pendingBounds(rows, stored);
      const count = (b: BoundRow['basis']) => rows.filter((r) => r.basis === b).length;
      summary = {
        severity: 'info',
        eventType: 'price_bounds_summary',
        message:
          `${rows.length} bounds derived (${count('statcan')} from StatCan, ` +
          `${count('observed_p01_p99')} from observed prices), ${pending.length} new or changed. ` +
          `Read ${reference.samples.length} StatCan unit prices (${reference.unusable} reference ` +
          `rows had no category or unit) and ${observed.length} observed unit prices.`,
        details: {
          derived: rows.length,
          pending: pending.length,
          statcanSamples: reference.samples.length,
          unusableReference: reference.unusable,
          observedSamples: observed.length,
        },
      };
    },

    async read(after, limit) {
      return pending.filter((i) => after === null || i.id > after).slice(0, limit);
    },
    idOf: (item) => item.id,
    work: (items) => ({ changes: items, unchanged: 0 }),
    write: (items) => deps.write(items),
    finish: () => (summary ? [summary] : []),
  };
}

const PAGE = 1000;

async function pages(
  read: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: AnyRow[] | null; error: { message: string } | null }>,
  what: string,
): Promise<AnyRow[]> {
  const out: AnyRow[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await read(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw new DatabaseError(`Reading ${what}: ${error.message}`);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return out;
  }
}

export function supabasePriceBoundsDeps(db: ServiceClient): PriceBoundsDeps {
  return {
    async loadCategories() {
      const rows = await pages(
        (a, b) => from(db, 'categories').select('id, parent_id').order('id').range(a, b),
        'categories',
      );
      return rows as unknown as CategoryNode[];
    },

    async loadReferenceSamples() {
      const rows = await pages(
        (a, b) =>
          from(db, 'reference_prices')
            .select('id, category_id, unit, value')
            .order('id')
            .range(a, b),
        'reference_prices',
      );
      const units = new Map<string | null, ReturnType<typeof referenceUnit>>();
      const samples: Sample[] = [];
      let unusable = 0;
      for (const r of rows) {
        const unit = (r.unit as string | null) ?? null;
        if (!units.has(unit)) units.set(unit, referenceUnit(unit));
        const u = units.get(unit);
        if (!r.category_id || !u) {
          unusable++;
          continue;
        }
        samples.push({
          category_id: r.category_id as string,
          basis: u.basis,
          unit_price: Number(r.value) / u.quantity,
        });
      }
      return { samples, unusable };
    },

    async loadObservedSamples() {
      const obs = await pages(
        (a, b) =>
          from(db, 'price_observations')
            .select('id, product_id, price, price_per, price_kind')
            .not('product_id', 'is', null)
            .neq('price_kind', 'member')
            .order('id')
            .range(a, b),
        'price_observations',
      );
      const products = await selectIn(
        db,
        'products',
        'id, category_id, net_quantity, net_unit, unit_parse_status',
        'id',
        obs.map((o) => o.product_id),
      );
      const byId = new Map(products.map((p) => [p.id as string, p]));
      const samples: Sample[] = [];
      for (const o of obs) {
        const p = byId.get(o.product_id as string);
        if (!p?.category_id) continue;
        const up = unitPrice(Number(o.price), {
          price_per: o.price_per as 'unit' | 'kg' | 'lb' | null,
          size: {
            unit_parse_status: p.unit_parse_status as 'ok' | 'unparsed' | 'ambiguous',
            net_quantity: p.net_quantity == null ? null : Number(p.net_quantity),
            net_unit: p.net_unit as Basis | null,
          },
        });
        if (up) {
          samples.push({
            category_id: p.category_id as string,
            basis: up.unit_basis,
            unit_price: up.unit_price,
          });
        }
      }
      return samples;
    },

    async loadStored() {
      const rows = await pages(
        (a, b) =>
          from(db, 'price_sanity_bounds')
            .select('id, category_id, unit_basis, min_unit_price, max_unit_price, basis')
            .order('id')
            .range(a, b),
        'price_sanity_bounds',
      );
      return rows as unknown as StoredBound[];
    },

    async write(items) {
      const counts = emptyUpsertCounts();
      const rows: AnyRow[] = items.map((i) => ({ ...i.row }));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await from(db, 'price_sanity_bounds').upsert(rows.slice(i, i + 500), {
          onConflict: 'category_id,unit_basis',
        });
        if (error) throw new DatabaseError(`Writing price_sanity_bounds: ${error.message}`);
      }
      for (const i of items) counts[i.stored ? 'updated' : 'inserted']++;
      return counts;
    },
  };
}
