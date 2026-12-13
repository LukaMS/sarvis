// The admin catalog browser's data (P5.10). Admins read the catalog tables directly (their RLS
// policies let an admin see every row, D-005); nothing here writes. Edits are in edit.ts (P5.11).
import { supabase } from '../supabase';
import {
  BRAND_SORTS,
  CATALOG_PAGE_SIZE,
  COMPANY_SORTS,
  PRODUCT_SORTS,
  likeTerm,
  parseAudit,
  parseEvidence,
  productTerm,
  safeSort,
  type AuditEntry,
  type EdgeEvidence,
  type ProvenanceInput,
  type Sort,
} from './catalogLogic';
import { toAdminError } from './reviewLogic';
import { OWNER_RELATIONS } from './brandReviewLogic';

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export interface SourceRef {
  id: string;
  key: string;
  name: string;
}

export async function fetchSourceRefs(): Promise<SourceRef[]> {
  const { data, error } = await supabase.from('sources').select('id, key, name').order('key');
  if (error) throw toAdminError(error);
  return data ?? [];
}

/** A yes / no filter: null leaves it off. */
export type Tri = 'yes' | 'no' | null;

export interface ListFilter {
  q: string;
  review: string | null;
  status: string | null;
  sourceId: string | null;
  sort: Sort;
}
export interface CompanyFilter extends ListFilter {
  hasParent: Tri;
}
export interface BrandFilter extends ListFilter {
  hasOwner: Tri;
  privateLabel: Tri;
}
export interface ProductFilter extends ListFilter {
  hasBrand: Tri;
  hasCategory: Tri;
  generic: Tri;
}

export interface Page<T> {
  rows: T[];
  total: number;
}

const range = (page: number) =>
  [page * CATALOG_PAGE_SIZE, (page + 1) * CATALOG_PAGE_SIZE - 1] as const;

/* eslint-disable @typescript-eslint/no-explicit-any -- the query builder's generics don't survive
   being passed through the shared filter helper; every column name below is a literal. */
function common(q: any, f: ListFilter, nameColumn: string): any {
  let out = q;
  if (f.review) out = out.eq('review_status', f.review);
  if (f.status) out = out.eq('status', f.status);
  if (f.sourceId) out = out.eq('source_id', f.sourceId);
  const term = likeTerm(f.q);
  if (term) out = out.or(`${nameColumn}.ilike.%${term}%,slug.ilike.%${term}%`);
  return out;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface CompanyListRow {
  id: string;
  slug: string;
  name: string;
  kind: string;
  country: string | null;
  reviewStatus: string;
  status: string;
  sourceKey: string;
  updatedAt: string;
}

export async function fetchCompanies(
  f: CompanyFilter,
  page: number,
): Promise<Page<CompanyListRow>> {
  const sort = safeSort(f.sort, COMPANY_SORTS, 'name');
  const edge = 'company_ownership!child_company_id';
  const select = `id, slug, name, kind, country, review_status, status, updated_at, sources!inner(key)${
    f.hasParent === 'yes' ? `, ${edge}!inner(id)` : f.hasParent === 'no' ? `, ${edge}(id)` : ''
  }`;
  let q = common(supabase.from('companies').select(select, { count: 'exact' }), f, 'name');
  if (f.hasParent) {
    q = q
      .is(`${'company_ownership'}.valid_to`, null)
      .neq('company_ownership.review_status', 'rejected');
    if (f.hasParent === 'no') q = q.is('company_ownership', null);
  }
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
      kind: String(r.kind),
      country: str(r.country),
      reviewStatus: String(r.review_status),
      status: String(r.status),
      sourceKey: String((r.sources as Row | null)?.key ?? ''),
      updatedAt: String(r.updated_at),
    })),
  };
}

export interface BrandListRow {
  id: string;
  slug: string;
  name: string;
  isPrivateLabel: boolean;
  reviewStatus: string;
  status: string;
  sourceKey: string;
  updatedAt: string;
}

