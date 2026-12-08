import { describe, expect, it } from 'vitest';

import { gtinNormalize } from '../gtin.ts';
import { RECEIPT_ABBREVIATIONS, expandAbbreviations } from './abbreviations.ts';
import {
  PRODUCT_AUTO_ACCEPT,
  PRODUCT_MATCH_VERSION,
  TIER_SCORES as T,
  type ProductCandidate,
  type ProductCandidateRow,
  candidateFromRow,
  candidateRequest,
  listingMatchArgs,
  matchKey,
  matchProductLines,
  prepareLine,
  rankProductMatches,
  sameWords,
  scoreProductMatch,
  sizeAgreement,
  wordsKey,
} from './product.ts';

const cand = (name: string, over: Partial<ProductCandidate> = {}): ProductCandidate => ({
  productId: `p-${name}`,
  channels: ['name'],
  name,
  nameFr: null,
  brandName: null,
  brandAliases: [],
  gtin: null,
  isGeneric: false,
  aliases: [],
  quantityText: null,
  netQuantity: null,
  netUnit: null,
  packCount: null,
  categoryId: null,
  simName: 0,
  wordSimName: 0,
  simBrandName: 0,
  wordSimBrandName: 0,
  simAlias: 0,
  ...over,
});

describe('abbreviations', () => {
  it('has unique, clean keys', () => {
    const keys = RECEIPT_ABBREVIATIONS.map((a) => a.abbr);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^[A-Z0-9]+$/);
  });

  it.each([
    [['BTRMLK'], 'buttermilk'],
    [["ZIGGY'S", 'RST', 'BF'], "ZIGGY'S roast beef"],
    [['SIGGI', 'YOG', 'RAS'], 'SIGGI yogurt raspberry'],
    [['PC', 'Organic', 'ARUGULA'], "president's choice Organic ARUGULA"],
    [['NN', 'BASIL', 'LEAVES'], 'no name BASIL LEAVES'],
    [['GM', 'NV', 'PRTN', 'GRAN'], 'GM nature valley protein granola'],
    [['STBU', 'ALM', 'OAT', 'HZL'], 'starbucks almond OAT hazelnut'],
    [['btrmlk'], 'buttermilk'],
  ])('expands %j', (tokens, expected) => {
    expect(expandAbbreviations(tokens).tokens.join(' ')).toBe(expected);
  });

  it('applies brand entries only to the first two tokens', () => {
    expect(expandAbbreviations(['CHEESE', 'SAUCE', 'PC']).tokens).toEqual([
      'CHEESE',
      'SAUCE',
      'PC',
    ]);
    expect(expandAbbreviations(['CHS', 'PC']).tokens).toEqual(['cheese', "president's choice"]);
  });

  it('expands whole tokens only', () => {
    expect(expandAbbreviations(['BFAST', 'BFF']).tokens).toEqual(['BFAST', 'BFF']);
  });

  it('reports what it expanded', () => {
    expect(expandAbbreviations(['RST', 'BF', 'DELI']).expansions).toEqual([
      { from: 'RST', to: 'roast' },
      { from: 'BF', to: 'beef' },
    ]);
  });
});

describe('prepareLine', () => {
  it('drops trailing flag tokens, the size and bare numbers', () => {
    const l = prepareLine('BLUEBERRIES 12OZ MRJ');
    expect(l.text).toBe('blueberries');
    expect(l.flags).toEqual(['MRJ']);
    expect(l.sizeText).toBe('12OZ');
    expect(l.size?.net_unit).toBe('g');
    expect(l.size?.net_quantity).toBeCloseTo(340.194);
  });

  it('keeps a flag-looking token that is the whole line', () => {
    expect(prepareLine('H').text).toBe('h');
  });

  it('reads split and multipack sizes', () => {
    expect(prepareLine('COLA 12 x 355ML').size?.net_quantity).toBe(4260);
    expect(prepareLine('MILK 2 L').size?.net_quantity).toBe(2000);
    expect(prepareLine('SIGGI YOG RAS 2 MRJ').text).toBe('siggi yogurt raspberry');
  });

  it('pulls out GTINs, adding a missing check digit', () => {
    const full = prepareLine('CHIPS 060410014332');
    expect(full.gtins).toEqual([
      { gtin: '00060410014332', printed: '060410014332', checkAdded: false },
    ]);
    expect(full.text).toBe('chips');
    const noCheck = prepareLine('CHIPS 06041001433');
    expect(noCheck.gtins).toEqual([
      { gtin: '00060410014332', printed: '06041001433', checkAdded: true },
    ]);
    expect(prepareLine('CHIPS 12345').gtins).toEqual([]);
  });

  it('expands abbreviations unless told not to', () => {
    expect(prepareLine("ZIGGY'S RST BF MRJ").text).toBe('ziggys roast beef');
    expect(prepareLine('PC Organic ARUGULA MRJ').text).toBe('presidents choice organic arugula');
    expect(prepareLine('RST BF', { expand: false }).text).toBe('rst bf');
  });

  it('matchKey drops accents, apostrophes and punctuation', () => {
    expect(matchKey("Président's Choice — Crème, 12")).toBe('presidents choice creme 12');
  });
});

