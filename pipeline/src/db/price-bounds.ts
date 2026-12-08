// Price bounds for a run (P4.22): the `price_sanity_bounds` rows, and the category and size of the
// products a batch of price observations names, turned into the `PriceBounds` validateBatch checks.
//
// A price observation carries a shelf price and a GTIN. Its unit price comes from our own parsed
// size (D-087): a price quoted per kg or lb needs none and is checked per gram. The category's
// bound is used when it has one; otherwise its nearest ancestor's. A product with no category,
// no `ok` size, or no bound for its basis passes unchecked.
import type { PriceBounds, PriceObservationRecord } from '@sarvis/core';

import type { PriceBoundsSource } from '../runs/driver.ts';
import type { ServiceClient } from './client.ts';
import { type AnyRow, from, selectIn } from './query.ts';

type Basis = 'g' | 'ml' | 'ct';
export interface BoundRange {
  min: number;
  max: number;
}
interface ProductInfo {
  categoryId: string;
  quantity: number | null;
  unit: Basis | null;
}

export const boundKey = (categoryId: string, basis: Basis) => `${categoryId}|${basis}`;

/** The bound for a category and basis, from the category or its nearest ancestor that has one. */
export function resolveBound(
  categoryId: string,
  basis: Basis,
  bounds: ReadonlyMap<string, BoundRange>,
  parents: ReadonlyMap<string, string | null>,
): BoundRange | null {
  const seen = new Set<string>();
  for (let id: string | null | undefined = categoryId; id && !seen.has(id); id = parents.get(id)) {
    seen.add(id);
    const hit = bounds.get(boundKey(id, basis));
    if (hit) return hit;
  }
  return null;
}

/** The bounds of a stored table and a product lookup, behind the driver's `PriceBoundsSource`. */
export function createPriceBounds(db: ServiceClient): PriceBoundsSource {
  let bounds: Map<string, BoundRange> | null = null;
  let parents: Map<string, string | null> | null = null;
  const products = new Map<string, ProductInfo | null>();

  async function loadTables() {
    if (bounds && parents) return;
    bounds = new Map();
    parents = new Map();
    for (let page = 0; ; page++) {
      const { data, error } = await from(db, 'price_sanity_bounds')
        .select('category_id, unit_basis, min_unit_price, max_unit_price')
        .order('id')
        .range(page * 1000, page * 1000 + 999);
      if (error) throw new Error(`Reading price_sanity_bounds: ${error.message}`);
      for (const r of data ?? []) {
        bounds.set(boundKey(r.category_id as string, r.unit_basis as Basis), {
          min: Number(r.min_unit_price),
          max: Number(r.max_unit_price),
        });
      }
      if ((data ?? []).length < 1000) break;
    }
    for (let page = 0; ; page++) {
      const { data, error } = await from(db, 'categories')
        .select('id, parent_id')
        .order('id')
        .range(page * 1000, page * 1000 + 999);
      if (error) throw new Error(`Reading categories: ${error.message}`);
      for (const r of data ?? [])
        parents.set(r.id as string, (r.parent_id as string | null) ?? null);
      if ((data ?? []).length < 1000) break;
    }
  }

  return {
    async load(records) {
      await loadTables();
      const gtins = new Set<string>();
      for (const r of records) {
        const gtin = (r as { product?: { gtin?: unknown } | null } | null)?.product?.gtin;
        if (typeof gtin === 'string' && !products.has(gtin)) gtins.add(gtin);
      }
      if (gtins.size === 0) return;
      const rows: AnyRow[] = await selectIn(
        db,
        'products',
        'id, gtin, category_id, net_quantity, net_unit, unit_parse_status, status',
        'gtin',
        [...gtins],
      );
      for (const g of gtins) products.set(g, null);
      for (const r of rows) {
        if (r.category_id == null) continue;
        const sized = r.unit_parse_status === 'ok' && r.net_quantity != null && r.net_unit != null;
        products.set(r.gtin as string, {
          categoryId: r.category_id as string,
          quantity: sized ? Number(r.net_quantity) : null,
          unit: sized ? (r.net_unit as Basis) : null,
        });
      }
    },

    boundsFor(record: PriceObservationRecord): PriceBounds | null {
      if (!bounds || !parents) return null;
      const gtin = record.product && 'gtin' in record.product ? record.product.gtin : null;
      const info = gtin ? products.get(gtin) : null;
      if (!info) return null;
      const perWeight = record.price_per === 'kg' || record.price_per === 'lb';
      const basis = perWeight ? 'g' : info.unit;
      if (!basis || (!perWeight && !info.quantity)) return null;
      const range = resolveBound(info.categoryId, basis, bounds, parents);
      if (!range) return null;
      return {
        unit_basis: basis,
        min_unit_price: range.min,
        max_unit_price: range.max,
        net_quantity: perWeight ? null : info.quantity,
      };
    },
  };
}
