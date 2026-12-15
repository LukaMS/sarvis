// RUBRIC v1 §2 and §5 in code: the least evidence, the rule that turns signals into a rating, and
// the confidence of a category. Pure; the model never decides these (D-175).

import type { CategoryOutcome, Finding, Rating, Signal, Stance } from './types.ts';

/** One kept citation as the rule sees it: the effective signal and finding after the checks. */
export type CountedEvidence = {
  documentId: string;
  source: string;
  origin: 'independent' | 'company';
  date: string | null;
  signal: Signal;
  finding: Finding;
};

export type SignalCounts = { g: number; m: number; p: number; serious: number };

export type CategoryRuling = {
  outcome: CategoryOutcome;
  /** Independent sources by their one signal (RUBRIC §2). */
  counts: SignalCounts;
  /** Distinct documents behind the category, claims and context included. */
  documents: number;
  /** 0.2 to 1.0, two decimals; null for "not enough evidence". */
  confidence: number | null;
};

/** RUBRIC §6.4: G is `supports_good`; P or a finding is `supports_poor`; M and C are context. */
export function stanceOf(signal: Signal, finding: Finding): Stance {
  if (finding !== 'none' || signal === 'P') return 'supports_poor';
  return signal === 'G' ? 'supports_good' : 'context';
}

/** RUBRIC §1: a serious finding counts for 10 years, a lesser one for 5, from its date. */
export const FINDING_WINDOW_YEARS = { serious: 10, lesser: 5 } as const;

/** `date` minus `months` calendar months, as `YYYY-MM-DD` (day clamped to the month's end). */
export function monthsBefore(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) - months;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Whether a finding dated `date` still counts on `scoredOn`. An undated finding doesn't. */
export function findingInWindow(
  finding: Exclude<Finding, 'none'>,
  date: string | null,
  scoredOn: string,
): boolean {
  if (date == null) return false;
  return date >= monthsBefore(scoredOn, FINDING_WINDOW_YEARS[finding] * 12) && date <= scoredOn;
}

const counts = (s: Signal, f: Finding) => f !== 'none' || s !== 'C';

/**
 * Applies the rubric to the kept citations of one category. Findings must already be in their
 * window (the citation check turns an old one into context).
 */
export function rateCategory(
  evidence: readonly CountedEvidence[],
  scoredOn: string,
): CategoryRuling {
  const documents = new Set(evidence.map((e) => e.documentId)).size;

  // One signal per independent source, from its newest record (RUBRIC §1). An undated record is
  // the oldest; between equal dates the first cited wins.
  const newest = new Map<string, CountedEvidence>();
  for (const e of evidence) {
    if (e.origin !== 'independent' && e.finding === 'none' && e.signal !== 'P') continue;
    if (!counts(e.signal, e.finding)) continue;
    const seen = newest.get(e.source);
    if (!seen || (e.date ?? '') > (seen.date ?? '')) newest.set(e.source, e);
  }
  const sources = [...newest.values()];
  const signalOf = (e: CountedEvidence): 'G' | 'M' | 'P' =>
    e.finding !== 'none' ? 'P' : (e.signal as 'G' | 'M' | 'P');
  const c: SignalCounts = {
    g: sources.filter((e) => signalOf(e) === 'G').length,
    m: sources.filter((e) => signalOf(e) === 'M').length,
    p: sources.filter((e) => signalOf(e) === 'P').length,
    // Any serious finding decides, not only a source's newest record.
    serious: new Set(evidence.filter((e) => e.finding === 'serious').map((e) => e.source)).size,
  };

  // Least evidence (RUBRIC §2): two documents, one of them independent with a signal or a finding.
  if (documents < 2 || sources.length === 0) {
    return { outcome: 'not_enough_evidence', counts: c, documents, confidence: null };
  }

  let rating: Rating;
  let conflict = false;
  if (c.serious > 0) rating = 'Poor';
  else if (c.g >= 1 && c.p === 0 && c.g >= c.m) rating = 'Good';
  else if (c.p >= 1 && c.g === 0 && c.p >= c.m) rating = 'Poor';
  else {
    rating = 'Mixed';
    conflict = c.g > 0 && c.p > 0;
  }

  // Confidence (RUBRIC §5), in hundredths so the sum is exact before rounding.
  const n = sources.length;
  const s = 20 * Math.min(n, 3);
  const match = rating === 'Good' ? 'G' : rating === 'Poor' ? 'P' : 'M';
  const agreeing = conflict ? 0 : sources.filter((e) => signalOf(e) === match).length;
  const a = (20 * agreeing) / n;
  const dated = sources.map((e) => e.date).filter((d): d is string => d != null && d <= scoredOn);
  const latest = dated.length ? dated.reduce((x, y) => (y > x ? y : x)) : null;
  const r =
    latest == null
      ? 0
      : latest >= monthsBefore(scoredOn, 24)
        ? 20
        : latest >= monthsBefore(scoredOn, 48)
          ? 10
          : 0;
  const confidence = Math.round(s + a + r) / 100;

  return { outcome: rating, counts: c, documents, confidence };
}
