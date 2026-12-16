// P7.10: the roll-up exists in SQL (private.score_rollup, run when an admin approves a score
// event) and in TypeScript (rollUp). One table of cases tests both: it lives in the SQL test,
// between the `rollup-cases` markers, and this file runs the same cases through rollUp.
import { describe, expect, it } from 'vitest';

import sqlTest from '../../../../supabase/tests/admin_score_review.sql?raw';
import { rollUp, type CategoryResult } from './rollup.ts';
import { RATED_CATEGORIES } from './types.ts';

type Case = {
  ratings: ('Good' | 'Mixed' | 'Poor' | null)[];
  confidences: (number | null)[];
  score: number | null;
  grade: string | null;
  confidence: number | null;
};

function sharedCases(): Case[] {
  const block = /-- rollup-cases:begin\s*\n([\s\S]*?)-- rollup-cases:end/.exec(sqlTest)?.[1];
  if (block === undefined) throw new Error('No rollup-cases block in admin_score_review.sql');
  const json = /\$cases\$([\s\S]*?)\$cases\$/.exec(block)?.[1];
  if (json === undefined) throw new Error('No $cases$ literal in the rollup-cases block');
  return JSON.parse(json) as Case[];
}

const cases = sharedCases();

describe('rollUp on the cases shared with the SQL roll-up', () => {
  it('reads a non-trivial table', () => {
    expect(cases.length).toBeGreaterThanOrEqual(15);
    for (const c of cases) expect(c.ratings).toHaveLength(RATED_CATEGORIES.length);
  });

  it.each(cases.map((c) => [c.ratings.map((r) => r ?? '-').join(' '), c] as const))(
    '%s',
    (_, c) => {
      const categories = Object.fromEntries(
        c.ratings.map((rating, i) => [
          RATED_CATEGORIES[i],
          {
            outcome: rating ?? 'not_enough_evidence',
            confidence: c.confidences[i] ?? null,
          } satisfies CategoryResult,
        ]),
      );
      const r = rollUp(categories);
      expect({ score: r.score, grade: r.grade, confidence: r.confidence }).toEqual({
        score: c.score,
        grade: c.grade,
        confidence: c.confidence,
      });
    },
  );
});
