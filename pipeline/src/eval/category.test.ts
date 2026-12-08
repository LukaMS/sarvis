import { describe, expect, it } from 'vitest';

import { NAME_RULES, applyCalibration } from '@sarvis/core';

import { type TagCategorised, calibrateRules, compatible, evaluateGold } from './category.ts';
import { parseCategoryGold } from './gold.ts';

const CSV = `pair_id,external_id,name,truth,note
c-001,1,Lean Ground Beef,meat-seafood/beef/ground-beef,
c-002,2,"Hot Dog, Franks",meat-seafood/sausages/hot-dogs,
c-003,3,Turtles,unknown,
c-004,4,Gummy Pizza,candy-chocolate/candy/gummies,
`;

describe('parseCategoryGold', () => {
  it('reads rows, quoted commas and unknown truths', () => {
    const rows = parseCategoryGold(CSV);
    expect(rows).toHaveLength(4);
    expect(rows[1]!.name).toBe('Hot Dog, Franks');
    expect(rows[2]!.truth).toBeNull();
    expect(['tune', 'test']).toContain(rows[0]!.split);
  });

  it('rejects a bad header, a duplicate id and an empty truth', () => {
    expect(() => parseCategoryGold('a,b\n1,2\n')).toThrow(/header/);
    expect(() => parseCategoryGold(`${CSV}c-001,9,X,snacks,\n`)).toThrow(/duplicate/);
    expect(() => parseCategoryGold(`${CSV}c-005,9,X,,\n`)).toThrow(/empty truth/);
  });
});

describe('compatible', () => {
  it('accepts a slug, its ancestors and its descendants, but not a sibling', () => {
    expect(compatible('a/b/c', 'a/b/c')).toBe(true);
    expect(compatible('a/b/c', 'a/b')).toBe(true);
    expect(compatible('a/b', 'a/b/c')).toBe(true);
    expect(compatible('a/b/c', 'a/b/d')).toBe(false);
    expect(compatible('a/bc', 'a/b')).toBe(false);
  });
});

describe('evaluateGold', () => {
  it('counts the rows a rule fired on, the right ones, and skips unknown truths', () => {
    const rep = evaluateGold(
      parseCategoryGold(CSV),
      'all',
      () => null,
      applyCalibration(NAME_RULES, {}),
    );
    expect(rep.labelled).toBe(3);
    expect(rep.unknown).toBe(1);
    expect(rep.total.fired).toBeGreaterThanOrEqual(2);
    expect(rep.wrong.map((w) => w.pairId)).toContain('c-004');
  });
});

describe('calibrateRules', () => {
  const tagged = (name: string, slug: string, n: number): TagCategorised[] =>
    Array.from({ length: n }, () => ({ name, brandId: null, slug }));

  it('keeps an entry that agrees, coarsens one that agrees only at a parent, drops the rest', () => {
    const rows = [
      ...tagged('Ketchup', 'condiments/table-condiments/ketchup', 10),
      ...tagged('Vinaigrette', 'condiments/dressings/creamy-dressing', 10),
      ...tagged('Hummus', 'snacks/chips/potato-chips', 10),
      ...tagged('Salsa', 'condiments/cooking-sauces/salsa', 2),
    ];
    const { calibration } = calibrateRules(rows);
    const byPrefix = (p: string) => Object.entries(calibration).find(([k]) => k.startsWith(p));
    expect(byPrefix('condiments/table-condiments/ketchup#')).toBeUndefined();
    expect(byPrefix('condiments/dressings/vinaigrettes#')?.[1]).toBe('condiments/dressings');
    expect(byPrefix('deli/dips/hummus#')?.[1]).toBeNull();
    // Too few products to measure: dropped.
    expect(byPrefix('condiments/cooking-sauces/salsa#')?.[1]).toBeNull();
  });
});
