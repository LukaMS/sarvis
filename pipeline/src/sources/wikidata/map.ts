// Wikidata ownership (SOURCES.md S17, PLAN P3.12, D-065): OFF brand strings → matched items →
// brand, company and ownership-edge records. Pure functions over stored envelopes, so a run can be
// re-parsed from Storage.
//
// A stored response is an envelope: the step that asked (which labels, or which items with which
// roles, and which children's statements to read) plus the SPARQL JSON. The step's roles come from
// earlier responses, so the envelope carries them; parse never needs live state.
import { type RecordInputOf, cleanText, slugify } from '@sarvis/core';

import { NAME_LANGS, type SparqlRow, dateOf, qidOf, rankOf, sparqlRows } from './sparql.ts';

export const WD_KEY = 'wikidata';
export const WD_JOB = 'wikidata-ownership';
export const WD_VERSION = '1.9.0';
export const WD_METHOD_VERSION = `${WD_KEY}@${WD_VERSION}`;
/** Labels per match query and items per entities query (PLAN P3.12: ≤ 50). */
export const MAX_LABELS = 50;
export const MAX_ITEMS = 50;
/** Classes per classes query. */
export const MAX_CLASSES = 200;
/** Owner hops walked above a matched item. */
export const MAX_HOPS = 5;

export const entityUrl = (qid: string) => `https://www.wikidata.org/wiki/${qid}`;

export interface BrandString {
  brand: string;
  products: number;
}

/** Placeholder values OFF users type into `brands`; never sent to Wikidata. */
const PLACEHOLDER =
  /^(null|none|n\/?a|unknown|inconnu|inconnue|sans marque|no brand|aucune|generic|générique|-+|\.+|\?+)$/i;

/** Brand strings worth a query: not a placeholder, has a letter, fits a label. */
export function usableBrand(brand: string): boolean {
  const b = brand.trim();
  return b.length > 0 && b.length <= 200 && /\p{L}/u.test(b) && !PLACEHOLDER.test(b);
}

/**
 * The spellings tried for one brand string: as typed, with curly apostrophes straightened, and
 * title-cased when a word starts lower-case ("Club house" → "Club House"). Labels are matched
 * exactly, so these are the cheap variants that rescue common typing differences.
 */
export function labelVariants(brand: string): string[] {
  const base = brand.trim().replace(/\s+/g, ' ');
  const straight = base.replace(/[‘’ʼ]/g, "'");
  const out = [base, straight];
  if (/(^|\s)\p{Ll}/u.test(straight)) {
    out.push(
      straight.replace(/(^|\s)(\p{Ll})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase()),
    );
  }
  return [...new Set(out)];
}

// ---------------------------------------------------------------------------------------------
// Matching

export interface Candidate {
  qid: string;
  countries: string[];
  brand: boolean;
  business: boolean;
  /** In an EXCLUDED_CLASSES class: never picked, but still counts against the `single` tier. */
  excluded: boolean;
  /** Has a TRADE_INDUSTRIES industry (P452). */
  trade: boolean;
  /** In a GROCERY_BRAND_CLASSES class (P31/P279*): food, drink, private label … brand. */
  grocery: boolean;
  /** Has a RETAIL_INDUSTRIES industry (P452): retail, retail chain, big-box store, e-commerce. */
  retail: boolean;
  /** In a GROCERY_STORE_CLASSES class (P31/P279*): supermarket, grocery or convenience chain … */
  store: boolean;
  /** In a GOODS_CLASSES class or with a GOODS_INDUSTRIES industry: long-tail evidence (D-158). */
  goods: boolean;
}

export type MatchTier = 'single' | 'CA' | 'brand-class' | 'US';

export interface MatchDecision {
  brand: string;
  /** `dropped`: picked, but the string is in the long tail and fails D-158 (`dropLongTail`). */
  status: 'matched' | 'ambiguous' | 'unmatched' | 'dropped';
  candidates: number;
  qid?: string;
  /** `company`: a business-class item, which becomes a company and its own brand. */
  role?: 'brand' | 'company';
  tier?: MatchTier;
  /** The pick's countries (ISO codes), for the foreign-candidate hold. */
  countries?: string[];
  /** Why the pick's ownership edges stay pending (D-066, P4.26), set by `holdForeign`. */
  hold?: string;
  /** The pick has grocery, food or consumer-goods evidence (`grocer` or `goods`). */
  evidence?: boolean;
  /** Why a long-tail pick was dropped (D-158), set by `dropLongTail`. */
  drop?: 'few-products' | 'no-evidence';
}

