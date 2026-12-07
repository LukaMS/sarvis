// The approved brand corrections (P4.25, D-100): rows of docs/catalog/BRAND_AUDIT.md the owner
// approved on 2026-12-07. Source of truth for what `pipeline job brand-fix` writes; bump
// BRAND_FIX_JOB_VERSION when it changes. Rows 1 to 130 are here (P4.25a-2); rows 131 to 255 arrive
// in P4.25a-3. Every `citation` is an https URL read during the audit.
//
// New companies, new brands and parent edges reuse brand-seed's seed shapes (they are written
// by the embedded brand-seed logic and approved the same way).
import type { BrandSeed, CompanySeed, ParentEdgeSeed } from './brand-list.ts';

/** A wrong current owner edge: it is set to `rejected`, never deleted. */
export interface CloseOwnerFix {
  kind: 'closeOwner';
  brand: string;
  /** The slug of the company the wrong edge points at. */
  owner: string;
  citation: string;
  /** The audit row, e.g. "#44 Life Smart". */
  row: string;
}

/** A new current owner edge for an existing approved brand (approved as admin). */
export interface AddOwnerFix {
  kind: 'addOwner';
  brand: string;
  owner: string;
  relation: 'owner' | 'private_label_of';
  citation: string;
  row: string;
}

/** A misleading spelling is removed from the brand's aliases and `aliases` is locked. */
export interface DropAliasFix {
  kind: 'dropAlias';
  brand: string;
  alias: string;
  citation: string;
  row: string;
}

/** A wrong company country is replaced and locked. */
export interface SetCountryFix {
  kind: 'setCountry';
  company: string;
  country: string;
  citation: string;
  row: string;
}

/** A duplicate brand is marked `merged` into the right one. */
export interface MergeBrandFix {
  kind: 'mergeBrand';
  brand: string;
  into: string;
  citation: string;
  row: string;
}

export type BrandFix = CloseOwnerFix | AddOwnerFix | DropAliasFix | SetCountryFix | MergeBrandFix;

const WP = 'https://en.wikipedia.org/wiki/';

/** Companies the corrections add (written and approved before any edge that uses them). */
export const FIX_COMPANIES: readonly CompanySeed[] = [
  {
    slug: 'sollio-cooperative-group',
    name: 'Sollio Cooperative Group',
    legal_name: null,
    kind: 'cooperative',
    ownership_type: 'coop',
    country: 'CA',
    headquarters: 'Longueuil, Quebec',
    wikipedia_title: 'Sollio Cooperative Group',
    citation: `${WP}Olymel`,
  },
  {
    slug: 'seneca-foods',
    name: 'Seneca Foods',
    legal_name: 'Seneca Foods Corporation',
    kind: 'company',
    ownership_type: 'public',
    country: 'US',
    headquarters: 'Marion, New York',
    wikipedia_title: 'Seneca Foods',
    citation: `${WP}Green_Giant`,
  },
  {
    slug: 'wm-partners',
    name: 'WM Partners',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'US',
    headquarters: 'United States',
    wikipedia_title: null,
    citation: `${WP}Vega_(company)`,
  },
  {
    slug: 'national-grape-cooperative',
    name: 'National Grape Cooperative Association',
    legal_name: null,
    kind: 'cooperative',
    ownership_type: 'coop',
    country: 'US',
    headquarters: 'Westfield, New York',
    wikipedia_title: null,
    citation: `${WP}Welch%27s`,
  },
  {
    slug: 'nutriart',
    name: 'Nutriart',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'CA',
    headquarters: 'Quebec City, Quebec',
    wikipedia_title: null,
    citation: `${WP}Laura_Secord_Chocolates`,
  },
  {
    slug: 'fgf-brands',
    name: 'FGF Brands',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'CA',
    headquarters: 'Toronto, Ontario',
    wikipedia_title: null,
    citation:
      'https://newswire.ca/news-releases/george-weston-limited-announces-the-purchase-of-ace-bakery-546099962.html',
  },
  {
    slug: 'pure-vita-labs',
    name: 'Pure Vita Labs',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'CA',
    headquarters: 'British Columbia',
    wikipedia_title: null,
    citation: 'https://ca.pvl.com/',
  },
  {
    slug: 'tropicana-brands-group',
    name: 'Tropicana Brands Group',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'US',
    headquarters: 'Chicago, Illinois',
    wikipedia_title: null,
    citation: `${WP}Tropicana_Products`,
  },
];

