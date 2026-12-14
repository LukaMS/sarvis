// The link-brands job (P4.13, D-101): OFF brand strings become brands, and products get
// `brand_id`.
//
// `prepare` loads every brand, the companies that share a Wikidata item with one, the brands with
// an approved current owner, and the OFF brand strings (for display names). It builds a resolver
// that turns a brand key (D-096) into a target, in this order:
//
//   1. seeded: a key in the P4.12 or P4.25 seed lists goes to the seeded brand (D-099);
//   2. name: a usable brand whose name has the key (IGNORED_KEYS drop wrong ones, D-100);
//   2b. rejected: a brand an admin rejected, by its name or an alias (P5B.15, D-153). A rejected
//      brand means "this string is not a brand" and stays the answer for its key: the product
//      gets no brand (one linked to a brand gets `brand_id` null), and no replacement is made;
//   3. merged: a merged brand's name or alias, read as its target's (a new spelling for it);
//   4. alias: a usable brand with the key among its aliases. When that brand shares a Wikidata item
//      with a company and carries its name ("Mondelez International"), the key becomes its own
//      brand with an owner edge to that company (review H-2), unless the key is a form of the
//      company's own name (namesCompany: "Mondelez", "Pepsi");
//   5. otherwise a new brand, named after the commonest OFF spelling.
//
// "Usable" means approved and active or defunct, or an OFF-derived brand the job wrote. Legacy and
// pending Wikidata brands are never linked to (D-077, the P4.25 audit).
//
// `read` pages through the OFF products with a `brand_text` (the bulk import's `off` and the
// on-scan lookup's `off-api`, P4B.7), in id order, picks the part that
// names the product (`pickBrandPart`: the first part with an owned brand, else the first part)
// and returns those whose `brand_id` would change, so a second run reads nothing. A product on a
// brand with a Wikidata item stays there unless a seed, a merge or a rejection moves it, when
// that brand still carries the key or the new target came only through an alias (`stays`, D-158).
// `write` handles
// a batch in order: new brands (source `off`, auto-approved, D-054), their owner edges (source
// `wikidata`, auto-approved as the Wikidata match already is), new spellings on existing brands
// (aliases appended and locked), then the products, through `set_product_brands`. A product whose
// `brand_id` is locked is counted as skipped. A product with no brand key is left alone.
//
// linkLookupBrand (P4B.7, D-122) runs the same resolver for one product the on-scan lookup just
// stored, on the few brands `brand_link_candidates` returns, and links it only when the key
// reaches an existing brand: it writes no brand, spelling or edge (the job does that later).
import { createHash } from 'node:crypto';

import {
  BrandOwnershipEdgeRecordSchema,
  BrandRecordSchema,
  type BrandCount,
  brandKeyRaw,
  brandKeys,
  clusterBrands,
  pickBrandPart,
  slugify,
  uniqueSlug,
} from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import type { WriteResult } from '../db/keyed.ts';
import { selectIn } from '../db/query.ts';
import { brandOwnershipWriter, brandWriter } from '../db/writers/ownership.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import type { SourceEvent } from '../sources/source.ts';
import { writeAudit } from './admin-writes.ts';
import { BRANDS as SEED_BRANDS, type BrandSeed } from './brand-list.ts';
import { FIX_BRANDS, IGNORED_KEYS } from './brand-fix-list.ts';
import type { Job, JobContext } from './job.ts';

export const LINK_BRANDS_JOB_NAME = 'link-brands';
export const LINK_BRANDS_JOB_VERSION = '1.2.0';
/** `method_version` of every row the job writes (PLAN Phase 4 rules). */
export const BRAND_RESOLVER_VERSION = `brand-resolver@${LINK_BRANDS_JOB_VERSION}`;
export const OFF_SOURCE_KEY = 'off';
/** The on-scan OFF API lookup's source (sources/off/api.ts OFF_API_KEY; not imported: a cycle). */
export const OFF_LOOKUP_SOURCE_KEY = 'off-api';
export const WIKIDATA_SOURCE_KEY = 'wikidata';
/** Products per scan page (PostgREST returns at most 1,000 rows). */
const SCAN_PAGE = 1000;
const EXAMPLES = 5;

// ---------------------------------------------------------------------------------------------
// Rows.

export interface LinkBrandRow {
  id: string;
  slug: string;
  name: string;
  aliases: string[];
  wikidata_qid: string | null;
  status: string;
  merged_into_id: string | null;
  review_status: string;
  source_id: string;
  locked_fields: string[];
  fetched_at: string;
}

export interface LinkCompanyRow {
  id: string;
  slug: string;
  name: string;
  aliases: string[];
  wikidata_qid: string | null;
  review_status: string;
}

/** A stored `owner` edge of a brand (any status), so an owner edge is never written twice. */
export interface LinkEdgeRow {
  brand_id: string;
  company_id: string;
}