/** A lone foreign candidate on this many products or more is held for review (D-080, P4.26). */
export const HOLD_MIN_PRODUCTS = 20;

/**
 * The `single` tier takes the only candidate whatever its country, which was right for the long
 * tail but not for the big strings: IGA → Metcash (AU), Leclerc → E.Leclerc (FR). On a string
 * with HOLD_MIN_PRODUCTS products or more, a lone candidate whose country is set and neither CA
 * nor US keeps its records but its ownership edges stay pending, with one review note. Returns
 * the decision with `hold` set, or unchanged.
 */
export function holdForeign(d: MatchDecision, products: number): MatchDecision {
  const countries = d.countries ?? [];
  const foreign = countries.length > 0 && !countries.includes('CA') && !countries.includes('US');
  if (d.status !== 'matched' || d.tier !== 'single' || !foreign) return d;
  if (products < HOLD_MIN_PRODUCTS) return d;
  return {
    ...d,
    hold:
      `Wikidata's only candidate for "${d.brand}" (${d.qid}, ${countries.join('/')}) is outside ` +
      `Canada and the US, and the string is on ${products} products. Check it is the same company.`,
  };
}

/** Below this many products a brand string is long tail: never audited (D-080, D-158). */
export const LONG_TAIL_PRODUCTS = HOLD_MIN_PRODUCTS;
/** A pick needs a brand string on at least this many products (D-158). */
export const MIN_MATCH_PRODUCTS = 3;

/**
 * The long-tail rule (D-158, P6.18). The first unattended full run took unrelated items for
 * small OFF strings (GV → Google Ventures, Voisin → an aircraft maker, Nuts → Nestlé's bar on
 * a product that isn't one), and D-054 approved them. A pick on a string with fewer than
 * MIN_MATCH_PRODUCTS products is dropped, whatever its tier (the owner's rule names the `single`
 * tier; Nuts and Mirage came through the brand-class tier). Below LONG_TAIL_PRODUCTS products, a
 * `single` pick also needs a grocery, food or consumer-goods class or industry; the other tiers
 * already need grocery evidence. Strings on LONG_TAIL_PRODUCTS or more were audited (P4.27) and
 * keep the foreign-candidate hold instead. Returns the decision with `status: 'dropped'`, or
 * unchanged.
 */
export function dropLongTail(d: MatchDecision, products: number): MatchDecision {
  if (d.status !== 'matched' || products >= LONG_TAIL_PRODUCTS) return d;
  if (products < MIN_MATCH_PRODUCTS) return { ...d, status: 'dropped', drop: 'few-products' };
  if (d.tier === 'single' && !d.evidence) return { ...d, status: 'dropped', drop: 'no-evidence' };
  return d;
}

/**
 * No country, or Canada or the US among them. A country without an ISO code (Q55 Netherlands)
 * counts as a country that isn't North American.
 */
const northAmerican = (c: Candidate) =>
  c.countries.length === 0 || c.countries.includes('CA') || c.countries.includes('US');
/**
 * Grocery evidence: a grocery brand class, a grocery trade, or bare retail on a grocery store
 * chain. Brand-class alone isn't enough, since Wikidata files gas station chains, department
 * stores and shoes under brand (P3.12b), and nor is bare retail, which clothing and electronics
 * retailers have too (P3.12c).
 */
const grocer = (c: Candidate) => c.grocery || c.trade || (c.retail && c.store);
/** A country alone isn't evidence: the item must also show grocery evidence. */
const tradesHere = (c: Candidate, country: string) => c.countries.includes(country) && grocer(c);

/**
 * The item for one brand string, or none (D-065, D-066). Exact label matches are often several
 * items ("Metro" has 19), so the pick is by tiers, and a tier only decides when exactly one
 * candidate is in it: the only candidate (excluded classes count here, so a French commune keeps
 * a French chain from winning by default); else the only Canadian one; else the only North
 * American brand-class one; else the only US one. Every tier after `single` needs grocery
 * evidence (see `grocer`), so a brand the brand-class tier rejects
 * can't come back through the US tier. Excluded-class items are never picked. Anything else is
 * ambiguous and skipped (the P4 resolver can try later).
 */
