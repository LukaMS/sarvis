import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { CategoryAnswerSchema } from './answer.ts';

const valid = {
  rating: 'Poor',
  rationale: 'Two independent sources point to Poor and none to Good [1][2].',
  citations: [
    { document: 'doc-1', quote: 'Overall score: 17.8 out of 100.', signal: 'P', finding: 'none' },
    { document: 'doc-2', quote: 'pleading guilty to four counts', signal: 'P', finding: 'serious' },
  ],
};

describe('CategoryAnswerSchema', () => {
  it('accepts a rated answer and "not enough evidence" with no citations', () => {
    expect(CategoryAnswerSchema.safeParse(valid).success).toBe(true);
    expect(
      CategoryAnswerSchema.safeParse({
        rating: 'not_enough_evidence',
        rationale: 'No benchmark lists the company.',
        citations: [],
      }).success,
    ).toBe(true);
  });

  it.each([
    ['an unknown rating', { ...valid, rating: 'Excellent' }],
    ['a default-free empty rationale', { ...valid, rationale: '' }],
    ['a rationale over 1,000 characters', { ...valid, rationale: 'x'.repeat(1001) }],
    [
      'a quote over 300 characters',
      { ...valid, citations: [{ ...valid.citations[0], quote: 'x'.repeat(301) }] },
    ],
    ['an unknown signal', { ...valid, citations: [{ ...valid.citations[0], signal: 'Good' }] }],
    [
      'a missing finding',
      { ...valid, citations: [{ document: 'doc-1', quote: 'Overall score', signal: 'P' }] },
    ],
    ['an extra field', { ...valid, score: 80 }],
    [
      'an extra citation field',
      { ...valid, citations: [{ ...valid.citations[0], stance: 'supports_good' }] },
    ],
    ['more than 20 citations', { ...valid, citations: Array(21).fill(valid.citations[0]) }],
  ])('rejects %s', (_, value) => {
    expect(CategoryAnswerSchema.safeParse(value).success).toBe(false);
  });

  it('accepts exactly 1,000 and 300 characters', () => {
    const edge = {
      ...valid,
      rationale: 'x'.repeat(1000),
      citations: [{ ...valid.citations[0], quote: 'y'.repeat(300) }],
    };
    expect(CategoryAnswerSchema.safeParse(edge).success).toBe(true);
  });

  it('converts to a strict JSON schema: every field required, no extra fields', () => {
    const js = z.toJSONSchema(CategoryAnswerSchema) as unknown as {
      required: string[];
      additionalProperties: boolean;
      properties: { citations: { items: { required: string[]; additionalProperties: boolean } } };
    };
    expect(js.required.sort()).toEqual(['citations', 'rating', 'rationale']);
    expect(js.additionalProperties).toBe(false);
    expect(js.properties.citations.items.required.sort()).toEqual([
      'document',
      'finding',
      'quote',
      'signal',
    ]);
    expect(js.properties.citations.items.additionalProperties).toBe(false);
  });
});
