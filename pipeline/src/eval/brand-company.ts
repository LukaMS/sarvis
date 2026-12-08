// Scores a brand → company matcher against the gold set (P4.15). A matcher gives, per brand, its
// best proposed company with a tier and a score. A proposal is right when its company is in the
// row's `truth`, or when the company is the brand under another name and a company above it on
// its controlling chain is (P4.42, D-106). Pure; the database read is `loadBrandPredictions`.
import { brandKeyRaw } from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { DatabaseError } from '../errors.ts';
import { type BrandGoldRow, type Interval, type Split, wilson } from './gold.ts';

export interface Prediction {
  brandSlug: string;
  companySlug: string;
  /** `approved` for an edge users see, else the candidate's `match_method`. */
  tier: string;
  score: number;
  /**
   * Set when the company is the brand itself under another name (same brand key, e.g. company
   * `knorr` for brand Knorr): the companies above it on its approved controlling chain, nearest
   * first. Users see that chain, so the proposal is right when one of these is in `truth`.
   */
  above?: string[];
}

export interface Counts {
  /** Proposals at or above the threshold. */
  proposed: number;
  correct: number;
  precision: number | null;
  precisionCi: Interval;
}

export interface TierRow extends Counts {
  tier: string;
  threshold: number;
  /** Positives (rows whose truth is a catalog company) this tier proposes the right company for. */
  recallHits: number;
}

export interface EvalReport {
  split: Split | 'all';
  rows: number;
  unknown: number;
  positives: number;
  negatives: number;
  tiers: TierRow[];
  /** Positives found by any proposal at the threshold, over all positives. */
  recall: { threshold: number; hits: number; of: number; ci: Interval }[];
  approved: {
    strings: Counts;
    /** Same, each row counted once per product. */
    weighted: { products: number; correctProducts: number; precision: number | null };
  };
  wrong: {
    pairId: string;
    brand: string;
    tier: string;
    score: number;
    proposed: string;
    truth: string;
  }[];
  missed: { pairId: string; brand: string; truth: string }[];
}

export const THRESHOLDS = [0, 0.5, 0.6, 0.7, 0.8, 0.9];

function counts(proposed: number, correct: number): Counts {
  return {
    proposed,
    correct,
    precision: proposed === 0 ? null : correct / proposed,
    precisionCi: wilson(correct, proposed),
  };
}

export function evaluateBrands(
  gold: BrandGoldRow[],
  predictions: Prediction[],
  split: Split | 'all' = 'all',
): EvalReport {
  const byBrand = new Map(predictions.map((p) => [p.brandSlug, p]));
  const rows = gold.filter((r) => split === 'all' || r.split === split);
  const labelled = rows.filter((r) => r.kind !== 'unknown');
  const positives = labelled.filter((r) => r.kind === 'company');
  const isRight = (r: BrandGoldRow, p: Prediction) =>
    r.truth.includes(p.companySlug) || (p.above ?? []).some((s) => r.truth.includes(s));

  const tierNames = [...new Set(predictions.map((p) => p.tier))].sort();
  const tiers: TierRow[] = [];
  for (const tier of tierNames) {
    for (const threshold of THRESHOLDS) {
      let proposed = 0;
      let correct = 0;
      let recallHits = 0;
      for (const r of labelled) {
        const p = byBrand.get(r.brandSlug);
        if (!p || p.tier !== tier || p.score < threshold) continue;
        proposed++;
        if (isRight(r, p)) {
          correct++;
          recallHits++;
        }
      }
      if (proposed > 0) tiers.push({ tier, threshold, ...counts(proposed, correct), recallHits });
    }
  }

  const recall = THRESHOLDS.map((threshold) => {
    const hits = positives.filter((r) => {
      const p = byBrand.get(r.brandSlug);
      return p !== undefined && p.score >= threshold && isRight(r, p);
    }).length;
    return { threshold, hits, of: positives.length, ci: wilson(hits, positives.length) };
  });

  const approvedRows = labelled.filter((r) => byBrand.get(r.brandSlug)?.tier === 'approved');
  const okApproved = approvedRows.filter((r) => isRight(r, byBrand.get(r.brandSlug)!));
  const products = approvedRows.reduce((s, r) => s + r.products, 0);
  const correctProducts = okApproved.reduce((s, r) => s + r.products, 0);

  const wrong = labelled
    .flatMap((r) => {
      const p = byBrand.get(r.brandSlug);
      if (!p || isRight(r, p)) return [];
      return [
        {
          pairId: r.pairId,
          brand: r.brandSlug,
          tier: p.tier,
          score: p.score,
          proposed: p.companySlug,
          truth: r.kind === 'none' ? `none (${r.truthName})` : r.truth.join('|'),
        },
      ];
    })
    .sort((a, b) => b.score - a.score);
  const missed = positives
    .filter((r) => !byBrand.has(r.brandSlug))
    .map((r) => ({ pairId: r.pairId, brand: r.brandSlug, truth: r.truth.join('|') }));

  return {
    split,
    rows: rows.length,
    unknown: rows.length - labelled.length,
    positives: positives.length,
    negatives: labelled.length - positives.length,
    tiers,
    recall,
    approved: {
      strings: counts(approvedRows.length, okApproved.length),
      weighted: {
        products,
        correctProducts,
        precision: products === 0 ? null : correctProducts / products,
      },
    },
    wrong,
    missed,
  };
}

