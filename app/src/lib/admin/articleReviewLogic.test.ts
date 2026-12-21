import { describe, expect, it } from 'vitest';

import {
  articleDate,
  articlesHref,
  decisionLines,
  parseArticlePage,
  retagChanged,
  viewDecisions,
} from './articleReviewLogic';

describe('parseArticlePage', () => {
  it('maps the RPC result', () => {
    const p = parseArticlePage({
      total: 1,
      by_view: { review: 1, rule: 4 },
      by_stance: { bad: 1 },
      publishers: [{ publisher: 'Example News', n: 1 }],
      subject: { kind: 'brand', id: 'b1', name: 'Brand' },
      rows: [
        {
          id: 7,
          headline: 'A strike',
          url: 'https://example.org/a',
          publisher: 'Example News',
          published_at: '2026-12-03T00:00:00Z',
          company: { id: 'c1', slug: 'c', name: 'Company' },
          brand: { id: 'b1', slug: 'b', name: 'Brand' },
          relevance: 0.9,
          stance: 'bad',
          categories: ['labour'],
          model: 'test/model',
          method: 'ai',
          shown_by_rule: false,
        },
      ],
    });
    expect(p.byView).toEqual({ review: 1, waiting: 0, rule: 4, approved: 0 });
    expect(p.subject).toEqual({ kind: 'brand', id: 'b1', name: 'Brand' });
    expect(p.rows[0]).toMatchObject({
      id: 7,
      company: { id: 'c1', name: 'Company' },
      brand: { name: 'Brand' },
      stance: 'bad',
      categories: ['labour'],
      shownByRule: false,
    });
  });
  it('survives junk', () => {
    expect(parseArticlePage(null)).toMatchObject({ total: 0, rows: [], subject: null });
    expect(parseArticlePage({ rows: [{}] }).rows[0]).toMatchObject({
      headline: '(no headline)',
      company: null,
      stance: 'neutral',
    });
  });
});

describe('viewDecisions', () => {
  it('hides shown links and rejects the others', () => {
    expect(viewDecisions('review')).toEqual(['approve', 'reject']);
    expect(viewDecisions('waiting')).toEqual(['approve', 'reject']);
    expect(viewDecisions('rule')).toEqual(['approve', 'hide']);
    expect(viewDecisions('approved')).toEqual(['hide']);
  });
});

describe('decisionLines', () => {
  const links = [
    { stance: 'bad' as const, headline: 'A' },
    { stance: 'bad' as const, headline: 'B' },
    { stance: 'good' as const, headline: 'C' },
  ];
  it('says what will be shown and with which tags', () => {
    expect(decisionLines('approve', 'review', links)[0]).toBe(
      '3 article links will be shown to users, tagged 2 bad, 1 good.',
    );
    expect(decisionLines('approve', 'review', links.slice(0, 1))[0]).toBe(
      '“A” will be shown to users, tagged bad.',
    );
    expect(decisionLines('approve', 'rule', links.slice(0, 1))[0]).toContain('your decision');
  });
  it('says a reject or a hide stands', () => {
    expect(decisionLines('reject', 'review', links)).toHaveLength(2);
    expect(decisionLines('hide', 'rule', links)[0]).toContain('no longer be shown');
  });
});

describe('retagChanged', () => {
  const link = { stance: 'bad' as const, categories: ['labour', 'environment'] };
  it('compares the stance and the set of categories', () => {
    expect(retagChanged(link, 'bad', ['environment', 'labour'])).toBe(false);
    expect(retagChanged(link, 'good', ['environment', 'labour'])).toBe(true);
    expect(retagChanged(link, 'bad', ['labour'])).toBe(true);
    expect(retagChanged(link, 'bad', ['labour', 'human_rights'])).toBe(true);
  });
});

describe('articleDate and articlesHref', () => {
  it('formats the publication date in UTC', () => {
    expect(articleDate('2026-12-03T00:00:00Z')).toContain('2026');
    expect(articleDate('2026-12-03T00:00:00Z')).toContain('3');
    expect(articleDate(null)).toBe('No date');
    expect(articleDate('nonsense')).toBe('No date');
  });
  it('narrows the list to a company or brand', () => {
    expect(articlesHref()).toBe('/admin/review/articles');
    expect(articlesHref('brand', 'b1')).toBe('/admin/review/articles?brand=b1');
  });
});
