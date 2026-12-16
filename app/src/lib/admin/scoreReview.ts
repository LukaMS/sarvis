// The score review RPCs (P7.10) and the coverage read (P7.11). Decisions go through the audited RPCs;
// each resolves with `changed: false` when it would change nothing, and failures reject with an AdminError.
import { supabase } from '../supabase';
import { parseDecisionResult, toAdminError, type DecisionResult } from './reviewLogic';
import { parseScoreReview, type Coverage, type ScoreReview } from './scoreReviewLogic';

export * from './scoreReviewLogic';

async function decide(
  call: PromiseLike<{ data: unknown; error: unknown }>,
): Promise<DecisionResult> {
  const { data, error } = await call;
  if (error) throw toAdminError(error);
  return parseDecisionResult(data);
}

export async function getScoreReview(companyId: string): Promise<ScoreReview> {
  const { data, error } = await supabase.rpc('admin_company_scores', { p_company_id: companyId });
  if (error) throw toAdminError(error);
  return parseScoreReview(data);
}

export const approveScoreEvent = (eventId: string, note?: string) =>
  decide(supabase.rpc('admin_approve_score_event', { p_event_id: eventId, p_note: note }));

export const rejectScoreEvent = (eventId: string, note: string) =>
  decide(supabase.rpc('admin_reject_score_event', { p_event_id: eventId, p_note: note }));

export const editScoreCategory = (
  eventId: string,
  category: string,
  patch: { rating?: string; rationale?: string },
  note?: string,
) =>
  decide(
    supabase.rpc('admin_edit_score_category', {
      p_event_id: eventId,
      p_category: category,
      p_rating: patch.rating,
      p_rationale: patch.rationale,
      p_note: note,
    }),
  );

export const removeScoreCitation = (citationId: number, note?: string) =>
  decide(supabase.rpc('admin_remove_score_citation', { p_citation_id: citationId, p_note: note }));

/**
 * The products an approved rating will show on: those of the company's brands and of every
 * subsidiary below it that has no published rating of its own (it inherits; a rated one stops the
 * walk, RUBRIC / D-177). Reads the approved, current edges only.
 */
export async function getCoverage(companyId: string): Promise<Coverage> {
  const names = new Map<string, string>();
  const inheriting: Coverage['inheriting'] = [];
  const seen = new Set<string>([companyId]);
  let level = [companyId];
  const covered = [companyId];
  for (let depth = 0; depth < 6 && level.length > 0; depth++) {
    const { data, error } = await supabase
      .from('company_ownership')
      .select('child_company_id')
      .in('parent_company_id', level)
      .eq('review_status', 'approved')
      .is('valid_to', null);
    if (error) throw toAdminError(error);
    const childIds = [
      ...new Set((data ?? []).map((r) => r.child_company_id).filter((id) => !seen.has(id))),
    ];
    if (childIds.length === 0) break;
    const { data: cos, error: e1 } = await supabase
      .from('companies')
      .select('id, name')
      .in('id', childIds)
      .eq('review_status', 'approved');
    if (e1) throw toAdminError(e1);
    const kids = cos ?? [];
    if (kids.length === 0) break;
    const { data: rated, error: e2 } = await supabase
      .from('company_scores')
      .select('company_id')
      .in(
        'company_id',
        kids.map((k) => k.id),
      )
      .eq('review_status', 'approved')
      .neq('method', 'legacy-import');
    if (e2) throw toAdminError(e2);
    const ratedIds = new Set((rated ?? []).map((r) => r.company_id));
    level = [];
    for (const k of kids) {
      seen.add(k.id);
      if (ratedIds.has(k.id)) continue;
      names.set(k.id, k.name);
      covered.push(k.id);
      level.push(k.id);
    }
  }
  const { data: edges, error: e3 } = await supabase
    .from('brand_ownership')
    .select('company_id, brand_id')
    .in('company_id', covered)
    .eq('review_status', 'approved')
    .is('valid_to', null);
  if (e3) throw toAdminError(e3);
  const brandsOf = new Map<string, string[]>();
  for (const e of edges ?? []) {
    brandsOf.set(e.company_id, [...(brandsOf.get(e.company_id) ?? []), e.brand_id]);
  }
  const count = async (brandIds: string[]): Promise<number> => {
    if (brandIds.length === 0) return 0;
    const { count: n, error } = await supabase
      .from('products')
      .select('id', { count: 'exact', head: true })
      .in('brand_id', brandIds);
    if (error) throw toAdminError(error);
    return n ?? 0;
  };
  let products = 0;
  for (const id of covered) {
    const n = await count(brandsOf.get(id) ?? []);
    products += n;
    if (id !== companyId) inheriting.push({ id, name: names.get(id) ?? '', products: n });
  }
  return { products, inheriting, own: products - inheriting.reduce((a, b) => a + b.products, 0) };
}
