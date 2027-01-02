import { describe, expect, it } from 'vitest';

import type { CategoryAnswer, CitationAnswer } from './answer.ts';
import {
  checkCategoryAnswer,
  isOwnWords,
  labelOwnWords,
  normaliseForQuote,
  quoteNeedle,
  renumberRationale,
} from './citations.ts';
import { BY_HAND_LABEL, PASSAGE_SEPARATOR, SUMMARY_LABEL, selectEvidence } from './evidence.ts';
import type { EvidenceDocument } from './types.ts';

const ON = '2026-12-15';

const bureau: EvidenceDocument = {
  id: 'doc-bureau',
  source: 'competition-bureau:bread',
  origin: 'independent',
  title: 'Canada Bread fined $50 million',
  url: 'https://competition-bureau.canada.ca/example',
  date: '2023-06-21',
  text: `Canada Bread Company, Limited was fined $50 million by the Ontario Superior Court
of Justice after pleading guilty to four counts of price-fixing under the
Competition Act. At the time of the price‑fixing, Canada Bread was under the
ownership of Maple Leaf Foods.`,
};
const release: EvidenceDocument = {
  id: 'doc-release',
  source: 'company:example',
  origin: 'company',
  title: 'Our commitment',
  url: 'https://example.com/commitment',
  date: '2025-02-01',
  text: 'We are proud that our bakeries are “leaders in fair dealing” — and we always will be.',
};
const wba: EvidenceDocument = {
  id: 'doc-wba',
  source: 'wba-food-2026',
  origin: 'independent',
  title: 'WBA Food and Agriculture Benchmark 2026',
  url: 'https://www.worldbenchmarkingalliance.org/example',
  date: '2026-03-01',
  text: 'Overall score: 17.8 out of 100. Rank 201 of 350.',
  signal: 'P',
};
const evidence = [bureau, release, wba];

const cite = (over: Partial<CitationAnswer>): CitationAnswer => ({
  document: bureau.id,
  quote: 'pleading guilty to four counts of price-fixing',
  signal: 'P',
  finding: 'serious',
  ...over,
});
const answer = (rating: CategoryAnswer['rating'], citations: CitationAnswer[]): CategoryAnswer => ({
  rating,
  rationale: 'Rationale [1].',
  citations,
});

describe('renumberRationale', () => {
  const kept = (...indexes: number[]) => indexes.map((index) => ({ index }));

  it('leaves a rationale alone when every citation held', () => {
    const text = 'Fined [1], and scored low [2, 3].';
    expect(renumberRationale(text, kept(1, 2, 3))).toBe(text);
  });

  it('points at the kept citations and takes out the numbers of the dropped', () => {
    expect(renumberRationale('Fined [1]. Low [2][3]. Both [1, 3].', kept(1, 3))).toBe(
      'Fined [1]. Low [2]. Both [1, 2].',
    );
    expect(renumberRationale('Claims [2]. Low [4].', kept(4))).toBe('Claims. Low [1].');
  });

  it('leaves other brackets alone', () => {
    expect(renumberRationale('In [sic] 2026 [1]', kept())).toBe('In [sic] 2026');
  });
});

describe('normaliseForQuote', () => {
  it('folds whitespace, case, quote marks and dashes only', () => {
    expect(normaliseForQuote('  “Leaders” in\n\tfair ‘dealing’ — 2001–2015 ')).toBe(
      `"leaders" in fair 'dealing' - 2001-2015`,
    );
    expect(normaliseForQuote('price­fix​ing')).toBe('pricefixing');
  });

  it('strips the quote marks and "..." a model adds at the ends', () => {
    expect(quoteNeedle('"...four counts of price-fixing..."')).toBe('four counts of price-fixing');
    expect(quoteNeedle('“four counts”')).toBe('four counts');
  });
});

