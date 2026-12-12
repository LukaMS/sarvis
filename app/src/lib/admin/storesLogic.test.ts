import { describe, expect, it } from 'vitest';

import {
  bannerValue,
  boundVerdict,
  findBound,
  formatBound,
  formatUnitPrice,
  idParam,
  parseTab,
  type BoundRow,
} from './storesLogic';

const bounds: BoundRow[] = [
  {
    category_id: 'root',
    unit_basis: 'g',
    min_unit_price: '0.001',
    max_unit_price: '0.1',
    basis: 'statcan',
  },
  {
    category_id: 'leaf',
    unit_basis: 'ml',
    min_unit_price: 0.0005,
    max_unit_price: 0.02,
    basis: 'observed_p01_p99',
  },
];
const parents = new Map<string, string | null>([
  ['leaf', 'mid'],
  ['mid', 'root'],
  ['root', null],
]);

describe('findBound', () => {
  it('walks up to the nearest ancestor with a row of the same basis', () => {
    expect(findBound('leaf', 'g', bounds, parents)).toMatchObject({ max: 0.1, categoryId: 'root' });
    expect(findBound('leaf', 'ml', bounds, parents)).toMatchObject({ categoryId: 'leaf' });
  });
  it('returns null with no category, no basis or no row', () => {
    expect(findBound(null, 'g', bounds, parents)).toBeNull();
    expect(findBound('leaf', null, bounds, parents)).toBeNull();
    expect(findBound('leaf', 'ct', bounds, parents)).toBeNull();
  });
  it('survives a parent cycle', () => {
    const loop = new Map<string, string | null>([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(findBound('a', 'g', bounds, loop)).toBeNull();
  });
});

describe('boundVerdict and formatting', () => {
  const b = findBound('leaf', 'g', bounds, parents);
  it('compares a unit price with the bound', () => {
    expect(boundVerdict(0.05, b)).toBe('inside');
    expect(boundVerdict(0.0001, b)).toBe('below');
    expect(boundVerdict(0.5, b)).toBe('above');
    expect(boundVerdict(null, b)).toBe('none');
    expect(boundVerdict(0.05, null)).toBe('none');
  });
  it('formats', () => {
    expect(formatUnitPrice(0.0123456, 'g')).toBe('$0.0123 / g');
    expect(formatUnitPrice(null, 'g')).toBe('–');
    expect(formatBound(b)).toBe('0.00100 – 0.100 (statcan)');
    expect(formatBound(null)).toBe('no bound');
  });
});

describe('params and banner value', () => {
  it('parses', () => {
    expect(parseTab('prices')).toBe('prices');
    expect(parseTab('x')).toBe('banners');
    expect(idParam('not-a-uuid')).toBeNull();
    expect(idParam('11111111-1111-1111-1111-111111111111')).not.toBeNull();
    expect(bannerValue('b1', [{ id: 'b1', name: 'A' }])).toBe('b1');
    expect(bannerValue('zz', [{ id: 'b1', name: 'A' }])).toBeNull();
  });
});
