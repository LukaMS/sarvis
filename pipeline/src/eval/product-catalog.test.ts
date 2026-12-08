import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { type ProductPairRow, parseProductGold } from './gold.ts';
import { type PairResult, evaluatePairs, formatPairErrors } from './product-catalog.ts';

const csv = readFileSync(
  new URL('../../../docs/catalog/gold/product_catalog.csv', import.meta.url),
  'utf8',
);

function pair(id: string, label: 'same' | 'different', split: 'tune' | 'test'): ProductPairRow {
  return {
    pairId: id,
    stratum: 's',
    brand: 'B',
    aExternalId: 'a',
    aName: 'a',
    aQuantity: '',
    bExternalId: 'b',
    bName: 'b',
    bQuantity: '',
    label,
    evidenceUrl: 'u',
    note: '',
    split,
  };
}

const res = (id: string, label: 'same' | 'different', score: number): PairResult => ({
  row: pair(id, label, 'tune'),
  score,
  rank: score ? 1 : null,
  tier: score ? 'trigram' : null,
  line: 'l',
});

describe('product_catalog.csv', () => {
  const rows = parseProductGold(csv);

  it('has about 100 labelled pairs, each with evidence, in both classes', () => {
    expect(rows.length).toBeGreaterThanOrEqual(90);
    expect(rows.every((r) => r.evidenceUrl.startsWith('https://'))).toBe(true);
    const same = rows.filter((r) => r.label === 'same').length;
    expect(same / rows.length).toBeGreaterThan(0.3);
    expect(same / rows.length).toBeLessThan(0.5);
  });

  it('never pairs a product with itself or repeats a pair', () => {
    const keys = rows.map((r) => [r.aExternalId, r.bExternalId].sort().join('|'));
    expect(new Set(keys).size).toBe(keys.length);
    expect(rows.every((r) => r.aExternalId !== r.bExternalId)).toBe(true);
  });
});

describe('evaluatePairs', () => {
  const results = [
    res('p1', 'same', 0.97),
    res('p2', 'same', 0.6),
    res('p3', 'different', 0.92),
    res('p4', 'different', 0.3),
  ];

  it('counts right and wrong acceptances per threshold', () => {
    const r = evaluatePairs(results, 'all');
    const at90 = r.rows.find((t) => t.threshold === 0.9)!;
    expect(at90).toMatchObject({ accepted: 2, correct: 1, wrong: 1, precision: 0.5, recall: 0.5 });
    expect(r.positives).toBe(2);
  });

  it('lists wrong merges and missed duplicates', () => {
    const text = formatPairErrors(results, 0.9);
    expect(text).toContain('Wrong merges at ≥ 0.90 (1)');
    expect(text).toContain('p3');
    expect(text).toContain('Missed duplicates at ≥ 0.90 (1)');
    expect(text).toContain('p2');
  });
});
