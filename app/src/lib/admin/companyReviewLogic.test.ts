import { describe, expect, it } from 'vitest';

import {
  brandEdgeViews,
  certificationViews,
  eventViews,
  hasCurrentParent,
  parentChain,
  parentEdgeViews,
  pendingLegacyScores,
  scoreViews,
} from './companyReviewLogic';
import type { CompanyReview } from './review';

const review = {
  company: { id: 'c', slug: 'c', name: 'Child', source_key: 'off' },
  brand_count: 1,
  product_count: 2,
  ultimate_parent: { ultimate_parent_id: 'top', ultimate_parent_name: 'Top', depth: 2 },
  parent_edges: [
    {
      id: 'e1',
      review_status: 'pending',
      valid_to: null,
      relation: 'subsidiary',
      parent: { name: 'P1', slug: 'p1' },
    },
    {
      id: 'e2',
      review_status: 'approved',
      valid_to: null,
      relation: 'subsidiary',
      share_pct: 60,
      parent: { name: 'P2', slug: 'p2' },
      sources: [{ source_url: 'https://x.test', source_key: 'manual' }],
    },
    {
      id: 'e3',
      review_status: 'approved',
      valid_to: '2020-01-01',
      relation: 'subsidiary',
      parent: { name: 'P3' },
    },
  ],
  brand_edges: [
    {
      id: 'b1',
      relation: 'owner',
      review_status: 'approved',
      valid_to: null,
      brand: { id: 'x', name: 'X', product_count: 5 },
    },
  ],
} as unknown as CompanyReview;

describe('parent edges', () => {
  const v = parentEdgeViews(review);
  it('offers approve and reject on pending, close on approved current, nothing on ended', () => {
    expect(v.map((e) => e.actions)).toEqual([['approve', 'reject'], ['close'], []]);
  });
  it('reads share and sources', () => {
    expect(v[1]).toMatchObject({ sharePct: 60, current: true });
    expect(v[1]!.sources).toEqual([{ url: 'https://x.test', key: 'manual' }]);
    expect(v[2]!.current).toBe(false);
  });
  it('knows when a current controlling parent exists', () => {
    expect(hasCurrentParent(v)).toBe(true);
    expect(hasCurrentParent([v[0]!, v[2]!])).toBe(false);
  });
});

describe('chain and brands', () => {
  it('describes the chain to the top', () => {
    expect(parentChain(review)).toBe('Child → … → Top (2 steps)');
    expect(parentChain({ ...review, ultimate_parent: null })).toBeNull();
    expect(
      parentChain({
        ...review,
        ultimate_parent: { ultimate_parent_id: 'c', ultimate_parent_name: 'Child', depth: 0 },
      }),
    ).toBeNull();
  });
  it('reads brand edges', () => {
    expect(brandEdgeViews(review)[0]).toMatchObject({ brandName: 'X', products: 5, current: true });
  });
});

describe('legacy facts', () => {
  const facts = {
    scores: [
      {
        id: 's1',
        category: 'environment',
        rating: 'Good',
        review_status: 'pending',
        method: 'legacy-import',
        queue_id: 4,
      },
      {
        id: 's2',
        category: 'overall',
        rating: 'Mixed',
        score: 55,
        grade: 'C',
        review_status: 'rejected',
        method: 'legacy-import',
      },
    ],
    certifications: [
      {
        id: 'c1',
        scheme: 'b_corp',
        status: 'certified',
        review_status: 'pending',
        document_url: null,
      },
      {
        id: 'c2',
        scheme: 'other',
        scheme_name: 'Local',
        status: 'lapsed',
        review_status: 'pending',
        document_url: 'https://d.test',
      },
    ],
    events: [
      {
        id: 'v1',
        kind: 'boycott',
        title: 'T',
        event_date: '2020-01-02',
        severity: 'high',
        review_status: 'pending',
      },
    ],
  };
  it('never lets a legacy score be approved, and counts the pending ones', () => {
    const v = scoreViews(facts);
    expect(v.every((x) => x.approveBlocked)).toBe(true);
    expect(v.map((x) => x.canDecide)).toEqual([true, false]);
    expect(v[1]!.title).toBe('Overall: Mixed · 55/100 · C');
    expect(v[0]!.queueId).toBe(4);
    expect(pendingLegacyScores(facts)).toBe(1);
  });
  it('blocks approving an uncited certification only', () => {
    const v = certificationViews(facts);
    expect(v[0]!.approveBlocked).not.toBeNull();
    expect(v[1]!.approveBlocked).toBeNull();
    expect(v[1]!.title).toContain('Local');
  });
  it('shows events with their date and severity', () => {
    const [e] = eventViews(facts);
    expect(e!.title).toBe('boycott: T (2020-01-02)');
    expect(e!.note).toBe('severity high');
    expect(e!.approveBlocked).toBeNull();
  });
});
