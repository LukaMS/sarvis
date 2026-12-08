// Receipt abbreviations (P4.18, D-109). Table-driven: grocers print item names cut to ~20
// characters (`BTRMLK`, `ZIGGY'S RST BF`), and the trigram search can't bridge that on its own.
//
// Hand-written from common Canadian receipt spellings and the owner's two receipts (P4.24,
// docs/catalog/gold/receipt_lines.csv). A token is expanded only when the whole token matches
// (case and punctuation ignored), never inside a word. Brand entries apply only to the first two
// tokens, where receipts print the brand: `NV` is Nature Valley there and nothing elsewhere.
// Ambiguous spellings are left out on purpose (WHT: white or wheat; FF: fat free or french
// fries; HM: ham or homestyle), and so are spellings that are also names (TOM, VAN, MAC,
// POT): a wrong expansion costs more than none.

export interface Abbreviation {
  /** Upper case, letters and digits only. */
  abbr: string;
  expansion: string;
  kind: 'word' | 'brand';
}

const WORDS: Record<string, string> = {
  // Dairy and eggs
  BTRMLK: 'buttermilk',
  BTRMILK: 'buttermilk',
  MLK: 'milk',
  BTR: 'butter',
  CRM: 'cream',
  CRMR: 'creamer',
  CHS: 'cheese',
  CHSE: 'cheese',
  CHED: 'cheddar',
  MOZZ: 'mozzarella',
  PARM: 'parmesan',
  YOG: 'yogurt',
  YGRT: 'yogurt',
  YGT: 'yogurt',
  YOGRT: 'yogurt',
  COTT: 'cottage',
  SR: 'sour',
  MARG: 'margarine',
  SKM: 'skim',
  GRK: 'greek',
  PLN: 'plain',
  // Meat and fish
  BF: 'beef',
  GRD: 'ground',
  GRND: 'ground',
  RST: 'roast',
  RSTD: 'roasted',
  CHKN: 'chicken',
  CKN: 'chicken',
  CHIX: 'chicken',
  BRST: 'breast',
  THGH: 'thigh',
  THGHS: 'thighs',
  BNLS: 'boneless',
  SKNLS: 'skinless',
  FLT: 'fillet',
  FLTS: 'fillets',
  SLMN: 'salmon',
  TRKY: 'turkey',
  TKY: 'turkey',
  PRK: 'pork',
  SSG: 'sausage',
  SAUS: 'sausage',
  SAUSG: 'sausage',
  BCN: 'bacon',
  STK: 'steak',
  SRLN: 'sirloin',
  TNDRLN: 'tenderloin',
  // Produce
  ORG: 'organic',
  ORGN: 'organic',
  ORGNC: 'organic',
  VEG: 'vegetable',
  VEGS: 'vegetables',
  POTS: 'potatoes',
  GRN: 'green',
  BNNA: 'banana',
  BNNAS: 'bananas',
  APPL: 'apple',
  APPLS: 'apples',
  ORNG: 'orange',
  ORNGS: 'oranges',
  LMN: 'lemon',
  LMNS: 'lemons',
  GRPFRT: 'grapefruit',
  STRW: 'strawberry',
  STRAWB: 'strawberries',
  BLUEB: 'blueberries',
  BLBRY: 'blueberry',
  RAS: 'raspberry',
  RASP: 'raspberry',
  CRNBRY: 'cranberry',
  LETT: 'lettuce',
  LTTCE: 'lettuce',
  ROM: 'romaine',
  SPIN: 'spinach',
  BROC: 'broccoli',
  CAUL: 'cauliflower',
  CUKE: 'cucumber',
  CUC: 'cucumber',
  MUSH: 'mushrooms',
  MSHRM: 'mushroom',
  MSHRMS: 'mushrooms',
  PPR: 'pepper',
  PPRS: 'peppers',
  GRLC: 'garlic',
  CRT: 'carrots',
  CRTS: 'carrots',
  CEL: 'celery',
  AVO: 'avocado',
  AVOS: 'avocados',
  FRT: 'fruit',
  // Bakery
  BRD: 'bread',
  WW: 'whole wheat',
  WHL: 'whole',
  BGL: 'bagel',
  BGLS: 'bagels',
  TORT: 'tortilla',
  TORTS: 'tortillas',
  WRP: 'wrap',
  WRPS: 'wraps',
  MUFF: 'muffin',
  MUFFS: 'muffins',
  CRSNT: 'croissant',
  // Pantry
  ALM: 'almond',
  ALMD: 'almond',
  HZL: 'hazelnut',
  HZLNT: 'hazelnut',
  PNT: 'peanut',
  PNUT: 'peanut',
  CSHW: 'cashew',
  CSHWS: 'cashews',
  PCN: 'pecan',
  WLNT: 'walnut',
  WLNTS: 'walnuts',
  PSTCH: 'pistachio',
  MXD: 'mixed',
  PRTN: 'protein',
  GRAN: 'granola',
  CHOC: 'chocolate',
  VNL: 'vanilla',
  HNY: 'honey',
  MPL: 'maple',
  SYRP: 'syrup',
  CRL: 'cereal',
  OATML: 'oatmeal',
  PNCK: 'pancake',
  WFL: 'waffle',
  WFLS: 'waffles',
  SPRD: 'spread',
  PSTA: 'pasta',
  SCE: 'sauce',
  SPAG: 'spaghetti',
  SPGH: 'spaghetti',
  RCE: 'rice',
  FLR: 'flour',
  SGR: 'sugar',
  BRWN: 'brown',
  OLV: 'olive',
  VIN: 'vinegar',
  MAYO: 'mayonnaise',
  KTCHP: 'ketchup',
  MSTRD: 'mustard',
  DRSG: 'dressing',
  DRSNG: 'dressing',
  SLD: 'salad',
  CKY: 'cookie',
  CKYS: 'cookies',
  CKIE: 'cookie',
  CKIES: 'cookies',
  CRKR: 'crackers',
  CRKRS: 'crackers',
  CHPS: 'chips',
  SNK: 'snack',
  SDWCH: 'sandwich',
  // Drinks
  JCE: 'juice',
  SPRKL: 'sparkling',
  WTR: 'water',
  BVG: 'beverage',
  DRNK: 'drink',
  CFE: 'coffee',
  DCF: 'decaf',
  // Descriptors
  FRZ: 'frozen',
  FRZN: 'frozen',
  SWT: 'sweet',
  UNSWT: 'unsweetened',
  UNSWTND: 'unsweetened',
  SLTD: 'salted',
  UNSLTD: 'unsalted',
  LT: 'light',
  NAT: 'natural',
  GF: 'gluten free',
  LG: 'large',
  LRG: 'large',
  XL: 'extra large',
  MED: 'medium',
};

