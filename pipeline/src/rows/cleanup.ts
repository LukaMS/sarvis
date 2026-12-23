// Row-retention cleanup (PLAN P6.9, D-160). Deletes the bookkeeping rows nothing reads any more, so
// those tables stop growing without bound. Run weekly from the `Pipeline OFF` workflow, after the
// raw cleanup, or by hand:
//
//   npm run pipeline -- rows cleanup [--dry-run]
//
// Built like `raw cleanup` (D-092): each rule loads the rows past its window, a pure plan picks
// the ones to delete (unit-tested without a database), and the deletes go in batches, each
// repeating the rule's conditions, so a row that changed since the plan (a candidate revived, a
// lookup asked again) stays. Rules are a list: Phases 7 and 8 add theirs (D-070).
//
// What no rule may delete: a row a person decided (D-153), and a row a job reads to avoid
// repeating itself. Hence `NEVER_PURGED` and the narrow match_candidates and review_queue rules.
import { MAX_LINKS_PER_SUBJECT } from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { type TableName, chunked, fail, selectIn } from '../db/query.ts';
import { type Logger, logger as rootLogger } from '../log.ts';
import { loadLinks, planLinkCap, removeLinks } from './links.ts';

const DAY_MS = 86_400_000;
const PAGE = 1000;
/** Ids per guarded delete; keeps the request URL short (a GTIN is 14 characters). */
export const DELETE_BATCH = 200;

/** Run events and validation failures are kept 30 days (DATA_MODEL §3.1). */
export const RUN_DETAIL_DAYS = 30;
/** Lookup answers that answer nothing (a miss, an error, a stuck claim) go after 30 days. */
export const OFF_LOOKUP_DAYS = 30;
/** `off_lookup_calls`: the longest window `off_lookup_claim` counts is a day. */
export const OFF_LOOKUP_CALL_DAYS = 1;
/** Candidates brand-candidates itself superseded go 30 days after that. */
export const SUPERSEDED_CANDIDATE_DAYS = 30;
/** Resolved queue rows whose item is gone go 90 days after they were resolved. */
export const RESOLVED_QUEUE_DAYS = 90;

/** Budget snapshots (P6.10) are kept a year. */
export const BUDGET_SNAPSHOT_DAYS = 365;

/** Documents nothing links to go 30 days after they were stored (D-070). */
export const UNLINKED_DOCUMENT_DAYS = 30;

export type RowKey = string | number;

/** One rule's plan: the keys to delete, and how many rows it read but keeps, by reason. */
export interface RulePlan {
  read: number;
  delete: RowKey[];
  kept: Record<string, number>;
}

export interface RowRule {
  /** The name printed in the listing, e.g. `run-events`. */
  name: string;
  table: TableName;
  /** What goes, in one line. */
  what: string;
  /** Loads the rule's rows and plans them. */
  plan(db: ServiceClient, now: Date): Promise<RulePlan>;
  /** Deletes these keys, with the rule's conditions repeated. Returns the rows deleted. */
  remove(db: ServiceClient, keys: RowKey[], now: Date): Promise<number>;
}

const before = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);
const older = (at: string | null, cutoff: Date) => at !== null && Date.parse(at) < cutoff.getTime();

function planOf(read: number): RulePlan {
  return { read, delete: [], kept: {} };
}
function keep(plan: RulePlan, reason: string): void {
  plan.kept[reason] = (plan.kept[reason] ?? 0) + 1;
}

// --- Pure plans ---------------------------------------------------------------------------------

/** Rows with only an age: delete those older than `days`. */
export function planAged(
  rows: readonly { key: RowKey; at: string }[],
  now: Date,
  days: number,
): RulePlan {
  const cutoff = before(now, days);
  const plan = planOf(rows.length);
  for (const r of rows) {
    if (older(r.at, cutoff)) plan.delete.push(r.key);
    else keep(plan, `within ${days} day(s)`);
  }
  return plan;
}

export interface OffLookupRow {
  gtin: string;
  outcome: string;
  calledAt: string;
}

