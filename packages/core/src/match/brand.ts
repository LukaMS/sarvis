// Brand → company candidates (P4.14, D-103). Pure: the job loads the rows and the trigram hits,
// this module scores them. Scores are uncalibrated until P4.16; nothing here accepts a link.
//
// Tiers, per (brand, company) pair, best one wins and the others are kept as features:
//
//   name_exact         the brand's name key equals the company's name key (D-096 keys);
//   alias_exact        a brand key (name or alias) equals a company key, not name to name;
//   rule:text-company  legacy BulkBrandLink rule 1: the brand's OFF strings list another part
//                      that names a company, or a brand with an approved owner ("Reese's,Hershey");
//   rule:name-prefix   legacy rule 2, by whole words, longest wins: the company's name is the
//                      brand's plus generic words ("Maple Leaf" → "Maple Leaf Foods"), or other
//                      words, or the brand's name starts with the company's ("Catelli Bistro");
//   trigram            normalize_match_text similarity through the companies name index.
//
// Legacy rule 3 ("the company owns exactly one brand") linked a product to a brand when the
// product's company was known. A brand has no known company, so it becomes a feature instead: a
// company whose owned brands have 20+ products in the catalog sells groceries, and gets a small
// bonus. (A Wikidata brand row alone doesn't count: Tyson Hotel has one, and a few products can
// come through a wrong long-tail match.)
//
// Guard: a one-word match on a word other names use as a later word (Selection in "Premium
// Selection", Sweet in "Elite Sweet") is a common word, the likeliest false positive: San Remo
// starts with "San", Simply Protein with "Simply". The matched words are the brand's, or the
// company's when the brand name starts with it. The name tiers are scaled down unless the
// company's brands already have 20+ products; the text rule isn't, since it is evidence from the
// products themselves.
import { brandKeyRaw, brandWords, splitBrandText, brandKey } from '../brand.ts';

export type BrandCompanyMethod =
  'name_exact' | 'alias_exact' | 'rule:text-company' | 'rule:name-prefix' | 'trigram';

export interface MatchCompany {
  id: string;
  slug: string;
  name: string;
  aliases: readonly string[];
  /** Products of the brands this company is the current approved owner of. */
  ownedProducts: number;
}

/** A brand with an approved current owner, for the text rule's "names an owned brand" branch. */
export interface OwnedBrand {
  name: string;
  aliases: readonly string[];
  companyId: string;
}

export interface MatchSubject {
  id: string;
  name: string;
  aliases: readonly string[];
  products: number;
  /** Multi-part OFF brand strings on the brand's products, with product counts. */
  coTexts: readonly { text: string; products: number }[];
}

export interface TrigramHit {
  companyId: string;
  similarity: number;
}

export interface BrandCompanyCandidate {
  companyId: string;
  score: number;
  method: BrandCompanyMethod;
  reason: string;
  features: Record<string, string | number | boolean>;
}

/** Scores and limits (uncalibrated starting values; P4.16 calibrates). */
export const BRAND_COMPANY_SCORING = {
  name_exact: 0.9,
  alias_exact: 0.8,
  prefixGeneric: 0.8,
  prefixCompanyFirst: 0.6,
  prefixOther: 0.5,
  textCompanyBase: 0.55,
  textCompanyShare: 0.35,
  textBrandBase: 0.5,
  textBrandShare: 0.3,
  trigramFactor: 0.85,
  /** Trigram hits below this similarity aren't asked for. */
  trigramMin: 0.5,
  commonWordFactor: 0.6,
  /** Other names using the word at a later position before it counts as common. */
  commonWordUses: 3,
  ownsBrandsBonus: 0.05,
  /**
   * Owned products from which a company counts as a grocery company (the bonus, and no guard).
   * P4.25 audited the strings on 20+ products; smaller Wikidata links may be namesakes (San,
   * Simply).
   */
  groceryCompanyProducts: 20,
  extraTierBonus: 0.05,
  floor: 0.45,
  maxPerBrand: 2,
} as const;

