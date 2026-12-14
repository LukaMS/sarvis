import { describe, expect, it } from 'vitest';

import { STALE_ROWS, evaluateStale, staleAlarm, type StaleRow } from './stale.ts';

const NOW = new Date('2026-12-20T12:00:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const row = (over: Partial<StaleRow> = {}): StaleRow => ({
  job: 'off-import',
  schedule: 'daily',
  maxAgeDays: 2,
  since: '2026-11-01',
  ...over,
});

describe('evaluateStale', () => {
  it('is fresh when the newest scheduled run is inside the limit', () => {
    const [r] = evaluateStale([row()], new Map([['off-import', ago(1.2)]]), NOW);
    expect(r?.stale).toBe(false);
    expect(r?.ageDays).toBeCloseTo(1.2);
  });

  it('is stale when the newest scheduled run is older than the limit', () => {
    const [r] = evaluateStale([row()], new Map([['off-import', ago(3)]]), NOW);
    expect(r?.stale).toBe(true);
  });

  it('counts a job that never ran from the day its schedule went live', () => {
    const [due] = evaluateStale([row({ since: '2026-12-15' })], new Map(), NOW);
    expect(due?.lastAt).toBeNull();
    expect(due?.stale).toBe(true); // 5.5 days with no run
    const [young] = evaluateStale([row({ since: '2026-12-19' })], new Map(), NOW);
    expect(young?.stale).toBe(false); // switched on yesterday: its first run isn't late yet
  });

  it('scales every limit', () => {
    const newest = new Map([['off-import', ago(1)]]);
    expect(evaluateStale([row()], newest, NOW, 1)[0]?.stale).toBe(false);
    expect(evaluateStale([row()], newest, NOW, 0.01)[0]?.stale).toBe(true);
  });

  it('judges each job on its own run', () => {
    const rows = [row(), row({ job: 'wikidata-ownership', maxAgeDays: 62 })];
    const out = evaluateStale(rows, new Map([['wikidata-ownership', ago(40)]]), NOW);
    expect(out.map((r) => r.stale)).toEqual([true, false]);
  });
});

describe('staleAlarm', () => {
  it('opens one issue per job, with no row data', () => {
    const [r] = evaluateStale([row()], new Map([['off-import', ago(3)]]), NOW);
    const a = staleAlarm(r!);
    expect(a.title).toBe('Stale: off-import');
    expect(a.body).toContain('docs/RUNBOOK.md');
  });
  it('says so when there was no run at all', () => {
    const [r] = evaluateStale([row({ since: '2026-12-01' })], new Map(), NOW);
    expect(staleAlarm(r!).body).toContain('no completed scheduled run since');
  });
});

describe('STALE_ROWS', () => {
  it('has one row per job and the limits of the Phase 6 table', () => {
    const jobs = STALE_ROWS.map((r) => r.job);
    expect(new Set(jobs).size).toBe(jobs.length);
    const age = (j: string) => STALE_ROWS.find((r) => r.job === j)?.maxAgeDays;
    expect(age('off-import')).toBe(2);
    expect(age('link-brands')).toBe(2);
    expect(age('price-bounds')).toBe(2);
    expect(age('open-prices-import')).toBe(15);
    expect(age('wikipedia-summaries')).toBe(15);
    expect(age('wikidata-ownership')).toBe(62);
    expect(age('defunct-owners')).toBe(62);
    expect(age('sec-exhibit21')).toBe(62);
    expect(age('corp-canada-identity')).toBe(62);
    expect(age('backup')).toBe(15);
    expect(age('budget-check')).toBe(15);
  });
});
