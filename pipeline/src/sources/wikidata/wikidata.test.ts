// Wikidata ownership on fixtures saved from real WDQS responses (2026-11-03, CC0): a match for
// "President's Choice", "Metro", "Kellogg's" and "Kirkland", plus the five P3.12 wrong matches
// ("Beatrice", "Avril", "Co-op", "PC", "Flamingo"), the P3.12a brand-class wrong picks ("Astro",
// "Quest", "Jordans", "Chapman's"), "Oikos", "Coop", the P3.12b retail wrong picks ("Prana",
// "Best Buy") and two grocery chains ("Fresh Market", "7-Eleven") (re-saved with the 1.3.0 query,
// P3.12c), and the classes query for its candidates' classes and industries; the entities of President's Choice
// (a brand) and Metro Inc. (a business); and Loblaw Companies, read with President's Choice as a
// child (its P127 statement names Loblaw).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { type RecordKind, validateBatch } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import type { HttpClient, HttpRequest, HttpResponse } from '../../http/client.ts';
import { createLogger } from '../../log.ts';
import { type RecordWriter, runSource } from '../../runs/driver.ts';
import { createMemoryRunStore } from '../../runs/store.ts';
import type { SourceRow } from '../source.ts';
import { createWikidataSource } from './index.ts';
import {
  type Candidate,
  type Envelope,
  candidateClasses,
  classFlagsOf,
  type Statement,
  companyRelation,
  currentOwner,
  decideMatches,
  dropLongTail,
  factsOf,
  hitSteps,
  holdForeign,
  isShortBrand,
  kindOf,
  labelVariants,
  nameOf,
  nextHop,
  noFlags,
  parseEnvelope,
  pickCandidate,
  pickOwner,
  recordsOf,
  sharePctOf,
  slugOf,
  usableBrand,
  walksUp,
} from './map.ts';
import { classQuery, dateOf, entitiesQuery, literal, matchQuery, qidOf } from './sparql.ts';

const read = (name: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), 'utf8'));
const MATCH = read('fixture.match.json');
const CLASSES = read('fixture.classes.json');
const HOP0 = read('fixture.hop0.json');
const HOP1 = read('fixture.hop1.json');
const FETCHED_AT = '2026-11-03T16:30:00.000Z';
const silent = createLogger({ level: 'error', write: () => {} });

type EntitiesEnv = Extract<Envelope, { kind: 'entities' }>;
const env = (partial: Omit<EntitiesEnv, 'kind' | 'query'>): EntitiesEnv => ({
  kind: 'entities',
  query: '',
  ...partial,
});
const HOP0_ENV = env({
  hop: 0,
  items: [
    { qid: 'Q845185', brand: true, company: false, self: false, expand: true },
    { qid: 'Q1145669', brand: true, company: true, self: true, expand: true },
  ],
  children: [],
  result: HOP0,
});
const HOP1_ENV = env({
  hop: 1,
  items: [{ qid: 'Q909856', brand: false, company: true, self: false, expand: true }],
  children: [{ qid: 'Q845185', as: 'brand', pick: 'Q909856:owner@' }],
  result: HOP1,
});

describe('SPARQL helpers', () => {
  it('escapes literals and refuses a non-QID', () => {
    expect(literal('Ben "B" \\ Co', 'en')).toBe('"Ben \\"B\\" \\\\ Co"@en');
    expect(matchQuery(["Kellogg's"])).toContain(`"Kellogg's"@mul`);
    expect(() => entitiesQuery(['Q1 } DELETE'], [])).toThrow(/Not a QID/);
    expect(entitiesQuery(['Q1'], [])).not.toContain('inP127');
    expect(entitiesQuery(['Q1'], ['Q2'])).toContain('VALUES ?v { wd:Q2 }');
  });

  it('reads QIDs, dates and shares', () => {
    expect(qidOf({ type: 'uri', value: 'http://www.wikidata.org/entity/Q42' })).toBe('Q42');
    expect(qidOf({ type: 'uri', value: 'http://www.wikidata.org/entity/P31' })).toBeNull();
    expect(dateOf({ type: 'literal', value: '2009-12-01T00:00:00Z' })).toBe('2009-12-01');
    expect(dateOf({ type: 'literal', value: '+1995-00-00T00:00:00Z' })).toBe('1995-01-01');
    expect(dateOf({ type: 'bnode', value: 't1' })).toBeNull();
    expect(sharePctOf('0.037')).toBe(3.7);
    expect(sharePctOf('60')).toBe(60);
    expect(sharePctOf('150')).toBeNull();
    expect(sharePctOf(undefined)).toBeNull();
  });
});

describe('Brand strings', () => {
  it('skips placeholders and tries cheap spelling variants', () => {
    expect(['null', 'N/A', '---', '123', 'Sans marque'].filter(usableBrand)).toEqual([]);
    expect(usableBrand('T&T')).toBe(true);
    expect(labelVariants('Club house')).toEqual(['Club house', 'Club House']);
    expect(labelVariants('President’s Choice')).toEqual([
      'President’s Choice',
      "President's Choice",
    ]);
    expect(labelVariants('IGA')).toEqual(['IGA']);
  });
});

