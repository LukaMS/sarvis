// The brand-seed job (P4.12, D-099): writes the approved private-label and high-impact brand list
// (brand-list.ts).
//
// One run walks five kinds of item, in id order: `1:<slug>` the companies the list adds, `2:<child>`
// the missing parent edges, `3:<slug>` the new brands, `4:<slug>` each new brand's owner edge,
// `5:<slug>` the existing brands that still need `is_private_label`, spellings or locks. `prepare`
// keeps only the items that need work, so a second run reads nothing. `write` handles a batch in
// that order, so a company exists before its edge and a brand before its edge.
//
// New rows (companies, edges, brands) go through the domain writers under the `manual` source,
// with method `manual`, method version `brand-seed@<version>`, the citation as `source_url` and
// the date the citations were read as `fetched_at`. They arrive `pending`, and the job approves
// them with `decision_method = admin` (the owner approved the list) and an `audit_log` row.
// An existing brand keeps its Wikidata row and +prov block (D-095): the job sets
// `is_private_label`, appends the spellings, puts both in `locked_fields` so a Wikidata re-run
// can't reset them, and writes an `audit_log` row with the citation.
//
// The job refuses to write (ConfigurationError) when the database disagrees with the list: an
// owner that isn't approved, an existing brand whose current owner isn't the listed one, a new
// brand's slug taken by another source, or a row an admin rejected.
import {
  BrandOwnershipEdgeRecordSchema,
  BrandRecordSchema,
  CompanyOwnershipEdgeRecordSchema,
  CompanyRecordSchema,
  brandKeyRaw,
} from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import type { WriteResult } from '../db/keyed.ts';
import { selectIn } from '../db/query.ts';
import {
  brandOwnershipWriter,
  brandWriter,
  companyOwnershipWriter,
  companyWriter,
} from '../db/writers/ownership.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import type { SourceEvent } from '../sources/source.ts';
import {
  MANUAL_SOURCE_KEY,
  approveAsAdmin,
  manualSourceLoader,
  writeAudit,
} from './admin-writes.ts';
import {
  BRANDS,
  type BrandSeed,
  CITATIONS_READ_AT,
  type CompanySeed,
  NEW_COMPANIES,
  PARENT_EDGES,
  type ParentEdgeSeed,
} from './brand-list.ts';
import type { Job, JobContext } from './job.ts';

export const BRAND_SEED_JOB_NAME = 'brand-seed';
export const BRAND_SEED_JOB_VERSION = '1.0.0';
export const BRAND_SEED_METHOD_VERSION = `brand-seed@${BRAND_SEED_JOB_VERSION}`;
const APPROVAL_NOTE =
  'P4.12: the owner approved the private-label brand list, with this row, on 2026-12-07 (D-099).';

// ---------------------------------------------------------------------------------------------
// Rows, items and the database seam.

export interface CompanyRow {
  id: string;
  slug: string;
  review_status: string;
}

export interface BrandRow {
  id: string;
  slug: string;
  name: string;
  aliases: string[];
  is_private_label: boolean;
  locked_fields: string[];
  status: string;
  review_status: string;
  source_id: string;
  source_url: string | null;
}

export interface BrandEdgeRow {
  id: string;
  brand_id: string;
  company_id: string;
  relation: string;
  valid_from: string | null;
  valid_to: string | null;
  review_status: string;
  source_url: string | null;
}

export interface CompanyEdgeRow {
  id: string;
  parent_company_id: string;
  child_company_id: string;
  relation: string;
  share_pct: number | null;
  valid_from: string | null;
  valid_to: string | null;
  review_status: string;
  source_url: string | null;
}

/** What an existing brand still needs: the full new values of the three fields. */
export interface BrandPatch {
  is_private_label: boolean;
  aliases: string[];
  locked_fields: string[];
}

export type BrandSeedItem =
  | { kind: 'company'; id: string; seed: CompanySeed; stored: CompanyRow | null }
  | { kind: 'parent'; id: string; seed: ParentEdgeSeed; stored: CompanyEdgeRow | null }
  | { kind: 'brand'; id: string; seed: BrandSeed; stored: BrandRow | null }
  | { kind: 'edge'; id: string; seed: BrandSeed; stored: BrandEdgeRow | null }
  | { kind: 'existing'; id: string; seed: BrandSeed; stored: BrandRow; patch: BrandPatch };

