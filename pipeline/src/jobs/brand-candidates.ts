// The brand-candidates job (P4.14, D-103): every brand without an owner gets up to two scored
// company candidates in `match_candidates` (kind `brand_company`), each with its rule's reason
// and inputs. Nothing is accepted here (P4.16 calibrates and applies).
//
// `prepare` loads the approved companies, the brands with an approved current owner, every brand
// name (for the common-word guard) and the pairs an admin rejected (a rejected edge or candidate
// is never proposed again). `read` pages through `brand_company_subjects` (brands with no owner,
// plus any brand still holding pending candidates), asks `brand_company_trigram` for the page's
// names, scores each brand with `brandCompanyCandidates` (packages/core) and diffs the result
// against the stored rows of this version. It returns only brands whose rows would change, so a
// second run reads nothing. `write` inserts new rows, updates changed pending rows, and marks
// pending rows that are no longer proposed `superseded` (decision `auto`) and dismisses their open
// queue rows. A row this version superseded itself is made `pending` again when it is proposed
// again (P5B.15); accepted and rejected rows, and rows an admin superseded, are never touched
// (PLAN Phase 4 rules).
import {
  BRAND_COMPANY_SCORING,
  type BrandCompanyCandidate,
  type BrandCompanyIndex,
  type MatchCompany,
  type MatchSubject,
  type OwnedBrand,
  type TrigramHit,
  brandCompanyCandidates,
  buildBrandCompanyIndex,
} from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { selectIn } from '../db/query.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import type { SourceEvent } from '../sources/source.ts';
import type { Job } from './job.ts';

export const BRAND_CANDIDATES_JOB_NAME = 'brand-candidates';
export const BRAND_CANDIDATES_JOB_VERSION = '1.0.0';
// The version stays 1.0.0 in P5B.15: the scoring is unchanged, and a new version would supersede
// every stored row and re-insert it.
/** `match_method_version` of every row the job writes. */
export const BRAND_CANDIDATES_METHOD_VERSION = `brand-candidates@${BRAND_CANDIDATES_JOB_VERSION}`;
/** Subjects per RPC page. */
const SUBJECT_PAGE = 500;
/** Names per trigram call. */
const TRIGRAM_CHUNK = 250;
/** Trigram hits asked for per name. */
const TRIGRAM_PER_NAME = 3;
const PAGE = 1000;
const EXAMPLES_PER_TIER = 5;

// ---------------------------------------------------------------------------------------------
// Rows.

export interface SubjectRow extends MatchSubject {
  slug: string;
  /** False for a brand that only still holds pending rows (it gained an owner, or was merged). */
  eligible: boolean;
}

export interface CompanyRow {
  id: string;
  slug: string;
  name: string;
  aliases: string[];
}

export interface OwnerRow {
  brand_id: string;
  company_id: string;
}

export interface NameRow {
  id: string;
  name: string;
  aliases: string[];
}

/** A stored brand_company row. */
export interface StoredCandidate {
  id: number;
  subject_id: string;
  candidate_id: string;
  status: string;
  decision_method: string | null;
  score: number;
  match_method: string;
  match_method_version: string;
  features: Record<string, unknown> | null;
  reason: string | null;
}

export interface CandidateRow {
  subjectId: string;
  candidate: BrandCompanyCandidate;
}

export interface BrandCandidatesItem {
  subject: SubjectRow;
  desired: BrandCompanyCandidate[];
  inserts: CandidateRow[];
  updates: (CandidateRow & { id: number })[];
  supersede: number[];
  /** Rows this version superseded that are proposed again: back to `pending`. */
  revive: (CandidateRow & { id: number })[];
}

export type BrandCandidatesChange = BrandCandidatesItem;