describe('Lone foreign candidate (P4.26)', () => {
  const lone = (brand: string, countries: string[], tier: 'single' | 'CA' = 'single') => ({
    brand,
    status: 'matched' as const,
    candidates: 1,
    qid: 'Q1',
    role: 'company' as const,
    tier,
    countries,
  });

  it('holds Leclerc (FR), Dairyland (AU) and Ziggys (DE) at 20+ products', () => {
    for (const [b, cc] of [
      ['Leclerc', 'FR'],
      ['Dairyland', 'AU'],
      ["Ziggy's", 'DE'],
    ] as const) {
      expect(holdForeign(lone(b, [cc]), 20).hold).toContain(b);
    }
    expect(holdForeign(lone('Nestlé', ['CH']), 5000).hold).toContain('5000 products');
  });

  it('leaves the rest as before', () => {
    expect(holdForeign(lone('Leclerc', ['FR']), 19).hold).toBeUndefined();
    expect(holdForeign(lone('Loblaws', ['CA']), 900).hold).toBeUndefined();
    expect(holdForeign(lone('Kraft', ['US']), 900).hold).toBeUndefined();
    expect(holdForeign(lone('Kraft', ['US', 'CH']), 900).hold).toBeUndefined();
    expect(holdForeign(lone('Foo', []), 900).hold).toBeUndefined();
    expect(holdForeign(lone('Foo', ['FR'], 'CA'), 900).hold).toBeUndefined();
    expect(
      holdForeign({ brand: 'x', status: 'ambiguous', candidates: 2 }, 900).hold,
    ).toBeUndefined();
  });

  it('reaches the entity step as a hold', () => {
    const d = holdForeign(lone('Leclerc', ['FR']), 100);
    expect(hitSteps([d], new Set())[0]).toMatchObject({ items: [{ qid: 'Q1', hold: d.hold }] });
    expect(hitSteps([lone('Metro', ['CA'])], new Set())[0]).toMatchObject({
      items: [{ qid: 'Q1' }],
    });
  });
});

describe('Long tail (D-158, P6.18)', () => {
  const W = 'http://www.wikidata.org/entity/';
  const lit = (value: string) => ({ type: 'literal' as const, value });
  const uri = (q: string) => ({ type: 'uri' as const, value: W + q });
  /** One match row: a lone candidate for `label` with one P31 and maybe one P452. */
  const row = (label: string, qid: string, p31: string, ind?: string) => ({
    label: { ...lit(label), 'xml:lang': 'en' },
    item: uri(qid),
    how: lit('label'),
    brand: lit('false'),
    business: lit('true'),
    p31: uri(p31),
    ...(ind ? { ind: uri(ind) } : {}),
  });
  const flags = (more: Partial<ReturnType<typeof noFlags>>) => ({ ...noFlags(), ...more });
  // Seen in the P6.8 full run: GV (venture capital), Joe's (a pub), Ensure (insurance), Thai
  // Kitchen (food brand), Whittaker's (chocolaterie), CeraVe (cosmetics industry).
  const classes = {
    Q3487908: noFlags(), // venture capital firm
    Q4201895: noFlags(), // venture capital
    Q212198: noFlags(), // pub
    Q4830453: noFlags(), // business
    Q43183: noFlags(), // insurance
    Q16323605: flags({ grocery: true }), // food brand
    Q762548: flags({ goods: true }), // chocolaterie
    Q12752882: flags({ consumer: true }), // cosmetics industry
  };
  const result = {
    results: {
      bindings: [
        row('GV', 'Q2591662', 'Q3487908', 'Q4201895'),
        row("Joe's", 'Q142558793', 'Q212198'),
        row('Ensure', 'Q142402700', 'Q4830453', 'Q43183'),
        row('Thai Kitchen', 'Q142204257', 'Q16323605'),
        row("Whittaker's", 'Q4019577', 'Q762548'),
        row('CeraVe', 'Q23731275', 'Q4830453', 'Q12752882'),
      ],
    },
  };
  const products: Record<string, number> = {
    GV: 1,
    "Joe's": 17,
    Ensure: 12,
    'Thai Kitchen': 11,
    "Whittaker's": 6,
    CeraVe: 6,
  };
  const decide = (counts: Record<string, number> = products) =>
    decideMatches(Object.keys(products), result, classes).map((d) =>
      dropLongTail(d, counts[d.brand] ?? 0),
    );

  it('drops a lone pick on < 3 products, and one with no evidence below 20 products', () => {
    expect(decide().map((d) => [d.brand, d.status, d.drop ?? null])).toEqual([
      ['GV', 'dropped', 'few-products'],
      ["Joe's", 'dropped', 'no-evidence'],
      ['Ensure', 'dropped', 'no-evidence'],
      ['Thai Kitchen', 'matched', null],
      // A food or consumer-goods class or industry counts as evidence.
      ["Whittaker's", 'matched', null],
      ['CeraVe', 'matched', null],
    ]);
  });

  it('drops any tier below 3 products, and leaves 20+ products as they were', () => {
    const big = Object.fromEntries(Object.keys(products).map((b) => [b, 20]));
    expect(decide(big).every((d) => d.status === 'matched')).toBe(true);
    // Nuts (Nestlé's bar) and Mirage came through the brand-class tier on 1 product each.
    const nuts = {
      brand: 'Nuts',
      status: 'matched' as const,
      candidates: 3,
      qid: 'Q2005613',
      tier: 'brand-class' as const,
      evidence: true,
    };
    expect(dropLongTail(nuts, 1)).toMatchObject({ status: 'dropped', drop: 'few-products' });
    // From 3 products, the other tiers need no more than they did (their own grocery evidence).
    expect(dropLongTail({ ...nuts, evidence: false }, 3)).toMatchObject({ status: 'matched' });
    const amb = { brand: 'x', status: 'ambiguous' as const, candidates: 2 };
    expect(dropLongTail(amb, 1)).toBe(amb);
  });

  it('asks the classes query for the new roots, and reads both flags', () => {
    expect(classQuery(['Q1'])).toContain('(wd:Q762548 "goods")');
    expect(classQuery(['Q1'])).toContain('(wd:Q56573357 "consumer")');
    const r = {
      results: {
        bindings: [
          { c: uri('Q762548'), flag: lit('goods') },
          { c: uri('Q12752882'), flag: lit('consumer') },
        ],
      },
    };
    expect(classFlagsOf(r, ['Q762548', 'Q12752882'])).toEqual({
      Q762548: flags({ goods: true }),
      Q12752882: flags({ consumer: true }),
    });
  });
});

