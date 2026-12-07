// What the seed jobs (banner-seed, brand-seed) share: the `manual` source they write under, the
// owner's approval of a row they wrote (`decision_method = admin`), and the `audit_log` trail of
// both (DATA_MODEL §1.2).
import type { ServiceClient } from '../db/client.ts';
import { type AnyRow, type TableName, from } from '../db/query.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';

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