/**
 * `off_lookups`: `off_lookup_claim` answers from a row only while it is younger than the miss TTL
 * (7 days) for a hit or a miss, 30 s for a pending claim and a minute for an error. A `found` row
 * also holds the API answer categorize-tags reads for the product's tags (it is the product's raw
 * copy), so it stays. A miss, an error or a stuck claim older than 30 days answers nothing: the
 * next scan asks OFF again, as it would with the row.
 */
export function planOffLookups(rows: readonly OffLookupRow[], now: Date): RulePlan {
  const cutoff = before(now, OFF_LOOKUP_DAYS);
  const plan = planOf(rows.length);
  for (const r of rows) {
    if (r.outcome === 'found') keep(plan, 'found (categorize-tags reads the answer)');
    else if (!older(r.calledAt, cutoff)) keep(plan, `within ${OFF_LOOKUP_DAYS} days`);
    else plan.delete.push(r.gtin);
  }
  return plan;
}

export interface CandidateRow {
  id: number;
  kind: string;
  status: string;
  decisionMethod: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  /** A review_queue row (any status) names it: apply-brand-links reads it as "queued once". */
  queued: boolean;
  /** An ownership edge or store listing points at it (`match_candidate_id`). */
  referenced: boolean;
}

/**
 * `match_candidates`: only `brand_company` rows brand-candidates superseded itself (decision
 * `auto`, no person), 30 days after that, and only when nothing reads them. A rejected row stays
 * (brand-candidates reads it to block the pair), so do accepted rows and rows an admin
 * superseded. A listing candidate the matcher superseded stays: `record_listing_match` would
 * propose the pair again without it. A deleted brand_company row that is proposed again is
 * inserted as pending, which is what reviving it would do.
 */
export function planMatchCandidates(rows: readonly CandidateRow[], now: Date): RulePlan {
  const cutoff = before(now, SUPERSEDED_CANDIDATE_DAYS);
  const plan = planOf(rows.length);
  for (const r of rows) {
    if (r.status === 'rejected') keep(plan, 'rejected (brand-candidates blocks the pair)');
    else if (r.status === 'accepted') keep(plan, 'accepted');
    else if (r.status !== 'superseded') keep(plan, r.status);
    else if (r.decisionMethod !== 'auto' || r.decidedBy !== null)
      keep(plan, 'superseded by a person');
    else if (r.kind !== 'brand_company') keep(plan, `superseded ${r.kind}`);
    else if (r.queued) keep(plan, 'has a queue row (apply-brand-links reads it)');
    else if (r.referenced) keep(plan, 'an edge or listing points at it');
    else if (!older(r.decidedAt, cutoff)) keep(plan, `within ${SUPERSEDED_CANDIDATE_DAYS} days`);
    else plan.delete.push(r.id);
  }
  return plan;
}

export interface QueueRow {
  id: number;
  status: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  /** The row `item_table`/`item_id` names still exists. */
  itemExists: boolean;
}

/**
 * `review_queue`: every job that queues an item once (the review writer, apply-brand-links,
 * defunct-owners, the Wikidata holds) looks for any queue row of that item, open or resolved, and
 * the admin RPCs look up open rows. So a resolved row stays while its item exists. One a person
 * resolved stays too (D-153). What goes: a row a job resolved, 90 days on, whose item is gone.
 */
export function planReviewQueue(rows: readonly QueueRow[], now: Date): RulePlan {
  const cutoff = before(now, RESOLVED_QUEUE_DAYS);
  const plan = planOf(rows.length);
  for (const r of rows) {
    if (r.status === 'open') keep(plan, 'open');
    else if (r.resolvedBy !== null) keep(plan, 'resolved by a person');
    else if (r.itemExists) keep(plan, 'its item exists (jobs queue an item once)');
    else if (!older(r.resolvedAt, cutoff)) keep(plan, `within ${RESOLVED_QUEUE_DAYS} days`);
    else plan.delete.push(r.id);
  }
  return plan;
}

export interface DocumentRow {
  id: string;
  kind: string;
  createdAt: string;
  /** What names it (DOCUMENT_LINKS), or null. */
  linkedBy: string | null;
}

/**
 * `documents`: those nothing links to, after 30 days. A SEC filing is linked to its company by the CIK in
 * its URL, not by a key: `job catalog-evidence` reads every filing that way, so filings stay.
 */
