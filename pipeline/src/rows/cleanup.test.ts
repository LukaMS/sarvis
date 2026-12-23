import { readFileSync, readdirSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  type CandidateRow,
  DOCUMENT_LINKS,
  type DocumentRow,
  NEVER_PURGED,
  type QueueRow,
  ROW_RULES,
  describeRows,
  planAged,
  planMatchCandidates,
  planOffLookups,
  planReviewQueue,
  planUnlinkedDocuments,
} from './cleanup.ts';
import { type SubjectLink, planLinkCap } from './links.ts';

const NOW = new Date('2026-12-14T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

describe('the rule list', () => {
  it('runs the nine rules in order and never names a table that is never purged', () => {
    expect(ROW_RULES.map((r) => r.name)).toEqual([
      'run-events',
      'validation-failures',
      'off-lookups',
      'off-lookup-calls',
      'match-candidates',
      'review-queue',
      'budget-snapshots',
      'article-links',
      'unlinked-documents',
    ]);
    const never = new Set(NEVER_PURGED.map((t) => t.table));
    expect(['ingestion_runs', 'audit_log', 'raw_objects'].every((t) => never.has(t))).toBe(true);
    for (const r of ROW_RULES) expect(never.has(r.table)).toBe(false);
  });
});

describe('planAged (run events, validation failures, lookup calls)', () => {
  it('deletes rows past the window and keeps the ones inside it', () => {
    const plan = planAged(
      [
        { key: 1, at: daysAgo(31) },
        { key: 2, at: daysAgo(29) },
        { key: 3, at: daysAgo(400) },
      ],
      NOW,
      30,
    );
    expect(plan.delete).toEqual([1, 3]);
    expect(plan.kept).toEqual({ 'within 30 day(s)': 1 });
    expect(plan.read).toBe(3);
  });

  it('keeps a lookup call from the last day (the claim still counts it)', () => {
    const plan = planAged(
      [
        { key: 1, at: daysAgo(0.5) },
        { key: 2, at: daysAgo(2) },
      ],
      NOW,
      1,
    );
    expect(plan.delete).toEqual([2]);
  });
});

describe('planOffLookups', () => {
  it('keeps every found row, however old: categorize-tags reads its answer', () => {
    const plan = planOffLookups(
      [
        { gtin: '00000000000017', outcome: 'found', calledAt: daysAgo(300) },
        { gtin: '00000000000024', outcome: 'not_found', calledAt: daysAgo(31) },
        { gtin: '00000000000031', outcome: 'error', calledAt: daysAgo(45) },
        { gtin: '00000000000048', outcome: 'pending', calledAt: daysAgo(60) },
        { gtin: '00000000000055', outcome: 'not_found', calledAt: daysAgo(3) },
      ],
      NOW,
    );
    expect(plan.delete).toEqual(['00000000000024', '00000000000031', '00000000000048']);
    expect(plan.kept).toEqual({
      'found (categorize-tags reads the answer)': 1,
      'within 30 days': 1,
    });
  });
});

describe('planMatchCandidates', () => {
  const base: CandidateRow = {
    id: 1,
    kind: 'brand_company',
    status: 'superseded',
    decisionMethod: 'auto',
    decidedBy: null,
    decidedAt: daysAgo(40),
    queued: false,
    referenced: false,
  };

  it('deletes a brand_company row the job superseded 30+ days ago that nothing reads', () => {
    expect(planMatchCandidates([base], NOW).delete).toEqual([1]);
  });

  it('never deletes a decided row inside or past the window: rejected, accepted, superseded by an admin', () => {
    const rows: CandidateRow[] = [
      {
        ...base,
        id: 2,
        status: 'rejected',
        decisionMethod: 'admin',
        decidedBy: 'u1',
        decidedAt: daysAgo(400),
      },
      // A rejected row a job wrote is read the same way by brand-candidates.
      { ...base, id: 3, status: 'rejected', decisionMethod: 'auto', decidedAt: daysAgo(400) },
      {
        ...base,
        id: 4,
        status: 'accepted',
        decisionMethod: 'admin',
        decidedBy: 'u1',
        decidedAt: daysAgo(400),
      },
      { ...base, id: 5, decisionMethod: 'admin', decidedBy: 'u1', decidedAt: daysAgo(400) },
      // The merge RPCs supersede with decision admin and an actor; a missing actor is still a person's method.
      { ...base, id: 6, decisionMethod: 'admin', decidedBy: null, decidedAt: daysAgo(400) },
    ];
    const plan = planMatchCandidates(rows, NOW);
    expect(plan.delete).toEqual([]);
    expect(plan.kept).toEqual({
      'rejected (brand-candidates blocks the pair)': 2,
      accepted: 1,
      'superseded by a person': 2,
    });
  });

  it('keeps a superseded row a job reads: queued, or pointed at by an edge or listing', () => {
    const plan = planMatchCandidates(
      [
        { ...base, id: 7, queued: true },
        { ...base, id: 8, referenced: true },
        { ...base, id: 9, kind: 'listing_product' },
        { ...base, id: 10, decidedAt: daysAgo(10) },
      ],
      NOW,
    );
    expect(plan.delete).toEqual([]);
    expect(plan.kept).toEqual({
      'has a queue row (apply-brand-links reads it)': 1,
      'an edge or listing points at it': 1,
      'superseded listing_product': 1,
      'within 30 days': 1,
    });
  });
});

describe('planReviewQueue', () => {
  const base: QueueRow = {
    id: 1,
    status: 'dismissed',
    resolvedAt: daysAgo(100),
    resolvedBy: null,
    itemExists: false,
  };

  it('deletes a row a job resolved 90+ days ago whose item is gone', () => {
    expect(planReviewQueue([base], NOW).delete).toEqual([1]);
  });

  it('keeps open rows, rows a person resolved, rows whose item exists, and recent ones', () => {
    const plan = planReviewQueue(
      [
        { ...base, id: 2, status: 'open', resolvedAt: null },
        // A person's decision, past the window and with its item gone, still stays (D-153).
        { ...base, id: 3, status: 'resolved', resolvedBy: 'u1', resolvedAt: daysAgo(400) },
        // apply-brand-links, defunct-owners and the review writer read it to queue the item once.
        { ...base, id: 4, itemExists: true, resolvedAt: daysAgo(400) },
        { ...base, id: 5, resolvedAt: daysAgo(30) },
      ],
      NOW,
    );
    expect(plan.delete).toEqual([]);
    expect(plan.kept).toEqual({
      open: 1,
      'resolved by a person': 1,
      'its item exists (jobs queue an item once)': 1,
      'within 90 days': 1,
    });
  });
});

describe('planUnlinkedDocuments', () => {
  const doc = (id: string, over: Partial<DocumentRow> = {}): DocumentRow => ({
    id,
    kind: 'news',
    createdAt: daysAgo(31),
    linkedBy: null,
    ...over,
  });

  it('deletes an old document nothing links to, and keeps a linked or a new one', () => {
    const plan = planUnlinkedDocuments(
      [
        doc('gone'),
        doc('new', { createdAt: daysAgo(29) }),
        doc('cited', { linkedBy: 'score_citations' }),
        doc('waiting', { linkedBy: 'article_candidates' }),
        doc('wiki', { kind: 'wikipedia' }),
      ],
      NOW,
    );
    expect(plan.delete).toEqual(['gone', 'wiki']);
    expect(plan.kept).toEqual({
      'within 30 days': 1,
      'linked: score_citations': 1,
      'linked: article_candidates': 1,
    });
  });

  it('keeps every SEC filing: catalog-evidence finds them by CIK, not by a key', () => {
    const plan = planUnlinkedDocuments([doc('10-K', { kind: 'sec_filing' })], NOW);
    expect(plan.delete).toEqual([]);
  });

  it('looks at every column that references documents', () => {
    const dir = new URL('../../../supabase/migrations/', import.meta.url);
    const found = readdirSync(dir).flatMap((file) => {
      const sql = readFileSync(new URL(file, dir), 'utf8');
      return [...sql.matchAll(/(\w+) uuid[^,;]*? references public\.documents\b/g)].map((m) => {
        const table = [...sql.slice(0, m.index).matchAll(/(?:create|alter) table public\.(\w+)/g)];
        return `${table.at(-1)![1]}.${m[1]}`;
      });
    });
    expect(DOCUMENT_LINKS.map((l) => `${l.table}.${l.column}`).sort()).toEqual(found.sort());
  });
});

describe('planLinkCap', () => {
  it('counts each company or brand on its own, and says what it keeps', () => {
    const links = (subject: string, n: number, over: Partial<SubjectLink> = {}): SubjectLink[] =>
      Array.from({ length: n }, (_, i) => ({
        id: Number(`${subject}${String(i).padStart(3, '0')}`),
        subject,
        relevance: 0.6,
        stance: 'neutral',
        publishedAt: daysAgo(i),
        reviewStatus: 'pending',
        decisionMethod: null,
        ...over,
      }));
    const rejected = links('3', 5, { reviewStatus: 'rejected', decisionMethod: 'admin' });
    const plan = planLinkCap([...links('1', 32), ...links('2', 30), ...rejected]);
    // Company 1's two oldest.
    expect(plan).toEqual({
      read: 67,
      delete: [1030, 1031],
      kept: { byPerson: 5, withinCap: 60 },
    });
  });
});

describe('describeRows', () => {
  it('prints one line per rule with its kept reasons, then the tables never purged', () => {
    const lines = describeRows(
      [
        {
          rule: 'run-events',
          table: 'ingestion_run_events',
          what: 'old events',
          plan: { read: 3, delete: [1, 2], kept: { 'within 30 day(s)': 1 } },
          deleted: 0,
        },
      ],
      true,
    );
    expect(lines[0]).toMatch(/run-events .* would delete +2 of +3 read/);
    expect(lines[1]).toMatch(/kept +1 +within 30 day\(s\)/);
    expect(lines).toContain('Never purged:');
  });
});
