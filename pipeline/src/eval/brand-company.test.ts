import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { type Prediction, evaluateBrands } from './brand-company.ts';
import { type BrandGoldRow, parseBrandGold, parseCsv, splitOf, wilson } from './gold.ts';

function row(
  id: string,
  slug: string,
  truth: string[],
  over: Partial<BrandGoldRow> = {},
): BrandGoldRow {
  return {
    pairId: id,
    stratum: 'candidate',
    brandSlug: slug,
    brandName: slug,
    products: 1,
    truth,
    kind: truth.length > 0 ? 'company' : 'none',
    truthName: '',
    evidenceUrl: '',
    note: 'x',
    split: 'tune',
    ...over,
  };
}

const p = (brandSlug: string, companySlug: string, tier: string, score: number): Prediction => ({
  brandSlug,
  companySlug,
  tier,
  score,
});

describe('evaluateBrands', () => {
  const gold = [
    row('1', 'a', ['ca']),
    row('2', 'b', ['cb']),
    row('3', 'c', ['cc']),
    row('4', 'd', []),
    row('5', 'e', ['ce'], { kind: 'unknown', truth: [] }),
    row('6', 'f', ['cf'], { stratum: 'approved', products: 90 }),
    row('7', 'g', ['cg'], { stratum: 'approved', products: 10 }),
  ];
  const preds = [
    p('a', 'ca', 'name_exact', 0.95), // right
    p('b', 'wrong', 'name_exact', 0.9), // wrong
    p('d', 'x', 'trigram', 0.5), // wrong: truth is none
    p('e', 'x', 'trigram', 0.9), // unknown: ignored
    p('f', 'cf', 'approved', 1), // right, 90 products
    p('g', 'other', 'approved', 1), // wrong, 10 products
  ];
  const r = evaluateBrands(gold, preds);

  it('counts rows, unknowns, positives and negatives', () => {
    expect([r.rows, r.unknown, r.positives, r.negatives]).toEqual([7, 1, 5, 1]);
  });

  it('computes precision per tier and threshold', () => {
    const at = (tier: string, t: number) =>
      r.tiers.find((x) => x.tier === tier && x.threshold === t);
    expect(at('name_exact', 0)).toMatchObject({ proposed: 2, correct: 1, precision: 0.5 });
    expect(at('name_exact', 0.9)).toMatchObject({ proposed: 2, correct: 1 });
    expect(at('trigram', 0)).toMatchObject({ proposed: 1, correct: 0, precision: 0 });
    expect(at('trigram', 0.6)).toBeUndefined();
  });

  it('computes recall over the positives, with a miss for a brand that has no proposal', () => {
    expect(r.recall[0]).toMatchObject({ threshold: 0, hits: 2, of: 5 });
    expect(r.missed.map((m) => m.brand)).toEqual(['c']);
  });

  it('reports approved chains per string and weighted by product count', () => {
    expect(r.approved.strings).toMatchObject({ proposed: 2, correct: 1, precision: 0.5 });
    expect(r.approved.weighted).toMatchObject({
      products: 100,
      correctProducts: 90,
      precision: 0.9,
    });
  });

  it('lists the wrong pairs, highest score first', () => {
    expect(r.wrong.map((w) => w.brand)).toEqual(['g', 'b', 'd']);
  });

  it('filters by split', () => {
    const t = evaluateBrands(
      [row('1', 'a', ['ca'], { split: 'test' }), row('2', 'b', ['cb'])],
      preds,
      'test',
    );
    expect(t.rows).toBe(1);
  });
});

describe('gold helpers', () => {
  it('parses quoted CSV fields', () => {
    expect(parseCsv('a,"b,c","d ""e"""\n1,2,3\n')).toEqual([
      ['a', 'b,c', 'd "e"'],
      ['1', '2', '3'],
    ]);
  });

  it('splits by hash and is stable', () => {
    expect(splitOf('bc-001')).toBe(splitOf('bc-001'));
    const sides = new Set(Array.from({ length: 40 }, (_, i) => splitOf(`bc-${i}`)));
    expect(sides.size).toBe(2);
  });

  it('computes Wilson intervals', () => {
    const w = wilson(8, 10);
    expect(w.lo).toBeCloseTo(0.49, 2);
    expect(w.hi).toBeCloseTo(0.943, 2);
    expect(wilson(0, 0)).toEqual({ lo: 0, hi: 1 });
  });

  it('rejects a bad header and a duplicate id', () => {
    expect(() => parseBrandGold('a,b\n1,2')).toThrow(/header/);
    const head =
      'pair_id,stratum,brand_slug,brand_name,products,truth,truth_name,evidence_url,note\n';
    const line = 'x,approved,s,S,1,none,,,why\n';
    expect(() => parseBrandGold(head + line + line)).toThrow(/duplicate/);
  });
});

describe('docs/catalog/gold/brand_company.csv', () => {
  const rows = parseBrandGold(
    readFileSync(new URL('../../../docs/catalog/gold/brand_company.csv', import.meta.url), 'utf8'),
  );
  it('has about 100 rows, 40+ approved chains and both halves', () => {
    expect(rows.length).toBeGreaterThanOrEqual(100);
    expect(rows.filter((r) => r.stratum === 'approved').length).toBeGreaterThanOrEqual(40);
    expect(new Set(rows.map((r) => r.split)).size).toBe(2);
  });
  it('gives every labelled row an evidence URL or a reason', () => {
    for (const r of rows.filter((x) => x.kind !== 'unknown')) {
      expect(r.evidenceUrl || r.note, r.pairId).not.toBe('');
    }
  });
});