export function pickCandidate(candidates: readonly Candidate[]): {
  pick: Candidate | null;
  tier?: MatchTier;
} {
  const eligible = candidates.filter((c) => !c.excluded);
  if (eligible.length === 0) return { pick: null };
  if (candidates.length === 1) return { pick: eligible[0] as Candidate, tier: 'single' };
  const tiers: [MatchTier, (c: Candidate) => boolean][] = [
    ['CA', (c) => tradesHere(c, 'CA')],
    ['brand-class', (c) => c.brand && northAmerican(c) && grocer(c)],
    ['US', (c) => tradesHere(c, 'US')],
  ];
  for (const [tier, test] of tiers) {
    const hits = eligible.filter(test);
    if (hits.length === 1) return { pick: hits[0] as Candidate, tier };
    if (hits.length > 1) return { pick: null };
  }
  return { pick: null };
}

/**
 * Brand strings of ≤ 2 letters ("PC", "D") match labels only: as aliases they're initialisms of
 * too many things (D-066).
 */
export const isShortBrand = (brand: string) => (brand.match(/\p{L}/gu) ?? []).length <= 2;

/**
 * Whether a P31 class is excluded, a grocery brand class, a grocery store class or a food or
 * consumer-goods class, and whether a P452 industry is a grocery trade, bare retail or consumer
 * goods (D-066, D-158).
 */
export interface ClassFlags {
  excluded: boolean;
  trade: boolean;
  grocery: boolean;
  retail: boolean;
  store: boolean;
  /** A food or consumer-goods class (GOODS_CLASSES, D-158). */
  goods: boolean;
  /** A consumer-goods industry (GOODS_INDUSTRIES, D-158). */
  consumer: boolean;
}
const FLAGS = ['excluded', 'trade', 'grocery', 'retail', 'store', 'goods', 'consumer'] as const;
/** All flags false: a class the classes query hasn't flagged. */
export const noFlags = (): ClassFlags => ({
  excluded: false,
  trade: false,
  grocery: false,
  retail: false,
  store: false,
  goods: false,
  consumer: false,
});
export type ClassTable = Record<string, ClassFlags>;

/** The P31 classes and P452 industries of a match result's candidates, sorted. */
export function candidateClasses(result: unknown): string[] {
  const out = new Set<string>();
  for (const row of sparqlRows(result)) {
    for (const t of [row.p31, row.ind]) {
      const q = qidOf(t);
      if (q) out.add(q);
    }
  }
  return [...out].sort((a, b) => qidNumber(a) - qidNumber(b));
}

/** Flags for these QIDs from a classes-query result (one row per class and flag that holds). */
export function classFlagsOf(result: unknown, qids: readonly string[]): ClassTable {
  const out: ClassTable = Object.fromEntries(qids.map((q) => [q, noFlags()]));
  for (const row of sparqlRows(result)) {
    const f = out[qidOf(row.c) ?? ''];
    const flag = row.flag?.value;
    const known = FLAGS.find((k) => k === flag);
    if (f && known) f[known] = true;
  }
  return out;
}

/**
 * Candidates per brand string from a match result, then one decision per brand string. `classes`
 * holds the flags of the candidates' classes and industries; one that's missing counts as neither.
 */
