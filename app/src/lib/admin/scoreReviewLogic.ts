// Pure helpers for the score review screen (P7.11): the parse of `admin_company_scores`, the five
// categories side by side with the published version, the overall preview, and the confirm copy.
// No Supabase import, so it is unit-tested without a client.
import { isOwnWords } from '@sarvis/core/src/scoring/citations.ts';
import { rollUp, type CategoryResult } from '@sarvis/core/src/scoring/rollup.ts';
import type { RatedCategory } from '@sarvis/core/src/scoring/types.ts';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const numOrNull = (v: unknown): number | null =>
  v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);

/** The five rated categories in the rubric's order. */
export const SCORE_CATEGORIES: { key: RatedCategory; label: string }[] = [
  { key: 'environment', label: 'Environment' },
  { key: 'labour', label: 'Labour' },
  { key: 'animal_welfare', label: 'Animal welfare' },
  { key: 'politics_tax', label: 'Politics and tax' },
  { key: 'human_rights', label: 'Human rights' },
];

export const EDIT_RATINGS = ['Good', 'Mixed', 'Poor'] as const;

export interface ScoreCitation {
  id: number;
  quote: string | null;
  stance: string;
  addedByMethod: string | null;
  title: string;
  publisher: string | null;
  url: string | null;
  archiveUrl: string | null;
  publishedAt: string | null;
}

export interface ScoreRow {
  id: string;
  category: string;
  rating: string | null;
  score: number | null;
  grade: string | null;
  rationale: string | null;
  confidence: number | null;
  model: string | null;
  method: string | null;
  methodVersion: string | null;
  rubricVersion: string | null;
  costUsd: number | null;
  reviewStatus: string;
  citations: ScoreCitation[];
}

export interface ScoreEvent {
  id: string;
  createdAt: string | null;
  rubricVersion: string | null;
  status: string;
  costUsd: number | null;
  queueId: number | null;
  rows: ScoreRow[];
}

export interface ScoreReview {
  company: { id: string; slug: string; name: string };
  event: ScoreEvent | null;
  published: { reviewedAt: string | null; rows: ScoreRow[] } | null;
}

function parseCitation(v: unknown): ScoreCitation {
  const o = obj(v);
  const d = obj(o.document);
  return {
    id: Number(o.id),
    quote: str(o.quote),
    stance: String(o.stance ?? 'context'),
    addedByMethod: str(o.added_by_method),
    title: str(d.title) ?? str(d.url) ?? 'Untitled document',
    publisher: str(d.publisher),
    url: str(d.url),
    archiveUrl: str(d.archive_url),
    publishedAt: str(d.published_at),
  };
}

function parseRow(v: unknown): ScoreRow {
  const o = obj(v);
  return {
    id: String(o.id ?? ''),
    category: String(o.category ?? ''),
    rating: str(o.rating),
    score: numOrNull(o.score),
    grade: str(o.grade),
    rationale: str(o.rationale),
    confidence: numOrNull(o.confidence),
    model: str(o.model),
    method: str(o.method),
    methodVersion: str(o.method_version),
    rubricVersion: str(o.rubric_version),
    costUsd: numOrNull(o.cost_usd),
    reviewStatus: String(o.review_status ?? 'pending'),
    citations: (Array.isArray(o.citations) ? o.citations : []).map(parseCitation),
  };
}

const rows = (v: unknown): ScoreRow[] => (Array.isArray(v) ? v.map(parseRow) : []);

export function parseScoreReview(data: unknown): ScoreReview {
  const d = obj(data);
  const c = obj(d.company);
  const e = d.event ? obj(d.event) : null;
  const p = d.published ? obj(d.published) : null;
  return {
    company: { id: String(c.id ?? ''), slug: String(c.slug ?? ''), name: String(c.name ?? '') },
    event: e
      ? {
          id: String(e.id ?? ''),
          createdAt: str(e.created_at),
          rubricVersion: str(e.rubric_version),
          status: String(e.review_status ?? 'pending'),
          costUsd: numOrNull(e.cost_usd),
          queueId: numOrNull(e.queue_id),
          rows: rows(e.rows),
        }
      : null,
    published: p ? { reviewedAt: str(p.reviewed_at), rows: rows(p.rows) } : null,
  };
}

/** A pending event can be decided; any other state stands (the RPCs refuse a second decision). */
export const isDecidable = (r: ScoreReview): boolean => r.event?.status === 'pending';

export type Change = 'new' | 'same' | 'changed' | 'none';

export interface CategoryColumn {
  category: RatedCategory;
  label: string;
  /** The event's row for the category (an edited row replaces the AI row, which is superseded). */
  row: ScoreRow | null;
  published: ScoreRow | null;
  change: Change;
}

/** The row to show for a category: the live one, not a superseded AI row. */
function liveRow(all: ScoreRow[], category: string): ScoreRow | null {
  const mine = all.filter((r) => r.category === category && r.reviewStatus !== 'superseded');
  return mine[mine.length - 1] ?? null;
}

