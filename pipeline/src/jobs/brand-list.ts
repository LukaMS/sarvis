// The private-label and high-impact brand list the owner approved on 2026-12-07 (P4.12, D-099).
// Source of truth for the tables in docs/catalog/PRIVATE_LABELS.md: change both together, and
// bump BRAND_SEED_JOB_VERSION.
//
// `existing: true` rows are Wikidata brands whose approved owner edge is already right: the job
// only sets `is_private_label` and adds the spellings, and locks them. The other rows are new
// brands with a new edge to `owner`. `spellings` lists only spellings whose brand key (D-096)
// differs from the name and from each other. Every citation was opened and read on 2026-12-06
// (CITATIONS_READ_AT). P4.13 links a seeded key to its seeded brand even when another brand has
// the same key (D-099).

export interface BrandSeed {
  slug: string;
  name: string;
  /** The owning company's slug: the current approved owner for an existing brand. */
  owner: string;
  /** The edge a new brand gets: a grocer's own label, or a national brand's owner. */
  relation: 'private_label_of' | 'owner';
  isPrivateLabel: boolean;
  existing: boolean;
  spellings: string[];
  citation: string;
  /** When the citation was read, if not with the first list (CITATIONS_READ_AT). */
  read_at?: string;
}

/** A company the list needs that no source has created yet. Written by the job, then approved. */
export interface CompanySeed {
  slug: string;
  name: string;
  legal_name: string | null;
  kind: 'company' | 'cooperative';
  ownership_type: 'private' | 'coop' | 'public';
  country: string;
  headquarters: string;
  wikipedia_title: string | null;
  citation: string;
  /** When the citation was read, if not with the first list (CITATIONS_READ_AT). */
  read_at?: string;
}

/** A missing parent edge, so a store company's brands reach their group. */
export interface ParentEdgeSeed {
  child: string;
  parent: string;
  relation: 'majority_stake';
  share_pct: number | null;
  valid_from: string | null;
  citation: string;
  /** When the citation was read, if not with the first list (CITATIONS_READ_AT). */
  read_at?: string;
}

/** When the citations were read: the `fetched_at` of every row the job writes. */
export const CITATIONS_READ_AT = '2026-12-06T00:00:00.000Z';

const WP = 'https://en.wikipedia.org/wiki/';
const LOBLAW_ABOUT = 'https://loblaw.ca/about';
const LOBLAW_AIF =
  'https://dis-prod.assetful.loblaw.ca/content/dam/loblaw-companies-limited/creative-assets/loblaw-ca/investor-relations-reports/annual/2026/Loblaw%20AIF%202026%20Final%20Tagged%20for%20AODA%20purposes.pdf';
const EMPIRE_BRANDS = 'https://www.empireco.ca/about/product-brands';
const PATTISON_BRANDS = 'https://pattisonfoodgroup.com/corporate-brands/';
const FCL = `${WP}Federated_Co-operatives`;
const FARM_BOY_DEAL =
  'https://www.newswire.ca/news-releases/empire-company-completes-purchase-of-farm-boy---ontarios-best-in-class-food-retailer-702338191.html';
const LONGOS_DEAL = 'https://ycharts.com/news/story/PRN-C3436-20210510';
const MAPLE_LEAF_REPORT = 'https://www.mapleleaffoods.com/our-commitments/integrated-report/';

export const NEW_COMPANIES: readonly CompanySeed[] = [
  {
    slug: 'federated-co-operatives',
    name: 'Federated Co-operatives',
    legal_name: 'Federated Co-operatives Limited',
    kind: 'cooperative',
    ownership_type: 'coop',
    country: 'CA',
    headquarters: 'Saskatoon, Saskatchewan',
    wikipedia_title: 'Federated Co-operatives',
    citation: FCL,
  },
  {
    slug: 'summerhill-market',
    name: 'Summerhill Market',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'CA',
    headquarters: 'Toronto, Ontario',
    wikipedia_title: null,
    citation:
      'https://canadiangrocer.com/why-summerhill-market-still-thriving-after-70-years-grocery-business',
  },
];