/** One write. The job's changes are its items: each read item needs exactly its own write. */
export type BrandSeedChange = BrandSeedItem;

export type ApprovableTable = 'companies' | 'brands' | 'brand_ownership' | 'company_ownership';

/** Where the job reads and writes: the dev database, or memory in the unit tests. */
export interface BrandSeedDeps {
  /** The `manual` source's id; throws when it has no row. */
  manualSourceId(): Promise<string>;
  loadCompanies(slugs: readonly string[]): Promise<CompanyRow[]>;
  loadBrands(slugs: readonly string[]): Promise<BrandRow[]>;
  loadBrandEdges(brandIds: readonly string[]): Promise<BrandEdgeRow[]>;
  loadCompanyEdges(childIds: readonly string[]): Promise<CompanyEdgeRow[]>;
  /** Each writes its seeds through the domain writer (as `pending`); throws on a rejected record. */
  writeCompanies(seeds: readonly CompanySeed[], ctx: JobContext): Promise<void>;
  writeParentEdges(seeds: readonly ParentEdgeSeed[], ctx: JobContext): Promise<void>;
  writeBrands(seeds: readonly BrandSeed[], ctx: JobContext): Promise<void>;
  writeBrandEdges(seeds: readonly BrandSeed[], ctx: JobContext): Promise<void>;
  /** Approves these pending rows (the owner's decision); returns the ids it changed. */
  approve(table: ApprovableTable, ids: readonly string[], ctx: JobContext): Promise<string[]>;
  /** Writes an existing brand's patch, with an audit row; false when the row changed meanwhile. */
  patchBrand(
    stored: BrandRow,
    patch: BrandPatch,
    seed: BrandSeed,
    ctx: JobContext,
  ): Promise<boolean>;
}

const OWNER_RELATIONS = new Set(['owner', 'private_label_of']);
const CONTROL_RELATIONS = new Set(['subsidiary', 'majority_stake', 'division']);

const isCurrentOwner = (e: BrandEdgeRow) =>
  OWNER_RELATIONS.has(e.relation) && e.valid_to === null && e.review_status === 'approved';

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * What an existing brand still needs: `is_private_label`, the spellings whose brand key it
 * doesn't have yet (name and aliases), and the locks (D-099: `is_private_label` always,
 * `aliases` when the seed lists spellings). Null when it has everything.
 */
export function existingPatch(
  stored: Pick<BrandRow, 'name' | 'aliases' | 'is_private_label' | 'locked_fields'>,
  seed: Pick<BrandSeed, 'isPrivateLabel' | 'spellings'>,
): BrandPatch | null {
  const keys = new Set([stored.name, ...stored.aliases].map(brandKeyRaw));
  const add: string[] = [];
  for (const s of seed.spellings) {
    const k = brandKeyRaw(s);
    if (keys.has(k)) continue;
    keys.add(k);
    add.push(s);
  }
  const locks = ['is_private_label', ...(seed.spellings.length > 0 ? ['aliases'] : [])];
  const newLocks = locks.filter((l) => !stored.locked_fields.includes(l));
  if (
    stored.is_private_label === seed.isPrivateLabel &&
    add.length === 0 &&
    newLocks.length === 0
  ) {
    return null;
  }
  return {
    is_private_label: seed.isPrivateLabel,
    aliases: [...stored.aliases, ...add],
    locked_fields: [...stored.locked_fields, ...newLocks],
  };
}

/** Whether a new brand's stored row differs from its seed (+prov dates aside). */
export function brandDiffers(stored: BrandRow, seed: BrandSeed): boolean {
  return (
    stored.name !== seed.name ||
    !sameList(stored.aliases, seed.spellings) ||
    stored.is_private_label !== seed.isPrivateLabel ||
    stored.source_url !== seed.citation ||
    stored.review_status !== 'approved'
  );
}

/** Throws when the list itself is inconsistent: duplicate slugs or a spelling with no new key. */
export function checkList(brands: readonly BrandSeed[], companies: readonly CompanySeed[]): void {
  const slugs = new Set<string>();
  for (const b of brands) {
    if (slugs.has(b.slug)) throw new ConfigurationError(`Duplicate brand slug ${b.slug}.`);
    slugs.add(b.slug);
    if (!b.citation.startsWith('https://')) {
      throw new ConfigurationError(`Brand ${b.slug} has no https citation.`);
    }
    const keys = new Set([brandKeyRaw(b.name)]);
    for (const s of b.spellings) {
      const k = brandKeyRaw(s);
      if (!k || keys.has(k)) {
        throw new ConfigurationError(`Brand ${b.slug}: spelling "${s}" adds no new key.`);
      }
      keys.add(k);
    }
  }
  if (new Set(companies.map((c) => c.slug)).size !== companies.length) {
    throw new ConfigurationError('Duplicate company slug.');
  }
}

