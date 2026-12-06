// The banner-seed job (P4.29, D-098): writes the approved banner list (banner-list.ts) and links
// the stores that have no banner yet.
//
// One run walks three kinds of item, in id order: `1:<slug>` the operators the list adds (a new
// company, then approved: the owner approved it with the list), `2:<slug>` the banners that are
// missing or differ from the list, `3:<store id>` the unlinked stores whose name starts with a
// banner's spelling. `read` returns only items that need work, so a second run reads nothing.
// `write` handles a batch in that order, so a store's banner exists before the store points at it.
//
// Every row it writes uses the `manual` source (the list is a manual, cited fact) with method
// `manual` and method version `banner-seed@<version>`. A store link changes only `banner_id` on a
// store whose `banner_id` is still null (the store's +prov stays its source's), and each link gets
// an `audit_log` row naming the run. A linked store is never relinked.
import { CompanyRecordSchema } from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { type KeyedSpec, upsertKeyed } from '../db/keyed.ts';
import { type AnyRow, from, selectIn } from '../db/query.ts';
import { companyWriter } from '../db/writers/ownership.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import type { SourceEvent } from '../sources/source.ts';
import {
  BANNERS,
  type BannerSeed,
  CITATIONS_READ_AT,
  NEW_OPERATORS,
  type OperatorSeed,
} from './banner-list.ts';
import type { Job, JobContext } from './job.ts';

export const BANNER_SEED_JOB_NAME = 'banner-seed';
export const BANNER_SEED_JOB_VERSION = '1.0.0';
export const BANNER_SEED_METHOD_VERSION = `banner-seed@${BANNER_SEED_JOB_VERSION}`;
/** The source every banner and new operator is written under. */
export const MANUAL_SOURCE_KEY = 'manual';
/** Stores per scan page (PostgREST returns at most 1,000 rows). */
const SCAN_PAGE = 1000;

// ---------------------------------------------------------------------------------------------
// Matching store names to banners.

/**
 * A name folded for comparing: accents and case dropped, apostrophes removed without a break
 * (`Longo's` = `Longos`), `&` read as "and", any other punctuation a word break.
 */
