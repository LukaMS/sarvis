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
