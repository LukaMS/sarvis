// The categorize-names job (P4.17, D-108): a category from the product's name, for products OFF's
// tags left without one. Free rules only (packages/core/src/category-rules.ts): keywords in English
// and French, each entry calibrated against the products OFF's tags did categorise, so an entry
// that agreed with them less than 95% of the time is coarsened or dropped. The brand-majority rule
// (a brand with 80% of its tagged products in one category) is built but off: it reached 91%.
//
// `read` scans active, non-generic products that have no category, or a name rule's category (rule
// 10–49 or 30), in id order, and returns those whose category would change, so a second run reads
// nothing. It never touches a tag category (rule 1), an AI one (50–59) or a manual one (90+), and a
// name rule that stops matching (an entry was dropped) clears its own category. Locked rows are
// counted as skipped. Only `category_id` and `category_rule` are written.
import {
  type NameRule,
  type NameVerdict,
  RULE_BRAND_MAJORITY,
  brandMajority,
  categorizeName,
} from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';
import { brandCounts, loadTagCategorised } from '../eval/category.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import type { SourceEvent } from '../sources/source.ts';
import { levelOf } from '../taxonomy/assign.ts';
import { CATEGORIZE_TAGS_FIELDS } from './categorize-tags.ts';
import type { Job } from './job.ts';

export const CATEGORIZE_NAMES_JOB_NAME = 'categorize-names';
export const CATEGORIZE_NAMES_JOB_VERSION = '1.0.0';
/** Name rules own the codes from here to `NAME_RULE_MAX`, and the brand rule `RULE_BRAND_MAJORITY`. */
export const NAME_RULE_MIN = 10;
export const NAME_RULE_MAX = 49;
/** The brand rule measured 91% against OFF's tags (< 95%), so it is not applied (D-108). */
export const BRAND_RULE_ENABLED = false;
const SCAN_PAGE = 1000;
const EXAMPLES = 8;

export interface NameRow {
  id: string;
  name: string;
  brand_id: string | null;
  category_id: string | null;
  category_rule: number | null;
  locked_fields: string[];
}

export interface NameItem {
  row: NameRow;
  /** The category to set, or null to clear a name-rule category. */
  categoryId: string | null;
  rule: number | null;
  slug: string | null;
  matched: string | null;
  locked: boolean;
}

export interface NameChange {
  id: string;
  category_id: string | null;
  category_rule: number | null;
  locked: boolean;
}

export interface CategorizeNamesDeps {
  /** Category slug → id. */
  loadCategoryIds(): Promise<Map<string, string>>;
  /** brand id → category slug → tag-categorised products (for the brand rule). */
  loadBrandCounts(): Promise<Map<string, Map<string, number>>>;
  /** Up to `limit` products needing a look with an id above `after`, in id order. */
  scan(after: string | null, limit: number): Promise<NameRow[]>;
  /** Writes the unlocked changes; returns how many rows changed. */
  write(changes: NameChange[]): Promise<number>;
}

const isNameRule = (rule: number | null) =>
  rule !== null &&
  ((rule >= NAME_RULE_MIN && rule <= NAME_RULE_MAX) || rule === RULE_BRAND_MAJORITY);

/** The change a verdict makes to a row, or undefined when there is nothing to do. */
export function decideName(
  row: NameRow,
  verdict: Pick<NameVerdict, 'slug' | 'code'> | null,
  categoryIds: ReadonlyMap<string, string>,
): { categoryId: string | null; rule: number | null } | undefined {
  // Only uncategorised rows and name-rule rows are this job's.
  if (row.category_id !== null && !isNameRule(row.category_rule)) return undefined;
  if (verdict === null) {
    return row.category_id !== null ? { categoryId: null, rule: null } : undefined;
  }
  const categoryId = categoryIds.get(verdict.slug);
  if (!categoryId)
    throw new ConfigurationError(`Name rule points at unknown category ${verdict.slug}.`);
  if (row.category_id === categoryId && row.category_rule === verdict.code) return undefined;
  return { categoryId, rule: verdict.code };
}

const isLocked = (row: NameRow) =>
  row.locked_fields.some((f) => CATEGORIZE_TAGS_FIELDS.includes(f));

