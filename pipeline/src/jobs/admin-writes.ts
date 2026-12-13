// What the seed jobs (banner-seed, brand-seed) share: the `manual` source they write under, the
// owner's approval of a row they wrote (`decision_method = admin`), and the `audit_log` trail of
// both (DATA_MODEL §1.2).
import type { ServiceClient } from '../db/client.ts';
import { type AnyRow, type TableName, from, selectIn } from '../db/query.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';
import type { SourceEvent } from '../sources/source.ts';

/** The source a seed list's rows are written under: the list is a manual, cited fact. */
export const MANUAL_SOURCE_KEY = 'manual';

const fail = (error: { message: string }) => new DatabaseError(error.message, error);

/** Looks up the `manual` source's id once; throws when it has no row. */
export function manualSourceLoader(db: ServiceClient): () => Promise<string> {
  let id: string | null = null;
  return async () => {
    if (id) return id;
    const { data, error } = await db
      .from('sources')
      .select('id')
      .eq('key', MANUAL_SOURCE_KEY)
      .maybeSingle();
    if (error) throw fail(error);
    if (!data) throw new ConfigurationError(`Source ${MANUAL_SOURCE_KEY} has no row in sources.`);
    id = data.id;
    return data.id;
  };
}

/** Appends `audit_log` rows written by a job (no actor). */
export async function writeAudit(db: ServiceClient, rows: AnyRow[]): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await from(db, 'audit_log').insert(rows.map((r) => ({ actor_id: null, ...r })));
  if (error) throw fail(error);
}

/**
 * Approves these rows on the owner's decision (`decision_method = admin`), only where they are
 * still `pending`, and gives each one an `audit_log` review row. Returns the ids it changed.
 */
export async function approveAsAdmin(
  db: ServiceClient,
  table: TableName,
  ids: readonly (string | number)[],
  audit: { changes: AnyRow; note: string },
): Promise<string[]> {
  if (ids.length === 0) return [];
  const { data, error } = await from(db, table)
    .update({
      review_status: 'approved',
      decision_method: 'admin',
      reviewed_at: new Date().toISOString(),
    })
    .in('id', [...ids])
    .eq('review_status', 'pending')
    .select('id');
  if (error) throw fail(error);
  const done = ((data ?? []) as { id: string | number }[]).map((r) => String(r.id));
  await writeAudit(
    db,
    done.map((id) => ({
      table_name: table,
      row_id: id,
      action: 'review',
      changes: {
        review_status: ['pending', 'approved'],
        decision_method: 'admin',
        ...audit.changes,
      },
      note: audit.note,
    })),
  );
  return done;
}

// ---------------------------------------------------------------------------------------------
// What a person decided (P5B.15, D-153). The seed jobs approve and reject with
// `decision_method = admin` too, but with no reviewer and no audit actor, so these two tell a
// person's decision from the job's own.

/** An edge or row a person reviewed: the review RPCs set `reviewed_by`; the seed jobs don't. */
export const personDecided = (row: {
  decision_method?: string | null;
  reviewed_by?: string | null;
}): boolean => row.decision_method === 'admin' && (row.reviewed_by ?? null) !== null;

/**
 * The fields a person edited on these rows, by row id: `audit_log` update or merge rows with an
 * actor whose `changes` name the field (the edit RPCs write `{field: [old, new]}`, and null for a
 * field they didn't change).
 */
export async function personEditedFields(
  db: ServiceClient,
  table: 'brands' | 'companies',
  ids: readonly string[],
): Promise<Map<string, Set<string>>> {
  const rows = await selectIn(db, 'audit_log', 'row_id, changes', 'row_id', ids, (q) =>
    q.eq('table_name', table).not('actor_id', 'is', null).in('action', ['update', 'merge']),
  );
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    const changes = (r.changes ?? {}) as Record<string, unknown>;
    const set = out.get(r.row_id as string) ?? new Set<string>();
    for (const [k, v] of Object.entries(changes)) if (v !== null) set.add(k);
    out.set(r.row_id as string, set);
  }
  return out;
}

/**
 * The fields an admin decided on a row: locked, and edited by a person. A job's own lock (the
 * seeds lock what they write) isn't one, and neither is a field an admin unlocked since.
 */
export function adminFields(
  lockedFields: readonly string[],
  edited: ReadonlySet<string> | undefined,
): Set<string> {
  return new Set(lockedFields.filter((f) => edited?.has(f) ?? false));
}

/** One list value the job didn't write because an admin decided otherwise. */
export interface AdminKept {
  /** The row: a brand or company slug, or `brand → company` for an edge. */
  row: string;
  field: string;
  stored: unknown;
  list: unknown;
}

/** The warning a seed job ends with when it left admin decisions alone. */
export function adminKeptEvent(job: string, kept: readonly AdminKept[]): SourceEvent[] {
  if (kept.length === 0) return [];
  return [
    {
      severity: 'warn',
      eventType: 'admin_decision_kept',
      message:
        `${kept.length} list value(s) not written: an admin decided otherwise ` +
        `(${kept
          .slice(0, 5)
          .map((k) => `${k.row} ${k.field}`)
          .join(', ')}${kept.length > 5 ? ', …' : ''}). Change the list or unlock the field.`,
      details: { job, kept: kept.slice(0, 50) },
    },
  ];
}
