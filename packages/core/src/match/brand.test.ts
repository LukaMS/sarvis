import { describe, expect, it } from 'vitest';

import { brandKeyRaw, brandWords } from '../brand.ts';
import {
  BRAND_COMPANY_SCORING as S,
  type MatchCompany,
  type MatchSubject,
  brandCompanyCandidates,
  buildBrandCompanyIndex,
  isCommonWord,
} from './brand.ts';

const co = (slug: string, name: string, over: Partial<MatchCompany> = {}): MatchCompany => ({
  id: `c-${slug}`,
  slug,
  name,
  aliases: [],
  ownedProducts: 0,
  ...over,
});

const subject = (name: string, over: Partial<MatchSubject> = {}): MatchSubject => ({
  id: `b-${name}`,
  name,
  aliases: [],
  products: 10,
  coTexts: [],
  ...over,
});

const COMPANIES = [
  co('danone', 'Danone', { ownedProducts: 50 }),
  co('jm-smucker', 'The J.M. Smucker Company', { aliases: ["Smucker's"] }),
  co('maple-leaf-foods', 'Maple Leaf Foods Inc.'),
  co('quest-nutrition', 'Quest Nutrition'),
  co('catelli', 'Catelli'),
  co('hershey', 'The Hershey Company', { ownedProducts: 300 }),
  co('general-mills', 'General Mills', { ownedProducts: 900 }),
  co('selection-co', 'Selection'),
  co('simply', 'Simply', { ownedProducts: 14 }),
  co('kraft-heinz', 'Kraft Heinz', { ownedProducts: 400 }),
];

const NAMES = [
  'Premium Selection',
  "Butcher's Selection",
  'Gold Selection',
  'Healthy Choice Simply Steamers',
  "Judy's Simply Thin",
  'Sodexo Simply To Go',
  'Two Good by Danone',
];

const index = () =>
  buildBrandCompanyIndex({
    companies: COMPANIES,
    ownedBrands: [{ name: 'Betty Crocker', aliases: [], companyId: 'c-general-mills' }],
    names: [...NAMES, ...COMPANIES.map((c) => c.name)],
  });

describe('brandWords', () => {
  it('is brandKeyRaw before the join', () => {
    for (const s of [
      'Maple Leaf Foods Inc.',
      "The President's Choice",
      'Smith & Co.',
      'Farm Boy',
    ]) {
      expect(brandWords(s).join('')).toBe(brandKeyRaw(s));
    }
    expect(brandWords('Maple Leaf Foods Inc.')).toEqual(['maple', 'leaf', 'foods']);
  });
});