export function foldName(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’‘`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export interface AliasEntry {
  alias: string;
  slug: string;
}

/** Folded spelling → banner, longest first. Throws when two banners share a spelling. */
export function aliasIndex(banners: readonly Pick<BannerSeed, 'slug' | 'aliases'>[]): AliasEntry[] {
  const owner = new Map<string, string>();
  for (const b of banners) {
    for (const a of b.aliases) {
      const alias = foldName(a);
      if (!alias) throw new ConfigurationError(`Banner ${b.slug} has an empty spelling: "${a}".`);
      const prev = owner.get(alias);
      if (prev && prev !== b.slug) {
        throw new ConfigurationError(
          `Banners ${prev} and ${b.slug} share the spelling "${alias}".`,
        );
      }
      owner.set(alias, b.slug);
    }
  }
  return [...owner]
    .map(([alias, slug]) => ({ alias, slug }))
    .sort((x, y) => y.alias.length - x.alias.length || x.alias.localeCompare(y.alias));
}

/** The banner a store name starts with (at a word break), longest spelling first; else null. */
export function matchBanner(name: string, index: readonly AliasEntry[]): AliasEntry | null {
  const folded = foldName(name);
  return index.find((e) => folded === e.alias || folded.startsWith(`${e.alias} `)) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Items, changes and the database seam.

export interface CompanyRow {
  id: string;
  slug: string;
  review_status: string;
}

export interface BannerRow {
  id: string;
  slug: string;
  name: string;
  operator_company_id: string | null;
  aliases: string[];
  country: string | null;
  source_url: string | null;
}

export interface StoreRow {
  id: string;
  name: string;
}

export type BannerSeedItem =
  | { kind: 'operator'; id: string; seed: OperatorSeed; stored: CompanyRow | null }
  | { kind: 'banner'; id: string; seed: BannerSeed; stored: BannerRow | null }
  | { kind: 'store'; id: string; store: StoreRow; banner: string; alias: string };

/** One write. The job's changes are its items: each read item needs exactly its own write. */
export type BannerSeedChange = BannerSeedItem;

export interface BannerPayload extends AnyRow {
  slug: string;
  name: string;
  operator_company_id: string;
  aliases: string[];
  country: string;
  source_id: string;
  source_url: string;
  fetched_at: string;
  method: 'manual';
  method_version: string;
  ingestion_run_id: string;
}

/** Where the job reads and writes: the dev database, or memory in the unit tests. */
export interface BannerSeedDeps {
  /** The `manual` source's id; throws when it has no row. */
  manualSourceId(): Promise<string>;
  loadCompanies(slugs: readonly string[]): Promise<CompanyRow[]>;
  loadBanners(): Promise<BannerRow[]>;
  /** Up to `limit` stores with no banner (not rejected), id above `after`, in id order. */
  scanStores(after: string | null, limit: number): Promise<StoreRow[]>;
  /** Inserts the operators that have no row; returns how many it inserted. */
  createOperators(seeds: readonly OperatorSeed[], ctx: JobContext): Promise<number>;
  /** Approves these pending companies (the owner's decision); returns the ids it changed. */
  approveOperators(ids: readonly string[], ctx: JobContext): Promise<string[]>;
  upsertBanners(payloads: readonly BannerPayload[]): Promise<UpsertCounts>;
  /** Sets `banner_id` on stores whose `banner_id` is still null; returns how many changed. */
  linkStores(links: readonly { id: string; bannerId: string }[], ctx: JobContext): Promise<number>;
}

const sameAliases = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** Whether a stored banner differs from its seed (website and +prov aside). */
export function bannerDiffers(
  stored: BannerRow,
  seed: BannerSeed,
  operatorId: string | undefined,
): boolean {
  return (
    stored.name !== seed.name ||
    stored.operator_company_id !== (operatorId ?? null) ||
    !sameAliases(stored.aliases, seed.aliases) ||
    stored.country !== 'CA' ||
    stored.source_url !== seed.citation
  );
}

const STORE_PREFIX = '3:';

export function createBannerSeedJob(
  deps: BannerSeedDeps,
  opts: {
    banners?: readonly BannerSeed[];
    operators?: readonly OperatorSeed[];
    batchSize?: number;
  } = {},
): Job<BannerSeedItem, BannerSeedChange> {
  const banners = opts.banners ?? BANNERS;
  const operators = opts.operators ?? NEW_OPERATORS;
  let seedItems: BannerSeedItem[] = [];
  let index: AliasEntry[] = [];
  /** Unlinked stores no spelling matches, by id (a page can be scanned twice). */
  let unmatched = new Map<string, string>();
  let tally = { operators: 0, banners: 0, links: new Map<string, number>() };

  return {
    name: BANNER_SEED_JOB_NAME,
    version: BANNER_SEED_JOB_VERSION,
    batchSize: opts.batchSize ?? 500,

    async prepare() {
      unmatched = new Map();
      tally = { operators: 0, banners: 0, links: new Map() };
      index = aliasIndex(banners);
      const slugs = new Set(banners.map((b) => b.slug));
      if (slugs.size !== banners.length) throw new ConfigurationError('Duplicate banner slug.');

      const newOps = new Map(operators.map((o) => [o.slug, o]));
      const companies = new Map(
        (await deps.loadCompanies([...new Set(banners.map((b) => b.operator))])).map((c) => [
          c.slug,
          c,
        ]),
      );
      for (const b of banners) {
        const c = companies.get(b.operator);
        if (newOps.has(b.operator)) {
          if (c && c.review_status !== 'pending' && c.review_status !== 'approved') {
            throw new ConfigurationError(
              `Operator ${b.operator} of ${b.slug} is ${c.review_status}; an admin must decide.`,
            );
          }
        } else if (!c || c.review_status !== 'approved') {
          throw new ConfigurationError(
            `Operator ${b.operator} of ${b.slug} is ${c ? c.review_status : 'missing'}, not approved.`,
          );
        }
      }

      const stored = new Map((await deps.loadBanners()).map((r) => [r.slug, r]));
      const ops: BannerSeedItem[] = [...newOps.values()]
        .filter((o) => companies.get(o.slug)?.review_status !== 'approved')
        .map((o) => ({
          kind: 'operator',
          id: `1:${o.slug}`,
          seed: o,
          stored: companies.get(o.slug) ?? null,
        }));
      const bans: BannerSeedItem[] = banners
        .filter((b) => {
          const s = stored.get(b.slug);
          return !s || bannerDiffers(s, b, companies.get(b.operator)?.id);
        })
        .map((b) => ({
          kind: 'banner',
          id: `2:${b.slug}`,
          seed: b,
          stored: stored.get(b.slug) ?? null,
        }));
      seedItems = [...ops, ...bans].sort((x, y) => (x.id < y.id ? -1 : 1));
    },

    async read(after, limit) {
      const out = seedItems.filter((i) => after === null || i.id > after).slice(0, limit);
      if (out.length === limit) return out;
      let cursor = after?.startsWith(STORE_PREFIX) ? after.slice(STORE_PREFIX.length) : null;
      for (;;) {
        const page = await deps.scanStores(cursor, SCAN_PAGE);
        for (const store of page) {
          const hit = matchBanner(store.name, index);
          if (!hit) {
            unmatched.set(store.id, store.name);
            continue;
          }
          out.push({
            kind: 'store',
            id: `${STORE_PREFIX}${store.id}`,
            store,
            banner: hit.slug,
            alias: hit.alias,
          });
          if (out.length === limit) return out;
        }
        if (page.length < SCAN_PAGE) return out;
        cursor = page[page.length - 1]!.id;
      }
    },

    idOf: (item) => item.id,

    work(items) {
      for (const i of items) {
        if (i.kind === 'operator') tally.operators++;
        else if (i.kind === 'banner') tally.banners++;
        else tally.links.set(i.banner, (tally.links.get(i.banner) ?? 0) + 1);
      }
      return { changes: items, unchanged: 0 };
    },

    async write(changes, ctx): Promise<UpsertCounts> {
      const counts = emptyUpsertCounts();
      const ops = changes.flatMap((c) => (c.kind === 'operator' ? [c] : []));
      if (ops.length > 0) {
        counts.inserted += await deps.createOperators(
          ops.filter((o) => !o.stored).map((o) => o.seed),
          ctx,
        );
        const rows = await deps.loadCompanies(ops.map((o) => o.seed.slug));
        const pending = rows.filter((c) => c.review_status === 'pending').map((c) => c.id);
        const approved = new Set(await deps.approveOperators(pending, ctx));
        // An inserted row's approval is part of its insert; an existing row's counts as an update.
        counts.updated += ops.filter((o) => o.stored && approved.has(o.stored.id)).length;
      }

      const bans = changes.flatMap((c) => (c.kind === 'banner' ? [c] : []));
      if (bans.length > 0) {
        const sourceId = await deps.manualSourceId();
        const companies = new Map(
          (await deps.loadCompanies([...new Set(bans.map((b) => b.seed.operator))])).map((c) => [
            c.slug,
            c.id,
          ]),
        );
        const payloads = bans.map(({ seed }): BannerPayload => {
          const operatorId = companies.get(seed.operator);
          if (!operatorId) throw new ConfigurationError(`Operator ${seed.operator} has no row.`);
          return {
            slug: seed.slug,
            name: seed.name,
            operator_company_id: operatorId,
            aliases: seed.aliases,
            country: 'CA',
            source_id: sourceId,
            source_url: seed.citation,
            fetched_at: CITATIONS_READ_AT,
            method: 'manual',
            method_version: BANNER_SEED_METHOD_VERSION,
            ingestion_run_id: ctx.runId,
          };
        });
        const c = await deps.upsertBanners(payloads);
        counts.inserted += c.inserted;
        counts.updated += c.updated;
        counts.unchanged += c.unchanged;
        counts.skipped_locked += c.skipped_locked;
      }

      const stores = changes.flatMap((c) => (c.kind === 'store' ? [c] : []));
      if (stores.length > 0) {
        const ids = new Map((await deps.loadBanners()).map((b) => [b.slug, b.id]));
        const links = stores.flatMap((s) => {
          const bannerId = ids.get(s.banner);
          return bannerId ? [{ id: s.store.id, bannerId }] : [];
        });
        const linked = links.length > 0 ? await deps.linkStores(links, ctx) : 0;
        counts.updated += linked;
        // Banner missing (a sample stopped before it) or linked by someone else meanwhile.
        counts.unchanged += stores.length - linked;
      }
      return counts;
    },

    finish: () => [summaryEvent(tally, unmatched)],
  };
}

function summaryEvent(
  t: { operators: number; banners: number; links: Map<string, number> },
  unmatched: ReadonlyMap<string, string>,
): SourceEvent {
  const linked = [...t.links.values()].reduce((a, b) => a + b, 0);
  const names = [...unmatched.values()].sort((a, b) => a.localeCompare(b));
  return {
    severity: 'info',
    eventType: 'banner_seed_summary',
    message:
      `${t.operators} operator(s) and ${t.banners} banner(s) to write; ${linked} store(s) to link, ` +
      `${unmatched.size} unlinked store(s) match no banner.`,
    details: {
      operators: t.operators,
      banners: t.banners,
      stores_linked: linked,
      by_banner: Object.fromEntries([...t.links].sort((a, b) => b[1] - a[1])),
      stores_unmatched: unmatched.size,
      unmatched_names: names.slice(0, 60),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The dev database.

const BANNER_COLUMNS =
  'id, slug, name, operator_company_id, aliases, country, source_id, source_url, method';

export const bannerSpec: KeyedSpec<BannerPayload> = {
  table: 'banners',
  columns: BANNER_COLUMNS,
  load: (db, payloads) =>
    selectIn(
      db,
      'banners',
      BANNER_COLUMNS,
      'slug',
      payloads.map((p) => p.slug),
    ),
  keys: (r) => [`slug:${r.slug as string}`],
  label: (p) => p.slug,
  keep: ['slug'],
};

const fail = (error: { message: string }) => new DatabaseError(error.message, error);

export function supabaseBannerSeedDeps(db: ServiceClient): BannerSeedDeps {
  let manualId: string | null = null;
  const manualSourceId = async () => {
    if (manualId) return manualId;
    const { data, error } = await db
      .from('sources')
      .select('id')
      .eq('key', MANUAL_SOURCE_KEY)
      .maybeSingle();
    if (error) throw fail(error);
    if (!data) throw new ConfigurationError(`Source ${MANUAL_SOURCE_KEY} has no row in sources.`);
    manualId = data.id;
    return data.id;
  };

  return {
    manualSourceId,

    async loadCompanies(slugs) {
      const rows = await selectIn(db, 'companies', 'id, slug, review_status', 'slug', slugs);
      return rows as unknown as CompanyRow[];
    },

    async loadBanners() {
      const { data, error } = await db
        .from('banners')
        .select('id, slug, name, operator_company_id, aliases, country, source_url')
        .order('slug');
      if (error) throw fail(error);
      return data;
    },

    async scanStores(after, limit) {
      let q = db
        .from('stores')
        .select('id, name')
        .is('banner_id', null)
        .neq('status', 'rejected')
        .order('id')
        .limit(limit);
      if (after) q = q.gt('id', after);
      const { data, error } = await q;
      if (error) throw fail(error);
      return data;
    },

    async createOperators(seeds, ctx) {
      if (seeds.length === 0) return 0;
      const records = seeds.map((s) =>
        CompanyRecordSchema.parse({
          slug: s.slug,
          name: s.name,
          legal_name: s.legal_name,
          country: s.country,
          wikipedia_title: s.wikipedia_title,
          source_key: MANUAL_SOURCE_KEY,
          source_url: s.citation,
          fetched_at: CITATIONS_READ_AT,
          method: 'manual',
          method_version: BANNER_SEED_METHOD_VERSION,
        }),
      );
      const out = await companyWriter(db).upsert(records, {
        runId: ctx.runId,
        source: ctx.source,
        rawObjectId: null,
      });
      if (out.rejected.length > 0) {
        throw new DatabaseError(`Operator not written: ${out.rejected[0]!.message}`);
      }
      return out.inserted;
    },

    async approveOperators(ids, ctx) {
      if (ids.length === 0) return [];
      const { data, error } = await from(db, 'companies')
        .update({
          review_status: 'approved',
          decision_method: 'admin',
          reviewed_at: new Date().toISOString(),
        })
        .in('id', [...ids])
        .eq('review_status', 'pending')
        .select('id');
      if (error) throw fail(error);
      const done = (data ?? []) as { id: string }[];
      await audit(
        db,
        done.map((r) => ({
          table_name: 'companies',
          row_id: r.id,
          action: 'review',
          changes: {
            review_status: ['pending', 'approved'],
            decision_method: 'admin',
            method_version: BANNER_SEED_METHOD_VERSION,
            ingestion_run_id: ctx.runId,
          },
          note: 'P4.29: the owner approved the banner list, with this operator, on 2026-12-06 (D-098).',
        })),
      );
      return done.map((r) => r.id);
    },

    async upsertBanners(payloads) {
      const out = await upsertKeyed(db, bannerSpec, [...payloads]);
      if (out.result.rejected.length > 0) {
        const r = out.result.rejected[0]!;
        throw new DatabaseError(`Banner ${r.key} not written: ${r.message}`);
      }
      return out.result;
    },

    async linkStores(links, ctx) {
      const byBanner = new Map<string, string[]>();
      for (const l of links) byBanner.set(l.bannerId, [...(byBanner.get(l.bannerId) ?? []), l.id]);
      const done: { id: string; banner_id: string }[] = [];
      for (const [bannerId, ids] of byBanner) {
        const { data, error } = await from(db, 'stores')
          .update({ banner_id: bannerId })
          .in('id', ids)
          .is('banner_id', null)
          .select('id, banner_id');
        if (error) throw fail(error);
        done.push(...((data ?? []) as { id: string; banner_id: string }[]));
      }
      await audit(
        db,
        done.map((r) => ({
          table_name: 'stores',
          row_id: r.id,
          action: 'update',
          changes: {
            banner_id: [null, r.banner_id],
            method: 'derived',
            method_version: BANNER_SEED_METHOD_VERSION,
            ingestion_run_id: ctx.runId,
          },
          note: 'P4.29 banner-seed: store name starts with a banner spelling (D-098).',
        })),
      );
      return done.length;
    },
  };
}

async function audit(db: ServiceClient, rows: AnyRow[]): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await from(db, 'audit_log').insert(rows.map((r) => ({ actor_id: null, ...r })));
  if (error) throw fail(error);
}