export function decideMatches(
  brands: readonly string[],
  result: unknown,
  classes: ClassTable = {},
): MatchDecision[] {
  const byLabel = new Map<string, string[]>();
  for (const b of brands) {
    for (const v of labelVariants(b)) byLabel.set(v, [...(byLabel.get(v) ?? []), b]);
  }
  const found = new Map<string, Map<string, Candidate>>();
  for (const row of sparqlRows(result)) {
    const qid = qidOf(row.item);
    const label = row.label?.value;
    if (!qid || !label) continue;
    const byAlias = row.how?.value === 'alias';
    const p31 = qidOf(row.p31);
    const ind = qidOf(row.ind);
    for (const b of byLabel.get(label) ?? []) {
      if (byAlias && isShortBrand(b)) continue;
      const per = found.get(b) ?? new Map<string, Candidate>();
      found.set(b, per);
      const c = per.get(qid) ?? {
        qid,
        countries: [],
        brand: row.brand?.value === 'true',
        business: row.business?.value === 'true',
        excluded: false,
        trade: false,
        grocery: false,
        retail: false,
        store: false,
        goods: false,
      };
      const cc = row.cc?.value;
      if (cc && !c.countries.includes(cc)) c.countries.push(cc);
      if (p31 && classes[p31]?.excluded) c.excluded = true;
      if (p31 && classes[p31]?.grocery) c.grocery = true;
      if (p31 && classes[p31]?.store) c.store = true;
      if (ind && classes[ind]?.retail) c.retail = true;
      if (ind && classes[ind]?.trade) c.trade = true;
      if ((p31 && classes[p31]?.goods) || (ind && classes[ind]?.consumer)) c.goods = true;
      per.set(qid, c);
    }
  }
  return brands.map((brand): MatchDecision => {
    const candidates = [...(found.get(brand)?.values() ?? [])].sort(
      (a, b) => qidNumber(a.qid) - qidNumber(b.qid),
    );
    // Only excluded-class items (a town, a school): nothing named this is a brand or business.
    if (candidates.every((c) => c.excluded)) {
      return { brand, status: 'unmatched', candidates: candidates.length };
    }
    const { pick, tier } = pickCandidate(candidates);
    if (!pick) return { brand, status: 'ambiguous', candidates: candidates.length };
    return {
      brand,
      status: 'matched',
      candidates: candidates.length,
      qid: pick.qid,
      role: pick.business ? 'company' : 'brand',
      tier,
      countries: pick.countries,
      evidence: grocer(pick) || pick.goods,
    };
  });
}

const qidNumber = (qid: string) => Number(qid.slice(1));

// ---------------------------------------------------------------------------------------------
// Steps and envelopes

/** An item in an entities step, with the records it should produce. */
export interface ItemSpec {
  qid: string;
  /** Write a brand record. */
  brand: boolean;
  /** Write a company record. */
  company: boolean;
  /** A business-class match: also its own brand, linked by an `owner` edge to itself. */
  self: boolean;
  /** Walk its owners (its statements become the next hop). */
  expand: boolean;
  /** Its ownership edges stay pending, queued once with this note (P4.26, `holdForeign`). */
  hold?: string;
}

/** A child whose statements pointing at this step's items become edges. */
export interface ChildSpec {
  qid: string;
  as: 'brand' | 'company';
  /**
   * The child's one current owner under D-054, as an `ownerKey`, or null when its current owner
   * statements tie (or it has none). Computed from the child's own statements, which only its
   * own response has, so the parent's envelope carries it. Absent in envelopes before 1.4.0:
   * then every current owner edge is held.
   */
  pick?: string | null;
  /** Hold every owner edge of this child, with this review note (P4.26). */
  hold?: string;
  /** The child's self edge already carries the note. */
  quiet?: boolean;
}

export type WdStep =
  | { kind: 'match'; index: number }
  | { kind: 'entities'; hop: number; items: ItemSpec[]; children: ChildSpec[] };

export type Envelope =
  | {
      kind: 'match';
      brands: string[];
      query: string;
      result: unknown;
      /** Classes queries for the classes this run hadn't seen yet (none once they're all known). */
      classQueries: string[];
      classResults: unknown[];
      /** Flags for every class and industry this batch's decisions used (looked up or cached). */
      classes: ClassTable;
    }
  | {
      kind: 'entities';
      hop: number;
      items: ItemSpec[];
      children: ChildSpec[];
      query: string;
      result: unknown;
    };

// ---------------------------------------------------------------------------------------------
// Entity facts

export interface Statement {
  prop: 'P127' | 'P749';
  /** The owner for an item's own statement; the child for an inbound one. */
  other: string;
  rank: 'preferred' | 'normal';
  start: string | null;
  end: string | null;
  /**
   * A P582 of "unknown value" (WDQS gives a `.well-known/genid` IRI, not a date): the ownership
   * ended, we don't know when (P5B.12). Not a current owner; its edge is held with a note.
   */
  endUnknown?: true;
  /** P1107 proportion as a percentage. */
  sharePct: number | null;
}

export interface Facts {
  labels: Map<string, string>;
  aliases: Set<string>;
  p31: Set<string>;
  countries: Set<string>;
  websites: Set<string>;
  enwiki: string | null;
  ciks: Set<string>;
  openCorporates: Set<string>;
  dissolved: boolean;
  owners: Statement[];
  inbound: Statement[];
}

