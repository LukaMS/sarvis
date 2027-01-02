import { describe, expect, it } from 'vitest';
import { accessLine, parseRating } from './rating';

const block = {
  rated_as: { slug: 'zqr-top', name: 'Zqr Top', kind: 'company' },
  inherited: true,
  overall: { score: 50, grade: 'C', rating: null, confidence: 0.7, rationale: 'Overall.' },
  categories: [
    {
      category: 'environment',
      rating: 'Good',
      rationale: 'Env.',
      confidence: 0.7,
      rubric_version: 'v1',
      citations: [
        {
          title: 'Report one',
          publisher: 'Example Org',
          url: 'https://example.org/r1',
          archive_url: null,
          published_at: '2026-01-02T00:00:00+00:00',
          fetched_at: '2026-12-15T00:00:00+00:00',
          quote: 'Quoted line.',
          stance: 'supports_good',
        },
        { title: 'No url', stance: 'context' },
      ],
    },
    { category: 'overall', rating: 'Good' },
    { category: 'labour', rating: 'Excellent' },
  ],
  rubric_version: 'v1',
  scored_at: '2026-12-15T00:00:00+00:00',
  reviewed_at: '2026-12-15T01:00:00+00:00',
  stale: false,
};

describe('parseRating', () => {
  it('maps the get_company / get_product rating block', () => {
    const r = parseRating(block);
    expect(r).not.toBeNull();
    expect(r!.ratedAs).toEqual({ slug: 'zqr-top', name: 'Zqr Top', kind: 'company' });
    expect(r!.inherited).toBe(true);
    expect(r!.overall).toEqual({ score: 50, grade: 'C', confidence: 0.7, rationale: 'Overall.' });
    expect(r!.rubricVersion).toBe('v1');
    expect(r!.stale).toBe(false);
    expect(r!.categories).toHaveLength(1);
    expect(r!.categories[0]).toMatchObject({
      category: 'environment',
      rating: 'Good',
      rubricVersion: 'v1',
    });
    expect(r!.categories[0]!.citations).toEqual([
      {
        title: 'Report one',
        publisher: 'Example Org',
        url: 'https://example.org/r1',
        archiveUrl: null,
        publishedAt: '2026-01-02T00:00:00+00:00',
        fetchedAt: '2026-12-15T00:00:00+00:00',
        quote: 'Quoted line.',
        stance: 'supports_good',
      },
    ]);
  });

  it('is null with no rating, and drops what it cannot read', () => {
    expect(parseRating(null)).toBeNull();
    expect(parseRating(undefined)).toBeNull();
    expect(parseRating({ rated_as: { slug: 'x' } })).toBeNull();
    const r = parseRating({ rated_as: { slug: 'x', name: 'X' }, overall: null, stale: 'yes' });
    expect(r).toMatchObject({ inherited: false, overall: null, categories: [], stale: false });
    expect(r!.ratedAs.kind).toBe('company');
  });
});

describe('accessLine', () => {
  const fetchedAt = '2026-12-22T23:30:00+00:00';

  it('dates the data read from LDA.gov, in UTC', () => {
    const url = 'https://lda.gov/api/v1/filings/?registrant_id=1&filing_year=2025';
    expect(accessLine({ url, fetchedAt })).toBe('Read December 22, 2026');
    expect(accessLine({ url, fetchedAt: null })).toBeNull();
    expect(accessLine({ url, fetchedAt: 'soon' })).toBeNull();
  });

  it('is only for LDA.gov', () => {
    expect(accessLine({ url: 'https://www.canada.ca/en/x.html', fetchedAt })).toBeNull();
    expect(accessLine({ url: 'https://example.org/lda.gov/', fetchedAt })).toBeNull();
  });
});
