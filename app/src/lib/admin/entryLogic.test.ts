import { describe, expect, it } from 'vitest';

import {
  buildCertification,
  buildEvent,
  buildRating,
  buildStatement,
  citationProblem,
  entryDetail,
  entryTitle,
  formFromRow,
  isIsoDate,
  parseEntries,
  parseRecentEntries,
  SUBJECT_ENTRY_TABLES,
  subjectDetailHref,
  type EntryRow,
  withRatingScheme,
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
  const f = { scheme: 'knowthechain', period: '2024', score: '42.5', max_score: '100' };
  const undated = { published_on: null };
  const none = { cage_free_policy: null, cage_free_deadline: null, better_chicken_policy: null };
  it('builds, and refuses a score above the maximum or a bad period', () => {
    expect(buildRating(f)).toEqual({
      ok: true,
      values: {
        scheme: 'knowthechain',
        period: '2024',
        score: 42.5,
        max_score: 100,
        ...undated,
        ...none,
      },
    });
    expect(buildRating({ ...f, score: '101' }).ok).toBe(false);
    expect(buildRating({ ...f, period: '24' }).ok).toBe(false);
    expect(buildRating({ ...f, period: '2024-06' }).ok).toBe(true);
    expect(buildRating({ ...f, max_score: '0' }).ok).toBe(false);
    expect(buildRating({ ...f, score: '' }).ok).toBe(false);
    expect(buildRating({ ...f, scheme: 'other' }).ok).toBe(false);
  });

  it('takes the date of the report, for every benchmark, and refuses one after the visit', () => {
    const seen = { seen_on: '2026-12-22' };
    const dateOf = (form: Record<string, string>) => {
      const built = buildRating({ ...form, ...seen });
      return built.ok ? built.values.published_on : built.error;
    };
    expect(dateOf({ ...f, published_on: '2026-03-10' })).toBe('2026-03-10');
    for (const scheme of ['bbfaw', 'mfa_canada']) {
      const picked = withRatingScheme({ scheme: 'knowthechain' }, scheme);
      const facts = { score: '6', cage_free_policy: 'none', better_chicken_policy: 'none' };
      expect(dateOf({ ...picked, ...facts })).toBe(picked.published_on);
    }
    expect(dateOf({ ...f, published_on: '2026-12-22' })).toBe('2026-12-22');
    expect(dateOf({ ...f, published_on: '2026-12-23' })).toContain('after the day');
    expect(dateOf({ ...f, published_on: 'May 2026' })).toContain('YYYY-MM-DD');
  });

  it('builds a BBFAW tier out of 6', () => {
    const bbfaw = { scheme: 'bbfaw', period: '2025', score: '6', max_score: '100' };
    expect(buildRating(bbfaw)).toEqual({
      ok: true,
      values: { scheme: 'bbfaw', period: '2025', score: 6, max_score: 6, ...undated, ...none },
    });
    expect(buildRating({ ...bbfaw, score: '7' }).ok).toBe(false);
    expect(buildRating({ ...bbfaw, score: '' }).ok).toBe(false);
  });

  it('builds the scorecard facts, with or without a percentage', () => {
    const mfa = {
      scheme: 'mfa_canada',
      period: '2026',
      score: '17.5',
      cage_free_policy: 'partial',
      cage_free_deadline: '2025',
      better_chicken_policy: 'none',
    };
    const values = {
      scheme: 'mfa_canada',
      period: '2026',
      score: 17.5,
      max_score: 100,
      cage_free_policy: 'partial',
      cage_free_deadline: 2025,
      better_chicken_policy: 'none',
      ...undated,
    };
    expect(buildRating(mfa)).toEqual({ ok: true, values });
    expect(
      buildRating({ ...mfa, score: '', cage_free_policy: 'none', cage_free_deadline: '' }),
    ).toEqual({
      ok: true,
      values: { ...values, score: null, cage_free_policy: 'none', cage_free_deadline: null },
    });
    expect(buildRating({ ...mfa, cage_free_policy: 'none' }).ok).toBe(false);
    expect(buildRating({ ...mfa, better_chicken_policy: '' }).ok).toBe(false);
    expect(buildRating({ ...mfa, score: '101' }).ok).toBe(false);
    expect(buildRating({ ...mfa, cage_free_deadline: 'soon' }).ok).toBe(false);
  });
});

