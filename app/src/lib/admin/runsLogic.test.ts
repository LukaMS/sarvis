import { describe, expect, it } from 'vitest';

import {
  countEntries,
  countsSummary,
  formatBytes,
  formatDuration,
  groupFailures,
  modeLabel,
  parseRun,
  payloadText,
  rawFileName,
  rawState,
  runDetailPurged,
  statusTone,
} from './runsLogic';

describe('parseRun', () => {
  it('maps a row with its source and keeps numeric counts only', () => {
    const r = parseRun({
      id: 'a',
      job: 'off-import',
      job_version: '1',
      mode: 'sample',
      sample_size: 20,
      status: 'completed',
      started_at: '2026-12-12T09:00:00Z',
      finished_at: '2026-12-12T09:02:05Z',
      triggered_by: 'cli',
      counts: { fetched: 20, bad: 'x' },
      sources: { key: 'off', name: 'Open Food Facts' },
    });
    expect(r.sourceKey).toBe('off');
    expect(r.counts).toEqual({ fetched: 20 });
    expect(r.gitSha).toBeNull();
    expect(modeLabel(r)).toBe('sample 20');
  });
  it('survives junk', () => {
    expect(parseRun(null).id).toBe('');
  });
});

describe('formatDuration', () => {
  it('formats seconds, minutes and hours', () => {
    const s = '2026-12-12T09:00:00Z';
    expect(formatDuration(s, '2026-12-12T09:00:45Z')).toBe('45 s');
    expect(formatDuration(s, '2026-12-12T09:02:05Z')).toBe('2 min 5 s');
    expect(formatDuration(s, '2026-12-12T10:03:00Z')).toBe('1 h 3 min');
    expect(formatDuration(s, null)).toBe('running');
  });
});

describe('counts', () => {
  it('orders known keys first', () => {
    expect(countEntries({ updated: 1, zzz: 2, fetched: 5 }).map((c) => c.key)).toEqual([
      'fetched',
      'updated',
      'zzz',
    ]);
  });
  it('summarises', () => {
    expect(countsSummary({ fetched: 1200, inserted: 3, updated: 2, invalid: 4 })).toBe(
      '1,200 fetched · 5 written · 4 invalid',
    );
    expect(countsSummary({})).toBe('–');
  });
});

describe('groupFailures', () => {
  const f = (id: number, rule: string) => ({
    id,
    rule,
    recordKey: null,
    message: 'm',
    payload: null,
  });
  it('groups by rule, biggest first, with limited samples', () => {
    const g = groupFailures(
      [f(1, 'schema'), f(2, 'price_sanity'), f(3, 'price_sanity'), f(4, 'price_sanity')],
      2,
    );
    expect(g.map((x) => [x.rule, x.count, x.sample.length])).toEqual([
      ['price_sanity', 3, 2],
      ['schema', 1, 1],
    ]);
  });
});

describe('misc', () => {
  it('tones, bytes, payload and raw state', () => {
    expect(statusTone('failed')).toBe('danger');
    expect(statusTone('completed_with_errors')).toBe('warning');
    expect(formatBytes(1500)).toBe('1.5 kB');
    expect(formatBytes(20_000_000)).toBe('20.0 MB');
    expect(payloadText({ a: 1 })).toBe('{"a":1}');
    expect(payloadText('x'.repeat(10), 5)).toBe('xxxxx…');
    expect(rawState({ deletedAt: null })).toBe('available');
    expect(rawState({ deletedAt: '2026-01-01' })).toBe('deleted');
    expect(rawFileName('raw/off/abc/1.json.gz')).toBe('1.json.gz');
  });
});

describe('runDetailPurged', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  it('says purged only for a run older than 30 days with no rows left', () => {
    expect(runDetailPurged({ startedAt: '2026-11-01T00:00:00Z' }, 0, now)).toBe(true);
    expect(runDetailPurged({ startedAt: '2026-11-01T00:00:00Z' }, 3, now)).toBe(false);
    expect(runDetailPurged({ startedAt: '2026-12-01T00:00:00Z' }, 0, now)).toBe(false);
  });
});
