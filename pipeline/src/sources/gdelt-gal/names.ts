// What a headline can call each scored company, and when that is enough (P7.60). The Article List has no
// article text, so nothing but the headline and its one-sentence description can tell Metro the grocer from
// Metro Vancouver. A distinctive name counts on its own. An ordinary word, a place or a surname counts only
// with a word of the company's trade beside it, in the headline or the description.
//
// A grocer's store banners count as its news (D-208): the owner-approved `banners` rows the company or its
// approved subsidiaries operate. Product brands never do.
import type { ServiceClient } from '../../db/client.ts';
import { selectIn } from '../../db/query.ts';
import { type CompanyNames, headlineNames, searchKey, termsFor } from '../gdelt/terms.ts';
import type { OutletCountry } from './outlets.ts';

/** A chain of stores the company runs. */
export interface StoreBanner {
  name: string;
  /** Its spellings, the name included. */
  names: string[];
  /** Where its stores are (ISO). */
  country: string;
}

export interface FileCompany extends CompanyNames {
  id: string;
  slug: string;
  banners: StoreBanner[];
}

/**
 * One way to name a company in a headline. `with`: one of these must be there too. `not`: none of these may be
 * in the headline. `country`: in outlets from there only.
 */
export interface HeadlineName {
  name: string;
  with?: string[];
  not?: string[];
  country?: OutletCountry;
}

/** searchKey forms, English and French. A plural "s" is matched too. */
const GROCERY = [
  'grocer',
  'grocery',
  'groceries',
  'supermarket',
  'epicerie',
  'epicier',
  'supermarche',
];
const RECALL = ['recall', 'recalled', 'recalling'];
const EMPIRE = [
  'sobeys',
  'safeway',
  'freshco',
  'farm boy',
  'longos',
  'empire co',
  'empire company',
];
/** Named beside each other, they are the grocers: "Loblaw, Metro and Empire agree to a code of conduct". */
const RIVALS = [
  'loblaw',
  'loblaws',
  'sobeys',
  'no frills',
  'food basics',
  'freshco',
  'farm boy',
  'real canadian superstore',
];
const SWEETS = ['chocolate', 'candy', 'confectionery', 'cocoa', 'chocolat', 'snack', 'snacking'];
/** As RIVALS, for the food makers: "Nestlé, Danone, Mars and others sign landmark agreement". */
const MAKERS = ['danone', 'ferrero', 'hershey', 'kellanova', 'mondelez', 'nestle', 'unilever'];

const others = (own: string, ...names: string[]): string[] => names.filter((n) => n !== own);

const HERSHEY = [
  ...SWEETS,
  ...others('hershey', ...MAKERS),
  'hershey co',
  'hershey company',
  'hsy',
  'reeses',
];

/**
 * Names that mean something else on their own, with the words that tell the company or the banner apart. It
 * is longer than COMMON_NAMES: the search had already found the company's full name in the article.
 */
