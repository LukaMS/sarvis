// The stores and prices pages' data (P5.13, D-138). Admins read the catalog tables directly (RLS),
// so the lists are plain queries; the one write, a store's name or banner, is `admin_edit_store`.
import { supabase } from '../supabase';
import {
  CATALOG_PAGE_SIZE,
  likeTerm,
  parseAudit,
  safeSort,
  type AuditEntry,
  type ProvenanceInput,
  type Sort,
} from './catalogLogic';
import type { Page } from './catalog';
import { parseDecisionResult, toAdminError, type DecisionResult } from './reviewLogic';
import {
  PRICE_SORTS,
  REFERENCE_SORTS,
  STORE_SORTS,
  findBound,
  type Bound,
  type BoundRow,
} from './storesLogic';

export * from './storesLogic';

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const range = (page: number) =>
  [page * CATALOG_PAGE_SIZE, (page + 1) * CATALOG_PAGE_SIZE - 1] as const;

/* ---------------------------------------------------------------------------- banners */

export interface BannerRow {
  id: string;
  slug: string;
  name: string;
  website: string | null;
  operator: { id: string; name: string } | null;
  stores: number;
  sourceKey: string;
}

export async function fetchBanners(): Promise<BannerRow[]> {
  const { data, error } = await supabase
    .from('banners')
    .select('id, slug, name, website, operator:companies(id, name), stores(count), sources(key)')
    .order('name');
  if (error) throw toAdminError(error);
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name),
    website: str(r.website),
    operator: r.operator
      ? { id: String((r.operator as Row).id), name: String((r.operator as Row).name) }
      : null,
    stores: Number((r.stores as Row[] | null)?.[0]?.count ?? 0),
    sourceKey: String((r.sources as Row | null)?.key ?? ''),
  }));
}

export async function fetchBannerChoices(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase.from('banners').select('id, name').order('name');
  if (error) throw toAdminError(error);
  return data ?? [];
}

/* ---------------------------------------------------------------------------- stores */

export interface StoreFilter {
  q: string;
  /** A banner id, `none` for stores with no banner, or null for all. */
  banner: string | null;
  status: string | null;
  sourceId: string | null;
  sort: Sort;
}

export interface StoreListRow {
  id: string;
  slug: string;
  name: string;
  banner: { id: string; name: string } | null;
  city: string | null;
  province: string | null;
  status: string;
  sourceKey: string;
  updatedAt: string;
}

export async function fetchStores(f: StoreFilter, page: number): Promise<Page<StoreListRow>> {
  const sort = safeSort(f.sort, STORE_SORTS, 'name');
  let q = supabase
    .from('stores')
    .select(
      'id, slug, name, city, province, status, updated_at, banner:banners(id, name), sources!inner(key)',
      {
        count: 'exact',
      },
    );
  if (f.status) q = q.eq('status', f.status);
  if (f.sourceId) q = q.eq('source_id', f.sourceId);
  if (f.banner === 'none') q = q.is('banner_id', null);
  else if (f.banner) q = q.eq('banner_id', f.banner);
  const term = likeTerm(f.q);
  if (term) q = q.or(`name.ilike.%${term}%,slug.ilike.%${term}%,city.ilike.%${term}%`);
  const [from, to] = range(page);
  const { data, error, count } = await q
    .order(sort.key, { ascending: sort.dir === 'asc' })
    .order('id')
    .range(from, to);
  if (error) throw toAdminError(error);
  return {
    total: count ?? 0,
    rows: ((data ?? []) as unknown as Row[]).map((r) => ({
      id: String(r.id),
      slug: String(r.slug),
      name: String(r.name),
      banner: r.banner
        ? { id: String((r.banner as Row).id), name: String((r.banner as Row).name) }
        : null,
      city: str(r.city),
      province: str(r.province),
      status: String(r.status),
      sourceKey: String((r.sources as Row | null)?.key ?? ''),
      updatedAt: String(r.updated_at),
    })),
  };
}

export interface StoreDetail {
  id: string;
  name: string;
  slug: string;
  fields: Row;
  banner: { id: string; name: string } | null;
  provenance: ProvenanceInput;
  audit: AuditEntry[];
  priceCount: number;
}