export const PARENT_EDGES: readonly ParentEdgeSeed[] = [
  {
    child: 'farm-boy',
    parent: 'empire-company',
    relation: 'majority_stake',
    // About 88% (management kept 12%), worked out from the release, which doesn't state it.
    share_pct: null,
    valid_from: '2018-12-10',
    citation: FARM_BOY_DEAL,
  },
  {
    child: 'longos',
    parent: 'empire-company',
    relation: 'majority_stake',
    share_pct: 51,
    valid_from: '2021-05-10',
    citation: LONGOS_DEAL,
  },
];

/** A grocer's own label: a new brand, or an existing one (`kept`) whose edge is right. */
const label = (
  slug: string,
  name: string,
  owner: string,
  spellings: string[],
  citation: string,
  kept = false,
): BrandSeed => ({
  slug,
  name,
  owner,
  relation: 'private_label_of',
  isPrivateLabel: true,
  existing: kept,
  spellings,
  citation,
});
const kept = (slug: string, name: string, owner: string, spellings: string[], citation: string) =>
  label(slug, name, owner, spellings, citation, true);
/** A national brand with no brand row yet; its owner company exists. */
const national = (slug: string, name: string, owner: string, citation: string): BrandSeed => ({
  slug,
  name,
  owner,
  relation: 'owner',
  isPrivateLabel: false,
  existing: false,
  spellings: [],
  citation,
});

