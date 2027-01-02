import { describe, expect, it, vi } from 'vitest';

import { articleDate, groupArticles, toArticle, type ArticleRow } from './articles';

vi.mock('../supabase', () => ({ supabase: {} }));

const row: ArticleRow = {
  headline: 'Workers walk out',
  url: 'https://example.org/a',
  publisher: 'Example News',
  published_at: '2026-12-10T23:30:00+00:00',
  stance: 'bad',
  categories: ['politics_tax', 'labour'],
  source_key: 'gdelt',
};

describe('toArticle', () => {
  it('maps a row, with the categories in rubric order', () => {
    expect(toArticle(row)).toEqual({
      headline: 'Workers walk out',
      url: 'https://example.org/a',
      publisher: 'Example News',
      publishedAt: '2026-12-10T23:30:00+00:00',
      stance: 'bad',
      categories: ['labour', 'politics_tax'],
      fromGdelt: true,
    });
  });
  it('credits GDELT for its files as for its search', () => {
    expect(toArticle({ ...row, source_key: 'gdelt-gal' })?.fromGdelt).toBe(true);
  });
  it('drops unknown categories, and a row with no web link or an unknown stance', () => {
    expect(toArticle({ ...row, categories: ['other'], source_key: 'fixture' })).toMatchObject({
      categories: [],
      fromGdelt: false,
    });
    expect(toArticle({ ...row, url: null })).toBeNull();
    expect(toArticle({ ...row, url: 'javascript:alert(1)' })).toBeNull();
    expect(toArticle({ ...row, stance: 'mixed' })).toBeNull();
  });
  it('falls back to the address without a headline', () => {
    expect(toArticle({ ...row, headline: ' ' })?.headline).toBe('https://example.org/a');
  });
});

describe('groupArticles', () => {
  it('splits by stance and keeps the order', () => {
    const a = (stance: string, headline: string) => toArticle({ ...row, stance, headline })!;
    const g = groupArticles([a('neutral', '1'), a('bad', '2'), a('neutral', '3'), a('good', '4')]);
    expect(g.neutral.map((x) => x.headline)).toEqual(['1', '3']);
    expect(g.bad.map((x) => x.headline)).toEqual(['2']);
    expect(g.good.map((x) => x.headline)).toEqual(['4']);
  });
});

describe('articleDate', () => {
  it('is the UTC day, and null when unknown', () => {
    expect(articleDate('2026-12-10T23:30:00+00:00')).toBe('Dec 10, 2026');
    expect(articleDate(null)).toBeNull();
    expect(articleDate('soon')).toBeNull();
  });
});