/**
 * Words a company name adds after the brand without naming anything else ("Maple Leaf Foods",
 * "Danone Canada"). Matched after brandWords (legal forms are already gone).
 */
export const GENERIC_COMPANY_WORDS: ReadonlySet<string> = new Set(
  (
    'foods food brands brand company companies group groupe international canada holdings ' +
    'holding products industries usa us america enterprises global worldwide the and of ' +
    'aliments alimentaire alimentaires'
  ).split(' '),
);

interface CompanyEntry {
  company: MatchCompany;
  words: string[];
  /** The name's words with trailing generic words dropped (at least one word kept). */
  core: string[];
}

export interface BrandCompanyIndex {
  companies: Map<string, CompanyEntry>;
  byNameKey: Map<string, string[]>;
  byAliasKey: Map<string, string[]>;
  byCoreKey: Map<string, string[]>;
  /** Owned brand key → owner company ids. */
  ownerByBrandKey: Map<string, string[]>;
  /** First word → company ids, for the prefix rule. */
  byFirstWord: Map<string, string[]>;
  /** Word → how many names use it after their first word. */
  laterWordUses: Map<string, number>;
}

const push = (m: Map<string, string[]>, k: string, v: string) => {
  if (!k) return;
  const list = m.get(k) ?? [];
  if (!list.includes(v)) list.push(v);
  m.set(k, list);
};

function coreWords(words: readonly string[]): string[] {
  const out = [...words];
  while (out.length > 1 && GENERIC_COMPANY_WORDS.has(out[out.length - 1]!)) out.pop();
  return out;
}

/**
 * Builds the lookups once per run. `names` are every brand and company name (for the
 * common-word guard).
 */
export function buildBrandCompanyIndex(input: {
  companies: readonly MatchCompany[];
  ownedBrands: readonly OwnedBrand[];
  names: Iterable<string>;
}): BrandCompanyIndex {
  const idx: BrandCompanyIndex = {
    companies: new Map(),
    byNameKey: new Map(),
    byAliasKey: new Map(),
    byCoreKey: new Map(),
    ownerByBrandKey: new Map(),
    byFirstWord: new Map(),
    laterWordUses: new Map(),
  };
  for (const c of input.companies) {
    const words = brandWords(c.name);
    if (words.length === 0) continue;
    const core = coreWords(words);
    idx.companies.set(c.id, { company: c, words, core });
    const nameKey = words.join('');
    push(idx.byNameKey, nameKey, c.id);
    push(idx.byCoreKey, core.join(''), c.id);
    push(idx.byFirstWord, words[0]!, c.id);
    for (const a of c.aliases) {
      const k = brandKeyRaw(a);
      if (k && k !== nameKey) push(idx.byAliasKey, k, c.id);
    }
  }
  for (const b of input.ownedBrands) {
    for (const s of [b.name, ...b.aliases]) push(idx.ownerByBrandKey, brandKeyRaw(s), b.companyId);
  }
  const seen = new Set<string>();
  for (const n of input.names) {
    const w = brandWords(n);
    const k = w.join(' ');
    if (w.length < 2 || seen.has(k)) continue;
    seen.add(k);
    for (const word of new Set(w.slice(1))) {
      idx.laterWordUses.set(word, (idx.laterWordUses.get(word) ?? 0) + 1);
    }
  }
  return idx;
}

/** A one-word name that other names use as a later word (the common-word guard). */
export function isCommonWord(idx: BrandCompanyIndex, words: readonly string[]): boolean {
  return (
    words.length === 1 &&
    (idx.laterWordUses.get(words[0]!) ?? 0) >= BRAND_COMPANY_SCORING.commonWordUses
  );
}