describe('checkCategoryAnswer: quotes', () => {
  it('keeps an exact quote', () => {
    const r = checkCategoryAnswer(
      answer('Poor', [
        cite({}),
        cite({ document: wba.id, quote: 'Overall score: 17.8 out of 100.', finding: 'none' }),
      ]),
      evidence,
      ON,
    );
    expect(r.dropped).toEqual([]);
    expect(r.citations.map((c) => [c.documentId, c.stance])).toEqual([
      ['doc-bureau', 'supports_poor'],
      ['doc-wba', 'supports_poor'],
    ]);
    expect(r).toMatchObject({ outcome: 'Poor', confidence: 0.8 });
    expect(r.flags).toEqual([]);
  });

  it('keeps a re-wrapped quote with plain hyphens for the stored non-breaking one', () => {
    const quote = 'by the Ontario Superior Court of Justice after pleading guilty';
    const wrapped =
      'At the time of the price-fixing, Canada Bread was under the ownership of Maple Leaf Foods';
    const r = checkCategoryAnswer(
      answer('Poor', [
        cite({ quote }),
        cite({ document: wba.id, quote: '17.8 out of 100', finding: 'none' }),
      ]),
      evidence,
      ON,
    );
    expect(r.dropped).toEqual([]);
    expect(
      checkCategoryAnswer(answer('Poor', [cite({ quote: wrapped })]), evidence, ON).dropped,
    ).toEqual([]);
  });

  it('keeps a quote with straight marks for curly ones, and an em dash typed as a hyphen', () => {
    const r = checkCategoryAnswer(
      answer('not_enough_evidence', [
        cite({
          document: release.id,
          quote: '"leaders in fair dealing" - and we always will be',
          signal: 'C',
          finding: 'none',
        }),
      ]),
      evidence,
      ON,
    );
    expect(r.dropped).toEqual([]);
    expect(r.citations[0]).toMatchObject({ stance: 'context', origin: 'company' });
  });

  it('drops a near miss: one word or number changed', () => {
    for (const quote of [
      'pleading guilty to five counts of price-fixing',
      'pleaded guilty to four counts of price-fixing',
      'fined $60 million by the Ontario Superior Court',
      'pleading guilty to four counts of price fixing',
    ]) {
      const r = checkCategoryAnswer(answer('Poor', [cite({ quote })]), evidence, ON);
      expect(r.dropped, quote).toEqual([
        { index: 1, document: bureau.id, quote, reason: 'quote_not_found' },
      ]);
      expect(r.citations).toEqual([]);
    }
  });

  it('drops a quote that is in another document, and says where', () => {
    const r = checkCategoryAnswer(
      answer('Poor', [cite({ document: wba.id, quote: 'four counts of price-fixing' })]),
      evidence,
      ON,
    );
    expect(r.dropped).toEqual([
      {
        index: 1,
        document: wba.id,
        quote: 'four counts of price-fixing',
        reason: 'quote_in_other_document',
        foundIn: [bureau.id],
      },
    ]);
  });

  it('drops a quote too short to show anything, and a second citation of one document', () => {
    const r = checkCategoryAnswer(
      answer('Poor', [cite({ quote: 'guilty' }), cite({}), cite({ quote: 'fined $50 million' })]),
      evidence,
      ON,
    );
    expect(r.dropped.map((d) => [d.index, d.reason])).toEqual([
      [1, 'quote_too_short'],
      [3, 'duplicate_document'],
    ]);
    expect(r.citations.map((c) => c.index)).toEqual([2]);
    expect(r.flags.map((f) => f.code)).toContain('citations_dropped');
  });
});

