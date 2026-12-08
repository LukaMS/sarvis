// Scores the product matcher on catalog pairs (P4.19). Each pair is a query product A and a
// product B that is either the same product or a different one. The matcher reads A's line (brand,
// name, size) and the score it gives B decides: B accepted at threshold t when its score >= t.
// A `same` pair accepted is right; a `different` pair accepted is a wrong merge. B not among the
// candidates scores 0.
import { type LineMatches, matchProductLines } from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { DatabaseError } from '../errors.ts';
import { candidateFetcher } from './product.ts';
import { type Interval, type ProductPairRow, type Split, wilson } from './gold.ts';

export interface PairProduct {
  id: string;
  gtin: string | null;
}

/** ids and GTINs of the gold products, by external id. */
export async function loadPairProducts(
  db: ServiceClient,
  externalIds: readonly string[],
): Promise<Map<string, PairProduct>> {
  const out = new Map<string, PairProduct>();
  for (let i = 0; i < externalIds.length; i += 100) {
    const { data, error } = await db
      .from('products')
      .select('id, gtin, external_id')
      .in('external_id', externalIds.slice(i, i + 100));
    if (error) throw new DatabaseError(`eval: reading gold products: ${error.message}`);
    for (const r of data) if (r.external_id) out.set(r.external_id, { id: r.id, gtin: r.gtin });
  }
  return out;
}

export interface PairResult {
  row: ProductPairRow;
  /** What the matcher gave B (0 when B wasn't a candidate). */
  score: number;
  /** B's place in A's ranked list (1 = first); null when B wasn't returned. */
  rank: number | null;
  tier: string | null;
  /** The line the matcher read. */
  line: string;
}

/** The text a store listing or receipt would give for A. */
export function lineFor(row: ProductPairRow): string {
  return [row.brand, row.aName, row.aQuantity].filter(Boolean).join(' ');
}

export function resultFor(row: ProductPairRow, m: LineMatches, bId: string): PairResult {
  const i = m.matches.findIndex((x) => x.productId === bId);
  const hit = i >= 0 ? m.matches[i]! : null;
  return {
    row,
    score: hit?.score ?? 0,
    rank: hit ? i + 1 : null,
    tier: hit?.tier ?? null,
    line: m.line.raw,
  };
}

const BATCH = 10;

/** Runs the matcher on every pair's A line. A missing B product throws. */
export async function scorePairs(
  db: ServiceClient,
  rows: readonly ProductPairRow[],
): Promise<PairResult[]> {
  const products = await loadPairProducts(db, [...new Set(rows.flatMap((r) => [r.bExternalId]))]);
  const lines = rows.map(lineFor);
  // The RPC takes ~0.1 s a line and the API times a call out at a few seconds: small batches.
  const matched: LineMatches[] = [];
  for (let i = 0; i < lines.length; i += BATCH) {
    matched.push(
      ...(await matchProductLines(lines.slice(i, i + BATCH), candidateFetcher(db), { limit: 50 })),
    );
  }
  return rows.map((row, i) => {
    const b = products.get(row.bExternalId);
    if (!b) throw new DatabaseError(`eval: product ${row.bExternalId} (${row.pairId}) not found`);
    return resultFor(row, matched[i]!, b.id);
  });
}

export const THRESHOLDS = [0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.93, 0.95] as const;

export interface ThresholdRow {
  threshold: number;
  accepted: number;
  /** `same` pairs accepted. */
  correct: number;
  /** `different` pairs accepted: wrong merges. */
  wrong: number;
  precision: number | null;
  precisionCi: Interval;
  recall: number | null;
  recallCi: Interval;
}

export interface PairReport {
  split: Split | 'all';
  positives: number;
  negatives: number;
  rows: ThresholdRow[];
  byStratum: { stratum: string; n: number; same: number; meanScore: number }[];
  /** B's tier: how many same and different pairs it covers, and their score ranges. */
  byTier: TierRow[];
}

export interface TierRow {
  tier: string;
  same: number;
  different: number;
  /** Highest score a `different` pair got in this tier (the score a threshold must clear). */
  maxDifferent: number | null;
  minSame: number | null;
}

