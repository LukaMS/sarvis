// Barcode lookup for the Scan tab (P4B.3, D-119): a raw code → normalizeGtin → find_product_by_gtin.
import { normalizeGtin } from '@sarvis/core';
import { supabase } from '../supabase';

export type ScanResult =
  | { kind: 'found'; productId: string }
  | { kind: 'not_found'; gtin: string }
  | { kind: 'plu' | 'restricted' }
  | { kind: 'invalid'; reason: 'empty' | 'non_digit' | 'length' | 'check_digit' };

/** Looks a typed or scanned code up in the catalog. Throws on a failed request. */
export async function lookupCode(raw: string): Promise<ScanResult> {
  const n = normalizeGtin(raw);
  if (n.kind === 'invalid') return { kind: 'invalid', reason: n.reason };
  if (n.kind === 'plu' || n.kind === 'restricted') return { kind: n.kind };
  const { data, error } = await supabase.rpc('find_product_by_gtin', { p_gtin: n.value });
  if (error) throw error;
  return data ? { kind: 'found', productId: data } : { kind: 'not_found', gtin: n.value };
}
