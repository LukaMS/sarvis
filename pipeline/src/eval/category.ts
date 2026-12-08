// Scores the name rules (P4.17) against the category gold set and against the products OFF's tags
// already categorised. Pure scoring; the database read is `loadTagCategorised`.
//
// A rule is right when its category and the truth are on one path: equal, or one is an ancestor of
// the other. The gold truth is written at the depth a person is sure of, so "meat-seafood" for a
// product with no cut doesn't fail a rule that says "meat-seafood/beef/ground-beef" only if that
// is a different branch.
import {
  NAME_RULES,
  type NameRule,
  type NameVerdict,
  applyCalibration,
  brandMajority,
  categorizeName,
  ruleKey,
} from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { DatabaseError } from '../errors.ts';
import { RULE_OFF_TAGS } from '../jobs/categorize-tags.ts';
import { type CategoryGoldRow, type Interval, type Split, wilson } from './gold.ts';

/** True when one slug is the other or its ancestor. */
export function compatible(a: string, b: string): boolean {
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

export interface TagCategorised {
  name: string;
  brandId: string | null;
  slug: string;
}

const PAGE = 1000;

/** Every active product whose category came from OFF tags (rule 1), with its category slug. */
export async function loadTagCategorised(db: ServiceClient): Promise<TagCategorised[]> {
  const out: TagCategorised[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from('products')
      .select('name, brand_id, categories(slug)')
      .eq('category_rule', RULE_OFF_TAGS)
      .eq('status', 'active')
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new DatabaseError(`eval: reading categorised products: ${error.message}`);
    for (const r of data) {
      if (r.categories) out.push({ name: r.name, brandId: r.brand_id, slug: r.categories.slug });
    }
    if (data.length < PAGE) break;
  }
  return out;
}

/** The brand ids of the gold products, by barcode. */
export async function loadGoldBrands(
  db: ServiceClient,
  externalIds: string[],
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (let i = 0; i < externalIds.length; i += 100) {
    const { data, error } = await db
      .from('products')
      .select('external_id, brand_id')
      .in('external_id', externalIds.slice(i, i + 100));
    if (error) throw new DatabaseError(`eval: reading gold products: ${error.message}`);
    for (const r of data) if (r.external_id) out.set(r.external_id, r.brand_id);
  }
  return out;
}

/** brand id → category slug → product count, over the tag-categorised products. */
export function brandCounts(rows: readonly TagCategorised[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!r.brandId) continue;
    const m = out.get(r.brandId) ?? new Map<string, number>();
    m.set(r.slug, (m.get(r.slug) ?? 0) + 1);
    out.set(r.brandId, m);
  }
  return out;
}

export interface Tally {
  fired: number;
  correct: number;
  exact: number;
}

const tally = (): Tally => ({ fired: 0, correct: 0, exact: 0 });
function add(t: Tally, truth: string, said: string) {
  t.fired++;
  if (compatible(truth, said)) t.correct++;
  if (truth === said) t.exact++;
}
export const precisionOf = (t: Tally) => (t.fired === 0 ? null : t.correct / t.fired);
export const intervalOf = (t: Tally): Interval => wilson(t.correct, t.fired);

export interface GoldReport {
  split: Split | 'all';
  /** Rows with a truth. */
  labelled: number;
  unknown: number;
  /** Labelled rows a name rule fired on. */
  covered: number;
  byCode: Map<number, Tally>;
  total: Tally;
  /** The rows the brand rule would add where no name rule fired. */
  brand: Tally;
  wrong: { pairId: string; name: string; truth: string; said: string; matched: string }[];
}

export function evaluateGold(
  gold: readonly CategoryGoldRow[],
  split: Split | 'all',
  brandOf: (row: CategoryGoldRow) => { slug: string } | null = () => null,
  rules?: readonly NameRule[],
): GoldReport {
  const rep: GoldReport = {
    split,
    labelled: 0,
    unknown: 0,
    covered: 0,
    byCode: new Map(),
    total: tally(),
    brand: tally(),
    wrong: [],
  };
  for (const row of gold) {
    if (split !== 'all' && row.split !== split) continue;
    if (row.truth === null) {
      rep.unknown++;
      continue;
    }
    rep.labelled++;
    const v = categorizeName(row.name, rules);
    if (v) {
      rep.covered++;
      add(rep.total, row.truth, v.slug);
      const t = rep.byCode.get(v.code) ?? tally();
      add(t, row.truth, v.slug);
      rep.byCode.set(v.code, t);
      if (!compatible(row.truth, v.slug)) {
        rep.wrong.push({
          pairId: row.pairId,
          name: row.name,
          truth: row.truth,
          said: v.slug,
          matched: v.matched,
        });
      }
      continue;
    }
    const b = brandOf(row);
    if (b) {
      add(rep.brand, row.truth, b.slug);
      if (!compatible(row.truth, b.slug)) {
        rep.wrong.push({
          pairId: row.pairId,
          name: row.name,
          truth: row.truth,
          said: b.slug,
          matched: 'brand',
        });
      }
    }
  }
  return rep;
}

