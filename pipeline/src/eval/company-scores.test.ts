// P7.19: the gold file, the report from saved answers, and the page the owner rates on.
import { readFileSync } from 'node:fs';

import type { CategoryOutcome, EvidenceDocument, FlagCode, RatedCategory } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import type { Candidate } from '../jobs/score-companies.ts';
import {
  GOLD_COMPANIES,
  type GoldRating,
  type RunResults,
  type SavedAnswer,
  addUnasked,
  againstGold,
  betweenRuns,
  buildRatingPage,
  formatCompanyScores,
  parseCompanyGold,
  stepsApart,
  summarizeRun,
} from './company-scores.ts';

const HEAD = 'company,category,rating,note,date,rater\n';

describe('company_scores.csv', () => {
  it('reads a rating with a quoted note', () => {
    expect(
      parseCompanyGold(`${HEAD}saputo,labour,Poor,"one voice, thin",2026-12-22,owner\n`),
    ).toEqual([
      {
        company: 'saputo',
        category: 'labour',
        rating: 'Poor',
        note: 'one voice, thin',
        date: '2026-12-22',
        rater: 'owner',
      },
    ]);
  });

  it.each([
    ['company,category\n', /header/],
    [`${HEAD}pepsico,labour,Poor,,2026-12-22,owner\n`, /not a gold company/],
    [`${HEAD}saputo,overall,Poor,,2026-12-22,owner\n`, /not a rated category/],
    [`${HEAD}saputo,labour,Bad,,2026-12-22,owner\n`, /rating "Bad"/],
    [`${HEAD}saputo,labour,Poor,,22-12-2026,owner\n`, /date/],
    [`${HEAD}saputo,labour,Poor,,2026-12-22,\n`, /no rater/],
    [
      `${HEAD}saputo,labour,Poor,,2026-12-22,owner\nsaputo,labour,Good,,2026-12-22,owner\n`,
      /rated twice/,
    ],
  ])('refuses %j', (text, message) => {
    expect(() => parseCompanyGold(text)).toThrow(message);
  });
});

const run = (
  name: string,
  outcomes: Record<string, Partial<Record<RatedCategory, CategoryOutcome>>>,
  flags: FlagCode[] = [],
): RunResults => ({
  name,
  model: 'test/model',
  rubric: 'v2',
  prompt: 'p',
  costUsd: 0.01,
  calls: 1,
  companies: Object.fromEntries(
    Object.entries(outcomes).map(([slug, categories]) => [
      slug,
      {
        scoredAt: '2026-12-22T00:00:00Z',
        evidenceSet: 'e',
        overall: null,
        categories: Object.fromEntries(
          Object.entries(categories).map(([c, outcome]) => [
            c,
            {
              outcome,
              modelOutcome: outcome,
              confidence: 0.6,
              kept: 2,
              dropped: [],
              flags,
              reworded: false,
            },
          ]),
        ),
      },
    ]),
  ),
});
const gold = (company: string, rating: CategoryOutcome): GoldRating => ({
  company,
  category: 'labour',
  rating,
  note: '',
  date: '2026-12-22',
  rater: 'owner',
});

describe('agreement', () => {
  it('counts steps, and keeps "not enough evidence" apart from them', () => {
    expect(stepsApart('Good', 'Poor')).toBe(2);
    expect(stepsApart('Mixed', 'Poor')).toBe(1);
    expect(stepsApart('Mixed', 'not_enough_evidence')).toBeNull();
    expect(stepsApart('not_enough_evidence', 'not_enough_evidence')).toBe(0);
  });

  it('holds a run against the gold ratings, a skipped category as "not enough evidence"', () => {
    const r = run('run 1', {
      saputo: { labour: 'Poor' },
      costco: { labour: 'Mixed' },
      agropur: { labour: 'Good' },
      metro: {},
    });
    const ratings = [
      gold('saputo', 'Poor'),
      gold('costco', 'Poor'),
      gold('agropur', 'Poor'),
      gold('metro', 'Mixed'),
      gold('natures-path', 'Mixed'), // not in the run
    ];
    expect(againstGold(r, ratings, 'labour')).toEqual({
      compared: 4,
      exact: 1,
      oneStep: 1,
      twoSteps: 1,
      evidence: 1,
    });
  });

  it('holds two runs against each other', () => {
    const a = run('a', { saputo: { labour: 'Poor' }, costco: { labour: 'Poor' }, metro: {} });
    const b = run('b', { saputo: { labour: 'Poor' }, costco: { labour: 'Mixed' }, metro: {} });
    expect(betweenRuns(a, b, 'labour')).toEqual({
      companies: 3,
      skipped: 1,
      same: 1,
      different: ['costco (Poor / Mixed)'],
      modelSame: 1,
    });
  });

  it('clears a category on ten companies with at most two different', () => {
    const ten = (different: number) =>
      run(
        'x',
        Object.fromEntries(
          GOLD_COMPANIES.map((s, i) => [s, { labour: i < different ? 'Mixed' : 'Poor' }]),
        ),
      );
    const rule = (n: number) =>
      formatCompanyScores([ten(0), ten(n)], [])
        .split('\n')
        .filter((l) => l.startsWith('Labour'))
        .at(-1);
    expect(rule(2)).toMatch(/8 +2 +8 +0 +met$/);
    expect(rule(3)).toMatch(/7 +3 +7 +0 +not met: not published$/);
    const few = run('x', { saputo: { labour: 'Poor' } });
    expect(formatCompanyScores([few, few], [])).toContain('not all ten were run');
  });
});

