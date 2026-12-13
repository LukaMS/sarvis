// The brand-fix job (P4.25a, D-100): writes the owner-approved brand corrections (brand-fix-list.ts).
//
// It embeds brand-seed for the new companies, brands and parent edges, then adds the kinds
// brand-seed doesn't have. Items, in id order (so a close always comes before the add that
// replaces it, which the one-current-owner index needs): `1:` to `5:` brand-seed's items,
// `6:<brand>` closeOwner, `7:<brand>` addOwner, `8:<brand>:<key>` dropAlias, `9:<company>`
// setCountry, `a:<brand>` mergeBrand. `prepare` keeps only the items that still need work, so a
// second run reads nothing.
//
// A wrong edge is set to `rejected` (never deleted) with an `audit_log` row; new edges go through
// the domain writer under the `manual` source and are approved with `decision_method = admin`.
// The job refuses to write (ConfigurationError) when the database disagrees with the list.
import { brandKeyRaw } from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { selectIn } from '../db/query.ts';
import { DatabaseError, ConfigurationError } from '../errors.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import type { SourceEvent } from '../sources/source.ts';
import { MANUAL_SOURCE_KEY, writeAudit } from './admin-writes.ts';
import {
  type ActivateBrandFix,
  type AddOwnerFix,
  type BrandFix,
  type CloseOwnerFix,
  type CloseParentFix,
  type DropAliasFix,
  FIXES,
  FIX_BRANDS,
  FIX_COMPANIES,
  FIX_PARENTS,
  type MergeBrandFix,
  type SetCountryFix,
} from './brand-fix-list.ts';
import {
  type BrandEdgeRow,
  type CompanyEdgeRow,
  type BrandRow,
  type BrandSeedDeps,
  type BrandSeedItem,
  createBrandSeedJob,
  supabaseBrandSeedDeps,
} from './brand-seed.ts';
import type { BrandSeed, CompanySeed, ParentEdgeSeed } from './brand-list.ts';
import type { Job, JobContext } from './job.ts';

export const BRAND_FIX_JOB_NAME = 'brand-fix';
export const BRAND_FIX_JOB_VERSION = '1.2.0';
export const BRAND_FIX_METHOD_VERSION = `brand-fix@${BRAND_FIX_JOB_VERSION}`;
const NOTE = 'P4.25: the owner approved the brand correction list on 2026-12-07 (D-100).';

export interface FixCompanyRow {
  id: string;
  slug: string;
  review_status: string;
  country: string | null;
  locked_fields: string[];
}

export type BrandFixItem =
  | { kind: 'seed'; id: string; item: BrandSeedItem }
  | { kind: 'close'; id: string; fix: CloseOwnerFix; edge: BrandEdgeRow }
  | { kind: 'add'; id: string; fix: AddOwnerFix; stored: BrandEdgeRow | null }
  | {
      kind: 'alias';
      id: string;
      fix: DropAliasFix;
      brand: BrandRow;
      patch: { aliases: string[]; locked_fields: string[] };
    }
  | { kind: 'closeParent'; id: string; fix: CloseParentFix; edge: CompanyEdgeRow }
  | { kind: 'activate'; id: string; fix: ActivateBrandFix; brand: BrandRow }
  | { kind: 'country'; id: string; fix: SetCountryFix; company: FixCompanyRow }
  | { kind: 'merge'; id: string; fix: MergeBrandFix; brand: BrandRow; into: BrandRow };

