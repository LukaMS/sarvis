// Whose evidence is collected: the companies on the scoring list (SCORING_LIST.md) and the companies
// they control.
import type { ServiceClient } from '../../db/client.ts';
import { from, selectIn } from '../../db/query.ts';
import { DatabaseError } from '../../errors.ts';
import { nameKey } from '../sec-edgar/map.ts';

/**
 * Top parents, in the order they are collected, so `--sample 10` is the first batch and gold set
 * (SCORING_LIST "First batch and gold set"). Add a company when its row there reads `ready`.
 */
export const EVIDENCE_COMPANIES: readonly string[] = [
  'empire-company',
  'metro',
  'costco',
  'mondelez-international',
  'the-coca-cola-company',
  'lindt-and-sprungli',
  'the-hershey-company',
  'saputo',
  'agropur',
  'natures-path',
  // The other 30, in the list's order:
  'wittington-investments-ca',
  'walmart',
  'jim-pattison-group',
  'pepsico-2',
  'nestle-ch',
  'kraft-heinz-2',
  'mars-incorporated',
  'ferrero-spa',
  'general-mills-us',
  'federated-co-operatives',
  'amazon',
  'maple-leaf-foods',
  'campbells',
  'dare-foods',
  'biscuits-leclerc',
  'lactalis',
  'mccormick-and-company',
  'unilever-2',
  'grupo-bimbo',
  'danone-es',
  'fairfax-financial',
  'conagra-brands-inc',
  'starbucks',
  'old-dutch-foods',
  'summerhill-market',
  'bobs-red-mill',
  'restaurant-brands-international',
  'the-magnum-ice-cream-company',
  'nortera',
  'keurig-dr-pepper',
];

export interface EvidenceCompany {
  id: string;
  slug: string;
  /** Name, legal name and aliases. */
  names: string[];
  website: string | null;
  qid: string | null;
  cik: string | null;
  wikipediaDocumentId: string | null;
}

/** A top parent with the companies under it. Evidence attaches to the company it is about. */
export interface EvidenceTarget {
  top: string;
  /** The top parent first, then its subsidiaries by slug. */
  companies: EvidenceCompany[];
}

const COLUMNS =
  'id, slug, name, legal_name, aliases, website, wikidata_qid, sec_cik, wikipedia_document_id';

/**
 * The targets, in the list's order, from approved and active companies only (the ones a user can
 * see). `limit` takes the first N top parents. A slug that names no such company is in `missing`.
 */
export async function loadEvidenceTargets(
  db: ServiceClient,
  limit: number | null = null,
  tops: readonly string[] = EVIDENCE_COMPANIES,
): Promise<{ targets: EvidenceTarget[]; missing: string[] }> {
  const wanted = limit === null ? tops : tops.slice(0, limit);
  const { data, error } = await from(db, 'company_ultimate_parent' as 'companies')
    .select('company_id, ultimate_parent_slug')
    .in('ultimate_parent_slug', wanted);
  if (error) throw new DatabaseError(`Reading company_ultimate_parent: ${error.message}`, error);
  const topOf = new Map(
    (data ?? []).map((r) => [r.company_id as string, r.ultimate_parent_slug as string]),
  );
  const rows = await selectIn(db, 'companies', COLUMNS, 'id', [...topOf.keys()], (q) =>
    q.eq('status', 'active').eq('review_status', 'approved'),
  );
  const byTop = new Map<string, EvidenceCompany[]>();
  for (const r of rows) {
    const top = topOf.get(r.id as string) as string;
    const list = byTop.get(top) ?? [];
    list.push({
      id: r.id as string,
      slug: r.slug as string,
      names: [r.name, r.legal_name, ...((r.aliases as string[] | null) ?? [])].filter(
        (n): n is string => typeof n === 'string' && n !== '',
      ),
      website: (r.website as string | null) ?? null,
      qid: (r.wikidata_qid as string | null) ?? null,
      cik: (r.sec_cik as string | null) ?? null,
      wikipediaDocumentId: (r.wikipedia_document_id as string | null) ?? null,
    });
    byTop.set(top, list);
  }
  const targets: EvidenceTarget[] = [];
  const missing: string[] = [];
  for (const top of wanted) {
    const companies = byTop.get(top) ?? [];
    // Without its top parent (hidden, renamed or merged) the subsidiaries have nothing to count toward.
    if (!companies.some((c) => c.slug === top)) {
      missing.push(top);
      continue;
    }
    companies.sort((a, b) =>
      a.slug === top ? -1 : b.slug === top ? 1 : a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0,
    );
    targets.push({ top, companies });
  }
  return { targets, missing };
}

/**
 * A name as a register might write it, for finding candidates: `nameKey` without spaces or "and"
 * ("Sobey's" and "Sobeys", "Lindt & Sprüngli" and "lindt-sprungli"). Never enough to join on alone.
 */
export function looseNameKey(name: string): string {
  // Before `nameKey`, which drops a possessive "'s" altogether.
  return nameKey(name.replace(/['’]/g, ''))
    .split(' ')
    .filter((w) => w !== 'and')
    .join('');
}

/** The host of a company's official website, without `www.`, or null when it isn't a web address. */
export function websiteHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}
