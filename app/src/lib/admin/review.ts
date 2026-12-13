// The admin review RPCs (P5.2, D-125). Every write the review screens make goes through one of
// these: the server checks the caller is an admin, records them as the decider, resolves the
// item's queue rows and writes one audit_log row, in one transaction. A call that would change
// nothing resolves with `changed: false`. Failures reject with an AdminError (see reviewLogic).
import { supabase } from '../supabase';
import {
  type BrandRelation,
  type DecisionResult,
  type Decision,
  type EdgeTable,
  type EntityTable,
  type ParentRelation,
  type QueueResolution,
  isCitationUrl,
  parseDecisionResult,
  toAdminError,
} from './reviewLogic';

export * from './reviewLogic';

async function decide(
  call: PromiseLike<{ data: unknown; error: unknown }>,
): Promise<DecisionResult> {
  const { data, error } = await call;
  if (error) throw toAdminError(error);
  return parseDecisionResult(data);
}

const citationError = () =>
  toAdminError({ code: '22023', message: 'A citation URL (http or https) is required.' });

/** Approve or reject a company, brand or product. */
export function reviewEntity(table: EntityTable, id: string, decision: Decision, note?: string) {
  return decide(
    supabase.rpc('admin_review_entity', {
      p_table: table,
      p_id: id,
      p_decision: decision,
      p_note: note,
    }),
  );
}

/** Approve or reject a pending brand or parent ownership edge. */
export function reviewEdge(table: EdgeTable, id: string, decision: Decision, note?: string) {
  return decide(
    supabase.rpc('admin_review_edge', {
      p_table: table,
      p_id: id,
      p_decision: decision,
      p_note: note,
    }),
  );
}

/** Accept a brand → company candidate: creates or approves the owner edge. */
export function acceptBrandCandidate(candidateId: number, note?: string) {
  return decide(
    supabase.rpc('admin_accept_brand_candidate', { p_candidate_id: candidateId, p_note: note }),
  );
}

/** Reject a candidate. A queued brand candidate puts its ownerless brand back in the queue. */
export function rejectCandidate(candidateId: number, note?: string) {
  return decide(
    supabase.rpc('admin_reject_candidate', { p_candidate_id: candidateId, p_note: note }),
  );
}

/** Add a brand owner by hand, with a citation (manual source). */
export async function addBrandOwner(input: {
  brandId: string;
  companyId: string;
  sourceUrl: string;
  relation?: BrandRelation;
  validFrom?: string;
  note?: string;
}) {
  if (!isCitationUrl(input.sourceUrl)) throw citationError();
  return decide(
    supabase.rpc('admin_add_brand_owner', {
      p_brand_id: input.brandId,
      p_company_id: input.companyId,
      p_source_url: input.sourceUrl,
      p_relation: input.relation,
      p_valid_from: input.validFrom,
      p_note: input.note,
    }),
  );
}

/** Add a parent company by hand, with a citation (manual source). */
export async function addCompanyParent(input: {
  childId: string;
  parentId: string;
  sourceUrl: string;
  relation?: ParentRelation;
  sharePct?: number;
  validFrom?: string;
  note?: string;
}) {
  if (!isCitationUrl(input.sourceUrl)) throw citationError();
  return decide(
    supabase.rpc('admin_add_company_parent', {
      p_child_id: input.childId,
      p_parent_id: input.parentId,
      p_source_url: input.sourceUrl,
      p_relation: input.relation,
      p_share_pct: input.sharePct,
      p_valid_from: input.validFrom,
      p_note: input.note,
    }),
  );
}

/** Close an approved edge as wrong: it becomes rejected (kept, never deleted). */
export function closeEdge(table: EdgeTable, id: string, opts: { note?: string } = {}) {
  return decide(supabase.rpc('admin_close_edge', { p_table: table, p_id: id, p_note: opts.note }));
}

/**
 * The ownership ended on `validTo` (YYYY-MM-DD), with the page that says so (P5B.18). The edge stays
 * approved as history, so its company isn't blocked as a future candidate; a brand left with no
 * owner goes back to the queue.
 */
export function endEdge(
  table: EdgeTable,
  id: string,
  input: { validTo: string; sourceUrl: string; note?: string },
) {
  if (!isCitationUrl(input.sourceUrl)) throw citationError();
  return decide(
    supabase.rpc('admin_end_edge', {
      p_table: table,
      p_id: id,
      p_valid_to: input.validTo,
      p_source_url: input.sourceUrl,
      p_note: input.note,
    }),
  );
}

