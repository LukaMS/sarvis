// How long raw files are kept, per source (DATA_MODEL §5, D-010). Pure: the store uses it to set
// `raw_objects.expires_at`, and the cleanup job (cleanup.ts, P6.3) applies every limit.
//
// A file is deleted as soon as any limit is passed:
// - `maxAge`: older than this (relative to `fetched_at`). This is the row's `expires_at`.
// - `keepRuns`: not among the source's newest N runs that stored files (a changes-only run that
//   found nothing new stores none, and doesn't count).
// - `keepPerSubject`: not among the newest N files for the same subject (a Wikipedia page, an
//   EDGAR company). The cleanup job derives the subject from the request URL.
// A file a pending or published score cites is kept whatever its limits say (cleanup.ts, P7.16).
// A null limit doesn't apply.

export type MaxAge = { days: number } | { months: number };

export interface RetentionPolicy {
  maxAge: MaxAge | null;
  keepRuns: number | null;
  keepPerSubject: number | null;
  /** The DATA_MODEL §5 row this comes from, for logs and the admin portal. */
  rule: string;
}

/** The general rule: the last 3 runs and 30 days at most. */
export const DEFAULT_RETENTION: RetentionPolicy = {
  maxAge: { days: 30 },
  keepRuns: 3,
  keepPerSubject: null,
  rule: 'general: last 3 runs, 30 days at most',
};

const lastRuns = (n: number, rule: string): RetentionPolicy => ({
  maxAge: null,
  keepRuns: n,
  keepPerSubject: null,
  rule,
});

const days = (n: number, rule: string): RetentionPolicy => ({
  maxAge: { days: n },
  keepRuns: null,
  keepPerSubject: null,
  rule,
});

const perSubject = (n: number, rule: string): RetentionPolicy => ({
  maxAge: null,
  keepRuns: null,
  keepPerSubject: n,
  rule,
});

/**
 * The evidence sources (SOURCES.md §8.8). A run stores a response only when the evidence in it
 * changed, so one file per page is the response today's passages were copied from. An older one
 * stays while a pending or published score cites its document.
 */
export const EVIDENCE_SOURCE_KEYS: ReadonlySet<string> = new Set([
  'wba',
  'sec-xbrl',
  'sec-10k',
  'ghgrp',
  'npri',
  's211-reports',
  'us-lda',
  'competition-bureau',
  'ontario-ohs',
  'uk-modern-slavery',
  'cfia-recalls',
  'openfda-recalls',
  'sbti',
]);
const EVIDENCE = perSubject(1, 'evidence: newest file per page, and any a live score cites');

const BY_SOURCE: Readonly<Record<string, RetentionPolicy>> = {
  off: lastRuns(3, 'S1 OFF exports: last 3 full extracts'),
  'off-api': days(30, 'S2 OFF API: 30 days'),
  'open-prices': lastRuns(3, 'S5 Open Prices: last 3 runs'),
  'statcan-18100245': lastRuns(3, 'S6 StatCan: last 3 runs'),
  wikidata: lastRuns(3, 'S17 Wikidata: last 3 runs'),
  // One file holds up to 20 changed pages (D-071), so per-page counting could pin ~1 file per page.
  wikipedia: lastRuns(3, 'S19 Wikipedia: last 3 runs that stored a file (D-071)'),
  'sec-edgar': perSubject(3, 'S20 SEC EDGAR: last 3 filings per company'),
  gdelt: days(30, 'S23 GDELT: 30 days'),
  'gdelt-gal': days(30, 'S61 GDELT Article List: 30 days'),
  'rss-publishers': days(30, 'S24 RSS: 30 days'),
  'google-news-rss': days(30, 'S24/S25 RSS: 30 days'),
  openrouter: {
    maxAge: { months: 13 },
    keepRuns: null,
    keepPerSubject: null,
    rule: 'OpenRouter scoring and tagging: 13 months (review evidence)',
  },
  // Receipt-parse responses live as long as the receipt and are deleted with it.
  receipts: {
    maxAge: null,
    keepRuns: null,
    keepPerSubject: null,
    rule: 'receipts: deleted with the receipt',
  },
  fixture: days(1, 'fixture: 1 day (tests only)'),
};

/**
 * The OFF daily delta files: 30 days, alongside the last 3 full extracts. The cleanup keeps every
 * delta after the newest completed full run past that (P5B.14): the tag job needs them.
 */
const OFF_DELTA = days(30, 'S1 OFF exports: 30 days of filtered deltas');

export function retentionFor(
  sourceKey: string,
  options: { delta?: boolean } = {},
): RetentionPolicy {
  if (sourceKey === 'off' && options.delta) return OFF_DELTA;
  if (EVIDENCE_SOURCE_KEYS.has(sourceKey)) return EVIDENCE;
  return BY_SOURCE[sourceKey] ?? DEFAULT_RETENTION;
}

/** `fetched_at` plus the policy's max age, or null when only count limits apply. */
export function expiresAt(fetchedAt: Date, policy: RetentionPolicy): Date | null {
  const { maxAge } = policy;
  if (!maxAge) return null;
  const out = new Date(fetchedAt.getTime());
  if ('days' in maxAge) out.setUTCDate(out.getUTCDate() + maxAge.days);
  else out.setUTCMonth(out.getUTCMonth() + maxAge.months);
  return out;
}
