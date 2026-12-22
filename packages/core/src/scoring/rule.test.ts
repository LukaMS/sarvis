import { describe, expect, it } from 'vitest';

import {
  findingInWindow,
  monthsBefore,
  rateCategory,
  stanceOf,
  type CountedEvidence,
} from './rule.ts';

const ON = '2026-12-15';
let n = 0;
const ev = (over: Partial<CountedEvidence>): CountedEvidence => ({
  documentId: `doc-${++n}`,
  source: `source-${n}`,
  origin: 'independent',
  date: '2026-06-01',
  signal: 'C',
  finding: 'none',
  ...over,
});
const claim = () => ev({ origin: 'company', signal: 'C' });

describe('rateCategory: the worked examples of RUBRIC', () => {
  it('Nestlé environment: G + M → Good, 0.70', () => {
    const r = rateCategory([ev({ signal: 'G' }), ev({ signal: 'M' })], ON);
    expect(r).toMatchObject({ outcome: 'Good', counts: { g: 1, m: 1, p: 0 }, confidence: 0.7 });
  });

  it('Walmart environment: two P sources → Poor, 0.80', () => {
    const r = rateCategory([ev({ signal: 'P' }), ev({ signal: 'P' })], ON);
    expect(r).toMatchObject({ outcome: 'Poor', confidence: 0.8 });
  });

  it('Marks & Spencer animal welfare: one G and a company claim → Good, 0.60', () => {
    expect(rateCategory([ev({ signal: 'G', date: '2026-03-01' }), claim()], ON)).toMatchObject({
      outcome: 'Good',
      confidence: 0.6,
    });
  });

  it('George Weston politics and tax: an admission and a court matter, one source → Poor, 0.50', () => {
    const r = rateCategory(
      [
        ev({
          source: 'bread-matter',
          origin: 'company',
          signal: 'P',
          finding: 'serious',
          date: '2017-12-19',
        }),
        ev({ source: 'bread-matter', signal: 'P', finding: 'serious', date: '2023-06-21' }),
      ],
      ON,
    );
    expect(r).toMatchObject({
      outcome: 'Poor',
      counts: { p: 1, serious: 1 },
      documents: 2,
      confidence: 0.5,
    });
  });
});

describe('rateCategory: the rule', () => {
  it('a serious finding gives Poor whatever else there is', () => {
    const r = rateCategory(
      [ev({ signal: 'G' }), ev({ signal: 'G' }), ev({ signal: 'P', finding: 'serious' })],
      ON,
    );
    expect(r.outcome).toBe('Poor');
  });

  it('G and P together, or more M than G, give Mixed', () => {
    expect(rateCategory([ev({ signal: 'G' }), ev({ signal: 'P' })], ON).outcome).toBe('Mixed');
    expect(
      rateCategory([ev({ signal: 'G' }), ev({ signal: 'M' }), ev({ signal: 'M' })], ON).outcome,
    ).toBe('Mixed');
    expect(rateCategory([ev({ signal: 'M' }), claim()], ON).outcome).toBe('Mixed');
    expect(
      rateCategory([ev({ signal: 'P' }), ev({ signal: 'M' }), ev({ signal: 'M' })], ON).outcome,
    ).toBe('Mixed');
  });

  it('a Mixed from conflict scores 0 for agreement; a middling Mixed counts its M sources', () => {
    // G + P, both recent: 0.4 + 0 + 0.2.
    expect(rateCategory([ev({ signal: 'G' }), ev({ signal: 'P' })], ON).confidence).toBe(0.6);
    // G + M + M: 0.6 + 0.2 × 2/3 + 0.2 = 0.93.
    expect(
      rateCategory([ev({ signal: 'G' }), ev({ signal: 'M' }), ev({ signal: 'M' })], ON).confidence,
    ).toBe(0.93);
  });

  it('caps the source count at three and scores recency at 24 and 48 months', () => {
    const four = [1, 2, 3, 4].map(() => ev({ signal: 'P', date: '2021-01-01' }));
    expect(rateCategory(four, ON).confidence).toBe(0.8); // 0.6 + 0.2 + 0 (older than 48 months)
    expect(rateCategory([ev({ signal: 'P', date: '2024-12-15' }), claim()], ON).confidence).toBe(
      0.6,
    );
    expect(rateCategory([ev({ signal: 'P', date: '2024-12-14' }), claim()], ON).confidence).toBe(
      0.5,
    );
    expect(rateCategory([ev({ signal: 'P', date: '2022-12-15' }), claim()], ON).confidence).toBe(
      0.5,
    );
    expect(rateCategory([ev({ signal: 'P', date: '2022-12-14' }), claim()], ON).confidence).toBe(
      0.4,
    );
    expect(rateCategory([ev({ signal: 'P', date: null }), claim()], ON).confidence).toBe(0.4);
  });

  it('a source counts once, by its newest record', () => {
    const r = rateCategory(
      [
        ev({ source: 'wba', signal: 'P', date: '2024-01-01' }),
        ev({ source: 'wba', signal: 'G', date: '2026-01-01' }),
        claim(),
      ],
      ON,
    );
    expect(r).toMatchObject({ outcome: 'Good', counts: { g: 1, m: 0, p: 0 }, documents: 3 });
  });

  // Each pair is given in both orders: the order of the citations never decides.
  it.each([
    [
      "the rated company's own record before a subsidiary's, also a newer one",
      ev({ source: 'wba', signal: 'M', date: '2026-01-27' }),
      ev({ source: 'wba', signal: 'P', date: '2026-06-01', about: 'Sub' }),
      'Mixed',
    ],
    [
      'the newest of two subsidiaries’ records',
      ev({ source: 'wba', signal: 'G', date: '2026-02-01', about: 'Sub A' }),
      ev({ source: 'wba', signal: 'P', date: '2026-01-27', about: 'Sub B' }),
      'Good',
    ],
    [
      'the lower signal on equal dates',
      ev({ source: 'wba', signal: 'P', about: 'Sub A' }),
      ev({ source: 'wba', signal: 'G', about: 'Sub B' }),
      'Poor',
    ],
    [
      'the lower signal when both are undated',
      ev({ source: 'wba', signal: 'M', date: null }),
      ev({ source: 'wba', signal: 'G', date: null }),
      'Mixed',
    ],
  ] as const)('a source with two records: %s', (_, stands, other, outcome) => {
    const [a, b] = [rateCategory([stands, other], ON), rateCategory([other, stands], ON)];
    expect(a).toEqual(b);
    expect(a.outcome).toBe(outcome);
    expect(a.counts.g + a.counts.m + a.counts.p).toBe(1);
  });

  it("a regulator's finding and the company's own filing are one source", () => {
    const filing = ev({
      source: 'company:keurig',
      origin: 'company',
      signal: 'P',
      finding: 'serious',
      date: '2026-02-24',
    });
    const ruling = ev({
      source: 'matter:recycling',
      signal: 'P',
      finding: 'lesser',
      date: '2022-01-06',
    });
    for (const both of [
      [filing, ruling],
      [ruling, filing],
    ]) {
      // One source, agreeing, its decision older than 48 months: 0.2 + 0.2 + 0.
      expect(rateCategory(both, ON)).toMatchObject({
        outcome: 'Poor',
        counts: { p: 1, serious: 1 },
        confidence: 0.4,
      });
    }
    // Alone, or beside a source that is no finding (a tax rate), the filing counts.
    expect(rateCategory([filing, claim()], ON).counts.p).toBe(1);
    expect(rateCategory([{ ...filing, finding: 'lesser' }, ev({ signal: 'G' })], ON)).toMatchObject(
      { outcome: 'Mixed', counts: { g: 1, p: 1 } },
    );
    // A matter a person named is known to be another one.
    expect(rateCategory([{ ...filing, source: 'matter:other' }, ruling], ON).counts.p).toBe(2);
  });
});

