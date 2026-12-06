// The banner list the owner approved on 2026-12-06 (P4.29, D-098). Source of truth for the table
// in docs/catalog/BANNERS.md: change both together, and bump BANNER_SEED_JOB_VERSION.
//
// `operator` is the controlling group's company slug, never the Wikidata row named after the
// banner. `aliases` are the spellings a store name or a receipt header uses; the name is always
// one of them. Every citation was opened and read on 2026-11-11 (CITATIONS_READ_AT).

export interface BannerSeed {
  slug: string;
  name: string;
  operator: string;
  aliases: string[];
  citation: string;
}

/** A company the list needs that no source has created yet. Written by the job, then approved. */
export interface OperatorSeed {
  slug: string;
  name: string;
  legal_name: string;
  country: string;
  wikipedia_title: string;
  citation: string;
}

/** When the citations were read: the `fetched_at` of every row the job writes. */
export const CITATIONS_READ_AT = '2026-11-11T00:00:00.000Z';

const WP = 'https://en.wikipedia.org/wiki/';
const LOBLAW = `${WP}Loblaw_Companies`;
const METRO = `${WP}Metro_Inc.`;
const SOBEYS = `${WP}Sobeys`;

export const NEW_OPERATORS: readonly OperatorSeed[] = [
  {
    slug: 'dollar-tree',
    name: 'Dollar Tree',
    legal_name: 'Dollar Tree, Inc.',
    country: 'US',
    wikipedia_title: 'Dollar Tree',
    citation: `${WP}Dollar_Tree`,
  },
];

export const BANNERS: readonly BannerSeed[] = [
  // Loblaw Companies
  b('loblaws', 'Loblaws', 'loblaw-companies', ['Loblaw'], LOBLAW),
  b('no-frills', 'No Frills', 'loblaw-companies', ['NoFrills', 'Nofrills'], LOBLAW),
  b(
    'real-canadian-superstore',
    'Real Canadian Superstore',
    'loblaw-companies',
    ['Superstore', 'RCSS'],
    `${WP}Real_Canadian_Superstore`,
  ),
  b('fortinos', 'Fortinos', 'loblaw-companies', ["Fortino's"], LOBLAW),
  b('zehrs', 'Zehrs', 'loblaw-companies', ['Zehrs Markets'], LOBLAW),
  b('valu-mart', 'Valu-mart', 'loblaw-companies', ['Valumart'], `${WP}Valu-mart`),
  b(
    'your-independent-grocer',
    'Your Independent Grocer',
    'loblaw-companies',
    ['Independent Grocer', 'YIG'],
    `${WP}Your_Independent_Grocer`,
  ),
  b(
    'real-canadian-wholesale-club',
    'Real Canadian Wholesale Club',
    'loblaw-companies',
    ['Wholesale Club'],
    LOBLAW,
  ),
  b('provigo', 'Provigo', 'loblaw-companies', [], LOBLAW),
  b('maxi', 'Maxi', 'loblaw-companies', ['Maxi & Cie'], LOBLAW),
  b('dominion', 'Dominion', 'loblaw-companies', [], `${WP}Dominion_Stores_(Newfoundland)`),
  b(
    't-and-t',
    'T&T Supermarket',
    'loblaw-companies',
    ['T&T', '大統華', '大統華 T&T Supermarket'],
    `${WP}T%26T_Supermarket`,
  ),
  b(
    'shoppers-drug-mart',
    'Shoppers Drug Mart',
    'loblaw-companies',
    ['Shoppers', 'SDM'],
    `${WP}Shoppers_Drug_Mart`,
  ),
  b('pharmaprix', 'Pharmaprix', 'loblaw-companies', [], `${WP}Shoppers_Drug_Mart`),
  // Metro Inc.
  b('metro', 'Metro', 'metro', ['Metro Plus'], METRO),
  b('food-basics', 'Food Basics', 'metro', [], METRO),
  b('super-c', 'Super C', 'metro', [], METRO),
  b('marche-adonis', 'Marché Adonis', 'metro', ['Adonis'], METRO),
  b('jean-coutu', 'Jean Coutu', 'metro', ['PJC Jean Coutu'], METRO),
  // Sobeys (wholly owned by Empire Company)
  b('sobeys', 'Sobeys', 'sobeys', ["Sobey's"], SOBEYS),
  b('freshco', 'FreshCo', 'sobeys', ['Fresh Co'], SOBEYS),
  b('foodland', 'Foodland', 'sobeys', [], SOBEYS),
  b('iga', 'IGA', 'sobeys', ['IGA Extra'], `${WP}IGA,_Inc.`),
  b('thrifty-foods', 'Thrifty Foods', 'sobeys', [], `${WP}Thrifty_Foods`),
  // Empire Company
  b('farm-boy', 'Farm Boy', 'empire-company', ['Farmboy'], `${WP}Farm_Boy`),
  b('longos', "Longo's", 'empire-company', ['Longos'], `${WP}Longo%27s`),
  // Other operators
  b(
    'walmart',
    'Walmart',
    'walmart-canada',
    ['Walmart Supercentre', 'Wal-Mart'],
    `${WP}Walmart_Canada`,
  ),
  b('costco', 'Costco', 'costco', ['Costco Wholesale'], `${WP}Costco`),
  b(
    'costco-business-centre',
    'Costco Business Centre',
    'costco',
    ['Costco Business Center'],
    `${WP}Costco`,
  ),
  b('giant-tiger', 'Giant Tiger', 'giant-tiger', ['Tigre Géant'], `${WP}Giant_Tiger`),
  b(
    'whole-foods-market',
    'Whole Foods Market',
    'whole-foods-market',
    ['Whole Foods'],
    `${WP}Whole_Foods_Market`,
  ),
  b(
    'save-on-foods',
    'Save-On-Foods',
    'pattison-food-group',
    ['Save On Foods'],
    `${WP}Save-On-Foods`,
  ),
  b(
    'choices-markets',
    'Choices Market',
    'pattison-food-group',
    ['Choices Markets'],
    `${WP}Choices_Markets`,
  ),
  b('london-drugs', 'London Drugs', 'london-drugs', [], `${WP}London_Drugs`),
  b('calgary-co-op', 'Calgary Co-op', 'calgary-co-op', ['Calgary Coop'], `${WP}Calgary_Co-op`),
  b('bulk-barn', 'Bulk Barn', 'bulk-barn', [], `${WP}Bulk_Barn`),
  b(
    'healthy-planet',
    'Healthy Planet',
    'healthy-planet',
    [],
    'https://www.wikidata.org/wiki/Q113001393',
  ),
  b('highland-farms', 'Highland Farms', 'highland-farms', [], `${WP}Highland_Farms`),
  b('dollarama', 'Dollarama', 'dollarama', [], `${WP}Dollarama`),
  b('dollar-tree', 'Dollar Tree', 'dollar-tree', ['Dollar Tree Canada'], `${WP}Dollar_Tree`),
];

/** A banner whose aliases start with its name. */
function b(
  slug: string,
  name: string,
  operator: string,
  more: string[],
  citation: string,
): BannerSeed {
  return { slug, name, operator, aliases: [name, ...more], citation };
}
