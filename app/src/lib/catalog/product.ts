// One product for the product page (P4B.2): the get_product RPC (D-118), mapped to plain fields.
import { supabase } from '../supabase';
import { parseRating, type PublishedRating } from './rating';
import { offImageUrl } from './search';

export interface ChainCompany {
  slug: string;
  name: string;
  kind: string;
}

export interface ProductDetail {
  id: string;
  name: string;
  gtin: string | null;
  quantityText: string | null;
  imageUrl: string | null;
  brandName: string | null;
  brandSlug: string | null;
  ownerRelation: string | null;
  /** Owner first, top parent last. Empty when the brand has no approved owner. */
  chain: ChainCompany[];
  labels: string[];
  sourceName: string | null;
  sourceUrl: string | null;
  sourceLicence: string | null;
  sourceAttribution: string | null;
  /** The owner company's published rating, own or inherited (P7.8): the company's, not a product grade. */
  rating: PublishedRating | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isProductId(id: string | undefined): id is string {
  return !!id && UUID.test(id);
}

function parseChain(value: unknown): ChainCompany[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((c) => {
    const o = c as Partial<ChainCompany> | null;
    return o && typeof o.slug === 'string' && typeof o.name === 'string'
      ? [{ slug: o.slug, name: o.name, kind: o.kind ?? 'company' }]
      : [];
  });
}

/** The product, or null when the id is unknown, not visible or not a UUID. Throws on a failed request. */
export async function getProduct(id: string): Promise<ProductDetail | null> {
  if (!isProductId(id)) return null;
  const { data, error } = await supabase.rpc('get_product', { p_id: id });
  if (error) throw error;
  const row = data?.[0];
  if (!row) return null;
  return {
    id: row.product_id,
    name: row.name,
    gtin: row.gtin ?? null,
    quantityText: row.quantity_text ?? null,
    imageUrl: offImageUrl(row.image_key),
    brandName: row.brand_name ?? null,
    brandSlug: row.brand_slug ?? null,
    ownerRelation: row.owner_relation ?? null,
    chain: parseChain(row.chain),
    labels: row.labels ?? [],
    sourceName: row.source_name ?? null,
    sourceUrl: row.source_url ?? null,
    sourceLicence: row.source_licence ?? null,
    sourceAttribution: row.source_attribution ?? null,
    rating: parseRating(row.rating),
  };
}