export interface BrandFixDeps extends BrandSeedDeps {
  loadFixCompanies(slugs: readonly string[]): Promise<FixCompanyRow[]>;
  /** Sets an approved edge to `rejected` with an audit row; false when it changed meanwhile. */
  closeEdge(edge: BrandEdgeRow, fix: CloseOwnerFix, ctx: JobContext): Promise<boolean>;
  /** Sets an approved company → parent edge to `rejected` with an audit row (P4.43). */
  closeCompanyEdge(edge: CompanyEdgeRow, fix: CloseParentFix, ctx: JobContext): Promise<boolean>;
  /** Sets a `defunct` brand to `active` with an audit row; false when it changed meanwhile. */
  activateBrand(brand: BrandRow, fix: ActivateBrandFix, ctx: JobContext): Promise<boolean>;
  patchAliases(
    brand: BrandRow,
    patch: { aliases: string[]; locked_fields: string[] },
    fix: DropAliasFix,
    ctx: JobContext,
  ): Promise<boolean>;
  patchCountry(company: FixCompanyRow, fix: SetCountryFix, ctx: JobContext): Promise<boolean>;
  mergeBrand(
    brand: BrandRow,
    into: BrandRow,
    fix: MergeBrandFix,
    ctx: JobContext,
  ): Promise<boolean>;
}

const OWNER_RELATIONS = new Set(['owner', 'private_label_of']);
const isCurrentOwner = (e: BrandEdgeRow) =>
  OWNER_RELATIONS.has(e.relation) && e.valid_to === null && e.review_status === 'approved';

/** The aliases and locks a brand needs once `alias` is dropped; null when it already has them. */
export function aliasPatch(
  brand: Pick<BrandRow, 'slug' | 'name' | 'aliases' | 'locked_fields'>,
  alias: string,
): { aliases: string[]; locked_fields: string[] } | null {
  const key = brandKeyRaw(alias);
  if (brandKeyRaw(brand.name) === key) {
    throw new ConfigurationError(`Brand ${brand.slug}: "${alias}" is its name, not an alias.`);
  }
  const aliases = brand.aliases.filter((a) => brandKeyRaw(a) !== key);
  const locked = brand.locked_fields.includes('aliases')
    ? brand.locked_fields
    : [...brand.locked_fields, 'aliases'];
  if (aliases.length === brand.aliases.length && locked === brand.locked_fields) return null;
  return { aliases, locked_fields: locked };
}

/** Throws when the list itself is inconsistent. */
export function checkFixes(fixes: readonly BrandFix[]): void {
  const seen = new Set<string>();
  for (const f of fixes) {
    if (!f.citation.startsWith('https://')) {
      throw new ConfigurationError(`Fix ${f.row} (${f.kind}) has no https citation.`);
    }
    const k = fixId(f);
    if (seen.has(k)) throw new ConfigurationError(`Duplicate fix ${k}.`);
    seen.add(k);
  }
}

function fixId(f: BrandFix): string {
  switch (f.kind) {
    case 'closeOwner':
      return `6:${f.brand}:${f.owner}`;
    case 'addOwner':
      return `7:${f.brand}`;
    case 'dropAlias':
      return `8:${f.brand}:${brandKeyRaw(f.alias)}`;
    case 'setCountry':
      return `9:${f.company}`;
    case 'mergeBrand':
      return `a:${f.brand}`;
    case 'activateBrand':
      return `b:${f.brand}`;
    case 'closeParent':
      // Sorts before every seed item: the one-controlling-parent index needs the close first.
      return `0:${f.child}:${f.parent}`;
  }
}

