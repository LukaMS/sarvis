// The catalog editor's calls (P5.11, D-135). Every edit goes through one admin RPC per table: the
// server checks the caller is an admin, writes one allow-listed field, locks it so the next import
// or job skips it, and writes one audit_log row with `source = manual`. Unlocking is an edit too.
import { supabase } from '../supabase';
import type { EditTable, JsonValue } from './editLogic';
import { parseDecisionResult, toAdminError, type DecisionResult } from './reviewLogic';

export * from './editLogic';

const RPC = {
  companies: 'admin_edit_company',
  brands: 'admin_edit_brand',
  products: 'admin_edit_product',
} as const;

export async function editField(input: {
  table: EditTable;
  id: string;
  field: string;
  value: JsonValue;
  sourceUrl?: string;
  note?: string;
}): Promise<DecisionResult> {
  const { data, error } = await supabase.rpc(RPC[input.table], {
    p_id: input.id,
    p_field: input.field,
    p_value: input.value,
    p_source_url: input.sourceUrl?.trim() || undefined,
    p_note: input.note?.trim() || undefined,
  });
  if (error) throw toAdminError(error);
  return parseDecisionResult(data);
}

export async function unlockField(
  table: EditTable,
  id: string,
  field: string,
  note?: string,
): Promise<DecisionResult> {
  const { data, error } = await supabase.rpc('admin_unlock_field', {
    p_table: table,
    p_id: id,
    p_field: field,
    p_note: note?.trim() || undefined,
  });
  if (error) throw toAdminError(error);
  return parseDecisionResult(data);
}

export interface PickHit {
  id: string;
  label: string;
  detail: string;
}

/** Brands a product can be linked to: not merged or rejected. */
export async function searchBrandHits(text: string): Promise<PickHit[]> {
  const q = text.trim().replace(/[%,()]/g, ' ');
  if (q.length < 2) return [];
  const { data, error } = await supabase
    .from('brands')
    .select('id, slug, name, review_status')
    .in('status', ['active', 'defunct'])
    .not('review_status', 'in', '(rejected,superseded)')
    .or(`name.ilike.%${q}%,slug.ilike.%${q}%`)
    .order('name')
    .limit(10);
  if (error) throw toAdminError(error);
  return (data ?? []).map((b) => ({
    id: b.id,
    label: b.name,
    detail: `${b.slug}, ${b.review_status}`,
  }));
}

export interface CategoryOption {
  id: string;
  slug: string;
  name: string;
  /** "Aisle › Shelf › Name", for the picker. */
  path: string;
}

let categoryCache: Promise<CategoryOption[]> | null = null;

/** The taxonomy (~420 rows), loaded once per session. */
export function fetchCategoryOptions(): Promise<CategoryOption[]> {
  categoryCache ??= (async () => {
    const { data, error } = await supabase
      .from('categories')
      .select('id, slug, name, parent_id')
      .order('slug')
      .limit(2000);
    if (error) {
      categoryCache = null;
      throw toAdminError(error);
    }
    const byId = new Map((data ?? []).map((c) => [c.id, c]));
    const pathOf = (id: string | null, depth = 0): string[] => {
      const c = id ? byId.get(id) : undefined;
      if (!c || depth > 5) return [];
      return [...pathOf(c.parent_id, depth + 1), c.name];
    };
    return (data ?? []).map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      path: pathOf(c.id).join(' › '),
    }));
  })();
  return categoryCache;
}
