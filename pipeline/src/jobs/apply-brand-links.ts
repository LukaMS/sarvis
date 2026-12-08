// The apply-brand-links job (P4.16, D-105): applies the brand → company candidates the gold set
// supports, and routes the rest as D-077 says.
//
// Per brand that is approved, active or defunct, and has no approved current owner:
// - its best pending `brand_company` candidate at or above its tier's threshold
//   (AUTO_ACCEPT_THRESHOLDS) is accepted (`auto`), and an approved `brand_ownership` edge with
//   `match_candidate_id` is written under the `sarvis-derived` source (`method = derived`);
// - below it, a brand on 20+ products gets one `review_queue` row: `match_candidate` for its best
//   candidate, or `brand` when it has none. The long tail gets nothing and stays without an owner.
//
// A brand is queued once: when any of its brand_company candidates or the brand itself already has
// a queue row (open or resolved), it isn't queued again. A conflict with the one-current-owner
// index (another approved owner) leaves the candidate pending. `prepare` loads everything (a few
// thousand rows) and `read` returns only brands with something to do, in id order, so a second run
// reads nothing.
import type { ServiceClient } from '../db/client.ts';
import { type AnyRow, fail, from, selectIn } from '../db/query.ts';
import { type ReviewItem, queueForReview } from '../db/writers/review.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import type { SourceEvent } from '../sources/source.ts';
import type { Job, JobContext } from './job.ts';

export const APPLY_BRAND_LINKS_JOB_NAME = 'apply-brand-links';
export const APPLY_BRAND_LINKS_JOB_VERSION = '1.0.0';
export const APPLY_BRAND_LINKS_METHOD_VERSION = `apply-brand-links@${APPLY_BRAND_LINKS_JOB_VERSION}`;

/**
 * Score per candidate tier at or above which a candidate is accepted without review. Set from
 * `npm run pipeline -- eval brand_company` (its calibration section). Empty since P4.16: on the
 * gold set no tier has 5+ tune-half proposals at 95% precision, so nothing is auto-accepted (D-105).
 */
export const AUTO_ACCEPT_THRESHOLDS: Readonly<Record<string, number>> = {};
/** Brands on at least this many products reach the review queue (D-077). */
export const QUEUE_MIN_PRODUCTS = 20;
const PAGE = 1000;

// ---------------------------------------------------------------------------------------------
// Rows.

export interface CandidateRow {
  id: number;
  subject_id: string;
  candidate_id: string;
  score: number;
  match_method: string;
  status: string;
}

export interface BrandRow {
  id: string;
  slug: string;
  name: string;
  review_status: string;
  status: string;
}

export interface BrandSubject {
  brand: BrandRow;
  products: number;
  hasOwner: boolean;
  /** Highest-scoring pending candidate (ties: lowest id). */
  best: (CandidateRow & { companySlug: string }) | null;
  /** The brand or one of its brand_company candidates already has a queue row. */
  queued: boolean;
}

export type Decision =
  | { kind: 'accept'; threshold: number }
  | { kind: 'queue_candidate' }
  | { kind: 'queue_brand' }
  | { kind: 'none' };

export interface ApplyItem {
  subject: BrandSubject;
  decision: Exclude<Decision, { kind: 'none' }>;
}

export interface EdgeOutcome {
  /** The edge was written (or a pending one approved) and the candidate accepted. */
  accepted: boolean;
}

export interface ApplyBrandLinksDeps {
  /** Every brand_company candidate, any status. */
  loadCandidates(): Promise<CandidateRow[]>;
  /** Brand ids with an approved current owner. */
  loadOwned(): Promise<Set<string>>;
  productCounts(): Promise<Map<string, number>>;
  loadBrands(ids: readonly string[]): Promise<BrandRow[]>;
  companySlugs(ids: readonly string[]): Promise<Map<string, string>>;
  /** Item ids that already have a queue row (any status), per table. */
  queuedIds(table: 'brands' | 'match_candidates', ids: readonly string[]): Promise<Set<string>>;
  accept(item: ApplyItem, ctx: JobContext): Promise<EdgeOutcome>;
  queue(items: ReviewItem[]): Promise<number>;
}

