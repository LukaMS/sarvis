// Pure helpers for the company review screen (P5.6): parent edges, owned brands, the legacy facts
// and what each allows. No Supabase import.
import { companyHiddenAs } from './brandReviewLogic';
import type { CompanyReview } from './review';

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export interface ParentEdgeView {
  id: string;
  parentId: string;
  parentName: string;
  parentSlug: string;
  /** Why users can't see the parent (pending, rejected, merged), or null. */
  parentHidden: string | null;
  relation: string;
  sharePct: number | null;
  reviewStatus: string;
  current: boolean;
  sourceKey: string;
  sourceUrl: string | null;
  method: string;
  sources: { url: string | null; key: string }[];
  /** The edge's start and end dates (YYYY-MM-DD), when known. */
  validFrom: string | null;
  validTo: string | null;
  actions: ('approve' | 'reject' | 'end' | 'close')[];
}

export function parentEdgeViews(review: CompanyReview): ParentEdgeView[] {
  return review.parent_edges.map((e) => {
    const reviewStatus = str(e.review_status) ?? 'pending';
    const current = e.valid_to == null;
    const parent = e.parent as Row;
    const sources = Array.isArray(e.sources) ? (e.sources as Row[]) : [];
    return {
      id: e.id,
      parentId: str(parent.id) ?? '',
      parentName: str(parent.name) ?? '?',
      parentSlug: str(parent.slug) ?? '',
      parentHidden: companyHiddenAs(str(parent.review_status), str(parent.status)),
      relation: str(e.relation) ?? 'subsidiary',
      sharePct: e.share_pct == null ? null : Number(e.share_pct),
      reviewStatus,
      current,
      sourceKey: str(e.source_key) ?? '',
      sourceUrl: str(e.source_url),
      method: str(e.method) ?? '',
      sources: sources.map((s) => ({ url: str(s.source_url), key: str(s.source_key) ?? '' })),
      validFrom: str(e.valid_from),
      validTo: str(e.valid_to),
      actions:
        reviewStatus === 'pending'
          ? ['approve', 'reject']
          : reviewStatus === 'approved' && current
            ? ['end', 'close']
            : [],
    };
  });
}

/** True when a parent edge that controls the company is already approved and current. */
export function hasCurrentParent(views: ParentEdgeView[]): boolean {
  return views.some(
    (e) =>
      e.current &&
      e.reviewStatus === 'approved' &&
      ['subsidiary', 'majority_stake', 'division'].includes(e.relation),
  );
}