const brand = (slug: string, name: string, owner: string, citation: string): BrandSeed => ({
  slug,
  name,
  owner,
  relation: 'owner',
  isPrivateLabel: false,
  existing: false,
  spellings: [],
  citation,
});

/** Brands the corrections add. */
export const FIX_BRANDS: readonly BrandSeed[] = [
  brand(
    'leclerc',
    'Leclerc',
    'biscuits-leclerc',
    'https://chaireentreprisefamiliale.hec.ca/en/?p=1708',
  ),
  brand('iga-canada', 'IGA', 'sobeys', `${WP}IGA_(Canada)`),
  brand('club-house', 'Club House', 'mccormick-and-company', `${WP}McCormick_%26_Company`),
  brand('kind-snacks', 'KIND', 'mars-incorporated', `${WP}Kind_(company)`),
  brand('oikos-danone', 'Oikos', 'danone-es', `${WP}Danone`),
  brand('cracker-barrel-cheese', 'Cracker Barrel', 'lactalis', 'https://www.lactalis.ca/en/brands'),
];

const parent = (child: string, parentSlug: string, citation: string): ParentEdgeSeed => ({
  child,
  parent: parentSlug,
  relation: 'majority_stake',
  share_pct: null,
  valid_from: null,
  citation,
});

/** Parent edges the corrections add. */
export const FIX_PARENTS: readonly ParentEdgeSeed[] = [
  parent('lays', 'frito-lay', `${WP}Lay%27s`),
  parent('h-j-heinz-company', 'kraft-heinz-2', `${WP}Kraft_Heinz`),
  parent('haagen-dazs', 'general-mills-us', `${WP}H%C3%A4agen-Dazs`),
  parent('motts', 'keurig-dr-pepper', `${WP}Mott%27s`),
  parent('kashi', 'wk-kellogg-co', `${WP}Kashi_(company)`),
  parent('olymel', 'sollio-cooperative-group', `${WP}Olymel`),
  parent('welchs', 'national-grape-cooperative', `${WP}Welch%27s`),
  parent('bimbo-canada', 'grupo-bimbo', `${WP}Dempster%27s`),
];

const close = (brandSlug: string, owner: string, row: string, citation: string): BrandFix => ({
  kind: 'closeOwner',
  brand: brandSlug,
  owner,
  citation,
  row,
});
const add = (brandSlug: string, owner: string, row: string, citation: string): BrandFix => ({
  kind: 'addOwner',
  brand: brandSlug,
  owner,
  relation: 'owner',
  citation,
  row,
});
const dropAlias = (brandSlug: string, alias: string, row: string, citation: string): BrandFix => ({
  kind: 'dropAlias',
  brand: brandSlug,
  alias,
  citation,
  row,
});

