// Scores the product matcher on the owner's receipt lines (P4.20). Each line is matched as typed,
// with its banner; the top candidate is accepted at threshold t when its score >= t. Right when
// it is the true product, a wrong match otherwise (a line labelled `none` accepted is always wrong).
// The set is too small to split (D-082), so there is no tune half: this reports, never tunes.
import { type LineMatches, matchProductLines } from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import { DatabaseError } from '../errors.ts';
import { type Interval, type ReceiptGoldRow, wilson } from './gold.ts';
import { bannerIdForSlug, candidateFetcher } from './product.ts';
import { loadPairProducts } from './product-catalog.ts';

export interface ReceiptResult {
  row: ReceiptGoldRow;
  /** The top candidate's score (0 when none). */
  score: number;
  topName: string | null;
  tier: string | null;
  /** Rank of the true product in the list (1 = first); null when it isn't returned or none exists. */
  trueRank: number | null;
  /** The true product's score (0 when not returned). */
  trueScore: number;
  /** Top candidate is the true product. */
  topIsTrue: boolean;
}

const BATCH = 10;

export async function scoreReceiptLines(
  db: ServiceClient,
  rows: readonly ReceiptGoldRow[],
): Promise<ReceiptResult[]> {
  const truths = await loadPairProducts(db, [
    ...new Set(rows.flatMap((r) => (r.trueExternalId ? [r.trueExternalId] : []))),
  ]);
  const banners = new Map<string, string>();
  for (const b of new Set(rows.map((r) => r.banner))) {
    banners.set(b, await bannerIdForSlug(db, b.toLowerCase().replace(/[^a-z0-9]+/g, '-')));
  }
  const out: ReceiptResult[] = [];
  for (const banner of banners.keys()) {
    const group = rows.filter((r) => r.banner === banner);
    const matched: LineMatches[] = [];
    for (let i = 0; i < group.length; i += BATCH) {
      matched.push(
        ...(await matchProductLines(
          group.slice(i, i + BATCH).map((r) => r.lineText),
          candidateFetcher(db),
          { bannerId: banners.get(banner)!, limit: 50 },
        )),
      );
    }
    group.forEach((row, i) => {
      const m = matched[i]!;
      const truth = row.trueExternalId ? truths.get(row.trueExternalId) : undefined;
      if (row.trueExternalId && !truth) {
        throw new DatabaseError(`eval: product ${row.trueExternalId} (${row.lineId}) not found`);
      }
      const at = truth ? m.matches.findIndex((x) => x.productId === truth.id) : -1;
      const top = m.matches[0];
      out.push({
        row,
        score: top?.score ?? 0,
        topName: top
          ? `${top.candidate.name}${top.candidate.brandName ? ` [${top.candidate.brandName}]` : ''}`
          : null,
        tier: top?.tier ?? null,
        trueRank: at >= 0 ? at + 1 : null,
        trueScore: at >= 0 ? m.matches[at]!.score : 0,
        topIsTrue: !!truth && top?.productId === truth.id,
      });
    });
  }
  return rows.map((r) => out.find((o) => o.row.lineId === r.lineId)!);
}

export const RECEIPT_THRESHOLDS = [0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95] as const;

export interface ReceiptThresholdRow {
  threshold: number;
  accepted: number;
  correct: number;
  wrong: number;
  precision: number | null;
  precisionCi: Interval;
  recall: number | null;
  recallCi: Interval;
}

export interface ReceiptReport {
  lines: number;
  /** Lines with a true product in the catalog (the recall denominator). */
  matchable: number;
  none: number;
  noneShare: number;
  byCoverage: { coverage: string; n: number }[];
  rows: ReceiptThresholdRow[];
}

export function evaluateReceipts(results: readonly ReceiptResult[]): ReceiptReport {
  const matchable = results.filter((r) => r.row.trueExternalId).length;
  const rows = RECEIPT_THRESHOLDS.map((threshold) => {
    const acc = results.filter((r) => r.score >= threshold);
    const correct = acc.filter((r) => r.topIsTrue).length;
    return {
      threshold,
      accepted: acc.length,
      correct,
      wrong: acc.length - correct,
      precision: acc.length ? correct / acc.length : null,
      precisionCi: wilson(correct, acc.length),
      recall: matchable ? correct / matchable : null,
      recallCi: wilson(correct, matchable),
    };
  });
  const coverages = [...new Set(results.map((r) => r.row.coverage))].sort();
  return {
    lines: results.length,
    matchable,
    none: results.length - matchable,
    noneShare: (results.length - matchable) / results.length,
    byCoverage: coverages.map((coverage) => ({
      coverage,
      n: results.filter((r) => r.row.coverage === coverage).length,
    })),
    rows,
  };
}

const pct = (x: number | null) => (x == null ? '-' : `${(x * 100).toFixed(1)}%`);
const ci = (i: Interval) => `[${(i.lo * 100).toFixed(0)}–${(i.hi * 100).toFixed(0)}]`;

export function formatReceiptReport(r: ReceiptReport): string {
  return [
    `### receipt lines: ${r.lines} (${r.matchable} with a true product, ${r.none} labelled none = ${pct(r.noneShare)})`,
    `by coverage: ${r.byCoverage.map((c) => `${c.coverage} ${c.n}`).join(', ')}`,
    '',
    '| threshold | accepted | right | wrong | precision | recall |',
    '|---|---|---|---|---|---|',
    ...r.rows.map(
      (t) =>
        `| ≥ ${t.threshold.toFixed(2)} | ${t.accepted} | ${t.correct} | ${t.wrong} | ${pct(t.precision)} ${ci(t.precisionCi)} | ${pct(t.recall)} ${ci(t.recallCi)} |`,
    ),
  ].join('\n');
}

/** One line per receipt line: the top candidate, and where the true product ranked. */
export function formatReceiptLines(results: readonly ReceiptResult[]): string {
  return [
    'Per line (score of the top candidate; true = rank and score of the true product):',
    ...results.map((r) => {
      const truth = r.row.trueExternalId
        ? `true ${r.row.trueExternalId} ${r.trueRank ? `rank ${r.trueRank} ${r.trueScore.toFixed(3)}` : 'not returned'}`
        : 'true none';
      return `  ${r.row.lineId} ${r.score.toFixed(3)} ${r.tier ?? '-'} "${r.row.lineText}" → ${r.topName ?? '(no candidate)'} | ${r.topIsTrue ? 'RIGHT' : 'not true'} | ${truth}`;
    }),
  ].join('\n');
}
