import { describe, expect, it } from 'vitest';

import {
  buildCertification,
  buildEvent,
  buildRating,
  citationProblem,
  entryTitle,
  formFromRow,
  isIsoDate,
  parseEntries,
  parseRecentEntries,
  SUBJECT_ENTRY_TABLES,
  subjectDetailHref,
  type EntryRow,
} from './entryLogic';

const cert = {
  scheme: 'b_corp',
  scheme_name: '',
  status: 'certified',
  certified_on: '2024-03-01',
  expires_on: '',
  score: '88.5',
};

describe('citationProblem', () => {
  it('needs an http(s) page and a real date not in the future', () => {
    expect(citationProblem('', '2026-12-01', '2026-12-12')).toMatch(/citation/i);
    expect(citationProblem('ftp://x.org', '2026-12-01', '2026-12-12')).toMatch(/citation/i);
    expect(citationProblem('https://a.org/x', '2026-02-30', '2026-12-12')).toMatch(/YYYY-MM-DD/);
    expect(citationProblem('https://a.org/x', '2026-12-13', '2026-12-12')).toMatch(/future/);
    expect(citationProblem('https://a.org/x', '2026-12-12', '2026-12-12')).toBeNull();
  });
  it('isIsoDate rejects impossible days', () => {
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(isIsoDate('2023-02-29')).toBe(false);
  });
});

describe('buildCertification', () => {
  it('builds the RPC values', () => {
    expect(buildCertification(cert)).toEqual({
      ok: true,
      values: {
        scheme: 'b_corp',
        scheme_name: null,
        status: 'certified',
        certified_on: '2024-03-01',
        expires_on: null,
        score: 88.5,
      },
    });
  });
  it('refuses a bad scheme, "other" without a name, bad dates and scores', () => {
    expect(buildCertification({ ...cert, scheme: '' }).ok).toBe(false);
    expect(buildCertification({ ...cert, scheme: 'other' }).ok).toBe(false);
    expect(buildCertification({ ...cert, scheme: 'other', scheme_name: 'Fair Trade USA' }).ok).toBe(
      true,
    );
    expect(buildCertification({ ...cert, expires_on: '2023-01-01' }).ok).toBe(false);
    expect(buildCertification({ ...cert, certified_on: '03/01/2024' }).ok).toBe(false);
    expect(buildCertification({ ...cert, score: 'high' }).ok).toBe(false);
    expect(buildCertification({ ...cert, score: '-1' }).ok).toBe(false);
  });
});

describe('buildRating', () => {
  const f = { period: '2024', score: '42.5', max_score: '100' };
  it('builds, and refuses a score above the maximum or a bad period', () => {
    expect(buildRating(f)).toEqual({
      ok: true,
      values: { scheme: 'knowthechain', period: '2024', score: 42.5, max_score: 100 },
    });
    expect(buildRating({ ...f, score: '101' }).ok).toBe(false);
    expect(buildRating({ ...f, period: '24' }).ok).toBe(false);
    expect(buildRating({ ...f, period: '2024-06' }).ok).toBe(true);
    expect(buildRating({ ...f, max_score: '0' }).ok).toBe(false);
    expect(buildRating({ ...f, score: '' }).ok).toBe(false);
  });
});

describe('buildEvent', () => {
  const f = {
    kind: 'recall',
    title: ' Peanut recall ',
    status: 'active',
    description: '',
    severity: '',
    event_date: '2025-05-02',
  };
  it('builds with trimmed text and nulls for blanks', () => {
    expect(buildEvent(f)).toEqual({
      ok: true,
      values: {
        kind: 'recall',
        title: 'Peanut recall',
        description: null,
        event_date: '2025-05-02',
        status: 'active',
        severity: null,
      },
    });
  });
  it('refuses a missing title, bad kind or bad date', () => {
    expect(buildEvent({ ...f, title: ' ' }).ok).toBe(false);
    expect(buildEvent({ ...f, kind: 'scandal' }).ok).toBe(false);
    expect(buildEvent({ ...f, event_date: 'May 2' }).ok).toBe(false);
    expect(buildEvent({ ...f, severity: 'huge' }).ok).toBe(false);
  });
});

describe('reading rows', () => {
  const row = {
    id: 'a',
    review_status: 'approved',
    scheme: 'b_corp',
    status: 'certified',
    score: 88.5,
    fetched_at: '2026-12-01T00:00:00+00:00',
    source_url: 'https://x.org/p',
  } as EntryRow;
  it('titles a row and prefills a form from it', () => {
    expect(entryTitle('certifications', row)).toBe('B Corp · certified · score 88.5');
    const f = formFromRow('certifications', row, '2026-12-12');
    expect(f.seen_on).toBe('2026-12-01');
    expect(f.source_url).toBe('https://x.org/p');
    expect(formFromRow('company_events', null, '2026-12-12').seen_on).toBe('2026-12-12');
  });
  it('parseEntries tolerates junk', () => {
    expect(parseEntries(null)).toEqual({ certifications: [], ratings: [], events: [] });
  });
});

describe('parseRecentEntries', () => {
  it('reads rows and drops ones with an unknown table or no id', () => {
    const out = parseRecentEntries({
      total: 3,
      rows: [
        {
          entry_table: 'certifications',
          subject_table: 'brands',
          subject_id: 'b1',
          subject_name: 'Kit Kat',
          entry: { id: 'c1', review_status: 'approved', scheme: 'b_corp' },
        },
        { entry_table: 'stories', subject_table: 'companies', subject_id: 'x', entry: { id: 'y' } },
        { entry_table: 'company_events', subject_table: 'companies', subject_id: 'c', entry: {} },
      ],
    });
    expect(out.total).toBe(3);
    expect(out.rows).toEqual([
      {
        entryTable: 'certifications',
        subjectTable: 'brands',
        subjectId: 'b1',
        subjectName: 'Kit Kat',
        row: { id: 'c1', review_status: 'approved', scheme: 'b_corp' },
      },
    ]);
  });
  it('copes with an empty answer', () => {
    expect(parseRecentEntries(null)).toEqual({ rows: [], total: 0 });
  });
  it('links each subject to its catalog page and lists its entry tables', () => {
    expect(subjectDetailHref('products', 'a b')).toBe('/admin/products/a%20b');
    expect(SUBJECT_ENTRY_TABLES.companies).toHaveLength(3);
    expect(SUBJECT_ENTRY_TABLES.brands).toEqual(['certifications']);
  });
});
