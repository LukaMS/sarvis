// The article links of a company and its brands (P7.14): the get_company_articles RPC (D-182), mapped to
// plain fields and grouped for the page. Only approved links reach it; a good or bad one only after review.
import { supabase } from '../supabase';
import type { RatedCategory } from './rating';

export type ArticleStance = 'good' | 'bad' | 'neutral';

export interface CompanyArticle {
  headline: string;
  url: string;
  publisher: string | null;
  /** When it was published, when known. */
  publishedAt: string | null;
  stance: ArticleStance;
  categories: RatedCategory[];
  /** Found through GDELT, its search or its files, whose terms ask for a credit (SOURCES S23, S61). */
  fromGdelt: boolean;
}

export interface ArticleGroups {
  bad: CompanyArticle[];
  good: CompanyArticle[];
  neutral: CompanyArticle[];
}

const STANCES: readonly string[] = ['good', 'bad', 'neutral'];
const CATEGORIES: readonly RatedCategory[] = [
  'environment',
  'animal_welfare',
  'labour',
  'human_rights',
  'politics_tax',
];

export interface ArticleRow {
  headline: string | null;
  url: string | null;
  publisher: string | null;
  published_at: string | null;
  stance: string | null;
  categories: string[] | null;
  source_key: string | null;
}

/** One row as an article, or null when it has no web link or an unknown stance. */
export function toArticle(r: ArticleRow): CompanyArticle | null {
  if (!r.url || !/^https?:\/\//i.test(r.url) || !r.stance || !STANCES.includes(r.stance)) {
    return null;
  }
  const tagged = r.categories ?? [];
  return {
    headline: r.headline?.trim() || r.url,
    url: r.url,
    publisher: r.publisher || null,
    publishedAt: r.published_at || null,
    stance: r.stance as ArticleStance,
    categories: CATEGORIES.filter((c) => tagged.includes(c)),
    fromGdelt: r.source_key === 'gdelt' || r.source_key === 'gdelt-gal',
  };
}

/** The page's three lists, each in the order the articles came (newest first). */
export function groupArticles(articles: CompanyArticle[]): ArticleGroups {
  const of = (stance: ArticleStance) => articles.filter((a) => a.stance === stance);
  return { bad: of('bad'), good: of('good'), neutral: of('neutral') };
}

/** "Dec 10, 2026", in UTC so the day does not move with the device's zone. */
export function articleDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** The company's articles, newest first (at most 30). Throws on a failed request. */
export async function getCompanyArticles(slug: string): Promise<CompanyArticle[]> {
  const { data, error } = await supabase.rpc('get_company_articles', { p_slug: slug });
  if (error) throw error;
  return (data ?? []).flatMap((r) => toArticle(r) ?? []);
}