export function createBrandFixJob(
  deps: BrandFixDeps,
  opts: {
    fixes?: readonly BrandFix[];
    companies?: readonly CompanySeed[];
    brands?: readonly BrandSeed[];
    parents?: readonly ParentEdgeSeed[];
    batchSize?: number;
  } = {},
): Job<BrandFixItem, BrandFixItem> {
  const fixes = opts.fixes ?? FIXES;
  const closingEdgeIds = new Set<string>();
  const seedJob = createBrandSeedJob(deps, {
    brands: opts.brands ?? FIX_BRANDS,
    companies: opts.companies ?? FIX_COMPANIES,
    parents: opts.parents ?? FIX_PARENTS,
    batchSize: opts.batchSize,
    closingEdgeIds,
  });
  let items: BrandFixItem[] = [];
  let tally = new Map<BrandFixItem['kind'], number>();

  return {
    name: BRAND_FIX_JOB_NAME,
    version: BRAND_FIX_JOB_VERSION,
    batchSize: opts.batchSize ?? 500,

    async prepare(ctx) {
      tally = new Map();
      checkFixes(fixes);
      closingEdgeIds.clear();
      const out: BrandFixItem[] = [];
      // Parent edges to close come first: the seed's new parent edge may replace them.
      const parentFixes = fixes.filter((f): f is CloseParentFix => f.kind === 'closeParent');
      if (parentFixes.length > 0) {
        const cos = new Map(
          (await deps.loadFixCompanies(parentFixes.flatMap((f) => [f.child, f.parent]))).map(
            (c) => [c.slug, c],
          ),
        );
        const cEdges = await deps.loadCompanyEdges(
          parentFixes.flatMap((f) => cos.get(f.child)?.id ?? []),
        );
        for (const f of parentFixes) {
          const child = cos.get(f.child);
          const parent = cos.get(f.parent);
          if (!child || !parent) {
            throw new ConfigurationError(
              `Company ${f.child} or ${f.parent} (${f.row}) is missing.`,
            );
          }
          const edge = cEdges.find(
            (e) =>
              e.child_company_id === child.id &&
              e.parent_company_id === parent.id &&
              e.valid_to === null &&
              e.review_status === 'approved',
          );
          if (edge) {
            closingEdgeIds.add(edge.id);
            out.push({ kind: 'closeParent', id: fixId(f), fix: f, edge });
          }
        }
      }
      await seedJob.prepare?.(ctx);
      out.push(
        ...(await seedJob.read(null, 1_000_000, ctx)).map((item): BrandFixItem => ({
          kind: 'seed',
          id: seedJob.idOf(item),
          item,
        })),
      );

      const brandSlugs = [...new Set(fixes.flatMap((f) => ('brand' in f ? [f.brand] : [])))];
      const intoSlugs = fixes.flatMap((f) => (f.kind === 'mergeBrand' ? [f.into] : []));
      const brands = new Map(
        (await deps.loadBrands([...brandSlugs, ...intoSlugs])).map((b) => [b.slug, b]),
      );
      const companySlugs = fixes.flatMap((f) =>
        f.kind === 'closeOwner' || f.kind === 'addOwner'
          ? [f.owner]
          : f.kind === 'setCountry'
            ? [f.company]
            : [],
      );
      const companies = new Map(
        (await deps.loadFixCompanies(companySlugs)).map((c) => [c.slug, c]),
      );
      const created = new Set((opts.companies ?? FIX_COMPANIES).map((c) => c.slug));
      const reviving = new Set(fixes.flatMap((f) => (f.kind === 'activateBrand' ? [f.brand] : [])));
      const brandOf = (slug: string, row: string) => {
        const b = brands.get(slug);
        if (b && reviving.has(slug) && b.status === 'defunct') return b;
        if (!b || b.review_status !== 'approved' || b.status !== 'active') {
          throw new ConfigurationError(
            `Brand ${slug} (${row}) is ${b ? `${b.review_status}/${b.status}` : 'missing'}, ` +
              'not an approved active brand.',
          );
        }
        return b;
      };
      const companyOf = (slug: string, row: string) => {
        const c = companies.get(slug);
        if (!c && !created.has(slug)) {
          throw new ConfigurationError(`Company ${slug} (${row}) is missing.`);
        }
        if (c && c.review_status !== 'approved' && !created.has(slug)) {
          throw new ConfigurationError(`Company ${slug} (${row}) is ${c.review_status}.`);
        }
        return c ?? null;
      };

      const edges = await deps.loadBrandEdges(
        [...brands.values()].filter((b) => brandSlugs.includes(b.slug)).map((b) => b.id),
      );
      // Current owners the list closes, so an add may replace them.
      const closing = new Set(
        fixes.flatMap((f) => (f.kind === 'closeOwner' ? [`${f.brand}:${f.owner}`] : [])),
      );

      for (const f of fixes) {
        const id = fixId(f);
        if (f.kind === 'closeOwner') {
          const b = brandOf(f.brand, f.row);
          const c = companyOf(f.owner, f.row);
          const edge = edges.find(
            (e) => e.brand_id === b.id && e.company_id === c?.id && isCurrentOwner(e),
          );
          if (edge) out.push({ kind: 'close', id, fix: f, edge });
        } else if (f.kind === 'addOwner') {
          const b = brandOf(f.brand, f.row);
          const c = companyOf(f.owner, f.row);
          const mine = edges.find(
            (e) =>
              e.brand_id === b.id &&
              e.company_id === c?.id &&
              e.relation === f.relation &&
              e.valid_from === null,
          );
          const slugOfId = new Map([...companies.values()].map((x) => [x.id, x.slug]));
          const blocked = edges.filter(
            (e) =>
              e.brand_id === b.id &&
              isCurrentOwner(e) &&
              e !== mine &&
              !closing.has(`${f.brand}:${slugOfId.get(e.company_id)}`),
          );
          if (blocked.length > 0) {
            throw new ConfigurationError(
              `Brand ${f.brand} (${f.row}) already has another current owner the list doesn't close.`,
            );
          }
          if (mine && mine.review_status !== 'pending' && mine.review_status !== 'approved') {
            throw new ConfigurationError(
              `Brand ${f.brand}'s edge to ${f.owner} is ${mine.review_status}.`,
            );
          }
          const done = mine?.review_status === 'approved' && mine.valid_to === null;
          if (!done) out.push({ kind: 'add', id, fix: f, stored: mine ?? null });
        } else if (f.kind === 'closeParent') {
          continue; // collected above
        } else if (f.kind === 'activateBrand') {
          const b = brands.get(f.brand);
          if (!b || b.review_status !== 'approved') {
            throw new ConfigurationError(`Brand ${f.brand} (${f.row}) is not an approved brand.`);
          }
          const lockedStatus = b.locked_fields.includes('status');
          if (b.status === 'defunct' || (b.status === 'active' && !lockedStatus)) {
            out.push({ kind: 'activate', id, fix: f, brand: b });
          } else if (b.status !== 'active') {
            throw new ConfigurationError(`Brand ${f.brand} (${f.row}) is ${b.status}.`);
          }
        } else if (f.kind === 'dropAlias') {
          const b = brandOf(f.brand, f.row);
          const patch = aliasPatch(b, f.alias);
          if (patch) out.push({ kind: 'alias', id, fix: f, brand: b, patch });
        } else if (f.kind === 'setCountry') {
          const c = companyOf(f.company, f.row);
          if (!c) throw new ConfigurationError(`Company ${f.company} (${f.row}) is missing.`);
          if (c.country !== f.country || !c.locked_fields.includes('country')) {
            out.push({ kind: 'country', id, fix: f, company: c });
          }
        } else {
          const b = brands.get(f.brand);
          if (b?.status === 'merged') continue;
          const into = brandOf(f.into, f.row);
          out.push({ kind: 'merge', id, fix: f, brand: brandOf(f.brand, f.row), into });
        }
      }
      items = out.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    },

    async read(after, limit) {
      return items.filter((i) => after === null || i.id > after).slice(0, limit);
    },

    idOf: (item) => item.id,

    work(batch) {
      for (const i of batch) tally.set(i.kind, (tally.get(i.kind) ?? 0) + 1);
      return { changes: batch, unchanged: 0 };
    },

    async write(changes, ctx): Promise<UpsertCounts> {
      const counts = emptyUpsertCounts();
      const of0 = changes.filter(
        (c): c is Extract<BrandFixItem, { kind: 'closeParent' }> => c.kind === 'closeParent',
      );
      for (const x of of0) {
        if (await deps.closeCompanyEdge(x.edge, x.fix, ctx)) counts.updated++;
        else counts.unchanged++;
      }
      const seeds = changes.flatMap((c) => (c.kind === 'seed' ? [c.item] : []));
      if (seeds.length > 0) {
        const c = await seedJob.write(seeds, ctx);
        counts.inserted += c.inserted;
        counts.updated += c.updated;
        counts.unchanged += c.unchanged;
      }
      const of = <K extends BrandFixItem['kind']>(kind: K) =>
        changes.filter((c): c is Extract<BrandFixItem, { kind: K }> => c.kind === kind);

      for (const x of of('close')) {
        if (await deps.closeEdge(x.edge, x.fix, ctx)) counts.updated++;
        else counts.unchanged++;
      }

      const adds = of('add');
      if (adds.length > 0) {
        await deps.writeBrandEdges(
          adds.map((a) => ({
            slug: a.fix.brand,
            name: a.fix.brand,
            owner: a.fix.owner,
            relation: a.fix.relation,
            isPrivateLabel: false,
            existing: true,
            spellings: [],
            citation: a.fix.citation,
          })),
          ctx,
        );
        const brands = new Map(
          (await deps.loadBrands(adds.map((a) => a.fix.brand))).map((b) => [b.slug, b.id]),
        );
        const owners = new Map(
          (await deps.loadCompanies(adds.map((a) => a.fix.owner))).map((c) => [c.slug, c.id]),
        );
        const loaded = await deps.loadBrandEdges([...brands.values()]);
        const pending = adds.flatMap(({ fix }) => {
          const e = loaded.find(
            (x) =>
              x.brand_id === brands.get(fix.brand) &&
              x.company_id === owners.get(fix.owner) &&
              x.relation === fix.relation &&
              x.valid_from === null,
          );
          return e?.review_status === 'pending' ? [e.id] : [];
        });
        await deps.approve('brand_ownership', pending, ctx);
        for (const a of adds) {
          if (a.stored) counts.updated++;
          else counts.inserted++;
        }
      }

      for (const x of of('activate')) {
        if (await deps.activateBrand(x.brand, x.fix, ctx)) counts.updated++;
        else counts.unchanged++;
      }
      for (const x of of('alias')) {
        if (await deps.patchAliases(x.brand, x.patch, x.fix, ctx)) counts.updated++;
        else counts.unchanged++;
      }
      for (const x of of('country')) {
        if (await deps.patchCountry(x.company, x.fix, ctx)) counts.updated++;
        else counts.unchanged++;
      }
      for (const x of of('merge')) {
        if (await deps.mergeBrand(x.brand, x.into, x.fix, ctx)) counts.updated++;
        else counts.unchanged++;
      }
      return counts;
    },

    finish: (): SourceEvent[] => [
      {
        severity: 'info',
        eventType: 'brand_fix_summary',
        message:
          `${tally.get('seed') ?? 0} seed item(s), ${tally.get('close') ?? 0} edge(s) to close, ` +
          `${tally.get('add') ?? 0} to add, ${tally.get('alias') ?? 0} alias(es) to drop, ` +
          `${tally.get('country') ?? 0} country(ies) to set and ${tally.get('merge') ?? 0} merge(s), ` +
          `${tally.get('closeParent') ?? 0} parent edge(s) to close and ` +
          `${tally.get('activate') ?? 0} brand(s) to reactivate.`,
        details: Object.fromEntries(tally),
      },
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// The dev database.

const fail = (error: { message: string }) => new DatabaseError(error.message, error);

function auditChanges(fix: BrandFix, ctx: JobContext, changes: Record<string, unknown>) {
  return {
    ...changes,
    source: MANUAL_SOURCE_KEY,
    method: 'manual',
    method_version: BRAND_FIX_METHOD_VERSION,
    source_url: fix.citation,
    audit_row: fix.row,
    ingestion_run_id: ctx.runId,
  };
}

export function supabaseBrandFixDeps(db: ServiceClient): BrandFixDeps {
  const seedDeps = supabaseBrandSeedDeps(db);
  return {
    ...seedDeps,

    async loadFixCompanies(slugs) {
      const rows = await selectIn(
        db,
        'companies',
        'id, slug, review_status, country, locked_fields',
        'slug',
        [...new Set(slugs)],
      );
      return rows as unknown as FixCompanyRow[];
    },

    async closeEdge(edge, fix, ctx) {
      const { data, error } = await db
        .from('brand_ownership')
        .update({
          review_status: 'rejected',
          decision_method: 'admin',
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', edge.id)
        .eq('review_status', 'approved')
        .select('id');
      if (error) throw fail(error);
      if (!data?.[0]) return false;
      await writeAudit(db, [
        {
          table_name: 'brand_ownership',
          row_id: edge.id,
          action: 'review',
          changes: auditChanges(fix, ctx, { review_status: ['approved', 'rejected'] }),
          note: `${NOTE} Wrong owner edge closed (${fix.row}).`,
        },
      ]);
      return true;
    },

    async closeCompanyEdge(edge, fix, ctx) {
      const { data, error } = await db
        .from('company_ownership')
        .update({
          review_status: 'rejected',
          decision_method: 'admin',
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', edge.id)
        .eq('review_status', 'approved')
        .select('id');
      if (error) throw fail(error);
      if (!data?.[0]) return false;
      await writeAudit(db, [
        {
          table_name: 'company_ownership',
          row_id: edge.id,
          action: 'review',
          changes: auditChanges(fix, ctx, { review_status: ['approved', 'rejected'] }),
          note: `${NOTE} Out-of-date parent edge closed (${fix.row}).`,
        },
      ]);
      return true;
    },

    async activateBrand(brand, fix, ctx) {
      // Lock `status` so the next Wikidata run doesn't set the brand `defunct` again (P5B.7).
      const locked = brand.locked_fields.includes('status')
        ? brand.locked_fields
        : [...brand.locked_fields, 'status'];
      const { data, error } = await db
        .from('brands')
        .update({ status: 'active', locked_fields: locked })
        .eq('id', brand.id)
        .in('status', ['defunct', 'active'])
        .select('id');
      if (error) throw fail(error);
      if (!data?.[0]) return false;
      await writeAudit(db, [
        {
          table_name: 'brands',
          row_id: brand.id,
          action: 'update',
          changes: auditChanges(fix, ctx, {
            status: [brand.status, 'active'],
            locked_fields: [brand.locked_fields, locked],
          }),
          note: `${NOTE} Brand reactivated: the defunct same-name business is not this brand (${fix.row}).`,
        },
      ]);
      return true;
    },

    async patchAliases(brand, patch, fix, ctx) {
      const { data, error } = await db.from('brands').update(patch).eq('id', brand.id).select('id');
      if (error) throw fail(error);
      if (!data?.[0]) return false;
      await writeAudit(db, [
        {
          table_name: 'brands',
          row_id: brand.id,
          action: 'update',
          changes: auditChanges(fix, ctx, {
            aliases: [brand.aliases, patch.aliases],
            locked_fields: [brand.locked_fields, patch.locked_fields],
          }),
          note: `${NOTE} Misleading alias dropped and locked (${fix.row}).`,
        },
      ]);
      return true;
    },

    async patchCountry(company, fix, ctx) {
      const locked = company.locked_fields.includes('country')
        ? company.locked_fields
        : [...company.locked_fields, 'country'];
      const { data, error } = await db
        .from('companies')
        .update({ country: fix.country, locked_fields: locked })
        .eq('id', company.id)
        .select('id');
      if (error) throw fail(error);
      if (!data?.[0]) return false;
      await writeAudit(db, [
        {
          table_name: 'companies',
          row_id: company.id,
          action: 'update',
          changes: auditChanges(fix, ctx, {
            country: [company.country, fix.country],
            locked_fields: [company.locked_fields, locked],
          }),
          note: `${NOTE} Country corrected and locked (${fix.row}).`,
        },
      ]);
      return true;
    },

    async mergeBrand(brand, into, fix, ctx) {
      const { data, error } = await db
        .from('brands')
        .update({ status: 'merged', merged_into_id: into.id })
        .eq('id', brand.id)
        .eq('status', 'active')
        .select('id');
      if (error) throw fail(error);
      if (!data?.[0]) return false;
      await writeAudit(db, [
        {
          table_name: 'brands',
          row_id: brand.id,
          action: 'update',
          changes: auditChanges(fix, ctx, {
            status: ['active', 'merged'],
            merged_into_id: [null, into.id],
          }),
          note: `${NOTE} Duplicate brand merged into ${into.slug} (${fix.row}).`,
        },
      ]);
      return true;
    },
  };
}
