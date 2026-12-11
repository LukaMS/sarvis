import { describe, expect, it } from 'vitest';

import { pageCount, pageSlice, sortRows } from './tableLogic';

describe('sortRows', () => {
  const rows = [
    { n: 'b', v: 2 },
    { n: 'a', v: null },
    { n: 'c', v: 10 },
    { n: 'd', v: 2 },
  ];
  it('sorts numbers, empties last, stable', () => {
    expect(sortRows(rows, (r) => r.v, 'asc').map((r) => r.n)).toEqual(['b', 'd', 'c', 'a']);
    expect(sortRows(rows, (r) => r.v, 'desc').map((r) => r.n)).toEqual(['c', 'b', 'd', 'a']);
  });
  it('sorts strings naturally', () => {
    const s = [{ n: 'x10' }, { n: 'x2' }];
    expect(sortRows(s, (r) => r.n, 'asc').map((r) => r.n)).toEqual(['x2', 'x10']);
  });
  it('keeps order without a sort value and does not mutate', () => {
    expect(sortRows(rows, undefined, 'asc')).toEqual(rows);
  });
});

describe('paging', () => {
  const rows = Array.from({ length: 25 }, (_, i) => i);
  it('counts pages, at least one', () => {
    expect(pageCount(25, 10)).toBe(3);
    expect(pageCount(0, 10)).toBe(1);
  });
  it('slices and clamps the page', () => {
    expect(pageSlice(rows, 2, 10)).toEqual([20, 21, 22, 23, 24]);
    expect(pageSlice(rows, 9, 10)).toEqual([20, 21, 22, 23, 24]);
    expect(pageSlice(rows, -1, 10)).toHaveLength(10);
  });
});