export async function fetchStoreDetail(id: string): Promise<StoreDetail | null> {
  const [st, count, audit] = await Promise.all([
    supabase
      .from('stores')
      .select('*, banner:banners(id, name), sources(key, name)')
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('price_observations')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', id),
    supabase
      .from('audit_log')
      .select('id, at, action, actor_id, note, changes')
      .eq('table_name', 'stores')
      .eq('row_id', id)
      .order('at', { ascending: false })
      .order('id', { ascending: false })
      .limit(50),
  ]);
  for (const r of [st, count, audit]) if (r.error) throw toAdminError(r.error);
  if (!st.data) return null;
  const row = st.data as unknown as Row;
  const src = (row.sources as Row | null) ?? null;
  const { banner, sources: _s, ...fields } = row;
  return {
    id,
    name: String(row.name),
    slug: String(row.slug),
    fields,
    banner: banner ? { id: String((banner as Row).id), name: String((banner as Row).name) } : null,
    provenance: {
      sourceKey: str(src?.key),
      sourceName: str(src?.name),
      sourceUrl: str(row.source_url),
      fetchedAt: str(row.fetched_at),
      method: str(row.method),
      methodVersion: str(row.method_version),
      runId: str(row.ingestion_run_id),
      rawObjectId: str(row.raw_object_id),
      decisionMethod: null,
      reviewedAt: null,
      reviewedBy: null,
      lockedFields: Array.isArray(row.locked_fields) ? (row.locked_fields as string[]) : [],
    },
    audit: (audit.data ?? []).map((r) => parseAudit(r as Row)),
    priceCount: count.count ?? 0,
  };
}

export async function editStore(input: {
  id: string;
  field: 'name' | 'banner_id';
  value: string | null;
  sourceUrl?: string;
  note?: string;
}): Promise<DecisionResult> {
  const { data, error } = await supabase.rpc('admin_edit_store', {
    p_id: input.id,
    p_field: input.field,
    p_value: input.value,
    p_source_url: input.sourceUrl?.trim() || undefined,
    p_note: input.note?.trim() || undefined,
  });
  if (error) throw toAdminError(error);
  return parseDecisionResult(data);
}

export async function unlockStoreField(
  id: string,
  field: 'name' | 'banner_id',
  note?: string,
): Promise<DecisionResult> {
  const { data, error } = await supabase.rpc('admin_unlock_store_field', {
    p_id: id,
    p_field: field,
    p_note: note?.trim() || undefined,
  });
  if (error) throw toAdminError(error);
  return parseDecisionResult(data);
}

/* ---------------------------------------------------------------------------- prices */

export interface PriceFilter {
  storeId: string | null;
  productId: string | null;
  sourceId: string | null;
  kind: string | null;
  sort: Sort;
}

export interface PriceRow {
  id: number;
  observedOn: string;
  lastConfirmedOn: string | null;
  price: number;
  kind: string;
  unitPrice: number | null;
  unitBasis: string | null;
  store: { id: string; name: string } | null;
  product: { id: string; name: string; categoryId: string | null } | null;
  sourceKey: string;
  sourceUrl: string | null;
  fetchedAt: string;
  method: string;
  methodVersion: string;
  bound: Bound | null;
}

/** category id → parent id, the whole tree (a few hundred rows), for walking up to a bound. */
async function categoryParents(): Promise<Map<string, string | null>> {
  const { data, error } = await supabase.from('categories').select('id, parent_id');
  if (error) throw toAdminError(error);
  return new Map((data ?? []).map((c) => [c.id, c.parent_id]));
}

