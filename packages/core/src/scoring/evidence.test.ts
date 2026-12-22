import { describe, expect, it } from 'vitest';

import { MAX_CITATIONS } from './answer.ts';
import { canBeRated, selectEvidence } from './evidence.ts';
import type { EvidenceDocument } from './types.ts';

const doc = (id: string, over: Partial<EvidenceDocument> = {}): EvidenceDocument => ({
  id,
  source: `source-${id}`,
  origin: 'independent',
  title: id,
  url: `https://example.com/${id}`,
  date: '2026-01-01',
  text: 'x'.repeat(100),
  signal: null,
  ...over,
});

describe('selectEvidence', () => {
  it('takes independent first, then what may count, then the newest, then the company’s own', () => {
    const documents = [
      doc('claim', { origin: 'company', date: '2026-12-01' }),
      doc('context', { signal: 'C', date: '2026-11-01' }),
      doc('undated', { date: null }),
      doc('old', { date: '2024-05-01' }),
      doc('new-subsidiary', { about: 'Sub', date: '2026-06-01' }),
      doc('new', { signal: 'P', date: '2026-06-01' }),
    ];
    const order = ['new', 'new-subsidiary', 'old', 'undated', 'context', 'claim'];
    expect(selectEvidence(documents).map((d) => d.id)).toEqual(order);
    expect(selectEvidence([...documents].reverse()).map((d) => d.id)).toEqual(order);
  });

  it('stays inside the budget, passing over a document that doesn’t fit', () => {
    const documents = [doc('a'), doc('b', { text: 'x'.repeat(500) }), doc('c')];
    expect(selectEvidence(documents, 250).map((d) => d.id)).toEqual(['a', 'c']);
  });

  it('offers no more documents than an answer can cite', () => {
    const many = Array.from({ length: 30 }, (_, i) => doc(`d${String(i).padStart(2, '0')}`));
    expect(selectEvidence(many)).toHaveLength(MAX_CITATIONS);
  });
});

describe('canBeRated', () => {
  it('needs two documents, one of which may give a signal', () => {
    expect(canBeRated([])).toBe(false);
    expect(canBeRated([doc('a', { signal: 'P' })])).toBe(false);
    expect(canBeRated([doc('a', { signal: 'C' }), doc('b', { signal: 'C' })])).toBe(false);
    expect(canBeRated([doc('a', { signal: 'C' }), doc('b', { signal: 'G' })])).toBe(true);
    // Text without a table's signal: the model reads it.
    expect(canBeRated([doc('a', { signal: 'C' }), doc('b')])).toBe(true);
  });
});
