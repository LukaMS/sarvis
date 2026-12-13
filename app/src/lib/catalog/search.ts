// Typed catalog search (P4B.1). Two RPCs: search_products (name or brand, security definer, D-117) and
// search_companies. Both need 3+ letters and return at most 50 rows a call.
import { supabase } from '../supabase';

export const MIN_SEARCH_LENGTH = 3;
export const SEARCH_PAGE_SIZE = 20;
export const COMPANY_PREVIEW_SIZE = 5;

/** Open Food Facts stores image paths without this prefix (DATA_MODEL §3.3 `image_key`). */
const OFF_IMAGE_BASE = 'https://images.openfoodfacts.org/images/products/';

export interface ProductHit {
  id: string;
  name: string;
  brandName: string | null;
  quantityText: string | null;
  imageUrl: string | null;
  ownerName: string | null;
  ownerSlug: string | null;
}

export interface CompanyHit {
  slug: string;
  name: string;
  country: string | null;
  kind: string;
}

export function offImageUrl(imageKey: string | null | undefined): string | null {
  return imageKey ? `${OFF_IMAGE_BASE}${imageKey}` : null;
}

/** True when the text is long enough to search (after trimming). */
export function isSearchable(text: string): boolean {
  return text.trim().length >= MIN_SEARCH_LENGTH;
}

export async function searchProducts(
  text: string,
  offset = 0,
  limit = SEARCH_PAGE_SIZE,
): Promise<ProductHit[]> {
  const { data, error } = await supabase.rpc('search_products', {
    q: text,
    max_rows: limit,
    skip_rows: offset,
  });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.product_id,
    name: row.name,
    brandName: row.brand_name ?? null,
    quantityText: row.quantity_text ?? null,
    imageUrl: offImageUrl(row.image_key),
    ownerName: row.owner_company_name ?? null,
    ownerSlug: row.owner_company_slug ?? null,
  }));
}

export async function searchCompanies(
  text: string,
  limit = SEARCH_PAGE_SIZE,
  offset = 0,
): Promise<CompanyHit[]> {
  const { data, error } = await supabase.rpc('search_companies', {
    q: text,
    max_rows: limit,
    skip_rows: offset,
  });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    slug: row.slug,
    name: row.name,
    country: row.country ?? null,
    kind: row.kind,
  }));
}
