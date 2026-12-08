import { describe, expect, it } from 'vitest';

import type { ReviewItem } from '../db/writers/review.ts';
import { createLogger } from '../log.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import {
  AUTO_ACCEPT_THRESHOLDS,
  type ApplyBrandLinksDeps,
  type ApplyItem,
  type BrandRow,
  type BrandSubject,
  type CandidateRow,
  bestPending,
  createApplyBrandLinksJob,
  decide,
  priorityOf,
  queueItem,
} from './apply-brand-links.ts';
import { listJobNames } from './index.ts';
import { JOB_SOURCE_KEY, type JobOptions, runJob } from './runner.ts';

const JOB_SOURCE: SourceRow = {
  id: 'src-derived',
  key: JOB_SOURCE_KEY,
  verdict: 'use',
  enabled: true,
  rate_limit_per_sec: 1,
};
const silent = createLogger({}, () => {});
const full: JobOptions = { mode: 'full', trigger: 'cli' };

const brand = (id: string, over: Partial<BrandRow> = {}): BrandRow => ({
  id,
  slug: id,
  name: id.toUpperCase(),
  review_status: 'approved',
  status: 'active',
  ...over,
});

const cand = (
  id: number,
  subject: string,
  company: string,
  score: number,
  method = 'name_exact',
  status = 'pending',
): CandidateRow => ({
  id,
  subject_id: subject,
  candidate_id: company,
  score,
  match_method: method,
  status,
});

const subject = (over: Partial<BrandSubject> = {}): BrandSubject => ({
  brand: brand('b1'),
  products: 30,
  hasOwner: false,
  best: { ...cand(1, 'b1', 'c1', 0.9), companySlug: 'acme' },
  queued: false,
  ...over,
});

describe('decide', () => {
  it('accepts a candidate at or above its tier threshold', () => {
    expect(decide(subject(), { name_exact: 0.9 })).toEqual({ kind: 'accept', threshold: 0.9 });
    expect(decide(subject(), { name_exact: 0.95 })).toEqual({ kind: 'queue_candidate' });
    expect(decide(subject(), { trigram: 0.5 })).toEqual({ kind: 'queue_candidate' });
  });

  it('queues only brands on 20+ products, once', () => {
    expect(decide(subject({ products: 19 }), {})).toEqual({ kind: 'none' });
    expect(decide(subject({ queued: true }), {})).toEqual({ kind: 'none' });
    expect(decide(subject({ best: null }), {})).toEqual({ kind: 'queue_brand' });
  });

  it('leaves brands with an owner, and brands not approved or not active, alone', () => {
    expect(decide(subject({ hasOwner: true }), { name_exact: 0 })).toEqual({ kind: 'none' });
    const pending = subject({ brand: brand('b1', { review_status: 'pending' }) });
    expect(decide(pending, { name_exact: 0 })).toEqual({ kind: 'none' });
    const merged = subject({ brand: brand('b1', { status: 'merged' }) });
    expect(decide(merged, {})).toEqual({ kind: 'none' });
  });

  it('applies no threshold today (P4.16 calibration)', () => {
    expect(AUTO_ACCEPT_THRESHOLDS).toEqual({});
  });
});

describe('helpers', () => {
  it('picks the best pending candidate, lowest id on a tie', () => {
    const best = bestPending([
      cand(3, 'b1', 'c3', 0.7),
      cand(2, 'b1', 'c2', 0.7),
      cand(1, 'b1', 'c1', 0.99, 'name_exact', 'rejected'),
      cand(4, 'b2', 'c4', 0.5),
    ]);
    expect(best.get('b1')!.id).toBe(2);
    expect(best.get('b2')!.id).toBe(4);
  });

  it('builds queue rows for a candidate and for a brand with none', () => {
    const s = subject();
    expect(queueItem({ subject: s, decision: { kind: 'queue_candidate' } })).toMatchObject({
      item_type: 'match_candidate',
      item_table: 'match_candidates',
      item_id: '1',
      priority: 50,
    });
    const b = queueItem({ subject: subject({ best: null }), decision: { kind: 'queue_brand' } });
    expect(b).toMatchObject({ item_type: 'brand', item_table: 'brands', item_id: 'b1' });
    expect(b.reason).toMatch(/no owner candidate/);
  });

  it('gives bigger brands a higher priority, capped', () => {
    expect(priorityOf(20)).toBe(50);
    expect(priorityOf(520)).toBe(60);
    expect(priorityOf(100_000)).toBe(90);
  });

  it('is registered', () => {
    expect(listJobNames()).toContain('apply-brand-links');
  });
});