const BRANDS: Record<string, string> = {
  PC: "president's choice",
  NN: 'no name',
  CLSO: 'classico',
  STBU: 'starbucks',
  SBUX: 'starbucks',
  NV: 'nature valley',
  KRFT: 'kraft',
  HNZ: 'heinz',
  KLGS: "kellogg's",
  QKR: 'quaker',
  CMPBL: "campbell's",
  IRR: 'irresistibles',
  COMPL: 'compliments',
  GV: 'great value',
  KS: 'kirkland signature',
};

export const RECEIPT_ABBREVIATIONS: readonly Abbreviation[] = [
  ...Object.entries(WORDS).map(([abbr, expansion]) => ({ abbr, expansion, kind: 'word' as const })),
  ...Object.entries(BRANDS).map(([abbr, expansion]) => ({
    abbr,
    expansion,
    kind: 'brand' as const,
  })),
];

/**
 * Tokens printed after the item name for tax and points flags (Loblaw banners print `MRJ`,
 * `HMRJ`, `RQ`). Dropped only from the end of a line.
 */
export const RECEIPT_FLAG_TOKENS: ReadonlySet<string> = new Set([
  'MRJ',
  'HMRJ',
  'HRJ',
  'MR',
  'RJ',
  'RQ',
  'HQ',
  'GP',
  'GPQ',
  'H',
  'J',
]);

const BY_ABBR = new Map(RECEIPT_ABBREVIATIONS.map((a) => [a.abbr, a]));

/** Upper case, letters and digits only: the form abbreviations are looked up by. */
export function abbreviationKey(token: string): string {
  return token
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export interface Expansion {
  from: string;
  to: string;
}

/**
 * Expand receipt abbreviations token by token. Brand entries only apply at token 0 or 1.
 * Returns the tokens (expanded where an entry matched) and the expansions made.
 */
export function expandAbbreviations(tokens: readonly string[]): {
  tokens: string[];
  expansions: Expansion[];
} {
  const out: string[] = [];
  const expansions: Expansion[] = [];
  tokens.forEach((token, i) => {
    const entry = BY_ABBR.get(abbreviationKey(token));
    if (entry && (entry.kind === 'word' || i < 2)) {
      out.push(entry.expansion);
      expansions.push({ from: token, to: entry.expansion });
    } else {
      out.push(token);
    }
  });
  return { tokens: out, expansions };
}