interface Hit {
  method: BrandCompanyMethod;
  score: number;
  reason: string;
  /** The words matched, checked by the common-word guard; null for the text rule. */
  guardWords: readonly string[] | null;
  features: Record<string, string | number | boolean>;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The scored candidates for one brand, best first, at most maxPerBrand, at or above the floor.
 * `blocked` holds companies an admin already rejected for this brand.
 */
export function brandCompanyCandidates(
  idx: BrandCompanyIndex,
  subject: MatchSubject,
  trigram: readonly TrigramHit[],
  blocked: ReadonlySet<string> = new Set(),
): BrandCompanyCandidate[] {
  const S = BRAND_COMPANY_SCORING;
  const nameWords = brandWords(subject.name);
  const nameKey = nameWords.join('');
  if (!nameKey) return [];
  const ownKeys = new Set(
    [subject.name, ...subject.aliases].map(brandKeyRaw).filter((k) => k !== ''),
  );
  const hits = new Map<string, Hit[]>();
  const add = (companyId: string, h: Hit) => {
    if (blocked.has(companyId) || !idx.companies.has(companyId)) return;
    const list = hits.get(companyId) ?? [];
    list.push(h);
    hits.set(companyId, list);
  };
  const cname = (id: string) => idx.companies.get(id)!.company.name;

  // 1. Exact keys.
  for (const id of idx.byNameKey.get(nameKey) ?? []) {
    add(id, {
      method: 'name_exact',
      score: S.name_exact,
      reason: `brand name equals company name “${cname(id)}”`,
      guardWords: nameWords,
      features: {},
    });
  }
  for (const k of ownKeys) {
    const ids = new Set([
      ...(idx.byAliasKey.get(k) ?? []),
      ...(k === nameKey ? [] : (idx.byNameKey.get(k) ?? [])),
    ]);
    for (const id of ids) {
      add(id, {
        method: 'alias_exact',
        score: S.alias_exact,
        reason: `brand spelling “${k}” is a name or alias of “${cname(id)}”`,
        guardWords: nameWords,
        features: { alias_key: k },
      });
    }
  }

  // 2. Text rule: other parts of the brand's OFF strings.
  if (subject.products > 0) {
    const viaCompany = new Map<string, { n: number; part: string }>();
    const viaBrand = new Map<string, { n: number; part: string }>();
    for (const t of subject.coTexts) {
      const seenHere = new Set<string>();
      for (const part of splitBrandText(t.text)) {
        const k = brandKey(part);
        if (k === null || ownKeys.has(k) || seenHere.has(k)) continue;
        seenHere.add(k);
        const companies = new Set([
          ...(idx.byNameKey.get(k) ?? []),
          ...(idx.byAliasKey.get(k) ?? []),
          ...(idx.byCoreKey.get(k) ?? []),
        ]);
        const target = companies.size > 0 ? viaCompany : viaBrand;
        const ids = companies.size > 0 ? companies : new Set(idx.ownerByBrandKey.get(k) ?? []);
        for (const id of ids) {
          const had = target.get(id);
          target.set(id, { n: (had?.n ?? 0) + t.products, part: had?.part ?? part });
        }
      }
    }
    for (const [map, via] of [
      [viaCompany, 'company'],
      [viaBrand, 'brand'],
    ] as const) {
      for (const [id, { n, part }] of map) {
        if (via === 'brand' && viaCompany.has(id)) continue;
        const share = Math.min(1, n / subject.products);
        const score =
          via === 'company'
            ? S.textCompanyBase + S.textCompanyShare * share
            : S.textBrandBase + S.textBrandShare * share;
        add(id, {
          method: 'rule:text-company',
          score,
          reason:
            `${n} of ${subject.products} products also list “${part}”` +
            (via === 'brand' ? `, a brand owned by “${cname(id)}”` : ''),
          guardWords: null,
          features: { text_products: n, text_share: round3(share), text_via: via },
        });
      }
    }
  }

  // 3. Prefix rule, whole words, longest match wins.
  if (nameWords.length > 0) {
    let best = 0;
    const found: {
      id: string;
      len: number;
      score: number;
      reason: string;
      kind: string;
      words: readonly string[];
    }[] = [];
    for (const id of idx.byFirstWord.get(nameWords[0]!) ?? []) {
      const e = idx.companies.get(id)!;
      const n = Math.min(e.words.length, nameWords.length);
      let len = 0;
      while (len < n && e.words[len] === nameWords[len]) len++;
      if (len === 0 || e.words.length === nameWords.length) continue; // exact is tier 1
      let score: number;
      let kind: string;
      let reason: string;
      if (len === nameWords.length) {
        const rest = e.words.slice(len);
        const generic = rest.every((w) => GENERIC_COMPANY_WORDS.has(w));
        score = generic ? S.prefixGeneric : S.prefixOther;
        kind = generic ? 'company_generic' : 'company_longer';
        reason = `company name “${e.company.name}” is the brand name plus “${rest.join(' ')}”`;
      } else if (len === e.words.length) {
        score = S.prefixCompanyFirst;
        kind = 'brand_longer';
        reason = `brand name starts with company name “${e.company.name}”`;
      } else continue;
      if (len > best) {
        best = len;
        found.length = 0;
      }
      const words = kind === 'brand_longer' ? e.words : nameWords;
      if (len === best) found.push({ id, len, score, reason, kind, words });
    }
    for (const f of found) {
      add(f.id, {
        method: 'rule:name-prefix',
        score: f.score,
        reason: f.reason,
        guardWords: f.words,
        features: { prefix_words: f.len, prefix_kind: f.kind },
      });
    }
  }

  // 4. Trigram.
  for (const t of trigram) {
    add(t.companyId, {
      method: 'trigram',
      score: S.trigramFactor * t.similarity,
      reason: `name similarity ${t.similarity.toFixed(2)} to “${cname(t.companyId)}”`,
      guardWords: nameWords,
      features: { similarity: round3(t.similarity) },
    });
  }

  // Combine per company.
  const out: BrandCompanyCandidate[] = [];
  for (const [companyId, list] of hits) {
    const company = idx.companies.get(companyId)!.company;
    // A company whose brands have 20+ products sells groceries: not an unrelated namesake.
    const guard = (h: Hit) =>
      company.ownedProducts < S.groceryCompanyProducts &&
      h.guardWords !== null &&
      isCommonWord(idx, h.guardWords);
    const scored = list
      .map((h) => ({ ...h, common: guard(h) }))
      .map((h) => ({ ...h, score: h.common ? h.score * S.commonWordFactor : h.score }))
      .sort((a, b) => b.score - a.score || a.method.localeCompare(b.method));
    const top = scored[0]!;
    const common = top.common;
    const methods = [...new Set(scored.map((h) => h.method))];
    const bonus =
      S.extraTierBonus * Math.min(2, methods.length - 1) +
      (company.ownedProducts >= S.groceryCompanyProducts ? S.ownsBrandsBonus : 0);
    const score = round3(Math.min(0.99, top.score + bonus));
    if (score < S.floor) continue;
    const features: Record<string, string | number | boolean> = {
      tiers: methods.join(' '),
      company_products: company.ownedProducts,
      brand_products: subject.products,
    };
    if (common) features.common_word = true;
    for (const h of scored) for (const [k, v] of Object.entries(h.features)) features[k] ??= v;
    let reason = top.reason;
    if (methods.length > 1) reason += `; also ${methods.slice(1).join(', ')}`;
    if (common) reason += '; common-word guard';
    out.push({ companyId, score, method: top.method, reason, features });
  }
  out.sort(
    (a, b) =>
      b.score - a.score ||
      (idx.companies.get(a.companyId)!.company.slug < idx.companies.get(b.companyId)!.company.slug
        ? -1
        : 1),
  );
  return out.slice(0, S.maxPerBrand);
}
