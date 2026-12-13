// Pure helpers of the stores and prices pages (P5.13): sort allow-lists, the sanity bound a price
// is checked against, and how a unit price is shown. No imports from the client, so unit tests run
// without the Supabase client.

export const STORE_SORTS = ['name', 'city', 'status', 'updated_at'] as const;
export const PRICE_SORTS = ['observed_on', 'price', 'unit_price', 'fetched_at'] as const;
export const REFERENCE_SORTS = ['ref_month', 'value', 'product_label'] as const;
export const STORE_STATUSES = ['active', 'closed', 'rejected'] as const;
export const PRICE_KINDS = ['regular', 'sale', 'member', 'unknown'] as const;

export type StoresTab = 'banners' | 'stores' | 'prices' | 'reference';
export const STORES_TABS: readonly { key: StoresTab; label: string }[] = [
  { key: 'banners', label: 'Banners' },
  { key: 'stores', label: 'Stores' },
  { key: 'prices', label: 'Prices' },
  { key: 'reference', label: 'Reference prices' },
];

export function parseTab(v: string | string[] | undefined): StoresTab {
  const t = Array.isArray(v) ? v[0] : v;
  return STORES_TABS.some((x) => x.key === t) ? (t as StoresTab) : 'banners';
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A uuid from a URL parameter, or null. */
export function idParam(v: string | string[] | undefined): string | null {
  const t = Array.isArray(v) ? v[0] : v;
  return t && UUID_RE.test(t) ? t : null;
}

export interface Bound {
  min: number;
  max: number;
  basis: string;
  /** The category the bound row belongs to (a product's own, or an ancestor's). */
  categoryId: string;
}

export interface BoundRow {
  category_id: string;
  unit_basis: string;
  min_unit_price: number | string;
  max_unit_price: number | string;
  basis: string;
}

/**
 * The bound for a category and unit basis: the category's own row, else the nearest ancestor's.
 * `parents` maps a category id to its parent id.
 */
export function findBound(
  categoryId: string | null,
  basis: string | null,
  bounds: readonly BoundRow[],
  parents: ReadonlyMap<string, string | null>,
): Bound | null {
  if (!categoryId || !basis) return null;
  const byKey = new Map(
    bounds.filter((b) => b.unit_basis === basis).map((b) => [b.category_id, b]),
  );
  const seen = new Set<string>();
  let cur: string | null = categoryId;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const b = byKey.get(cur);
    if (b) {
      return {
        min: Number(b.min_unit_price),
        max: Number(b.max_unit_price),
        basis: b.basis,
        categoryId: cur,
      };
    }
    cur = parents.get(cur) ?? null;
  }
  return null;
}

export type BoundVerdict = 'inside' | 'below' | 'above' | 'none';

export function boundVerdict(unitPrice: number | null, bound: Bound | null): BoundVerdict {
  if (unitPrice === null || !bound) return 'none';
  return unitPrice < bound.min ? 'below' : unitPrice > bound.max ? 'above' : 'inside';
}

const trim = (n: number) => (n >= 1 ? n.toFixed(2) : n.toPrecision(3));

/** `$0.0123 / g` style text for a unit price, or an en dash. */
export function formatUnitPrice(unit: number | null, basis: string | null): string {
  if (unit === null || !basis) return '–';
  return `$${trim(unit)} / ${basis}`;
}

export function formatBound(b: Bound | null): string {
  return b ? `${trim(b.min)} – ${trim(b.max)} (${b.basis})` : 'no bound';
}

const UNIT_WORDS: [RegExp, string][] = [
  [/\bkilograms?\b/g, 'kg'],
  [/\bgrams?\b/g, 'g'],
  [/\bmillilitres?\b/g, 'ml'],
  [/\blitres?\b/g, 'L'],
];

/**
 * A StatCan reference price on one line (P5.21): "$23.17 / kg" for "per kilogram", "$4.29 / 500 g"
 * for "500 grams", "$2.10 / unit". Unknown units pass through unchanged.
 */
export function formatRefValue(
  value: number | string | null | undefined,
  unit: string | null,
): string {
  const money = formatMoney(value);
  if (!unit || money === '–') return money;
  let u = unit.trim().replace(/^per\s+/i, '');
  for (const [re, short] of UNIT_WORDS) u = u.replace(re, short);
  return `${money} / ${u}`;
}

export function formatMoney(v: number | string | null | undefined): string {
  const n = Number(v);
  return v === null || v === undefined || !Number.isFinite(n) ? '–' : `$${n.toFixed(2)}`;
}

export interface BannerChoice {
  id: string;
  name: string;
}

/** The value for the banner edit RPC: a banner id, or null for "no banner". */
export function bannerValue(
  choice: string | null,
  banners: readonly BannerChoice[],
): string | null {
  return choice && banners.some((b) => b.id === choice) ? choice : null;
}
