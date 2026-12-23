import { describe, expect, it } from 'vitest';

import { type CapLink, MAX_LINKS_PER_SUBJECT, decidedByPerson, linksOverCap } from './cap.ts';

const link = (id: number, over: Partial<CapLink> = {}): CapLink => ({
  id,
  relevance: 0.6,
  stance: 'neutral',
  publishedAt: '2026-12-01T00:00:00Z',
  reviewStatus: 'pending',
  decisionMethod: null,
  ...over,
});
const many = (n: number, over: Partial<CapLink> = {}) =>
  Array.from({ length: n }, (_, i) => link(i + 1, over));

describe('linksOverCap', () => {
  it('removes nothing up to 30 links', () => {
    expect(MAX_LINKS_PER_SUBJECT).toBe(30);
    expect(linksOverCap([])).toEqual([]);
    expect(linksOverCap(many(30))).toEqual([]);
  });

  it('keeps the most relevant, then the newest, then the last written', () => {
    const links = [
      link(1, { relevance: 1, publishedAt: '2025-01-01T00:00:00Z' }),
      link(2, { publishedAt: '2026-12-05T00:00:00Z' }),
      link(3, { publishedAt: '2026-12-05T01:00:00+02:00' }), // an hour before link 2
      link(4, { publishedAt: null }),
      link(5, { publishedAt: '2026-12-05T00:00:00Z' }),
    ];
    expect(linksOverCap(links, 0)).toEqual([1, 5, 2, 3, 4]);
    expect(linksOverCap(links, 3)).toEqual([3, 4]);
  });

  it('keeps good and bad links before neutral ones, however relevant or new those are', () => {
    const old = { relevance: 0.6, publishedAt: '2020-01-01T00:00:00Z' };
    const links = [
      ...many(30, { relevance: 1 }),
      link(101, { ...old, stance: 'bad' }),
      link(102, { ...old, stance: 'good' }),
    ];
    expect(linksOverCap(links)).toEqual([2, 1]);
  });

  it('ranks good and bad alike, by relevance and then date', () => {
    const links = [
      link(1, { stance: 'good', publishedAt: '2026-12-02T00:00:00Z' }),
      link(2, { stance: 'bad', publishedAt: '2026-12-03T00:00:00Z' }),
      link(3, { stance: 'good', relevance: 1 }),
      link(4, { relevance: 1 }),
    ];
    expect(linksOverCap(links, 0)).toEqual([3, 2, 1, 4]);
  });

  it('never removes a link a person decided, however old or irrelevant', () => {
    const old = { relevance: 0, publishedAt: '2020-01-01T00:00:00Z', decisionMethod: 'admin' };
    const links = [
      ...many(30, { relevance: 1 }),
      link(101, { ...old, reviewStatus: 'approved' }),
      link(102, { ...old, reviewStatus: 'rejected' }),
    ];
    // The approved one takes a place, so one open link goes; the rejected one takes none.
    expect(linksOverCap(links)).toEqual([1]);
  });

  it('a link the rule showed can go like a pending one', () => {
    const auto = link(1, { reviewStatus: 'approved', decisionMethod: 'auto', relevance: 0.6 });
    expect(decidedByPerson(auto)).toBe(false);
    expect(linksOverCap([auto, ...many(31, { relevance: 1 }).slice(1)])).toEqual([1]);
  });

  it('more than 30 approved by a person: all stay, and every open one goes', () => {
    const approved = many(31, { reviewStatus: 'approved', decisionMethod: 'admin' });
    expect(linksOverCap([...approved, link(99, { relevance: 1 })])).toEqual([99]);
  });
});