describe('checkCategoryAnswer: least evidence and the rule', () => {
  it('a category left under the least evidence becomes "not enough evidence"', () => {
    // Two citations, one fails: one document left.
    const r = checkCategoryAnswer(
      answer('Poor', [
        cite({}),
        cite({ document: wba.id, quote: 'Overall score: 71.8', finding: 'none' }),
      ]),
      evidence,
      ON,
    );
    expect(r).toMatchObject({
      outcome: 'not_enough_evidence',
      modelOutcome: 'Poor',
      confidence: null,
      documents: 1,
    });
    expect(r.flags.map((f) => f.code)).toEqual([
      'citations_dropped',
      'counting_evidence_not_cited',
      'rating_overridden',
    ]);
  });

  it('a company claim counts toward two documents but never moves the rating', () => {
    const r = checkCategoryAnswer(
      answer('Good', [
        cite({
          document: release.id,
          quote: 'leaders in fair dealing',
          signal: 'G',
          finding: 'none',
        }),
        cite({}),
      ]),
      evidence,
      ON,
    );
    expect(r.citations[0]).toMatchObject({ modelSignal: 'G', signal: 'C', stance: 'context' });
    expect(r).toMatchObject({ outcome: 'Poor', documents: 2, counts: { g: 0, p: 1, serious: 1 } });
    expect(r.flags.map((f) => f.code)).toEqual([
      'claim_not_counted',
      'counting_evidence_not_cited',
      'rating_overridden',
    ]);
  });

  it("structured evidence keeps the table's signal", () => {
    const r = checkCategoryAnswer(
      answer('Good', [
        cite({
          document: wba.id,
          quote: 'Overall score: 17.8 out of 100',
          signal: 'G',
          finding: 'none',
        }),
        cite({
          document: release.id,
          quote: 'leaders in fair dealing',
          signal: 'C',
          finding: 'none',
        }),
      ]),
      evidence,
      ON,
    );
    expect(r.citations[0]).toMatchObject({ signal: 'P', stance: 'supports_poor' });
    expect(r.outcome).toBe('Poor');
    expect(r.flags.map((f) => f.code)).toEqual(['signal_overridden', 'rating_overridden']);
  });

  it("a company's document against itself counts as an admission, flagged for the reviewer", () => {
    const admission: EvidenceDocument = {
      ...release,
      id: 'doc-admission',
      text: 'The Companies admitted they participated in the arrangement.',
    };
    const r = checkCategoryAnswer(
      answer('Poor', [
        cite({
          document: admission.id,
          quote: 'admitted they participated in the arrangement',
          signal: 'P',
          finding: 'none',
        }),
        cite({
          document: release.id,
          quote: 'leaders in fair dealing',
          signal: 'C',
          finding: 'none',
        }),
      ]),
      [admission, release],
      ON,
    );
    expect(r).toMatchObject({ outcome: 'Poor', counts: { p: 1 } });
    expect(r.flags.map((f) => f.code)).toEqual(['admission_against_interest']);
  });

  it('a finding outside its window, or undated, is context', () => {
    const old = { ...bureau, id: 'doc-old', date: '2014-01-01' };
    const undated = { ...bureau, id: 'doc-undated', date: null };
    const r = checkCategoryAnswer(
      answer('Poor', [cite({ document: old.id }), cite({ document: undated.id })]),
      [old, undated],
      ON,
    );
    expect(r.citations.map((c) => c.signal)).toEqual(['C', 'C']);
    expect(r.outcome).toBe('not_enough_evidence');
    expect(r.flags.filter((f) => f.code === 'finding_out_of_window')).toHaveLength(2);
  });

  it('a finding marked other than P counts as P', () => {
    const r = checkCategoryAnswer(
      answer('Poor', [
        cite({ signal: 'G', finding: 'lesser' }),
        cite({
          document: release.id,
          quote: 'leaders in fair dealing',
          signal: 'C',
          finding: 'none',
        }),
      ]),
      [bureau, release],
      ON,
    );
    expect(r.citations[0]).toMatchObject({
      signal: 'P',
      finding: 'lesser',
      stance: 'supports_poor',
    });
    expect(r.outcome).toBe('Poor');
    expect(r.flags.map((f) => f.code)).toEqual(['finding_signal_mismatch']);
  });
});

