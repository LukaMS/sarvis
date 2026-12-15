// The spend guard's rule (P7.2, D-172). Pure and runtime-neutral: the caller reads this month's spend
// (Node: `ai_month_spend_usd()`), and the module calls the guard through `allowSend` before each call.

/** The guard blocks at 95% of the monthly cap: the budget monitor's critical line (BUDGET §6). */
export const GUARD_CAP_SHARE = 0.95;

export type SpendCheck = {
  /** OPENROUTER_MONTHLY_CAP_USD, or null when none is set. */
  capUsd: number | null;
  /** This UTC month's `sum(ai_calls.cost_usd)`. */
  monthSpentUsd: number;
  /** The call's worst case. Null when the model has no prices (a mock may still go ahead). */
  worstCaseUsd: number | null;
  /** A mock call sends nothing and costs nothing. */
  mock: boolean;
  /** This run's own limit, or null for none. */
  runBudgetUsd?: number | null;
  /** What this run has spent so far. */
  runSpentUsd?: number;
};

export type SpendDecision = { allow: boolean; reason: string | null };

const usd = (n: number) => `US$${n.toFixed(6).replace(/0{1,4}$/, '')}`;

/**
 * Whether a call may be sent. A real call needs a cap and prices, and this month's spend plus the
 * call's worst case must stay under 95% of the cap. A run budget, when given, must not be passed
 * either. A mock is checked the same way, so tests can drive both lines, but needs no cap or prices.
 */
export function checkSpend(check: SpendCheck): SpendDecision {
  const { capUsd, monthSpentUsd, worstCaseUsd, mock } = check;
  if (!mock && capUsd === null) {
    return { allow: false, reason: 'no monthly cap is set (OPENROUTER_MONTHLY_CAP_USD)' };
  }
  if (!mock && worstCaseUsd === null) {
    return { allow: false, reason: 'the model has no prices, so its worst case is unknown' };
  }
  const worst = worstCaseUsd ?? 0;
  if (capUsd !== null) {
    const line = capUsd * GUARD_CAP_SHARE;
    if (monthSpentUsd + worst >= line) {
      return {
        allow: false,
        reason: `this month's spend ${usd(monthSpentUsd)} plus the call's worst case ${usd(worst)} would reach 95% of the ${usd(capUsd)} cap`,
      };
    }
  }
  const runBudget = check.runBudgetUsd ?? null;
  if (runBudget !== null) {
    const runSpent = check.runSpentUsd ?? 0;
    if (runSpent + worst > runBudget) {
      return {
        allow: false,
        reason: `the run's spend ${usd(runSpent)} plus the call's worst case ${usd(worst)} would pass its ${usd(runBudget)} budget`,
      };
    }
  }
  return { allow: true, reason: null };
}