export function createBrandSeedJob(
  deps: BrandSeedDeps,
  opts: {
    brands?: readonly BrandSeed[];
    companies?: readonly CompanySeed[];
    parents?: readonly ParentEdgeSeed[];
    batchSize?: number;
    /** Ids of approved parent edges the caller closes before the seed writes (brand-fix, P4.43). */
    closingEdgeIds?: ReadonlySet<string>;
  } = {},
): Job<BrandSeedItem, BrandSeedChange> {
  const brands = opts.brands ?? BRANDS;
  const newCompanies = opts.companies ?? NEW_COMPANIES;
  const parents = opts.parents ?? PARENT_EDGES;
  let items: BrandSeedItem[] = [];
  let tally = new Map<BrandSeedItem['kind'], string[]>();

  return {
    name: BRAND_SEED_JOB_NAME,
    version: BRAND_SEED_JOB_VERSION,
    batchSize: opts.batchSize ?? 500,

    async prepare() {
      tally = new Map();
      checkList(brands, newCompanies);
      const created = new Set(newCompanies.map((c) => c.slug));

      // Companies: every owner and edge end must be approved, or be one the list adds.
      const needed = new Set([
        ...brands.map((b) => b.owner),
        ...parents.flatMap((p) => [p.parent, p.child]),
        ...created,
      ]);
      const companies = new Map((await deps.loadCompanies([...needed])).map((c) => [c.slug, c]));
      for (const slug of needed) {
        const c = companies.get(slug);
        if (created.has(slug)) {
          if (c && c.review_status !== 'pending' && c.review_status !== 'approved') {
            throw new ConfigurationError(
              `Company ${slug} is ${c.review_status}; an admin must decide.`,
            );
          }
        } else if (!c || c.review_status !== 'approved') {
          throw new ConfigurationError(
            `Company ${slug} is ${c ? c.review_status : 'missing'}, not approved.`,
          );
        }
      }
      const out: BrandSeedItem[] = newCompanies
        .filter((s) => companies.get(s.slug)?.review_status !== 'approved')
        .map((s) => ({
          kind: 'company',
          id: `1:${s.slug}`,
          seed: s,
          stored: companies.get(s.slug) ?? null,
        }));

      // Parent edges: the child may have no other controlling parent.
      const childIds = parents.flatMap((p) => companies.get(p.child)?.id ?? []);
      const cEdges = await deps.loadCompanyEdges(childIds);
      for (const p of parents) {
        // A child the list creates has no row yet, so it has no edges either.
        const child = companies.get(p.child);
        const parentId = companies.get(p.parent)?.id;
        const mine = cEdges.find(
          (e) =>
            child !== undefined &&
            e.child_company_id === child.id &&
            e.parent_company_id === parentId &&
            e.relation === p.relation &&
            e.valid_from === p.valid_from,
        );
        const other = cEdges.find(
          (e) =>
            child !== undefined &&
            e.child_company_id === child.id &&
            e !== mine &&
            !opts.closingEdgeIds?.has(e.id) &&
            CONTROL_RELATIONS.has(e.relation) &&
            e.valid_to === null &&
            e.review_status === 'approved',
        );
        if (other) {
          throw new ConfigurationError(`Company ${p.child} already has a controlling parent.`);
        }
        if (mine && mine.review_status !== 'pending' && mine.review_status !== 'approved') {
          throw new ConfigurationError(`Edge ${p.child} → ${p.parent} is ${mine.review_status}.`);
        }
        const done =
          mine?.review_status === 'approved' &&
          mine.share_pct === p.share_pct &&
          mine.valid_to === null &&
          mine.source_url === p.citation;
        if (!done) out.push({ kind: 'parent', id: `2:${p.child}`, seed: p, stored: mine ?? null });
      }

      // Brands and their owner edges.
      const manualId = await deps.manualSourceId();
      const stored = new Map(
        (await deps.loadBrands(brands.map((b) => b.slug))).map((r) => [r.slug, r]),
      );
      const bEdges = await deps.loadBrandEdges([...stored.values()].map((r) => r.id));
      for (const seed of brands) {
        const row = stored.get(seed.slug) ?? null;
        const ownerId = companies.get(seed.owner)?.id ?? null;
        const edges = row ? bEdges.filter((e) => e.brand_id === row.id) : [];
        const current = edges.filter(isCurrentOwner);

        if (seed.existing) {
          if (!row || row.review_status !== 'approved' || row.status !== 'active') {
            throw new ConfigurationError(
              `Brand ${seed.slug} is ${row ? `${row.review_status}/${row.status}` : 'missing'}, ` +
                'not an approved active brand.',
            );
          }
          if (current.length !== 1 || current[0]!.company_id !== ownerId) {
            throw new ConfigurationError(
              `Brand ${seed.slug}'s current owner isn't ${seed.owner} alone; check the list.`,
            );
          }
          const patch = existingPatch(row, seed);
          if (patch) out.push({ kind: 'existing', id: `5:${seed.slug}`, seed, stored: row, patch });
          continue;
        }

        if (row && row.source_id !== manualId) {
          throw new ConfigurationError(`Slug ${seed.slug} belongs to a brand from another source.`);
        }
        if (row && row.review_status !== 'pending' && row.review_status !== 'approved') {
          throw new ConfigurationError(`Brand ${seed.slug} is ${row.review_status}.`);
        }
        if (!row || brandDiffers(row, seed)) {
          out.push({ kind: 'brand', id: `3:${seed.slug}`, seed, stored: row });
        }
        const mine = edges.find(
          (e) => e.company_id === ownerId && e.relation === seed.relation && e.valid_from === null,
        );
        if (current.some((e) => e !== mine)) {
          throw new ConfigurationError(`Brand ${seed.slug} already has another current owner.`);
        }
        if (mine && mine.review_status !== 'pending' && mine.review_status !== 'approved') {
          throw new ConfigurationError(`Brand ${seed.slug}'s edge is ${mine.review_status}.`);
        }
        const done =
          mine?.review_status === 'approved' &&
          mine.valid_to === null &&
          mine.source_url === seed.citation;
        if (!done) out.push({ kind: 'edge', id: `4:${seed.slug}`, seed, stored: mine ?? null });
      }
      items = out.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    },

    async read(after, limit) {
      return items.filter((i) => after === null || i.id > after).slice(0, limit);
    },

    idOf: (item) => item.id,

    work(batch) {
      for (const i of batch) tally.set(i.kind, [...(tally.get(i.kind) ?? []), i.id.slice(2)]);
      return { changes: batch, unchanged: 0 };
    },

    async write(changes, ctx): Promise<UpsertCounts> {
      const counts = emptyUpsertCounts();
      /** Inserted when the item had no stored row, else updated; unchanged when nothing moved. */
      const count = (stored: unknown, changed: boolean) => {
        if (!changed) counts.unchanged++;
        else if (stored) counts.updated++;
        else counts.inserted++;
      };
      const of = <K extends BrandSeedItem['kind']>(kind: K) =>
        changes.filter((c): c is Extract<BrandSeedItem, { kind: K }> => c.kind === kind);

      const comps = of('company');
      if (comps.length > 0) {
        const missing = comps.filter((c) => !c.stored).map((c) => c.seed);
        if (missing.length > 0) await deps.writeCompanies(missing, ctx);
        const rows = await deps.loadCompanies(comps.map((c) => c.seed.slug));
        const pending = rows.filter((r) => r.review_status === 'pending').map((r) => r.id);
        const approved = new Set(await deps.approve('companies', pending, ctx));
        for (const c of comps) {
          const row = rows.find((r) => r.slug === c.seed.slug);
          count(c.stored, !c.stored || (!!row && approved.has(row.id)));
        }
      }

      const parentItems = of('parent');
      if (parentItems.length > 0) {
        await deps.writeParentEdges(
          parentItems.map((p) => p.seed),
          ctx,
        );
        const slugs = parentItems.flatMap((p) => [p.seed.child, p.seed.parent]);
        const ids = new Map((await deps.loadCompanies(slugs)).map((c) => [c.slug, c.id]));
        const edges = await deps.loadCompanyEdges(parentItems.map((p) => ids.get(p.seed.child)!));
        const find = (p: ParentEdgeSeed) =>
          edges.find(
            (e) =>
              e.child_company_id === ids.get(p.child) &&
              e.parent_company_id === ids.get(p.parent) &&
              e.relation === p.relation &&
              e.valid_from === p.valid_from,
          );
        const pending = parentItems.flatMap((p) => {
          const e = find(p.seed);
          return e?.review_status === 'pending' ? [e.id] : [];
        });
        await deps.approve('company_ownership', pending, ctx);
        for (const p of parentItems) count(p.stored, true);
      }

      const brandItems = of('brand');
      if (brandItems.length > 0) {
        await deps.writeBrands(
          brandItems.map((b) => b.seed),
          ctx,
        );
        const rows = await deps.loadBrands(brandItems.map((b) => b.seed.slug));
        await deps.approve(
          'brands',
          rows.filter((r) => r.review_status === 'pending').map((r) => r.id),
          ctx,
        );
        for (const b of brandItems) count(b.stored, true);
      }

      const edgeItems = of('edge');
      if (edgeItems.length > 0) {
        await deps.writeBrandEdges(
          edgeItems.map((e) => e.seed),
          ctx,
        );
        const rows = new Map(
          (await deps.loadBrands(edgeItems.map((e) => e.seed.slug))).map((r) => [r.slug, r.id]),
        );
        const owners = new Map(
          (await deps.loadCompanies(edgeItems.map((e) => e.seed.owner))).map((c) => [c.slug, c.id]),
        );
        const edges = await deps.loadBrandEdges([...rows.values()]);
        const pending = edgeItems.flatMap(({ seed }) => {
          const e = edges.find(
            (x) =>
              x.brand_id === rows.get(seed.slug) &&
              x.company_id === owners.get(seed.owner) &&
              x.relation === seed.relation &&
              x.valid_from === null,
          );
          return e?.review_status === 'pending' ? [e.id] : [];
        });
        await deps.approve('brand_ownership', pending, ctx);
        for (const e of edgeItems) count(e.stored, true);
      }

      for (const x of of('existing')) {
        count(x.stored, await deps.patchBrand(x.stored, x.patch, x.seed, ctx));
      }
      return counts;
    },

    finish: () => [summaryEvent(tally)],
  };
}