const emptyFacts = (): Facts => ({
  labels: new Map(),
  aliases: new Set(),
  p31: new Set(),
  countries: new Set(),
  websites: new Set(),
  enwiki: null,
  ciks: new Set(),
  openCorporates: new Set(),
  dissolved: false,
  owners: [],
  inbound: [],
});

/** P1107 is a proportion (0.25); a few editors enter a percentage (25). */
export function sharePctOf(value: string | undefined): number | null {
  const n = Number(value);
  if (value === undefined || !Number.isFinite(n) || n <= 0) return null;
  const pct = n <= 1 ? n * 100 : n;
  return pct > 100 ? null : Math.round(pct * 100) / 100;
}

function statementOf(row: SparqlRow, prop: 'P127' | 'P749', other: string): Statement | null {
  const rank = rankOf(row.rank);
  if (!rank) return null;
  const endUnknown = row.end !== undefined && row.end.type !== 'literal';
  return {
    prop,
    other,
    rank,
    start: dateOf(row.start),
    end: dateOf(row.end),
    ...(endUnknown ? { endUnknown: true as const } : {}),
    sharePct: sharePctOf(row.share?.value),
  };
}

/** Folds a statement's rows (one per qualifier value) into one: earliest start, latest end. */
function foldStatement(into: Map<string, Statement>, id: string, s: Statement): void {
  const prev = into.get(id);
  if (!prev) {
    into.set(id, s);
    return;
  }
  if (s.start && (!prev.start || s.start < prev.start)) prev.start = s.start;
  if (s.end && (!prev.end || s.end > prev.end)) prev.end = s.end;
  if (s.endUnknown) prev.endUnknown = true;
  prev.sharePct ??= s.sharePct;
}

export function factsOf(result: unknown): Map<string, Facts> {
  const facts = new Map<string, Facts>();
  const owners = new Map<string, Map<string, Statement>>();
  const inbound = new Map<string, Map<string, Statement>>();
  for (const row of sparqlRows(result)) {
    const qid = qidOf(row.item);
    const p = row.p?.value;
    const v = row.v;
    if (!qid || !p || !v) continue;
    const f = facts.get(qid) ?? emptyFacts();
    facts.set(qid, f);
    switch (p) {
      case 'label': {
        const lang = v['xml:lang'];
        if (lang && !f.labels.has(lang)) f.labels.set(lang, v.value);
        break;
      }
      case 'alias':
        f.aliases.add(v.value);
        break;
      case 'P31': {
        const c = qidOf(v);
        if (c) f.p31.add(c);
        break;
      }
      case 'country':
        if (/^[A-Z]{2}$/.test(v.value)) f.countries.add(v.value);
        break;
      case 'website':
        f.websites.add(v.value);
        break;
      case 'enwiki':
        f.enwiki ??= v.value;
        break;
      case 'P5531':
        f.ciks.add(v.value);
        break;
      case 'P1320':
        f.openCorporates.add(v.value);
        break;
      case 'P576':
        f.dissolved = true;
        break;
      case 'P127':
      case 'P749':
      case 'inP127':
      case 'inP749': {
        const other = qidOf(v);
        const id = row.st?.value;
        const inward = p.startsWith('in');
        const prop = (inward ? p.slice(2) : p) as 'P127' | 'P749';
        const s = other && id ? statementOf(row, prop, other) : null;
        if (!s || !id) break;
        const bucket = inward ? inbound : owners;
        const per = bucket.get(qid) ?? new Map<string, Statement>();
        bucket.set(qid, per);
        foldStatement(per, id, s);
        break;
      }
    }
  }
  const byStatement = (a: Statement, b: Statement) =>
    a.other.localeCompare(b.other) ||
    a.prop.localeCompare(b.prop) ||
    (a.start ?? '').localeCompare(b.start ?? '');
  for (const [qid, f] of facts) {
    f.owners = [...(owners.get(qid)?.values() ?? [])].sort(byStatement);
    f.inbound = [...(inbound.get(qid)?.values() ?? [])].sort(byStatement);
  }
  return facts;
}

/** The item's name: its label in the first NAME_LANGS language that has one. */
export function nameOf(f: Facts): string | null {
  for (const lang of NAME_LANGS) {
    const v = cleanText(f.labels.get(lang));
    if (v) return v.slice(0, 200);
  }
  return null;
}

