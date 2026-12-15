import { describe, expect, it } from 'vitest';

import { GRADES } from '../records/scoring.ts';
import { GRADE_THRESHOLDS_V1, rollUp, scoreToGrade, type CategoryResult } from './rollup.ts';
import { RATED_CATEGORIES, type CategoryOutcome } from './types.ts';

/** Legacy `scoreToGrade` (Ethical-App src/lib/score-utils.ts), copied as it is, D-004. */
function legacyScoreToGrade(score: number): string {
  if (score >= 95) return 'A+';
  if (score >= 90) return 'A';
  if (score >= 85) return 'A-';
  if (score >= 80) return 'B+';
  if (score >= 75) return 'B';
  if (score >= 70) return 'B-';
  if (score >= 60) return 'C+';
  if (score >= 50) return 'C';
  if (score >= 40) return 'C-';
  if (score >= 30) return 'D+';
  if (score >= 20) return 'D';
  if (score >= 10) return 'D-';
  return 'F';
}

const cats = (outcomes: CategoryOutcome[], confidence = 0.6) =>
  Object.fromEntries(
    outcomes.map((o, i) => [
      RATED_CATEGORIES[i],
      {
        outcome: o,
        confidence: o === 'not_enough_evidence' ? null : confidence,
      } satisfies CategoryResult,
    ]),
  );
const rated = (good: number, mixed: number, poor: number, nee = 0): CategoryOutcome[] => [
  ...Array<CategoryOutcome>(good).fill('Good'),
  ...Array<CategoryOutcome>(mixed).fill('Mixed'),
  ...Array<CategoryOutcome>(poor).fill('Poor'),
  ...Array<CategoryOutcome>(nee).fill('not_enough_evidence'),
];

describe('scoreToGrade', () => {
  it('matches the legacy thresholds at every boundary and between them', () => {
    for (let s = 0; s <= 100; s++)
      expect(scoreToGrade(s), `score ${s}`).toBe(legacyScoreToGrade(s));
    for (const [min] of GRADE_THRESHOLDS_V1) {
      if (min > 0) expect(scoreToGrade(min - 1)).not.toBe(scoreToGrade(min));
    }
  });

  it('uses the record schema grades in order', () => {
    expect(GRADE_THRESHOLDS_V1.map(([, g]) => g)).toEqual([...GRADES]);
  });
});

describe('rollUp (RUBRIC §4 table)', () => {
  const table: [CategoryOutcome[], number, string][] = [
    [rated(5, 0, 0), 100, 'A+'],
    [rated(4, 0, 1), 80, 'B+'],
    [rated(3, 2, 0), 80, 'B+'],
    [rated(2, 2, 1), 60, 'C+'],
    [rated(0, 5, 0), 50, 'C'],
    [rated(3, 0, 1, 1), 75, 'B'],
    [rated(1, 1, 2, 1), 38, 'D+'],
    [rated(1, 0, 2, 2), 33, 'D+'],
    [rated(0, 0, 3, 2), 0, 'F'],
  ];
  it.each(table)('%j → %i %s', (outcomes, score, grade) => {
    const r = rollUp(cats(outcomes));
    expect(r.score).toBe(score);
    expect(r.grade).toBe(grade);
  });

  it('rounds half up (4 rated, 37.5 → 38) and never counts "not enough evidence"', () => {
    const r = rollUp(cats(rated(1, 1, 2, 1)));
    expect(r).toMatchObject({ rated: 4, good: 1, mixed: 1, poor: 2, score: 38 });
  });

  it('gives no score or grade with two rated categories', () => {
    const r = rollUp(cats(rated(2, 0, 0, 3)));
    expect(r).toEqual({
      rated: 2,
      good: 2,
      mixed: 0,
      poor: 0,
      score: null,
      grade: null,
      confidence: null,
    });
    expect(rollUp({}).score).toBeNull();
  });

  it('gives the overall confidence as mean × rated ÷ 5', () => {
    expect(rollUp(cats(rated(5, 0, 0), 0.8)).confidence).toBe(0.8);
    // Three at 0.6, 0.7, 0.8: mean 0.7 × 3/5 = 0.42.
    const r = rollUp({
      environment: { outcome: 'Good', confidence: 0.6 },
      labour: { outcome: 'Poor', confidence: 0.7 },
      human_rights: { outcome: 'Mixed', confidence: 0.8 },
      politics_tax: { outcome: 'not_enough_evidence', confidence: null },
    });
    expect(r).toMatchObject({ rated: 3, score: 50, grade: 'C', confidence: 0.42 });
  });

  it('reproduces the indicative overall scores of RUBRIC §11', () => {
    // Nestlé: Good, Poor, Good, Good, not enough → 75 B. Walmart: Poor, Poor, Mixed, nee, Good → 38 D+.
    expect(rollUp(cats(['Good', 'Poor', 'Good', 'Good', 'not_enough_evidence']))).toMatchObject({
      score: 75,
      grade: 'B',
    });
    expect(rollUp(cats(['Poor', 'Poor', 'Mixed', 'not_enough_evidence', 'Good']))).toMatchObject({
      score: 38,
      grade: 'D+',
    });
    // PepsiCo: Mixed, nee, Mixed, Mixed, Good → 62.5, half up → 63 C+.
    expect(rollUp(cats(['Mixed', 'not_enough_evidence', 'Mixed', 'Mixed', 'Good']))).toMatchObject({
      score: 63,
      grade: 'C+',
    });
    // Kraft Heinz: Mixed, Poor, Poor → 17 D-. Maple Leaf: Mixed, Mixed, Poor → 33 D+.
    expect(
      rollUp(cats(['Mixed', 'Poor', 'Poor', 'not_enough_evidence', 'not_enough_evidence'])),
    ).toMatchObject({ score: 17, grade: 'D-' });
    expect(
      rollUp(cats(['Mixed', 'Mixed', 'not_enough_evidence', 'not_enough_evidence', 'Poor'])),
    ).toMatchObject({ score: 33, grade: 'D+' });
  });
});