describe('sizeAgreement', () => {
  const ml1000 = prepareLine('MILK 1L').size;
  it('agrees within 3%, in the same unit', () => {
    expect(sizeAgreement(ml1000, { netQuantity: 1000, netUnit: 'ml' })).toBe('agree');
    expect(sizeAgreement(ml1000, { netQuantity: 980, netUnit: 'ml' })).toBe('agree');
    expect(sizeAgreement(ml1000, { netQuantity: 2000, netUnit: 'ml' })).toBe('differ');
    expect(sizeAgreement(ml1000, { netQuantity: 1000, netUnit: 'g' })).toBe('differ');
  });
  it('is unknown when either side has no size', () => {
    expect(sizeAgreement(null, { netQuantity: 1000, netUnit: 'ml' })).toBe('unknown');
    expect(sizeAgreement(ml1000, { netQuantity: null, netUnit: null })).toBe('unknown');
  });
});

describe('scoreProductMatch tiers', () => {
  it('listing exact', () => {
    const m = scoreProductMatch(
      prepareLine('CLSO BOLOGNESE'),
      cand('Bolognese', { channels: ['listing'] }),
    );
    expect(m).toMatchObject({
      tier: 'listing_exact',
      score: T.listing_exact,
      method: 'rule:listing-exact',
    });
  });

  it('GTIN exact, and lower when the check digit was added', () => {
    const gtin = gtinNormalize('060410014332')!;
    const c = cand('Chips', { channels: ['gtin'], gtin });
    expect(scoreProductMatch(prepareLine('XX 060410014332'), c)).toMatchObject({
      tier: 'gtin_exact',
      score: T.gtin_exact,
      method: 'gtin_exact',
    });
    expect(scoreProductMatch(prepareLine('XX 06041001433'), c)?.score).toBe(T.gtin_check_added);
  });

  it('GTIN exact ignores size', () => {
    const c = cand('Milk', {
      channels: ['gtin'],
      gtin: gtinNormalize('060410014332'),
      netQuantity: 2000,
      netUnit: 'ml',
    });
    expect(scoreProductMatch(prepareLine('MILK 1L 060410014332'), c)?.score).toBe(T.gtin_exact);
  });

  it('name exact', () => {
    const m = scoreProductMatch(
      prepareLine('BTRMLK'),
      cand('Buttermilk', { simName: 1, wordSimName: 1 }),
    );
    expect(m).toMatchObject({ tier: 'name_exact', score: T.name_exact, method: 'name_exact' });
  });

  it('alias exact for a generic item', () => {
    const banana = cand('Bananas', {
      isGeneric: true,
      aliases: ['BANANA', 'BANANAS ORG'],
      simAlias: 1,
      simName: 0.6,
    });
    expect(scoreProductMatch(prepareLine('BANANA'), banana)).toMatchObject({
      tier: 'alias_exact',
      score: T.alias_exact,
      method: 'alias_exact',
    });
  });

  it('a branded product only gets alias_exact through its name', () => {
    const c = cand('Something', { aliases: ['BANANA'] });
    expect(scoreProductMatch(prepareLine('BANANA'), c)).toBeNull();
  });

  it('brand + name exact, through any brand spelling', () => {
    const c = cand('Organic Arugula', {
      brandName: "President's Choice",
      brandAliases: ['PC'],
      simBrandName: 1,
      simName: 0.5,
    });
    const m = scoreProductMatch(prepareLine('PC Organic ARUGULA MRJ'), c);
    expect(m).toMatchObject({ tier: 'brand_name_exact', score: T.brand_name_exact });
    expect(m?.reason).toContain("President's Choice");
    expect(scoreProductMatch(prepareLine('PC Organic ARUGULA', { expand: false }), c)?.tier).toBe(
      'brand_name_exact',
    );
  });

  it('words exact: the same words in another order, through brand + name', () => {
    const c = cand('Original Rice Cakes', { brandName: 'Great Value', simBrandName: 0.9 });
    const m = scoreProductMatch(prepareLine('great value rice cakes original'), c);
    expect(m).toMatchObject({
      tier: 'words_exact',
      score: T.words_exact,
      method: 'rule:words-exact',
    });
    expect(m?.reason).toContain('Great Value Original Rice Cakes');
  });

  it('words exact: a plural s and a split word', () => {
    expect(sameWords('maille cornichons aigre doux', 'maille cornichons aigres doux')).toBe(true);
    expect(
      sameWords('dairyland ultra filtered skim milk', 'dairyland ultrafiltered skim milk'),
    ).toBe(true);
    expect(wordsKey('pepsi pepsi zero')).toBe('pepsi zero');
    expect(sameWords('lean ground beef', 'extra lean ground beef')).toBe(false);
    expect(sameWords('hot salsa', 'mild salsa')).toBe(false);
    expect(sameWords('', '')).toBe(false);
  });

  it('trigram: the best similarity, × the trigram factor', () => {
    const m = scoreProductMatch(
      prepareLine('classico bolognese'),
      cand('Classico Bolognese Sauce', { simName: 0.7, wordSimName: 1 }),
    );
    expect(m).toMatchObject({ tier: 'trigram', method: 'trigram' });
    expect(m?.score).toBeCloseTo(T.trigram_factor * 0.85, 3);
    expect(m?.reason).toContain('inName');
  });

  it('trigram: word similarity alone does not reach the top', () => {
    const inside = scoreProductMatch(
      prepareLine('banana'),
      cand('Banana Bread Mix', { simName: 0.4, wordSimName: 1 }),
    );
    const close = scoreProductMatch(
      prepareLine('banana'),
      cand('Bananas', { simName: 0.75, wordSimName: 0.8 }),
    );
    expect(close!.score).toBeGreaterThan(inside!.score);
  });

  it('a brand-channel candidate scores on brand + name, and keeps its channel', () => {
    const m = scoreProductMatch(
      prepareLine('classico bolognese'),
      cand('Bolognese meat sauce', {
        channels: ['brand'],
        brandName: 'Classico',
        simName: 0.35,
        wordSimName: 0.5,
        simBrandName: 0.7,
        wordSimBrandName: 0.8,
      }),
    );
    expect(m).toMatchObject({ tier: 'trigram' });
    expect(m?.score).toBeCloseTo(T.trigram_factor * 0.75, 2);
    expect(m?.reason).toContain('inBrandName');
    expect(m?.features.channels).toEqual(['brand']);
  });

  it('null when nothing ties the line to the candidate', () => {
    expect(scoreProductMatch(prepareLine('banana'), cand('Milk'))).toBeNull();
  });

  it('the trigram tier stays under the catalog auto-accept threshold', () => {
    const m = scoreProductMatch(
      prepareLine('fruity moose gummies'),
      cand('Moose Fruity Gummy Mix', { simName: 1, wordSimName: 1 }),
    );
    expect(m?.tier).toBe('trigram');
    expect(m!.score).toBeLessThan(PRODUCT_AUTO_ACCEPT.catalog);
    expect(PRODUCT_AUTO_ACCEPT.receipt).toBeNull();
  });

  it('a size conflict takes every text tier under the auto-accept threshold', () => {
    expect(T.name_exact + T.size_differ).toBeLessThan(PRODUCT_AUTO_ACCEPT.catalog);
    expect(T.words_exact).toBeGreaterThanOrEqual(PRODUCT_AUTO_ACCEPT.catalog);
    expect(T.brand_name_exact).toBeGreaterThanOrEqual(PRODUCT_AUTO_ACCEPT.catalog);
  });

  it('size agreement raises and disagreement lowers the text tiers', () => {
    const base = { simName: 1, wordSimName: 1 };
    const agree = scoreProductMatch(
      prepareLine('BUTTERMILK 1L'),
      cand('Buttermilk', { ...base, netQuantity: 1000, netUnit: 'ml', quantityText: '1 L' }),
    );
    const differ = scoreProductMatch(
      prepareLine('BUTTERMILK 1L'),
      cand('Buttermilk', { ...base, netQuantity: 2000, netUnit: 'ml', quantityText: '2 L' }),
    );
    expect(agree!.score).toBe(Math.min(1, T.name_exact + T.size_agree));
    expect(agree!.reason).toContain('Size agrees');
    expect(differ!.score).toBeCloseTo(T.name_exact + T.size_differ, 3);
    expect(differ!.reason).toContain('Size differs (line 1L, product 2 L)');
    expect(differ!.features.size).toBe('differ');
  });

  it('keeps features under the 1 KB column limit', () => {
    const line = prepareLine('PC ORG BTRMLK CHKN BRST BNLS SKNLS RST BF GRD CHS CRM '.repeat(4));
    const m = scoreProductMatch(line, cand('x'.repeat(300), { simName: 0.5 }));
    expect(JSON.stringify(m!.features).length).toBeLessThanOrEqual(1024);
  });
});

