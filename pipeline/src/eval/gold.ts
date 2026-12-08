// Gold-set files (P4.15): parsing, the tune/test split and Wilson intervals. Pure functions.
import { createHash } from 'node:crypto';

/** Splits CSV text into rows of fields (RFC 4180 quotes; a doubled quote is a quote). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export type Split = 'tune' | 'test';

/** A fixed 50/50 split by hash of the pair id: the same id is always on the same side. */
export function splitOf(pairId: string): Split {
  return createHash('sha1').update(pairId).digest()[0]! % 2 === 0 ? 'tune' : 'test';
}

export type Stratum = 'approved' | 'candidate' | 'no_candidate';
const STRATA: readonly string[] = ['approved', 'candidate', 'no_candidate'];

export interface BrandGoldRow {
  pairId: string;
  stratum: Stratum;
  brandSlug: string;
  brandName: string;
  products: number;
  /** Company slugs that are a correct owner (several when a catalog has twins or a chain). */
  truth: string[];
  /** `none`: no company in the catalog is right. `unknown`: not labelled; left out of every metric. */
  kind: 'company' | 'none' | 'unknown';
  truthName: string;
  evidenceUrl: string;
  note: string;
  split: Split;
}

const COLUMNS = [
  'pair_id',
  'stratum',
  'brand_slug',
  'brand_name',
  'products',
  'truth',
  'truth_name',
  'evidence_url',
  'note',
];

/** Parses `brand_company.csv`. Throws on a missing column, a bad stratum, or a duplicate id. */
export function parseBrandGold(text: string): BrandGoldRow[] {
  const [head, ...body] = parseCsv(text);
  if (!head || COLUMNS.some((c, i) => head[i] !== c)) {
    throw new Error(`gold CSV header must be: ${COLUMNS.join(',')}`);
  }
  const seen = new Set<string>();
  return body.map((f, n) => {
    const [pairId = '', stratum = '', brandSlug = '', brandName = '', products = '', truth = ''] =
      f;
    const where = `row ${n + 2} (${pairId})`;
    if (f.length !== COLUMNS.length) throw new Error(`${where}: ${f.length} fields`);
    if (!STRATA.includes(stratum)) throw new Error(`${where}: stratum "${stratum}"`);
    if (seen.has(pairId)) throw new Error(`${where}: duplicate pair_id`);
    seen.add(pairId);
    if (!truth) throw new Error(`${where}: empty truth`);
    const kind = truth === 'none' || truth === 'unknown' ? truth : 'company';
    const evidenceUrl = f[7] ?? '';
    const note = f[8] ?? '';
    if (kind === 'company' && !evidenceUrl && !note) {
      throw new Error(`${where}: a labelled row needs an evidence URL or a note`);
    }
    return {
      pairId,
      stratum: stratum as Stratum,
      brandSlug,
      brandName,
      products: Number(products),
      truth: kind === 'company' ? truth.split('|') : [],
      kind,
      truthName: f[6] ?? '',
      evidenceUrl,
      note,
      split: splitOf(pairId),
    };
  });
}

export interface Interval {
  lo: number;
  hi: number;
}