export interface LinkProductRow {
  id: string;
  external_id: string;
  brand_text: string;
  brand_id: string | null;
  locked_fields: string[];
  fetched_at: string;
}

// ---------------------------------------------------------------------------------------------
// The resolver (pure).

export type Via = 'seed' | 'name' | 'merged' | 'alias';

/** A brand an admin rejected: `review_status` (the review RPC) or `status` (DATA_MODEL). */
export const isRejectedBrand = (b: Pick<LinkBrandRow, 'status' | 'review_status'>) =>
  b.review_status === 'rejected' || b.status === 'rejected';

export type Target =
  | {
      kind: 'brand';
      brand: LinkBrandRow;
      via: Via;
      /** The key is new to the brand: add the spelling as an alias. */
      addSpelling: boolean;
      /** An owner edge the brand still needs (an OFF brand split from a company-named brand). */
      needEdge: LinkCompanyRow | null;
    }
  /** The key belongs to a rejected brand: no brand (D-153). */
  | { kind: 'none'; rejected: LinkBrandRow }
  | {
      kind: 'new';
      key: string;
      /** The company a split brand is owned by (review H-2); null for a plain new brand. */
      owner: LinkCompanyRow | null;
      /** The company-named brand whose alias the key came through. */
      from: LinkBrandRow | null;
    };

export interface ResolverInput {
  brands: readonly LinkBrandRow[];
  /** Companies sharing a Wikidata item with a brand. */
  companies: readonly LinkCompanyRow[];
  /** Brands with an approved current owner (`brand_current_owner`). */
  ownedBrandIds: ReadonlySet<string>;
  /** Stored `owner` edges of the OFF-derived brands. */
  edges: readonly LinkEdgeRow[];
  offSourceId: string;
  /** Seeded key → brand slug (seedKeys()). */
  seeded: ReadonlyMap<string, string>;
  ignored: Readonly<Record<string, readonly string[]>>;
}

export interface Resolver {
  resolve(key: string): Target;
  /**
   * Whether a product on `currentId` keeps it although its key resolves to `target` (D-158,
   * P6.18): the current brand is usable and has a Wikidata item, the target isn't a seed, a merge
   * or a rejection, and either the current brand still carries the key (by name or alias, after
   * IGNORED_KEYS) or the target was reached only through an alias (a split brand included).
   */
  stays(currentId: string | null, key: string, target: Target): boolean;
  /** Whether a key resolves to a brand that has, or will get, an owner (the pick rule). */
  isOwned(key: string): boolean;
  /** Keys whose chosen tier held more than one brand. */
  ambiguous: Map<string, string[]>;
}

/** Seeded key → slug from the P4.12 and P4.25 lists; throws when two slugs claim one key. */
export function seedKeys(lists: readonly (readonly BrandSeed[])[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const list of lists) {
    for (const b of list) {
      for (const s of [b.name, ...b.spellings]) {
        const k = brandKeyRaw(s);
        if (!k) continue;
        const had = out.get(k);
        if (had && had !== b.slug) {
          throw new ConfigurationError(`Seeded key ${k} names both ${had} and ${b.slug}.`);
        }
        out.set(k, b.slug);
      }
    }
  }
  return out;
}

const keysOf = (name: string, aliases: readonly string[]) =>
  new Set([name, ...aliases].map(brandKeyRaw).filter(Boolean));

const LINKABLE_STATUSES = new Set(['active', 'defunct']);

/**
 * Whether an alias key is a form of the company's own name rather than a brand it owns: one key
 * starts with the other ("Mondelez" and "Mondelez International", "Pepsi" and "PepsiCo"). The
 * company-named brand and its company share a Wikidata item, so they carry the same aliases, and
 * only the shape of the key tells "Mondelez" from "Cadbury".
 */
export function namesCompany(key: string, names: readonly string[]): boolean {
  return names.some((n) => {
    const k = brandKeyRaw(n);
    return k !== '' && (k.startsWith(key) || key.startsWith(k));
  });
}

