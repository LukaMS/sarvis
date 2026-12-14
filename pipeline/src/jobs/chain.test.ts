import { describe, expect, it } from 'vitest';

import { ConfigurationError } from '../errors.ts';
import { DERIVED_CHAIN, chainJobs, runChain } from './chain.ts';
import { listJobNames } from './index.ts';

describe('derived chain', () => {
  it('names only registered jobs, in the dependency order', () => {
    for (const j of DERIVED_CHAIN) expect(listJobNames()).toContain(j);
    expect(DERIVED_CHAIN.indexOf('link-brands')).toBeLessThan(
      DERIVED_CHAIN.indexOf('brand-candidates'),
    );
    expect(DERIVED_CHAIN.indexOf('brand-candidates')).toBeLessThan(
      DERIVED_CHAIN.indexOf('apply-brand-links'),
    );
    expect(DERIVED_CHAIN.indexOf('categorize-tags')).toBeLessThan(
      DERIVED_CHAIN.indexOf('categorize-names'),
    );
    expect(DERIVED_CHAIN.indexOf('categorize-names')).toBeLessThan(
      DERIVED_CHAIN.indexOf('price-bounds'),
    );
  });

  it('refuses an unknown chain', () => {
    expect(() => chainJobs('nope')).toThrow(ConfigurationError);
  });

  it('runs every job when each completes', async () => {
    const ran: string[] = [];
    const r = await runChain(['a', 'b', 'c'], async (j) => {
      ran.push(j);
      return { status: 'completed', runId: j };
    });
    expect(ran).toEqual(['a', 'b', 'c']);
    expect(r.ok).toBe(true);
  });

  it('stops at the first job that did not complete and reports its status', async () => {
    const ran: string[] = [];
    const r = await runChain(['a', 'b', 'c'], async (j) => {
      ran.push(j);
      return { status: j === 'b' ? 'completed_with_errors' : 'completed', runId: j };
    });
    expect(ran).toEqual(['a', 'b']);
    expect(r.ok).toBe(false);
    expect(r.exitStatus).toBe('completed_with_errors');
  });
});