/** A slug from the name, or from the QID when the name has no Latin letters or digits. */
export const slugOf = (name: string, qid: string) => slugify(name) || qid.toLowerCase();

function aliasesOf(f: Facts, name: string): string[] {
  const seen = new Set([name.toLowerCase()]);
  const out: string[] = [];
  for (const a of [...f.aliases].sort()) {
    const v = cleanText(a);
    if (!v || v.length > 200 || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
  }
  return out.slice(0, 20);
}

/** One value or none: a company listed in two countries gets no country rather than a guess. */
const only = (values: Set<string>) => (values.size === 1 ? [...values][0] : null);

/** The shortest http(s) website, so `https://x.com/` beats `https://x.com/en/home`. */
function websiteOf(f: Facts): string | null {
  const ok = [...f.websites].filter((w) => /^https?:\/\/[^\s]+$/.test(w));
  ok.sort((a, b) => a.length - b.length || a.localeCompare(b));
  return ok[0] ?? null;
}

/**
 * P31 classes that set `companies.kind`: human, family, royal family, cooperative, nonprofit
 * and foundation (Olvi and Carlsberg came in as companies), government bodies. A family is an individual (P4.33, D-097): the top-parent walk stops there.
 */
const KIND_BY_CLASS: [string, 'individual' | 'cooperative' | 'nonprofit' | 'government'][] = [
  ['Q5', 'individual'],
  ['Q8436', 'individual'],
  ['Q2006518', 'individual'],
  ['Q4539', 'cooperative'],
  ['Q163740', 'nonprofit'],
  ['Q157031', 'nonprofit'],
  ['Q327333', 'government'],
  ['Q2659904', 'government'],
];

export function kindOf(
  f: Facts,
): 'company' | 'individual' | 'cooperative' | 'nonprofit' | 'government' {
  for (const [cls, kind] of KIND_BY_CLASS) if (f.p31.has(cls)) return kind;
  return 'company';
}

/** Company → parent relation from the statement's share (DATA_MODEL §3.2 relations). */
export function companyRelation(s: Statement): 'subsidiary' | 'majority_stake' | 'minority_stake' {
  if (s.sharePct === null || s.sharePct >= 100) return 'subsidiary';
  return s.sharePct > 50 ? 'majority_stake' : 'minority_stake';
}

/**
 * Whether the statement is a current owner under the one-owner index: no end date (known or
 * unknown), and for a company a controlling relation (a minority stake isn't an owner).
 */
export function currentOwner(s: Statement, childAs: 'brand' | 'company'): boolean {
  return (
    !s.end && !s.endUnknown && (childAs === 'brand' || companyRelation(s) !== 'minority_stake')
  );
}

/** An ended statement with no date to write: its edge is held, with this note (P5B.12). */
export const endUnknownNote = (child: string, owner: string) =>
  `Wikidata says ${owner}'s ownership of ${child} ended, but the end date is "unknown value". ` +
  'End the edge with a date if you can find one, or reject it.';

/**
 * The edge an owner statement becomes, as the pick names it: owner, relation and start. The
 * owner is `s.other` in the child's own statements, and the parent item in an inbound one.
 */
export function ownerKey(owner: string, s: Statement, childAs: 'brand' | 'company'): string {
  const relation = childAs === 'brand' ? 'owner' : companyRelation(s);
  return `${owner}:${relation}@${s.start ?? ''}`;
}

const rankOrder = (s: Statement) => (s.rank === 'preferred' ? 1 : 0);

/**
 * D-054's one current owner: among the child's current owner statements, the preferred rank,
 * then the latest P580 start (a statement without one starts earliest). Statements that make the
 * same edge (P127 and P749 to one owner with one start) count once. Still a tie, or no current
 * owner: null, and every current owner edge stays `pending`.
 */
export function pickOwner(
  child: string,
  statements: readonly Statement[],
  childAs: 'brand' | 'company',
): string | null {
  const current = statements.filter((s) => s.other !== child && currentOwner(s, childAs));
  if (current.length === 0) return null;
  const better = (a: Statement, b: Statement) =>
    rankOrder(a) - rankOrder(b) || (a.start ?? '').localeCompare(b.start ?? '');
  const best = current.reduce((a, b) => (better(b, a) > 0 ? b : a));
  const top = new Set(
    current.filter((s) => better(s, best) === 0).map((s) => ownerKey(s.other, s, childAs)),
  );
  return top.size === 1 ? ([...top][0] as string) : null;
}

/** Whether the walk goes on above this statement: a current, controlling owner. */
export const walksUp = currentOwner;

// ---------------------------------------------------------------------------------------------
// Records

type Prov = {
  source_key: string;
  fetched_at: string;
  method: 'api';
  method_version: string;
};

export interface EntityRecords {
  companies: RecordInputOf<'company'>[];
  brands: RecordInputOf<'brand'>[];
  brandEdges: RecordInputOf<'brand_ownership'>[];
  companyEdges: RecordInputOf<'company_ownership'>[];
  /** Items with no label in any NAME_LANGS language: not written. */
  unnamed: string[];
}

export function recordsOf(
  env: Extract<Envelope, { kind: 'entities' }>,
  fetchedAt: string,
): EntityRecords {
  const facts = factsOf(env.result);
  const prov: Prov = {
    source_key: WD_KEY,
    fetched_at: fetchedAt,
    method: 'api',
    method_version: WD_METHOD_VERSION,
  };
  const out: EntityRecords = {
    companies: [],
    brands: [],
    brandEdges: [],
    companyEdges: [],
    unnamed: [],
  };
  const childOf = new Map(env.children.map((c) => [c.qid, c]));
  const brandEdgeKeys = new Set<string>();
  const companyEdgeKeys = new Set<string>();
  const noted = new Set<string>();

  for (const item of env.items) {
    const f = facts.get(item.qid);
    const name = f ? nameOf(f) : null;
    if (!f || !name) {
      out.unnamed.push(item.qid);
      continue;
    }
    const common = {
      slug: slugOf(name, item.qid),
      name,
      aliases: aliasesOf(f, name),
      wikidata_qid: item.qid,
      website: websiteOf(f),
      status: f.dissolved ? ('defunct' as const) : ('active' as const),
      source_url: entityUrl(item.qid),
      ...prov,
    };
    if (item.company) {
      const cik = only(f.ciks);
      const oc = only(f.openCorporates);
      out.companies.push({
        ...common,
        kind: kindOf(f),
        country: only(f.countries),
        wikipedia_title: cleanText(f.enwiki),
        sec_cik: cik && /^\d{1,10}$/.test(cik) ? cik.padStart(10, '0') : null,
        opencorporates_id: oc,
      });
    }
    if (item.brand) out.brands.push(common);
    if (item.self) {
      brandEdgeKeys.add(`${item.qid}>${item.qid}@`);
      out.brandEdges.push({
        brand_qid: item.qid,
        company_qid: item.qid,
        relation: 'owner',
        ...(item.hold ? { auto_hold: true as const, review_reason: item.hold } : {}),
        source_url: entityUrl(item.qid),
        ...prov,
      });
    }

    // Statements of this step's children that name this item as owner or parent. Preferred
    // statements first, so a duplicate (same endpoints, relation and start) keeps the preferred one.
    const inbound = [...f.inbound].sort(
      (a, b) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred'),
    );
    for (const s of inbound) {
      const child = childOf.get(s.other);
      if (!child) continue;
      const as = child.as;
      const dates = { valid_from: s.start, valid_to: s.end };
      // D-054: a current owner that isn't the child's pick stays pending; history is approved.
      const held = child.hold !== undefined || child.pick !== ownerKey(item.qid, s, as);
      // An end of unknown date (P5B.12) has nothing to write in valid_to: held, with its own note.
      const endless = s.endUnknown === true && !s.end;
      const hold = (currentOwner(s, as) && held) || endless ? { auto_hold: true as const } : {};
      // One note per held child: the edge that would have been its pick, else the first.
      const note = endless
        ? { review_reason: endUnknownNote(s.other, item.qid) }
        : child.hold !== undefined && !child.quiet && !noted.has(child.qid) && currentOwner(s, as)
          ? { review_reason: child.hold }
          : {};
      if ('review_reason' in note) noted.add(child.qid);
      const url = `${entityUrl(s.other)}#${s.prop}`;
      if (as === 'brand') {
        const key = `${s.other}>${item.qid}@${s.start ?? ''}`;
        if (brandEdgeKeys.has(key)) continue;
        brandEdgeKeys.add(key);
        out.brandEdges.push({
          brand_qid: s.other,
          company_qid: item.qid,
          relation: 'owner',
          ...dates,
          ...hold,
          ...note,
          source_url: url,
          ...prov,
        });
      } else {
        if (s.other === item.qid) continue;
        const relation = companyRelation(s);
        const key = `${item.qid}>${s.other}:${relation}@${s.start ?? ''}`;
        if (companyEdgeKeys.has(key)) continue;
        companyEdgeKeys.add(key);
        out.companyEdges.push({
          parent_company_qid: item.qid,
          child_company_qid: s.other,
          relation,
          share_pct: s.sharePct,
          ...dates,
          ...hold,
          ...note,
          source_url: url,
          ...prov,
        });
      }
    }
  }
  return out;
}

/**
 * The next hop from an entities response: each expanding item's owners, as company items, with
 * the item as a child whose statements they'll read. `expanded` holds the items already walked
 * this run; it's updated here, so an owner reached twice (or a cycle) is walked once.
 */
export function nextHop(
  env: Extract<Envelope, { kind: 'entities' }>,
  expanded: Set<string>,
  maxItems = MAX_ITEMS,
): WdStep[] {
  const hop = env.hop + 1;
  if (hop > MAX_HOPS) return [];
  const facts = factsOf(env.result);
  const owners = new Map<string, { expand: boolean; children: Map<string, ChildSpec> }>();
  for (const item of env.items) {
    if (!item.expand) continue;
    const as = item.company ? 'company' : 'brand';
    const statements = facts.get(item.qid)?.owners ?? [];
    const pick = pickOwner(item.qid, statements, as);
    for (const s of statements) {
      if (s.other === item.qid) continue;
      const o = owners.get(s.other) ?? { expand: false, children: new Map() };
      o.expand ||= walksUp(s, as) && hop < MAX_HOPS;
      // A held match's own owner edges stay held (P4.26). A business-class match already noted
      // its self edge, so its owners' edges are quiet (P5B.12: the hold used to stop here).
      const hold =
        item.hold !== undefined ? { hold: item.hold, ...(item.self ? { quiet: true } : {}) } : {};
      o.children.set(item.qid, { qid: item.qid, as, pick, ...hold });
      owners.set(s.other, o);
    }
  }
  const items: ItemSpec[] = [];
  const childrenOf = new Map<string, ChildSpec[]>();
  for (const [qid, o] of [...owners].sort(([a], [b]) => qidNumber(a) - qidNumber(b))) {
    const expand = o.expand && !expanded.has(qid);
    if (expand) expanded.add(qid);
    items.push({ qid, brand: false, company: true, self: false, expand });
    childrenOf.set(qid, [...o.children.values()]);
  }
  const steps: WdStep[] = [];
  for (let i = 0; i < items.length; i += maxItems) {
    const chunk = items.slice(i, i + maxItems);
    const children = new Map<string, ChildSpec>();
    for (const it of chunk) for (const c of childrenOf.get(it.qid) ?? []) children.set(c.qid, c);
    steps.push({ kind: 'entities', hop, items: chunk, children: [...children.values()] });
  }
  return steps;
}

/** Hop-0 entity steps for this match batch's new hits. */
export function hitSteps(
  hits: readonly MatchDecision[],
  expanded: Set<string>,
  maxItems = MAX_ITEMS,
): WdStep[] {
  const items: ItemSpec[] = [];
  for (const h of hits) {
    if (!h.qid) continue;
    const company = h.role === 'company';
    const expand = !expanded.has(h.qid);
    if (expand) expanded.add(h.qid);
    items.push({
      qid: h.qid,
      brand: true,
      company,
      self: company,
      expand,
      ...(h.hold !== undefined ? { hold: h.hold } : {}),
    });
  }
  const steps: WdStep[] = [];
  for (let i = 0; i < items.length; i += maxItems) {
    steps.push({ kind: 'entities', hop: 0, items: items.slice(i, i + maxItems), children: [] });
  }
  return steps;
}

export function parseEnvelope(body: string): Envelope {
  const env = JSON.parse(body) as Envelope;
  if (env?.kind !== 'match' && env?.kind !== 'entities') {
    throw new Error('Not a Wikidata envelope.');
  }
  return env;
}