describe('brandCompanyCandidates', () => {
  it('name_exact: the brand name key equals the company name key', () => {
    const [c] = brandCompanyCandidates(index(), subject('Danone'), []);
    expect(c).toMatchObject({ companyId: 'c-danone', method: 'name_exact' });
    // 0.9 plus the grocery-company bonus.
    expect(c!.score).toBe(0.95);
    expect(c!.reason).toContain('“Danone”');
  });

  it('alias_exact: a brand spelling equals a company alias', () => {
    const [c] = brandCompanyCandidates(index(), subject("Smucker's"), []);
    expect(c).toMatchObject({ companyId: 'c-jm-smucker', method: 'alias_exact', score: 0.8 });
    expect(c!.features.alias_key).toBe('smuckers');
  });

  it('name-prefix: the company is the brand plus generic words', () => {
    const [c] = brandCompanyCandidates(index(), subject('Maple Leaf'), []);
    expect(c).toMatchObject({ companyId: 'c-maple-leaf-foods', method: 'rule:name-prefix' });
    expect(c!.score).toBe(S.prefixGeneric);
    expect(c!.features.prefix_kind).toBe('company_generic');
  });

  it('name-prefix: other words score lower, and a brand starting with the company is in between', () => {
    const [q] = brandCompanyCandidates(index(), subject('Quest'), []);
    expect(q).toMatchObject({ companyId: 'c-quest-nutrition', score: S.prefixOther });
    const [c] = brandCompanyCandidates(index(), subject('Catelli Bistro'), []);
    expect(c).toMatchObject({ companyId: 'c-catelli', score: S.prefixCompanyFirst });
    expect(c!.features.prefix_kind).toBe('brand_longer');
  });

  it('name-prefix: the longest match wins', () => {
    const idx = buildBrandCompanyIndex({
      companies: [co('kraft', 'Kraft'), co('kraft-heinz', 'Kraft Heinz')],
      ownedBrands: [],
      names: [],
    });
    const out = brandCompanyCandidates(idx, subject('Kraft Heinz Dinner'), []);
    expect(out.map((c) => c.companyId)).toEqual(['c-kraft-heinz']);
  });

  it('text rule: another part names a company, scored by share of products', () => {
    const s = subject("Reese's", {
      products: 10,
      coTexts: [
        { text: "Reese's,Hershey", products: 4 },
        { text: "Reese's, Reeses", products: 2 },
      ],
    });
    const [c] = brandCompanyCandidates(index(), s, []);
    expect(c).toMatchObject({ companyId: 'c-hershey', method: 'rule:text-company' });
    expect(c!.features).toMatchObject({ text_products: 4, text_share: 0.4, text_via: 'company' });
    expect(c!.score).toBe(
      Math.round((S.textCompanyBase + S.textCompanyShare * 0.4 + S.ownsBrandsBonus) * 1000) / 1000,
    );
  });

  it('text rule: another part names an owned brand, read as its owner', () => {
    const s = subject('Dunkaroos', {
      coTexts: [{ text: 'Dunkaroos, Betty Crocker', products: 10 }],
    });
    const [c] = brandCompanyCandidates(index(), s, []);
    expect(c).toMatchObject({ companyId: 'c-general-mills', method: 'rule:text-company' });
    expect(c!.features.text_via).toBe('brand');
    expect(c!.reason).toContain('a brand owned by “General Mills”');
  });

  it('trigram hits score by similarity and fall under the floor when weak', () => {
    const idx = index();
    const strong = brandCompanyCandidates(idx, subject('Kraft-Heintz'), [
      { companyId: 'c-kraft-heinz', similarity: 0.8 },
    ]);
    expect(strong[0]).toMatchObject({ method: 'trigram' });
    const weak = brandCompanyCandidates(idx, subject('Krafty'), [
      { companyId: 'c-catelli', similarity: 0.5 },
    ]);
    expect(weak).toEqual([]);
    expect(S.trigramFactor * 0.5).toBeLessThan(S.floor);
  });

  it('keeps one row per company with the best tier, and the other tiers as features', () => {
    const [c] = brandCompanyCandidates(index(), subject('Danone'), [
      { companyId: 'c-danone', similarity: 1 },
    ]);
    expect(c!.method).toBe('name_exact');
    expect(c!.features.tiers).toBe('name_exact trigram');
    expect(c!.score).toBe(0.99); // 0.9 + one extra tier + grocery bonus, capped
  });

  it('common-word guard: one-word matches on common words are scaled down', () => {
    const idx = index();
    expect(isCommonWord(idx, ['selection'])).toBe(true);
    expect(isCommonWord(idx, ['danone'])).toBe(false); // used later in only one name
    const [c] = brandCompanyCandidates(idx, subject('Selection'), []);
    expect(c!.score).toBe(Math.round(S.name_exact * S.commonWordFactor * 1000) / 1000);
    expect(c!.features.common_word).toBe(true);
    expect(c!.reason).toContain('common-word guard');
  });

  it('common-word guard: a brand starting with a common one-word company name', () => {
    // "Simply" owns a brand with 14 products: under the 20 that make it a grocery company.
    const out = brandCompanyCandidates(index(), subject('Simply Protein'), []);
    expect(out).toEqual([]);
  });

  it('never proposes a blocked company, and keeps at most two', () => {
    const idx = buildBrandCompanyIndex({
      companies: [co('a', 'Acme'), co('b', 'Acme Foods'), co('c', 'Acme Brands')],
      ownedBrands: [],
      names: [],
    });
    const all = brandCompanyCandidates(idx, subject('Acme'), []);
    expect(all.map((c) => c.companyId)).toEqual(['c-a', 'c-b']); // c-b, c-c tie: slug order
    const blocked = brandCompanyCandidates(idx, subject('Acme'), [], new Set(['c-a']));
    expect(blocked.map((c) => c.companyId)).toEqual(['c-b', 'c-c']);
  });

  it('fits the 1 KB features limit', () => {
    const s = subject("Reese's", {
      aliases: ['Reeses Pieces'],
      coTexts: [{ text: "Reese's,Hershey", products: 4 }],
    });
    for (const c of brandCompanyCandidates(index(), s, [
      { companyId: 'c-hershey', similarity: 0.6 },
    ])) {
      expect(JSON.stringify(c.features).length).toBeLessThan(1024);
    }
  });
});