const pct = (x: number | null) => (x === null ? '  -  ' : `${(x * 100).toFixed(1)}%`);
const ci = (i: Interval) => `[${(i.lo * 100).toFixed(0)}–${(i.hi * 100).toFixed(0)}]`;

export function formatGold(r: GoldReport): string {
  const lines = [
    `== gold: ${r.split} ==`,
    `labelled ${r.labelled} (+${r.unknown} unknown); a name rule fired on ${r.covered} (${pct(r.labelled ? r.covered / r.labelled : null)})`,
    `name rules: ${r.total.correct}/${r.total.fired} right (${pct(precisionOf(r.total))} ${ci(intervalOf(r.total))}), exact ${r.total.exact}`,
  ];
  for (const [code, t] of [...r.byCode].sort((a, b) => a[0] - b[0])) {
    lines.push(`  code ${code}: ${t.correct}/${t.fired} (${pct(precisionOf(t))})`);
  }
  lines.push(
    `brand rule (where no name rule fired): ${r.brand.correct}/${r.brand.fired} (${pct(precisionOf(r.brand))} ${ci(intervalOf(r.brand))})`,
  );
  for (const w of r.wrong) {
    lines.push(`  WRONG ${w.pairId} "${w.name}" [${w.matched}] said ${w.said}, truth ${w.truth}`);
  }
  return lines.join('\n');
}

export interface AgreementReport {
  products: number;
  fired: Tally;
  byCode: Map<number, Tally>;
  bySlug: Map<string, Tally>;
  /** Examples of disagreements per slug. */
  examples: Map<string, { name: string; truth: string; matched: string }[]>;
}

/** Runs the name rules on products OFF's tags categorised, and counts how often they agree. */
export function evaluateAgreement(rows: readonly TagCategorised[]): AgreementReport {
  const rep: AgreementReport = {
    products: rows.length,
    fired: tally(),
    byCode: new Map(),
    bySlug: new Map(),
    examples: new Map(),
  };
  for (const row of rows) {
    const v: NameVerdict | null = categorizeName(row.name);
    if (!v) continue;
    add(rep.fired, row.slug, v.slug);
    const c = rep.byCode.get(v.code) ?? tally();
    add(c, row.slug, v.slug);
    rep.byCode.set(v.code, c);
    const s = rep.bySlug.get(v.slug) ?? tally();
    add(s, row.slug, v.slug);
    rep.bySlug.set(v.slug, s);
    if (!compatible(row.slug, v.slug)) {
      const ex = rep.examples.get(v.slug) ?? [];
      if (ex.length < 4) ex.push({ name: row.name, truth: row.slug, matched: v.matched });
      rep.examples.set(v.slug, ex);
    }
  }
  return rep;
}

export function formatAgreement(r: AgreementReport, minFired = 5, show = 40): string {
  const lines = [
    `== agreement with OFF tags: ${r.products} categorised products ==`,
    `name rules fired on ${r.fired.fired} (${pct(r.fired.fired / r.products)}), agree on ${r.fired.correct} (${pct(precisionOf(r.fired))}), exact ${r.fired.exact}`,
  ];
  for (const [code, t] of [...r.byCode].sort((a, b) => a[0] - b[0])) {
    lines.push(`  code ${code}: ${t.correct}/${t.fired} (${pct(precisionOf(t))})`);
  }
  const low = [...r.bySlug]
    .filter(([, t]) => t.fired >= minFired && (precisionOf(t) ?? 1) < 0.95)
    .sort((a, b) => (precisionOf(a[1]) ?? 1) - (precisionOf(b[1]) ?? 1))
    .slice(0, show);
  lines.push(`entries under 95% with ${minFired}+ products (${low.length} shown):`);
  for (const [slug, t] of low) {
    const ex = (r.examples.get(slug) ?? []).map((e) => `"${e.name}"→${e.truth}`).join('; ');
    lines.push(`  ${slug}: ${t.correct}/${t.fired} (${pct(precisionOf(t))})  e.g. ${ex}`);
  }
  return lines.join('\n');
}

