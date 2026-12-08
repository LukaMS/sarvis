// The product matcher against the dev catalog (P4.18): binds match_product_candidates to a
// client, and prints ranked matches for `npm run pipeline -- match <line>...`. P4.19 and P4.20
// score the gold sets through the same fetcher.
import {
  type CandidateFetcher,
  type LineMatches,
  type ProductCandidateRow,
  matchProductLines,
} from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';

/** match_product_candidates through this client (RLS is the client's role). */
export function candidateFetcher(db: ServiceClient): CandidateFetcher {
  return async (args) => {
    const { data, error } = await db.rpc('match_product_candidates', {
      lines: args.lines,
      banner_id: args.banner_id ?? undefined,
    });
    if (error) throw new Error(`match_product_candidates: ${error.message}`);
    return (data ?? []) as ProductCandidateRow[];
  };
}

/** The banner id for a slug, or a ConfigurationError-style message. */
export async function bannerIdForSlug(db: ServiceClient, slug: string): Promise<string> {
  const { data, error } = await db.from('banners').select('id').eq('slug', slug).maybeSingle();
  if (error) throw new Error(`Reading banner ${slug}: ${error.message}`);
  if (!data) throw new Error(`No banner with slug ${slug}.`);
  return data.id;
}

export async function matchLines(
  db: ServiceClient,
  lines: readonly string[],
  opts: { bannerId?: string | null; limit?: number } = {},
): Promise<{ results: LineMatches[]; ms: number }> {
  const t = performance.now();
  const results = await matchProductLines(lines, candidateFetcher(db), opts);
  return { results, ms: performance.now() - t };
}

export function formatMatches(results: readonly LineMatches[]): string {
  return results
    .map(({ line, matches }) => {
      const head = [
        `"${line.raw}"`,
        `  query  "${line.text}"${line.sizeText ? `  size ${line.sizeText}` : ''}` +
          (line.gtins.length ? `  gtin ${line.gtins.map((g) => g.gtin).join(',')}` : '') +
          (line.expansions.length
            ? `  expanded ${line.expansions.map((e) => `${e.from}=${e.to}`).join(' ')}`
            : ''),
      ];
      const rows = matches.length
        ? matches.map((m, i) => {
            const c = m.candidate;
            const brand = c.brandName ? ` [${c.brandName}]` : '';
            const size = c.quantityText ? ` (${c.quantityText})` : '';
            const generic = c.isGeneric ? ' {generic}' : '';
            return `  ${String(i + 1).padStart(2)}. ${m.score.toFixed(3)} ${m.method.padEnd(21)} ${c.name}${brand}${size}${generic}\n      ${m.reason}`;
          })
        : ['  (no candidates)'];
      return [...head, ...rows].join('\n');
    })
    .join('\n\n');
}
