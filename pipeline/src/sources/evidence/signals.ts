// The rubric's signal tables for structured evidence (RUBRIC v1 §1 and §3). Code reads them, not the
// model (§6.3). A changed threshold is a new rubric version (§9), so change RUBRIC.md first.
import { type Signal, findingInWindow } from '@sarvis/core';

/** Benchmark bands (WBA, CHRB, KnowTheChain): G at 50 or more, M from 20 to under 50, P under 20. */
export function benchmarkSignal(scoreOf100: number): Signal {
  if (scoreOf100 >= 50) return 'G';
  return scoreOf100 >= 20 ? 'M' : 'P';
}

export const BENCHMARK_WINDOW_YEARS = 4;

/** Whether a benchmark edition published on `publishedOn` still counts on `at` (both ISO). */
export function editionCounts(publishedOn: string, at: string): boolean {
  const last = new Date(publishedOn);
  last.setUTCFullYear(last.getUTCFullYear() + BENCHMARK_WINDOW_YEARS);
  return Date.parse(at) <= last.getTime();
}

/** The fiscal years a tax rate is taken over (RUBRIC §3.5: one year's rate is context). */
export const TAX_YEARS = 3;

/**
 * Effective tax rate over the latest three fiscal years (§3.5): G at 15% or more, M from 10%, P below.
 * Context when there are fewer years, or when the years together made no profit.
 */
export function taxRateSignal(years: readonly { tax: number; pretax: number }[]): {
  signal: Signal;
  /** Total tax over total pre-tax income, or null when that income is zero or less. */
  rate: number | null;
} {
  const tax = years.reduce((n, y) => n + y.tax, 0);
  const pretax = years.reduce((n, y) => n + y.pretax, 0);
  const rate = pretax > 0 ? tax / pretax : null;
  if (rate === null || years.length < TAX_YEARS) return { signal: 'C', rate };
  if (rate >= 0.15) return { signal: 'G', rate };
  return { signal: rate >= 0.1 ? 'M' : 'P', rate };
}

/** The words SBTi's file uses for a target's status. */
export const TARGET_STATUSES = [
  'Validated Targets',
  'Commitment to Set Targets',
  'Commitment Removed',
] as const;
export type TargetStatus = (typeof TARGET_STATUSES)[number];

/**
 * SBTi target status (§3.1): P when any target or commitment was removed (SBTi's word for one that
 * expired too), else M. Never G: a target is a commitment, not performance. Null without any target.
 */
export function targetSignal(statuses: readonly TargetStatus[]): Signal | null {
  if (statuses.length === 0) return null;
  return statuses.includes('Commitment Removed') ? 'P' : 'M';
}

/** Whether a finding published on `date` still counts at `at` (§1: serious 10 years, lesser 5). */
export function findingCounts(finding: 'lesser' | 'serious', date: string, at: string): boolean {
  return findingInWindow(finding, date, at.slice(0, 10));
}
