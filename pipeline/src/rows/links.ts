// The cap on article links (D-070, P7.25): at most 30 `document_entities` rows per company or brand. The
// tagging job applies it to the companies it just wrote, `rows cleanup` to every link. Which rows go is
// `linksOverCap` in @sarvis/core; a link a person approved, rejected or hid is never one of them (D-181).
import { type ArticleStance, type CapLink, decidedByPerson, linksOverCap } from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { chunked, fail } from '../db/query.ts';

const PAGE = 1000;
/** Ids per request: a uuid is 36 characters of its URL. */
const BATCH = 200;

export interface SubjectLink extends CapLink {
  /** The company's or the brand's id. */
  subject: string;
}

/** Every link, or only those of these companies. */
export async function loadLinks(
  db: ServiceClient,
  companyIds?: readonly string[],
): Promise<SubjectLink[]> {
  const out: SubjectLink[] = [];
  const batches = companyIds ? [...chunked([...new Set(companyIds)], BATCH)] : [null];
  for (const batch of batches) {
    for (let from = 0; ; from += PAGE) {
      let query = db
        .from('document_entities')
        .select(
          'id, company_id, brand_id, relevance, stance, review_status, decision_method, documents(published_at)',
        )
        .order('id')
        .range(from, from + PAGE - 1);
      if (batch) query = query.in('company_id', batch);
      const { data, error } = await query;
      if (error) fail('Reading document_entities', error);
      for (const r of data) {
        out.push({
          id: r.id,
          subject: (r.company_id ?? r.brand_id) as string,
          relevance: Number(r.relevance),
          stance: r.stance as ArticleStance, // the column's check allows no other
          publishedAt: r.documents.published_at,
          reviewStatus: r.review_status,
          decisionMethod: r.decision_method,
        });
      }
      if (data.length < PAGE) break;
    }
  }
  return out;
}

export interface LinkCapPlan {
  read: number;
  delete: number[];
  kept: { byPerson: number; withinCap: number };
}

export function planLinkCap(links: readonly SubjectLink[]): LinkCapPlan {
  const bySubject = new Map<string, SubjectLink[]>();
  for (const l of links) bySubject.set(l.subject, [...(bySubject.get(l.subject) ?? []), l]);
  const over = [...bySubject.values()].flatMap((own) => linksOverCap(own));
  const byPerson = links.filter(decidedByPerson).length;
  return {
    read: links.length,
    delete: over,
    kept: { byPerson, withinCap: links.length - byPerson - over.length },
  };
}

/**
 * Deletes these links unless a person has decided one since it was read, and the open queue row of each
 * that went (D-181). Returns how many went.
 */
export async function removeLinks(db: ServiceClient, ids: readonly number[]): Promise<number> {
  let removed = 0;
  for (const batch of chunked(ids, BATCH)) {
    const { data, error } = await db
      .from('document_entities')
      .delete()
      .in('id', batch)
      .or('review_status.eq.pending,decision_method.eq.auto')
      .select('id');
    if (error) fail('Deleting document_entities', error);
    removed += data.length;
    if (data.length === 0) continue;
    const queue = await db
      .from('review_queue')
      .delete()
      .eq('item_table', 'document_entities')
      .eq('status', 'open')
      .in(
        'item_id',
        data.map((r) => String(r.id)),
      );
    if (queue.error) fail('Deleting the queue rows of removed links', queue.error);
  }
  return removed;
}
