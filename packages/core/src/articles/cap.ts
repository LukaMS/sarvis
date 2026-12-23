// The cap on article links (D-070): at most 30 per company or brand. Pure; the tagging job applies it to
// the companies it just wrote and `rows cleanup` to every link (pipeline/src/rows/links.ts).

import type { ArticleStance } from './tag.ts';

export const MAX_LINKS_PER_SUBJECT = 30;

/** One `document_entities` row of one company or brand, as far as the cap needs it. */
export interface CapLink {
  id: number;
  relevance: number;
  stance: ArticleStance;
  /** The article's date. Unknown sorts as the oldest. */
  publishedAt: string | null;
  reviewStatus: string;
  decisionMethod: string | null;
}

/** Whether a person decided this link: approved, rejected or hid it (D-181). The cap never removes one. */
export const decidedByPerson = (link: Pick<CapLink, 'decisionMethod'>): boolean =>
  link.decisionMethod !== null && link.decisionMethod !== 'auto';

const time = (at: string | null) => (at === null ? Number.NEGATIVE_INFINITY : Date.parse(at));

/**
 * The ids to remove from ONE company's or brand's links: what is left after those tagged good or bad, then
 * the neutral ones, have filled the 30 places, each group by relevance, then newest. So a critical article
 * isn't lost to newer shop openings. A link a person approved takes a place; one a person rejected or hid
 * stays without taking one, or 30 rejections would shut every new article out.
 */
export function linksOverCap(links: readonly CapLink[], max = MAX_LINKS_PER_SUBJECT): number[] {
  const places =
    max - links.filter((l) => decidedByPerson(l) && l.reviewStatus === 'approved').length;
  return links
    .filter((l) => !decidedByPerson(l))
    .sort((a, b) => {
      const [na, nb] = [a.stance === 'neutral', b.stance === 'neutral'];
      if (na !== nb) return na ? 1 : -1;
      if (a.relevance !== b.relevance) return b.relevance - a.relevance;
      const [ta, tb] = [time(a.publishedAt), time(b.publishedAt)];
      return ta === tb ? b.id - a.id : tb > ta ? 1 : -1;
    })
    .slice(Math.max(0, places))
    .map((l) => l.id);
}