function summaryEvent(tally: ReadonlyMap<BrandSeedItem['kind'], string[]>): SourceEvent {
  const n = (k: BrandSeedItem['kind']) => tally.get(k)?.length ?? 0;
  return {
    severity: 'info',
    eventType: 'brand_seed_summary',
    message:
      `${n('company')} company(ies), ${n('parent')} parent edge(s), ${n('brand')} new brand(s), ` +
      `${n('edge')} brand edge(s) and ${n('existing')} existing brand(s) to write.`,
    details: Object.fromEntries([...tally].map(([k, v]) => [k, v])),
  };
}

// ---------------------------------------------------------------------------------------------
// The dev database.

const fail = (error: { message: string }) => new DatabaseError(error.message, error);

function throwRejected(what: string, out: WriteResult): void {
  const r = out.rejected[0];
  if (r) throw new DatabaseError(`${what} ${r.key} not written: ${r.message}`);
}

const prov = {
  source_key: MANUAL_SOURCE_KEY,
  fetched_at: CITATIONS_READ_AT,
  method: 'manual',
  method_version: BRAND_SEED_METHOD_VERSION,
} as const;

export function supabaseBrandSeedDeps(db: ServiceClient): BrandSeedDeps {
  const writeCtx = (ctx: JobContext) => ({
    runId: ctx.runId,
    source: ctx.source,
    rawObjectId: null,
  });

  return {
    manualSourceId: manualSourceLoader(db),

    async loadCompanies(slugs) {
      const rows = await selectIn(db, 'companies', 'id, slug, review_status', 'slug', [
        ...new Set(slugs),
      ]);
      return rows as unknown as CompanyRow[];
    },

    async loadBrands(slugs) {
      const rows = await selectIn(
        db,
        'brands',
        'id, slug, name, aliases, is_private_label, locked_fields, status, review_status, source_id, source_url',
        'slug',
        [...new Set(slugs)],
      );
      return rows as unknown as BrandRow[];
    },

    async loadBrandEdges(brandIds) {
      const rows = await selectIn(
        db,
        'brand_ownership',
        'id, brand_id, company_id, relation, valid_from, valid_to, review_status, source_url',
        'brand_id',
        [...new Set(brandIds)],
      );
      return rows.map((r) => ({ ...r, id: String(r.id) })) as unknown as BrandEdgeRow[];
    },

    async loadCompanyEdges(childIds) {
      const rows = await selectIn(
        db,
        'company_ownership',
        'id, parent_company_id, child_company_id, relation, share_pct, valid_from, valid_to, review_status, source_url',
        'child_company_id',
        [...new Set(childIds)],
      );
      return rows.map((r) => ({
        ...r,
        id: String(r.id),
        share_pct: r.share_pct === null ? null : Number(r.share_pct),
      })) as unknown as CompanyEdgeRow[];
    },

    async writeCompanies(seeds, ctx) {
      const records = seeds.map((s) =>
        CompanyRecordSchema.parse({
          slug: s.slug,
          name: s.name,
          legal_name: s.legal_name,
          kind: s.kind,
          ownership_type: s.ownership_type,
          country: s.country,
          headquarters: s.headquarters,
          wikipedia_title: s.wikipedia_title,
          source_url: s.citation,
          ...prov,
        }),
      );
      throwRejected('Company', await companyWriter(db).upsert(records, writeCtx(ctx)));
    },

    async writeParentEdges(seeds, ctx) {
      const records = seeds.map((s) =>
        CompanyOwnershipEdgeRecordSchema.parse({
          parent_company_slug: s.parent,
          child_company_slug: s.child,
          relation: s.relation,
          share_pct: s.share_pct,
          valid_from: s.valid_from,
          source_url: s.citation,
          ...prov,
        }),
      );
      throwRejected('Parent edge', await companyOwnershipWriter(db).upsert(records, writeCtx(ctx)));
    },

    async writeBrands(seeds, ctx) {
      const records = seeds.map((s) =>
        BrandRecordSchema.parse({
          slug: s.slug,
          name: s.name,
          aliases: s.spellings,
          is_private_label: s.isPrivateLabel,
          source_url: s.citation,
          ...prov,
        }),
      );
      throwRejected('Brand', await brandWriter(db).upsert(records, writeCtx(ctx)));
    },

    async writeBrandEdges(seeds, ctx) {
      const records = seeds.map((s) =>
        BrandOwnershipEdgeRecordSchema.parse({
          brand_slug: s.slug,
          company_slug: s.owner,
          relation: s.relation,
          source_url: s.citation,
          ...prov,
        }),
      );
      throwRejected('Brand edge', await brandOwnershipWriter(db).upsert(records, writeCtx(ctx)));
    },

    approve: (table, ids, ctx) =>
      approveAsAdmin(db, table, ids, {
        changes: {
          source: MANUAL_SOURCE_KEY,
          method_version: BRAND_SEED_METHOD_VERSION,
          ingestion_run_id: ctx.runId,
        },
        note: APPROVAL_NOTE,
      }),

    async patchBrand(stored, patch, seed, ctx) {
      // Only if the three fields are still what the job read, so a concurrent edit isn't lost.
      const { data, error } = await db
        .from('brands')
        .update(patch)
        .eq('id', stored.id)
        .eq('is_private_label', stored.is_private_label)
        .select('id, aliases, locked_fields');
      if (error) throw fail(error);
      const row = data?.[0];
      if (!row) return false;
      const changes: Record<string, unknown> = {};
      if (stored.is_private_label !== patch.is_private_label) {
        changes.is_private_label = [stored.is_private_label, patch.is_private_label];
      }
      if (!sameList(stored.aliases, patch.aliases))
        changes.aliases = [stored.aliases, patch.aliases];
      if (!sameList(stored.locked_fields, patch.locked_fields)) {
        changes.locked_fields = [stored.locked_fields, patch.locked_fields];
      }
      await writeAudit(db, [
        {
          table_name: 'brands',
          row_id: stored.id,
          action: 'update',
          changes: {
            ...changes,
            source: MANUAL_SOURCE_KEY,
            method: 'manual',
            method_version: BRAND_SEED_METHOD_VERSION,
            source_url: seed.citation,
            ingestion_run_id: ctx.runId,
          },
          note: `P4.12 brand-seed: ${APPROVAL_NOTE.slice('P4.12: '.length)}`,
        },
      ]);
      return true;
    },
  };
}
