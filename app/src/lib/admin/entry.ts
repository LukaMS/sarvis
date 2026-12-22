// Manual entry's calls (P5.14, D-139): certifications, ratings, company events and a company's own
// statements, each with the
// page it came from. The server checks the caller is an admin, stores the page as a document,
// approves the entry as a manual one and writes one audit row; retracting rejects it (no delete).
import { supabase } from '../supabase';
import { likeTerm, productTerm } from './catalogLogic';
import {
  parseEntries,
  parseRecentEntries,
  type Entries,
  type EntryOrigin,
  type EntryTable,
  type JsonObject,
  type RecentEntries,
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
  // A null p_id adds an entry. SQL arguments accept null, but the generated types can't say so,
  // and the types file stays exactly as generated (P5B.3).
  const id = i.id as string;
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
          p_id: id,
          p_subject_table: i.subject.table,
          p_subject_id: i.subject.id,
        })
      : i.table === 'external_ratings'
        ? await supabase.rpc('admin_save_external_rating', {
            ...common,
            p_id: id,
            p_company_id: i.subject.id,
          })
        : i.table === 'company_statements'
          ? await supabase.rpc('admin_save_company_statement', {
              ...common,
              p_id: id,
              p_company_id: i.subject.id,
            })
          : await supabase.rpc('admin_save_company_event', {
              ...common,
              p_id: id,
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

export const RECENT_PAGE_SIZE = 25;

/** The latest entries across every subject, newest first (P5.19). */
export async function fetchRecentEntries(
  origin: EntryOrigin,
  page: number,
): Promise<RecentEntries> {
  const { data, error } = await supabase.rpc('admin_recent_entries', {
    p_origin: origin ?? 'all',
    p_limit: RECENT_PAGE_SIZE,
    p_offset: page * RECENT_PAGE_SIZE,
  });
  if (error) throw toAdminError(error);
  return parseRecentEntries(data);
}

export interface SubjectHit {
  id: string;
  name: string;
  /** Slug, or barcode and brand for a product. */
  detail: string;
  reviewStatus: string;
}

const SEARCH_LIMIT = 8;
type Row = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Up to 8 companies, brands or products whose name (or slug, or barcode) matches. */
export async function searchSubjects(table: SubjectTable, input: string): Promise<SubjectHit[]> {
  if (table === 'products') {
    // The catalog browser's search path: a barcode matches `gtin`, a name fragment `name_key`
    // (trigram index), so this never scans the table.
    const term = productTerm(input);
    if (!term) return [];
    let q = supabase.from('products').select('id, name, gtin, review_status, brands(name)');
    q =
      term.kind === 'gtin'
        ? q.or(`gtin.eq.${term.value},gtin.eq.${term.value.padStart(14, '0')}`)
        : q.ilike('name_key', `%${likeTerm(term.value)}%`);
    const { data, error } = await q.order('name').order('id').limit(SEARCH_LIMIT);
    if (error) throw toAdminError(error);
    return ((data ?? []) as unknown as Row[]).map((r) => ({
      id: String(r.id),
      name: text(r.name),
      detail: [text((r.brands as Row | null)?.name), text(r.gtin)].filter(Boolean).join(' · '),
      reviewStatus: text(r.review_status),
    }));
  }
  const term = likeTerm(input);
  if (!term) return [];
  const { data, error } = await supabase
    .from(table)
    .select('id, slug, name, review_status')
    .or(`name.ilike.%${term}%,slug.ilike.%${term}%`)
    .order('name')
    .order('id')
    .limit(SEARCH_LIMIT);
  if (error) throw toAdminError(error);
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: String(r.id),
    name: text(r.name),
    detail: text(r.slug),
    reviewStatus: text(r.review_status),
  }));
}
