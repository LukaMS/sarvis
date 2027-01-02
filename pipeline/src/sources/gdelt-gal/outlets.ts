// Which country an outlet is from (SOURCES S61): the Article List doesn't say, so this is GDELT's own list of
// outlets by country, made in May 2018 (https://blog.gdeltproject.org/?p=4818). It is the list its search
// uses: every one of the 925 outlets in the search's stored answers has the same country here (2027-01-01).

/** About 190,000 lines of `domain<TAB>FIPS code<TAB>country`, 5.6 MB. */
export const OUTLETS_URL =
  'https://data.gdeltproject.org/blog/2018-news-outlets-by-country-may2018-update/MASTER-GDELTDOMAINSBYCOUNTRY-MAY2018.TXT';

/** Canada, the United States and the United Kingdom (D-191), as FIPS codes. */
export type OutletCountry = 'CA' | 'US' | 'UK';
const KEPT: ReadonlySet<string> = new Set<OutletCountry>(['CA', 'US', 'UK']);
/** The list had 78,000 outlets of the three countries; far fewer means it isn't the list. */
const MIN_OUTLETS = 50_000;

/** The outlets of the three countries; `null` for one the list puts elsewhere. */
export type Outlets = ReadonlyMap<string, OutletCountry | null>;

export function parseOutlets(text: string, min = MIN_OUTLETS): Outlets {
  const out = new Map<string, OutletCountry | null>();
  let kept = 0;
  for (const line of text.split(/\r?\n/)) {
    const [domain, code] = line.split('\t');
    if (!domain || !code) continue;
    const country = KEPT.has(code) ? (code as OutletCountry) : null;
    if (country) kept++;
    out.set(domain.toLowerCase(), country);
  }
  if (kept < min) throw new Error(`GDELT's list of outlets has only ${kept} that count.`);
  return out;
}

/**
 * The outlet's country: its own line, or that of the domain it is under (`montreal.ctvnews.ca`). An outlet the
 * list doesn't have (about 1 in 75 articles, 2027-01-01) counts only when its address ends in .ca or .uk.
 */
export function countryOf(domain: string, outlets: Outlets): OutletCountry | null {
  const host = domain.toLowerCase();
  for (let d = host; d.includes('.'); d = d.slice(d.indexOf('.') + 1)) {
    const country = outlets.get(d);
    if (country !== undefined) return country;
  }
  return host.endsWith('.ca') ? 'CA' : host.endsWith('.uk') ? 'UK' : null;
}