describe('Kinds (P4.33)', () => {
  const W = 'http://www.wikidata.org/entity/';
  const kindOfQid = (qid: string, p31: string) =>
    kindOf(
      factsOf({
        results: {
          bindings: [
            {
              item: { type: 'uri', value: `${W}${qid}` },
              p: { type: 'uri', value: 'P31' },
              v: { type: 'uri', value: `${W}${p31}` },
            },
          ],
        },
      }).get(qid) ??
        (() => {
          throw new Error('no facts');
        })(),
    );

  it('reads a family and a royal family as individuals (Sobey, Cargill, Morocco)', () => {
    expect(kindOfQid('Q100001', 'Q8436')).toBe('individual');
    expect(kindOfQid('Q100002', 'Q2006518')).toBe('individual');
  });

  it('reads a foundation as a nonprofit (Olvi, Carlsberg)', () => {
    expect(kindOfQid('Q100005', 'Q157031')).toBe('nonprofit');
  });

  it('leaves a person as an individual and a business as a company', () => {
    expect(kindOfQid('Q100003', 'Q5')).toBe('individual');
    expect(kindOfQid('Q100004', 'Q4830453')).toBe('company');
  });
});

describe('Matching', () => {
  // A business in a grocery trade by default; `brand` makes it a grocery brand-class item instead.
  const c = (
    qid: string,
    countries: string[],
    brand = false,
    more: Partial<Candidate> = {},
  ): Candidate => ({
    qid,
    countries,
    brand,
    business: !brand,
    excluded: false,
    trade: !brand,
    grocery: brand,
    retail: false,
    store: false,
    goods: false,
    ...more,
  });

  it('picks by tier, and only when one candidate is in the tier', () => {
    expect(pickCandidate([c('Q1', ['FR'])])).toMatchObject({ tier: 'single' });
    expect(pickCandidate([c('Q1', ['US']), c('Q2', ['CA'])]).pick?.qid).toBe('Q2');
    expect(pickCandidate([c('Q1', ['US']), c('Q2', [], true)]).pick?.qid).toBe('Q2');
    expect(pickCandidate([c('Q1', ['GB']), c('Q2', ['US'])])).toMatchObject({ tier: 'US' });
    // Two Canadian candidates: the CA tier can't decide, so nothing is picked.
    expect(pickCandidate([c('Q1', ['CA']), c('Q2', ['CA']), c('Q3', [], true)]).pick).toBeNull();
    expect(pickCandidate([c('Q1', ['GB']), c('Q2', ['DE'])]).pick).toBeNull();
    expect(pickCandidate([]).pick).toBeNull();
  });

  it('never picks an excluded class, and an excluded one still blocks `single`', () => {
    const town = c('Q9', ['FR'], false, { excluded: true, trade: false });
    expect(pickCandidate([town]).pick).toBeNull();
    // Avril: a French commune and a French chain. The chain isn't the only candidate, and it
    // isn't North American, so nothing is picked.
    expect(pickCandidate([town, c('Q2', ['FR'], true)]).pick).toBeNull();
    expect(pickCandidate([town, c('Q2', ['CA'])])).toMatchObject({ tier: 'CA' });
  });

  it('takes only North American brand-class items, and needs trade for a country tier', () => {
    // Beatrice / Co-op: the only brand-class item is British.
    expect(
      pickCandidate([c('Q1', ['US']), c('Q2', ['US']), c('Q3', ['GB'], true)]).pick,
    ).toBeNull();
    expect(pickCandidate([c('Q1', ['GB']), c('Q3', [], true)])).toMatchObject({
      tier: 'brand-class',
    });
    // Kirkland: a US law firm (no grocery trade) doesn't win the US tier.
    const firm = c('Q1', ['US'], false, { trade: false });
    expect(pickCandidate([firm, c('Q2', ['GB'])]).pick).toBeNull();
    expect(pickCandidate([firm, c('Q2', ['GB']), c('Q3', ['US'])])).toMatchObject({ tier: 'US' });
    // A Canadian projector maker loses to nothing; a Canadian brand wins.
    expect(pickCandidate([c('Q1', ['CA'], false, { trade: false }), c('Q2', ['GB'])]).pick).toBe(
      null,
    );
    expect(pickCandidate([c('Q1', ['CA'], true), c('Q2', ['GB'])])).toMatchObject({ tier: 'CA' });
  });

  it('needs a grocery brand class or a grocery trade after `single` (P3.12b)', () => {
    // Quest: a plain-brand cigarette item isn't a grocery brand; nothing else is either.
    const plain = (qid: string, countries: string[]) => c(qid, countries, true, { grocery: false });
    expect(pickCandidate([plain('Q1', []), c('Q2', ['GB'])]).pick).toBeNull();
    // Astro, Jordans: a US brand the brand-class tier rejects doesn't come back in the US tier.
    expect(pickCandidate([plain('Q1', ['US']), c('Q2', ['GB'])]).pick).toBeNull();
    // Chapman's: the same for a CA or US brand-class store chain with no grocery trade.
    expect(pickCandidate([plain('Q1', ['CA']), plain('Q2', ['US'])]).pick).toBeNull();
    // A grocery brand beside a plain one wins the brand-class tier (Oikos, Mars).
    expect(pickCandidate([plain('Q1', []), c('Q2', [], true)])).toMatchObject({
      tier: 'brand-class',
      pick: { qid: 'Q2' },
    });
    // A brand-class item with a grocery trade counts (Fresh Market, 7-Eleven).
    expect(
      pickCandidate([c('Q1', [], true, { grocery: false, trade: true }), c('Q2', ['GB'])]),
    ).toMatchObject({ tier: 'brand-class', pick: { qid: 'Q1' } });
    // The only candidate needs no evidence.
    expect(pickCandidate([plain('Q1', ['FR'])])).toMatchObject({ tier: 'single' });
  });

  it('counts bare retail only on a grocery store chain (P3.12c)', () => {
    // Prana, Best Buy: brand/business items whose only industry is retail.
    const shop = (qid: string, more: Partial<Candidate> = {}) =>
      c(qid, ['US'], true, { grocery: false, retail: true, ...more });
    expect(pickCandidate([shop('Q1'), c('Q2', ['GB'])]).pick).toBeNull();
    // Eden: an e-commerce company doesn't win the US tier either.
    expect(
      pickCandidate([c('Q1', ['US'], false, { trade: false, retail: true }), c('Q2', ['GB'])]).pick,
    ).toBeNull();
    // The Fresh Market, 7-Eleven, Safeway Canada: retail on a supermarket or convenience chain.
    expect(pickCandidate([shop('Q1', { store: true }), c('Q2', ['GB'])])).toMatchObject({
      tier: 'brand-class',
      pick: { qid: 'Q1' },
    });
    // Mars: a supermarket chain with no industry at all isn't evidence, so the food brand wins.
    const chain = c('Q3', ['US'], false, { trade: false, store: true });
    expect(pickCandidate([chain, c('Q4', [], true)])).toMatchObject({ pick: { qid: 'Q4' } });
  });

  it('counts a country without an ISO code as not North American', () => {
    // Coop: a Dutch chain whose P17 is Q55 Netherlands, which has no P297.
    expect(pickCandidate([c('Q1', ['??'], true), c('Q2', ['GB'])]).pick).toBeNull();
    expect(matchQuery(['Coop'])).toContain('COALESCE(?code, "??")');
  });

  it('decides each brand string from a real match result', () => {
    const d = decideMatches(
      [
        "President's Choice",
        'Metro',
        "Kellogg's",
        'Kirkland',
        'Beatrice',
        'Avril',
        'Co-op',
        'PC',
        'Flamingo',
        'Astro',
        'Quest',
        'Jordans',
        "Chapman's",
        'Oikos',
        'Coop',
        'Prana',
        'Best Buy',
        'Fresh Market',
        '7-Eleven',
        'Nope',
      ],
      MATCH,
      classFlagsOf(CLASSES, candidateClasses(MATCH)),
    );
    expect(
      d.map((x) => [x.brand, x.status, x.qid ?? null, x.role ?? null, x.tier ?? null]),
    ).toEqual([
      ["President's Choice", 'matched', 'Q845185', 'brand', 'single'],
      ['Metro', 'matched', 'Q1145669', 'company', 'CA'],
      ["Kellogg's", 'matched', 'Q130326112', 'brand', 'brand-class'],
      ['Kirkland', 'ambiguous', null, null, null],
      // The five P3.12 wrong matches: a GB magazine (now excluded) beside two US towns; a French
      // chain beside a commune; the UK Co-operative Group; The Canadian Press by its alias "PC";
      // a publisher.
      ['Beatrice', 'unmatched', null, null, null],
      ['Avril', 'ambiguous', null, null, null],
      ['Co-op', 'ambiguous', null, null, null],
      ['PC', 'unmatched', null, null, null],
      ['Flamingo', 'unmatched', null, null, null],
      // The P3.12a brand-class wrong picks: a US gas station chain, a cigarette brand, Air
      // Jordan, a US department store chain. None is a grocery brand or in a grocery trade.
      ['Astro', 'ambiguous', null, null, null],
      ['Quest', 'ambiguous', null, null, null],
      ['Jordans', 'ambiguous', null, null, null],
      ["Chapman's", 'ambiguous', null, null, null],
      // A yogurt food brand beside a plain brand; a Dutch chain (no ISO code) among nine more.
      ['Oikos', 'matched', 'Q137798516', 'brand', 'brand-class'],
      ['Coop', 'ambiguous', null, null, null],
      // A clothing and an electronics retailer (P452 retail only); two grocery chains with the
      // same P452 that are supermarket or convenience store chains.
      ['Prana', 'ambiguous', null, null, null],
      ['Best Buy', 'ambiguous', null, null, null],
      ['Fresh Market', 'matched', 'Q7735265', 'company', 'brand-class'],
      ['7-Eleven', 'matched', 'Q259340', 'company', 'brand-class'],
      ['Nope', 'unmatched', null, null, null],
    ]);
    expect(d[1]?.candidates).toBeGreaterThan(10);
    // "PC" is an alias of The Canadian Press, and a 2-letter string matches labels only.
    expect(d[7]?.candidates).toBe(0);
    expect(isShortBrand('PC')).toBe(true);
    expect(isShortBrand('M&M')).toBe(true);
    expect(isShortBrand('IGA')).toBe(false);
  });

  it('flags excluded classes and grocery trades from a real classes result', () => {
    const used = candidateClasses(MATCH);
    const flags = classFlagsOf(CLASSES, used);
    expect(Object.keys(flags)).toHaveLength(used.length);
    expect(flags.Q2085381).toMatchObject({ excluded: true, trade: false, grocery: false }); // publisher
    expect(flags.Q15127012?.excluded).toBe(true); // town in the United States
    expect(flags.Q41298?.excluded).toBe(true); // magazine
    expect(flags.Q126793).toEqual({ ...noFlags(), retail: true }); // retail
    expect(flags.Q4830453).toEqual(noFlags()); // business
    expect(flags.Q16323605).toEqual({ ...noFlags(), grocery: true }); // food brand
    // supermarket chain; also under retail chain, but `retail` is read from P452 values only.
    expect(flags.Q18043413).toMatchObject({ store: true, grocery: false, trade: false });
    expect(flags.Q180846?.trade).toBe(true); // supermarket (an industry)
    // Without the flags the publisher comes back (Beatrice stays out: its towns aren't a trade).
    const bare = decideMatches(['Flamingo', 'Beatrice'], MATCH);
    expect(bare.map((x) => x.status)).toEqual(['matched', 'ambiguous']);
    expect(classQuery(['Q1'])).toContain('(wd:Q486972 "excluded")');
    expect(classQuery(['Q1'])).toContain('(wd:Q16323605 "grocery")');
    expect(classQuery(['Q1'])).toContain('(wd:Q126793 "retail")');
    expect(classQuery(['Q1'])).toContain('(wd:Q18043413 "store")');
  });
});