describe("labelOwnWords: Sarvis's own wording never reads as the publisher's", () => {
  const headline = 'Keurig Canada to pay $3 million penalty';
  const summary = 'Keurig Canada agreed to pay a $3 million penalty after the Bureau’s review.';
  const text = [headline, `${SUMMARY_LABEL} ${summary}`].join(PASSAGE_SEPARATOR);

  it('labels a quote from our summary, once', () => {
    const quote = 'agreed to pay a $3 million penalty';
    expect(labelOwnWords(quote, text)).toBe(`${SUMMARY_LABEL} ${quote}`);
    const labelled = `${SUMMARY_LABEL} Keurig Canada agreed`;
    expect(labelOwnWords(labelled, text)).toBe(labelled);
    expect(labelOwnWords('Tier 5 of 6', `${BY_HAND_LABEL} BBFAW 2025, Tier 5 of 6.`)).toBe(
      `${BY_HAND_LABEL} Tier 5 of 6`,
    );
  });

  it("leaves the publisher's words alone, also where our summary repeats them", () => {
    expect(labelOwnWords('to pay $3 million penalty', text)).toBe('to pay $3 million penalty');
    expect(labelOwnWords('Keurig Canada', text)).toBe('Keurig Canada');
  });

  it('keeps to the length a citation may have', () => {
    const long = `Keurig ${'agreed '.repeat(41)}`.trim();
    const stored = labelOwnWords(long, `${SUMMARY_LABEL} ${long}`);
    expect(stored.length).toBeLessThanOrEqual(300);
    expect(stored).toMatch(/^Sarvis's summary of the release: Keurig .*…$/);
  });

  it('stores the labelled quote', () => {
    const doc: EvidenceDocument = { ...bureau, text };
    const r = checkCategoryAnswer(
      answer('Poor', [cite({ quote: 'agreed to pay a $3 million penalty' })]),
      [doc],
      ON,
    );
    expect(r.dropped).toEqual([]);
    expect(r.citations[0]!.quote).toBe(`${SUMMARY_LABEL} agreed to pay a $3 million penalty`);
  });

  it('is recognised by its label, and the publisher’s words are not', () => {
    expect(isOwnWords(`${SUMMARY_LABEL} Keurig Canada paid a penalty.`)).toBe(true);
    expect(isOwnWords(`${BY_HAND_LABEL} BBFAW 2025, Tier 5 of 6.`)).toBe(true);
    // A curly apostrophe and quotation marks a person typed around it.
    expect(isOwnWords('“Sarvis’s summary of the release: a penalty.”')).toBe(true);
    expect(isOwnWords('Keurig Canada to pay $3 million penalty')).toBe(false);
    expect(isOwnWords(`The page says: ${SUMMARY_LABEL}`)).toBe(false);
  });
});

describe('checkCategoryAnswer: a finding read by hand', () => {
  const read: EvidenceDocument = { ...bureau, finding: 'serious' };
  const context = { document: release.id, quote: 'leaders in fair dealing' } as const;

  it('keeps its class, whatever the model makes of it', () => {
    for (const [signal, finding] of [
      ['C', 'none'],
      ['P', 'none'],
      ['P', 'lesser'],
    ] as const) {
      const r = checkCategoryAnswer(
        answer('Mixed', [
          cite({ signal, finding }),
          cite({ ...context, signal: 'C', finding: 'none' }),
        ]),
        [read, release],
        ON,
      );
      expect(r.citations[0]).toMatchObject({ signal: 'P', finding: 'serious' });
      expect(r).toMatchObject({ outcome: 'Poor', counts: { p: 1, serious: 1 } });
      expect(r.flags.map((f) => f.code)).toContain('signal_overridden');
    }
  });

  it('is context outside its window', () => {
    const r = checkCategoryAnswer(
      answer('Poor', [cite({}), cite({ ...context, signal: 'C', finding: 'none' })]),
      [{ ...read, date: '2016-01-01' }, release],
      ON,
    );
    expect(r.outcome).toBe('not_enough_evidence');
    expect(r.flags.map((f) => f.code)).toEqual(['finding_out_of_window', 'rating_overridden']);
  });

  it('is named for the reviewer when no citation stands for its matter', () => {
    const r = checkCategoryAnswer(
      answer('not_enough_evidence', [cite({ ...context, signal: 'C', finding: 'none' })]),
      [read, release],
      ON,
    );
    expect(r.flags).toEqual([
      expect.objectContaining({
        code: 'counting_evidence_not_cited',
        detail: expect.stringContaining('Canada Bread fined $50 million (serious finding)'),
      }),
    ]);
    // Another release on the matter was cited: it counts already.
    const second = { ...read, id: 'doc-second' };
    const both = checkCategoryAnswer(
      answer('Poor', [cite({}), cite({ ...context, signal: 'C', finding: 'none' })]),
      [read, second, release],
      ON,
    );
    expect(both.flags).toEqual([]);
  });
});

describe('checkCategoryAnswer: one source with two records (Ferrero, P7.42)', () => {
  const page = (id: string, over: Partial<EvidenceDocument>): EvidenceDocument => ({
    id,
    source: 'wba-food-agriculture',
    origin: 'independent',
    title: id,
    url: `https://example.com/${id}`,
    date: '2026-01-27',
    text: `The benchmark's score for ${id}.`,
    ...over,
  });
  const own = page('ferrero', { signal: 'M' });
  const sub = page('wk-kellogg', { signal: 'P', about: 'WK Kellogg Co' });
  const target = page('target', { source: 'sbti', signal: 'M' });
  const quoteOf = (d: EvidenceDocument) =>
    cite({ document: d.id, quote: d.text, signal: d.signal!, finding: 'none' });

  it('gives one rating in every citation order, also when only the subsidiary is cited', () => {
    const offered = selectEvidence([sub, target, own]);
    expect(offered.map((d) => [d.id, d.signal])).toEqual([
      ['ferrero', 'M'],
      ['target', 'M'],
      ['wk-kellogg', 'C'],
    ]);
    for (const order of [
      [own, sub, target],
      [sub, own, target],
      [target, sub, own],
    ]) {
      // From the settled evidence, and from the records as they are stored.
      for (const evidence of [offered, [own, sub, target]]) {
        const r = checkCategoryAnswer(answer('Mixed', order.map(quoteOf)), evidence, ON);
        expect(r).toMatchObject({ outcome: 'Mixed', confidence: 0.8, counts: { m: 2, p: 0 } });
      }
    }
    const r = checkCategoryAnswer(answer('Mixed', [sub, target].map(quoteOf)), offered, ON);
    expect(r).toMatchObject({ outcome: 'Mixed', counts: { m: 1, p: 0 } });
    expect(r.flags.map((f) => f.code)).toContain('counting_evidence_not_cited');
  });
});
