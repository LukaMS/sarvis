import { describe, expect, it } from 'vitest';

import {
  STALE_PRICE_DAYS,
  ago,
  barPercent,
  budgetLevel,
  budgetLines,
  formatMb,
  parseQuality,
  scheduleAge,
  share,
} from './qualityLogic';

describe('parseQuality', () => {
  it('maps the RPC shape and survives missing parts', () => {
    const q = parseQuality({
      coverage: { products: '10', with_brand: 8, leaf_size_owner: 2 },
      brands_unowned_20plus: { brands: 3, products: 90 },
      unscored: {
        companies: 2,
        products: 50,
        top: [{ id: 'a', slug: 's', name: 'N', products: 30 }],
      },
      prices: { total: 5, stale: 1 },
      queue: { brand: 4 },
      sources: [{ key: 'off', name: 'OFF', products: 9, last_status: 'completed' }],
      budget: { database_bytes: 138_000_000, largest_tables: [{ name: 'products', bytes: 7 }] },
    });
    expect(q.coverage.products).toBe(10);
    expect(q.coverage.withBrand).toBe(8);
    expect(q.coverage.leafSizeOwner).toBe(2);
    expect(q.coverage.withOwner).toBe(0);
    expect(q.unscored.top[0]).toEqual({ id: 'a', slug: 's', name: 'N', products: 30 });
    expect(q.sources[0]?.lastStatus).toBe('completed');
    expect(q.sources[0]?.lastError).toBeNull();
    expect(q.staleDays).toBe(STALE_PRICE_DAYS);
    expect(parseQuality(null).coverage.products).toBe(0);
  });
});

describe('formatting', () => {
  it('shares', () => {
    expect(share(1, 4)).toBe('25.0%');
    expect(share(0, 0)).toBe('0%');
  });
  it('decimal MB', () => {
    expect(formatMb(138_000_051)).toBe('138 MB');
    expect(formatMb(7_489_548)).toBe('7.5 MB');
  });
  it('ago', () => {
    const now = new Date('2026-12-12T12:00:00Z');
    expect(ago(null, now)).toBe('never');
    expect(ago('2026-12-12T01:00:00Z', now)).toBe('today');
    expect(ago('2026-12-11T01:00:00Z', now)).toBe('1 day ago');
    expect(ago('2026-12-02T01:00:00Z', now)).toBe('10 days ago');
  });
});

describe('budget', () => {
  const db = { warnMb: 400, criticalMb: 450 };
  it('levels follow the BUDGET §6 lines', () => {
    expect(budgetLevel(399_999_999, db)).toBe('ok');
    expect(budgetLevel(400_000_000, db)).toBe('warn');
    expect(budgetLevel(450_000_000, db)).toBe('critical');
  });
  it('lines pair each measure with its bytes', () => {
    const lines = budgetLines({
      databaseBytes: 1,
      catalogBytes: 2,
      storageBytes: 3,
      largestTables: [],
      buckets: [],
    });
    expect(lines.map((l) => [l.key, l.bytes, l.limitMb])).toEqual([
      ['database', 1, 500],
      ['catalog', 2, 350],
      ['storage', 3, 1000],
    ]);
  });
  it('bar percent is capped', () => {
    expect(barPercent(250_000_000, 500)).toBe(50);
    expect(barPercent(900_000_000, 500)).toBe(100);
    expect(barPercent(1, 0)).toBe(0);
  });
});

describe('scheduleAge', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  it('is fresh inside 48 hours', () => {
    const a = scheduleAge('2026-12-20T07:00:00Z', now);
    expect(a).toMatchObject({ stale: false, label: '5 hours ago' });
    expect(scheduleAge('2026-12-18T13:00:00Z', now).stale).toBe(false);
  });
  it('is stale past 48 hours and says how many days', () => {
    expect(scheduleAge('2026-12-18T11:00:00Z', now)).toMatchObject({
      stale: true,
      label: '2 days ago',
    });
    expect(scheduleAge('2026-12-10T12:00:00Z', now).label).toBe('10 days ago');
  });
  it('counts no run as stale', () => {
    expect(scheduleAge(null, now)).toMatchObject({ stale: true, label: 'never', hours: null });
  });
});