const pct = (x: number | null) => (x === null ? '–' : `${(x * 100).toFixed(0)}%`);
const ci = (i: Interval) => `${(i.lo * 100).toFixed(0)}–${(i.hi * 100).toFixed(0)}%`;

/** A report as markdown tables, for the console and PROGRESS. */
export function formatReport(r: EvalReport): string {
  const out: string[] = [];
  out.push(
    `### ${r.split} — ${r.rows} rows (${r.positives} with a catalog owner, ${r.negatives} without, ${r.unknown} unlabelled)`,
    '',
    '| tier | threshold | proposed | correct | precision | 95% CI |',
    '|---|---|---|---|---|---|',
  );
  for (const t of r.tiers) {
    out.push(
      `| ${t.tier} | ≥${t.threshold} | ${t.proposed} | ${t.correct} | ${pct(t.precision)} | ${ci(t.precisionCi)} |`,
    );
  }
  out.push(
    '',
    '| threshold | recall (any tier) | hits / positives | 95% CI |',
    '|---|---|---|---|',
  );
  for (const x of r.recall) {
    out.push(
      `| ≥${x.threshold} | ${pct(x.of === 0 ? null : x.hits / x.of)} | ${x.hits} / ${x.of} | ${ci(x.ci)} |`,
    );
  }
  const a = r.approved;
  out.push(
    '',
    `Approved chains: ${a.strings.correct}/${a.strings.proposed} strings right (${pct(a.strings.precision)}, CI ${ci(a.strings.precisionCi)}); by product count ${a.weighted.correctProducts}/${a.weighted.products} (${pct(a.weighted.precision)}).`,
  );
  if (r.wrong.length > 0) {
    out.push('', 'Wrong pairs:');
    for (const w of r.wrong) {
      out.push(`- ${w.pairId} ${w.brand} → ${w.proposed} [${w.tier} ${w.score}]; truth ${w.truth}`);
    }
  }
  if (r.missed.length > 0) {
    out.push('', 'Owner in the catalog, no proposal:');
    for (const m of r.missed) out.push(`- ${m.pairId} ${m.brand}; truth ${m.truth}`);
  }
  return out.join('\n');
}

/**
 * Reads the matcher's current output for the given brand slugs: the approved current owner edge if
 * there is one (tier `approved`), else the best pending `brand_company` candidate. A company with
 * the brand's own key gets `above` from `company_ultimate_parent.path`.
 */