export const FIXES: readonly BrandFix[] = [
  // Split: no owner until P4.13 sets it by product category.
  dropAlias(
    'kellanova',
    "Kellogg's",
    "#19 Kellogg's",
    'https://www.ferrero.com/us/en/news-stories/news/ferrero-completes-acquisition-of-wk-kellogg-co',
  ),
  {
    kind: 'mergeBrand',
    brand: 'lays-2',
    into: 'lays-3',
    citation: `${WP}Lay%27s`,
    row: "#23 Lay's",
  },
  dropAlias(
    'e-leclerc',
    'Leclerc',
    '#26 Leclerc',
    'https://chaireentreprisefamiliale.hec.ca/en/?p=1708',
  ),
  close('iga-2', 'iga-au', '#32 IGA', `${WP}IGA_(Canada)`),
  close('clubhouse', 'clubhouse', '#33 Club house', `${WP}McCormick_%26_Company`),
  close(
    'lifesmart-taiwan',
    'lifesmart-taiwan',
    '#44 Life Smart',
    'https://corpo.metro.ca/en/corporate-social-responsibility/products-services.html',
  ),
  {
    kind: 'mergeBrand',
    brand: 'st-hubert-2',
    into: 'st-hubert',
    citation: `${WP}St-Hubert_(restaurant)`,
    row: '#55 St-Hubert',
  },
  close('naturalia', 'naturalia', '#59 Naturalia', `${WP}Monoprix`),
  close('dempsters', 'dempsters', "#62 Dempster's", `${WP}Dempster%27s`),
  add('dempsters', 'bimbo-canada', "#62 Dempster's", `${WP}Dempster%27s`),
  close(
    'cracker-barrel',
    'cracker-barrel',
    '#65 Cracker Barrel',
    'https://www.lactalis.ca/en/brands',
  ),
  close('sun-rype', 'sun-rype', '#78 Sunrype', `${WP}Sun-Rype`),
  add('sun-rype', 'lassonde-industries', '#78 Sunrype', `${WP}Sun-Rype`),
  close('dairyland', 'dairyland', '#79 Dairyland', `${WP}Dairyland_Canada`),
  add('dairyland', 'saputo', '#79 Dairyland', `${WP}Dairyland_Canada`),
  close(
    'laura-secord-chocolates',
    'laura-secord-chocolates',
    '#81 Laura Secord',
    `${WP}Laura_Secord_Chocolates`,
  ),
  add('laura-secord-chocolates', 'nutriart', '#81 Laura Secord', `${WP}Laura_Secord_Chocolates`),
  dropAlias('dobry', 'Kind', '#88 Kind', `${WP}Kind_(company)`),
  add('ruffles', 'frito-lay', '#89 Ruffles', `${WP}Ruffles`),
  add('vega', 'wm-partners', '#99 Vega', `${WP}Vega_(company)`),
  dropAlias('oykos', 'Oikos', '#101 Oikos', `${WP}Danone`),
  add('green-giant', 'seneca-foods', '#105 Green Giant', `${WP}Green_Giant`),
  add('miss-vickies', 'frito-lay', "#108 Miss Vickie's", `${WP}Miss_Vickie%27s`),
  close('tropicana-products', 'tropicana-products', '#111 Tropicana', `${WP}Tropicana_Products`),
  add('tropicana-products', 'tropicana-brands-group', '#111 Tropicana', `${WP}Tropicana_Products`),
  close(
    'ace-bakery',
    'ace-bakery',
    '#119 Ace Bakery',
    'https://newswire.ca/news-releases/george-weston-limited-announces-the-purchase-of-ace-bakery-546099962.html',
  ),
  add(
    'ace-bakery',
    'fgf-brands',
    '#119 Ace Bakery',
    'https://newswire.ca/news-releases/george-weston-limited-announces-the-purchase-of-ace-bakery-546099962.html',
  ),
  dropAlias(
    'alhambra-bar',
    "Ziggy's",
    "#122 Ziggy's",
    'https://www.realcanadiansuperstore.ca/en/cooked-ham-slices/p/21589295_EA',
  ),
  close('breyers', 'unilever-2', '#123 Breyers', `${WP}Breyers`),
  add('breyers', 'the-magnum-ice-cream-company', '#123 Breyers', `${WP}Breyers`),
  close('pvl', 'pvl', '#127 PVL', 'https://ca.pvl.com/'),
  add('pvl', 'pure-vita-labs', '#127 PVL', 'https://ca.pvl.com/'),
];

/**
 * Brand keys (D-096) that P4.13 must not link to the listed brand slugs, for wrong matches made
 * through the brand *name* (not an alias), e.g. `clubhouse` to the British GB Clubhouse. P4.13
 * reads this like the seeded keys of D-099: an ignored key never links to those brands.
 */
export const IGNORED_KEYS: Readonly<Record<string, readonly string[]>> = {
  clubhouse: ['clubhouse'],
  iga: ['iga-2', 'iga'],
  lifesmart: ['lifesmart-taiwan'],
  naturalia: ['naturalia'],
  crackerbarrel: ['cracker-barrel'],
};