export function categoryColumns(review: ScoreReview): CategoryColumn[] {
  return SCORE_CATEGORIES.map(({ key, label }) => {
    const row = review.event ? liveRow(review.event.rows, key) : null;
    const published = review.published ? liveRow(review.published.rows, key) : null;
    const change: Change = !row
      ? 'none'
      : !review.published
        ? 'new'
        : !published
          ? 'changed'
          : published.rating === row.rating
            ? 'same'
            : 'changed';
    return { category: key, label, row, published, change };
  });
}

export const CHANGE_LABEL: Record<Change, string> = {
  new: 'New',
  same: 'Unchanged',
  changed: 'Changed',
  none: '',
};

export interface OverallView {
  score: number | null;
  grade: string | null;
  confidence: number | null;
  rated: number;
  /** True when the number is worked out here for the preview (the overall row is written on approval). */
  preview: boolean;
}

/** The overall of a set of rows: the stored overall row, else the roll-up of the rated categories. */
export function overallOf(all: ScoreRow[] | undefined): OverallView {
  const list = all ?? [];
  const stored = liveRow(list, 'overall');
  const cats: Partial<Record<RatedCategory, CategoryResult>> = {};
  for (const { key } of SCORE_CATEGORIES) {
    const r = liveRow(list, key);
    if (r && (r.rating === 'Good' || r.rating === 'Mixed' || r.rating === 'Poor')) {
      cats[key] = { outcome: r.rating, confidence: r.confidence };
    }
  }
  const roll = rollUp(cats);
  if (stored && stored.score !== null) {
    return {
      score: stored.score,
      grade: stored.grade,
      confidence: stored.confidence,
      rated: roll.rated,
      preview: false,
    };
  }
  return {
    score: roll.score,
    grade: roll.grade,
    confidence: roll.confidence,
    rated: roll.rated,
    preview: true,
  };
}

/** The distinct models, prompt versions and the cost of the event, for the one line under the header. */
export function eventFacts(review: ScoreReview): {
  models: string[];
  prompts: string[];
  rubric: string | null;
  cost: string;
} {
  const e = review.event;
  const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))];
  const ai = (e?.rows ?? []).filter((r) => r.method !== 'manual');
  return {
    models: uniq(ai.map((r) => r.model)),
    prompts: uniq(ai.map((r) => r.methodVersion)),
    rubric: e?.rubricVersion ?? null,
    cost: e?.costUsd == null ? 'no cost recorded' : `$${e.costUsd.toFixed(4)}`,
  };
}

/** "1,234" style count with a noun. */
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-CA')} ${n === 1 ? one : many}`;

export interface Coverage {
  products: number;
  /** Subsidiaries (at any depth) that carry no rating of their own, so they will inherit. */
  inheriting: { id: string; name: string; products: number }[];
  /** Products of the company itself and of the inheriting subsidiaries. */
  own: number;
}

export function coverageText(c: Coverage): string {
  if (c.inheriting.length === 0) return `shows on ${plural(c.products, 'product')}`;
  const n = c.inheriting.length;
  return `shows on ${plural(c.products, 'product')} (${plural(n, 'subsidiary', 'subsidiaries')} ${n === 1 ? 'inherits' : 'inherit'} it)`;
}

export function approveLines(company: string, c: Coverage, unchanged: boolean): string[] {
  const lines = [
    `Approving publishes this event's ratings for ${company}: it ${coverageText(c)}.`,
    'The overall score and grade are worked out from the approved categories. Any earlier published version is superseded.',
  ];
  if (unchanged) lines.push('Every category matches the published version.');
  return lines;
}

export function rejectLines(company: string): string[] {
  return [
    `Rejecting keeps this event's rows as rejected. ${company} keeps its published rating, if any.`,
  ];
}

/** Why an edit can't be sent, or null. */
export function editProblem(
  rating: string,
  rationale: string,
  current: { rating: string | null; rationale: string | null },
): string | null {
  if (!(EDIT_RATINGS as readonly string[]).includes(rating)) return 'Pick Good, Mixed or Poor.';
  if (rationale.trim().length > 1000) return 'The rationale is at most 1,000 characters.';
  if (rating === current.rating && rationale.trim() === (current.rationale ?? '')) {
    return 'Nothing has changed.';
  }
  return null;
}

/** A citation's quote as shown: in quotation marks, unless it is Sarvis's own wording (its label says so). */
export function quoteText(quote: string): { text: string; ownWords: boolean } {
  const ownWords = isOwnWords(quote);
  return { text: ownWords ? quote : `“${quote}”`, ownWords };
}

/** Stance as words for a citation line. */
export function stanceLabel(stance: string): string {
  return stance === 'supports_good'
    ? 'supports Good'
    : stance === 'supports_poor'
      ? 'supports Poor'
      : 'context';
}

export function monthYear(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** The route of the score screen for a company. */
export const scoreHref = (companyId: string) =>
  `/admin/review/score/${encodeURIComponent(companyId)}`;