export async function loadBrandPredictions(
  db: ServiceClient,
  brandSlugs: string[],
): Promise<Prediction[]> {
  const { data: brands, error: bErr } = await db
    .from('brands')
    .select('id, slug, name')
    .in('slug', brandSlugs);
  if (bErr) throw new DatabaseError(`eval: reading brands: ${bErr.message}`);
  const brandById = new Map((brands ?? []).map((b) => [b.id, b]));
  const ids = [...brandById.keys()];
  const predictions = new Map<string, Prediction & { companyId: string }>();

  const { data: owners, error: oErr } = await db
    .from('brand_ownership')
    .select('brand_id, company_id')
    .in('brand_id', ids)
    .is('valid_to', null)
    .eq('review_status', 'approved');
  if (oErr) throw new DatabaseError(`eval: reading owners: ${oErr.message}`);
  const { data: cands, error: cErr } = await db
    .from('match_candidates')
    .select('subject_id, candidate_id, score, match_method')
    .eq('kind', 'brand_company')
    .eq('status', 'pending')
    .in('subject_id', ids)
    .order('score', { ascending: false });
  if (cErr) throw new DatabaseError(`eval: reading candidates: ${cErr.message}`);

  const companies = await loadCompanies(db, [
    ...new Set([
      ...(owners ?? []).map((o) => o.company_id),
      ...(cands ?? []).map((c) => c.candidate_id),
    ]),
  ]);
  for (const o of owners ?? []) {
    const brand = brandById.get(o.brand_id);
    const company = companies.get(o.company_id);
    if (brand && company) {
      predictions.set(brand.slug, {
        brandSlug: brand.slug,
        companySlug: company.slug,
        companyId: o.company_id,
        tier: 'approved',
        score: 1,
      });
    }
  }
  for (const c of cands ?? []) {
    const brand = brandById.get(c.subject_id);
    const company = companies.get(c.candidate_id);
    if (!brand || !company || predictions.has(brand.slug)) continue;
    predictions.set(brand.slug, {
      brandSlug: brand.slug,
      companySlug: company.slug,
      companyId: c.candidate_id,
      tier: c.match_method,
      score: Number(c.score),
    });
  }

  // The brand under another name: walk up its controlling chain.
  const nameOf = new Map((brands ?? []).map((b) => [b.slug, b.name]));
  const brandLevel = [...predictions.values()].filter((p) => {
    const key = brandKeyRaw(nameOf.get(p.brandSlug) ?? '');
    return key !== '' && key === brandKeyRaw(companies.get(p.companyId)?.name ?? '');
  });
  if (brandLevel.length > 0) {
    const { data: paths, error: pErr } = await db
      .from('company_ultimate_parent')
      .select('company_id, path')
      .in('company_id', [...new Set(brandLevel.map((p) => p.companyId))]);
    if (pErr) throw new DatabaseError(`eval: reading chains: ${pErr.message}`);
    const pathOf = new Map((paths ?? []).map((r) => [r.company_id, (r.path ?? []).slice(1)]));
    const slugs = await loadCompanies(db, [...new Set([...pathOf.values()].flat())]);
    for (const p of brandLevel) {
      const above = (pathOf.get(p.companyId) ?? []).flatMap((id) => slugs.get(id)?.slug ?? []);
      if (above.length > 0) p.above = above;
    }
  }
  return [...predictions.values()].map(({ companyId: _, ...p }) => p);
}

async function loadCompanies(
  db: ServiceClient,
  ids: string[],
): Promise<Map<string, { slug: string; name: string }>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await db.from('companies').select('id, slug, name').in('id', ids);
  if (error) throw new DatabaseError(`eval: reading companies: ${error.message}`);
  return new Map((data ?? []).map((c) => [c.id, { slug: c.slug, name: c.name }]));
}

// ---------------------------------------------------------------------------------------------
// Calibration (P4.16, D-105).

/** The precision a tier must show to be accepted without review (D-077). */
export const AUTO_ACCEPT_PRECISION = 0.95;
/** Fewest tune-half proposals a pick may rest on: with fewer, one error would go unseen. */
export const MIN_TUNE_PROPOSALS = 5;

export interface TierPick {
  tier: string;
  threshold: number;
  tune: Counts;
  test: Counts;
}

