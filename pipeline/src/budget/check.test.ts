import { describe, expect, it } from 'vitest';

import {
  type BudgetStats,
  evaluate,
  parseStats,
  pickBaselineDate,
  snapshotRows,
  storageBytes,
} from './check.ts';
import { LINES, MB } from './lines.ts';

function stats(over: Partial<BudgetStats> = {}): BudgetStats {
  return {
    database_bytes: 150 * MB,
    catalog_bytes: 128 * MB,
    tables: [
      { name: 'products', bytes: 60 * MB },
      { name: 'brands', bytes: 10 * MB },
    ],
    buckets: [
      { bucket: 'raw', bytes: 27 * MB, objects: 100 },
      { bucket: 'backups', bytes: 3 * MB, objects: 8 },
    ],
    ai_cost_usd_month: 0,
    ...over,
  };
}
const none = { baseline: null, capUsd: null };
const keys = (r: { alarms: { key: string; level: string }[] }) =>
  r.alarms.map((a) => `${a.key}:${a.level}`);

describe('the lines', () => {
  it('match BUDGET §6', () => {
    const at = (m: string) => LINES.filter((l) => l.metric === m).map((l) => [l.level, l.limit]);
    expect(at('database')).toEqual([
      ['warning', 330 * MB],
      ['warning', 400 * MB],
      ['critical', 450 * MB],
    ]);
    expect(at('catalog')).toEqual([
      ['warning', 320 * MB],
      ['critical', 350 * MB],
    ]);
    expect(at('storage')).toEqual([
      ['warning', 700 * MB],
      ['critical', 800 * MB],
    ]);
    expect(at('openrouter')).toEqual([
      ['warning', 0.8],
      ['critical', 0.95],
    ]);
    // Each metric's lines rise, so the last one crossed is the worst.
    for (const m of ['database', 'catalog', 'storage', 'openrouter']) {
      const limits = LINES.filter((l) => l.metric === m).map((l) => l.limit);
      expect(limits).toEqual([...limits].sort((a, b) => a - b));
    }
  });
});

describe('evaluate', () => {
  it('raises nothing under every line', () => {
    expect(evaluate(stats(), none).alarms).toEqual([]);
  });

  it.each([
    ['database', { database_bytes: 331 * MB }, 'database:warning'],
    ['database 400', { database_bytes: 401 * MB }, 'database:warning'],
    ['database critical', { database_bytes: 450 * MB }, 'database:critical'],
    ['catalog', { catalog_bytes: 320 * MB }, 'catalog:warning'],
    ['catalog critical', { catalog_bytes: 351 * MB }, 'catalog:critical'],
    ['storage', { buckets: [{ bucket: 'raw', bytes: 700 * MB, objects: 1 }] }, 'storage:warning'],
    [
      'storage critical',
      {
        buckets: [
          { bucket: 'raw', bytes: 500 * MB, objects: 1 },
          { bucket: 'x', bytes: 300 * MB, objects: 1 },
        ],
      },
      'storage:critical',
    ],
  ])('%s', (_name, over, expected) => {
    expect(keys(evaluate(stats(over), none))).toEqual([expected]);
  });

  it('is quiet just under a line and fires at it', () => {
    expect(evaluate(stats({ database_bytes: 330 * MB - 1 }), none).alarms).toEqual([]);
    expect(keys(evaluate(stats({ database_bytes: 330 * MB }), none))).toEqual(['database:warning']);
  });

  it('adds storage across buckets', () => {
    expect(storageBytes(stats())).toBe(30 * MB);
  });

  it('puts sizes and the action in the text, and no row data', () => {
    const a = evaluate(stats({ database_bytes: 460 * MB }), none).alarms[0];
    expect(a?.title).toBe('Budget alarm: database');
    expect(a?.body).toContain('460.0 MB');
    expect(a?.body).toContain('450.0 MB');
    expect(a?.body).toContain('GDELT');
  });

  it('skips OpenRouter while no cap is set, and measures it with one', () => {
    const r = evaluate(stats({ ai_cost_usd_month: 99 }), none);
    expect(r.alarms).toEqual([]);
    expect(r.skipped.join(' ')).toMatch(/openrouter: no monthly cap/);
    const at = (spent: number) =>
      keys(evaluate(stats({ ai_cost_usd_month: spent }), { baseline: null, capUsd: 10 }));
    expect(at(7.99)).toEqual([]);
    expect(at(8)).toEqual(['openrouter:warning']);
    expect(at(9.5)).toEqual(['openrouter:critical']);
    expect(at(12)).toEqual(['openrouter:critical']);
  });

  it('flags a table that grew 20 MB in a week, and only that table', () => {
    const baseline = new Map([
      ['table:products', 39 * MB],
      ['table:brands', 9 * MB],
    ]);
    const r = evaluate(stats(), { baseline, capUsd: null });
    expect(keys(r)).toEqual(['table-growth:products:warning']);
    const small = evaluate(stats(), {
      baseline: new Map([['table:products', 41 * MB]]),
      capUsd: null,
    });
    expect(small.alarms).toEqual([]);
  });

  it('ignores a table with no baseline row, and skips growth with no baseline at all', () => {
    expect(evaluate(stats(), { baseline: new Map(), capUsd: null }).alarms).toEqual([]);
    expect(evaluate(stats(), none).skipped.join(' ')).toMatch(/table growth/);
  });

  it('scales every line', () => {
    const r = evaluate(stats(), { baseline: null, capUsd: 10, scale: 0.01 });
    expect(keys(r).sort()).toEqual(['catalog:critical', 'database:critical', 'storage:critical']);
  });
});

describe('pickBaselineDate', () => {
  const today = new Date('2026-12-14T12:00:00Z');
  it('takes the day nearest 7 days back, within 5 to 10', () => {
    expect(pickBaselineDate(['2026-12-07', '2026-12-09', '2026-12-05'], today)).toBe('2026-12-07');
    expect(pickBaselineDate(['2026-12-09', '2026-12-04'], today)).toBe('2026-12-09');
  });
  it('returns null when nothing is that old or all is too old', () => {
    expect(pickBaselineDate(['2026-12-12', '2026-12-13'], today)).toBeNull();
    expect(pickBaselineDate(['2026-12-01'], today)).toBeNull();
    expect(pickBaselineDate([], today)).toBeNull();
  });
});

describe('parseStats and snapshotRows', () => {
  it('refuses a wrong shape', () => {
    expect(() => parseStats(null)).toThrow(/unexpected shape/);
    expect(() => parseStats({ database_bytes: 1 })).toThrow(/unexpected shape/);
  });
  it('snapshots the three totals and every table', () => {
    const rows = snapshotRows(stats(), '2026-12-14');
    expect(rows.map((r) => r.metric)).toEqual([
      'database_bytes',
      'catalog_bytes',
      'storage_bytes',
      'table:products',
      'table:brands',
    ]);
    expect(rows.every((r) => r.taken_on === '2026-12-14')).toBe(true);
  });
});
