import { describe, expect, it } from 'vitest';

import {
  NAME_RULES,
  RULE_BRAND_MAJORITY,
  applyCalibration,
  brandMajority,
  categorizeName,
  nameForRules,
  normalizeName,
  ruleKey,
} from './category-rules.ts';

// Tests use the entries as written (no calibration), so they keep testing the keywords.
const raw = applyCalibration(NAME_RULES, {});
const slugOf = (name: string) => categorizeName(name, raw)?.slug ?? null;

describe('normalizeName', () => {
  it('lower-cases, drops accents and punctuation, and spells & as and', () => {
    expect(normalizeName('Bœuf Haché Maigre!')).toBe('boeuf hache maigre');
    expect(normalizeName('Mac & Cheese  (Kraft)')).toBe('mac and cheese kraft');
  });
});

describe('nameForRules', () => {
  it('drops a flavour phrase and what follows it', () => {
    expect(nameForRules('Sweet Chili & Sour Cream Flavour')).toBe('sweet chili and');
    // Up to two words before "flavour" go with it, so "chips" goes too here.
    expect(nameForRules('Potato Chips Ranch Flavour')).toBe('potato');
    expect(nameForRules('Gouda Smoke flavoured')).toBe('gouda smoke flavoured');
  });
});

describe('categorizeName', () => {
  it('finds product forms in English and French', () => {
    expect(slugOf('Lean Ground Beef')).toBe('meat-seafood/beef/ground-beef');
    expect(slugOf('Boeuf haché ex-maigre')).toBe('meat-seafood/beef/ground-beef');
    expect(slugOf('Jus orange')).toBe('beverages/juice/orange-juice');
    expect(slugOf('Mélange à crêpes')).toBe('breakfast/pancakes-waffles/pancake-mixes');
  });

  it('lets a product form beat an ingredient', () => {
    expect(slugOf('Chicken Apple Breakfast Sausage')).toBe('meat-seafood/sausages/fresh-sausages');
    expect(slugOf('Peanut Butter Syrup')).toBe('breakfast/spreads/other-syrups');
    expect(slugOf('Chocolate Chip Ice Cream Sandwich')).toBe('frozen/desserts/novelties');
  });

  it('takes the head noun, the match that ends last, within a tier', () => {
    expect(slugOf('Triple Rich Chocolate Protein Bar')).toBe('snacks/bars/protein-bars');
    expect(slugOf('Iced Cappuccino Whey Protein')).toBe('health/sports-nutrition/protein-powder');
    expect(slugOf('Brioche Hot Dog Buns')).toBe('bakery/buns-bagels/hamburger-hot-dog-buns');
  });

  it('matches whole words only', () => {
    expect(slugOf('Hamburger helper')).toBeNull();
    expect(slugOf('Gingerbread')).toBeNull();
  });

  it('returns null for a name no entry matches', () => {
    expect(slugOf('Turtles')).toBeNull();
    expect(slugOf('')).toBeNull();
    expect(slugOf('橄榄菜')).toBeNull();
  });

  it('reports the code, tier and matched words', () => {
    const v = categorizeName('Smoked Salmon Slices', raw);
    expect(v).toMatchObject({
      slug: 'meat-seafood/seafood/smoked-fish',
      code: 10,
      tier: 1,
      matched: 'smoked salmon',
    });
  });
});

describe('applyCalibration', () => {
  const rule = NAME_RULES.find((r) => r.slug === 'frozen/desserts/ice-cream')!;
  const key = ruleKey(rule);

  it('applies an entry as written when it is not in the map', () => {
    const r = applyCalibration([rule], {}).at(0)!;
    expect(r.slug).toBe(rule.slug);
    expect(r.tier).toBe(rule.tier);
  });

  it('coarsens an entry to an ancestor, drops one set to null, and demotes one marked @2', () => {
    expect(applyCalibration([rule], { [key]: 'frozen/desserts' })[0]!.slug).toBe('frozen/desserts');
    expect(applyCalibration([rule], { [key]: null })).toHaveLength(0);
    const demoted = applyCalibration([rule], { [key]: 'frozen@2' })[0]!;
    expect([demoted.slug, demoted.tier]).toEqual(['frozen', 2]);
  });

  it('keeps every entry key unique', () => {
    const keys = NAME_RULES.map(ruleKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('name rule codes', () => {
  it('stay in the name-rule range 10–49, and the brand rule is its own code', () => {
    for (const r of NAME_RULES) expect(r.code).toBeGreaterThanOrEqual(10);
    for (const r of NAME_RULES) expect(r.code).toBeLessThanOrEqual(49);
    expect(RULE_BRAND_MAJORITY).toBe(30);
    expect(NAME_RULES.some((r) => r.code === RULE_BRAND_MAJORITY)).toBe(false);
  });
});

describe('brandMajority', () => {
  it('needs 5 products and 80% in one category', () => {
    expect(
      brandMajority(
        new Map([
          ['snacks/chips', 8],
          ['snacks/bars', 2],
        ]),
      ),
    ).toMatchObject({ slug: 'snacks/chips', share: 0.8, total: 10 });
    expect(
      brandMajority(
        new Map([
          ['snacks/chips', 7],
          ['snacks/bars', 3],
        ]),
      ),
    ).toBeNull();
    expect(brandMajority(new Map([['snacks/chips', 4]]))).toBeNull();
    expect(brandMajority(new Map())).toBeNull();
  });
});