export async function fetchBrands(f: BrandFilter, page: number): Promise<Page<BrandListRow>> {
  const sort = safeSort(f.sort, BRAND_SORTS, 'name');
  const select = `id, slug, name, is_private_label, review_status, status, updated_at, sources!inner(key)${
    f.hasOwner === 'yes'
      ? ', brand_ownership!inner(id)'
      : f.hasOwner === 'no'
        ? ', brand_ownership(id)'
        : ''
  }`;
  let q = common(supabase.from('brands').select(select, { count: 'exact' }), f, 'name');
  if (f.hasOwner) {
    // One meaning of "owner" (P5B.5): a current owner or private-label edge, not rejected or superseded.
    q = q
      .is('brand_ownership.valid_to', null)
      .in('brand_ownership.review_status', ['pending', 'approved'])
      .in('brand_ownership.relation', ['owner', 'private_label_of']);
    if (f.hasOwner === 'no') q = q.is('brand_ownership', null);
  }
  if (f.privateLabel) q = q.eq('is_private_label', f.privateLabel === 'yes');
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
      isPrivateLabel: r.is_private_label === true,
      reviewStatus: String(r.review_status),
      status: String(r.status),
      sourceKey: String((r.sources as Row | null)?.key ?? ''),
      updatedAt: String(r.updated_at),
    })),
  };
}

export interface ProductListRow {
  id: string;
  name: string;
  gtin: string | null;
  quantityText: string | null;
  brandName: string | null;
  categoryName: string | null;
  reviewStatus: string;
  status: string;
  sourceKey: string;
  updatedAt: string;
}

export async function fetchProducts(f: ProductFilter, page: number): Promise<Page<ProductListRow>> {
  const sort = safeSort(f.sort, PRODUCT_SORTS, 'name');
  let q = supabase
    .from('products')
    .select(
      'id, name, gtin, quantity_text, review_status, status, updated_at, brand_text, sources!inner(key), brands(name), categories(name)',
      { count: 'exact' },
    );
  if (f.review) q = q.eq('review_status', f.review);
  if (f.status) q = q.eq('status', f.status);
  if (f.sourceId) q = q.eq('source_id', f.sourceId);
  if (f.hasBrand) q = f.hasBrand === 'yes' ? q.not('brand_id', 'is', null) : q.is('brand_id', null);
  if (f.hasCategory)
    q = f.hasCategory === 'yes' ? q.not('category_id', 'is', null) : q.is('category_id', null);
  if (f.generic) q = q.eq('is_generic', f.generic === 'yes');
  // The existing search path: a barcode matches `gtin`, a name fragment matches `name_key`, whose
  // trigram index keeps this from scanning the table.
  const term = productTerm(f.q);
  if (term?.kind === 'gtin')
    q = q.or(`gtin.eq.${term.value},gtin.eq.${term.value.padStart(14, '0')}`);
  else if (term) q = q.ilike('name_key', `%${likeTerm(term.value)}%`);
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
      name: String(r.name),
      gtin: str(r.gtin),
      quantityText: str(r.quantity_text),
      brandName: str((r.brands as Row | null)?.name) ?? str(r.brand_text),
      categoryName: str((r.categories as Row | null)?.name),
      reviewStatus: String(r.review_status),
      status: String(r.status),
      sourceKey: String((r.sources as Row | null)?.key ?? ''),
      updatedAt: String(r.updated_at),
    })),
  };
}

/* ---- detail pages ------------------------------------------------------------------------- */

export interface EdgeView {
  id: string;
  table: 'brand_ownership' | 'company_ownership';
  relation: string;
  reviewStatus: string;
  validFrom: string | null;
  validTo: string | null;
  sharePct: number | null;
  confidence: number | null;
  /** The company or brand on the other end of the edge. */
  other: { kind: 'company' | 'brand'; id: string; name: string; slug: string } | null;
  provenance: ProvenanceInput;
  evidence: EdgeEvidence[];
}

export interface CatalogRow {
  /** The row as stored: every column, for the "every field" table. */
  fields: Row;
  provenance: ProvenanceInput;
  audit: AuditEntry[];
}

const SOURCE_EMBED = 'sources(key, name)';

function provenanceOf(r: Row, reviewerName: string | null = null): ProvenanceInput {
  const src = (r.sources as Row | null) ?? null;
  return {
    sourceKey: str(src?.key),
    sourceName: str(src?.name),
    sourceUrl: str(r.source_url),
    fetchedAt: str(r.fetched_at),
    method: str(r.method),
    methodVersion: str(r.method_version),
    runId: str(r.ingestion_run_id),
    rawObjectId: str(r.raw_object_id),
    decisionMethod: str(r.decision_method),
    reviewedAt: str(r.reviewed_at),
    reviewedBy: reviewerName ?? str(r.reviewed_by),
    lockedFields: Array.isArray(r.locked_fields) ? (r.locked_fields as string[]) : [],
  };
}

