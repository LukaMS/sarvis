import { describe, expect, it } from 'vitest';

import {
  brandQueueRow,
  candidateViews,
  describeResult,
  edgeViews,
  neighbours,
} from './brandReviewLogic';
import type { BrandReview } from './review';
import { parseDecisionResult } from './reviewLogic';

const review = {
  brand: { id: 'b', slug: 'b', name: 'B', source_key: 'off' },
  product_count: 3,
  owner_edges: [
    { id: 'e1', review_status: 'pending', valid_to: null, company: { name: 'Acme', slug: 'acme' } },
    { id: 'e2', review_status: 'approved', valid_to: null, company: { name: 'Zed', slug: 'zed' } },
    { id: 'e3', review_status: 'approved', valid_to: '2020-01-01', company: { name: 'Old' } },
    { id: 'e4', review_status: 'rejected', valid_to: null, company: { name: 'Bad' } },
  ],
  candidates: [
    {
      id: 7,
      status: 'pending',
      score: 0.9,
      match_method: 'brand-company@1',
      features: { tiers: 'name_exact' },
      company: { name: 'Acme', slug: 'acme', review_status: 'approved' },
    },
    { id: 8, status: 'superseded', score: 0.4, company: { name: 'Zed' } },
  ],
  queue: [{ id: 5, item_type: 'brand', item_table: 'brands', reason: 'no owner' }],
} as unknown as BrandReview;

describe('brand review logic', () => {
  it('offers the right actions per edge', () => {
    expect(edgeViews(review).map((e) => e.actions)).toEqual([
      ['approve', 'reject'],
      ['close'],
      [],
      [],
    ]);
  });
  it('reads candidates', () => {
    const [a, b] = candidateViews(review);
    expect(a).toMatchObject({ id: 7, tiers: 'name_exact', decidable: true, score: 0.9 });
    expect(b!.decidable).toBe(false);
  });
  it('finds the brand queue row', () => {
    expect(brandQueueRow(review)).toEqual({ id: 5, reason: 'no owner' });
  });
  it('describes results', () => {
    expect(describeResult(parseDecisionResult({ changed: false }), 'X')).toContain('already');
    const r = parseDecisionResult({
      changed: true,
      audit_id: 9,
      resolved_queue_ids: [1],
      superseded_candidate_ids: [2, 3],
    });
    expect(describeResult(r, 'Accepted')).toBe(
      'Accepted; 1 queue row(s) resolved; 2 other candidate(s) superseded; audit #9',
    );
  });
  it('finds neighbours', () => {
    expect(neighbours(['a', 'b', 'c'], 'b')).toEqual({ previous: 'a', next: 'c' });
    expect(neighbours(['a'], 'a')).toEqual({ previous: null, next: null });
    expect(neighbours(['a'], 'z')).toEqual({ previous: null, next: null });
  });
});
