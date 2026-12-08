import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseReceiptGold } from './gold.ts';
import { type ReceiptResult, evaluateReceipts } from './receipt-lines.ts';

const csv = readFileSync(
  new URL('../../../docs/catalog/gold/receipt_lines.csv', import.meta.url),
  'utf8',
);

describe('receipt_lines.csv', () => {
  const rows = parseReceiptGold(csv);
  it('parses, with a label on every line', () => {
    expect(rows).toHaveLength(18);
    expect(rows.filter((r) => r.trueExternalId).length).toBe(10);
  });
  it('holds no long digit runs, no card digits (privacy rule)', () => {
    for (const r of rows) expect(`${r.lineText} ${r.note}`).not.toMatch(/\d{6,}/);
  });
  it('rejects an in_catalog line labelled none', () => {
    const bad = csv.replace(
      'Classico Bolognese sauce,0057000012496',
      'Classico Bolognese sauce,none',
    );
    expect(() => parseReceiptGold(bad)).toThrow(/in_catalog needs a true product/);
  });
});

describe('evaluateReceipts', () => {
  const r = (
    id: string,
    truth: string | null,
    score: number,
    topIsTrue: boolean,
  ): ReceiptResult => ({
    row: {
      lineId: id,
      banner: 'B',
      lineText: id,
      coverage: truth ? 'in_catalog' : 'missing',
      trueExternalId: truth,
      note: '',
    },
    score,
    topName: 'x',
    tier: 't',
    trueRank: topIsTrue ? 1 : null,
    trueScore: topIsTrue ? score : 0,
    topIsTrue,
  });
  it('counts a none line accepted as wrong, and recall over matchable lines', () => {
    const rep = evaluateReceipts([
      r('a', 'p', 0.9, true),
      r('b', 'q', 0.4, false),
      r('c', null, 0.95, false),
    ]);
    const t = rep.rows.find((x) => x.threshold === 0.9)!;
    expect(t).toMatchObject({ accepted: 2, correct: 1, wrong: 1 });
    expect(t.recall).toBeCloseTo(0.5);
    expect(rep.noneShare).toBeCloseTo(1 / 3);
  });
});