/** Brand-majority precision on the tag-categorised products themselves (leave one out is not done:
 *  the product's own category is part of its brand's count, so this is an upper bound). */
export function brandAgreement(
  rows: readonly TagCategorised[],
  counts: ReadonlyMap<string, ReadonlyMap<string, number>>,
): Tally {
  const t = tally();
  for (const row of rows) {
    if (!row.brandId) continue;
    const own = new Map(counts.get(row.brandId) ?? []);
    // Leave this product out of its brand's counts.
    own.set(row.slug, (own.get(row.slug) ?? 1) - 1);
    const m = brandMajority(own);
    if (m) add(t, row.slug, m.slug);
  }
  return t;
}

/** Share of a calibrated entry's products that must agree with OFF's tags (D-108). */
export const ENTRY_PRECISION = 0.95;
/** Fewest tag-categorised products an entry needs to be measured at all. */
export const ENTRY_MIN_PRODUCTS = 5;

const ancestors = (slug: string): string[] => {
  const parts = slug.split('/');
  return parts.map((_, i) => parts.slice(0, parts.length - i).join('/'));
};

/**
 * Picks, per entry, the deepest level (its own slug, then its parents) at which at least 95% of the
 * tag-categorised products it wins agree with OFF's tags. An entry with no such level is moved to
 * tier 2 (a keyword that is also an ingredient or a flavour, so it shouldn't beat a product form)
 * and measured again; if it fails there too, or has fewer than 5 products, it is dropped (null).
 * Moving or coarsening an entry hands its products to another entry, so it repeats until nothing
 * changes.
 */
export function calibrateRules(
  rows: readonly TagCategorised[],
  rules: readonly NameRule[] = NAME_RULES,
  maxPasses = 12,
): { calibration: Record<string, string | null>; passes: number } {
  const base = rules.map((r) => ({ ...r, key: ruleKey(r) }));
  let calibration: Record<string, string | null> = {};
  let passes = 0;
  for (; passes < maxPasses; passes++) {
    const applied = applyCalibration(base, calibration);
    const seen = new Map<string, string[]>();
    for (const row of rows) {
      const v = categorizeName(row.name, applied);
      if (!v) continue;
      const list = seen.get(v.key) ?? [];
      list.push(row.slug);
      seen.set(v.key, list);
    }
    const next = { ...calibration };
    for (const rule of base) {
      const tags = seen.get(rule.key);
      if (!tags) continue;
      const demoted = (calibration[rule.key] ?? '').endsWith('@2');
      const suffix = demoted ? '@2' : '';
      let chosen: string | null = null;
      if (tags.length >= ENTRY_MIN_PRODUCTS) {
        for (const candidate of ancestors(rule.slug)) {
          const ok = tags.filter((t) => compatible(t, candidate)).length;
          if (ok / tags.length >= ENTRY_PRECISION) {
            chosen = candidate;
            break;
          }
        }
      }
      if (chosen !== null) {
        if (chosen === rule.slug && !demoted) delete next[rule.key];
        else next[rule.key] = `${chosen}${suffix}`;
      } else if (rule.tier === 1 && !demoted && tags.length >= ENTRY_MIN_PRODUCTS) {
        next[rule.key] = `${rule.slug}@2`;
      } else next[rule.key] = null;
    }
    if (JSON.stringify(next) === JSON.stringify(calibration)) break;
    calibration = next;
  }
  return { calibration, passes };
}

/** The text of `category-rules.calibration.ts` for a calibration, in a stable order. */
export function formatCalibration(calibration: Readonly<Record<string, string | null>>): string {
  const lines = Object.keys(calibration)
    .sort()
    .map((k) => `  '${k}': ${calibration[k] === null ? 'null' : `'${calibration[k]}'`},`);
  return [
    '// Generated by `npm run pipeline -- eval category-calibrate` (P4.17). Do not edit by hand.',
    'export const CATEGORY_RULE_CALIBRATION: Readonly<Record<string, string | null>> = {',
    ...lines,
    '};',
    '',
  ].join('\n');
}
