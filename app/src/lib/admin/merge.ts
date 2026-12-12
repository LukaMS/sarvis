// The brand merge's calls (P5.12, D-136). The preview and the merge run the same server function,
// so what the dialog lists is what the merge does; the merge is one transaction with audit rows.
import { supabase } from '../supabase';
import { parseMergePlan, type MergePlan } from './mergeLogic';
import { toAdminError } from './reviewLogic';

export * from './mergeLogic';

export async function previewBrandMerge(from: string, into: string): Promise<MergePlan> {
  const { data, error } = await supabase.rpc('admin_brand_merge_preview', {
    p_from: from,
    p_into: into,
  });
  if (error) throw toAdminError(error);
  return parseMergePlan(data);
}

export async function mergeBrand(input: {
  from: string;
  into: string;
  sourceUrl?: string;
  note?: string;
}): Promise<MergePlan> {
  const { data, error } = await supabase.rpc('admin_merge_brand', {
    p_from: input.from,
    p_into: input.into,
    p_source_url: input.sourceUrl?.trim() || undefined,
    p_note: input.note?.trim() || undefined,
  });
  if (error) throw toAdminError(error);
  return parseMergePlan(data);
}
