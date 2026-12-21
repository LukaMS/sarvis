import { describe, expect, it } from 'vitest';

import {
  ageLabel,
  legacyTables,
  parseQueuePage,
  queueRowHref,
  splitTypeKey,
  subjectHref,
  typeCountLabel,
} from './queueLogic';

describe('splitTypeKey', () => {
  it('splits a legacy table key', () => {
    expect(splitTypeKey('legacy_fact:brands')).toEqual({ type: 'legacy_fact', table: 'brands' });
    expect(splitTypeKey('brand')).toEqual({ type: 'brand', table: null });
    expect(splitTypeKey(null)).toEqual({ type: null, table: null });
  });
});

describe('typeCountLabel', () => {
  it('names the type and the table', () => {
    expect(typeCountLabel('match_candidate', 2)).toBe('2 candidate');
    expect(typeCountLabel('legacy_fact:company_scores', 3)).toBe('3 legacy · scores');
  });
});

describe('ageLabel', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  it('rounds down to days, then months', () => {
    expect(ageLabel('2026-12-12T01:00:00Z', now)).toBe('today');
    expect(ageLabel('2026-12-11T01:00:00Z', now)).toBe('1 day');
    expect(ageLabel('2026-12-02T00:00:00Z', now)).toBe('10 days');
    expect(ageLabel('2026-08-01T00:00:00Z', now)).toBe('4 months');
    expect(ageLabel(null, now)).toBe('');
  });
});

describe('subjectHref', () => {
  it('builds the review route', () => {
    expect(subjectHref('brand', 'abc')).toBe('/admin/review/brand/abc');
  });
});

describe('legacyTables', () => {
  it('lists legacy table counts, biggest first', () => {
    expect(
      legacyTables({ brand: 5, 'legacy_fact:brands': 4, 'legacy_fact:companies': 9 }).map(
        (t) => t.key,
      ),
    ).toEqual(['legacy_fact:companies', 'legacy_fact:brands']);
  });
});

describe('parseQueuePage', () => {
  it('maps the RPC result and survives junk', () => {
    const page = parseQueuePage({
      total: 1,
      open_rows: 3,
      by_type: { brand: 2 },
      rows: [
        {
          kind: 'brand',
          id: 'x',
          name: 'Abbott',
          slug: 'abbott',
          products: 62,
          open_rows: 2,
          oldest: '2026-12-01T00:00:00Z',
          types: { brand: 1, match_candidate: 1 },
          reasons: [{ reason: 'no owner', n: 2 }],
        },
        { kind: 'weird' },
      ],
    });
    expect(page.rows[0]).toMatchObject({ kind: 'brand', products: 62, openRows: 2 });
    expect(page.rows[1]).toMatchObject({ kind: 'other', name: '', products: 0 });
    expect(parseQueuePage(null)).toEqual({ total: 0, openRows: 0, byType: {}, rows: [] });
  });
});

describe('queueRowHref', () => {
  it('opens the score screen for a company with an open score event', () => {
    expect(
      queueRowHref({
        kind: 'company',
        id: 'c1',
        types: { company_score: 1, company_ownership: 2 },
      }),
    ).toBe('/admin/review/score/c1');
  });
  it('opens the article list when article links are the only open rows', () => {
    expect(queueRowHref({ kind: 'company', id: 'c1', types: { document_entity: 3 } })).toBe(
      '/admin/review/articles?company=c1',
    );
    expect(queueRowHref({ kind: 'brand', id: 'b1', types: { document_entity: 1, brand: 1 } })).toBe(
      '/admin/review/brand/b1',
    );
  });
  it('keeps the subject screen otherwise', () => {
    expect(queueRowHref({ kind: 'company', id: 'c1', types: { company_ownership: 2 } })).toBe(
      '/admin/review/company/c1',
    );
    expect(queueRowHref({ kind: 'brand', id: 'b1', types: {} })).toBe('/admin/review/brand/b1');
  });
});