export function planUnlinkedDocuments(rows: readonly DocumentRow[], now: Date): RulePlan {
  const cutoff = before(now, UNLINKED_DOCUMENT_DAYS);
  const plan = planOf(rows.length);
  for (const r of rows) {
    if (r.kind === 'sec_filing') keep(plan, 'a SEC filing (catalog-evidence finds it by its CIK)');
    else if (r.linkedBy !== null) keep(plan, `linked: ${r.linkedBy}`);
    else if (!older(r.createdAt, cutoff)) keep(plan, `within ${UNLINKED_DOCUMENT_DAYS} days`);
    else plan.delete.push(r.id);
  }
  return plan;
}

// --- Loading ------------------------------------------------------------------------------------

/** Every row of a paged query, in key order. */
async function allPages<T>(
  what: string,
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) fail(what, error);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return out;
  }
}

async function guardedDeletes(
  keys: RowKey[],
  what: string,
  run: (
    batch: RowKey[],
  ) => PromiseLike<{ count: number | null; error: { message: string } | null }>,
): Promise<number> {
  let n = 0;
  for (const batch of chunked(keys, DELETE_BATCH)) {
    const { count, error } = await run(batch);
    if (error) fail(what, error);
    n += count ?? 0;
  }
  return n;
}

const iso = (d: Date) => d.toISOString();

// --- The rules ----------------------------------------------------------------------------------

const runEvents: RowRule = {
  name: 'run-events',
  table: 'ingestion_run_events',
  what: `run events older than ${RUN_DETAIL_DAYS} days (the run row stays)`,
  async plan(db, now) {
    const cutoff = iso(before(now, RUN_DETAIL_DAYS));
    const rows = await allPages('Reading ingestion_run_events', (a, b) =>
      db.from('ingestion_run_events').select('id, at').lt('at', cutoff).order('id').range(a, b),
    );
    return planAged(
      rows.map((r) => ({ key: r.id, at: r.at })),
      now,
      RUN_DETAIL_DAYS,
    );
  },
  remove: (db, keys, now) =>
    guardedDeletes(keys, 'Deleting ingestion_run_events', (batch) =>
      db
        .from('ingestion_run_events')
        .delete({ count: 'exact' })
        .in('id', batch as number[])
        .lt('at', iso(before(now, RUN_DETAIL_DAYS))),
    ),
};

const budgetSnapshots: RowRule = {
  name: 'budget-snapshots',
  table: 'budget_snapshots',
  what: `budget snapshots older than ${BUDGET_SNAPSHOT_DAYS} days (the growth line reads a week back)`,
  async plan(db, now) {
    const cutoff = iso(before(now, BUDGET_SNAPSHOT_DAYS)).slice(0, 10);
    const rows = await allPages('Reading budget_snapshots', (a, b) =>
      db
        .from('budget_snapshots')
        .select('id, taken_on')
        .lt('taken_on', cutoff)
        .order('id')
        .range(a, b),
    );
    return planAged(
      rows.map((r) => ({ key: r.id, at: r.taken_on })),
      now,
      BUDGET_SNAPSHOT_DAYS,
    );
  },
  remove: (db, keys, now) =>
    guardedDeletes(keys, 'Deleting budget_snapshots', (batch) =>
      db
        .from('budget_snapshots')
        .delete({ count: 'exact' })
        .in('id', batch as number[])
        .lt('taken_on', iso(before(now, BUDGET_SNAPSHOT_DAYS)).slice(0, 10)),
    ),
};

const validationFailures: RowRule = {
  name: 'validation-failures',
  table: 'validation_failures',
  what: `validation failures older than ${RUN_DETAIL_DAYS} days (the run keeps counts.invalid)`,
  async plan(db, now) {
    const cutoff = iso(before(now, RUN_DETAIL_DAYS));
    const rows = await allPages('Reading validation_failures', (a, b) =>
      db
        .from('validation_failures')
        .select('id, created_at')
        .lt('created_at', cutoff)
        .order('id')
        .range(a, b),
    );
    return planAged(
      rows.map((r) => ({ key: r.id, at: r.created_at })),
      now,
      RUN_DETAIL_DAYS,
    );
  },
  remove: (db, keys, now) =>
    guardedDeletes(keys, 'Deleting validation_failures', (batch) =>
      db
        .from('validation_failures')
        .delete({ count: 'exact' })
        .in('id', batch as number[])
        .lt('created_at', iso(before(now, RUN_DETAIL_DAYS))),
    ),
};