export async function fetchPrices(f: PriceFilter, page: number): Promise<Page<PriceRow>> {
  const sort = safeSort(f.sort, PRICE_SORTS, 'observed_on');
  let q = supabase
    .from('price_observations_with_source_url')
    .select(
      'id, observed_on, last_confirmed_on, price, price_kind, unit_price, unit_basis, fetched_at, method, method_version, resolved_source_url, store:stores(id, name), product:products(id, name, category_id), sources(key)',
      { count: 'exact' },
    );
  if (f.storeId) q = q.eq('store_id', f.storeId);
  if (f.productId) q = q.eq('product_id', f.productId);
  if (f.sourceId) q = q.eq('source_id', f.sourceId);
  if (f.kind) q = q.eq('price_kind', f.kind);
  const [from, to] = range(page);
  const { data, error, count } = await q
    .order(sort.key, { ascending: sort.dir === 'asc', nullsFirst: false })
    .order('id', { ascending: false })
    .range(from, to);
  if (error) throw toAdminError(error);
  const rows = (data ?? []) as unknown as Row[];
  const categoryIds = [
    ...new Set(
      rows.map((r) => str((r.product as Row | null)?.category_id)).filter((x): x is string => !!x),
    ),
  ];
  let bounds: BoundRow[] = [];
  let parents = new Map<string, string | null>();
  if (categoryIds.length > 0) {
    parents = await categoryParents();
    // A bound can sit on an ancestor, so fetch the rows of the categories and all their ancestors.
    const wanted = new Set<string>();
    for (const c of categoryIds) {
      let cur: string | null = c;
      while (cur && !wanted.has(cur)) {
        wanted.add(cur);
        cur = parents.get(cur) ?? null;
      }
    }
    const b = await supabase
      .from('price_sanity_bounds')
      .select('category_id, unit_basis, min_unit_price, max_unit_price, basis')
      .in('category_id', [...wanted]);
    if (b.error) throw toAdminError(b.error);
    bounds = b.data ?? [];
  }
  return {
    total: count ?? 0,
    rows: rows.map((r) => {
      const product = r.product as Row | null;
      const store = r.store as Row | null;
      const basis = str(r.unit_basis);
      return {
        id: Number(r.id),
        observedOn: String(r.observed_on),
        lastConfirmedOn: str(r.last_confirmed_on),
        price: Number(r.price),
        kind: String(r.price_kind),
        unitPrice: num(r.unit_price),
        unitBasis: basis,
        store: store ? { id: String(store.id), name: String(store.name) } : null,
        product: product
          ? {
              id: String(product.id),
              name: String(product.name),
              categoryId: str(product.category_id),
            }
          : null,
        sourceKey: String((r.sources as Row | null)?.key ?? ''),
        sourceUrl: str(r.resolved_source_url),
        fetchedAt: String(r.fetched_at),
        method: String(r.method),
        methodVersion: String(r.method_version),
        bound: findBound(str(product?.category_id), basis, bounds, parents),
      };
    }),
  };
}

/* ---------------------------------------------------------------------------- reference prices */

export interface ReferenceFilter {
  q: string;
  geography: string | null;
  sort: Sort;
}

export interface ReferenceRow {
  id: number;
  vectorId: string;
  label: string;
  unit: string | null;
  geography: string;
  month: string;
  value: number;
  category: { id: string; name: string } | null;
  sourceUrl: string | null;
  fetchedAt: string;
}

export async function fetchReferencePrices(
  f: ReferenceFilter,
  page: number,
): Promise<Page<ReferenceRow>> {
  const sort = safeSort(f.sort, REFERENCE_SORTS, 'ref_month');
  let q = supabase
    .from('reference_prices')
    .select(
      'id, vector_id, product_label, unit, geography, ref_month, value, source_url, fetched_at, category:categories(id, name)',
      { count: 'exact' },
    );
  if (f.geography) q = q.eq('geography', f.geography);
  const term = likeTerm(f.q);
  if (term) q = q.ilike('product_label', `%${term}%`);
  const [from, to] = range(page);
  const { data, error, count } = await q
    .order(sort.key, { ascending: sort.dir === 'asc' })
    .order('id')
    .range(from, to);
  if (error) throw toAdminError(error);
  return {
    total: count ?? 0,
    rows: ((data ?? []) as unknown as Row[]).map((r) => ({
      id: Number(r.id),
      vectorId: String(r.vector_id),
      label: String(r.product_label),
      unit: str(r.unit),
      geography: String(r.geography),
      month: String(r.ref_month),
      value: Number(r.value),
      category: r.category
        ? { id: String((r.category as Row).id), name: String((r.category as Row).name) }
        : null,
      sourceUrl: str(r.source_url),
      fetchedAt: String(r.fetched_at),
    })),
  };
}

export async function fetchGeographies(): Promise<string[]> {
  const { data, error } = await supabase.from('reference_prices').select('geography').limit(1000);
  if (error) throw toAdminError(error);
  return [...new Set((data ?? []).map((r) => r.geography))].sort();
}