describe('rankProductMatches', () => {
  it('orders by score, and a branded product before a generic item at the same score', () => {
    const line = prepareLine('lean ground beef');
    const generic = cand('Lean ground beef', {
      productId: 'a-generic',
      isGeneric: true,
      simName: 1,
    });
    const branded = cand('Lean Ground Beef', { productId: 'z-branded', simName: 1 });
    const other = cand('Extra Lean Ground Beef', { simName: 0.8, wordSimName: 1 });
    const ranked = rankProductMatches(line, [generic, other, branded]);
    expect(ranked.map((m) => m.productId)).toEqual(['z-branded', 'a-generic', other.productId]);
  });

  it('at the same score, an agreeing size ranks first and a differing one last', () => {
    const line = prepareLine('buttermilk 1 L');
    const sized = (id: string, q: number | null) =>
      cand('Buttermilk', {
        productId: id,
        simName: 1,
        netQuantity: q,
        netUnit: q == null ? null : 'ml',
      });
    const ranked = rankProductMatches(line, [sized('b-none', null), sized('a-agree', 1000)]);
    expect(ranked.map((m) => m.productId)).toEqual(['a-agree', 'b-none']);
  });

  it('applies the limit and drops unscored candidates', () => {
    const line = prepareLine('milk');
    const list = [cand('Milk', { simName: 1 }), cand('Chips'), cand('Milk 2%', { simName: 0.6 })];
    expect(rankProductMatches(line, list, 1).map((m) => m.candidate.name)).toEqual(['Milk']);
    expect(rankProductMatches(line, list)).toHaveLength(2);
  });
});

