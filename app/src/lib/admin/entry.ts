// Manual entry's calls (P5.14, D-139): certifications, ratings and company events, each with the
// page it came from. The server checks the caller is an admin, stores the page as a document,
// approves the entry as a manual one and writes one audit row; retracting rejects it (no delete).
import { supabase } from '../supabase';
import {
  parseEntries,
  type Entries,
  type EntryTable,
  type JsonObject,
  type SubjectTable,
} from './entryLogic';
import { parseDecisionResult, toAdminError, type DecisionResult } from './reviewLogic';

export * from './entryLogic';

export async function fetchEntries(table: SubjectTable, id: string): Promise<Entries> {
  const { data, error } = await supabase.rpc('admin_entries', {
    p_subject_table: table,
    p_subject_id: id,
  });
  if (error) throw toAdminError(error);
  return parseEntries(data);
}

export interface SaveInput {
  table: EntryTable;
  /** null adds a new entry; an id edits it. */
  id: string | null;
  subject: { table: SubjectTable; id: string };
  values: JsonObject;
  sourceUrl: string;
  seenOn: string;
  note?: string;
  pageKind?: string;
}

export async function saveEntry(i: SaveInput): Promise<DecisionResult> {
  const common = {
    p_values: i.values,
    p_source_url: i.sourceUrl.trim(),
    p_seen_on: i.seenOn.trim(),
    p_note: i.note?.trim() || undefined,
  };
  const { data, error } =
    i.table === 'certifications'
      ? await supabase.rpc('admin_save_certification', {
          ...common,
          p_id: i.id,
          p_subject_table: i.subject.table,
          p_subject_id: i.subject.id,
        })
      : i.table === 'external_ratings'
        ? await supabase.rpc('admin_save_external_rating', {
            ...common,
            p_id: i.id,
            p_company_id: i.subject.id,
          })
        : await supabase.rpc('admin_save_company_event', {
            ...common,
            p_id: i.id,
            p_company_id: i.subject.id,
            p_page_kind: i.pageKind ?? 'news',
          });
  if (error) throw toAdminError(error);
  return parseDecisionResult(data);
}

export async function retractEntry(
  table: EntryTable,
  id: string,
  note: string,
): Promise<DecisionResult> {
  const { data, error } = await supabase.rpc('admin_retract_entry', {
    p_table: table,
    p_id: id,
    p_note: note.trim(),
  });
  if (error) throw toAdminError(error);
  return parseDecisionResult(data);
}