describe('Entities', () => {
  it('folds a statement and names items in the preferred language', () => {
    const facts = factsOf(HOP1);
    const loblaw = facts.get('Q909856');
    expect(loblaw && nameOf(loblaw)).toBe('Loblaw Companies');
    // P127 and P749 both name George Weston (Q833217).
    expect(loblaw?.owners.map((s) => [s.prop, s.other])).toEqual([
      ['P127', 'Q833217'],
      ['P749', 'Q833217'],
    ]);
    expect(loblaw?.inbound.map((s) => [s.prop, s.other])).toEqual([['P127', 'Q845185']]);
    expect(slugOf('羅布勞公司', 'Q909856')).toBe('q909856');
  });

  it('writes a brand, a business as company + own brand, and valid records', () => {
    const r = recordsOf(HOP0_ENV, FETCHED_AT);
    expect(r.brands.map((b) => [b.slug, b.name, b.wikidata_qid])).toEqual([
      ['presidents-choice', "President's Choice", 'Q845185'],
      ['metro', 'Metro', 'Q1145669'],
    ]);
    expect(r.companies).toHaveLength(1);
    expect(r.companies[0]).toMatchObject({
      slug: 'metro',
      name: 'Metro',
      kind: 'company',
      country: 'CA',
      wikidata_qid: 'Q1145669',
      wikipedia_title: 'Metro Inc.',
      sec_cik: '0001718420',
      website: 'https://www.metro.ca/en',
      source_url: 'https://www.wikidata.org/wiki/Q1145669',
      source_key: 'wikidata',
      method: 'api',
      method_version: 'wikidata@1.9.0',
      fetched_at: FETCHED_AT,
    });
    expect(r.brandEdges).toEqual([
      expect.objectContaining({
        brand_qid: 'Q1145669',
        company_qid: 'Q1145669',
        relation: 'owner',
      }),
    ]);
    expect(r.companyEdges).toEqual([]);
    for (const [kind, records] of [
      ['company', r.companies],
      ['brand', r.brands],
      ['brand_ownership', r.brandEdges],
    ] as [RecordKind, unknown[]][]) {
      expect(validateBatch(kind, records).stats.invalid).toBe(0);
    }
  });

  it('writes the edge from the previous hop once its owner is written', () => {
    const r = recordsOf(HOP1_ENV, FETCHED_AT);
    expect(r.companies.map((x) => [x.slug, x.wikidata_qid])).toEqual([
      ['loblaw-companies', 'Q909856'],
    ]);
    expect(r.brandEdges).toEqual([
      expect.objectContaining({
        brand_qid: 'Q845185',
        company_qid: 'Q909856',
        relation: 'owner',
        valid_from: null,
        valid_to: null,
        source_url: 'https://www.wikidata.org/wiki/Q845185#P127',
      }),
    ]);
    expect(r.brandEdges[0]).not.toHaveProperty('auto_hold');
    expect(validateBatch('brand_ownership', r.brandEdges).stats.invalid).toBe(0);
    // An envelope from before 1.4.0 has no pick: its current owner edges are held.
    const old = recordsOf({ ...HOP1_ENV, children: [{ qid: 'Q845185', as: 'brand' }] }, FETCHED_AT);
    expect(old.brandEdges[0]).toMatchObject({ auto_hold: true });
  });

  it('holds the edges of a held child and queues one note (P4.26)', () => {
    const note = 'Check it.';
    const held = recordsOf(
      {
        ...HOP1_ENV,
        children: HOP1_ENV.children.map((ch) => ({ ...ch, hold: note })),
      },
      FETCHED_AT,
    );
    expect(held.brandEdges[0]).toMatchObject({ auto_hold: true, review_reason: note });
    expect(validateBatch('brand_ownership', held.brandEdges).stats.invalid).toBe(0);
    // A business-class match carries the note on its self edge, and its owner edge stays quiet.
    const self = recordsOf(
      {
        ...HOP0_ENV,
        items: HOP0_ENV.items.map((i) => (i.self ? { ...i, hold: note } : i)),
      },
      FETCHED_AT,
    );
    expect(self.brandEdges[0]).toMatchObject({ auto_hold: true, review_reason: note });
    const quiet = recordsOf(
      {
        ...HOP1_ENV,
        children: HOP1_ENV.children.map((ch) => ({ ...ch, hold: note, quiet: true })),
      },
      FETCHED_AT,
    );
    expect(quiet.brandEdges[0]).toMatchObject({ auto_hold: true });
    expect(quiet.brandEdges[0]).not.toHaveProperty('review_reason');
  });

  // P5B.12: the hold was set on the hop-0 item but never passed to its owners' step, so a
  // brand-class match (IGA → the Australian item → Metcash) had its owner edge approved.
  it('carries a held match into the next hop, noted for a brand and quiet for a business', () => {
    const note = 'Check it.';
    const held = {
      ...HOP0_ENV,
      items: HOP0_ENV.items.map((i) => ({ ...i, hold: note })),
    };
    const [step] = nextHop(held, new Set());
    expect(step).toMatchObject({ kind: 'entities', hop: 1 });
    const children = step!.kind === 'entities' ? step!.children : [];
    expect(children).toContainEqual({
      qid: 'Q845185',
      as: 'brand',
      pick: 'Q909856:owner@',
      hold: note,
    });
    // An unheld match passes nothing on.
    const [plain] = nextHop(HOP0_ENV, new Set());
    expect(plain!.kind === 'entities' && plain!.children[0]).not.toHaveProperty('hold');
    // The owner's response then holds the brand's edge and carries the note.
    const owners = recordsOf(
      { ...HOP1_ENV, children: children.filter((c) => c.qid === 'Q845185') },
      FETCHED_AT,
    );
    expect(owners.brandEdges[0]).toMatchObject({ auto_hold: true, review_reason: note });
  });

  it('walks owners one hop at a time, each item once', () => {
    const expanded = new Set(['Q845185', 'Q1145669']);
    expect(nextHop(HOP0_ENV, expanded)).toEqual([
      {
        kind: 'entities',
        hop: 1,
        items: [{ qid: 'Q909856', brand: false, company: true, self: false, expand: true }],
        children: [{ qid: 'Q845185', as: 'brand', pick: 'Q909856:owner@' }],
      },
    ]);
    // Loblaw's P127 and P749 name one parent: one item, Loblaw as its company child.
    expect(nextHop(HOP1_ENV, expanded)).toEqual([
      {
        kind: 'entities',
        hop: 2,
        items: [{ qid: 'Q833217', brand: false, company: true, self: false, expand: true }],
        children: [{ qid: 'Q909856', as: 'company', pick: 'Q833217:subsidiary@' }],
      },
    ]);
    // Already walked: still read (for the edge), not walked again.
    expect(nextHop(HOP1_ENV, expanded)[0]).toMatchObject({ items: [{ expand: false }] });
    expect(nextHop({ ...HOP1_ENV, hop: 5 }, new Set())).toEqual([]);
  });

  it('maps shares to relations and stops at minority and ended owners', () => {
    const s = (sharePct: number | null, end: string | null = null): Statement => ({
      prop: 'P127',
      other: 'Q1',
      rank: 'normal',
      start: null,
      end,
      sharePct,
    });
    expect([null, 100, 60, 3.7].map((p) => companyRelation(s(p)))).toEqual([
      'subsidiary',
      'subsidiary',
      'majority_stake',
      'minority_stake',
    ]);
    expect(walksUp(s(60), 'company')).toBe(true);
    expect(walksUp(s(3.7), 'company')).toBe(false);
    expect(walksUp(s(3.7), 'brand')).toBe(true);
    expect(walksUp(s(null, '2020-01-01'), 'company')).toBe(false);
  });

  it('chunks hits and marks a business as its own brand', () => {
    const steps = hitSteps(
      [
        { brand: 'a', status: 'matched', candidates: 1, qid: 'Q1', role: 'brand' },
        { brand: 'b', status: 'matched', candidates: 1, qid: 'Q2', role: 'company' },
        { brand: 'c', status: 'matched', candidates: 1, qid: 'Q3', role: 'brand' },
      ],
      new Set(['Q3']),
      2,
    );
    expect(steps.map((s) => (s.kind === 'entities' ? s.items : []))).toEqual([
      [
        { qid: 'Q1', brand: true, company: false, self: false, expand: true },
        { qid: 'Q2', brand: true, company: true, self: true, expand: true },
      ],
      [{ qid: 'Q3', brand: true, company: false, self: false, expand: false }],
    ]);
  });
});