describe('a saved run', () => {
  const saved = (slug: string, over: Partial<SavedAnswer> = {}) =>
    ({
      rubric: 'v2',
      prompt: 'p',
      model: 'test/model',
      scoredAt: '2026-12-22T00:00:00Z',
      evidenceSet: 'e',
      company: { id: 'i', slug, name: slug },
      overall: { score: null },
      spent: { calls: 2, costUsd: 0.001 },
      categories: [
        {
          category: 'labour',
          evidence: [{ text: 'THIRD PARTY TEXT' }],
          answer: { rationale: 'THIRD PARTY TEXT' },
          firstAnswer: { rating: 'Good' },
          checked: {
            outcome: 'Mixed',
            modelOutcome: 'Mixed',
            confidence: 0.4,
            citations: [{ quote: 'THIRD PARTY TEXT' }],
            dropped: [{ reason: 'quote_not_found', quote: 'THIRD PARTY TEXT' }],
            flags: [{ code: 'counting_evidence_not_cited', detail: 'THIRD PARTY TEXT' }],
          },
        },
      ],
      ...over,
    }) as unknown as SavedAnswer;

  it("keeps the ratings and counts, no text, and the model's own rating from before the rewording", () => {
    const r = summarizeRun('run 1', [saved('saputo'), saved('costco')]);
    expect(r).toMatchObject({ calls: 4, costUsd: 0.002 });
    expect(r.companies.saputo!.categories.labour).toEqual({
      outcome: 'Mixed',
      modelOutcome: 'Good',
      confidence: 0.4,
      kept: 1,
      dropped: ['quote_not_found'],
      flags: ['counting_evidence_not_cited'],
      reworded: true,
    });
    expect(JSON.stringify(r)).not.toContain('THIRD PARTY');
  });

  it('counts a company without evidence as skipped, and refuses a run that lacks one with evidence', () => {
    const r = summarizeRun('run 1', [saved('saputo')]);
    const full = addUnasked(r, new Set(['saputo']));
    expect(Object.keys(full.companies)).toHaveLength(10);
    expect(betweenRuns(full, full, 'labour')).toMatchObject({ companies: 10, same: 1, skipped: 9 });
    expect(() => addUnasked(r, new Set(['saputo', 'metro']))).toThrow(/no saved answer for metro,/);
  });

  it('refuses a folder that mixes two models', () => {
    expect(() =>
      summarizeRun('run 1', [saved('saputo'), saved('costco', { model: 'other' })]),
    ).toThrow(/another model/);
  });
});

describe('the rating page', () => {
  const doc = (id: string, over: Partial<EvidenceDocument>): EvidenceDocument => ({
    id,
    source: `source-${id}`,
    origin: 'independent',
    title: `Title ${id}`,
    url: 'https://example.com/x',
    date: null,
    text: `Text ${id}`,
    signal: null,
    ...over,
  });
  const candidate: Candidate = {
    company: { id: 'i', slug: 'saputo', name: 'Saputo' },
    evidence: {
      labour: [
        doc('b', { signal: 'P', text: 'Bad </div><script>alert(1)</script>' }),
        doc('a', { signal: 'C', url: 'javascript:alert(1)' }),
      ],
      human_rights: [doc('c', { signal: 'C' })],
    },
  };
  const page = buildRatingPage([candidate]);

  it('asks only what the job asks, and shows what it skips', () => {
    expect(page.match(/<section class="category"/g)).toHaveLength(1);
    expect(page).toContain("' of 1 rated'");
    expect(page).toContain('Human rights: the job skips this one (1 document,');
    expect(page).toContain('Animal welfare: the job skips this one (0 documents,');
  });

  it('gives no signal away: the page is the same whatever the signals are', () => {
    const swapped = structuredClone(candidate);
    swapped.evidence.labour![0]!.signal = 'C';
    swapped.evidence.labour![1]!.signal = 'G';
    expect(buildRatingPage([swapped])).toBe(page);
  });

  it('escapes what the documents say', () => {
    expect(page).not.toContain('<script>alert(1)');
    expect(page).not.toContain('href="javascript');
  });
});

it('the committed file, when there is one, parses', () => {
  const url = new URL('../../../docs/catalog/gold/company_scores.csv', import.meta.url);
  let text: string;
  try {
    text = readFileSync(url, 'utf8');
  } catch {
    return;
  }
  expect(parseCompanyGold(text).length).toBeGreaterThan(0);
});
