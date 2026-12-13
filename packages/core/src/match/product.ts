// Product matcher (P4.18, D-109): text in, ranked products out, each with a score and a reason.
//
// Two halves. The SQL RPC `match_product_candidates` finds candidates per line (GTIN, banner
// listing, trigram neighbours of the name through products_name_key_trgm_idx, the products of a
// brand named by the line's first words, generic items) and returns their trigram similarities.
// This module prepares the lines before the call (flags, sizes and GTINs out, abbreviations
// expanded) and scores the candidates after it. Pure apart from `matchProductLines`, which takes
// the RPC as a callback.
//
// Tiers, best one wins (calibrated in P4.21 on the catalog gold set's tune half, D-113):
//
//   rule:listing-exact      1.00  the banner already has this exact line linked to the product
//   gtin_exact              0.99  a code on the line is the product's GTIN (0.97 when the line's
//                                 code had no check digit and one was added)
//   name_exact / alias_exact 0.98 the cleaned line equals the product's name (alias_exact: a
//                                 generic item's French name or receipt alias)
//   rule:brand-name-exact   0.95  the line equals brand + name, for any spelling of the brand
//   rule:words-exact        0.93  the same words as the name or brand + name in another order,
//                                 ignoring a plural s and a split word ("ultra filtered")
//   trigram                 0.85 × fuzzy, where fuzzy is the best of: name similarity, brand +
//                                 name similarity, a generic alias's similarity, and the mean of
//                                 similarity and word similarity (the line found inside a longer
//                                 name). Legacy took word similarity alone, which ties every name
//                                 that contains the word ("banana" = "Banana Bread Mix").
//
// Size, through parseSize, adjusts every tier but the listing and GTIN ones: −0.30 when the line's
// size and the product's differ (by more than 3%), which takes any text tier under the auto-accept
// threshold. Agreeing sizes add nothing to the score (on the gold set they don't tell a duplicate
// from a variant) and only break ties. A branded product outranks a generic item at the same score.
//
// Auto-accept (PRODUCT_AUTO_ACCEPT): catalog merges at 0.90, above the trigram ceiling, so only an
// exact tier with no size conflict merges. Receipt lines: never; the user confirms every one.
import { gtinIsValid, gtinNormalize } from '../gtin.ts';
import { normalizeMatchText } from '../text.ts';
import { parseSize, type NetUnit, type SizeParse } from '../units.ts';
import {
  expandAbbreviations,
  RECEIPT_FLAG_TOKENS,
  abbreviationKey,
  type Expansion,
} from './abbreviations.ts';

export const PRODUCT_MATCH_VERSION = 'product-matcher@0.2.0';

export type ProductMatchTier =
  | 'listing_exact'
  | 'gtin_exact'
  | 'name_exact'
  | 'alias_exact'
  | 'brand_name_exact'
  | 'words_exact'
  | 'trigram';

/** match_candidates.match_method per tier (the table's check allows these). */
export const TIER_METHOD: Record<ProductMatchTier, string> = {
  listing_exact: 'rule:listing-exact',
  gtin_exact: 'gtin_exact',
  name_exact: 'name_exact',
  alias_exact: 'alias_exact',
  brand_name_exact: 'rule:brand-name-exact',
  words_exact: 'rule:words-exact',
  trigram: 'trigram',
};

/**
 * Tier scores, calibrated in P4.21 (D-113). The listing, GTIN and exact-name values are the legacy
 * ones (no gold pair separates them). words_exact, the trigram factor and the size terms come from
 * the catalog gold set's tune half.
 */
export const TIER_SCORES = {
  listing_exact: 1.0,
  gtin_exact: 0.99,
  gtin_check_added: 0.97,
  name_exact: 0.98,
  alias_exact: 0.98,
  brand_name_exact: 0.95,
  words_exact: 0.93,
  trigram_factor: 0.85,
  size_agree: 0,
  size_differ: -0.3,
} as const;

/**
 * Auto-accept thresholds (P4.21, D-113). `catalog`: a catalog product merged with another, or a
 * store listing linked without review. `receipt`: null, because no threshold reached 95% precision
 * on the receipt gold set (D-111), so every receipt match waits for the user's confirmation.
 */
export const PRODUCT_AUTO_ACCEPT: { catalog: number; receipt: number | null } = {
  catalog: 0.9,
  receipt: null,
};