describe('One current owner (D-054)', () => {
  const st = (
    other: string,
    o: Partial<Pick<Statement, 'rank' | 'start' | 'end' | 'sharePct' | 'prop'>> = {},
  ): Statement => ({
    prop: 'P127',
    other,
    rank: 'normal',
    start: null,
    end: null,
    sharePct: null,
    ...o,
  });

  it('picks the only current owner, and none when there is none', () => {
    expect(pickOwner('Q9', [st('Q1')], 'brand')).toBe('Q1:owner@');
    expect(pickOwner('Q9', [st('Q1', { end: '2018-01-01' })], 'brand')).toBeNull();
    expect(pickOwner('Q9', [st('Q9')], 'brand')).toBeNull();
    expect(pickOwner('Q9', [], 'brand')).toBeNull();
  });

  it('settles two owners by rank, then by the latest start', () => {
    // Becel: Unilever (normal, no start) and Flora Food Group (preferred).
    expect(pickOwner('Q9', [st('Q1'), st('Q2', { rank: 'preferred' })], 'brand')).toBe('Q2:owner@');
    // Rank wins over a later start.
    const ranked = [
      st('Q1', { start: '2020-01-01' }),
      st('Q2', { rank: 'preferred', start: '2001-01-01' }),
    ];
    expect(pickOwner('Q9', ranked, 'brand')).toBe('Q2:owner@2001-01-01');
    // Same rank: the latest start, and a dated statement beats an undated one.
    const dated = [st('Q1', { start: '2010-05-01' }), st('Q2', { start: '2018-07-02' })];
    expect(pickOwner('Q9', dated, 'brand')).toBe('Q2:owner@2018-07-02');
    const undated = [st('Q1'), st('Q2', { start: '1999-01-01' })];
    expect(pickOwner('Q9', undated, 'brand')).toBe('Q2:owner@1999-01-01');
  });

  it('leaves a tie unpicked, but one owner named twice is no tie', () => {
    expect(pickOwner('Q9', [st('Q1'), st('Q2')], 'brand')).toBeNull();
    const sameStart = [st('Q1', { start: '2015-01-01' }), st('Q2', { start: '2015-01-01' })];
    expect(pickOwner('Q9', sameStart, 'brand')).toBeNull();
    expect(pickOwner('Q9', [st('Q1'), st('Q1', { prop: 'P749' })], 'company')).toBe(
      'Q1:subsidiary@',
    );
  });

  it('ignores ended edges and, for a company, minority stakes', () => {
    const mixed = [st('Q1', { end: '2018-01-01' }), st('Q2'), st('Q3', { sharePct: 20 })];
    expect(pickOwner('Q9', mixed, 'company')).toBe('Q2:subsidiary@');
    // A brand's owners are all owners, whatever the share.
    expect(pickOwner('Q9', [st('Q2'), st('Q3', { sharePct: 20 })], 'brand')).toBeNull();
    expect(pickOwner('Q9', [st('Q3', { sharePct: 60 })], 'company')).toBe('Q3:majority_stake@');
  });

  // An entities response for owners Q1–Q3 with inbound statements from brand Q10 and company Q20.
  const uri = (q: string) => ({
    type: 'uri' as const,
    value: `http://www.wikidata.org/entity/${q}`,
  });
  const lit = (value: string) => ({ type: 'literal' as const, value });
  const label = (q: string) => ({
    item: uri(q),
    p: lit('label'),
    v: { type: 'literal' as const, value: `Owner ${q}`, 'xml:lang': 'en' },
  });
  let n = 0;
  const inbound = (
    owner: string,
    child: string,
    o: {
      rank?: 'Preferred' | 'Normal';
      start?: string;
      end?: string;
      unknownEnd?: boolean;
      share?: string;
    } = {},
  ) => ({
    item: uri(owner),
    p: lit('inP127'),
    v: uri(child),
    st: { type: 'uri' as const, value: `http://www.wikidata.org/entity/statement/S${++n}` },
    rank: { type: 'uri' as const, value: `http://wikiba.se/ontology#${o.rank ?? 'Normal'}Rank` },
    ...(o.start ? { start: lit(`+${o.start}T00:00:00Z`) } : {}),
    ...(o.end ? { end: lit(`+${o.end}T00:00:00Z`) } : {}),
    // WDQS gives an "unknown value" qualifier as a genid IRI (checked 2026-12-13, P5B.12).
    ...(o.unknownEnd
      ? {
          end: {
            type: 'uri' as const,
            value: 'http://www.wikidata.org/.well-known/genid/afadf48b9dcaf1a67705809b9f5c6705',
          },
        }
      : {}),
    ...(o.share ? { share: lit(o.share) } : {}),
  });
  const owners = ['Q1', 'Q2', 'Q3'];
  const OWNERS_ENV = env({
    hop: 1,
    items: owners.map((qid) => ({ qid, brand: false, company: true, self: false, expand: false })),
    children: [
      // Brand Q10: Q1 sold it in 2018 (history), Q2 owns it now (preferred), Q3 is outdated.
      { qid: 'Q10', as: 'brand', pick: 'Q2:owner@2018-01-01' },
      // Company Q20: Q1 and Q2 tie as parents; Q3 holds a minority stake.
      { qid: 'Q20', as: 'company', pick: null },
    ],
    result: {
      results: {
        bindings: [
          ...owners.map(label),
          inbound('Q1', 'Q10', { start: '1990-01-01', end: '2018-01-01' }),
          inbound('Q2', 'Q10', { rank: 'Preferred', start: '2018-01-01' }),
          inbound('Q3', 'Q10'),
          inbound('Q1', 'Q20'),
          inbound('Q2', 'Q20'),
          inbound('Q3', 'Q20', { share: '0.2' }),
        ],
      },
    },
  });

  it('holds every current owner edge except the pick, and approves history', () => {
    const r = recordsOf(OWNERS_ENV, FETCHED_AT);
    const brand = r.brandEdges.map((e) => [e.company_qid, e.valid_to ?? null, !!e.auto_hold]);
    expect(brand).toEqual([
      ['Q1', '2018-01-01', false], // ended: approved as history
      ['Q2', null, false], // the pick
      ['Q3', null, true], // a current owner that lost
    ]);
    const company = r.companyEdges.map((e) => [e.parent_company_qid, e.relation, !!e.auto_hold]);
    expect(company).toEqual([
      ['Q1', 'subsidiary', true], // tie
      ['Q2', 'subsidiary', true], // tie
      ['Q3', 'minority_stake', false], // not an owner under the index: approved
    ]);
    expect(validateBatch('brand_ownership', r.brandEdges).stats.invalid).toBe(0);
    expect(validateBatch('company_ownership', r.companyEdges).stats.invalid).toBe(0);
  });

  // P5B.12: an end date of "unknown value" read as no end, so a former owner came out current.
  it('treats an unknown end as ended: not picked, not walked, held with a note', () => {
    const facts = factsOf({
      results: {
        bindings: [
          {
            ...inbound('Q1', 'Q10', { unknownEnd: true }),
            item: uri('Q10'),
            p: lit('P127'),
            v: uri('Q1'),
          },
          { ...inbound('Q2', 'Q10'), item: uri('Q10'), p: lit('P127'), v: uri('Q2') },
        ],
      },
    });
    const statements = facts.get('Q10')!.owners;
    expect(statements.map((s) => [s.other, s.end, !!s.endUnknown])).toEqual([
      ['Q1', null, true],
      ['Q2', null, false],
    ]);
    expect(currentOwner(statements[0]!, 'brand')).toBe(false);
    expect(walksUp(statements[0]!, 'company')).toBe(false);
    // Without it, Q2 is the only current owner rather than a tie.
    expect(pickOwner('Q10', statements, 'brand')).toBe('Q2:owner@');

    const r = recordsOf(
      env({
        hop: 1,
        items: [{ qid: 'Q1', brand: false, company: true, self: false, expand: false }],
        children: [
          { qid: 'Q10', as: 'brand', pick: 'Q2:owner@' },
          { qid: 'Q20', as: 'company', pick: null },
        ],
        result: {
          results: {
            bindings: [
              label('Q1'),
              inbound('Q1', 'Q10', { unknownEnd: true }),
              inbound('Q1', 'Q20', { unknownEnd: true, start: '1990-01-01' }),
            ],
          },
        },
      }),
      FETCHED_AT,
    );
    expect(r.brandEdges[0]).toMatchObject({
      company_qid: 'Q1',
      valid_to: null,
      auto_hold: true,
      review_reason: expect.stringContaining('unknown'),
    });
    expect(r.companyEdges[0]).toMatchObject({
      parent_company_qid: 'Q1',
      valid_from: '1990-01-01',
      valid_to: null,
      auto_hold: true,
      review_reason: expect.stringContaining('unknown'),
    });
    expect(validateBatch('brand_ownership', r.brandEdges).stats.invalid).toBe(0);
    expect(validateBatch('company_ownership', r.companyEdges).stats.invalid).toBe(0);
  });
});