const NEEDS: Readonly<Record<string, readonly string[]>> = {
  // Companies.
  bimbo: [
    'bakery',
    'bakeries',
    'baked goods',
    'bread',
    'bimbo canada',
    'grupo bimbo',
    'pain',
    'boulangerie',
  ],
  campbell: ['soup', 'campbells company', 'goldfish', 'raos', 'v8'],
  campbells: ['soup', 'campbells company', 'goldfish', 'raos', 'v8'],
  dare: ['dare foods', 'cookie', 'cracker', 'biscuit'],
  empire: [...GROCERY, ...EMPIRE, ...RIVALS, 'canadian tire', 'dollarama', 'ventes alimentaires'],
  ferrero: [
    ...SWEETS,
    ...others('ferrero', ...MAKERS),
    'nutella',
    'kinder',
    'kellogg',
    'rocher',
    'ice cream',
    'factory',
  ],
  hershey: HERSHEY,
  hersheys: HERSHEY,
  'maple leaf': ['maple leaf foods', 'meat', 'pork', 'bacon', 'chicken', 'poultry'],
  mars: [
    ...SWEETS,
    ...MAKERS,
    'mars inc',
    'mars incorporated',
    'mars wrigley',
    'pet food',
    'petcare',
    'snickers',
    'retail',
  ],
  mccormick: ['spice', 'seasoning', 'mccormick co', 'mccormick company', 'mkc', 'unilever'],
  metro: [
    ...GROCERY,
    ...RIVALS,
    ...RECALL,
    'metro inc',
    'super c',
    'jean coutu',
    'walmart',
    'costco',
    'retailer',
    'distribution centre',
    'corporate responsibility',
  ],
  'old dutch': ['chips', 'snack', 'old dutch foods'],
  pattison: ['pattison food group', 'save on foods', ...GROCERY],
  'restaurant brands': [
    'restaurant brands international',
    'tim hortons',
    'burger king',
    'popeyes',
    'qsr',
  ],
  saputo: ['dairy', 'cheese', 'milk', 'saputo inc', 'laitier', 'lait', 'fromage'],
  summerhill: ['summerhill market', ...GROCERY],
  'whole foods': ['whole foods market', 'amazon', 'store', ...GROCERY],
  // Banners.
  adonis: ['marche adonis', ...GROCERY],
  dominion: [...GROCERY, ...RIVALS],
  'farm boy': [...GROCERY, ...others('farm boy', ...EMPIRE, ...RIVALS), 'store', ...RECALL],
  foodland: [...GROCERY, ...RIVALS, 'store'],
  'fresh co': [...GROCERY, 'sobeys'],
  iga: [...GROCERY, ...RIVALS, 'store', 'magasin', 'marchand', 'walmart'],
  'independent grocer': ['loblaw', 'loblaws', 'your independent grocer'],
  longos: [...GROCERY, ...RIVALS, 'store', 'market', ...RECALL],
  maxi: [...GROCERY, ...RIVALS, 'provigo', 'super c', 'magasin'],
  'no frills': [...GROCERY, ...others('no frills', ...RIVALS), 'store'],
  safeway: [...GROCERY, 'sobeys', 'store'],
  sdm: ['shoppers drug mart'],
  shoppers: ['shoppers drug mart', 'loblaw', 'pharmacy'],
  'super c': [...GROCERY, ...RIVALS, 'metro inc', 'maxi', 'magasin'],
  superstore: [...GROCERY, 'loblaw', 'loblaws', 'real canadian superstore'],
  't t': [...GROCERY, ...RECALL, 'loblaw', 'loblaws'],
  'wholesale club': ['loblaw', 'loblaws', 'real canadian'],
};

/** Longer names that hold one of these and are never it, trade word or not. */
const NOT_IN: Readonly<Record<string, readonly string[]>> = {
  metro: ['metro vancouver', 'metro morning'],
};

/**
 * Names that count in Canadian outlets only, even with their trade word: a US outlet's "groceries in metro
 * Atlanta" is a place and its "business empire" is anyone's. "Metro Inc." and "Empire Company" count anywhere.
 */
const CANADIAN_OUTLETS_ONLY: ReadonlySet<string> = new Set(['empire', 'metro']);

/**
 * Approved subsidiaries that run stores under their own name and aren't in the banner list (BANNERS.md,
 * "Left out on purpose"). The ownership link itself is always read from the database.
 */
const STORE_SUBSIDIARIES: ReadonlySet<string> = new Set([
  'atlantic-superstore',
  'les-marches-tradition',
  'rachelle-bery',
  'safeway',
  'sams-club',
  'urban-fare',
]);

/** The outlets' codes are FIPS, the companies' ISO. */
const OUTLETS_OF: Readonly<Record<string, OutletCountry>> = { CA: 'CA', US: 'US', GB: 'UK' };