/** Relative difference under which two sizes agree. */
export const SIZE_TOLERANCE = 0.03;

// ---------------------------------------------------------------------------------------------
// Line preparation

/** A GTIN-14 found on the line; `checkAdded` when the printed code lacked its check digit. */
export interface LineGtin {
  gtin: string;
  printed: string;
  checkAdded: boolean;
}

export interface PreparedLine {
  /** The line as given. The SQL listing key is normalize_match_text of this. */
  raw: string;
  /** Cleaned and expanded, lower case, letters and digits only: the trigram query. */
  text: string;
  gtins: LineGtin[];
  /** The size printed on the line, when one parsed. */
  size: SizeParse | null;
  sizeText: string | null;
  expansions: Expansion[];
  /** Trailing flag tokens dropped (`MRJ`). */
  flags: string[];
}

/** Lower case, no accents or apostrophes, every other non-alphanumeric run a single space. */
export function matchKey(text: string): string {
  return normalizeMatchText(text.replace(/['’`]/g, ''))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * The words of a match key in a fixed order, each once, with a plural s dropped from words of 4+
 * letters: "Original Rice Cakes" and "rice cakes original" give the same key.
 */
export function wordsKey(key: string): string {
  const words = key.split(' ').filter((w) => w !== '');
  return [...new Set(words.map((w) => (w.length >= 4 ? w.replace(/s$/, '') : w)))].sort().join(' ');
}

/** Whether two match keys hold the same words: in another order, or with a word split in two. */
export function sameWords(a: string, b: string): boolean {
  if (a === '' || b === '') return false;
  return wordsKey(a) === wordsKey(b) || a.replace(/ /g, '') === b.replace(/ /g, '');
}

const SIZE_UNIT = '(?:kg|g|gr|mg|l|ml|cl|lb|lbs|oz|fl ?oz|pk|ct)';
const SIZE_TOKEN = new RegExp(`^\\d+(?:[.,]\\d+)?${SIZE_UNIT}$`, 'i');
const UNIT_TOKEN = new RegExp(`^${SIZE_UNIT}$`, 'i');
const NUMBER_TOKEN = /^\d+(?:[.,]\d+)?$/;

function gtinFromDigits(digits: string): LineGtin | null {
  if (digits.length < 8 || digits.length > 14) return null;
  const direct = gtinNormalize(digits);
  if (direct) return { gtin: direct, printed: digits, checkAdded: false };
  // Receipts often print a UPC-A or EAN-13 without its check digit.
  if (digits.length === 11 || digits.length === 12) {
    for (let d = 0; d <= 9; d++) {
      const withCheck = `${digits}${d}`;
      if (gtinIsValid(withCheck)) {
        const g = gtinNormalize(withCheck);
        if (g) return { gtin: g, printed: digits, checkAdded: true };
      }
    }
  }
  return null;
}

/**
 * Clean one receipt or search line for the candidate RPC. Drops trailing flag tokens, pulls out
 * GTINs and the size, drops other bare numbers (prices, counts), and expands abbreviations
 * unless `expand` is false.
 */
export function prepareLine(raw: string, opts: { expand?: boolean } = {}): PreparedLine {
  const tokens = raw.split(/\s+/).filter((t) => t.length > 0);
  const flags: string[] = [];
  while (
    tokens.length > 1 &&
    RECEIPT_FLAG_TOKENS.has(abbreviationKey(tokens[tokens.length - 1]!))
  ) {
    flags.unshift(tokens.pop()!);
  }

  const gtins: LineGtin[] = [];
  const kept: string[] = [];
  let sizeText: string | null = null;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    const next = tokens[i + 1];
    const after = tokens[i + 2];
    if (/^\d{8,14}$/.test(t)) {
      const g = gtinFromDigits(t);
      if (g && !gtins.some((x) => x.gtin === g.gtin)) gtins.push(g);
      continue;
    }
    if (sizeText === null && SIZE_TOKEN.test(t)) {
      sizeText = t;
      continue;
    }
    if (sizeText === null && NUMBER_TOKEN.test(t) && next && UNIT_TOKEN.test(next)) {
      sizeText = `${t} ${next}`;
      i += 1;
      continue;
    }
    if (
      sizeText === null &&
      NUMBER_TOKEN.test(t) &&
      next &&
      /^x$/i.test(next) &&
      after &&
      SIZE_TOKEN.test(after)
    ) {
      sizeText = `${t} x ${after}`;
      i += 2;
      continue;
    }
    if (NUMBER_TOKEN.test(t)) continue;
    kept.push(t);
  }

  const { tokens: expanded, expansions } =
    opts.expand === false ? { tokens: kept, expansions: [] } : expandAbbreviations(kept);
  const parsed = sizeText ? parseSize(sizeText) : null;
  return {
    raw,
    text: matchKey(expanded.join(' ')),
    gtins,
    size: parsed && parsed.unit_parse_status === 'ok' ? parsed : null,
    sizeText,
    expansions,
    flags,
  };
}

// ---------------------------------------------------------------------------------------------
// Candidates and scoring

export type CandidateChannel = 'gtin' | 'listing' | 'name' | 'brand' | 'generic';

export interface ProductCandidate {
  productId: string;
  channels: CandidateChannel[];
  name: string;
  nameFr: string | null;
  brandName: string | null;
  brandAliases: string[];
  gtin: string | null;
  isGeneric: boolean;
  aliases: string[];
  quantityText: string | null;
  netQuantity: number | null;
  netUnit: NetUnit | null;
  packCount: number | null;
  categoryId: string | null;
  simName: number;
  wordSimName: number;
  simBrandName: number;
  wordSimBrandName: number;
  simAlias: number;
}

/** One row of match_product_candidates. */
export interface ProductCandidateRow {
  ord: number;
  product_id: string;
  channels: string[];
  name: string;
  name_fr: string | null;
  brand_name: string | null;
  brand_aliases: string[] | null;
  gtin: string | null;
  is_generic: boolean;
  aliases: string[] | null;
  quantity_text: string | null;
  net_quantity: number | string | null;
  net_unit: string | null;
  pack_count: number | null;
  category_id: string | null;
  sim_name: number;
  word_sim_name: number;
  sim_brand_name: number;
  word_sim_brand_name: number;
  sim_alias: number;
}

export function candidateFromRow(row: ProductCandidateRow): ProductCandidate {
  return {
    productId: row.product_id,
    channels: row.channels as CandidateChannel[],
    name: row.name,
    nameFr: row.name_fr,
    brandName: row.brand_name,
    brandAliases: row.brand_aliases ?? [],
    gtin: row.gtin,
    isGeneric: row.is_generic,
    aliases: row.aliases ?? [],
    quantityText: row.quantity_text,
    netQuantity: row.net_quantity == null ? null : Number(row.net_quantity),
    netUnit: (row.net_unit as NetUnit | null) ?? null,
    packCount: row.pack_count,
    categoryId: row.category_id,
    simName: row.sim_name,
    wordSimName: row.word_sim_name,
    simBrandName: row.sim_brand_name,
    wordSimBrandName: row.word_sim_brand_name,
    simAlias: row.sim_alias,
  };
}

export type SizeAgreement = 'agree' | 'differ' | 'unknown';

/** Whether the line's size and the product's agree, through parseSize's net quantity and unit. */
export function sizeAgreement(
  line: SizeParse | null,
  product: { netQuantity: number | null; netUnit: NetUnit | null },
): SizeAgreement {
  if (!line || line.net_quantity == null || line.net_unit == null) return 'unknown';
  if (product.netQuantity == null || product.netUnit == null) return 'unknown';
  if (line.net_unit !== product.netUnit) return 'differ';
  const a = line.net_quantity;
  const b = product.netQuantity;
  return Math.abs(a - b) / Math.max(a, b) <= SIZE_TOLERANCE ? 'agree' : 'differ';
}

export interface ProductMatch {
  productId: string;
  score: number;
  tier: ProductMatchTier;
  method: string;
  reason: string;
  isGeneric: boolean;
  candidate: ProductCandidate;
  /** For match_candidates.features (under its 1 KB limit). */
  features: Record<string, unknown>;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

function brandSpellings(c: ProductCandidate): string[] {
  return [c.brandName, ...c.brandAliases].filter((s): s is string => !!s);
}

/** Score one candidate for one line. Null when nothing ties them (no tier applies). */
export function scoreProductMatch(line: PreparedLine, c: ProductCandidate): ProductMatch | null {
  type Hit = { tier: ProductMatchTier; score: number; reason: string };
  const hits: Hit[] = [];

  if (c.channels.includes('listing')) {
    hits.push({
      tier: 'listing_exact',
      score: TIER_SCORES.listing_exact,
      reason: 'The store already links this exact line to the product.',
    });
  }
  const g = c.gtin ? line.gtins.find((x) => x.gtin === c.gtin) : undefined;
  if (g) {
    hits.push({
      tier: 'gtin_exact',
      score: g.checkAdded ? TIER_SCORES.gtin_check_added : TIER_SCORES.gtin_exact,
      reason: g.checkAdded
        ? `The code ${g.printed} on the line, with its check digit added, is the product's GTIN.`
        : `The code ${g.printed} on the line is the product's GTIN.`,
    });
  }

  const text = line.text;
  let textTier = false;
  if (text !== '') {
    if (matchKey(c.name) === text) {
      hits.push({
        tier: 'name_exact',
        score: TIER_SCORES.name_exact,
        reason: 'The line is the product name.',
      });
      textTier = true;
    } else if (c.isGeneric && [c.nameFr, ...c.aliases].some((a) => a && matchKey(a) === text)) {
      hits.push({
        tier: 'alias_exact',
        score: TIER_SCORES.alias_exact,
        reason: 'The line is a receipt spelling of this generic item.',
      });
      textTier = true;
    }
    const brand = brandSpellings(c).find((b) => matchKey(`${b} ${c.name}`) === text);
    if (brand) {
      hits.push({
        tier: 'brand_name_exact',
        score: TIER_SCORES.brand_name_exact,
        reason: `The line is the brand (${brand}) and the product name.`,
      });
      textTier = true;
    }
    const words = [c.name, ...brandSpellings(c).map((b) => `${b} ${c.name}`)].find((t) =>
      sameWords(matchKey(t), text),
    );
    if (words !== undefined) {
      hits.push({
        tier: 'words_exact',
        score: TIER_SCORES.words_exact,
        reason: `The line has the same words as "${words}" in another order.`,
      });
      textTier = true;
    }
    const parts = {
      name: c.simName,
      brandName: c.simBrandName,
      alias: c.simAlias,
      inName: (c.simName + c.wordSimName) / 2,
      inBrandName: (c.simBrandName + c.wordSimBrandName) / 2,
    };
    const [bestPart, fuzzy] = Object.entries(parts).reduce((a, b) => (b[1] > a[1] ? b : a));
    if (fuzzy > 0) {
      hits.push({
        tier: 'trigram',
        score: TIER_SCORES.trigram_factor * fuzzy,
        reason: `Text similarity ${round(fuzzy)} (${bestPart}).`,
      });
      textTier = true;
    }
  }
  if (hits.length === 0) return null;

  const size = sizeAgreement(line.size, c);
  const adjust = (h: Hit): number => {
    if (h.tier === 'listing_exact' || h.tier === 'gtin_exact') return h.score;
    if (size === 'agree') return h.score + TIER_SCORES.size_agree;
    if (size === 'differ') return h.score + TIER_SCORES.size_differ;
    return h.score;
  };
  const best = hits
    .map((h) => ({ ...h, final: Math.min(1, Math.max(0, adjust(h))) }))
    .reduce((a, b) => (b.final > a.final ? b : a));

  let reason = best.reason;
  if (textTier && best.tier !== 'listing_exact' && best.tier !== 'gtin_exact') {
    if (size === 'agree') reason += ` Size agrees (${line.sizeText}).`;
    if (size === 'differ') {
      reason += ` Size differs (line ${line.sizeText}, product ${c.quantityText ?? `${c.netQuantity} ${c.netUnit}`}).`;
    }
  }

  return {
    productId: c.productId,
    score: round(best.final),
    tier: best.tier,
    method: TIER_METHOD[best.tier],
    reason,
    isGeneric: c.isGeneric,
    candidate: c,
    features: {
      tier: best.tier,
      tiers: hits.map((h) => h.tier),
      channels: c.channels,
      size,
      sim: {
        name: round(c.simName),
        word_name: round(c.wordSimName),
        brand_name: round(c.simBrandName),
        word_brand_name: round(c.wordSimBrandName),
        alias: round(c.simAlias),
      },
      text: line.text.slice(0, 120),
      expansions: line.expansions.slice(0, 6).map((e) => `${e.from}=${e.to}`),
      generic: c.isGeneric,
    },
  };
}

const SIZE_RANK: Record<SizeAgreement, number> = { agree: 0, unknown: 1, differ: 2 };

/**
 * Score and order the candidates of one line: score, then agreeing size, then a branded product
 * before a generic item, then name similarity, then id (stable).
 */
export function rankProductMatches(
  line: PreparedLine,
  candidates: readonly ProductCandidate[],
  limit = 10,
): ProductMatch[] {
  return candidates
    .map((c) => scoreProductMatch(line, c))
    .filter((m): m is ProductMatch => m !== null)
    .sort(
      (a, b) =>
        b.score - a.score ||
        SIZE_RANK[a.features.size as SizeAgreement] - SIZE_RANK[b.features.size as SizeAgreement] ||
        Number(a.isGeneric) - Number(b.isGeneric) ||
        b.candidate.simName - a.candidate.simName ||
        (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0),
    )
    .slice(0, limit);
}

// ---------------------------------------------------------------------------------------------
// The round trip

/** The RPC payload for prepared lines: match_product_candidates(lines => ...). */
export function candidateRequest(lines: readonly PreparedLine[]): {
  text: string;
  key: string;
  gtins: string[];
}[] {
  return lines.map((l) => ({ text: l.text, key: l.raw, gtins: l.gtins.map((g) => g.gtin) }));
}

export interface MatchOptions {
  bannerId?: string | null;
  limit?: number;
  expand?: boolean;
}

/** Calls match_product_candidates. The caller binds the client: `(args) => db.rpc(name, args)`. */
export type CandidateFetcher = (args: {
  lines: ReturnType<typeof candidateRequest>;
  banner_id: string | null;
}) => Promise<ProductCandidateRow[]>;

export interface LineMatches {
  line: PreparedLine;
  matches: ProductMatch[];
}

/** The RPC takes at most 50 lines per call (P5B.11, D-149). */
export const MAX_LINES_PER_CALL = 50;

/** Prepare, fetch candidates for, and rank each line. Order follows the input. */
export async function matchProductLines(
  texts: readonly string[],
  fetch: CandidateFetcher,
  opts: MatchOptions = {},
): Promise<LineMatches[]> {
  const lines = texts.map((t) => prepareLine(t, { expand: opts.expand }));
  const out: LineMatches[] = [];
  for (let start = 0; start < lines.length; start += MAX_LINES_PER_CALL) {
    const chunk = lines.slice(start, start + MAX_LINES_PER_CALL);
    const rows = await fetch({ lines: candidateRequest(chunk), banner_id: opts.bannerId ?? null });
    const byOrd = new Map<number, ProductCandidate[]>();
    for (const r of rows) {
      const list = byOrd.get(r.ord) ?? [];
      list.push(candidateFromRow(r));
      byOrd.set(r.ord, list);
    }
    chunk.forEach((line, i) => {
      out.push({ line, matches: rankProductMatches(line, byOrd.get(i + 1) ?? [], opts.limit) });
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Decisions

export type ListingDecision =
  { status: 'pending' } | { status: 'accepted' | 'rejected'; by: 'auto' | 'admin' };

/**
 * Arguments for record_listing_match, which writes one listing → product decision to
 * match_candidates (kind listing_product) and, when accepted, links the listing. Phase 8 calls it
 * after the user confirms a receipt line (D-109).
 */
export function listingMatchArgs(
  listingId: string,
  match: ProductMatch,
  decision: ListingDecision = { status: 'pending' },
  runId: string | null = null,
): {
  listing_id: string;
  product_id: string;
  score: number;
  match_method: string;
  match_method_version: string;
  reason: string;
  features: Record<string, unknown>;
  status: 'pending' | 'accepted' | 'rejected';
  decision_method: 'auto' | 'admin' | null;
  run_id: string | null;
} {
  return {
    listing_id: listingId,
    product_id: match.productId,
    score: match.score,
    match_method: match.method,
    match_method_version: PRODUCT_MATCH_VERSION,
    reason: match.reason,
    features: match.features,
    status: decision.status,
    decision_method: decision.status === 'pending' ? null : decision.by,
    run_id: runId,
  };
}
