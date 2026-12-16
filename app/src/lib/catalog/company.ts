// One company for the company page (P4B.4): the get_company RPC (D-120), mapped to plain fields.
import { supabase } from '../supabase';
import { parseRating, type PublishedRating } from './rating';

export interface CompanyLink {
  slug: string;
  name: string;
  kind: string;
}

export interface CompanyBrand {
  slug: string;
  name: string;
  privateLabel: boolean;
}

export interface CompanyDetail {
  slug: string;
  name: string;
  legalName: string | null;
  kind: string;
  /** `defunct`: the company no longer operates. */
  status: 'active' | 'defunct';
  country: string | null;
  headquarters: string | null;
  foundedYear: number | null;
  ownershipType: string | null;
  stockTicker: string | null;
  website: string | null;
  description: string | null;
  logoUrl: string | null;
  wikiSummary: string | null;
  wikiTitle: string | null;
  wikiUrl: string | null;
  /** Nearest parent first, top parent last. Empty when nothing above it is confirmed. */
  parents: CompanyLink[];
  brands: CompanyBrand[];
  brandCount: number;
  subsidiaries: CompanyLink[];
  /** The published rating, own or inherited (P7.8); null when none applies. */
  rating: PublishedRating | null;
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isCompanySlug(slug: string | undefined): slug is string {
  return !!slug && slug.length <= 200 && SLUG.test(slug);
}

function list<T>(value: unknown, pick: (o: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const r = v && typeof v === 'object' ? pick(v as Record<string, unknown>) : null;
    return r ? [r] : [];
  });
}

const link = (o: Record<string, unknown>): CompanyLink | null =>
  typeof o.slug === 'string' && typeof o.name === 'string'
    ? { slug: o.slug, name: o.name, kind: typeof o.kind === 'string' ? o.kind : 'company' }
    : null;

/** The company, or null when the slug is unknown or not visible. Throws on a failed request. */
export async function getCompany(slug: string): Promise<CompanyDetail | null> {
  if (!isCompanySlug(slug)) return null;
  const { data, error } = await supabase.rpc('get_company', { p_slug: slug });
  if (error) throw error;
  const r = data?.[0];
  if (!r) return null;
  return {
    slug: r.slug,
    name: r.name,
    legalName: r.legal_name ?? null,
    kind: r.kind,
    status: r.status === 'defunct' ? 'defunct' : 'active',
    country: r.country ?? null,
    headquarters: r.headquarters ?? null,
    foundedYear: r.founded_year ?? null,
    ownershipType: r.ownership_type ?? null,
    stockTicker: r.stock_ticker ?? null,
    website: r.website ?? null,
    description: r.description ?? null,
    logoUrl: r.logo_url ?? null,
    wikiSummary: r.wiki_summary ?? null,
    wikiTitle: r.wiki_title ?? null,
    wikiUrl: r.wiki_url ?? null,
    parents: list(r.parents, link),
    brands: list(r.brands, (o) =>
      typeof o.slug === 'string' && typeof o.name === 'string'
        ? { slug: o.slug, name: o.name, privateLabel: o.private_label === true }
        : null,
    ),
    brandCount: r.brand_count ?? 0,
    subsidiaries: list(r.subsidiaries, link),
    rating: parseRating(r.rating),
  };
}