/** Every way a headline can name the company, the surest first. */
export function namesFor(company: FileCompany): HeadlineName[] {
  const out = new Map<string, HeadlineName>();
  const add = (name: string, country?: OutletCountry) => {
    if (name === '' || out.has(name)) return;
    const words = NEEDS[name];
    const not = NOT_IN[name];
    const only = CANADIAN_OUTLETS_ONLY.has(name) ? 'CA' : country;
    out.set(name, {
      name,
      ...(words ? { with: [...words] } : {}),
      ...(not ? { not: [...not] } : {}),
      ...(only ? { country: only } : {}),
    });
  };
  for (const term of termsFor(company).terms) add(searchKey(term));
  for (const name of headlineNames(company)) add(name);
  // "Safeway" and "Foodland" are other companies' stores abroad, and a US outlet means those.
  for (const b of company.banners) {
    for (const name of b.names) add(searchKey(name), OUTLETS_OF[b.country]);
  }
  return [...out.values()];
}

const holds = (words: string, phrase: string): boolean =>
  words.includes(` ${phrase} `) || words.includes(` ${phrase}s `);

/** A text as `nameIn` reads it: made once, tried against every company. */
export const wordsOf = (text: string): string => ` ${searchKey(text)} `;

/** The name by which a headline names the company, or null. `weak`: it does, but without the trade word it needs. */
export function nameIn(
  headline: string,
  description: string,
  country: OutletCountry,
  names: readonly HeadlineName[],
): { name: string; weak: boolean } | null {
  let weak: string | null = null;
  for (const n of names) {
    if ((n.country && n.country !== country) || !holds(headline, n.name)) continue;
    if (n.not?.some((w) => holds(headline, w))) continue;
    if (!n.with || n.with.some((w) => holds(headline, w) || holds(description, w))) {
      return { name: n.name, weak: false };
    }
    weak ??= n.name;
  }
  return weak === null ? null : { name: weak, weak: true };
}

const CONTROLLED = ['subsidiary', 'majority_stake', 'division'];

/** Company id → the store banners it runs, itself or through approved subsidiaries. Every id gets an entry. */
export async function loadBanners(
  db: ServiceClient,
  companyIds: readonly string[],
): Promise<Map<string, StoreBanner[]>> {
  const out = new Map<string, StoreBanner[]>(companyIds.map((id) => [id, []]));
  /** Company id → the companies asked about that control it. */
  const ownersOf = new Map(companyIds.map((id) => [id, new Set([id])]));
  let level = [...ownersOf.keys()];
  while (level.length > 0) {
    const edges = await selectIn(
      db,
      'company_ownership',
      'id, parent_company_id, child_company_id',
      'parent_company_id',
      level,
      (q) => q.eq('review_status', 'approved').is('valid_to', null).in('relation', CONTROLLED),
    );
    const next = new Set<string>();
    for (const e of edges) {
      const child = e.child_company_id as string;
      const owners = ownersOf.get(child) ?? new Set<string>();
      const before = owners.size;
      for (const id of ownersOf.get(e.parent_company_id as string) ?? []) owners.add(id);
      ownersOf.set(child, owners);
      if (owners.size > before) next.add(child);
    }
    level = [...next];
  }
  const ids = [...ownersOf.keys()];
  const give = (companyId: string, banner: StoreBanner) => {
    for (const owner of ownersOf.get(companyId) ?? []) out.get(owner)?.push(banner);
  };
  const banners = await selectIn(
    db,
    'banners',
    'id, name, aliases, country, operator_company_id',
    'operator_company_id',
    ids,
  );
  for (const b of banners) {
    give(b.operator_company_id as string, {
      name: b.name as string,
      names: [...new Set([b.name as string, ...((b.aliases as string[] | null) ?? [])])],
      country: (b.country as string | null) ?? 'CA',
    });
  }
  const stores = await selectIn(
    db,
    'companies',
    'id, slug, name, country',
    'slug',
    [...STORE_SUBSIDIARIES],
    (q) => q.eq('status', 'active').eq('review_status', 'approved'),
  );
  for (const c of stores) {
    give(c.id as string, {
      name: c.name as string,
      names: [c.name as string],
      country: (c.country as string | null) ?? 'CA',
    });
  }
  for (const list of out.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}
