// A company's published rating, own or inherited (P7.8): the `rating` block of get_company and
// get_product (public.company_rating, D-177), mapped to plain fields. Only reviewed rows reach it.

export type RatedCategory =
  'environment' | 'animal_welfare' | 'labour' | 'human_rights' | 'politics_tax';
export type CategoryRating = 'Good' | 'Mixed' | 'Poor';
export type CitationStance = 'supports_good' | 'supports_poor' | 'context';

const CATEGORIES: readonly RatedCategory[] = [
  'environment',
  'animal_welfare',
  'labour',
  'human_rights',
  'politics_tax',
];
const RATINGS: readonly CategoryRating[] = ['Good', 'Mixed', 'Poor'];
const STANCES: readonly CitationStance[] = ['supports_good', 'supports_poor', 'context'];

export interface RatingCitation {
  title: string | null;
  publisher: string | null;
  url: string;
  archiveUrl: string | null;
  /** The document's own date, when known. */
  publishedAt: string | null;
  fetchedAt: string | null;
  quote: string | null;
  stance: CitationStance;
}

export interface RatingCategory {
  category: RatedCategory;
  rating: CategoryRating;
  rationale: string | null;
  confidence: number | null;
  rubricVersion: string | null;
  citations: RatingCitation[];
}

export interface PublishedRating {
  /** The company whose published score this is: the company itself, or the nearest one above it. */
  ratedAs: { slug: string; name: string; kind: string };
  /** True when the score belongs to a company above this one ("Rated as part of <company>"). */
  inherited: boolean;
  /** 0–100 and its grade; null without an overall row, or with fewer than 3 rated categories. */
  overall: {
    score: number | null;
    grade: string | null;
    confidence: number | null;
    rationale: string | null;
  } | null;
  /** In rubric order; a category with no published rating is absent. */
  categories: RatingCategory[];
  rubricVersion: string | null;
  scoredAt: string | null;
  reviewedAt: string | null;
  /** 24 months or more since review (RUBRIC §8); the wording is the page's. */
  stale: boolean;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | null =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null;

function citation(v: unknown): RatingCitation | null {
  if (!isObj(v)) return null;
  const url = str(v.url);
  const stance = oneOf(v.stance, STANCES);
  if (!url || !stance) return null;
  return {
    title: str(v.title),
    publisher: str(v.publisher),
    url,
    archiveUrl: str(v.archive_url),
    publishedAt: str(v.published_at),
    fetchedAt: str(v.fetched_at),
    quote: str(v.quote),
    stance,
  };
}

function category(v: unknown): RatingCategory | null {
  if (!isObj(v)) return null;
  const cat = oneOf(v.category, CATEGORIES);
  const rating = oneOf(v.rating, RATINGS);
  if (!cat || !rating) return null;
  return {
    category: cat,
    rating,
    rationale: str(v.rationale),
    confidence: num(v.confidence),
    rubricVersion: str(v.rubric_version),
    citations: Array.isArray(v.citations) ? v.citations.flatMap((c) => citation(c) ?? []) : [],
  };
}

/** The rating block, or null when the company (and every company above it) has no published rating. */
export function parseRating(value: unknown): PublishedRating | null {
  if (!isObj(value) || !isObj(value.rated_as)) return null;
  const slug = str(value.rated_as.slug);
  const name = str(value.rated_as.name);
  if (!slug || !name) return null;
  const o = value.overall;
  return {
    ratedAs: { slug, name, kind: str(value.rated_as.kind) ?? 'company' },
    inherited: value.inherited === true,
    overall: isObj(o)
      ? {
          score: num(o.score),
          grade: str(o.grade),
          confidence: num(o.confidence),
          rationale: str(o.rationale),
        }
      : null,
    categories: Array.isArray(value.categories)
      ? value.categories.flatMap((c) => category(c) ?? [])
      : [],
    rubricVersion: str(value.rubric_version),
    scoredAt: str(value.scored_at),
    reviewedAt: str(value.reviewed_at),
    stale: value.stale === true,
  };
}

const LDA_URL = /^https?:\/\/(www\.)?lda\.gov\//;

/** "Read December 22, 2026" for US lobbying data: LDA.gov's terms ask for the date of access (SOURCES S57). */
export function accessLine(c: Pick<RatingCitation, 'url' | 'fetchedAt'>): string | null {
  if (!c.fetchedAt || !LDA_URL.test(c.url)) return null;
  const d = new Date(c.fetchedAt);
  if (Number.isNaN(d.getTime())) return null;
  const date = d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return `Read ${date}`;
}
