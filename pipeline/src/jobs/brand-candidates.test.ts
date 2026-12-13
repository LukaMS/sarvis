import { describe, expect, it } from 'vitest';

import { createLogger } from '../log.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import {
  BRAND_CANDIDATES_METHOD_VERSION,
  type BrandCandidatesDeps,
  type CandidateRow,
  type CompanyRow,
  type StoredCandidate,
  type SubjectRow,
  createBrandCandidatesJob,
  diffCandidates,
} from './brand-candidates.ts';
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

const subject = (id: string, name: string, over: Partial<SubjectRow> = {}): SubjectRow => ({
  id,
  slug: name.toLowerCase().replace(/\W+/g, '-'),
  name,
  aliases: [],
  products: 10,
  coTexts: [],
  eligible: true,
  ...over,
});

const COMPANIES: CompanyRow[] = [
  { id: 'c-danone', slug: 'danone', name: 'Danone', aliases: [] },
  { id: 'c-maple', slug: 'maple-leaf-foods', name: 'Maple Leaf Foods', aliases: [] },
  { id: 'c-hershey', slug: 'the-hershey-company', name: 'The Hershey Company', aliases: [] },
];

/** An in-memory match_candidates table behind the job's deps. */
function memory(subjects: SubjectRow[], blocked: { brand_id: string; company_id: string }[] = []) {
  const rows: StoredCandidate[] = [];
  let nextId = 1;
  const deps: BrandCandidatesDeps = {
    loadCompanies: async () => COMPANIES,
    loadOwners: async () => [],
    loadNames: async () => [],
    productCounts: async () => new Map(),
    loadBlocked: async () => blocked,
    async subjects(after, limit) {
      const pending = new Set(rows.filter((r) => r.status === 'pending').map((r) => r.subject_id));
      return subjects
        .filter((s) => s.eligible || pending.has(s.id))
        .filter((s) => after === null || s.id > after)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, limit);
    },
    trigram: async (names) => names.map(() => []),
    stored: async (ids) => rows.filter((r) => ids.includes(r.subject_id)),
    async insert(list: readonly CandidateRow[]) {
      for (const r of list) {
        rows.push({
          id: nextId++,
          subject_id: r.subjectId,
          candidate_id: r.candidate.companyId,
          status: 'pending',
          decision_method: null,
          score: r.candidate.score,
          match_method: r.candidate.method,
          match_method_version: BRAND_CANDIDATES_METHOD_VERSION,
          features: { ...r.candidate.features },
          reason: r.candidate.reason,
        });
      }
      return list.length;
    },
    async update(list) {
      for (const u of list) {
        const r = rows.find((x) => x.id === u.id && x.status === 'pending')!;
        Object.assign(r, {
          score: u.candidate.score,
          match_method: u.candidate.method,
          features: { ...u.candidate.features },
          reason: u.candidate.reason,
        });
      }
      return list.length;
    },
    async supersede(ids) {
      let n = 0;
      for (const r of rows) {
        if (ids.includes(r.id) && r.status === 'pending') {
          r.status = 'superseded';
          r.decision_method = 'auto';
          n++;
        }
      }
      return n;
    },
    async revive(list) {
      for (const u of list) {
        const r = rows.find((x) => x.id === u.id && x.status === 'superseded')!;
        Object.assign(r, { status: 'pending', decision_method: null, score: u.candidate.score });
      }
      return list.length;
    },
  };
  return { deps, rows };
}

describe('diffCandidates', () => {
  const s = subject('b1', 'Danone');
  const cand = {
    companyId: 'c1',
    score: 0.9,
    method: 'name_exact' as const,
    reason: 'r',
    features: { a: 1 },
  };
  const stored = (over: Partial<StoredCandidate>): StoredCandidate => ({
    id: 1,
    subject_id: 'b1',
    candidate_id: 'c1',
    status: 'pending',
    decision_method: null,
    score: 0.9,
    match_method: 'name_exact',
    match_method_version: BRAND_CANDIDATES_METHOD_VERSION,
    features: { a: 1 },
    reason: 'r',
    ...over,
  });

  it('inserts new pairs, leaves equal rows, updates changed pending rows', () => {
    expect(diffCandidates(s, [cand], []).inserts).toHaveLength(1);
    expect(diffCandidates(s, [cand], [stored({})])).toEqual({
      inserts: [],
      updates: [],
      supersede: [],
      revive: [],
    });
    // numeric comes back from PostgREST as a number or a string
    expect(
      diffCandidates(s, [cand], [stored({ score: '0.900' as unknown as number })]).updates,
    ).toEqual([]);
    expect(diffCandidates(s, [cand], [stored({ score: 0.8 })]).updates).toHaveLength(1);
  });

  it('never touches an accepted or rejected row, and supersedes stale pending rows', () => {
    expect(diffCandidates(s, [cand], [stored({ status: 'accepted', score: 0.1 })])).toEqual({
      inserts: [],
      updates: [],
      supersede: [],
      revive: [],
    });
    expect(
      diffCandidates(s, [], [stored({}), stored({ id: 2, status: 'rejected' })]).supersede,
    ).toEqual([1]);
    // An older version's pending row gives way to this version's.
    const old = stored({ id: 3, match_method_version: 'brand-candidates@0.9.0' });
    expect(diffCandidates(s, [cand], [old])).toMatchObject({ supersede: [3] });
    expect(diffCandidates(s, [cand], [old]).inserts).toHaveLength(1);
  });

  it('revives a row it superseded itself, never one an admin superseded', () => {
    const auto = stored({ status: 'superseded', decision_method: 'auto' });
    expect(diffCandidates(s, [cand], [auto])).toEqual({
      inserts: [],
      updates: [],
      supersede: [],
      revive: [{ id: 1, subjectId: 'b1', candidate: cand }],
    });
    const admin = stored({ status: 'superseded', decision_method: 'admin' });
    expect(diffCandidates(s, [cand], [admin])).toEqual({
      inserts: [],
      updates: [],
      supersede: [],
      revive: [],
    });
  });
});