/** "Company → Parent → Top parent", from the ultimate-parent view; null when it has no parent. */
export function parentChain(review: CompanyReview): string | null {
  const u = review.ultimate_parent;
  if (!u) return null;
  const top = str(u.ultimate_parent_name);
  if (!top || u.ultimate_parent_id === review.company.id) return null;
  return `${review.company.name} → … → ${top} (${Number(u.depth) || 0} step${Number(u.depth) === 1 ? '' : 's'})`;
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString('en-CA')} ${n === 1 ? one : many}`;

/**
 * What users lose when the company is rejected (P5B.1): its approved edges stay, but a hidden
 * company ends every chain, so the brands it owns show no owner and its subsidiaries' chains stop
 * below it.
 */
export function rejectCompanyEffects(review: CompanyReview): string[] {
  const brands = Number(review.brand_count) || 0;
  const subsidiaries = review.child_edges.filter(
    (e) =>
      e.review_status === 'approved' &&
      e.valid_to == null &&
      ['subsidiary', 'majority_stake', 'division'].includes(String(e.relation)),
  ).length;
  const lines = ['Users will not see this company.'];
  lines.push(
    brands > 0
      ? `${plural(brands, 'brand loses its', 'brands lose their')} visible owner. The ownership edges stay approved.`
      : 'It owns no brands, so no brand loses its owner.',
  );
  if (subsidiaries > 0)
    lines.push(
      `The chains of ${plural(subsidiaries, 'subsidiary', 'subsidiaries')} stop below this company.`,
    );
  return lines;
}

export interface BrandEdgeView {
  id: string;
  brandId: string;
  brandName: string;
  relation: string;
  reviewStatus: string;
  current: boolean;
  products: number;
}

export function brandEdgeViews(review: CompanyReview): BrandEdgeView[] {
  return review.brand_edges.map((e) => {
    const brand = e.brand as Row;
    return {
      id: e.id,
      brandId: str(brand.id) ?? '',
      brandName: str(brand.name) ?? '?',
      relation: str(e.relation) ?? 'owner',
      reviewStatus: str(e.review_status) ?? 'pending',
      current: e.valid_to == null,
      products: Number(brand.product_count) || 0,
    };
  });
}

// ---- Legacy facts --------------------------------------------------------------------------

export type FactTable = 'company_scores' | 'certifications' | 'company_events';

export interface CompanyFacts {
  scores: Row[];
  certifications: Row[];
  events: Row[];
}

export interface FactView {
  id: string;
  table: FactTable;
  title: string;
  detail: string | null;
  note: string | null;
  reviewStatus: string;
  sourceKey: string;
  method: string;
  queueId: number | null;
  /** Why approving is not offered, or null when it is. */
  approveBlocked: string | null;
  canDecide: boolean;
}

const BLOCK_SCORE = 'A legacy score has no rubric, confidence or citation. Phase 7 re-scores it.';
const BLOCK_CERT = 'No citing page, so it can’t be approved.';

function base(r: Row, table: FactTable) {
  return {
    id: String(r.id),
    table,
    reviewStatus: str(r.review_status) ?? 'pending',
    sourceKey: str(r.source_key) ?? '',
    method: str(r.method) ?? '',
    queueId: r.queue_id == null ? null : Number(r.queue_id),
  };
}

const CATEGORY: Record<string, string> = {
  environment: 'Environment',
  labour: 'Labour',
  animal_welfare: 'Animal welfare',
  politics_tax: 'Politics & tax',
  human_rights: 'Human rights',
  overall: 'Overall',
};

export function scoreViews(facts: CompanyFacts): FactView[] {
  return facts.scores.map((r) => {
    const b = base(r, 'company_scores');
    const value = [r.rating, r.score != null ? `${r.score}/100` : null, r.grade]
      .filter((x) => x != null && x !== '')
      .join(' · ');
    return {
      ...b,
      title: `${CATEGORY[String(r.category)] ?? String(r.category)}: ${value || 'no value'}`,
      detail: str(r.rationale),
      note: null,
      approveBlocked: BLOCK_SCORE,
      canDecide: b.reviewStatus === 'pending',
    };
  });
}

export function certificationViews(facts: CompanyFacts): FactView[] {
  return facts.certifications.map((r) => {
    const b = base(r, 'certifications');
    const scheme = r.scheme === 'other' ? (str(r.scheme_name) ?? 'other') : String(r.scheme);
    const doc = str(r.document_url);
    return {
      ...b,
      title: `${scheme} · ${String(r.status ?? 'certified')}${r.score != null ? ` · score ${r.score}` : ''}`,
      detail: doc ? `Cited: ${doc}` : (str(r.source_url) ?? null),
      note: null,
      approveBlocked: doc ? null : BLOCK_CERT,
      canDecide: b.reviewStatus === 'pending',
    };
  });
}

export function eventViews(facts: CompanyFacts): FactView[] {
  return facts.events.map((r) => {
    const b = base(r, 'company_events');
    const when = str(r.event_date) ?? str(r.date_text);
    return {
      ...b,
      title: `${String(r.kind)}: ${String(r.title)}${when ? ` (${when})` : ''}`,
      detail: str(r.description),
      note: str(r.severity) ? `severity ${String(r.severity)}` : null,
      approveBlocked: null,
      canDecide: b.reviewStatus === 'pending',
    };
  });
}

/** Pending legacy scores: what the bulk "re-scored in Phase 7" dismissal would take. */
export function pendingLegacyScores(facts: CompanyFacts): number {
  return facts.scores.filter((r) => r.review_status === 'pending' && r.method === 'legacy-import')
    .length;
}

export const SCORE_DISMISS_NOTE = 'Legacy score: re-scored in Phase 7';