const offLookups: RowRule = {
  name: 'off-lookups',
  table: 'off_lookups',
  what: `on-scan lookup misses, errors and stuck claims older than ${OFF_LOOKUP_DAYS} days`,
  async plan(db, now) {
    const cutoff = iso(before(now, OFF_LOOKUP_DAYS));
    const rows = await allPages('Reading off_lookups', (a, b) =>
      db
        .from('off_lookups')
        .select('gtin, outcome, called_at')
        .lt('called_at', cutoff)
        .order('gtin')
        .range(a, b),
    );
    return planOffLookups(
      rows.map((r) => ({ gtin: r.gtin, outcome: r.outcome, calledAt: r.called_at })),
      now,
    );
  },
  remove: (db, keys, now) =>
    guardedDeletes(keys, 'Deleting off_lookups', (batch) =>
      db
        .from('off_lookups')
        .delete({ count: 'exact' })
        .in('gtin', batch as string[])
        .neq('outcome', 'found')
        .lt('called_at', iso(before(now, OFF_LOOKUP_DAYS))),
    ),
};

/** A safety net: the lookup code already removes these after a day (`forgetOldCalls`). */
const offLookupCalls: RowRule = {
  name: 'off-lookup-calls',
  table: 'off_lookup_calls',
  what: `on-scan lookup call rows older than ${OFF_LOOKUP_CALL_DAYS} day (the lookup's own purge missed them)`,
  async plan(db, now) {
    const cutoff = iso(before(now, OFF_LOOKUP_CALL_DAYS));
    const rows = await allPages('Reading off_lookup_calls', (a, b) =>
      db
        .from('off_lookup_calls')
        .select('id, called_at')
        .lt('called_at', cutoff)
        .order('id')
        .range(a, b),
    );
    return planAged(
      rows.map((r) => ({ key: r.id, at: r.called_at })),
      now,
      OFF_LOOKUP_CALL_DAYS,
    );
  },
  remove: (db, keys, now) =>
    guardedDeletes(keys, 'Deleting off_lookup_calls', (batch) =>
      db
        .from('off_lookup_calls')
        .delete({ count: 'exact' })
        .in('id', batch as number[])
        .lt('called_at', iso(before(now, OFF_LOOKUP_CALL_DAYS))),
    ),
};

const matchCandidates: RowRule = {
  name: 'match-candidates',
  table: 'match_candidates',
  what: `brand_company candidates brand-candidates superseded ${SUPERSEDED_CANDIDATE_DAYS}+ days ago, with no queue row or edge`,
  async plan(db, now) {
    // Every decided row but the accepted ones, so the listing shows what is kept and why.
    const rows = await allPages('Reading match_candidates', (a, b) =>
      db
        .from('match_candidates')
        .select('id, kind, status, decision_method, decided_by, decided_at')
        .in('status', ['superseded', 'rejected'])
        .order('id')
        .range(a, b),
    );
    const ids = rows.map((r) => r.id);
    const queued = await selectIn(
      db,
      'review_queue',
      'id, item_id',
      'item_id',
      ids.map(String),
      (q) => q.eq('item_table', 'match_candidates'),
    );
    const edges = await selectIn(
      db,
      'brand_ownership',
      'id, match_candidate_id',
      'match_candidate_id',
      ids,
    );
    const listings = await selectIn(
      db,
      'store_listings',
      'id, match_candidate_id',
      'match_candidate_id',
      ids,
    );
    const queuedIds = new Set(queued.map((r) => String(r.item_id)));
    const referenced = new Set([...edges, ...listings].map((r) => Number(r.match_candidate_id)));
    return planMatchCandidates(
      rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        status: r.status,
        decisionMethod: r.decision_method,
        decidedBy: r.decided_by,
        decidedAt: r.decided_at,
        queued: queuedIds.has(String(r.id)),
        referenced: referenced.has(r.id),
      })),
      now,
    );
  },
  remove: (db, keys, now) =>
    guardedDeletes(keys, 'Deleting match_candidates', (batch) =>
      db
        .from('match_candidates')
        .delete({ count: 'exact' })
        .in('id', batch as number[])
        .eq('kind', 'brand_company')
        .eq('status', 'superseded')
        .eq('decision_method', 'auto')
        .is('decided_by', null)
        .lt('decided_at', iso(before(now, SUPERSEDED_CANDIDATE_DAYS))),
    ),
};

