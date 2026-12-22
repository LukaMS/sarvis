// The approved brand corrections (P4.25, D-100): rows of docs/catalog/BRAND_AUDIT.md the owner
// approved on 2026-12-07. Source of truth for what `pipeline job brand-fix` writes; bump
// BRAND_FIX_JOB_VERSION when it changes. Rows 1 to 255 are here (P4.25a-2 and P4.25a-3), plus P4.43's P43-1 to P43-4, P43-6 and P43-7, and P7.15's scoring-list corrections (P715-1 to P715-17, approved 2026-12-21). Every `citation` is an https URL read during the audit.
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
  /** When the citation was read, if not with the first list. */
  read_at?: string;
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

/** A missing or wrong company field is set and locked (P7.15). */
export interface SetFieldFix {
  kind: 'setField';
  company: string;
  field: 'website' | 'legal_name';
  value: string;
  citation: string;
  row: string;
}

/** A duplicate company is marked `merged` into the right one, and its rows move there (P7.15). */
export interface MergeCompanyFix {
  kind: 'mergeCompany';
  company: string;
  into: string;
  citation: string;
  row: string;
}

/** A wrong company → parent edge: set to `rejected`, never deleted (P4.43). */
export interface CloseParentFix {
  kind: 'closeParent';
  /** The child company's slug. */
  child: string;
  /** The slug of the parent the wrong edge points at. */
  parent: string;
  /** Close only edges of this relation, when the pair has a right one too (P7.15). */
  relation?: string;
  citation: string;
  row: string;
}

/** A brand marked `defunct` for a same-name business that is live as a brand: set `active` (P4.43). */
export interface ActivateBrandFix {
  kind: 'activateBrand';
  brand: string;
  citation: string;
  row: string;
}

export type BrandFix =
  | CloseOwnerFix
  | AddOwnerFix
  | DropAliasFix
  | SetCountryFix
  | SetFieldFix
  | MergeBrandFix
  | MergeCompanyFix
  | CloseParentFix
  | ActivateBrandFix;

const WP = 'https://en.wikipedia.org/wiki/';
/** When P7.15's citations were read. */
const P715_READ_AT = '2026-12-21T00:00:00.000Z';
const NORTERA =
  'https://www.newswire.ca/news-releases/bonduelle-americas-long-life-becomes-nortera-a-new-era-and-a-new-brand-image-for-the-company-819957054.html';
const WITTINGTON =
  'https://www.newswire.ca/news-releases/george-weston-limited-announces-amendment-to-normal-course-issuer-bid-865129520.html';
const WK_CANADA =
  'https://www.wkkellogg.ca/content/dam/wkkellogg-migration/PDF/Legal/Canada_Modern_Slavery_Report_April_2026.pdf';