describe('withRatingScheme', () => {
  it('fills in the known edition, and never replaces what the admin typed', () => {
    const empty = { scheme: 'knowthechain', period: '', score: '40', source_url: '' };
    const bbfaw = withRatingScheme(empty, 'bbfaw');
    expect(bbfaw).toMatchObject({
      scheme: 'bbfaw',
      period: '2025',
      published_on: '2026-05-05',
      score: '',
    });
    expect(bbfaw.source_url).toContain('bbfaw.com');
    const mfa = withRatingScheme(bbfaw, 'mfa_canada');
    expect(mfa).toMatchObject({ period: '2026', published_on: '2026-06-24' });
    expect(mfa.source_url).toContain('mercyforanimals.org');
    expect(withRatingScheme(mfa, 'knowthechain')).toMatchObject({
      period: '',
      published_on: '',
      source_url: '',
    });
    const typed = { ...bbfaw, source_url: 'https://example.org/own' };
    expect(withRatingScheme(typed, 'mfa_canada').source_url).toBe('https://example.org/own');
  });
});

describe('buildStatement', () => {
  const f = {
    category: 'animal_welfare',
    quote: '  “We source all our eggs\n from cage-free farms.” ',
    page_title: ' Animal welfare ',
    published_on: '',
    seen_on: '2026-12-22',
  };
  it('keeps the company’s words on one line, without the quote marks around them', () => {
    expect(buildStatement(f)).toEqual({
      ok: true,
      values: {
        category: 'animal_welfare',
        quote: 'We source all our eggs from cage-free farms.',
        page_title: 'Animal welfare',
        published_on: null,
      },
    });
  });
  it('refuses no category, a quote no citation could hold, no title, or a date after the visit', () => {
    expect(buildStatement({ ...f, category: '' }).ok).toBe(false);
    expect(buildStatement({ ...f, quote: 'We care.' }).ok).toBe(false);
    expect(buildStatement({ ...f, quote: 'x'.repeat(301) }).ok).toBe(false);
    expect(buildStatement({ ...f, page_title: ' ' }).ok).toBe(false);
    expect(buildStatement({ ...f, published_on: 'May 2025' }).ok).toBe(false);
    expect(buildStatement({ ...f, published_on: '2026-12-23' }).ok).toBe(false);
    expect(buildStatement({ ...f, published_on: '2025-05-21' }).ok).toBe(true);
  });
  it('reads a stored row back into the list and the form', () => {
    const row = {
      id: 's1',
      review_status: 'approved',
      category: 'animal_welfare',
      quote: 'We source all our eggs from cage-free farms.',
      page_title: 'Animal welfare',
      published_on: '2025-05-21',
      source_key: 'manual',
      source_url: 'https://acme.example/animals',
      fetched_at: '2026-12-22T00:00:00Z',
    } as EntryRow;
    expect(entryTitle('company_statements', row)).toBe(
      'Animal welfare · “We source all our eggs from cage-free farms.”',
    );
    expect(entryDetail('company_statements', row)).toBe(
      'Animal welfare · dated 2025-05-21 · seen 2026-12-22 · source manual',
    );
    const form = formFromRow('company_statements', row);
    expect(form).toMatchObject({ quote: row.quote, page_title: 'Animal welfare' });
    expect(buildStatement(form).ok).toBe(true);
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
  it('titles a rating by its benchmark', () => {
    const base = { id: 'r1', review_status: 'approved', period: '2025' };
    const title = (r: object) => entryTitle('external_ratings', { ...base, ...r } as EntryRow);
    expect(title({ scheme: 'knowthechain', score: 26, max_score: 100 })).toBe(
      'KnowTheChain 2025 · 26 / 100',
    );
    expect(title({ scheme: 'bbfaw', score: 6, max_score: 6 })).toBe(
      'BBFAW 2025 · Tier 6 (not disclosed)',
    );
    expect(title({ scheme: 'mfa_canada', score: 17.5 })).toBe(
      'Mercy For Animals Canada 2025 · 17.5% cage-free',
    );
    expect(title({ scheme: 'mfa_canada', score: null })).toBe(
      'Mercy For Animals Canada 2025 · no percentage reported',
    );
    const mfa = {
      ...base,
      scheme: 'mfa_canada',
      fetched_at: '2026-12-22T00:00:00Z',
      source_key: 'manual',
      cage_free_policy: 'partial',
      cage_free_deadline: 2025,
      better_chicken_policy: 'none',
      published_on: '2026-06-24',
    } as EntryRow;
    expect(entryDetail('external_ratings', mfa)).toBe(
      'eggs: partial policy (2025) · Better Chicken: no policy · report dated 2026-06-24 · seen 2026-12-22 · source manual',
    );
    expect(formFromRow('external_ratings', mfa)).toMatchObject({
      scheme: 'mfa_canada',
      published_on: '2026-06-24',
      score: '',
      cage_free_deadline: '2025',
    });
    expect(formFromRow('external_ratings', null).scheme).toBe('knowthechain');
  });
  it('parseEntries tolerates junk', () => {
    expect(parseEntries(null)).toEqual({
      certifications: [],
      ratings: [],
      statements: [],
      events: [],
    });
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
    expect(SUBJECT_ENTRY_TABLES.companies).toHaveLength(4);
    expect(SUBJECT_ENTRY_TABLES.brands).toEqual(['certifications']);
  });
});