/** Wilson score interval for `k` of `n` (z = 1.96). With n = 0 it is [0, 1]. */
export function wilson(k: number, n: number, z = 1.96): Interval {
  if (n === 0) return { lo: 0, hi: 1 };
  const p = k / n;
  const d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

export interface CategoryGoldRow {
  pairId: string;
  externalId: string;
  name: string;
  /** The category slug a person would file it under, at the depth they're sure of; null: unknown. */
  truth: string | null;
  note: string;
  split: Split;
}

const CATEGORY_COLUMNS = ['pair_id', 'external_id', 'name', 'truth', 'note'];

/** Parses `category.csv`. Throws on a missing column, a duplicate id or an empty truth. */
export function parseCategoryGold(text: string): CategoryGoldRow[] {
  const [head, ...body] = parseCsv(text);
  if (!head || CATEGORY_COLUMNS.some((c, i) => head[i] !== c)) {
    throw new Error(`gold CSV header must be: ${CATEGORY_COLUMNS.join(',')}`);
  }
  const seen = new Set<string>();
  return body.map((f, n) => {
    const [pairId = '', externalId = '', name = '', truth = '', note = ''] = f;
    const where = `row ${n + 2} (${pairId})`;
    if (f.length !== CATEGORY_COLUMNS.length) throw new Error(`${where}: ${f.length} fields`);
    if (seen.has(pairId)) throw new Error(`${where}: duplicate pair_id`);
    seen.add(pairId);
    if (!truth) throw new Error(`${where}: empty truth`);
    return {
      pairId,
      externalId,
      name,
      truth: truth === 'unknown' ? null : truth,
      note,
      split: splitOf(pairId),
    };
  });
}

export type PairLabel = 'same' | 'different';

export interface ProductPairRow {
  pairId: string;
  stratum: string;
  brand: string;
  /** The query side: its name (and size) is the line the matcher reads. */
  aExternalId: string;
  aName: string;
  aQuantity: string;
  /** The side the matcher should find (`same`) or not accept (`different`). */
  bExternalId: string;
  bName: string;
  bQuantity: string;
  label: PairLabel;
  evidenceUrl: string;
  note: string;
  split: Split;
}

const PRODUCT_COLUMNS = [
  'pair_id',
  'stratum',
  'brand',
  'a_external_id',
  'a_name',
  'a_quantity',
  'b_external_id',
  'b_name',
  'b_quantity',
  'label',
  'evidence_url',
  'note',
];

/** Parses `product_catalog.csv`. Throws on a missing column, a bad label, or a duplicate id. */
export function parseProductGold(text: string): ProductPairRow[] {
  const [head, ...body] = parseCsv(text);
  if (!head || PRODUCT_COLUMNS.some((c, i) => head[i] !== c)) {
    throw new Error(`gold CSV header must be: ${PRODUCT_COLUMNS.join(',')}`);
  }
  const seen = new Set<string>();
  return body.map((f, n) => {
    const where = `row ${n + 2} (${f[0]})`;
    if (f.length !== PRODUCT_COLUMNS.length) throw new Error(`${where}: ${f.length} fields`);
    const [pairId = '', stratum = '', brand = '', a = '', aName = '', aQty = ''] = f;
    const [b = '', bName = '', bQty = '', label = '', evidenceUrl = '', note = ''] = f.slice(6);
    if (seen.has(pairId)) throw new Error(`${where}: duplicate pair_id`);
    seen.add(pairId);
    if (label !== 'same' && label !== 'different') throw new Error(`${where}: label "${label}"`);
    if (!evidenceUrl && !note) throw new Error(`${where}: a row needs an evidence URL or a note`);
    return {
      pairId,
      stratum,
      brand,
      aExternalId: a,
      aName,
      aQuantity: aQty,
      bExternalId: b,
      bName,
      bQuantity: bQty,
      label,
      evidenceUrl,
      note,
      split: splitOf(pairId),
    };
  });
}

export interface ReceiptGoldRow {
  lineId: string;
  banner: string;
  lineText: string;
  coverage: string;
  /** `products.external_id` of the true product, or null when the catalog has none (`none`). */
  trueExternalId: string | null;
  note: string;
}

const RECEIPT_COLUMNS = [
  'line_id',
  'banner',
  'line_text',
  'coverage',
  'catalog_match',
  'true_external_id',
  'note',
];

const COVERAGES = new Set(['in_catalog', 'missing', 'no_barcode', 'unidentified', 'out_of_scope']);

/** Parses `receipt_lines.csv` (P4.20). Throws on a bad header, coverage, duplicate id or a label that disagrees with coverage. */
export function parseReceiptGold(text: string): ReceiptGoldRow[] {
  const [head, ...body] = parseCsv(text);
  if (!head || RECEIPT_COLUMNS.some((c, i) => head[i] !== c)) {
    throw new Error(`gold CSV header must be: ${RECEIPT_COLUMNS.join(',')}`);
  }
  const seen = new Set<string>();
  return body.map((f, n) => {
    const where = `row ${n + 2} (${f[0]})`;
    if (f.length !== RECEIPT_COLUMNS.length) throw new Error(`${where}: ${f.length} fields`);
    const [lineId = '', banner = '', lineText = '', coverage = '', , truth = '', note = ''] = f;
    if (seen.has(lineId)) throw new Error(`${where}: duplicate line_id`);
    seen.add(lineId);
    if (!COVERAGES.has(coverage)) throw new Error(`${where}: coverage "${coverage}"`);
    if (!truth) throw new Error(`${where}: true_external_id is empty (use "none")`);
    if (coverage === 'in_catalog' && truth === 'none') {
      throw new Error(`${where}: in_catalog needs a true product`);
    }
    if ((coverage === 'missing' || coverage === 'out_of_scope') && truth !== 'none') {
      throw new Error(`${where}: ${coverage} can't have a true product`);
    }
    return {
      lineId,
      banner,
      lineText,
      coverage,
      trueExternalId: truth === 'none' ? null : truth,
      note,
    };
  });
}