async function auditFor(table: string, id: string): Promise<AuditEntry[]> {
  const { data, error } = await supabase
    .from('audit_log')
    .select('id, at, action, actor_id, note, changes')
    .eq('table_name', table)
    .eq('row_id', id)
    .order('at', { ascending: false })
    .order('id', { ascending: false })
    .limit(50);
  if (error) throw toAdminError(error);
  return (data ?? []).map((r) => parseAudit(r as Row));
}

async function evidenceFor(
  column: 'brand_ownership_id' | 'company_ownership_id',
  ids: string[],
): Promise<Map<string, EdgeEvidence[]>> {
  const out = new Map<string, EdgeEvidence[]>();
  if (ids.length === 0) return out;
  const { data, error } = await supabase
    .from('edge_sources')
    .select(
      'id, brand_ownership_id, company_ownership_id, source_url, fetched_at, method, method_version, confidence',
    )
    .in(column, ids)
    .order('fetched_at', { ascending: false });
  if (error) throw toAdminError(error);
  for (const r of (data ?? []) as Row[]) {
    const key = String(r[column]);
    out.set(key, [...(out.get(key) ?? []), parseEvidence(r)]);
  }
  return out;
}

function companyEdge(r: Row, ev: Map<string, EdgeEvidence[]>, side: 'parent' | 'child'): EdgeView {
  const other = (side === 'parent' ? r.parent : r.child) as Row | null;
  return {
    id: String(r.id),
    table: 'company_ownership',
    relation: String(r.relation),
    reviewStatus: String(r.review_status),
    validFrom: str(r.valid_from),
    validTo: str(r.valid_to),
    sharePct: typeof r.share_pct === 'number' ? r.share_pct : null,
    confidence: typeof r.confidence === 'number' ? r.confidence : null,
    other: other
      ? {
          kind: 'company',
          id: String(other.id),
          name: String(other.name),
          slug: String(other.slug),
        }
      : null,
    provenance: { ...provenanceOf(r), lockedFields: [] },
    evidence: ev.get(String(r.id)) ?? [],
  };
}

export interface CompanyDetail extends CatalogRow {
  id: string;
  name: string;
  slug: string;
  parents: EdgeView[];
  subsidiaries: EdgeView[];
  brands: EdgeView[];
  ultimateParent: { id: string; name: string; slug: string; depth: number } | null;
  productCount: number;
}

export async function fetchCompanyDetail(id: string): Promise<CompanyDetail | null> {
  const [co, parents, children, brands, ultimate, audit] = await Promise.all([
    supabase.from('companies').select(`*, ${SOURCE_EMBED}`).eq('id', id).maybeSingle(),
    supabase
      .from('company_ownership')
      .select(`*, parent:companies!parent_company_id(id, name, slug), ${SOURCE_EMBED}`)
      .eq('child_company_id', id)
      .order('created_at'),
    supabase
      .from('company_ownership')
      .select(`*, child:companies!child_company_id(id, name, slug), ${SOURCE_EMBED}`)
      .eq('parent_company_id', id)
      .order('created_at')
      .limit(200),
    supabase
      .from('brand_ownership')
      .select(`*, brand:brands(id, name, slug), ${SOURCE_EMBED}`)
      .eq('company_id', id)
      .order('created_at')
      .limit(500),
    supabase
      .from('company_ultimate_parent')
      .select('ultimate_parent_id, ultimate_parent_name, ultimate_parent_slug, depth')
      .eq('company_id', id)
      .maybeSingle(),
    auditFor('companies', id),
  ]);
  for (const r of [co, parents, children, brands, ultimate])
    if (r.error) throw toAdminError(r.error);
  if (!co.data) return null;
  const row = co.data as unknown as Row;
  const pRows = (parents.data ?? []) as unknown as Row[];
  const cRows = (children.data ?? []) as unknown as Row[];
  const bRows = (brands.data ?? []) as unknown as Row[];
  const [pEv, cEv, bEv] = await Promise.all([
    evidenceFor(
      'company_ownership_id',
      pRows.map((r) => String(r.id)),
    ),
    evidenceFor(
      'company_ownership_id',
      cRows.map((r) => String(r.id)),
    ),
    evidenceFor(
      'brand_ownership_id',
      bRows.map((r) => String(r.id)),
    ),
  ]);
  const up = ultimate.data;
  return {
    id,
    name: String(row.name),
    slug: String(row.slug),
    fields: stripJoins(row),
    provenance: provenanceOf(row),
    audit,
    parents: pRows.map((r) => companyEdge(r, pEv, 'parent')),
    subsidiaries: cRows.map((r) => companyEdge(r, cEv, 'child')),
    brands: bRows.map((r) => brandEdge(r, bEv)),
    ultimateParent:
      up && up.ultimate_parent_id && up.ultimate_parent_id !== id
        ? {
            id: up.ultimate_parent_id,
            name: up.ultimate_parent_name ?? '',
            slug: up.ultimate_parent_slug ?? '',
            depth: up.depth ?? 0,
          }
        : null,
    // Only brands this company owns today (approved, current, owner or private label) and only
    // active products, the same count the brand review screen shows (P5B.5).
    productCount: await countProductsOfCompany(
      bRows
        .filter(
          (r) =>
            r.review_status === 'approved' &&
            r.valid_to == null &&
            (OWNER_RELATIONS as readonly string[]).includes(String(r.relation)),
        )
        .map((r) => String((r.brand as Row | null)?.id)),
    ),
  };
}

