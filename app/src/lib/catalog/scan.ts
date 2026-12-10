// Barcode lookup for the Scan tab (P4B.3, D-119): a raw code → normalizeGtin → find_product_by_gtin.
// A miss asks the `off-lookup` edge function, which looks the code up in Open Food Facts and
// stores a hit in the catalog (P4B.6, D-121). The app never calls OFF itself.
import { normalizeGtin } from '@sarvis/core';
import { supabase } from '../supabase';

export type ScanResult =
  | { kind: 'found'; productId: string; fromOff: boolean }
  | { kind: 'not_found'; gtin: string }
  /** Too many lookups right now (OFF's rate limit), or this code is being looked up already. */
  | { kind: 'busy'; gtin: string }
  | { kind: 'plu' | 'restricted' }
  | { kind: 'invalid'; reason: 'empty' | 'non_digit' | 'length' | 'check_digit' };

export type ScanPhase = 'catalog' | 'off';

/** What `off-lookup` answers (pipeline/src/sources/off/api.ts LookupOutcome). */
type OffLookupAnswer =
  | { status: 'found'; productId: string; fromOff: boolean }
  | { status: 'not_found'; reason?: string; cached?: boolean }
  | { status: 'busy' }
  | { status: 'invalid' }
  | { status: 'error'; message?: string };

export class OffLookupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OffLookupError';
  }
}

async function askOff(gtin: string): Promise<ScanResult> {
  const { data, error } = await supabase.functions.invoke<OffLookupAnswer>('off-lookup', {
    body: { code: gtin },
  });
  if (error) throw error;
  switch (data?.status) {
    case 'found':
      return { kind: 'found', productId: data.productId, fromOff: data.fromOff };
    case 'busy':
      return { kind: 'busy', gtin };
    case 'not_found':
    case 'invalid':
      return { kind: 'not_found', gtin };
    default:
      throw new OffLookupError(
        (data?.status === 'error' && data.message) || 'The Open Food Facts lookup failed.',
      );
  }
}

/** Looks a typed or scanned code up in the catalog, then in OFF. Throws on a failed request. */
export async function lookupCode(
  raw: string,
  onPhase?: (phase: ScanPhase) => void,
): Promise<ScanResult> {
  const n = normalizeGtin(raw);
  if (n.kind === 'invalid') return { kind: 'invalid', reason: n.reason };
  if (n.kind === 'plu' || n.kind === 'restricted') return { kind: n.kind };
  onPhase?.('catalog');
  const { data, error } = await supabase.rpc('find_product_by_gtin', { p_gtin: n.value });
  if (error) throw error;
  if (data) return { kind: 'found', productId: data, fromOff: false };
  onPhase?.('off');
  return askOff(n.value);
}