const reviewQueue: RowRule = {
  name: 'review-queue',
  table: 'review_queue',
  what: `queue rows a job resolved ${RESOLVED_QUEUE_DAYS}+ days ago whose item is gone`,
  async plan(db, now) {
    const rows = await allPages('Reading review_queue', (a, b) =>
      db
        .from('review_queue')
        .select('id, item_table, item_id, status, resolved_at, resolved_by')
        .neq('status', 'open')
        .order('id')
        .range(a, b),
    );
    const byTable = new Map<string, string[]>();
    for (const r of rows)
      byTable.set(r.item_table, [...(byTable.get(r.item_table) ?? []), r.item_id]);
    const existing = new Set<string>();
    for (const [table, ids] of byTable) {
      const found = await selectIn(db, table as TableName, 'id', 'id', ids);
      for (const f of found) existing.add(`${table}\u0000${String(f.id)}`);
    }
    return planReviewQueue(
      rows.map((r) => ({
        id: r.id,
        status: r.status,
        resolvedAt: r.resolved_at,
        resolvedBy: r.resolved_by,
        itemExists: existing.has(`${r.item_table}\u0000${r.item_id}`),
      })),
      now,
    );
  },
  remove: (db, keys, now) =>
    guardedDeletes(keys, 'Deleting review_queue', (batch) =>
      db
        .from('review_queue')
        .delete({ count: 'exact' })
        .in('id', batch as number[])
        .neq('status', 'open')
        .is('resolved_by', null)
        .lt('resolved_at', iso(before(now, RESOLVED_QUEUE_DAYS))),
    ),
};

const articleLinks: RowRule = {
  name: 'article-links',
  table: 'document_entities',
  what: `article links past the ${MAX_LINKS_PER_SUBJECT} kept per company or brand: good or bad first, then most relevant, then newest`,
  async plan(db) {
    const plan = planLinkCap(await loadLinks(db));
    return {
      read: plan.read,
      delete: plan.delete,
      kept: Object.fromEntries(
        [
          ['decided by a person', plan.kept.byPerson] as const,
          [`within the ${MAX_LINKS_PER_SUBJECT}`, plan.kept.withinCap] as const,
        ].filter(([, n]) => n > 0),
      ),
    };
  },
  remove: (db, keys) => removeLinks(db, keys as number[]),
};

/**
 * Every column that names a document. All of them: some are `on delete set null` or `cascade`, so a purge
 * that forgot one would lose the link without an error. A decided article candidate doesn't count (D-186).
 */
export const DOCUMENT_LINKS: readonly { table: TableName; column: string; openOnly?: true }[] = [
  { table: 'document_entities', column: 'document_id' },
  { table: 'score_citations', column: 'document_id' },
  { table: 'company_evidence', column: 'document_id' },
  { table: 'article_candidates', column: 'document_id', openOnly: true },
  { table: 'certifications', column: 'document_id' },
  { table: 'external_ratings', column: 'document_id' },
  { table: 'company_events', column: 'document_id' },
  { table: 'company_statements', column: 'document_id' },
  { table: 'companies', column: 'wikipedia_document_id' },
];

/** Which of these documents something links to, and what. */
async function linkedDocuments(
  db: ServiceClient,
  ids: readonly string[],
): Promise<Map<string, string>> {
  const linked = new Map<string, string>();
  for (const { table, column, openOnly } of DOCUMENT_LINKS) {
    const rows = await selectIn(db, table, `id, ${column}`, column, ids, (q) =>
      openOnly ? q.is('outcome', null) : q,
    );
    for (const r of rows) linked.set(r[column] as string, table);
  }
  return linked;
}

