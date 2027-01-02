import { describe, expect, it } from 'vitest';

import {
  approveLines,
  categoryColumns,
  coverageText,
  editProblem,
  eventFacts,
  isDecidable,
  overallOf,
  parseScoreReview,
  quoteText,
  scoreHref,
} from './scoreReviewLogic';

const row = (category: string, rating: string | null, extra: Record<string, unknown> = {}) => ({
  id: `${category}-${rating}-${Math.random()}`,
  category,
  rating,
  confidence: 0.7,
  rationale: `Why ${category}`,
  review_status: 'pending',
  method: 'ai',
  method_version: 'score-category-v1',
  model: 'm1',
  citations: [
    {
      id: 7,
      quote: 'A quote',
      stance: 'supports_good',
      document: {
        title: 'Report',
        publisher: 'Org',
        url: 'https://x.org/a',
        published_at: '2026-02-01',
      },
    },
  ],
  ...extra,
});

const data = (published: unknown = null) => ({
  company: { id: 'c1', slug: 'acme', name: 'Acme' },
  event: {
    id: 'e1',
    created_at: '2026-12-01T00:00:00Z',
    rubric_version: 'v1',
    review_status: 'pending',
    cost_usd: 0.0123,
    queue_id: 4,
    rows: [
      row('environment', 'Good'),
      row('labour', 'Mixed'),
      row('animal_welfare', 'Poor'),
      row('human_rights', 'Poor', { review_status: 'superseded' }),
      row('human_rights', 'Good', { method: 'manual', method_version: 'admin-score-review@1.0.0' }),
    ],
  },
  published,
});

describe('parseScoreReview', () => {
  it('parses a pending event and no published version', () => {
    const r = parseScoreReview(data());
    expect(r.company.name).toBe('Acme');
    expect(r.event?.queueId).toBe(4);
    expect(r.event?.rows[0]?.citations[0]).toMatchObject({
      id: 7,
      title: 'Report',
      publisher: 'Org',
    });
    expect(r.published).toBeNull();
    expect(isDecidable(r)).toBe(true);
  });
  it('survives junk', () => {
    const r = parseScoreReview(null);
    expect(r.event).toBeNull();
    expect(isDecidable(r)).toBe(false);
  });
});

describe('categoryColumns', () => {
  it('marks every category new without a published version, and uses the edited row', () => {
    const cols = categoryColumns(parseScoreReview(data()));
    expect(cols.map((c) => c.change)).toEqual(['new', 'new', 'new', 'none', 'new']);
    expect(cols.find((c) => c.category === 'human_rights')?.row?.rating).toBe('Good');
  });
  it('marks changed and unchanged against the published version', () => {
    const pub = {
      reviewed_at: '2026-06-01',
      rows: [
        row('environment', 'Good', { review_status: 'approved' }),
        row('labour', 'Poor', { review_status: 'approved' }),
      ],
    };
    const cols = categoryColumns(parseScoreReview(data(pub)));
    expect(cols.map((c) => c.change)).toEqual(['same', 'changed', 'changed', 'none', 'changed']);
    expect(cols[1]?.published?.rating).toBe('Poor');
  });
});

describe('overallOf', () => {
  it('previews the roll-up of the rated categories', () => {
    const o = overallOf(parseScoreReview(data()).event?.rows);
    // Good, Mixed, Poor, Good = 250 / 4 = 62.5 -> 63
    expect(o).toMatchObject({ score: 63, grade: 'C+', rated: 4, preview: true });
  });
  it('has no score under three rated categories', () => {
    const o = overallOf(
      [row('environment', 'Good'), row('labour', 'Poor')].map(
        (r) => parseScoreReview({ event: { rows: [r] } }).event!.rows[0]!,
      ),
    );
    expect(o.score).toBeNull();
  });
  it('prefers a stored overall row', () => {
    const rows = parseScoreReview({
      event: {
        rows: [row('environment', 'Good'), row('overall', null, { score: 77, grade: 'B' })],
      },
    }).event!.rows;
    expect(overallOf(rows)).toMatchObject({ score: 77, grade: 'B', preview: false });
  });
});

describe('eventFacts', () => {
  it('lists the AI models and prompt versions, not the manual edit, and the cost', () => {
    const f = eventFacts(parseScoreReview(data()));
    expect(f).toEqual({
      models: ['m1'],
      prompts: ['score-category-v1'],
      rubric: 'v1',
      cost: '$0.0123',
    });
  });
});

describe('copy', () => {
  it('names how many products the rating will show on', () => {
    const c = { products: 12, inheriting: [{ id: 's', name: 'Sub', products: 5 }], own: 7 };
    expect(coverageText(c)).toBe('shows on 12 products (1 subsidiary inherits it)');
    expect(approveLines('Acme', c, false)[0]).toContain('12 products');
    expect(coverageText({ products: 1, inheriting: [], own: 1 })).toBe('shows on 1 product');
  });
  it('checks an edit', () => {
    const cur = { rating: 'Good', rationale: 'Because' };
    expect(editProblem('Great', 'x', cur)).toMatch(/Good, Mixed or Poor/);
    expect(editProblem('Good', 'Because', cur)).toBe('Nothing has changed.');
    expect(editProblem('Poor', 'Because', cur)).toBeNull();
    expect(editProblem('Poor', 'x'.repeat(1001), cur)).toMatch(/1,000/);
  });
  it('builds the route', () => {
    expect(scoreHref('a b')).toBe('/admin/review/score/a%20b');
  });
});

describe('quoteText', () => {
  it('puts the document’s words in quotation marks', () => {
    expect(quoteText('Keurig Canada to pay $3 million penalty')).toEqual({
      text: '“Keurig Canada to pay $3 million penalty”',
      ownWords: false,
    });
  });

  it('leaves them off when a label says the words are Sarvis’s', () => {
    for (const quote of [
      "Sarvis's summary of the release: Empire agreed to end property controls.",
      'Entered by hand from the cited page: BBFAW 2025, Tier 6 of 6.',
    ]) {
      expect(quoteText(quote)).toEqual({ text: quote, ownWords: true });
    }
  });
});