// ---------------------------------------------------------------------------------------------
// The rule (pure).

const eligible = (b: BrandRow) =>
  b.review_status === 'approved' && (b.status === 'active' || b.status === 'defunct');

export function decide(
  s: BrandSubject,
  thresholds: Readonly<Record<string, number>> = AUTO_ACCEPT_THRESHOLDS,
): Decision {
  if (!eligible(s.brand) || s.hasOwner) return { kind: 'none' };
  const t = s.best ? thresholds[s.best.match_method] : undefined;
  if (s.best && t !== undefined && s.best.score >= t) return { kind: 'accept', threshold: t };
  if (s.products < QUEUE_MIN_PRODUCTS || s.queued) return { kind: 'none' };
  return s.best ? { kind: 'queue_candidate' } : { kind: 'queue_brand' };
}

/** Bigger brands first in the admin's list: 50 at 20 products, 90 from 2,000. */
export const priorityOf = (products: number) =>
  Math.min(90, 50 + Math.floor((products - QUEUE_MIN_PRODUCTS) / 50));

export function queueItem(item: ApplyItem): ReviewItem {
  const { brand, products, best } = item.subject;
  if (item.decision.kind === 'queue_candidate' && best) {
    return {
      item_type: 'match_candidate',
      item_table: 'match_candidates',
      item_id: String(best.id),
      priority: priorityOf(products),
      reason:
        `Brand "${brand.name}" (${brand.slug}) is on ${products} products and has no owner. ` +
        `Best candidate: ${best.companySlug} (${best.match_method}, score ${best.score}), ` +
        `below the auto-accept bar. Accept, reject or pick another owner.`,
    };
  }
  return {
    item_type: 'brand',
    item_table: 'brands',
    item_id: brand.id,
    priority: priorityOf(products),
    reason:
      `Brand "${brand.name}" (${brand.slug}) is on ${products} products and has no owner ` +
      `and no owner candidate. Find its owner.`,
  };
}

