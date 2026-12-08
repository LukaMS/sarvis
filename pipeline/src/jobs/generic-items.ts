// The generic-items job (P4.28, D-107): writes the seed list (generic-items-list.ts) as products
// with `is_generic = true`: no GTIN, no brand, a sold-loose leaf category, an English and a French
// name, and receipt spellings in `aliases`.
//
// Rows are keyed `(sarvis-derived, generic:<key>)`. Items are the seeds that have no row or whose
// row differs from the seed; `read` returns only those, in key order, so a second run reads
// nothing. New rows are approved on insert (`decision_method = auto`): the list is reference data
// like the taxonomy. A stored row an admin changed (rejected, merged, not approved) is never
// touched, and a column named in `locked_fields` is never rewritten.
import { type ServiceClient } from '../db/client.ts';
import { type AnyRow, insertChunked, selectIn, updateById } from '../db/query.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import type { SourceEvent } from '../sources/source.ts';
import {
  GENERIC_ITEMS,
  GENERIC_ITEMS_METHOD_VERSION,
  GENERIC_ITEMS_SOURCE_URL,
  GENERIC_ITEMS_VERSION,
  type GenericItemSeed,
} from './generic-items-list.ts';
import type { Job, JobContext } from './job.ts';

export const GENERIC_ITEMS_JOB_NAME = 'generic-items';
export const GENERIC_ITEMS_EXTERNAL_PREFIX = 'generic:';
/** The `fetched_at` of the list: when it was written, so a re-run doesn't move it. */
export const GENERIC_ITEMS_FETCHED_AT = '2026-12-08T00:00:00Z';

export interface CategoryRow {
  id: string;
  slug: string;
  level: number;
  sold_loose: boolean;
}

export interface StoredGeneric {
  id: string;
  external_id: string;
  name: string;
  name_fr: string | null;
  aliases: string[];
  category_id: string | null;
  is_generic: boolean;
  gtin: string | null;
  brand_id: string | null;
  status: string;
  review_status: string;
  locked_fields: string[];
}

export interface GenericItem {
  seed: GenericItemSeed;
  categoryId: string;
  stored: StoredGeneric | null;
}

export type GenericChange = GenericItem;

export interface GenericItemsDeps {
  /** Categories by slug (any level). */
  loadCategories(slugs: readonly string[]): Promise<CategoryRow[]>;
  /** The rows under the job's source whose `external_id` starts with `generic:`. */
  loadStored(ctx: JobContext): Promise<StoredGeneric[]>;
  /** Inserts new items and updates the changed ones; returns what it did. */
  write(
    items: readonly { item: GenericItem; patch: AnyRow | null }[],
    ctx: JobContext,
  ): Promise<UpsertCounts>;
}

const externalId = (key: string) => `${GENERIC_ITEMS_EXTERNAL_PREFIX}${key}`;

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** The columns of a stored row that differ from the seed (locked ones left out). */
export function diffGeneric(stored: StoredGeneric, seed: GenericItemSeed, categoryId: string) {
  const locked = new Set(stored.locked_fields);
  const patch: AnyRow = {};
  if (stored.name !== seed.name && !locked.has('name')) patch.name = seed.name;
  if (stored.name_fr !== seed.nameFr && !locked.has('name_fr')) patch.name_fr = seed.nameFr;
  if (!sameList(stored.aliases, seed.aliases) && !locked.has('aliases')) {
    patch.aliases = [...seed.aliases];
  }
  if (stored.category_id !== categoryId && !locked.has('category_id')) {
    patch.category_id = categoryId;
  }
  if (!stored.is_generic) patch.is_generic = true;
  return patch;
}

/** An admin decision on the row freezes it against the seed. */
export const isFrozen = (s: StoredGeneric) =>
  s.status !== 'active' || s.review_status !== 'approved';

/** Throws unless every seed is well formed against the taxonomy. */
export function checkSeeds(
  seeds: readonly GenericItemSeed[],
  cats: ReadonlyMap<string, CategoryRow>,
) {
  const keys = new Set<string>();
  for (const s of seeds) {
    if (keys.has(s.key)) throw new ConfigurationError(`Generic item ${s.key} appears twice.`);
    keys.add(s.key);
    const c = cats.get(s.category);
    if (!c) throw new ConfigurationError(`Generic item ${s.key}: no category ${s.category}.`);
    if (c.level !== 2 || !c.sold_loose) {
      throw new ConfigurationError(
        `Generic item ${s.key}: ${s.category} is not a sold-loose leaf.`,
      );
    }
  }
}