export function evaluatePairs(results: readonly PairResult[], split: Split | 'all'): PairReport {
  const rs = results.filter((r) => split === 'all' || r.row.split === split);
  const positives = rs.filter((r) => r.row.label === 'same').length;
  const rows = THRESHOLDS.map((threshold) => {
    const acc = rs.filter((r) => r.score >= threshold);
    const correct = acc.filter((r) => r.row.label === 'same').length;
    return {
      threshold,
      accepted: acc.length,
      correct,
      wrong: acc.length - correct,
      precision: acc.length ? correct / acc.length : null,
      precisionCi: wilson(correct, acc.length),
      recall: positives ? correct / positives : null,
      recallCi: wilson(correct, positives),
    };
  });
  const strata = [...new Set(rs.map((r) => r.row.stratum))].sort();
  const byStratum = strata.map((stratum) => {
    const s = rs.filter((r) => r.row.stratum === stratum);
    return {
      stratum,
      n: s.length,
      same: s.filter((r) => r.row.label === 'same').length,
      meanScore: s.reduce((t, r) => t + r.score, 0) / s.length,
    };
  });
  const tiers = [...new Set(rs.map((r) => r.tier ?? '(not returned)'))].sort();
  const byTier = tiers.map((tier) => {
    const t = rs.filter((r) => (r.tier ?? '(not returned)') === tier);
    const same = t.filter((r) => r.row.label === 'same').map((r) => r.score);
    const diff = t.filter((r) => r.row.label === 'different').map((r) => r.score);
    return {
      tier,
      same: same.length,
      different: diff.length,
      maxDifferent: diff.length ? Math.max(...diff) : null,
      minSame: same.length ? Math.min(...same) : null,
    };
  });
  return { split, positives, negatives: rs.length - positives, rows, byStratum, byTier };
}

const pct = (x: number | null) => (x == null ? '-' : `${(x * 100).toFixed(1)}%`);
const ci = (i: Interval) => `[${(i.lo * 100).toFixed(0)}–${(i.hi * 100).toFixed(0)}]`;

export function formatPairReport(r: PairReport): string {
  const head = [
    `### ${r.split}: ${r.positives + r.negatives} pairs (${r.positives} same, ${r.negatives} different)`,
    '',
    '| threshold | accepted | right | wrong merges | precision | recall |',
    '|---|---|---|---|---|---|',
    ...r.rows.map(
      (t) =>
        `| ≥ ${t.threshold.toFixed(2)} | ${t.accepted} | ${t.correct} | ${t.wrong} | ${pct(t.precision)} ${ci(t.precisionCi)} | ${pct(t.recall)} ${ci(t.recallCi)} |`,
    ),
    '',
    '| stratum | pairs | same | mean score for B |',
    '|---|---|---|---|',
    ...r.byStratum.map((s) => `| ${s.stratum} | ${s.n} | ${s.same} | ${s.meanScore.toFixed(2)} |`),
    '',
    '| tier of B | same | different | lowest same score | highest different score |',
    '|---|---|---|---|---|',
    ...r.byTier.map(
      (t) =>
        `| ${t.tier} | ${t.same} | ${t.different} | ${t.minSame?.toFixed(3) ?? '-'} | ${t.maxDifferent?.toFixed(3) ?? '-'} |`,
    ),
  ];
  return head.join('\n');
}

/** The pairs the matcher got wrong at `threshold`: wrong merges and missed duplicates. */
export function formatPairErrors(results: readonly PairResult[], threshold: number): string {
  const wrong = results.filter((r) => r.row.label === 'different' && r.score >= threshold);
  const missed = results.filter((r) => r.row.label === 'same' && r.score < threshold);
  const line = (r: PairResult) =>
    `  ${r.row.pairId} ${r.score.toFixed(3)} rank ${r.rank ?? '-'} ${r.tier ?? '-'}: "${r.line}" → ` +
    `"${r.row.bName}"${r.row.bQuantity ? ` (${r.row.bQuantity})` : ''}`;
  return [
    `Wrong merges at ≥ ${threshold.toFixed(2)} (${wrong.length}):`,
    ...wrong.map(line),
    `Missed duplicates at ≥ ${threshold.toFixed(2)} (${missed.length}):`,
    ...missed.map(line),
  ].join('\n');
}