/** Picks each brand's best pending candidate. */
export function bestPending(rows: readonly CandidateRow[]): Map<string, CandidateRow> {
  const out = new Map<string, CandidateRow>();
  for (const r of rows) {
    if (r.status !== 'pending') continue;
    const cur = out.get(r.subject_id);
    if (!cur || r.score > cur.score || (r.score === cur.score && r.id < cur.id)) {
      out.set(r.subject_id, r);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The job.

interface Tally {
  subjects: number;
  accepted: number;
  conflicts: number;
  queuedCandidate: number;
  queuedBrand: number;
  /** Brands on 20+ products, by their best tier ('none' without a candidate). */
  bigByTier: Record<string, number>;
  /** Products of the brands accepted. */
  acceptedProducts: number;
}

const emptyTally = (): Tally => ({
  subjects: 0,
  accepted: 0,
  conflicts: 0,
  queuedCandidate: 0,
  queuedBrand: 0,
  bigByTier: {},
  acceptedProducts: 0,
});

export function createApplyBrandLinksJob(
  deps: ApplyBrandLinksDeps,
  opts: { thresholds?: Readonly<Record<string, number>>; batchSize?: number } = {},
): Job<ApplyItem, ApplyItem> {
  const thresholds = opts.thresholds ?? AUTO_ACCEPT_THRESHOLDS;
  let todo: ApplyItem[] = [];
  let tally = emptyTally();
  let prepared = false;

  return {
    name: APPLY_BRAND_LINKS_JOB_NAME,
    version: APPLY_BRAND_LINKS_JOB_VERSION,
    batchSize: opts.batchSize ?? 200,

    async prepare(ctx) {
      tally = emptyTally();
      const [candidates, owned, counts] = await Promise.all([
        deps.loadCandidates(),
        deps.loadOwned(),
        deps.productCounts(),
      ]);
      const best = bestPending(candidates);
      const ids = new Set(best.keys());
      for (const [id, n] of counts) if (n >= QUEUE_MIN_PRODUCTS && !owned.has(id)) ids.add(id);
      const brands = await deps.loadBrands([...ids]);
      const slugs = await deps.companySlugs([
        ...new Set([...best.values()].map((c) => c.candidate_id)),
      ]);
      const queuedBrands = await deps.queuedIds('brands', [...ids]);
      const candidateIds = candidates.filter((c) => ids.has(c.subject_id));
      const queuedCands = await deps.queuedIds(
        'match_candidates',
        candidateIds.map((c) => String(c.id)),
      );
      const queuedVia = new Set(
        candidateIds.filter((c) => queuedCands.has(String(c.id))).map((c) => c.subject_id),
      );

      todo = [];
      for (const brand of [...brands].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
        const b = best.get(brand.id);
        const subject: BrandSubject = {
          brand,
          products: counts.get(brand.id) ?? 0,
          hasOwner: owned.has(brand.id),
          best: b ? { ...b, companySlug: slugs.get(b.candidate_id) ?? b.candidate_id } : null,
          queued: queuedBrands.has(brand.id) || queuedVia.has(brand.id),
        };
        if (!eligible(brand) || subject.hasOwner) continue;
        tally.subjects++;
        if (subject.products >= QUEUE_MIN_PRODUCTS) {
          const tier = subject.best?.match_method ?? 'none';
          tally.bigByTier[tier] = (tally.bigByTier[tier] ?? 0) + 1;
        }
        const decision = decide(subject, thresholds);
        if (decision.kind !== 'none') todo.push({ subject, decision });
      }
      prepared = true;
      ctx.log.info('Brands loaded.', {
        candidates: candidates.length,
        subjects: tally.subjects,
        to_do: todo.length,
        thresholds: Object.keys(thresholds).length,
      });
    },

    async read(after, limit) {
      if (!prepared) throw new ConfigurationError('apply-brand-links read before prepare.');
      return todo.filter((t) => after === null || t.subject.brand.id > after).slice(0, limit);
    },

    idOf: (item) => item.subject.brand.id,

    work(items) {
      return { changes: items, unchanged: 0 };
    },

    async write(changes, ctx): Promise<UpsertCounts> {
      const counts = emptyUpsertCounts();
      for (const c of changes.filter((x) => x.decision.kind === 'accept')) {
        const { accepted } = await deps.accept(c, ctx);
        if (accepted) {
          counts.inserted++;
          tally.accepted++;
          tally.acceptedProducts += c.subject.products;
        } else tally.conflicts++;
      }
      const queue = changes.filter((x) => x.decision.kind !== 'accept');
      if (queue.length > 0) {
        const n = await deps.queue(queue.map(queueItem));
        counts.inserted += n;
        for (const q of queue) {
          if (q.decision.kind === 'queue_candidate') tally.queuedCandidate++;
          else tally.queuedBrand++;
        }
      }
      return counts;
    },

    finish: () => [
      {
        severity: 'info',
        eventType: 'apply_brand_links_summary',
        message:
          `${tally.subjects} brand(s) without an owner: ${tally.accepted} link(s) accepted ` +
          `(${tally.acceptedProducts} products), ${tally.conflicts} left pending on a conflict; ` +
          `queued ${tally.queuedCandidate} candidate(s) and ${tally.queuedBrand} brand(s) with none.`,
        details: {
          thresholds,
          subjects: tally.subjects,
          accepted: tally.accepted,
          accepted_products: tally.acceptedProducts,
          conflicts: tally.conflicts,
          queued_candidate: tally.queuedCandidate,
          queued_brand: tally.queuedBrand,
          big_by_best_tier: tally.bigByTier,
        },
      } satisfies SourceEvent,
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// The dev database.

async function allPages<T>(
  what: string,
  page: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let a = 0; ; a += PAGE) {
    const { data, error } = await page(a, a + PAGE - 1);
    if (error) throw new DatabaseError(`${what}: ${(error as { message: string }).message}`, error);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

export function supabaseApplyBrandLinksDeps(db: ServiceClient): ApplyBrandLinksDeps {
  return {
    async loadCandidates() {
      const rows = await allPages<CandidateRow>('Reading candidates', (a, b) =>
        db
          .from('match_candidates')
          .select('id, subject_id, candidate_id, score, match_method, status')
          .eq('kind', 'brand_company')
          .order('id')
          .range(a, b),
      );
      return rows.map((r) => ({ ...r, score: Number(r.score) }));
    },

    async loadOwned() {
      const rows = await allPages<{ brand_id: string | null }>('Reading owners', (a, b) =>
        db.from('brand_current_owner').select('brand_id').order('brand_id').range(a, b),
      );
      return new Set(rows.flatMap((r) => (r.brand_id ? [r.brand_id] : [])));
    },

    async productCounts() {
      const rows = await allPages<{ brand_id: string; products: number }>(
        'Counting products per brand',
        (a, b) => db.rpc('brand_product_counts').range(a, b),
      );
      return new Map(rows.map((r) => [r.brand_id, Number(r.products)]));
    },

    async loadBrands(ids) {
      const rows = await selectIn(db, 'brands', 'id, slug, name, review_status, status', 'id', ids);
      return rows as unknown as BrandRow[];
    },

    async companySlugs(ids) {
      const rows = await selectIn(db, 'companies', 'id, slug', 'id', ids);
      return new Map(rows.map((r) => [r.id as string, r.slug as string]));
    },

    async queuedIds(table, ids) {
      const rows = await selectIn(db, 'review_queue', 'id, item_id', 'item_id', ids, (q) =>
        q.eq('item_table', table),
      );
      return new Set(rows.map((r) => r.item_id as string));
    },

    async accept(item, ctx) {
      const best = item.subject.best!;
      const now = new Date().toISOString();
      const approve = {
        review_status: 'approved',
        decision_method: 'auto',
        reviewed_at: now,
        match_candidate_id: best.id,
      };
      // The edge key ignores valid_to, so an existing edge for the pair (another source's
      // pending one) is approved in place; anything else is a conflict.
      const existing = await selectIn(
        db,
        'brand_ownership',
        'id, review_status, valid_to, valid_from',
        'brand_id',
        [best.subject_id],
        (q) => q.eq('company_id', best.candidate_id).eq('relation', 'owner').is('valid_from', null),
      );
      const edge = existing[0] as AnyRow | undefined;
      if (edge) {
        if (edge.review_status !== 'pending' || edge.valid_to !== null) return { accepted: false };
        const { data, error } = await from(db, 'brand_ownership')
          .update(approve)
          .eq('id', edge.id)
          .eq('review_status', 'pending')
          .select('id');
        if (error) {
          if (error.code === '23505') return { accepted: false };
          fail('Approving brand_ownership', error);
        }
        if ((data ?? []).length === 0) return { accepted: false };
      } else {
        const { error } = await from(db, 'brand_ownership').insert([
          {
            brand_id: best.subject_id,
            company_id: best.candidate_id,
            relation: 'owner',
            confidence: best.score,
            source_id: ctx.source.id,
            fetched_at: now,
            method: 'derived',
            method_version: APPLY_BRAND_LINKS_METHOD_VERSION,
            ingestion_run_id: ctx.runId,
            ...approve,
          },
        ]);
        // 23505: the one-current-owner index (an owner arrived since prepare). Stays pending.
        if (error) {
          if (error.code === '23505') return { accepted: false };
          fail('Inserting brand_ownership', error);
        }
      }
      const { error } = await db
        .from('match_candidates')
        .update({ status: 'accepted', decision_method: 'auto', decided_at: now })
        .eq('id', best.id)
        .eq('status', 'pending');
      if (error) throw new DatabaseError(`Accepting candidate: ${error.message}`, error);
      return { accepted: true };
    },

    queue: (items) => queueForReview(db, items),
  };
}
