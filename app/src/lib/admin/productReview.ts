// Reads for the product review screen (P5.7) beyond `admin_product_review`: near-duplicates from
// the product matcher, and what a user sees for the product through `get_product`.
import { matchProductLines, type ProductCandidateRow, type ProductMatch } from '@sarvis/core';

import { supabase } from '../supabase';
import { toAdminError } from './reviewLogic';

export interface NearDuplicate {
  id: string;
  name: string;
  brandName: string | null;
  gtin: string | null;
  quantityText: string | null;
  score: number;
  tier: string;
  reason: string;
}

/** Approved products the matcher ties to this line (at most `limit`), the product itself left out. */
export async function nearDuplicates(
  productId: string,
  line: string,
  limit = 5,
): Promise<NearDuplicate[]> {
  if (!line.trim()) return [];
  const [res] = await matchProductLines(
    [line],
    async (args) => {
      const { data, error } = await supabase.rpc('match_product_candidates', {
        lines: args.lines,
        banner_id: args.banner_id ?? undefined,
      });
      if (error) throw toAdminError(error);
      return (data ?? []) as ProductCandidateRow[];
    },
    { limit: limit + 1 },
  );
  return (res?.matches ?? [])
    .filter((m: ProductMatch) => m.productId !== productId)
    .slice(0, limit)
    .map((m: ProductMatch) => ({
      id: m.productId,
      name: m.candidate.name,
      brandName: m.candidate.brandName,
      gtin: m.candidate.gtin,
      quantityText: m.candidate.quantityText,
      score: m.score,
      tier: m.tier,
      reason: m.reason,
    }));
}

/** What the public product page shows (null when users can't see the product). */
export async function productUserView(productId: string) {
  const { data, error } = await supabase.rpc('get_product', { p_id: productId });
  if (error) throw toAdminError(error);
  const row = data?.[0];
  return row ? { name: row.name, brandName: row.brand_name ?? null } : null;
}