export function createCategorizeNamesJob(
  deps: CategorizeNamesDeps,
  opts: { batchSize?: number; brandRule?: boolean; rules?: readonly NameRule[] } = {},
): Job<NameItem, NameChange> {
  const useBrandRule = opts.brandRule ?? BRAND_RULE_ENABLED;
  let categoryIds = new Map<string, string>();
  let brandSlugs = new Map<string, string>();
  let tally = emptyTally();

  const verdictOf = (row: NameRow): Pick<NameVerdict, 'slug' | 'code' | 'matched'> | null => {
    const byName = categorizeName(row.name, opts.rules);
    if (byName) return byName;
    const slug = row.brand_id ? brandSlugs.get(row.brand_id) : undefined;
    return slug ? { slug, code: RULE_BRAND_MAJORITY, matched: 'brand' } : null;
  };

  return {
    name: CATEGORIZE_NAMES_JOB_NAME,
    version: CATEGORIZE_NAMES_JOB_VERSION,
    batchSize: opts.batchSize ?? 500,

    async prepare(ctx) {
      tally = emptyTally();
      categoryIds = await deps.loadCategoryIds();
      if (categoryIds.size === 0)
        throw new ConfigurationError('No categories: seed the taxonomy first.');
      brandSlugs = new Map();
      if (useBrandRule) {
        for (const [brand, counts] of await deps.loadBrandCounts()) {
          const m = brandMajority(counts);
          if (m) brandSlugs.set(brand, m.slug);
        }
      }
      ctx.log.info('Name rules ready.', { categories: categoryIds.size, brands: brandSlugs.size });
    },

    async read(after, limit) {
      const out: NameItem[] = [];
      let cursor = after;
      for (;;) {
        const page = await deps.scan(cursor, SCAN_PAGE);
        for (const row of page) {
          const verdict = verdictOf(row);
          const d = decideName(row, verdict, categoryIds);
          if (d === undefined) continue;
          out.push({
            row,
            categoryId: d.categoryId,
            rule: d.rule,
            slug: d.categoryId === null ? null : (verdict?.slug ?? null),
            matched: verdict?.matched ?? null,
            locked: isLocked(row),
          });
          if (out.length === limit) return out;
        }
        if (page.length < SCAN_PAGE) return out;
        cursor = page[page.length - 1]!.id;
      }
    },

    idOf: (item) => item.row.id,

    work(items) {
      const changes = items.map((i) => {
        count(tally, i);
        return { id: i.row.id, category_id: i.categoryId, category_rule: i.rule, locked: i.locked };
      });
      return { changes, unchanged: 0 };
    },

    async write(changes): Promise<UpsertCounts> {
      const open = changes.filter((c) => !c.locked);
      const updated = open.length > 0 ? await deps.write(open) : 0;
      return {
        ...emptyUpsertCounts(),
        updated,
        unchanged: open.length - updated,
        skipped_locked: changes.length - open.length,
      };
    },

    finish: () => [summaryEvent(tally)],
  };
}

interface Tally {
  set: number;
  cleared: number;
  locked: number;
  byRule: Record<string, number>;
  byLevel: [number, number, number];
  byAisle: Record<string, number>;
  examples: { name: string; slug: string | null; matched: string | null }[];
}

function emptyTally(): Tally {
  return {
    set: 0,
    cleared: 0,
    locked: 0,
    byRule: {},
    byLevel: [0, 0, 0],
    byAisle: {},
    examples: [],
  };
}

function count(t: Tally, i: NameItem) {
  if (i.locked) t.locked++;
  if (i.categoryId === null) t.cleared++;
  else if (i.slug) {
    t.set++;
    const rule = String(i.rule);
    t.byRule[rule] = (t.byRule[rule] ?? 0) + 1;
    t.byLevel[levelOf(i.slug) as 0 | 1 | 2]++;
    const aisle = i.slug.split('/')[0]!;
    t.byAisle[aisle] = (t.byAisle[aisle] ?? 0) + 1;
  }
  if (t.examples.length < EXAMPLES) {
    t.examples.push({ name: i.row.name, slug: i.slug, matched: i.matched });
  }
}

function summaryEvent(t: Tally): SourceEvent {
  return {
    severity: 'info',
    eventType: 'categorize_names_summary',
    message: `Name rules: ${t.set} set, ${t.cleared} cleared, ${t.locked} locked.`,
    details: {
      set: t.set,
      cleared: t.cleared,
      locked: t.locked,
      by_rule: t.byRule,
      by_level: { aisle: t.byLevel[0], group: t.byLevel[1], leaf: t.byLevel[2] },
      by_aisle: t.byAisle,
      examples: t.examples,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The dev database.

/** The job's reads and writes on the dev database. */
export function supabaseCategorizeNamesDeps(db: ServiceClient): CategorizeNamesDeps {
  return {
    async loadCategoryIds() {
      const out = new Map<string, string>();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db
          .from('categories')
          .select('id, slug')
          .order('id')
          .range(from, from + 999);
        if (error) throw new DatabaseError(error.message, error);
        for (const c of data) out.set(c.slug, c.id);
        if (data.length < 1000) break;
      }
      return out;
    },
    async loadBrandCounts() {
      return brandCounts(await loadTagCategorised(db));
    },
    async scan(after, limit) {
      let q = db
        .from('products')
        .select('id, name, brand_id, category_id, category_rule, locked_fields')
        .eq('status', 'active')
        .eq('is_generic', false)
        .or(
          `category_id.is.null,and(category_rule.gte.${NAME_RULE_MIN},category_rule.lte.${NAME_RULE_MAX}),category_rule.eq.${RULE_BRAND_MAJORITY}`,
        )
        .order('id')
        .limit(limit);
      if (after !== null) q = q.gt('id', after);
      const { data, error } = await q;
      if (error) throw new DatabaseError(error.message, error);
      return data.map((r) => ({ ...r, locked_fields: r.locked_fields ?? [] }));
    },
    async write(changes) {
      const { data, error } = await db.rpc('set_product_categories', {
        ids: changes.map((c) => c.id),
        category_ids: changes.map((c) => c.category_id) as string[],
        rules: changes.map((c) => c.category_rule ?? 0),
      });
      if (error) throw new DatabaseError(`Setting categories failed: ${error.message}`, error);
      return data.length;
    },
  };
}