export function createGenericItemsJob(
  deps: GenericItemsDeps,
  opts: { seeds?: readonly GenericItemSeed[]; batchSize?: number } = {},
): Job<GenericItem, GenericChange> {
  const seeds = [...(opts.seeds ?? GENERIC_ITEMS)].sort((a, b) => (a.key < b.key ? -1 : 1));
  let todo: GenericItem[] = [];
  let patches = new Map<string, AnyRow | null>();
  let tally = { new: 0, changed: 0, frozen: 0, current: 0 };

  return {
    name: GENERIC_ITEMS_JOB_NAME,
    version: GENERIC_ITEMS_VERSION,
    batchSize: opts.batchSize ?? 200,

    async prepare(ctx) {
      tally = { new: 0, changed: 0, frozen: 0, current: 0 };
      patches = new Map();
      const cats = new Map(
        (await deps.loadCategories([...new Set(seeds.map((s) => s.category))])).map((c) => [
          c.slug,
          c,
        ]),
      );
      checkSeeds(seeds, cats);
      const stored = new Map((await deps.loadStored(ctx)).map((r) => [r.external_id, r]));
      todo = [];
      for (const seed of seeds) {
        const categoryId = cats.get(seed.category)!.id;
        const row = stored.get(externalId(seed.key)) ?? null;
        if (!row) {
          tally.new++;
          patches.set(seed.key, null);
          todo.push({ seed, categoryId, stored: null });
          continue;
        }
        if (isFrozen(row)) {
          tally.frozen++;
          continue;
        }
        const patch = diffGeneric(row, seed, categoryId);
        if (Object.keys(patch).length === 0) {
          tally.current++;
          continue;
        }
        tally.changed++;
        patches.set(seed.key, patch);
        todo.push({ seed, categoryId, stored: row });
      }
    },

    async read(after, limit) {
      return todo.filter((i) => after === null || i.seed.key > after).slice(0, limit);
    },

    idOf: (item) => item.seed.key,

    work(items) {
      return { changes: items, unchanged: 0 };
    },

    write: (changes, ctx) =>
      deps.write(
        changes.map((item) => ({ item, patch: patches.get(item.seed.key) ?? null })),
        ctx,
      ),

    finish: (): SourceEvent[] => [
      {
        severity: 'info',
        eventType: 'generic_items_summary',
        message:
          `${seeds.length} generic item(s) in the list: ${tally.new} new, ${tally.changed} changed, ` +
          `${tally.current} current, ${tally.frozen} left alone (an admin decided).`,
        details: { ...tally, list_version: GENERIC_ITEMS_VERSION },
      },
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// The dev database.

const STORED_COLUMNS =
  'id, external_id, name, name_fr, aliases, category_id, is_generic, gtin, brand_id, status, review_status, locked_fields';
const fail = (error: { message: string }) => new DatabaseError(error.message, error);

export function supabaseGenericItemsDeps(db: ServiceClient): GenericItemsDeps {
  return {
    async loadCategories(slugs) {
      const rows = await selectIn(db, 'categories', 'id, slug, level, sold_loose', 'slug', slugs);
      return rows as unknown as CategoryRow[];
    },

    async loadStored(ctx) {
      const out: StoredGeneric[] = [];
      for (let page = 0; ; page++) {
        const { data, error } = await db
          .from('products')
          .select(STORED_COLUMNS)
          .eq('source_id', ctx.source.id)
          .like('external_id', `${GENERIC_ITEMS_EXTERNAL_PREFIX}%`)
          .order('id')
          .range(page * 1000, page * 1000 + 999);
        if (error) throw fail(error);
        out.push(...(data as unknown as StoredGeneric[]));
        if (data.length < 1000) return out;
      }
    },

    async write(items, ctx) {
      const counts = emptyUpsertCounts();
      const prov = {
        source_id: ctx.source.id,
        source_url: GENERIC_ITEMS_SOURCE_URL,
        fetched_at: GENERIC_ITEMS_FETCHED_AT,
        method: 'derived',
        method_version: GENERIC_ITEMS_METHOD_VERSION,
        ingestion_run_id: ctx.runId,
      };
      const fresh = items.filter((i) => i.patch === null);
      if (fresh.length > 0) {
        const now = new Date().toISOString();
        const rows = fresh.map(({ item }) => ({
          external_id: externalId(item.seed.key),
          name: item.seed.name,
          name_fr: item.seed.nameFr,
          aliases: [...item.seed.aliases],
          category_id: item.categoryId,
          category_rule: 90,
          is_generic: true,
          gtin: null,
          brand_id: null,
          brand_text: null,
          status: 'active',
          review_status: 'approved',
          decision_method: 'auto',
          reviewed_at: now,
          ...prov,
        }));
        const out = await insertChunked(db, 'products', rows, 'id');
        if (out.errors.length > 0) {
          throw new DatabaseError(
            `Generic item ${out.errors[0]!.row.external_id} not written: ${out.errors[0]!.message}`,
          );
        }
        counts.inserted += out.inserted.length;
      }
      const changed = items.flatMap((i) =>
        i.patch !== null && i.item.stored
          ? [{ id: i.item.stored.id, patch: { ...i.patch, ...prov } }]
          : [],
      );
      if (changed.length > 0) {
        const errors = await updateById(db, 'products', changed);
        if (errors.length > 0)
          throw new DatabaseError(`Generic item not updated: ${errors[0]!.message}`);
        counts.updated += changed.length;
      }
      return counts;
    },
  };
}