/** Mark one queue row done or dismissed, with a note (e.g. "no owner findable"). */
export function resolveQueueRow(queueId: number, status: QueueResolution, note: string) {
  return decide(
    supabase.rpc('admin_resolve_queue_row', {
      p_queue_id: queueId,
      p_status: status,
      p_note: note,
    }),
  );
}

/**
 * One brand for the review screen: the row, its active product count, owner edges (with company,
 * source and edge_sources), brand → company candidates and the open queue rows about any of them.
 * Rows are the tables' own columns (snake_case), as the screens show provenance verbatim.
 */
export interface BrandReview {
  brand: Record<string, unknown> & { id: string; slug: string; name: string; source_key: string };
  product_count: number;
  owner_edges: (Record<string, unknown> & { id: string; company: Record<string, unknown> })[];
  candidates: (Record<string, unknown> & { id: number; company: Record<string, unknown> })[];
  queue: (Record<string, unknown> & { id: number; item_type: string; reason: string | null })[];
}

/** One company for the review screen; same conventions as BrandReview. */
export interface CompanyReview {
  company: Record<string, unknown> & { id: string; slug: string; name: string; source_key: string };
  brand_count: number;
  product_count: number;
  ultimate_parent: Record<string, unknown> | null;
  brand_edges: (Record<string, unknown> & { id: string; brand: Record<string, unknown> })[];
  parent_edges: (Record<string, unknown> & { id: string; parent: Record<string, unknown> })[];
  child_edges: (Record<string, unknown> & { id: string; child: Record<string, unknown> })[];
  candidates: (Record<string, unknown> & { id: number; brand: Record<string, unknown> })[];
  queue: (Record<string, unknown> & { id: number; item_type: string; reason: string | null })[];
}

export async function getBrandReview(brandId: string): Promise<BrandReview> {
  const { data, error } = await supabase.rpc('admin_brand_review', { p_brand_id: brandId });
  if (error) throw toAdminError(error);
  return data as unknown as BrandReview;
}

export async function getCompanyReview(companyId: string): Promise<CompanyReview> {
  const { data, error } = await supabase.rpc('admin_company_review', { p_company_id: companyId });
  if (error) throw toAdminError(error);
  return data as unknown as CompanyReview;
}

/** Approve or dismiss one legacy company score, certification or event, with a note. */
export function reviewLegacyFact(
  table:
    | 'company_scores'
    | 'certifications'
    | 'company_events'
    | 'product_features'
    | 'transparency_steps',
  id: string,
  decision: 'approve' | 'dismiss',
  note: string,
) {
  return decide(
    supabase.rpc('admin_review_legacy_fact', {
      p_table: table,
      p_id: id,
      p_decision: decision,
      p_note: note,
    }),
  );
}

/** Dismiss every pending legacy score of one company as "re-scored in Phase 7" (null: all). */
export function dismissLegacyScores(companyId: string | null, note: string) {
  return decide(
    // SQL arguments accept null; the generated types can't say so (P5B.3).
    supabase.rpc('admin_dismiss_legacy_scores', {
      p_company_id: companyId as string,
      p_note: note,
    }),
  );
}

export async function getCompanyFacts(companyId: string) {
  const { data, error } = await supabase.rpc('admin_company_facts', { p_company_id: companyId });
  if (error) throw toAdminError(error);
  const d = (data ?? {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    scores: list(d.scores),
    certifications: list(d.certifications),
    events: list(d.events),
  };
}

/** One product for the review screen: the row, its facts and the open queue rows (P5.7). */
export interface ProductReview {
  product: Record<string, unknown> & { id: string; name: string; source_key: string };
  features: Record<string, unknown>[];
  steps: Record<string, unknown>[];
  queue: (Record<string, unknown> & { id: number; item_type: string; reason: string | null })[];
}

export async function getProductReview(productId: string): Promise<ProductReview> {
  const { data, error } = await supabase.rpc('admin_product_review', { p_product_id: productId });
  if (error) throw toAdminError(error);
  const d = (data ?? {}) as unknown as ProductReview;
  return {
    ...d,
    features: d.features ?? [],
    steps: d.steps ?? [],
    queue: d.queue ?? [],
  };
}