describe('matchProductLines', () => {
  const row = (
    ord: number,
    name: string,
    over: Partial<ProductCandidateRow> = {},
  ): ProductCandidateRow => ({
    ord,
    product_id: `p-${name}`,
    channels: ['name'],
    name,
    name_fr: null,
    brand_name: null,
    brand_aliases: null,
    gtin: null,
    is_generic: false,
    aliases: null,
    quantity_text: null,
    net_quantity: null,
    net_unit: null,
    pack_count: null,
    category_id: null,
    sim_name: 1,
    word_sim_name: 1,
    sim_brand_name: 0,
    word_sim_brand_name: 0,
    sim_alias: 0,
    ...over,
  });

  it('sends prepared lines and ranks each line’s rows in input order', async () => {
    const calls: unknown[] = [];
    const out = await matchProductLines(
      ['BTRMLK 1L MRJ', 'NOTHING HERE'],
      async (args) => {
        calls.push(args);
        return [row(1, 'Buttermilk', { net_quantity: '1000.000', net_unit: 'ml' })];
      },
      { bannerId: 'b1' },
    );
    expect(calls).toEqual([
      {
        lines: [
          { text: 'buttermilk', key: 'BTRMLK 1L MRJ', gtins: [] },
          { text: 'nothing here', key: 'NOTHING HERE', gtins: [] },
        ],
        banner_id: 'b1',
      },
    ]);
    expect(out[0]!.matches[0]).toMatchObject({
      tier: 'name_exact',
      score: T.name_exact + T.size_agree,
    });
    expect(out[1]!.matches).toEqual([]);
  });

  it('splits more than 100 lines into calls', async () => {
    let n = 0;
    const out = await matchProductLines(
      Array.from({ length: 150 }, (_, i) => `line ${i}`),
      async () => {
        n += 1;
        return [];
      },
    );
    expect(n).toBe(2);
    expect(out).toHaveLength(150);
  });

  it('candidateFromRow converts numeric strings', () => {
    expect(candidateFromRow(row(1, 'x', { net_quantity: '340.194' })).netQuantity).toBe(340.194);
  });

  it('candidateRequest keeps the raw line as the listing key', () => {
    expect(candidateRequest([prepareLine('PC MILK 1L')])).toEqual([
      { text: 'presidents choice milk', key: 'PC MILK 1L', gtins: [] },
    ]);
  });
});

describe('listingMatchArgs', () => {
  const m = scoreProductMatch(prepareLine('BTRMLK'), cand('Buttermilk', { simName: 1 }))!;
  it('pending by default', () => {
    expect(listingMatchArgs('l1', m)).toMatchObject({
      listing_id: 'l1',
      product_id: 'p-Buttermilk',
      match_method: 'name_exact',
      match_method_version: PRODUCT_MATCH_VERSION,
      status: 'pending',
      decision_method: null,
      run_id: null,
    });
  });
  it('carries a decision', () => {
    expect(listingMatchArgs('l1', m, { status: 'accepted', by: 'auto' }, 'r1')).toMatchObject({
      status: 'accepted',
      decision_method: 'auto',
      run_id: 'r1',
    });
  });
});