export function createResolver(input: ResolverInput): Resolver {
  const byId = new Map(input.brands.map((b) => [b.id, b]));
  const bySlug = new Map(input.brands.map((b) => [b.slug, b]));
  const companyByQid = new Map(
    input.companies.filter((c) => c.wikidata_qid).map((c) => [c.wikidata_qid!, c]),
  );
  const isOff = (b: LinkBrandRow) => b.source_id === input.offSourceId;
  const usable = (b: LinkBrandRow) =>
    LINKABLE_STATUSES.has(b.status) &&
    (b.review_status === 'approved' || (isOff(b) && b.review_status === 'pending'));
  /** A brand, or the brand a merge points at; null when neither is usable. */
  const live = (b: LinkBrandRow | undefined): LinkBrandRow | null => {
    for (let hops = 0; b && hops < 5; hops++) {
      if (b.status === 'merged') b = b.merged_into_id ? byId.get(b.merged_into_id) : undefined;
      else return usable(b) ? b : null;
    }
    return null;
  };
  const companyOf = (b: LinkBrandRow) =>
    b.wikidata_qid ? (companyByQid.get(b.wikidata_qid) ?? null) : null;

  const names = new Map<string, LinkBrandRow[]>();
  const merged = new Map<string, LinkBrandRow[]>();
  const rejected = new Map<string, LinkBrandRow[]>();
  const aliases = new Map<string, LinkBrandRow[]>();
  const push = (m: Map<string, LinkBrandRow[]>, k: string, b: LinkBrandRow) => {
    const list = m.get(k) ?? [];
    if (!list.includes(b)) list.push(b);
    m.set(k, list);
  };
  const brandKeySets = new Map<string, Set<string>>();
  for (const b of input.brands) {
    const keys = keysOf(b.name, b.aliases);
    brandKeySets.set(b.id, keys);
    if (b.status === 'merged') {
      const target = live(b);
      if (target) for (const k of keys) push(merged, k, target);
      continue;
    }
    if (isRejectedBrand(b)) {
      for (const k of keys) push(rejected, k, b);
      continue;
    }
    if (!usable(b)) continue;
    const nameKey = brandKeyRaw(b.name);
    if (nameKey) push(names, nameKey, b);
    for (const k of keys) if (k !== nameKey) push(aliases, k, b);
  }
  const edgeSet = new Set(input.edges.map((e) => `${e.brand_id}:${e.company_id}`));

  const ambiguous = new Map<string, string[]>();
  const best = (key: string, list: readonly LinkBrandRow[]): LinkBrandRow => {
    const sorted = [...list].sort(
      (a, b) =>
        Number(input.ownedBrandIds.has(b.id)) - Number(input.ownedBrandIds.has(a.id)) ||
        Number(b.status === 'active') - Number(a.status === 'active') ||
        (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
    );
    if (sorted.length > 1)
      ambiguous.set(
        key,
        sorted.map((b) => b.slug),
      );
    return sorted[0]!;
  };
  const notIgnored = (key: string, list: readonly LinkBrandRow[] | undefined) => {
    const drop = input.ignored[key] ?? [];
    return (list ?? []).filter((b) => !drop.includes(b.slug));
  };

  /** The company a key splits off to (step 4), or null. */
  const splitOwner = (key: string): { owner: LinkCompanyRow; from: LinkBrandRow } | null => {
    const list = notIgnored(key, aliases.get(key));
    if (list.length === 0 || list.some((b) => !companyOf(b))) return null;
    const from = best(key, list);
    const owner = companyOf(from)!;
    if (owner.review_status !== 'approved') return null;
    if (namesCompany(key, [from.name, owner.name])) return null;
    return { owner, from };
  };

  const brandTarget = (b: LinkBrandRow, via: Via, key: string): Target => {
    let needEdge: LinkCompanyRow | null = null;
    if (isOff(b) && via === 'name') {
      const split = splitOwner(key);
      if (split && !edgeSet.has(`${b.id}:${split.owner.id}`)) needEdge = split.owner;
    }
    const addSpelling = !(brandKeySets.get(b.id)?.has(key) ?? false);
    return { kind: 'brand', brand: b, via, addSpelling, needEdge };
  };

  const memo = new Map<string, Target>();
  const resolve = (key: string): Target => {
    const hit = memo.get(key);
    if (hit) return hit;
    let t: Target;
    const seededSlug = input.seeded.get(key);
    const seededRow = seededSlug ? live(bySlug.get(seededSlug)) : null;
    if (seededSlug && !seededRow) {
      throw new ConfigurationError(`Seeded brand ${seededSlug} is missing or not approved.`);
    }
    const byName = notIgnored(key, names.get(key));
    const byMerge = notIgnored(key, merged.get(key));
    const byAlias = notIgnored(key, aliases.get(key));
    const byReject = rejected.get(key) ?? [];
    if (seededRow) t = brandTarget(seededRow, 'seed', key);
    else if (byName.length > 0) t = brandTarget(best(key, byName), 'name', key);
    else if (byReject.length > 0) {
      t = { kind: 'none', rejected: [...byReject].sort((a, b) => (a.slug < b.slug ? -1 : 1))[0]! };
    } else if (byMerge.length > 0) t = brandTarget(best(key, byMerge), 'merged', key);
    else if (byAlias.length > 0) {
      const split = splitOwner(key);
      if (split) t = { kind: 'new', key, owner: split.owner, from: split.from };
      else {
        // A real brand's alias wins over a company-named one.
        const plain = byAlias.filter((b) => !companyOf(b));
        t = brandTarget(best(key, plain.length > 0 ? plain : byAlias), 'alias', key);
      }
    } else t = { kind: 'new', key, owner: null, from: null };
    memo.set(key, t);
    return t;
  };

  const stays = (currentId: string | null, key: string, t: Target): boolean => {
    if (!currentId || t.kind === 'none') return false;
    if (t.kind === 'brand' && (t.via === 'seed' || t.via === 'merged')) return false;
    const cur = byId.get(currentId);
    if (!cur?.wikidata_qid || cur.status === 'merged' || !usable(cur)) return false;
    const carries =
      notIgnored(key, names.get(key)).includes(cur) ||
      notIgnored(key, aliases.get(key)).includes(cur);
    const aliasOnly = t.kind === 'new' ? t.owner !== null : t.via === 'alias';
    return carries || aliasOnly;
  };

  return {
    resolve,
    stays,
    isOwned(key) {
      const t = resolve(key);
      if (t.kind === 'none') return false;
      return t.kind === 'new'
        ? t.owner !== null
        : input.ownedBrandIds.has(t.brand.id) || t.needEdge !== null;
    },
    ambiguous,
  };
}

/** The slug of a new brand: from its display name (DATA_MODEL §1.3), else a hash of the key. */
export function newBrandSlug(name: string, key: string, taken: ReadonlySet<string>): string {
  const base =
    slugify(name) || `brand-${createHash('sha256').update(key).digest('hex').slice(0, 10)}`;
  return uniqueSlug(base, taken);
}

// ---------------------------------------------------------------------------------------------
// The job.

export interface LinkItem {
  row: LinkProductRow;
  key: string;
  /** The part as written. */
  text: string;
  target: Target;
  locked: boolean;
}

export type LinkChange = LinkItem;

export interface NewBrand {
  key: string;
  slug: string;
  name: string;
  /** A product carrying the spelling: the evidence URL and time. */
  product: LinkProductRow;
}

export interface OwnerEdge {
  brandSlug: string;
  owner: LinkCompanyRow;
  /** The company-named brand the alias came from (its Wikidata item is the evidence). */
  from: LinkBrandRow | null;
}

export interface LinkBrandsDeps {
  offSourceId(): Promise<string>;
  loadBrands(): Promise<LinkBrandRow[]>;
  /** Companies with one of these Wikidata items. */
  loadCompanies(qids: readonly string[]): Promise<LinkCompanyRow[]>;
  ownedBrandIds(): Promise<Set<string>>;
  /** `owner` edges of the brands from this source. */
  loadEdges(sourceId: string): Promise<LinkEdgeRow[]>;
  brandStrings(): Promise<BrandCount[]>;
  /** OFF products (bulk and looked up) with a `brand_text`, id above `after`, in id order. */
  scan(after: string | null, limit: number): Promise<LinkProductRow[]>;
  /** Writes new brands (auto-approved); returns slug → id. */
  writeBrands(brands: readonly NewBrand[], ctx: JobContext): Promise<Map<string, string>>;
  writeEdges(edges: readonly OwnerEdge[], ctx: JobContext): Promise<void>;
  /** Appends a spelling to an existing brand's aliases and locks them; false if the row is gone. */
  addSpelling(brand: LinkBrandRow, spelling: string, ctx: JobContext): Promise<boolean>;
  /** Sets brand_id on unlocked rows; returns how many changed. */
  linkProducts(pairs: readonly { id: string; brandId: string }[]): Promise<number>;
  /** Clears brand_id on unlocked rows (a rejected brand's key, D-153); returns how many changed. */
  unlinkProducts(ids: readonly string[]): Promise<number>;
}

interface Tally {
  products: number;
  byVia: Record<Via | 'new' | 'split' | 'rejected', number>;
  locked: number;
  newBrands: Set<string>;
  splits: Set<string>;
  spellings: Set<string>;
  examples: { external_id: string; text: string; target: string }[];
}

const emptyTally = (): Tally => ({
  products: 0,
  byVia: { seed: 0, name: 0, merged: 0, alias: 0, new: 0, split: 0, rejected: 0 },
  locked: 0,
  newBrands: new Set(),
  splits: new Set(),
  spellings: new Set(),
  examples: [],
});

export function createLinkBrandsJob(
  deps: LinkBrandsDeps,
  opts: {
    batchSize?: number;
    seeded?: ReadonlyMap<string, string>;
    ignored?: Readonly<Record<string, readonly string[]>>;
  } = {},
): Job<LinkItem, LinkChange> {
  let resolver: Resolver | null = null;
  let names = new Map<string, string>();
  let taken = new Set<string>();
  /** New brands written this run: key → id, and slug. */
  let created = new Map<string, { id: string; slug: string }>();
  let edged = new Set<string>();
  let spelled = new Set<string>();
  let tally = emptyTally();
  /** Products that stayed on their brand under `stays` (D-158). */
  let kept = 0;

  /** The brand_id a target gives: null for a rejected key, undefined for a brand not yet made. */
  const targetId = (t: Target): string | null | undefined =>
    t.kind === 'brand' ? t.brand.id : t.kind === 'none' ? null : created.get(t.key)?.id;

  return {
    name: LINK_BRANDS_JOB_NAME,
    version: LINK_BRANDS_JOB_VERSION,
    batchSize: opts.batchSize ?? 500,

    async prepare(ctx) {
      tally = emptyTally();
      kept = 0;
      created = new Map();
      edged = new Set();
      spelled = new Set();
      const offSourceId = await deps.offSourceId();
      const brands = await deps.loadBrands();
      const qids = [...new Set(brands.flatMap((b) => (b.wikidata_qid ? [b.wikidata_qid] : [])))];
      resolver = createResolver({
        brands,
        companies: await deps.loadCompanies(qids),
        ownedBrandIds: await deps.ownedBrandIds(),
        edges: await deps.loadEdges(offSourceId),
        offSourceId,
        seeded: opts.seeded ?? seedKeys([SEED_BRANDS, FIX_BRANDS]),
        ignored: opts.ignored ?? IGNORED_KEYS,
      });
      // Every seeded key must resolve before anything is written.
      for (const k of (opts.seeded ?? seedKeys([SEED_BRANDS, FIX_BRANDS])).keys()) {
        resolver.resolve(k);
      }
      names = new Map(clusterBrands(await deps.brandStrings()).map((c) => [c.key, c.name]));
      taken = new Set(brands.map((b) => b.slug));
      ctx.log.info('Brands loaded.', { brands: brands.length, keys: names.size });
    },

    async read(after, limit) {
      if (!resolver) throw new ConfigurationError('link-brands read before prepare.');
      const r = resolver;
      const out: LinkItem[] = [];
      let cursor = after;
      for (;;) {
        const page = await deps.scan(cursor, SCAN_PAGE);
        for (const row of page) {
          const pick = pickBrandPart(row.brand_text, (k) => r.isOwned(k));
          if (!pick) continue;
          const target = r.resolve(pick.key);
          const id = targetId(target);
          if (id !== undefined && id === row.brand_id) continue;
          if (r.stays(row.brand_id, pick.key, target)) {
            kept++;
            continue;
          }
          out.push({
            row,
            key: pick.key,
            text: pick.text,
            target,
            locked: row.locked_fields.includes('brand_id'),
          });
          if (out.length === limit) return out;
        }
        if (page.length < SCAN_PAGE) return out;
        cursor = page[page.length - 1]!.id;
      }
    },

    idOf: (item) => item.row.id,

    work(items) {
      for (const i of items) {
        tally.products++;
        if (i.locked) tally.locked++;
        const t = i.target;
        if (t.kind === 'none') tally.byVia.rejected++;
        else if (t.kind === 'new') {
          tally.byVia[t.owner ? 'split' : 'new']++;
          (t.owner ? tally.splits : tally.newBrands).add(t.key);
        } else {
          tally.byVia[t.via]++;
          if (t.addSpelling) tally.spellings.add(`${t.brand.slug}:${i.key}`);
          if (t.needEdge) tally.splits.add(i.key);
        }
        if (tally.examples.length < EXAMPLES) {
          tally.examples.push({
            external_id: i.row.external_id,
            text: i.text,
            target:
              t.kind === 'brand'
                ? `${t.brand.slug} (${t.via})`
                : t.kind === 'none'
                  ? `none: ${t.rejected.slug} was rejected`
                  : `new: ${names.get(t.key) ?? i.text}${t.owner ? ` → ${t.owner.slug}` : ''}`,
          });
        }
      }
      return { changes: items, unchanged: 0 };
    },

    async write(changes, ctx): Promise<UpsertCounts> {
      const counts = emptyUpsertCounts();
      const open = changes.filter((c) => !c.locked);
      counts.skipped_locked = changes.length - open.length;

      // 1. New brands, once per key.
      const fresh = new Map<string, NewBrand>();
      for (const c of open) {
        const t = c.target;
        if (t.kind !== 'new' || created.has(t.key) || fresh.has(t.key)) continue;
        const name = names.get(t.key) ?? c.text;
        const slug = newBrandSlug(name, t.key, taken);
        taken.add(slug);
        fresh.set(t.key, { key: t.key, slug, name, product: c.row });
      }
      if (fresh.size > 0) {
        const ids = await deps.writeBrands([...fresh.values()], ctx);
        for (const nb of fresh.values()) {
          const id = ids.get(nb.slug);
          if (!id) throw new DatabaseError(`Brand ${nb.slug} was not written.`);
          created.set(nb.key, { id, slug: nb.slug });
          counts.inserted++;
        }
      }

      // 2. Owner edges of split brands.
      const edges = new Map<string, OwnerEdge>();
      for (const c of open) {
        const t = c.target;
        if (t.kind === 'new' && t.owner) {
          const slug = created.get(t.key)!.slug;
          if (!edged.has(slug)) edges.set(slug, { brandSlug: slug, owner: t.owner, from: t.from });
        } else if (t.kind === 'brand' && t.needEdge && !edged.has(t.brand.slug)) {
          edges.set(t.brand.slug, { brandSlug: t.brand.slug, owner: t.needEdge, from: null });
        }
      }
      if (edges.size > 0) {
        await deps.writeEdges([...edges.values()], ctx);
        for (const slug of edges.keys()) edged.add(slug);
        counts.inserted += edges.size;
      }

      // 3. New spellings on existing brands.
      for (const c of open) {
        const t = c.target;
        if (t.kind !== 'brand' || !t.addSpelling) continue;
        const tag = `${t.brand.id}:${c.key}`;
        if (spelled.has(tag)) continue;
        spelled.add(tag);
        if (t.brand.locked_fields.includes('aliases')) continue;
        if (await deps.addSpelling(t.brand, names.get(c.key) ?? c.text, ctx)) counts.updated++;
      }

      // 4. The products: linked, or unlinked where the key is a rejected brand's.
      const pairs = open.flatMap((c) => {
        const id = targetId(c.target);
        return id ? [{ id: c.row.id, brandId: id }] : [];
      });
      const linked = pairs.length > 0 ? await deps.linkProducts(pairs) : 0;
      const clear = open.filter((c) => c.target.kind === 'none').map((c) => c.row.id);
      const unlinked = clear.length > 0 ? await deps.unlinkProducts(clear) : 0;
      counts.updated += linked + unlinked;
      counts.unchanged += open.length - linked - unlinked;
      return counts;
    },

    finish: () => {
      const r = resolver;
      const amb = r ? [...r.ambiguous] : [];
      return [
        {
          severity: 'info',
          eventType: 'link_brands_summary',
          message:
            `${tally.products} product(s) to link: ${tally.byVia.seed} seeded, ` +
            `${tally.byVia.name} by name, ${tally.byVia.merged} through a merge, ` +
            `${tally.byVia.alias} by alias, ${tally.byVia.split} to ${tally.splits.size} split ` +
            `brand(s), ${tally.byVia.new} to ${tally.newBrands.size} new brand(s), ` +
            `${tally.byVia.rejected} unlinked (a rejected brand's key); ` +
            `${tally.spellings.size} new spelling(s); ${tally.locked} locked; ` +
            `${kept} kept on their Wikidata brand; ${amb.length} ambiguous key(s).`,
          details: {
            ...tally.byVia,
            locked: tally.locked,
            kept,
            new_brands: tally.newBrands.size,
            split_brands: tally.splits.size,
            spellings: [...tally.spellings].slice(0, 20),
            ambiguous: amb.slice(0, 20).map(([k, slugs]) => ({ key: k, slugs })),
            examples: tally.examples,
          },
        } satisfies SourceEvent,
      ];
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The dev database.

const fail = (error: { message: string }) => new DatabaseError(error.message, error);

function throwRejected(what: string, out: WriteResult): void {
  const r = out.rejected[0];
  if (r) throw new DatabaseError(`${what} ${r.key} not written: ${r.message}`);
}

async function sourceId(db: ServiceClient, key: string): Promise<string> {
  const { data, error } = await db.from('sources').select('id').eq('key', key).maybeSingle();
  if (error) throw fail(error);
  if (!data) throw new ConfigurationError(`Source ${key} has no row in sources.`);
  return data.id;
}

/** Every row of a paged select, past PostgREST's row cap. */
async function allPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += SCAN_PAGE) {
    const { data, error } = await page(from, from + SCAN_PAGE - 1);
    if (error) throw fail(error as { message: string });
    out.push(...(data ?? []));
    if (!data || data.length < SCAN_PAGE) return out;
  }
}

const offProductUrl = (externalId: string) =>
  `https://world.openfoodfacts.org/product/${encodeURIComponent(externalId)}`;

export function supabaseLinkBrandsDeps(db: ServiceClient): LinkBrandsDeps {
  let offId: string | null = null;
  const off = async () => (offId ??= await sourceId(db, OFF_SOURCE_KEY));
  let lookupId: string | null = null;
  const lookup = async () => (lookupId ??= await sourceId(db, OFF_LOOKUP_SOURCE_KEY));
  const writeCtx = (ctx: JobContext) => ({
    runId: ctx.runId,
    source: ctx.source,
    rawObjectId: null,
  });

  return {
    offSourceId: off,

    loadBrands: () =>
      allPages<LinkBrandRow>((a, b) =>
        db
          .from('brands')
          .select(
            'id, slug, name, aliases, wikidata_qid, status, merged_into_id, review_status, source_id, locked_fields, fetched_at',
          )
          .order('id')
          .range(a, b),
      ),

    async loadCompanies(qids) {
      const rows = await selectIn(
        db,
        'companies',
        'id, slug, name, aliases, wikidata_qid, review_status',
        'wikidata_qid',
        qids,
      );
      return rows as unknown as LinkCompanyRow[];
    },

    async ownedBrandIds() {
      const rows = await allPages<{ brand_id: string | null }>((a, b) =>
        db.from('brand_current_owner').select('brand_id').order('brand_id').range(a, b),
      );
      return new Set(rows.flatMap((r) => (r.brand_id ? [r.brand_id] : [])));
    },

    async loadEdges(src) {
      const brandIds = (
        await allPages<{ id: string }>((a, b) =>
          db.from('brands').select('id').eq('source_id', src).order('id').range(a, b),
        )
      ).map((r) => r.id);
      const rows = await selectIn(
        db,
        'brand_ownership',
        'brand_id, company_id',
        'brand_id',
        brandIds,
        (q) => q.eq('relation', 'owner'),
      );
      return rows as unknown as LinkEdgeRow[];
    },

    async brandStrings() {
      return allPages<BrandCount>((a, b) => db.rpc('off_brand_strings').range(a, b)).then((rows) =>
        rows.map((r) => ({ brand: r.brand, products: Number(r.products) })),
      );
    },

    async scan(after, limit) {
      let q = db
        .from('products')
        .select('id, external_id, brand_text, brand_id, locked_fields, fetched_at')
        .in('source_id', [await off(), await lookup()])
        .in('status', ['active', 'discontinued'])
        .not('brand_text', 'is', null)
        .order('id')
        .limit(limit);
      if (after !== null) q = q.gt('id', after);
      const { data, error } = await q;
      if (error) throw fail(error);
      return data.map((r) => ({
        ...r,
        brand_text: r.brand_text ?? '',
        locked_fields: r.locked_fields ?? [],
      }));
    },

    async writeBrands(brands, ctx) {
      const records = brands.map((nb) =>
        BrandRecordSchema.parse({
          slug: nb.slug,
          name: nb.name,
          aliases: [],
          is_private_label: false,
          source_key: OFF_SOURCE_KEY,
          source_url: offProductUrl(nb.product.external_id),
          fetched_at: nb.product.fetched_at,
          method: 'derived',
          method_version: BRAND_RESOLVER_VERSION,
        }),
      );
      throwRejected('Brand', await brandWriter(db).upsert(records, writeCtx(ctx)));
      const rows = await selectIn(
        db,
        'brands',
        'id, slug',
        'slug',
        brands.map((b) => b.slug),
      );
      return new Map(rows.map((r) => [r.slug as string, r.id as string]));
    },

    async writeEdges(edges, ctx) {
      const records = edges.map((e) =>
        BrandOwnershipEdgeRecordSchema.parse({
          brand_slug: e.brandSlug,
          company_slug: e.owner.slug,
          relation: 'owner',
          source_key: WIKIDATA_SOURCE_KEY,
          source_url: `https://www.wikidata.org/wiki/${e.owner.wikidata_qid}`,
          fetched_at: e.from?.fetched_at ?? new Date().toISOString(),
          method: 'derived',
          method_version: BRAND_RESOLVER_VERSION,
        }),
      );
      throwRejected('Owner edge', await brandOwnershipWriter(db).upsert(records, writeCtx(ctx)));
    },

    async addSpelling(brand, spelling, ctx) {
      const aliases = [...brand.aliases, spelling];
      const locked = brand.locked_fields.includes('aliases')
        ? brand.locked_fields
        : [...brand.locked_fields, 'aliases'];
      const { data, error } = await db
        .from('brands')
        .update({ aliases, locked_fields: locked })
        .eq('id', brand.id)
        .select('id');
      if (error) throw fail(error);
      if (!data?.[0]) return false;
      await writeAudit(db, [
        {
          table_name: 'brands',
          row_id: brand.id,
          action: 'update',
          changes: {
            aliases: [brand.aliases, aliases],
            locked_fields: [brand.locked_fields, locked],
            source: OFF_SOURCE_KEY,
            method: 'derived',
            method_version: BRAND_RESOLVER_VERSION,
            ingestion_run_id: ctx.runId,
          },
          note: `P4.13 link-brands: OFF spelling "${spelling}" reaches this brand through a merged brand or a seed.`,
        },
      ]);
      brand.aliases = aliases;
      brand.locked_fields = locked;
      return true;
    },

    async linkProducts(pairs) {
      const { data, error } = await db.rpc('set_product_brands', {
        ids: pairs.map((p) => p.id),
        brand_ids: pairs.map((p) => p.brandId),
      });
      if (error) throw new DatabaseError(`Linking products failed: ${error.message}`, error);
      return data.length;
    },

    async unlinkProducts(ids) {
      let n = 0;
      for (let i = 0; i < ids.length; i += SCAN_PAGE) {
        const { data, error } = await db
          .from('products')
          .update({ brand_id: null })
          .in('id', ids.slice(i, i + SCAN_PAGE))
          .not('brand_id', 'is', null)
          .not('locked_fields', 'cs', '{brand_id}')
          .select('id');
        if (error) throw new DatabaseError(`Unlinking products failed: ${error.message}`, error);
        n += data.length;
      }
      return n;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// One looked-up product (P4B.7, D-122).

const BRAND_COLUMNS =
  'id, slug, name, aliases, wikidata_qid, status, merged_into_id, review_status, source_id, locked_fields, fetched_at';

export interface LookupBrandLink {
  brandId: string;
  slug: string;
  via: Via;
  /** False when the product already had that brand. */
  changed: boolean;
}

/**
 * The brands the resolver needs for these keys: every brand whose name or an alias could have one
 * (brand_link_candidates), the seeded brands of seeded keys, and the brands merges point at.
 */
async function lookupBrandRows(
  db: ServiceClient,
  keys: readonly string[],
  seeded: ReadonlyMap<string, string>,
): Promise<LinkBrandRow[]> {
  const rows = await allPages<LinkBrandRow>((a, b) =>
    db.rpc('brand_link_candidates', { p_keys: [...keys] }).range(a, b),
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const slugs = keys.flatMap((k) => (seeded.has(k) ? [seeded.get(k)!] : []));
  const missingSlugs = slugs.filter((s) => !rows.some((r) => r.slug === s));
  if (missingSlugs.length > 0) {
    for (const r of await selectIn(db, 'brands', BRAND_COLUMNS, 'slug', missingSlugs)) {
      byId.set(r.id as string, r as unknown as LinkBrandRow);
    }
  }
  for (let hops = 0; hops < 5; hops++) {
    const want = [...byId.values()].flatMap((b) =>
      b.merged_into_id && !byId.has(b.merged_into_id) ? [b.merged_into_id] : [],
    );
    if (want.length === 0) break;
    for (const r of await selectIn(db, 'brands', BRAND_COLUMNS, 'id', want)) {
      byId.set(r.id as string, r as unknown as LinkBrandRow);
    }
  }
  return [...byId.values()].map((b) => ({
    ...b,
    aliases: b.aliases ?? [],
    locked_fields: b.locked_fields ?? [],
  }));
}

/**
 * Links a product the on-scan lookup stored to its brand, when its brand string already resolves
 * to an existing brand, as link-brands would (same tiers, seeds, ignored keys and pick rule).
 * Returns null and writes nothing when the product has no brand key, its `brand_id` is locked, or
 * the key would need a new brand. Writes only `products.brand_id`, through `set_product_brands`.
 */
export async function linkLookupBrand(
  db: ServiceClient,
  productId: string,
): Promise<LookupBrandLink | null> {
  const { data: p, error } = await db
    .from('products')
    .select('id, brand_text, brand_id, locked_fields')
    .eq('id', productId)
    .maybeSingle();
  if (error) throw fail(error);
  if (!p?.brand_text || (p.locked_fields ?? []).includes('brand_id')) return null;
  const keys = brandKeys(p.brand_text);
  if (keys.length === 0) return null;

  const seeded = seedKeys([SEED_BRANDS, FIX_BRANDS]);
  const brands = await lookupBrandRows(db, keys, seeded);
  const offSourceId = await sourceId(db, OFF_SOURCE_KEY);
  const ids = brands.map((b) => b.id);
  const qids = [...new Set(brands.flatMap((b) => (b.wikidata_qid ? [b.wikidata_qid] : [])))];
  const companies =
    qids.length > 0
      ? ((await selectIn(
          db,
          'companies',
          'id, slug, name, aliases, wikidata_qid, review_status',
          'wikidata_qid',
          qids,
        )) as unknown as LinkCompanyRow[])
      : [];
  const owned = new Set<string>();
  const edges: LinkEdgeRow[] = [];
  if (ids.length > 0) {
    const { data, error: e } = await db
      .from('brand_current_owner')
      .select('brand_id')
      .in('brand_id', ids);
    if (e) throw fail(e);
    for (const r of data) if (r.brand_id) owned.add(r.brand_id);
    const offIds = brands.filter((b) => b.source_id === offSourceId).map((b) => b.id);
    if (offIds.length > 0) {
      edges.push(
        ...((await selectIn(
          db,
          'brand_ownership',
          'brand_id, company_id',
          'brand_id',
          offIds,
          (q) => q.eq('relation', 'owner'),
        )) as unknown as LinkEdgeRow[]),
      );
    }
  }

  const resolver = createResolver({
    brands,
    companies,
    ownedBrandIds: owned,
    edges,
    offSourceId,
    seeded,
    ignored: IGNORED_KEYS,
  });
  const pick = pickBrandPart(p.brand_text, (k) => resolver.isOwned(k));
  if (!pick) return null;
  const t = resolver.resolve(pick.key);
  if (t.kind !== 'brand') return null;
  const link = { brandId: t.brand.id, slug: t.brand.slug, via: t.via };
  if (p.brand_id === t.brand.id) return { ...link, changed: false };
  const { data: changed, error: setError } = await db.rpc('set_product_brands', {
    ids: [p.id],
    brand_ids: [t.brand.id],
  });
  if (setError) throw new DatabaseError(`Linking product failed: ${setError.message}`, setError);
  return { ...link, changed: changed.length > 0 };
}