const unlinkedDocuments: RowRule = {
  name: 'unlinked-documents',
  table: 'documents',
  what: `documents nothing links to, stored ${UNLINKED_DOCUMENT_DAYS}+ days ago`,
  async plan(db, now) {
    const cutoff = iso(before(now, UNLINKED_DOCUMENT_DAYS));
    const rows = await allPages('Reading documents', (a, b) =>
      db
        .from('documents')
        .select('id, kind, created_at')
        .lt('created_at', cutoff)
        .order('id')
        .range(a, b),
    );
    const linked = await linkedDocuments(
      db,
      rows.map((r) => r.id),
    );
    return planUnlinkedDocuments(
      rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        createdAt: r.created_at,
        linkedBy: linked.get(r.id) ?? null,
      })),
      now,
    );
  },
  async remove(db, keys, now) {
    let n = 0;
    for (const batch of chunked(keys as string[], DELETE_BATCH)) {
      // A link made since the plan would go with its document, so each batch is looked up again.
      const linked = await linkedDocuments(db, batch);
      const free = batch.filter((id) => !linked.has(id));
      n += await guardedDeletes(free, 'Deleting documents', (ids) =>
        db
          .from('documents')
          .delete({ count: 'exact' })
          .in('id', ids as string[])
          .neq('kind', 'sec_filing')
          .lt('created_at', iso(before(now, UNLINKED_DOCUMENT_DAYS))),
      );
    }
    return n;
  },
};

/**
 * The rules, in the order they run. Phases 7 and 8 append theirs (D-070). Links go before documents, so an
 * old article that loses its last link goes in the same run.
 */
export const ROW_RULES: readonly RowRule[] = [
  runEvents,
  validationFailures,
  offLookups,
  offLookupCalls,
  matchCandidates,
  reviewQueue,
  budgetSnapshots,
  articleLinks,
  unlinkedDocuments,
];

/** Tables no rule touches, and why. Printed with every listing. */
export const NEVER_PURGED: readonly { table: string; why: string }[] = [
  { table: 'ingestion_runs', why: 'the record of every run (counts, status, provenance)' },
  { table: 'audit_log', why: 'the record of every decision' },
  {
    table: 'raw_objects',
    why: 'deleted files keep their row: facts point at it (raw_object_id), and storedRequestUrls reads it so a file is not fetched again',
  },
];

// --- Running ------------------------------------------------------------------------------------

export interface RuleResult {
  rule: string;
  table: string;
  what: string;
  plan: RulePlan;
  deleted: number;
}

/** Plans every rule and, unless `dryRun`, deletes what each plan names. */
export async function cleanupRows(
  db: ServiceClient,
  options: { dryRun: boolean; now?: Date; log?: Logger; rules?: readonly RowRule[] },
): Promise<RuleResult[]> {
  const log = options.log ?? rootLogger;
  const now = options.now ?? new Date();
  const out: RuleResult[] = [];
  for (const rule of options.rules ?? ROW_RULES) {
    const plan = await rule.plan(db, now);
    const deleted =
      options.dryRun || plan.delete.length === 0 ? 0 : await rule.remove(db, plan.delete, now);
    log.info('rows cleanup rule', {
      rule: rule.name,
      dryRun: options.dryRun,
      read: plan.read,
      toDelete: plan.delete.length,
      deleted,
    });
    out.push({ rule: rule.name, table: rule.table, what: rule.what, plan, deleted });
  }
  return out;
}

/** The listing the CLI prints: one block per rule, then the tables never purged. */
export function describeRows(results: readonly RuleResult[], dryRun: boolean): string[] {
  const lines: string[] = [];
  for (const r of results) {
    const n = dryRun ? r.plan.delete.length : r.deleted;
    lines.push(
      `  ${r.rule.padEnd(20)} ${r.table.padEnd(21)} ${dryRun ? 'would delete' : 'deleted'} ${String(n).padStart(6)} of ${String(r.plan.read).padStart(6)} read  (${r.what})`,
    );
    for (const [reason, count] of Object.entries(r.plan.kept).sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      lines.push(`      kept ${String(count).padStart(6)}  ${reason}`);
    }
  }
  lines.push('', 'Never purged:');
  for (const t of NEVER_PURGED) lines.push(`  ${t.table.padEnd(20)} ${t.why}`);
  return lines;
}