export interface Calibration {
  /** Tiers whose tune half clears the bar, at the lowest threshold that does. */
  picks: TierPick[];
  /** Candidate tiers that didn't, with why. */
  dropped: { tier: string; reason: string }[];
  /** All picks pooled on the test half. */
  test: Counts;
  /** The thresholds to apply: the picks when the pooled test precision clears the bar, else none. */
  thresholds: Record<string, number>;
}

/**
 * Picks per-tier thresholds on the tune half and checks them on the test half. A tier is picked at
 * the lowest threshold where the tune half has at least `MIN_TUNE_PROPOSALS` proposals and
 * precision ≥ `AUTO_ACCEPT_PRECISION`. The picks are applied only when, pooled, the test half also
 * reaches the bar; otherwise nothing is auto-accepted. `approved` (chains users already see) is
 * not a candidate tier.
 */
export function calibrate(gold: BrandGoldRow[], predictions: Prediction[]): Calibration {
  const tune = evaluateBrands(gold, predictions, 'tune');
  const test = evaluateBrands(gold, predictions, 'test');
  const tiers = [...new Set(predictions.map((p) => p.tier))].filter((t) => t !== 'approved').sort();
  const picks: TierPick[] = [];
  const dropped: Calibration['dropped'] = [];
  const none = counts(0, 0);
  for (const tier of tiers) {
    const rows = tune.tiers.filter((t) => t.tier === tier);
    const hit = rows.find(
      (t) => t.proposed >= MIN_TUNE_PROPOSALS && (t.precision ?? 0) >= AUTO_ACCEPT_PRECISION,
    );
    if (!hit) {
      const most = rows[0];
      dropped.push({
        tier,
        reason: !most
          ? 'no tune-half proposals'
          : most.proposed < MIN_TUNE_PROPOSALS
            ? `${most.proposed} tune-half proposal(s), under ${MIN_TUNE_PROPOSALS}`
            : `tune-half precision under ${AUTO_ACCEPT_PRECISION * 100}% at every threshold`,
      });
      continue;
    }
    const t = test.tiers.find((x) => x.tier === tier && x.threshold === hit.threshold);
    picks.push({ tier, threshold: hit.threshold, tune: hit, test: t ?? none });
  }
  const pooled = counts(
    picks.reduce((s, p) => s + p.test.proposed, 0),
    picks.reduce((s, p) => s + p.test.correct, 0),
  );
  const ok = pooled.proposed > 0 && (pooled.precision ?? 0) >= AUTO_ACCEPT_PRECISION;
  return {
    picks,
    dropped,
    test: pooled,
    thresholds: ok ? Object.fromEntries(picks.map((p) => [p.tier, p.threshold])) : {},
  };
}

/** A calibration as markdown, for the console and PROGRESS. */
export function formatCalibration(c: Calibration): string {
  const out = [
    `### calibration — tune-half picks (≥ ${MIN_TUNE_PROPOSALS} proposals, precision ≥ ${AUTO_ACCEPT_PRECISION * 100}%), checked on the test half`,
    '',
  ];
  if (c.picks.length > 0) {
    out.push('| tier | threshold | tune | test | test 95% CI |', '|---|---|---|---|---|');
    for (const p of c.picks) {
      out.push(
        `| ${p.tier} | ≥${p.threshold} | ${p.tune.correct}/${p.tune.proposed} | ${p.test.correct}/${p.test.proposed} (${pct(p.test.precision)}) | ${ci(p.test.precisionCi)} |`,
      );
    }
    out.push('');
  }
  for (const d of c.dropped) out.push(`- ${d.tier}: not picked (${d.reason})`);
  out.push(
    '',
    `Pooled test half: ${c.test.correct}/${c.test.proposed} (${pct(c.test.precision)}, CI ${ci(c.test.precisionCi)}).`,
    Object.keys(c.thresholds).length > 0
      ? `Thresholds to apply: ${Object.entries(c.thresholds)
          .map(([k, v]) => `${k} ≥${v}`)
          .join(', ')}.`
      : 'Thresholds to apply: none. No tier reaches the bar, so nothing is auto-accepted.',
  );
  return out.join('\n');
}
