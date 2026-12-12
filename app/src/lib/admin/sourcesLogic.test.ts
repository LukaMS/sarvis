import { describe, expect, it } from 'vitest';

import { lastRunsBySource, parseSource, rateText, shareText, verdictStatus } from './sourcesLogic';

describe('sourcesLogic', () => {
  it('parses a sources row', () => {
    const s = parseSource({
      id: 'a',
      key: 'off',
      name: 'Open Food Facts',
      access_method: 'bulk_dump',
      verdict: 'use',
      enabled: true,
      rate_limit_per_sec: '0.05',
    });
    expect(s).toMatchObject({
      key: 'off',
      kind: 'bulk_dump',
      enabled: true,
      rateLimitPerSec: 0.05,
    });
    expect(s.licence).toBeNull();
  });
  it('keeps the newest run of each mode and ignores dry runs', () => {
    const m = lastRunsBySource([
      { id: '1', sourceKey: 'off', mode: 'delta', status: 'completed', startedAt: '2026-12-02' },
      { id: '2', sourceKey: 'off', mode: 'delta', status: 'failed', startedAt: '2026-12-03' },
      { id: '3', sourceKey: 'off', mode: 'full', status: 'completed', startedAt: '2026-11-01' },
      { id: '4', sourceKey: 'off', mode: 'dry_run', status: 'completed', startedAt: '2026-12-04' },
    ]);
    expect(m.get('off')?.delta?.id).toBe('2');
    expect(m.get('off')?.full?.id).toBe('3');
    expect(m.get('off')?.sample).toBeUndefined();
  });
  it('formats shares, rates and verdicts', () => {
    expect(shareText(0, 100)).toBe('–');
    expect(shareText(50, 100)).toBe('50 (50%)');
    expect(shareText(3, 100000)).toBe('3 (<0.1%)');
    expect(rateText(1)).toBe('1 req/s');
    expect(rateText(0.05)).toBe('1 req / 20 s');
    expect(verdictStatus('avoid')).toBe('rejected');
    expect(verdictStatus('manual_only')).toBe('pending');
  });
});