describe('brand-candidates job', () => {
  const subjects = () => [
    subject('b1', 'Danone'),
    subject('b2', 'Maple Leaf'),
    subject('b3', "Reese's", { coTexts: [{ text: "Reese's,Hershey", products: 5 }] }),
    subject('b4', 'Organika'),
  ];

  it('writes candidates once; a second run reads nothing', async () => {
    const m = memory(subjects());
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    const r1 = await runJob(createBrandCandidatesJob(m.deps), full, { store, log: silent });
    expect(r1.status).toBe('completed');
    expect(r1.counts).toMatchObject({ fetched: 3, inserted: 3, updated: 0 });
    expect(m.rows.map((r) => [r.subject_id, r.candidate_id, r.match_method])).toEqual([
      ['b1', 'c-danone', 'name_exact'],
      ['b2', 'c-maple', 'rule:name-prefix'],
      ['b3', 'c-hershey', 'rule:text-company'],
    ]);

    const r2 = await runJob(createBrandCandidatesJob(m.deps), full, { store, log: silent });
    expect(r2.counts).toMatchObject({ fetched: 0, inserted: 0, updated: 0 });
  });

  it('supersedes the pending rows of a brand that gained an owner', async () => {
    const list = subjects();
    const m = memory(list);
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    await runJob(createBrandCandidatesJob(m.deps), full, { store, log: silent });
    list[0]!.eligible = false;
    const r = await runJob(createBrandCandidatesJob(m.deps), full, { store, log: silent });
    expect(r.counts).toMatchObject({ fetched: 1, inserted: 0, updated: 1 });
    expect(m.rows.find((x) => x.subject_id === 'b1')!.status).toBe('superseded');
    const r3 = await runJob(createBrandCandidatesJob(m.deps), full, { store, log: silent });
    expect(r3.counts).toMatchObject({ fetched: 0, updated: 0 });

    // It loses the owner again: the same row comes back, no duplicate.
    list[0]!.eligible = true;
    const r4 = await runJob(createBrandCandidatesJob(m.deps), full, { store, log: silent });
    expect(r4.counts).toMatchObject({ fetched: 1, inserted: 0, updated: 1 });
    expect(m.rows.filter((x) => x.subject_id === 'b1').map((x) => x.status)).toEqual(['pending']);
    const r5 = await runJob(createBrandCandidatesJob(m.deps), full, { store, log: silent });
    expect(r5.counts).toMatchObject({ fetched: 0, updated: 0 });
  });

  it('skips a pair an admin rejected', async () => {
    const m = memory(subjects(), [{ brand_id: 'b1', company_id: 'c-danone' }]);
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    await runJob(createBrandCandidatesJob(m.deps), full, { store, log: silent });
    expect(m.rows.some((r) => r.subject_id === 'b1')).toBe(false);
  });

  it('a dry run writes nothing; a sample stops at N brands', async () => {
    const dry = memory(subjects());
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    const r1 = await runJob(
      createBrandCandidatesJob(dry.deps),
      { ...full, mode: 'dry_run' },
      { store, log: silent },
    );
    expect(r1.counts).toMatchObject({ fetched: 3, valid: 3, inserted: 0 });
    expect(dry.rows).toEqual([]);

    const sample = memory(subjects());
    const r2 = await runJob(
      createBrandCandidatesJob(sample.deps),
      { ...full, mode: 'sample', sampleSize: 2 },
      { store, log: silent },
    );
    expect(r2.counts).toMatchObject({ fetched: 2, inserted: 2 });
  });

  it('is registered', () => {
    expect(listJobNames()).toContain('brand-candidates');
  });
});
