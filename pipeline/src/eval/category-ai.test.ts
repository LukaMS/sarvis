import { describe, expect, it } from 'vitest';

import {
  CATEGORY_AI_EVAL,
  type GoldItem,
  evaluateAnswers,
  formatCategoryAi,
  formatPrecision,
} from './category-ai.ts';

const item = (pairId: string, truth: string | null): GoldItem => ({
  id: pairId,
  pairId,
  name: `Product ${pairId}`,
  brand: null,
  quantity: null,
  truth,
});
const ITEMS = [
  item('c-1', 'dairy-eggs/cheese/cheddar'),
  item('c-2', 'dairy-eggs/cheese'),
  item('c-3', 'dairy-eggs/yogurt'),
  item('c-4', 'snacks/chips/popcorn'),
  item('c-5', null),
  item('c-6', null),
];
const SAID: Record<string, string | null> = {
  'c-1': 'dairy-eggs/cheese/cheddar',
  'c-2': 'dairy-eggs/cheese/blue',
  'c-3': 'dairy-eggs/milk/white-milk',
  'c-4': null,
  'c-5': 'snacks/chips/popcorn',
  'c-6': null,
};

describe('evaluateAnswers', () => {
  const report = evaluateAnswers(ITEMS, (x) => SAID[x.id]!);

  it('counts an answer on the truth’s path as right, and leaves "unknown" out of the precision', () => {
    expect(report.labelled).toBe(4);
    expect(report.total).toEqual({ answered: 3, correct: 2, exact: 1 });
    expect(report.wrong.map((w) => w.pairId)).toEqual(['c-3']);
  });

  it('counts rows without a truth apart', () => {
    expect(report.unlabelled).toEqual({ asked: 2, answered: 1 });
  });

  it('splits by the truth’s aisle', () => {
    expect(report.byAisle.get('dairy-eggs')).toEqual({
      labelled: 3,
      answered: 3,
      correct: 2,
      exact: 1,
    });
    expect(report.byAisle.get('snacks')).toMatchObject({ labelled: 1, answered: 0 });
  });

  it('prints the precision with its interval, the share answered and the wrong rows', () => {
    const text = formatCategoryAi('pair', report, true);
    expect(text).toContain('pair: 2/3 right (66.7% [21–94]), exact 1; answered 75.0% of 4');
    expect(text).toContain('WRONG c-3');
    expect(formatPrecision({ correct: 0, answered: 0 })).toBe('0/0 right (- [0–100])');
  });
});

describe('eval category_ai options', () => {
  const run = (options: Record<string, string | boolean>) =>
    CATEGORY_AI_EVAL.run({
      options,
      cwd: '.',
      db: () => {
        throw new Error('used the database');
      },
      log: undefined as never,
    });

  it.each([
    [{ split: 'all' }, /--split must be/],
    [{ tagged: '0' }, /--tagged must be/],
    [{ tagged: '20', split: 'test' }, /takes no --split/],
  ])('refuses %j before it reads or asks anything', async (options, message) => {
    await expect(run(options as Record<string, string>)).rejects.toThrow(message);
  });
});
