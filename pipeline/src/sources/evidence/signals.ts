// The rubric's signal tables for structured evidence (RUBRIC v1 §1 and §3). Code reads them, not the
// model (§6.3). A changed threshold is a new rubric version (§9), so change RUBRIC.md first.
import type { Signal } from '@sarvis/core';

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