export interface BrandCandidatesDeps {
  loadCompanies(): Promise<CompanyRow[]>;
  loadOwners(): Promise<OwnerRow[]>;
  loadNames(): Promise<NameRow[]>;
  /** Products per brand (brands with any). */
  productCounts(): Promise<Map<string, number>>;
  /** (brand, company) pairs with a rejected edge or rejected brand_company candidate. */
  loadBlocked(): Promise<{ brand_id: string; company_id: string }[]>;
  subjects(after: string | null, limit: number): Promise<SubjectRow[]>;
  trigram(names: readonly string[], min: number, perName: number): Promise<TrigramHit[][]>;
  stored(subjectIds: readonly string[]): Promise<StoredCandidate[]>;
  insert(rows: readonly CandidateRow[], runId: string): Promise<number>;
  update(rows: readonly (CandidateRow & { id: number })[], runId: string): Promise<number>;
  /** Sets these `superseded` (auto) and dismisses their open review_queue rows. */
  supersede(ids: readonly number[]): Promise<number>;
  /** Makes these auto-superseded rows `pending` again with the new values. */
  revive(rows: readonly (CandidateRow & { id: number })[], runId: string): Promise<number>;
}

// ---------------------------------------------------------------------------------------------
// The diff (pure).

const sameFeatures = (a: Record<string, unknown> | null, b: Record<string, unknown>) =>
  JSON.stringify(Object.entries(a ?? {}).sort()) === JSON.stringify(Object.entries(b).sort());

/**
 * What must change for one brand: rows to insert, pending rows to update and to supersede, and
 * rows the job superseded (decision `auto`) to make pending again.
 */
export function diffCandidates(
  subject: SubjectRow,
  desired: readonly BrandCompanyCandidate[],
  stored: readonly StoredCandidate[],
  version: string = BRAND_CANDIDATES_METHOD_VERSION,
): Omit<BrandCandidatesItem, 'subject' | 'desired'> {
  const mine = new Map(
    stored.filter((s) => s.match_method_version === version).map((s) => [s.candidate_id, s]),
  );
  const inserts: CandidateRow[] = [];
  const updates: (CandidateRow & { id: number })[] = [];
  const revive: (CandidateRow & { id: number })[] = [];
  const keep = new Set<number>();
  for (const c of desired) {
    const s = mine.get(c.companyId);
    if (!s) inserts.push({ subjectId: subject.id, candidate: c });
    else {
      keep.add(s.id);
      if (s.status === 'superseded' && s.decision_method === 'auto') {
        revive.push({ id: s.id, subjectId: subject.id, candidate: c });
        continue;
      }
      if (s.status !== 'pending') continue; // a decision is never overwritten
      const same =
        Number(s.score) === c.score &&
        s.match_method === c.method &&
        s.reason === c.reason &&
        sameFeatures(s.features, c.features);
      if (!same) updates.push({ id: s.id, subjectId: subject.id, candidate: c });
    }
  }
  const supersede = stored
    .filter((s) => s.status === 'pending' && !keep.has(s.id))
    .map((s) => s.id)
    .sort((a, b) => a - b);
  return { inserts, updates, supersede, revive };
}

// ---------------------------------------------------------------------------------------------
// The job.

interface Tally {
  scanned: number;
  eligible: number;
  noCandidate: number;
  bigNoCandidate: number;
  candidates: number;
  byTier: Record<string, number>;
  /** Brands whose best candidate is in this tier. */
  bestByTier: Record<string, number>;
  commonWord: number;
  examples: Record<string, { brand: string; company: string; score: number; reason: string }[]>;
}

const emptyTally = (): Tally => ({
  scanned: 0,
  eligible: 0,
  noCandidate: 0,
  bigNoCandidate: 0,
  candidates: 0,
  byTier: {},
  bestByTier: {},
  commonWord: 0,
  examples: {},
});

