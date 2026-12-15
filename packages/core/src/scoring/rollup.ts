// RUBRIC v1 §4 and §5: the overall score, its grade and the overall confidence. The SQL roll-up
// (P7.10) must give the same numbers from the approved categories.

import type { GRADES } from '../records/scoring.ts';
import type { CategoryOutcome, RatedCategory } from './types.ts';

export type Grade = (typeof GRADES)[number];

/** RUBRIC §4: a category's value in the overall score. "Not enough evidence" is left out. */
export const RATING_VALUE = { Good: 100, Mixed: 50, Poor: 0 } as const;

/** RUBRIC §4: an overall score needs at least this many rated categories. */
export const MIN_RATED_FOR_SCORE = 3;

/** The legacy `scoreToGrade` thresholds (D-004), as in the `rubrics` row's `grade_thresholds`. */
export const GRADE_THRESHOLDS_V1: readonly (readonly [number, Grade])[] = [
  [95, 'A+'],
  [90, 'A'],
  [85, 'A-'],
  [80, 'B+'],
  [75, 'B'],
  [70, 'B-'],
  [60, 'C+'],
  [50, 'C'],
  [40, 'C-'],
  [30, 'D+'],
  [20, 'D'],
  [10, 'D-'],
  [0, 'F'],
];

export function scoreToGrade(score: number): Grade {
  for (const [min, grade] of GRADE_THRESHOLDS_V1) if (score >= min) return grade;
  return 'F';
}

export type CategoryResult = { outcome: CategoryOutcome; confidence: number | null };

export type RollUp = {
  /** Categories with a rating. */
  rated: number;
  good: number;
  mixed: number;
  poor: number;
  /** 0 to 100, or null with fewer than three rated categories. */
  score: number | null;
  grade: Grade | null;
  /** Mean of the rated categories' confidence × rated ÷ 5, two decimals; null with no score. */
  confidence: number | null;
};

export function rollUp(categories: Partial<Record<RatedCategory, CategoryResult>>): RollUp {
  const rated = Object.values(categories).filter(
    (c): c is CategoryResult & { outcome: keyof typeof RATING_VALUE } =>
      c != null && c.outcome !== 'not_enough_evidence',
  );
  const count = (o: keyof typeof RATING_VALUE) => rated.filter((c) => c.outcome === o).length;
  const good = count('Good');
  const mixed = count('Mixed');
  const poor = count('Poor');
  const n = rated.length;
  if (n < MIN_RATED_FOR_SCORE) {
    return { rated: n, good, mixed, poor, score: null, grade: null, confidence: null };
  }

  // round(50 × (2G + M) ÷ n), half up, in integers: floor((2x + n) ÷ 2n) with x = 50 × (2G + M).
  const x = 50 * (2 * good + mixed);
  const score = Math.floor((2 * x + n) / (2 * n));

  // Mean × n ÷ 5 is the sum ÷ 5; in hundredths so the rounding is exact.
  const hundredths = rated.reduce((sum, c) => sum + Math.round((c.confidence ?? 0) * 100), 0);
  const confidence = Math.round(hundredths / 5) / 100;

  return { rated: n, good, mixed, poor, score, grade: scoreToGrade(score), confidence };
}
