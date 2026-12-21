// Pure helpers for the admin review queue list (P5.3): the shape of `admin_review_queue()`, the
// filter chips, the age of the oldest row and the route a subject opens. No Supabase import.
import { articlesHref } from './articleReviewLogic';

export type SubjectKind = 'brand' | 'company' | 'product' | 'story' | 'other';

export interface QueueSubject {
  kind: SubjectKind;
  id: string;
  name: string;
  slug: string | null;
  /** Products the subject covers (a company's = those of the brands it owns). */
  products: number;
  openRows: number;
  /** ISO time of the oldest open row. */
  oldest: string | null;
  /** Open rows by type key: an item_type, or `legacy_fact:<table>` for legacy facts. */
  types: Record<string, number>;
  reasons: { reason: string; n: number }[];
}

export interface QueuePage {
  total: number;
  openRows: number;
  /** Open rows per filter key, whatever the filter is. */
  byType: Record<string, number>;
  rows: QueueSubject[];
}

export interface QueueFilter {
  /** A key from QUEUE_TYPES, or from `legacyKey` for one legacy table; null = all. */
  type: string | null;
  search: string;
}

export const QUEUE_PAGE_SIZE = 25;

export const QUEUE_TYPES: { key: string; label: string }[] = [
  { key: 'brand', label: 'Brands with no owner' },
  { key: 'match_candidate', label: 'Candidates' },
  { key: 'brand_ownership', label: 'Brand owners' },
  { key: 'company_ownership', label: 'Parent companies' },
  { key: 'company_score', label: 'Scores' },
  { key: 'document_entity', label: 'Articles' },
  { key: 'legacy_fact', label: 'Legacy facts' },
];

const TYPE_LABELS: Record<string, string> = {
  brand: 'brand',
  match_candidate: 'candidate',
  brand_ownership: 'brand owner',
  company_ownership: 'parent company',
  company_score: 'score',
  document_entity: 'article',
  product: 'product',
  certification: 'certification',
  company_event: 'event',
  legacy_fact: 'legacy',
};

const TABLE_LABELS: Record<string, string> = {
  companies: 'companies',
  brands: 'brands',
  products: 'products',
  brand_ownership: 'brand owners',
  company_ownership: 'parent companies',
  company_scores: 'scores',
  company_events: 'events',
  product_features: 'features',
  transparency_steps: 'steps',
  certifications: 'certifications',
  stories: 'stories',
};

/** The legacy-fact table chips, with their counts, from the `by_type` object. */
export function legacyTables(
  byType: Record<string, number>,
): { key: string; label: string; n: number }[] {
  return Object.entries(byType)
    .filter(([k]) => k.startsWith('legacy_fact:'))
    .map(([k, n]) => {
      const table = k.slice('legacy_fact:'.length);
      return { key: k, label: TABLE_LABELS[table] ?? table, n };
    })
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
}

/** Splits a filter key into the RPC's `p_type` and `p_table` arguments. */
export function splitTypeKey(key: string | null): { type: string | null; table: string | null } {
  if (!key) return { type: null, table: null };
  const i = key.indexOf(':');
  return i < 0 ? { type: key, table: null } : { type: key.slice(0, i), table: key.slice(i + 1) };
}

/** "3 candidates", "1 legacy · brands" for one entry of a subject's `types`. */
export function typeCountLabel(key: string, n: number): string {
  const { type, table } = splitTypeKey(key);
  const base = TYPE_LABELS[type ?? ''] ?? type ?? key;
  const label = table ? `${base} · ${TABLE_LABELS[table] ?? table}` : base;
  return `${n} ${label}`;
}

/** Short age: "today", "1 day", "12 days", "3 months". */
export function ageLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (!Number.isFinite(days) || days < 1) return 'today';
  if (days === 1) return '1 day';
  if (days < 60) return `${days} days`;
  return `${Math.floor(days / 30)} months`;
}

/** The route a subject opens: P5.4 (brand), P5.6 (company), P5.7 (product) build the screens. */
export function subjectHref(kind: SubjectKind, id: string): string {
  return `/admin/review/${kind}/${encodeURIComponent(id)}`;
}

const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const KINDS: SubjectKind[] = ['brand', 'company', 'product', 'story'];

export function parseQueuePage(data: unknown): QueuePage {
  const d = obj(data);
  const rows = Array.isArray(d.rows) ? d.rows : [];
  return {
    total: num(d.total),
    openRows: num(d.open_rows),
    byType: Object.fromEntries(Object.entries(obj(d.by_type)).map(([k, v]) => [k, num(v)])),
    rows: rows.map((r): QueueSubject => {
      const o = obj(r);
      const kind = KINDS.find((k) => k === o.kind) ?? 'other';
      return {
        kind,
        id: String(o.id ?? ''),
        name: String(o.name ?? ''),
        slug: typeof o.slug === 'string' ? o.slug : null,
        products: num(o.products),
        openRows: num(o.open_rows),
        oldest: typeof o.oldest === 'string' ? o.oldest : null,
        types: Object.fromEntries(Object.entries(obj(o.types)).map(([k, v]) => [k, num(v)])),
        reasons: (Array.isArray(o.reasons) ? o.reasons : []).map((x) => ({
          reason: String(obj(x).reason ?? ''),
          n: num(obj(x).n),
        })),
      };
    }),
  };
}

/**
 * A company with an open score event opens the score screen, a company or brand whose only open rows are
 * article links the article list; every other subject its own review screen.
 */
export function queueRowHref(r: Pick<QueueSubject, 'kind' | 'id' | 'types'>): string {
  const types = Object.keys(r.types);
  if (
    (r.kind === 'company' || r.kind === 'brand') &&
    types.length === 1 &&
    types[0] === 'document_entity'
  )
    return articlesHref(r.kind, r.id);
  return r.kind === 'company' && (r.types.company_score ?? 0) > 0
    ? `/admin/review/score/${encodeURIComponent(r.id)}`
    : subjectHref(r.kind, r.id);
}
