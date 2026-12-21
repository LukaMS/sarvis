// The article review RPCs (P7.13). Each decision is audited; one that would change nothing resolves
// with `changed: false`, and failures reject with an AdminError.
import { supabase } from '../supabase';
import {
  ARTICLE_PAGE_SIZE,
  parseArticlePage,
  type ArticleDecision,
  type ArticleFilter,
  type ArticlePage,
  type Stance,
} from './articleReviewLogic';
import { parseDecisionResult, toAdminError, type DecisionResult } from './reviewLogic';

export * from './articleReviewLogic';

export async function fetchArticleLinks(f: ArticleFilter, page: number): Promise<ArticlePage> {
  const { data, error } = await supabase.rpc('admin_article_links', {
    p_view: f.view,
    p_stance: f.stance ?? undefined,
    p_publisher: f.publisher ?? undefined,
    p_company_id: f.companyId ?? undefined,
    p_brand_id: f.brandId ?? undefined,
    p_search: f.search.trim() || undefined,
    p_limit: ARTICLE_PAGE_SIZE,
    p_offset: page * ARTICLE_PAGE_SIZE,
  });
  if (error) throw toAdminError(error);
  return parseArticlePage(data);
}

export async function reviewArticles(
  ids: number[],
  decision: ArticleDecision,
  note?: string,
): Promise<DecisionResult> {
  const { data, error } = await supabase.rpc('admin_review_articles', {
    p_ids: ids,
    p_decision: decision,
    p_note: note,
  });
  if (error) throw toAdminError(error);
  return parseDecisionResult(data);
}

export async function retagArticle(
  id: number,
  stance: Stance,
  categories: string[],
  note?: string,
): Promise<DecisionResult> {
  const { data, error } = await supabase.rpc('admin_retag_article', {
    p_id: id,
    p_stance: stance,
    p_categories: categories,
    p_note: note,
  });
  if (error) throw toAdminError(error);
  return parseDecisionResult(data);
}
