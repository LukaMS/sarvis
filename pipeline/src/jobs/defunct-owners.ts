// The defunct-owners job (P5B.7, D-143): every approved current owner or parent edge that ends at a
// `defunct` company gets one review-queue row, "owner no longer exists", with the successor named
// when the catalog knows one (the defunct company's own approved parent). Edges are queued, never
// changed: the owner decides each in the portal. Run it after Wikidata imports.
//
// `read` returns only edges with no queue row (any status), so a second run reads nothing.
import type { ServiceClient } from '../db/client.ts';
import { type ReviewItem, queueForReview } from '../db/writers/review.ts';
import { DatabaseError } from '../errors.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import type { SourceEvent } from '../sources/source.ts';
import type { Job } from './job.ts';

export const DEFUNCT_OWNERS_JOB_NAME = 'defunct-owners';
export const DEFUNCT_OWNERS_JOB_VERSION = '1.0.0';
/** Between the "no owner" rows (50 to 90 by product count) and plain candidates. */
export const DEFUNCT_OWNER_PRIORITY = 70;

export interface DefunctEdge {
  edge_table: 'brand_ownership' | 'company_ownership';
  edge_id: string;
  subject_slug: string;
  subject_name: string;
  relation: string;
  company_slug: string;
  company_name: string;
  successor_slug: string | null;
  successor_name: string | null;
}

export interface DefunctOwnersDeps {
  /** Edges that end at a defunct company and have no queue row yet. */
  loadEdges(): Promise<DefunctEdge[]>;
  queue(items: ReviewItem[]): Promise<number>;
}

export function queueItem(e: DefunctEdge): ReviewItem {
  const what =
    e.edge_table === 'brand_ownership'
      ? `Brand "${e.subject_name}" (${e.subject_slug}) is owned by`
      : `Company "${e.subject_name}" (${e.subject_slug}) has the parent`;
  const next = e.successor_slug
    ? `Its successor in the catalog: "${e.successor_name}" (${e.successor_slug}). Point the edge there, or end this one with a date.`
    : 'The catalog knows no successor. Find the company that owns it today, or end this edge with a date.';
  return {
    item_type: e.edge_table,
    item_table: e.edge_table,
    item_id: e.edge_id,
    priority: DEFUNCT_OWNER_PRIORITY,
    reason: `Owner no longer exists: ${what} "${e.company_name}" (${e.company_slug}), which is defunct. ${next}`,
  };
}

export function createDefunctOwnersJob(deps: DefunctOwnersDeps): Job<DefunctEdge, DefunctEdge> {
  let todo: DefunctEdge[] = [];
  let queued = 0;
  let withSuccessor = 0;

  return {
    name: DEFUNCT_OWNERS_JOB_NAME,
    version: DEFUNCT_OWNERS_JOB_VERSION,
    batchSize: 200,

    async prepare() {
      queued = 0;
      withSuccessor = 0;
      const edges = await deps.loadEdges();
      // The runner pages by id; the two tables' uuids interleave.
      todo = [...edges].sort((a, b) =>
        a.edge_id < b.edge_id ? -1 : a.edge_id > b.edge_id ? 1 : 0,
      );
    },

    async read(after, limit) {
      return todo.filter((e) => after === null || e.edge_id > after).slice(0, limit);
    },

    idOf: (e) => e.edge_id,

    work: (items) => ({ changes: items, unchanged: 0 }),

    async write(changes): Promise<UpsertCounts> {
      const counts = emptyUpsertCounts();
      const n = await deps.queue(changes.map(queueItem));
      counts.inserted += n;
      queued += n;
      withSuccessor += changes.filter((c) => c.successor_slug).length;
      return counts;
    },

    finish: () => [
      {
        severity: 'info',
        eventType: 'defunct_owners_summary',
        message: `Queued ${queued} edge(s) that end at a defunct company (${withSuccessor} with a known successor).`,
        details: { queued, with_successor: withSuccessor },
      } satisfies SourceEvent,
    ],
  };
}

export function supabaseDefunctOwnersDeps(db: ServiceClient): DefunctOwnersDeps {
  return {
    async loadEdges() {
      const { data, error } = await db.rpc('defunct_owner_edges');
      if (error) throw new DatabaseError(`Reading defunct owner edges: ${error.message}`, error);
      return (data ?? []) as DefunctEdge[];
    },
    queue: (items) => queueForReview(db, items),
  };
}