describe('Wikidata source run', () => {
  const SOURCE_ROW: SourceRow = {
    id: '00000000-0000-4000-8000-000000000017',
    key: 'wikidata',
    verdict: 'use',
    enabled: true,
    rate_limit_per_sec: 1,
  };
  const EMPTY = { head: { vars: [] }, results: { bindings: [] } };

  function fakeHttp(requests: HttpRequest[], failMatch?: number): HttpClient {
    let matches = 0;
    return {
      async request(req) {
        requests.push(req);
        const q = new URLSearchParams(req.body ?? '').get('query') ?? '';
        if (q.includes('VALUES ?label') && ++matches === failMatch) throw new Error('HTTP 500');
        const items = /VALUES \?item \{([^}]*)\}/.exec(q)?.[1] ?? '';
        const body = q.includes('VALUES ?label')
          ? MATCH
          : q.includes('VALUES (?root ?flag)')
            ? CLASSES
            : items.includes('wd:Q845185')
              ? HOP0
              : items.includes('wd:Q909856')
                ? HOP1
                : EMPTY;
        return {
          url: req.url,
          status: 200,
          headers: {},
          body: JSON.stringify(body),
          fetchedAt: FETCHED_AT,
          cache: null,
        } as HttpResponse;
      },
      get: () => Promise.reject(new Error('unused')),
      stream: () => Promise.reject(new Error('unused')),
      download: () => Promise.reject(new Error('unused')),
    };
  }

  const BRANDS = [
    { brand: "President's Choice", products: 1820 },
    { brand: 'null', products: 10 },
    { brand: 'Metro', products: 384 },
    { brand: 'Kirkland', products: 758 },
  ];

  async function run(
    sampleSize: number | null,
    labelsPerQuery?: number,
    failMatch?: number,
    brands = BRANDS,
  ) {
    const store = createMemoryRunStore({ sources: [SOURCE_ROW] });
    const written: { kind: RecordKind; records: unknown[] }[] = [];
    const writerOf = (kind: RecordKind): RecordWriter<RecordKind> => ({
      async upsert(records) {
        written.push({ kind, records });
        return {
          inserted: records.length,
          updated: 0,
          unchanged: 0,
          skipped_locked: 0,
          rejected: [],
        };
      },
    });
    const raws: string[] = [];
    const requests: HttpRequest[] = [];
    const result = await runSource(
      createWikidataSource({
        endpoint: 'https://wdqs.example/sparql',
        labelsPerQuery,
        loadBrands: async () => brands,
      }),
      {
        mode: sampleSize === null ? 'full' : 'sample',
        sampleSize,
        trigger: 'cli',
        politenessDelayMs: 0,
      },
      {
        store,
        writer: writerOf('company'),
        writerFor: writerOf,
        raw: () => ({
          store: async (seq, input) => {
            raws.push(input.body);
            return { id: `raw-${seq}` };
          },
        }),
        http: fakeHttp(requests, failMatch),
        log: silent,
      },
    );
    return { result, store, raws, requests, written };
  }

  it('matches, walks two hops and writes entities before their edges', async () => {
    const { result, raws, requests, written } = await run(null);
    expect(result.status).toBe('completed');
    // match, classes, hop 0, hop 1 (Loblaw), hop 2 (George Weston: no facts in the fake).
    expect(requests).toHaveLength(5);
    expect(requests.every((r) => r.method === 'POST')).toBe(true);
    expect(raws.map((b) => parseEnvelope(b).kind)).toEqual([
      'match',
      'entities',
      'entities',
      'entities',
    ]);
    expect(written.map((w) => [w.kind, w.records.length])).toEqual([
      ['company', 1], // Metro
      ['brand', 2], // President's Choice, Metro
      ['brand_ownership', 1], // Metro → Metro
      ['company', 1], // Loblaw
      ['brand_ownership', 1], // President's Choice → Loblaw
    ]);
    expect(result.counts).toMatchObject({ fetched: 6, valid: 6, invalid: 0, inserted: 6 });
  });

  it('counts a sample in matched brand items, not records', async () => {
    const { result, requests, written } = await run(1);
    expect(result.status).toBe('completed');
    // One item (President's Choice), and the whole walk above it.
    expect(written.filter((w) => w.kind === 'brand').flatMap((w) => w.records)).toHaveLength(1);
    expect(written.map((w) => w.kind)).toEqual(['brand', 'company', 'brand_ownership']);
    expect(requests).toHaveLength(5);
  });

  it('asks for each class once per run, and stores the flags each batch used', async () => {
    // One string per match query: three match batches, but the classes are asked only once.
    const { requests, raws } = await run(null, 1);
    const bodies = requests.map((r) => new URLSearchParams(r.body ?? '').get('query') ?? '');
    expect(bodies.filter((q) => q.includes('VALUES ?label'))).toHaveLength(3);
    expect(bodies.filter((q) => q.includes('VALUES (?root ?flag)'))).toHaveLength(1);
    const matches = raws.map(parseEnvelope).filter((e) => e.kind === 'match');
    expect(matches.map((e) => e.classQueries.length)).toEqual([1, 0, 0]);
    // Each envelope carries the flags it used, so a decision can be re-checked from storage.
    for (const e of matches) expect(Object.keys(e.classes)).toEqual(candidateClasses(e.result));
  });

  it('drops a long-tail lone pick before any entity step, and counts it (D-158)', async () => {
    // President's Choice is the `single` pick; on 2 products it is dropped. Metro (CA tier) stays.
    const brands = BRANDS.map((b) =>
      b.brand === "President's Choice" ? { ...b, products: 2 } : b,
    );
    const { result, store, requests } = await run(null, undefined, undefined, brands);
    expect(result.status).toBe('completed');
    // Only Metro's item is asked for; President's Choice never reaches an entity step.
    const entities = requests
      .map((r) => new URLSearchParams(r.body ?? '').get('query') ?? '')
      .filter((q) => q.includes('VALUES ?item'));
    expect(entities[0]).toContain('wd:Q1145669');
    expect(entities.some((q) => q.includes('wd:Q845185'))).toBe(false);
    const match = store.events.find((e) => e.event_type === 'wikidata_match');
    expect(match?.details).toMatchObject({
      matched: 1,
      dropped: { fewProducts: 1, noEvidence: 0 },
      decisions: expect.arrayContaining([
        expect.objectContaining({ brand: "President's Choice", status: 'dropped' }),
      ]),
    });
  });

  it('a failed match query costs its own strings, not the rest (P5B.13)', async () => {
    // Three one-string queries; the first fails, the other two still run.
    const { result, requests } = await run(null, 1, 1);
    const bodies = requests.map((r) => new URLSearchParams(r.body ?? '').get('query') ?? '');
    expect(bodies.filter((q) => q.includes('VALUES ?label'))).toHaveLength(3);
    expect(result.status).toBe('completed_with_errors');
  });

  it('re-parses a stored envelope to the same records', async () => {
    const { raws, written } = await run(null);
    const source = createWikidataSource();
    const reparsed = raws.flatMap((body) => {
      const p = source.parse({
        rawObjectId: null,
        body,
        contentType: 'application/json',
        requestUrl: null,
        httpStatus: 200,
        headers: {},
        fetchedAt: FETCHED_AT,
      });
      return [
        ...(p.records.length > 0 ? [{ kind: 'company' as RecordKind, records: p.records }] : []),
        ...(p.batches ?? []),
      ].map((g) => ({ kind: g.kind, records: validateBatch(g.kind, g.records).valid }));
    });
    expect(reparsed).toEqual(written);
  });
});