export const BRANDS: readonly BrandSeed[] = [
  // Loblaw Companies
  kept(
    'presidents-choice',
    "President's Choice",
    'loblaw-companies',
    ['Le Choix du Président', 'PC'],
    `${WP}President's_Choice`,
  ),
  kept('no-name', 'No Name', 'loblaw-companies', [], `${WP}No_Name_(brand)`),
  label('pc-organics', 'PC Organics', 'loblaw-companies', ['PC Biologique'], LOBLAW_ABOUT),
  label(
    'pc-blue-menu',
    'PC Blue Menu',
    'loblaw-companies',
    ['Blue Menu', 'Menu Bleu', 'PC Menu Bleu', 'Blue Menu Bleu'],
    LOBLAW_ABOUT,
  ),
  label('farmers-market', "Farmer's Market", 'loblaw-companies', [], LOBLAW_AIF),
  // Weaker citation (a recall names the seller); the owner approved it with the list.
  label(
    'butchers-choice',
    "Butcher's Choice",
    'loblaw-companies',
    [],
    'https://recalls-rappels.canada.ca/en/alert-recall/butcher-s-choice-brand-ground-beef-products-sold-miramichi-area-may-be-unsafe-due',
  ),
  kept(
    't-and-t-supermarket',
    'T&T Supermarket',
    't-and-t-supermarket',
    ['T&T', 'T&T Bakery', 'T&T Foods'],
    'https://www.supermarketnews.com/marketing/loblaw-promotes-tt-brands-chinese-new-year',
  ),
  kept('loblaws', 'Loblaws', 'loblaws', [], `${WP}Loblaw_Companies`),
  kept(
    'real-canadian-superstore',
    'Real Canadian Superstore',
    'real-canadian-superstore',
    [],
    `${WP}Real_Canadian_Superstore`,
  ),
  kept('zehrs-markets', 'Zehrs Markets', 'zehrs-markets', [], `${WP}Loblaw_Companies`),
  kept('fortinos', 'Fortinos', 'fortinos', [], `${WP}Loblaw_Companies`),

  // Metro
  label(
    'selection-metro',
    'Selection',
    'metro',
    [],
    'https://canadiangrocer.com/inside-metros-private-label-success',
  ),
  label(
    'irresistibles',
    'Irresistibles',
    'metro',
    ['Irresistible'],
    'https://corpo.metro.ca/en/media/newsroom/2014/metro-winner-canadian-grand-prix.html',
  ),
  label(
    'life-smart',
    'Life Smart',
    'metro',
    ['Mieux-Être', 'Life Smart / Mieux-Être'],
    'https://corpo.metro.ca/en/corporate-social-responsibility/products-services.html',
  ),
  kept('metro', 'Metro', 'metro', [], `${WP}Metro_Inc.`),

  // Sobeys (Empire Company)
  label('compliments', 'Compliments', 'sobeys', ['Our Compliments'], EMPIRE_BRANDS),
  label('panache', 'Panache', 'sobeys', ['Sensations', 'Sensations by Compliments'], EMPIRE_BRANDS),
  kept('sobeys', 'Sobeys', 'sobeys', [], `${WP}Sobeys`),
  kept('safeway', 'Safeway', 'safeway', [], `${WP}Canada_Safeway`),
  kept('thrifty-foods', 'Thrifty Foods', 'thrifty-foods', ['Thriftys'], `${WP}Thrifty_Foods`),
  kept('foodland', 'Foodland', 'foodland', [], `${WP}Sobeys`),

  // Empire Company's majority-owned grocers (with the parent edges above)
  kept('farm-boy', 'Farm Boy', 'farm-boy', [], FARM_BOY_DEAL),
  kept('longos', "Longo's", 'longos', [], LONGOS_DEAL),

  // Pattison Food Group
  label('western-family', 'Western Family', 'pattison-food-group', [], PATTISON_BRANDS),
  label('only-goodness', 'Only Goodness', 'pattison-food-group', [], PATTISON_BRANDS),
  kept('save-on-foods', 'Save-On-Foods', 'save-on-foods', ['Save On'], `${WP}Save-On-Foods`),

  // Walmart
  kept(
    'great-value',
    'Great Value',
    'walmart',
    ['Great Value • Walmart'],
    'https://corporate.walmart.com/news/2026/04/15/walmart-unveils-modern-redesign-of-great-value-its-flagship-private-brand',
  ),
  label(
    'your-fresh-market',
    'Your Fresh Market',
    'walmart-canada',
    [],
    'https://canadiangrocer.com/walmart-looks-beyond-great-value',
  ),
  label(
    'our-finest',
    'Our Finest',
    'walmart-canada',
    [],
    'https://www.just-food.com/news/canada-wal-mart-launches-our-finest-private-label-line',
  ),

  // Costco, Giant Tiger, Amazon, Calgary Co-op
  kept(
    'kirkland-signature',
    'Kirkland Signature',
    'costco',
    ['Kirkland'],
    `${WP}Kirkland_Signature`,
  ),
  kept('costco', 'Costco', 'costco', [], `${WP}Costco`),
  label(
    'giant-value',
    'Giant Value',
    'giant-tiger',
    [],
    'https://canadiangrocer.com/rexall-and-giant-tiger-add-new-private-label-brands',
  ),
  kept(
    'whole-foods-market',
    'Whole Foods Market',
    'whole-foods-market',
    [],
    `${WP}Whole_Foods_Market`,
  ),
  label(
    'founders-and-farmers',
    'Founders & Farmers',
    'calgary-co-op',
    [],
    'https://www.calgarycoop.com/?p=116',
  ),

  // Federated Co-operatives Limited (new company)
  label('co-op-gold', 'Co-op Gold', 'federated-co-operatives', [], FCL),
  label('co-op', 'Co-op', 'federated-co-operatives', [], FCL),

  // Summerhill Market (new company)
  label(
    'summerhill-market',
    'Summerhill Market',
    'summerhill-market',
    ['Summerhill'],
    'https://canadiangrocer.com/why-summerhill-market-still-thriving-after-70-years-grocery-business',
  ),

  // National brands with no brand row (owner company exists)
  national('dare', 'Dare', 'dare-foods', 'https://www.darefoods.com/our-story/'),
  national('maple-leaf', 'Maple Leaf', 'maple-leaf-foods', MAPLE_LEAF_REPORT),
  national('schneiders', 'Schneiders', 'maple-leaf-foods', MAPLE_LEAF_REPORT),
  national('natrel', 'Natrel', 'agropur', `${WP}Natrel`),
  national('lactantia', 'Lactantia', 'lactalis', 'https://lactalis.ca/about-us/our-history'),
  national('mccain', 'McCain', 'mccain-foods', 'https://www.mccain.com/about-us/'),
];
