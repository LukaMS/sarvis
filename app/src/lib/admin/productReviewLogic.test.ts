import { describe, expect, it } from 'vitest';

import {
  featureViews,
  hiddenReason,
  matcherLine,
  pendingFactCount,
  stepViews,
} from './productReviewLogic';
import type { ProductReview } from './review';

const review = {
  features: [
    {
      id: 'f1',
      title: 'Fair trade',
      icon: 'leaf',
      review_status: 'pending',
      queue_id: 7,
      source_key: 'legacy',
      method: 'legacy-import',
    },
    { id: 'f2', title: 'Done', review_status: 'rejected' },
  ],
  steps: [
    { id: 's1', step_number: 2, title: 'Roasted', step: 'processing', review_status: 'pending' },
  ],
} as unknown as ProductReview;

describe('product review logic', () => {
  it('builds feature and step views and allows decisions only while pending', () => {
    const f = featureViews(review);
    expect(f[0]).toMatchObject({
      table: 'product_features',
      title: 'Fair trade',
      queueId: 7,
      canDecide: true,
    });
    expect(f[1]!.canDecide).toBe(false);
    expect(stepViews(review)[0]).toMatchObject({
      table: 'transparency_steps',
      title: '2. Roasted',
      canDecide: true,
    });
    expect(pendingFactCount(review)).toBe(2);
  });
  it('builds the matcher line without repeating the brand or size', () => {
    expect(matcherLine({ name: 'Oat Milk', brand: { name: 'Alpro' }, quantity_text: '1 L' })).toBe(
      'Alpro Oat Milk 1 L',
    );
    expect(
      matcherLine({ name: 'Alpro Oat Milk 1 L', brand: { name: 'Alpro' }, quantity_text: '1 L' }),
    ).toBe('Alpro Oat Milk 1 L');
    expect(matcherLine({ name: 'Oat Milk', brand: null, brand_text: 'Alpro' })).toBe(
      'Alpro Oat Milk',
    );
  });
  it('says why a product is hidden', () => {
    expect(hiddenReason({ review_status: 'pending', status: 'active' })).toMatch(/Not approved/);
    expect(hiddenReason({ review_status: 'approved', status: 'inactive' })).toMatch(/Status is/);
    expect(hiddenReason({ review_status: 'approved', status: 'active', is_generic: true })).toMatch(
      /generic/,
    );
    expect(
      hiddenReason({ review_status: 'approved', status: 'active', is_generic: false }),
    ).toBeNull();
  });
});