export function createBrandCandidatesJob(
  deps: BrandCandidatesDeps,
  opts: { batchSize?: number } = {},
): Job<BrandCandidatesItem, BrandCandidatesChange> {
  let index: BrandCompanyIndex | null = null;
  let blocked = new Map<string, Set<string>>();
  let tally = emptyTally();
  let companySlug = new Map<string, string>();

  async function score(page: SubjectRow[]): Promise<Map<string, BrandCompanyCandidate[]>> {
    const idx = index!;
    const live = page.filter((s) => s.eligible);
    const hits: TrigramHit[][] = [];
    for (let i = 0; i < live.length; i += TRIGRAM_CHUNK) {
      const chunk = live.slice(i, i + TRIGRAM_CHUNK).map((s) => s.name);
      hits.push(...(await deps.trigram(chunk, BRAND_COMPANY_SCORING.trigramMin, TRIGRAM_PER_NAME)));
    }
    const out = new Map<string, BrandCompanyCandidate[]>();
    live.forEach((s, i) => {
      out.set(s.id, brandCompanyCandidates(idx, s, hits[i] ?? [], blocked.get(s.id)));
    });
    return out;
  }

  function count(s: SubjectRow, desired: readonly BrandCompanyCandidate[]): void {
    tally.scanned++;
    if (!s.eligible) return;
    tally.eligible++;
    if (desired.length === 0) {
      tally.noCandidate++;
      if (s.products >= 20) tally.bigNoCandidate++;
      return;
    }
    tally.candidates += desired.length;
    if (desired[0]!.features.common_word) tally.commonWord++;
    tally.bestByTier[desired[0]!.method] = (tally.bestByTier[desired[0]!.method] ?? 0) + 1;
    for (const c of desired) {
      tally.byTier[c.method] = (tally.byTier[c.method] ?? 0) + 1;
      const ex = (tally.examples[c.method] ??= []);
      if (ex.length < EXAMPLES_PER_TIER && s.products >= 5) {
        ex.push({
          brand: s.slug,
          company: companySlug.get(c.companyId) ?? c.companyId,
          score: c.score,
          reason: c.reason,
        });
      }
    }
  }

  return {
    name: BRAND_CANDIDATES_JOB_NAME,
    version: BRAND_CANDIDATES_JOB_VERSION,
    batchSize: opts.batchSize ?? 500,

    async prepare(ctx) {
      tally = emptyTally();
      const [companies, owners, names, rejected, products] = await Promise.all([
        deps.loadCompanies(),
        deps.loadOwners(),
        deps.loadNames(),
        deps.loadBlocked(),
        deps.productCounts(),
      ]);
      const owned = new Map<string, number>();
      for (const o of owners) {
        const n = products.get(o.brand_id) ?? 0;
        owned.set(o.company_id, (owned.get(o.company_id) ?? 0) + n);
      }
      const nameById = new Map(names.map((n) => [n.id, n]));
      const ownedBrands: OwnedBrand[] = owners.flatMap((o) => {
        const b = nameById.get(o.brand_id);
        return b ? [{ name: b.name, aliases: b.aliases, companyId: o.company_id }] : [];
      });
      const matchCompanies: MatchCompany[] = companies.map((c) => ({
        ...c,
        ownedProducts: owned.get(c.id) ?? 0,
      }));
      index = buildBrandCompanyIndex({
        companies: matchCompanies,
        ownedBrands,
        names: [...names.map((n) => n.name), ...companies.map((c) => c.name)],
      });
      companySlug = new Map(companies.map((c) => [c.id, c.slug]));
      blocked = new Map();
      for (const r of rejected) {
        const set = blocked.get(r.brand_id) ?? new Set();
        set.add(r.company_id);
        blocked.set(r.brand_id, set);
      }
      ctx.log.info('Companies and brands loaded.', {
        companies: companies.length,
        owned_brands: ownedBrands.length,
        names: names.length,
        blocked_pairs: rejected.length,
      });
    },

    async read(after, limit) {
      if (!index) throw new ConfigurationError('brand-candidates read before prepare.');
      const out: BrandCandidatesItem[] = [];
      let cursor = after;
      for (;;) {
        const page = await deps.subjects(cursor, SUBJECT_PAGE);
        if (page.length === 0) return out;
        const desiredBy = await score(page);
        const stored = await deps.stored(page.map((s) => s.id));
        const storedBy = new Map<string, StoredCandidate[]>();
        for (const s of stored) {
          const list = storedBy.get(s.subject_id) ?? [];
          list.push(s);
          storedBy.set(s.subject_id, list);
        }
        for (const subject of page) {
          const desired = desiredBy.get(subject.id) ?? [];
          count(subject, desired);
          const diff = diffCandidates(subject, desired, storedBy.get(subject.id) ?? []);
          const n =
            diff.inserts.length + diff.updates.length + diff.supersede.length + diff.revive.length;
          if (n === 0) continue;
          out.push({ subject, desired, ...diff });
          // Stop at the limit; the runner resumes after this subject.
          if (out.length === limit) return out;
        }
        if (page.length < SUBJECT_PAGE) return out;
        cursor = page[page.length - 1]!.id;
      }
    },

    idOf: (item) => item.subject.id,

    work(items) {
      return { changes: items, unchanged: 0 };
    },

    async write(changes, ctx): Promise<UpsertCounts> {
      const counts = emptyUpsertCounts();
      const inserts = changes.flatMap((c) => c.inserts);
      const updates = changes.flatMap((c) => c.updates);
      const supersede = changes.flatMap((c) => c.supersede);
      const revive = changes.flatMap((c) => c.revive);
      if (inserts.length > 0) counts.inserted += await deps.insert(inserts, ctx.runId);
      if (updates.length > 0) counts.updated += await deps.update(updates, ctx.runId);
      if (supersede.length > 0) counts.updated += await deps.supersede(supersede);
      if (revive.length > 0) counts.updated += await deps.revive(revive, ctx.runId);
      return counts;
    },

    finish: () => [
      {
        severity: 'info',
        eventType: 'brand_candidates_summary',
        message:
          `${tally.eligible} brand(s) without an owner scanned: ${tally.candidates} candidate(s), ` +
          `${tally.noCandidate} brand(s) with none (${tally.bigNoCandidate} on 20+ products); ` +
          `best tier: ${Object.entries(tally.bestByTier)
            .sort()
            .map(([k, v]) => `${k} ${v}`)
            .join(', ')}; ${tally.commonWord} under the common-word guard.`,
        details: {
          scanned: tally.scanned,
          eligible: tally.eligible,
          candidates: tally.candidates,
          no_candidate: tally.noCandidate,
          no_candidate_20_plus: tally.bigNoCandidate,
          by_tier: tally.byTier,
          best_by_tier: tally.bestByTier,
          common_word: tally.commonWord,
          examples: tally.examples,
        },
      } satisfies SourceEvent,
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// The dev database.

const fail = (what: string, error: { message: string }) =>
  new DatabaseError(`${what}: ${error.message}`, error);

async function allPages<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw fail(what, error as { message: string });
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

const rowOf = (r: CandidateRow, runId: string) => ({
  kind: 'brand_company',
  subject_type: 'brands',
  subject_id: r.subjectId,
  candidate_type: 'companies',
  candidate_id: r.candidate.companyId,
  score: r.candidate.score,
  match_method: r.candidate.method,
  match_method_version: BRAND_CANDIDATES_METHOD_VERSION,
  features: r.candidate.features,
  reason: r.candidate.reason,
  run_id: runId,
});

export function supabaseBrandCandidatesDeps(db: ServiceClient): BrandCandidatesDeps {
  return {
    loadCompanies: () =>
      allPages<CompanyRow>('Reading companies', (a, b) =>
        db
          .from('companies')
          .select('id, slug, name, aliases')
          .eq('review_status', 'approved')
          .in('status', ['active', 'defunct'])
          .order('id')
          .range(a, b),
      ),

    async loadOwners() {
      const rows = await allPages<{ brand_id: string | null; company_id: string | null }>(
        'Reading owners',
        (a, b) =>
          db
            .from('brand_current_owner')
            .select('brand_id, company_id')
            .order('brand_id')
            .range(a, b),
      );
      return rows.flatMap((r) =>
        r.brand_id && r.company_id ? [{ brand_id: r.brand_id, company_id: r.company_id }] : [],
      );
    },

    async productCounts() {
      const rows = await allPages<{ brand_id: string; products: number }>(
        'Counting products per brand',
        (a, b) => db.rpc('brand_product_counts').range(a, b),
      );
      return new Map(rows.map((r) => [r.brand_id, Number(r.products)]));
    },

    loadNames: () =>
      allPages<NameRow>('Reading brands', (a, b) =>
        db.from('brands').select('id, name, aliases').order('id').range(a, b),
      ),

    async loadBlocked() {
      const edges = await allPages<{ brand_id: string; company_id: string }>(
        'Reading rejected edges',
        (a, b) =>
          db
            .from('brand_ownership')
            .select('brand_id, company_id')
            .eq('review_status', 'rejected')
            .order('id')
            .range(a, b),
      );
      const cands = await allPages<{ subject_id: string; candidate_id: string }>(
        'Reading rejected candidates',
        (a, b) =>
          db
            .from('match_candidates')
            .select('subject_id, candidate_id')
            .eq('kind', 'brand_company')
            .eq('status', 'rejected')
            .order('id')
            .range(a, b),
      );
      return [
        ...edges,
        ...cands.map((c) => ({ brand_id: c.subject_id, company_id: c.candidate_id })),
      ];
    },

    async subjects(after, limit) {
      const { data, error } = await db.rpc('brand_company_subjects', {
        // null starts from the first brand (the generated type has no null).
        after_id: after as string,
        max_rows: limit,
      });
      if (error) throw fail('Reading subject brands', error);
      return data.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        aliases: r.aliases ?? [],
        products: Number(r.products),
        coTexts: ((r.co_texts ?? []) as { t: string; n: number }[]).map((x) => ({
          text: x.t,
          products: Number(x.n),
        })),
        eligible: r.eligible,
      }));
    },

    async trigram(names, min, perName) {
      const { data, error } = await db.rpc('brand_company_trigram', {
        names: [...names],
        min_similarity: min,
        max_per_name: perName,
      });
      if (error) throw fail('Trigram search', error);
      const out: TrigramHit[][] = names.map(() => []);
      for (const r of data) {
        out[r.ord - 1]?.push({ companyId: r.company_id, similarity: Number(r.similarity) });
      }
      return out;
    },

    async stored(ids) {
      const rows = await selectIn(
        db,
        'match_candidates',
        'id, subject_id, candidate_id, status, decision_method, score, match_method, match_method_version, features, reason',
        'subject_id',
        ids,
        (q) => q.eq('kind', 'brand_company'),
      );
      return rows as unknown as StoredCandidate[];
    },

    async insert(rows, runId) {
      let n = 0;
      for (let i = 0; i < rows.length; i += PAGE) {
        const { data, error } = await db
          .from('match_candidates')
          .insert(rows.slice(i, i + PAGE).map((r) => rowOf(r, runId)))
          .select('id');
        if (error) throw fail('Inserting candidates', error);
        n += data.length;
      }
      return n;
    },

    async update(rows, runId) {
      let n = 0;
      for (const r of rows) {
        const { kind: _k, subject_id: _s, candidate_id: _c, ...fields } = rowOf(r, runId);
        const { data, error } = await db
          .from('match_candidates')
          .update(fields)
          .eq('id', r.id)
          .eq('status', 'pending')
          .select('id');
        if (error) throw fail('Updating candidates', error);
        n += data.length;
      }
      return n;
    },

    async supersede(ids) {
      let n = 0;
      for (let i = 0; i < ids.length; i += PAGE) {
        const { data, error } = await db
          .from('match_candidates')
          .update({
            status: 'superseded',
            decision_method: 'auto',
            decided_at: new Date().toISOString(),
          })
          .in('id', ids.slice(i, i + PAGE))
          .eq('status', 'pending')
          .select('id');
        if (error) throw fail('Superseding candidates', error);
        n += data.length;
        // Their queue rows go too, or apply-brand-links counts the brand as queued (P5B.15).
        const { error: qError } = await db
          .from('review_queue')
          .update({ status: 'dismissed', resolved_at: new Date().toISOString() })
          .eq('item_table', 'match_candidates')
          .eq('status', 'open')
          .in(
            'item_id',
            data.map((r) => String(r.id)),
          );
        if (qError) throw fail('Dismissing queue rows', qError);
      }
      return n;
    },

    async revive(rows, runId) {
      let n = 0;
      for (const r of rows) {
        const { kind: _k, subject_id: _s, candidate_id: _c, ...fields } = rowOf(r, runId);
        const { data, error } = await db
          .from('match_candidates')
          .update({ ...fields, status: 'pending', decision_method: null, decided_at: null })
          .eq('id', r.id)
          .eq('status', 'superseded')
          .eq('decision_method', 'auto')
          .select('id');
        if (error) throw fail('Reviving candidates', error);
        n += data.length;
      }
      return n;
    },
  };
}