function brandEdge(r: Row, ev: Map<string, EdgeEvidence[]>): EdgeView {
  const b = r.brand as Row | null;
  const c = r.company as Row | null;
  const other = c ?? b;
  return {
    id: String(r.id),
    table: 'brand_ownership',
    relation: String(r.relation),
    reviewStatus: String(r.review_status),
    validFrom: str(r.valid_from),
    validTo: str(r.valid_to),
    sharePct: null,
    confidence: typeof r.confidence === 'number' ? r.confidence : null,
    other: other
      ? {
          kind: c ? 'company' : 'brand',
          id: String(other.id),
          name: String(other.name),
          slug: String(other.slug),
        }
      : null,
    provenance: { ...provenanceOf(r), lockedFields: [] },
    evidence: ev.get(String(r.id)) ?? [],
  };
}

async function countProductsOfCompany(brandIds: string[]): Promise<number> {
  const ids = brandIds.filter((b) => b && b !== 'undefined');
  if (ids.length === 0) return 0;
  const { count, error } = await supabase
    .from('products')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'active')
    .in('brand_id', ids.slice(0, 200));
  if (error) throw toAdminError(error);
  return count ?? 0;
}

/** The row without its joined objects, so the field table shows only stored columns. */
function stripJoins(row: Row): Row {
  return Object.fromEntries(
    Object.entries(row).filter(([, v]) => !(v && typeof v === 'object' && !Array.isArray(v))),
  );
}

export interface BrandDetail extends CatalogRow {
  id: string;
  name: string;
  slug: string;
  owners: EdgeView[];
  productCount: number;
  sampleProducts: { id: string; name: string; gtin: string | null; reviewStatus: string }[];
  mergedInto: { id: string; name: string } | null;
}

export async function fetchBrandDetail(id: string): Promise<BrandDetail | null> {
  const [br, owners, count, sample, audit] = await Promise.all([
    supabase.from('brands').select(`*, ${SOURCE_EMBED}`).eq('id', id).maybeSingle(),
    supabase
      .from('brand_ownership')
      .select(`*, company:companies(id, name, slug), ${SOURCE_EMBED}`)
      .eq('brand_id', id)
      .order('created_at'),
    supabase.from('products').select('id', { count: 'exact', head: true }).eq('brand_id', id),
    supabase
      .from('products')
      .select('id, name, gtin, review_status')
      .eq('brand_id', id)
      .order('name')
      .limit(25),
    auditFor('brands', id),
  ]);
  for (const r of [br, owners, count, sample]) if (r.error) throw toAdminError(r.error);
  if (!br.data) return null;
  const row = br.data as unknown as Row;
  const oRows = (owners.data ?? []) as unknown as Row[];
  const ev = await evidenceFor(
    'brand_ownership_id',
    oRows.map((r) => String(r.id)),
  );
  let mergedInto: BrandDetail['mergedInto'] = null;
  if (typeof row.merged_into_id === 'string') {
    const m = await supabase
      .from('brands')
      .select('id, name')
      .eq('id', row.merged_into_id)
      .maybeSingle();
    if (m.data) mergedInto = { id: m.data.id, name: m.data.name };
  }
  return {
    id,
    name: String(row.name),
    slug: String(row.slug),
    fields: stripJoins(row),
    provenance: provenanceOf(row),
    audit,
    owners: oRows.map((r) => brandEdge(r, ev)),
    productCount: count.count ?? 0,
    sampleProducts: (sample.data ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      gtin: p.gtin,
      reviewStatus: p.review_status,
    })),
    mergedInto,
  };
}