/** Companies the corrections add (written and approved before any edge that uses them). */
export const FIX_COMPANIES: readonly CompanySeed[] = [
  {
    slug: 'indofood-cbp',
    name: 'Indofood CBP Sukses Makmur',
    legal_name: 'PT Indofood CBP Sukses Makmur Tbk',
    kind: 'company',
    ownership_type: 'public',
    country: 'ID',
    headquarters: 'Jakarta, Indonesia',
    wikipedia_title: 'Indofood CBP',
    citation: `${WP}Indofood_CBP`,
  },
  {
    slug: 'indofood-sukses-makmur',
    name: 'Indofood Sukses Makmur',
    legal_name: 'PT Indofood Sukses Makmur Tbk',
    kind: 'company',
    ownership_type: 'public',
    country: 'ID',
    headquarters: 'Jakarta, Indonesia',
    wikipedia_title: 'Indofood',
    citation: `${WP}Indofood`,
  },
  {
    slug: 'first-pacific',
    name: 'First Pacific',
    legal_name: null,
    kind: 'company',
    ownership_type: 'public',
    country: 'HK',
    headquarters: 'Hong Kong',
    wikipedia_title: 'First Pacific',
    citation: `${WP}First_Pacific`,
  },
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
  {
    slug: 'picard-peanuts',
    name: "Picard's Peanuts",
    legal_name: 'Picard Peanuts Ltd',
    kind: 'company',
    ownership_type: 'private',
    country: 'CA',
    headquarters: 'Ontario',
    wikipedia_title: null,
    citation: 'https://en.everybodywiki.com/Picard%27s_Peanuts',
  },
  {
    slug: 'yildiz-holding',
    name: 'Yıldız Holding',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'TR',
    headquarters: 'Istanbul',
    wikipedia_title: 'Yıldız Holding',
    citation: `${WP}Godiva_Chocolatier`,
  },
  {
    slug: 'alfred-ritter',
    name: 'Alfred Ritter',
    legal_name: 'Alfred Ritter GmbH & Co. KG',
    kind: 'company',
    ownership_type: 'private',
    country: 'DE',
    headquarters: 'Waldenbuch, Baden-Württemberg',
    wikipedia_title: 'Ritter Sport',
    citation: `${WP}Ritter_Sport`,
  },
  {
    slug: 'milkfed-punjab',
    name: 'Punjab State Cooperative Milk Producers Federation (Milkfed)',
    legal_name: null,
    kind: 'cooperative',
    ownership_type: 'coop',
    country: 'IN',
    headquarters: 'Chandigarh, Punjab',
    wikipedia_title: null,
    citation: `${WP}Verka`,
  },
  {
    slug: 'heartland-food-products-group',
    name: 'Heartland Food Products Group',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'US',
    headquarters: 'Carmel, Indiana',
    wikipedia_title: 'Heartland Food Products Group',
    citation:
      'https://www.fooddive.com/news/heartland-to-acquire-splenda-from-jj-subsidiary/404617',
  },
  {
    slug: 'trek-one-capital',
    name: 'Trek One Capital',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'US',
    headquarters: 'Houston, Texas',
    wikipedia_title: null,
    citation: `${WP}Alter_Eco`,
  },
  {
    slug: 'jd-irving',
    name: 'J.D. Irving, Limited',
    legal_name: 'J.D. Irving, Limited',
    kind: 'company',
    ownership_type: 'private',
    country: 'CA',
    headquarters: 'Saint John, New Brunswick',
    wikipedia_title: 'J. D. Irving',
    citation: `${WP}Cavendish_Farms`,
  },
  {
    slug: 'the-wonderful-company',
    name: 'The Wonderful Company',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'US',
    headquarters: 'Los Angeles, California',
    wikipedia_title: 'The Wonderful Company',
    citation: 'https://www.wonderful.com/who-we-are/',
  },
  {
    slug: 'asr-group',
    name: 'ASR Group',
    legal_name: 'American Sugar Refining, Inc.',
    kind: 'company',
    ownership_type: 'private',
    country: 'US',
    headquarters: 'West Palm Beach, Florida',
    wikipedia_title: 'ASR Group',
    citation: `${WP}Redpath_Sugar`,
  },
  // P4.43, approved by the owner 2026-12-08: owners that share a name with the brand but are
  // another business end at the real maker.
  {
    slug: 'wells-enterprises',
    name: 'Wells Enterprises',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'US',
    headquarters: 'Le Mars, Iowa',
    wikipedia_title: 'Wells Enterprises',
    citation:
      'https://www.ferrero.com/ie/en/news-stories/news/ferrero-group-to-acquire-wells-enterprises',
  },
  {
    slug: 'forward-consumer-partners',
    name: 'Forward Consumer Partners',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'US',
    headquarters: 'Greenwich, Connecticut',
    wikipedia_title: null,
    citation:
      'https://www.foodbusinessnews.net/articles/29251-hormel-foods-gives-up-control-of-justins',
  },
  // P7.15, approved by the owner 2026-12-21.
  {
    slug: 'nortera',
    name: 'Nortera',
    legal_name: null,
    kind: 'company',
    ownership_type: 'private',
    country: 'CA',
    headquarters: 'Brossard, Quebec',
    wikipedia_title: null,
    citation: NORTERA,
    read_at: P715_READ_AT,
  },
  {
    slug: 'lipton-teas-and-infusions',
    name: 'Lipton Teas and Infusions',
    legal_name: 'Lipton Teas and Infusions B.V.',
    kind: 'company',
    ownership_type: 'private',
    country: 'NL',
    headquarters: 'Amsterdam, Netherlands',
    wikipedia_title: 'Lipton Teas and Infusions',
    citation: `${WP}Lipton_Teas_and_Infusions`,
    read_at: P715_READ_AT,
  },
  {
    // The Canadian company. No Wikipedia title: that article describes the British one first.
    slug: 'wittington-investments-ca',
    name: 'Wittington Investments, Limited',
    legal_name: 'Wittington Investments, Limited',
    kind: 'company',
    ownership_type: 'private',
    country: 'CA',
    headquarters: 'Toronto, Ontario',
    wikipedia_title: null,
    citation: WITTINGTON,
    read_at: P715_READ_AT,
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
  brand('adonis', 'Adonis', 'metro', `${WP}March%C3%A9_Adonis`),
];

const parent = (child: string, parentSlug: string, citation: string): ParentEdgeSeed => ({
  child,
  parent: parentSlug,
  relation: 'majority_stake',
  share_pct: null,
  valid_from: null,
  citation,
});

const parent715 = (
  child: string,
  parentSlug: string,
  citation: string,
  sharePct: number | null = null,
): ParentEdgeSeed => ({
  ...parent(child, parentSlug, citation),
  share_pct: sharePct,
  read_at: P715_READ_AT,
});

/** Parent edges the corrections add. */
export const FIX_PARENTS: readonly ParentEdgeSeed[] = [
  // P4.47, approved by the owner 2026-12-09.
  parent('indofood-cbp', 'indofood-sukses-makmur', `${WP}Indofood_CBP`),
  parent('indofood-sukses-makmur', 'first-pacific', `${WP}Indofood`),
  parent('lays', 'frito-lay', `${WP}Lay%27s`),
  parent('h-j-heinz-company', 'kraft-heinz-2', `${WP}Kraft_Heinz`),
  parent('haagen-dazs', 'general-mills-us', `${WP}H%C3%A4agen-Dazs`),
  parent('motts', 'keurig-dr-pepper', `${WP}Mott%27s`),
  parent('kashi', 'wk-kellogg-co', `${WP}Kashi_(company)`),
  parent('olymel', 'sollio-cooperative-group', `${WP}Olymel`),
  parent('welchs', 'national-grape-cooperative', `${WP}Welch%27s`),
  parent('bimbo-canada', 'grupo-bimbo', `${WP}Dempster%27s`),
  parent('gardein', 'conagra-brands-inc', `${WP}Gardein`),
  parent('maynards', 'mondelez-international', `${WP}Maynards`),
  parent('godiva-chocolatier', 'yildiz-holding', `${WP}Godiva_Chocolatier`),
  parent('clif-bar', 'mondelez-international', `${WP}Clif_Bar_%26_Company`),
  parent(
    'sabra',
    'pepsico-2',
    'https://www.pepsico.com/newsroom/press-releases/2024/PepsiCo-to-acquire-full-ownership-of-Sabra-and-Obela',
  ),
  parent('verka', 'milkfed-punjab', `${WP}Verka`),
  parent('cavendish-farms', 'jd-irving', `${WP}Cavendish_Farms`),
  // P4.42, approved by the owner 2026-12-08: the brand-level company gets its real owner.
  parent('dr-oetker', 'dr-august-oetker-kg', `${WP}Dr._Oetker`),
  parent('jelly-belly', 'ferrara-candy-company', `${WP}Jelly_Belly_Candy_Company`),
  parent('primal-kitchen', 'kraft-heinz-2', `${WP}Primal_Kitchen`),
  parent('ryvita', 'associated-british-foods', `${WP}Ryvita`),
  parent('the-keg', 'fairfax-financial', `${WP}The_Keg`),
  parent('terrys', 'carambar-and-co', `${WP}Terry%27s`),
  parent('redpath', 'asr-group', `${WP}Redpath_Sugar`),
  parent('pearl-milling-company', 'pepsico-2', `${WP}Pearl_Milling_Company`),
  parent('dorset-cereals', 'associated-british-foods', `${WP}Dorset_Cereals`),
  parent('tasty-bite', 'mars-incorporated', `${WP}Tasty_Bite`),
  parent('lea-and-perrins', 'h-j-heinz-company', `${WP}Lea_%26_Perrins`),
  parent('celestial-seasonings', 'hain-celestial-group', `${WP}Celestial_Seasonings`),
  parent('peroni-brewery', 'asahi-breweries', `${WP}Birra_Peroni`),
  parent('arbys', 'inspire-brands', `${WP}Arby%27s`),
  parent('keebler-company', 'ferrero-spa', `${WP}Keebler_Company`),
  parent('oscar-mayer', 'kraft-heinz-2', `${WP}Oscar_Mayer`),
  // P4.43, approved by the owner 2026-12-08.
  parent('carambar-and-co', 'ferrero-spa', `${WP}Carambar_%26_Co`),
  parent(
    'wells-enterprises',
    'ferrero-spa',
    'https://www.ferrero.com/ie/en/news-stories/news/ferrero-group-to-acquire-wells-enterprises',
  ),
  parent(
    'justins',
    'forward-consumer-partners',
    'https://www.foodbusinessnews.net/articles/29251-hormel-foods-gives-up-control-of-justins',
  ),
  // P7.15, approved by the owner 2026-12-21.
  parent715('kibon', 'the-magnum-ice-cream-company', `${WP}Kibon`),
  parent715('algida', 'the-magnum-ice-cream-company', `${WP}The_Magnum_Ice_Cream_Company`),
  parent715('lipton-teas-and-infusions', 'cvc-capital-partners', `${WP}Lipton_Teas_and_Infusions`),
  parent715('tazo', 'lipton-teas-and-infusions', `${WP}Tazo`),
  parent715('urban-fare', 'pattison-food-group', 'https://pattisonfoodgroup.com/'),
  parent715('kelloggs', 'wk-kellogg-co', WK_CANADA),
  parent715('george-weston-limited', 'wittington-investments-ca', WITTINGTON, 59.2),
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

const closeParent = (
  child: string,
  parentSlug: string,
  row: string,
  citation: string,
): BrandFix => ({
  kind: 'closeParent',
  child,
  parent: parentSlug,
  citation,
  row,
});

const activate = (brandSlug: string, row: string, citation: string): BrandFix => ({
  kind: 'activateBrand',
  brand: brandSlug,
  citation,
  row,
});

const repoint715 = (
  brandSlug: string,
  from: string,
  to: string,
  row: string,
  citation: string,
): BrandFix[] => [
  { kind: 'closeOwner', brand: brandSlug, owner: from, citation, row },
  {
    kind: 'addOwner',
    brand: brandSlug,
    owner: to,
    relation: 'owner',
    citation,
    read_at: P715_READ_AT,
    row,
  },
];
const country715 = (company: string, country: string, page: string): BrandFix => ({
  kind: 'setCountry',
  company,
  country,
  citation: `${WP}${page}`,
  row: 'P715-13 Countries',
});
const field715 = (
  company: string,
  field: 'website' | 'legal_name',
  value: string,
  citation: string,
): BrandFix => ({
  kind: 'setField',
  company,
  field,
  value,
  citation,
  row: 'P715-14 Missing fields',
});
/** The legacy row goes; the Wikidata row keeps its slug, which the old address then opens. */
const twin715 = (company: string, into: string, page: string): BrandFix => ({
  kind: 'mergeCompany',
  company,
  into,
  citation: `${WP}${page}`,
  row: 'P715-15 Legacy duplicates',
});

export const FIXES: readonly BrandFix[] = [
  // Row #19 dropped the alias "Kellogg's" from `kellanova` (2026-12-07). Wikidata has since made it
  // the brand's name, which no alias fix can drop, so IGNORED_KEYS keeps the key off that brand.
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
  // P4.42, approved by the owner 2026-12-08: the company row is a restaurant, not the grocery brand.
  close('raos', 'raos', "#P42-7 Rao's", `${WP}Sovos_Brands`),
  add('raos', 'campbells', "#P42-7 Rao's", `${WP}Sovos_Brands`),
  close(
    'marie-callenders',
    'marie-callenders',
    "#P42-8 Marie Callender's",
    `${WP}Marie_Callender%27s`,
  ),
  add(
    'marie-callenders',
    'conagra-brands-inc',
    "#P42-8 Marie Callender's",
    `${WP}Marie_Callender%27s`,
  ),
  // Rows 131 to 255 (P4.25a-3). No write: 147 POM (brand is defunct), 152 Lipton, 158 Hostess,
  // 221 Bertolli, 234 Special K, 242 Kellogs, 254 Taco Bell (split, P4.13), 203 LOOP Mission,
  // 215 Built (until the Hershey deal closes), 223 Haiku (no source names a maker).
  add('classico', 'kraft-heinz-2', '#139 Classico', `${WP}Classico`),
  {
    kind: 'setCountry',
    company: 'allmax-international-corp',
    country: 'CA',
    citation: 'https://ca.allmaxnutrition.com/pages/about-us',
    row: '#140 Allmax',
  },
  close('the-fresh-market', 'the-fresh-market', '#141 Fresh Market', `${WP}The_Fresh_Market`),
  add('healthy-choice', 'conagra-brands-inc', '#149 Healthy Choice', `${WP}Healthy_Choice`),
  add('bonne-maman', 'andros', '#154 Bonne Maman', `${WP}Bonne_Maman`),
  add('powerade', 'the-coca-cola-company', '#172 Powerade', `${WP}Powerade`),
  {
    kind: 'mergeBrand',
    brand: 'thriftys',
    into: 'thrifty-foods',
    citation: `${WP}Thrifty_Foods`,
    row: '#173 Thriftys',
  },
  close('picards', 'picards', "#181 Picard's", 'https://en.everybodywiki.com/Picard%27s_Peanuts'),
  add(
    'picards',
    'picard-peanuts',
    "#181 Picard's",
    'https://en.everybodywiki.com/Picard%27s_Peanuts',
  ),
  close('adonis-ship-2004', 'adonis-ship-2004', '#183 Adonis', `${WP}March%C3%A9_Adonis`),
  add(
    'monster-energy',
    'monster-beverage',
    '#186 Monster Energy / #189 Monster',
    `${WP}Monster_Beverage`,
  ),
  close('nosh', 'nosh', '#187 Nosh & Co', 'https://well.ca/brand/nosh-co.html'),
  add('rockstar', 'pepsico-2', '#191 Rockstar', `${WP}Rockstar_Energy`),
  close('que-pasa', 'que-pasa', '#196 Que Pasa', 'https://naturespath.com/en-ca/que-pasa'),
  add('que-pasa', 'natures-path', '#196 Que Pasa', 'https://naturespath.com/en-ca/que-pasa'),
  add('ritter-sport', 'alfred-ritter', '#197 Ritter Sport', `${WP}Ritter_Sport`),
  add('skittles-2', 'mars-incorporated', '#207 Skittles', `${WP}Skittles_(confectionery)`),
  add('ferrero-rocher', 'ferrero-spa', '#210 Ferrero Rocher', `${WP}Ferrero_Rocher`),
  close('kettle-foods', 'kettle-foods', '#211 Kettle Brand', `${WP}Kettle_Foods`),
  add('kettle-foods', 'campbells', '#211 Kettle Brand', `${WP}Kettle_Foods`),
  close('slim-fast', 'slim-fast', '#217 Slimfast', `${WP}SlimFast`),
  add('slim-fast', 'heartland-food-products-group', '#217 Slimfast', `${WP}SlimFast`),
  add('takis', 'barcel', '#220 Takis', `${WP}Takis`),
  close('save-on', 'save-on', '#227 Save On', `${WP}Save-On-Foods`),
  close(
    'wonderful-systems',
    'wonderful-systems',
    '#235 Wonderful',
    'https://www.wonderful.com/who-we-are/',
  ),
  add(
    'wonderful-systems',
    'the-wonderful-company',
    '#235 Wonderful',
    'https://www.wonderful.com/who-we-are/',
  ),
  close('alter-eco', 'alter-eco', '#237 Alter Eco', `${WP}Alter_Eco`),
  add('alter-eco', 'trek-one-capital', '#237 Alter Eco', `${WP}Alter_Eco`),
  add('dr-pepper', 'keurig-dr-pepper', '#239 Dr Pepper', `${WP}Dr_Pepper`),
  close('iga', 'iga', '#241 IGA extra', `${WP}IGA_(supermarkets)`),
  add('mio', 'kraft-heinz-2', '#243 MiO', `${WP}MiO`),
  add(
    'nakd',
    'lotus-bakeries',
    '#244 Nakd',
    'https://www.thegrocer.co.uk/mergers-and-acquisitions/lotus-bakeries-extends-ownership-of-natural-balance-foods-to-98/605282.article',
  ),
  close(
    'splenda',
    'tate-and-lyle',
    '#245 Splenda',
    'https://www.fooddive.com/news/heartland-to-acquire-splenda-from-jj-subsidiary/404617',
  ),
  add(
    'splenda',
    'heartland-food-products-group',
    '#245 Splenda',
    'https://www.fooddive.com/news/heartland-to-acquire-splenda-from-jj-subsidiary/404617',
  ),
  close('twigz-labs', 'twigz-labs', '#247 Twigz', 'https://madeinca.ca/?p=64337'),
  add('nerds', 'ferrara-candy-company', '#253 Nerds', `${WP}Nerds_(candy)`),
  add('the-laughing-cow', 'bel', '#255 The Laughing Cow', `${WP}The_Laughing_Cow`),
  // P4.47, approved by the owner 2026-12-09.
  close('indomie', 'wicaksana-overseas-international', 'P47-1 Indomie', `${WP}Indomie`),
  add('indomie', 'indofood-cbp', 'P47-1 Indomie', `${WP}Indomie`),
  close('celsius-network', 'celsius-network', 'P47-2 Celsius Network', `${WP}Celsius_Network`),
  // P4.43, approved by the owner 2026-12-08.
  activate('pom', 'P43-1 POM', `${WP}Canada_Bread`),
  dropAlias('simply', 'JoyTunes', 'P43-2 Simply', `${WP}Simply_Orange`),
  close('pom', 'pom', 'P43-1 POM', `${WP}Canada_Bread`),
  add('pom', 'bimbo-canada', 'P43-1 POM', `${WP}Canada_Bread`),
  close('simply', 'simply', 'P43-2 Simply', `${WP}Simply_Orange`),
  add('simply', 'the-coca-cola-company', 'P43-2 Simply', `${WP}Simply_Orange`),
  close(
    'ocean-prime',
    'ocean-prime',
    'P43-3 Ocean Prime',
    'https://panjiva.com/Oceanprime/1931516',
  ),
  closeParent('carambar-and-co', 'eurazeo', 'P43-4 Carambar & Co', `${WP}Carambar_%26_Co`),
  close(
    'halo-top-creamery',
    'halo-top-creamery',
    'P43-6 Halo Top',
    'https://www.ferrero.com/ie/en/news-stories/news/ferrero-group-to-acquire-wells-enterprises',
  ),
  add(
    'halo-top-creamery',
    'wells-enterprises',
    'P43-6 Halo Top',
    'https://www.ferrero.com/ie/en/news-stories/news/ferrero-group-to-acquire-wells-enterprises',
  ),
  // P7.15, approved by the owner 2026-12-21.
  ...repoint715('del-monte-foods', 'del-monte-foods', 'nortera', 'P715-1 Del Monte', NORTERA),
  ...repoint715(
    'old-dutch',
    'old-dutch',
    'old-dutch-foods',
    'P715-2 Old Dutch',
    `${WP}Old_Dutch_Foods`,
  ),
  {
    kind: 'setCountry',
    company: 'old-dutch-foods',
    country: 'US',
    citation: `${WP}Old_Dutch_Foods`,
    row: 'P715-2 Old Dutch',
  },
  ...repoint715('7-up', 'keurig-dr-pepper', 'pepsico-2', 'P715-3 7 Up', `${WP}7_Up`),
  ...repoint715(
    'popsicle',
    'unilever-2',
    'the-magnum-ice-cream-company',
    'P715-4 Popsicle',
    `${WP}The_Magnum_Ice_Cream_Company`,
  ),
  ...repoint715(
    'cornetto',
    'unilever-2',
    'the-magnum-ice-cream-company',
    'P715-4 Cornetto',
    `${WP}Cornetto_(frozen_dessert)`,
  ),
  closeParent('kibon', 'unilever-2', 'P715-5 Kibon', `${WP}Kibon`),
  closeParent('algida', 'unilever-2', 'P715-5 Algida', `${WP}The_Magnum_Ice_Cream_Company`),
  closeParent('tazo', 'unilever-2', 'P715-6 Tazo', `${WP}Tazo`),
  ...repoint715(
    'pg-tips',
    'unilever-2',
    'lipton-teas-and-infusions',
    'P715-6 PG Tips',
    `${WP}PG_Tips`,
  ),
  ...repoint715(
    'i-cant-believe-its-not-butter',
    'unilever-2',
    'flora-food-group',
    "P715-7 I Can't Believe It's Not Butter!",
    `${WP}I_Can%27t_Believe_It%27s_Not_Butter!`,
  ),
  closeParent('asda', 'walmart', 'P715-8 Asda', `${WP}Asda`),
  closeParent('arnotts-biscuits', 'campbells', "P715-9 Arnott's", `${WP}Arnott%27s_Group`),
  closeParent(
    'tropicana-products',
    'pepsico-2',
    'P715-10 Tropicana Products',
    `${WP}Tropicana_Brands_Group`,
  ),
  closeParent('sabra', 'strauss-group-ltd', 'P715-11 Sabra', `${WP}Sabra_(company)`),
  {
    kind: 'closeParent',
    child: 'sabra',
    parent: 'pepsico-2',
    relation: 'minority_stake',
    citation: `${WP}Sabra_(company)`,
    row: 'P715-11 Sabra',
  },
  closeParent(
    'urban-fare',
    'jim-pattison-group',
    'P715-12 Urban Fare',
    'https://pattisonfoodgroup.com/',
  ),
  country715('pepsico-2', 'US', 'PepsiCo'),
  country715('kraft-heinz-2', 'US', 'Kraft_Heinz'),
  country715('mccormick-and-company', 'US', 'McCormick_%26_Company'),
  country715('unilever-2', 'GB', 'Unilever'),
  country715('dare-foods', 'CA', 'Dare_Foods'),
  country715('ferrero-spa', 'IT', 'Ferrero'),
  country715('danone-es', 'FR', 'Danone'),
  field715('federated-co-operatives', 'website', 'https://www.fcl.crs', 'https://www.fcl.crs'),
  field715(
    'summerhill-market',
    'website',
    'https://www.summerhillmarket.com',
    'https://www.summerhillmarket.com',
  ),
  field715('costco', 'legal_name', 'Costco Wholesale Corporation', `${WP}Costco`),
  twin715('pepsico', 'pepsico-2', 'PepsiCo'),
  twin715('kraft-heinz', 'kraft-heinz-2', 'Kraft_Heinz'),
  twin715('unilever', 'unilever-2', 'Unilever'),
  twin715('danone', 'danone-es', 'Danone'),
  twin715('nestle', 'nestle-ch', 'Nestl%C3%A9'),
  twin715('general-mills', 'general-mills-us', 'General_Mills'),
  twin715('coca-cola', 'the-coca-cola-company', 'The_Coca-Cola_Company'),
  twin715('mars', 'mars-incorporated', 'Mars_Inc.'),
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
  freshmarket: ['the-fresh-market'],
  adonis: ['adonis-ship-2004'],
  nosh: ['nosh'],
  saveon: ['save-on'],
  igaextra: ['iga'],
  twigz: ['twigz-labs'],
  // P6.18 (D-158): Wikidata relabelled Kellanova's item "Kellogg's", and the name tie moved 270
  // Kellogg's products from `kelloggs` (the cereal brand) to it.
  kelloggs: ['kellanova'],
  // P4.41, approved by the owner 2026-12-08: long-tail Wikidata matches that are not food brands.
  hoya: ['hoya-corporation'],
  samyang: ['samyang-optics'],
  stash: ['stash-financial-inc'],
  celsius: ['celsius-network'],
  kettle: ['kettle-consulting'],
  tyson: ['tyson-hotel'],
  walkers: ['walker-scott'],
  bluewater: ['blue-water-shipping'],
  rubicon: ['rubicon-technologies'],
  celebrity: ['celebrity-cruises'],
  venetian: ['the-venetian'],
  mackays: ['m-and-co'],
  befresh: ['be-fresh-limited'],
  just: ['just-biotherapeutics-united-states'],
  roar: ['roarbank'],
  tutti: ['tutti-ch'],
  mox: ['mox-bank'],
  paradiseisland: ['paradise-island-adventure-golf'],
  revive: ['revive-beauty-salon-and-institute'],
  sartori: ['sartori-and-partners'],
  amora: ['amora-media-group'],
  folia: ['folia-fribourg-open-library-and-archive'],
  omni: ['omnitronics'],
  vibe: ['vibe-petroleum'],
  erawan: ['erawan-hotel'],
  alter: ['alter-motor-car-company'],
  aruna: ['aruna-talent'],
  basso: ['basso-bikes'],
  flavor: ['flavor-studio'],
  johnstones: ['johnstones-decorating-centre'],
  kaman: ['kaman-corporation'],
  mavis: ['mavis-tire'],
  mckesson: ['mckesson-corporation'],
  mindset: ['mindset-consulting'],
  monastery: ['the-monastery'],
  prism: ['prism-reports'],
  sikorsky: ['sikorsky-aircraft-corporation'],
  staples: ['staples-canada'],
  tafe: ['tafe-tractors'],
  taj: ['taj-hotels-resorts-and-palaces'],
  wiha: ['wiha-tools'],
  worthy: ['worthy-com'],
  martello: ['the-martello-public-house'],
  poppies: ['poppies-martinborough'],
  dillpickle: ['dill-pickle-food-co-op'],
  pumphouse: ['the-pumphouse-liverpool'],
  brewhouse: ['the-brewhouse'],
  doyon: ['doyon-limited'],
  dream: ['imo-7915096'],
  lilys: ['le-supermarche-de-lily'],
  bigdaddy: ['oyo-flagship-10424-hotel-bigg-daddy'],
  eatwell: ['spot-on-67767-eat-well'],
  inc: ['feno'],
  zerto: ['zerto'],
  bechtle: ['bechtle'],
  pa: ['pa'],
  pg: ['procter-and-gamble'],
  ans: ['applied-nano-surfaces-sweden'],
  kfi: ['kompetisi-futsal-indonesia'],
  nanak: ['nanak'],
  nabisco: ['nutter-butter'],
  bis: ['nutter-butter'],
};
