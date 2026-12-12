// Reads for the brand review screen (P5.4) beyond `admin_brand_review`: sample products, what a
// user would see for the brand (`get_product`), company search, and the neighbouring subjects.
import { supabase } from '../supabase';
import { offImageUrl } from '../catalog/search';
import { toAdminError } from './reviewLogic';
import { fetchReviewQueue } from './queue';
import { QUEUE_PAGE_SIZE } from './queueLogic';

export interface SampleProduct {
  id: string;
  name: string;
  gtin: string | null;
  imageUrl: string | null;
}

export async function sampleProducts(brandId: string, limit = 6): Promise<SampleProduct[]> {
  const { data, error } = await supabase
    .from('products')
    .select('id, name, gtin, image_key')
    .eq('brand_id', brandId)
    .eq('status', 'active')
    .order('name')
    .limit(limit);
  if (error) throw toAdminError(error);
  return (data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    gtin: p.gtin,
    imageUrl: offImageUrl(p.image_key),
  }));
}

export interface UserView {
  /** False when users can't see the product at all, or see it with no brand. */
  brandVisible: boolean;
  brandName: string | null;
  chain: { slug: string; name: string }[];
}

/** What the public product page shows for this sample product, through `get_product` as anon sees it. */
export async function userView(productId: string): Promise<UserView> {
  const { data, error } = await supabase.rpc('get_product', { p_id: productId });
  if (error) throw toAdminError(error);
  const row = data?.[0];
  if (!row) return { brandVisible: false, brandName: null, chain: [] };
  const chain = Array.isArray(row.chain)
    ? (row.chain as { slug?: string; name?: string }[]).map((c) => ({
        slug: String(c.slug ?? ''),
        name: String(c.name ?? ''),
      }))
    : [];
  return { brandVisible: !!row.brand_name, brandName: row.brand_name ?? null, chain };
}

export interface CompanyHit {
  id: string;
  slug: string;
  name: string;
  country: string | null;
  reviewStatus: string;
}

export async function searchCompanies(text: string): Promise<CompanyHit[]> {
  const q = text.trim().replace(/[%,()]/g, ' ');
  if (q.length < 2) return [];
  const { data, error } = await supabase
    .from('companies')
    .select('id, slug, name, country, review_status')
    .eq('status', 'active')
    .neq('review_status', 'rejected')
    .or(`name.ilike.%${q}%,slug.ilike.%${q}%`)
    .order('name')
    .limit(8);
  if (error) throw toAdminError(error);
  return (data ?? []).map((c) => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    country: c.country,
    reviewStatus: c.review_status,
  }));
}

/** Subject ids of one kind in queue order (the list's default sort), scanning at most `maxPages` pages. */
export async function brandQueueIds(
  aroundId: string,
  maxPages = 12,
  kind: 'brand' | 'company' | 'product' = 'brand',
): Promise<string[]> {
  const ids: string[] = [];
  let pagesAfterFound = 0;
  for (let page = 0; page < maxPages; page++) {
    const d = await fetchReviewQueue({ type: null, search: '' }, page);
    for (const r of d.rows) if (r.kind === kind) ids.push(r.id);
    if (ids.includes(aroundId) && pagesAfterFound++ >= 1) break; // one more page, for the next brand
    if ((page + 1) * QUEUE_PAGE_SIZE >= d.total) break;
  }
  return ids;
}