export interface ProductDetail extends CatalogRow {
  id: string;
  name: string;
  brand: { id: string; name: string; slug: string } | null;
  category: { id: string; name: string } | null;
  owner: { id: string; name: string; slug: string } | null;
  ultimateParent: { id: string; name: string; slug: string } | null;
  identifiers: { scheme: string; value: string; sourceUrl: string | null; method: string }[];
  sources: {
    sourceKey: string;
    externalId: string;
    sourceUrl: string | null;
    fetchedAt: string;
    method: string;
  }[];
  mergedInto: { id: string; name: string } | null;
}

export async function fetchProductDetail(id: string): Promise<ProductDetail | null> {
  const [pr, chain, idents, srcs, audit] = await Promise.all([
    supabase
      .from('products')
      .select(`*, ${SOURCE_EMBED}, brand:brands(id, name, slug), category:categories(id, name)`)
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('product_ownership_chain')
      .select(
        'owner_company_id, owner_company_name, owner_company_slug, ultimate_parent_id, ultimate_parent_name, ultimate_parent_slug',
      )
      .eq('product_id', id)
      .maybeSingle(),
    supabase
      .from('product_identifiers')
      .select('scheme, value, source_url, method, method_version')
      .eq('product_id', id)
      .order('scheme')
      .limit(100),
    supabase
      .from('product_sources')
      .select('external_id, source_url, fetched_at, method, method_version, sources(key)')
      .eq('product_id', id)
      .order('fetched_at', { ascending: false })
      .limit(50),
    auditFor('products', id),
  ]);
  for (const r of [pr, chain, idents, srcs]) if (r.error) throw toAdminError(r.error);
  if (!pr.data) return null;
  const row = pr.data as unknown as Row;
  const brand = row.brand as Row | null;
  const category = row.category as Row | null;
  const c = chain.data;
  let mergedInto: ProductDetail['mergedInto'] = null;
  if (typeof row.merged_into_id === 'string') {
    const m = await supabase
      .from('products')
      .select('id, name')
      .eq('id', row.merged_into_id)
      .maybeSingle();
    if (m.data) mergedInto = { id: m.data.id, name: m.data.name };
  }
  return {
    id,
    name: String(row.name),
    fields: stripJoins(row),
    provenance: provenanceOf(row),
    audit,
    brand: brand
      ? { id: String(brand.id), name: String(brand.name), slug: String(brand.slug) }
      : null,
    category: category ? { id: String(category.id), name: String(category.name) } : null,
    owner: c?.owner_company_id
      ? {
          id: c.owner_company_id,
          name: c.owner_company_name ?? '',
          slug: c.owner_company_slug ?? '',
        }
      : null,
    ultimateParent:
      c?.ultimate_parent_id && c.ultimate_parent_id !== c.owner_company_id
        ? {
            id: c.ultimate_parent_id,
            name: c.ultimate_parent_name ?? '',
            slug: c.ultimate_parent_slug ?? '',
          }
        : null,
    identifiers: (idents.data ?? []).map((i) => ({
      scheme: i.scheme,
      value: i.value,
      sourceUrl: i.source_url,
      method: `${i.method} ${i.method_version}`.trim(),
    })),
    sources: ((srcs.data ?? []) as unknown as Row[]).map((s) => ({
      sourceKey: String((s.sources as Row | null)?.key ?? ''),
      externalId: String(s.external_id),
      sourceUrl: str(s.source_url),
      fetchedAt: String(s.fetched_at),
      method: `${s.method} ${s.method_version}`.trim(),
    })),
    mergedInto,
  };
}
