// Pure helpers for the brand review screen (P5.4): what each owner edge and candidate allows, the
// plain-language summary of a decision's result, and the next/previous subject. No Supabase import.
import type { BrandReview } from './review';
import type { DecisionResult } from './reviewLogic';

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/**
 * Why users can't see a company in an owner chain, or null when they can. Mirrors the SQL rule
 * private.company_shown (P5B.1, D-144): approved, and not rejected or merged away.
 */
export function companyHiddenAs(
  reviewStatus: string | null | undefined,
  status: string | null | undefined,
): string | null {
  if (status === 'merged' || status === 'rejected') return status;
  if (reviewStatus !== 'approved') return reviewStatus || 'pending';
  return null;
}

export interface EdgeView {
  id: string;
  companyId: string;
  companyName: string;
  companySlug: string;
  /** Why users can't see the company (pending, rejected, merged), or null. */
  companyHidden: string | null;
  relation: string;
  reviewStatus: string;
  /** No end date: the edge users would see (once approved). */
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

/** The relations that make a company a brand's owner (what get_product counts): not licensee etc. */
export const OWNER_RELATIONS = ['owner', 'private_label_of'] as const;

/** True when an edge is a current, approved ownership of the brand (the one meaning of "has an owner"). */
export function isCurrentOwner(
  e: Pick<EdgeView, 'relation' | 'reviewStatus' | 'current'>,
): boolean {
  return (
    e.current &&
    e.reviewStatus === 'approved' &&
    (OWNER_RELATIONS as readonly string[]).includes(e.relation)
  );
}

export function edgeViews(review: BrandReview): EdgeView[] {
  return review.owner_edges.map((e) => {
    const reviewStatus = str(e.review_status) ?? 'pending';
    const current = e.valid_to == null;
    const company = e.company as Row;
    const sources = Array.isArray(e.sources) ? (e.sources as Row[]) : [];
    return {
      id: e.id,
      companyId: str(company.id) ?? '',
      companyName: str(company.name) ?? '?',
      companySlug: str(company.slug) ?? '',
      companyHidden: companyHiddenAs(str(company.review_status), str(company.status)),
      relation: str(e.relation) ?? 'owner',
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

export interface CandidateView {
  id: number;
  companyName: string;
  companySlug: string;
  companyReview: string;
  score: number;
  method: string;
  tiers: string | null;
  reason: string | null;
  status: string;
  decidable: boolean;
}

export function candidateViews(review: BrandReview): CandidateView[] {
  return review.candidates.map((c) => {
    const company = c.company as Row;
    const features = (c.features ?? {}) as Row;
    const status = str(c.status) ?? 'pending';
    return {
      id: c.id,
      companyName: str(company.name) ?? '?',
      companySlug: str(company.slug) ?? '',
      companyReview: str(company.review_status) ?? '',
      score: Number(c.score) || 0,
      method: str(c.match_method) ?? '',
      tiers: str(features.tiers) ?? str(features.tier),
      reason: str(c.reason),
      status,
      decidable: status === 'pending',
    };
  });
}

/** The open queue row that says the brand has no owner, if any: "no owner findable" closes it. */
export function brandQueueRow(review: BrandReview): { id: number; reason: string | null } | null {
  // A 'legacy_fact' row on a brand asks for a legacy review, not for an owner: dismissing it as "no
  // owner findable" would close the wrong row (P5B.5).
  const row = review.queue.find((q) => q.item_table === 'brands' && q.item_type === 'brand');
  return row ? { id: row.id, reason: row.reason } : null;
}

/** One line for the toast after a decision: what the RPC changed. */
export function describeResult(r: DecisionResult, what: string): string {
  if (!r.changed) return `${what}: nothing to change, it was already decided.`;
  const parts: string[] = [what];
  if (r.resolvedQueueIds.length) parts.push(`${r.resolvedQueueIds.length} queue row(s) resolved`);
  if (r.supersededCandidateIds.length)
    parts.push(`${r.supersededCandidateIds.length} other candidate(s) superseded`);
  if (r.requeuedQueueId != null) parts.push('the brand is back in the queue');
  if (r.auditId != null) parts.push(`audit #${r.auditId}`);
  return parts.join('; ');
}

/** The ids on both sides of `id` in a list of subject ids; null at the ends or when absent. */
export function neighbours(
  ids: string[],
  id: string,
): { previous: string | null; next: string | null } {
  const i = ids.indexOf(id);
  if (i < 0) return { previous: null, next: null };
  return { previous: ids[i - 1] ?? null, next: ids[i + 1] ?? null };
}