describe('rateCategory: least evidence', () => {
  it('one document is not enough, however strong', () => {
    expect(rateCategory([ev({ signal: 'P', finding: 'serious' })], ON)).toMatchObject({
      outcome: 'not_enough_evidence',
      confidence: null,
    });
  });

  it('two documents with no independent signal are not enough', () => {
    expect(rateCategory([claim(), claim()], ON).outcome).toBe('not_enough_evidence');
    expect(rateCategory([ev({ signal: 'C' }), claim()], ON).outcome).toBe('not_enough_evidence');
    expect(rateCategory([], ON).outcome).toBe('not_enough_evidence');
  });

  it("a company's own G or M never counts, even if it reaches the rule", () => {
    const r = rateCategory(
      [ev({ origin: 'company', signal: 'G' }), ev({ origin: 'company', signal: 'M' })],
      ON,
    );
    expect(r).toMatchObject({ outcome: 'not_enough_evidence', counts: { g: 0, m: 0, p: 0 } });
  });

  it('the same document twice is one document', () => {
    expect(
      rateCategory([ev({ documentId: 'x', signal: 'G' }), ev({ documentId: 'x', signal: 'G' })], ON)
        .outcome,
    ).toBe('not_enough_evidence');
  });
});

describe('helpers', () => {
  it('stanceOf', () => {
    expect(stanceOf('G', 'none')).toBe('supports_good');
    expect(stanceOf('P', 'none')).toBe('supports_poor');
    expect(stanceOf('C', 'lesser')).toBe('supports_poor');
    expect(stanceOf('M', 'none')).toBe('context');
    expect(stanceOf('C', 'none')).toBe('context');
  });

  it('monthsBefore clamps the day', () => {
    expect(monthsBefore('2026-12-15', 24)).toBe('2024-12-15');
    expect(monthsBefore('2026-03-31', 1)).toBe('2026-02-28');
    expect(monthsBefore('2024-03-31', 1)).toBe('2024-02-29');
    expect(monthsBefore('2026-01-10', 13)).toBe('2024-12-10');
  });

  it('findingInWindow: 10 years serious, 5 lesser, never undated or future', () => {
    expect(findingInWindow('serious', '2016-12-15', ON)).toBe(true);
    expect(findingInWindow('serious', '2016-12-14', ON)).toBe(false);
    expect(findingInWindow('lesser', '2021-12-15', ON)).toBe(true);
    expect(findingInWindow('lesser', '2021-12-14', ON)).toBe(false);
    expect(findingInWindow('serious', null, ON)).toBe(false);
    expect(findingInWindow('serious', '2027-01-01', ON)).toBe(false);
  });
});