/** In-memory tables behind the job's deps. */
function memory() {
  const brands = [
    brand('b1'), // 30 products, candidate 0.95 name_exact
    brand('b2'), // 40 products, candidate 0.6 trigram
    brand('b3'), // 25 products, no candidate
    brand('b4'), // 5 products, candidate: long tail
    brand('b5'), // 50 products, has an owner
  ];
  const counts = new Map([
    ['b1', 30],
    ['b2', 40],
    ['b3', 25],
    ['b4', 5],
    ['b5', 50],
  ]);
  const candidates = [
    cand(1, 'b1', 'c1', 0.95),
    cand(2, 'b2', 'c2', 0.6, 'trigram'),
    cand(3, 'b4', 'c4', 0.95),
    cand(4, 'b5', 'c5', 0.95),
  ];
  const owned = new Set(['b5']);
  const queue: ReviewItem[] = [];
  const edges: { brand: string; company: string; candidate: number }[] = [];
  const deps: ApplyBrandLinksDeps = {
    loadCandidates: async () => candidates.map((c) => ({ ...c })),
    loadOwned: async () => new Set(owned),
    productCounts: async () => counts,
    loadBrands: async (ids) => brands.filter((b) => ids.includes(b.id)),
    companySlugs: async (ids) => new Map(ids.map((id) => [id, `slug-${id}`])),
    queuedIds: async (table, ids) =>
      new Set(
        queue
          .filter((q) => q.item_table === table && ids.includes(q.item_id))
          .map((q) => q.item_id),
      ),
    async accept(item: ApplyItem) {
      const best = item.subject.best!;
      if (owned.has(best.subject_id)) return { accepted: false };
      owned.add(best.subject_id);
      edges.push({ brand: best.subject_id, company: best.candidate_id, candidate: best.id });
      candidates.find((c) => c.id === best.id)!.status = 'accepted';
      return { accepted: true };
    },
    async queue(items) {
      queue.push(...items);
      return items.length;
    },
  };
  return { deps, queue, edges, owned };
}

describe('the job', () => {
  it('with no thresholds, queues the big brands and accepts nothing; a second run changes nothing', async () => {
    const m = memory();
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    const job = () => createApplyBrandLinksJob(m.deps, { thresholds: {} });
    const r1 = await runJob(job(), full, { store, log: silent });
    expect(r1.status).toBe('completed');
    expect(m.edges).toEqual([]);
    expect(m.queue.map((q) => [q.item_type, q.item_id])).toEqual([
      ['match_candidate', '1'],
      ['match_candidate', '2'],
      ['brand', 'b3'],
    ]);
    const r2 = await runJob(job(), full, { store, log: silent });
    expect(r2.counts).toMatchObject({ fetched: 0, inserted: 0, updated: 0 });
    expect(m.queue).toHaveLength(3);
  });

  it('accepts what clears a threshold and queues the rest', async () => {
    const m = memory();
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    const job = () => createApplyBrandLinksJob(m.deps, { thresholds: { name_exact: 0.9 } });
    await runJob(job(), full, { store, log: silent });
    // b1 and the long-tail b4 are accepted; b5 already had an owner.
    expect(m.edges.map((e) => e.brand)).toEqual(['b1', 'b4']);
    expect(m.queue.map((q) => q.item_id)).toEqual(['2', 'b3']);
    const r2 = await runJob(job(), full, { store, log: silent });
    expect(r2.counts).toMatchObject({ fetched: 0, inserted: 0, updated: 0 });
  });

  it('writes nothing on a dry run', async () => {
    const m = memory();
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    await runJob(
      createApplyBrandLinksJob(m.deps, { thresholds: { name_exact: 0.9 } }),
      {
        mode: 'dry_run',
        trigger: 'cli',
      },
      { store, log: silent },
    );
    expect(m.edges).toEqual([]);
    expect(m.queue).toEqual([]);
  });
});
