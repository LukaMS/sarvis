// Model prices for the spend guard's worst case and the cost fallback (P7.2, D-172).
// Runtime-neutral, like the rest of the module. OpenRouter's response carries the real charge in
// `usage.cost`; these prices are only used (a) before a call, to bound what it can cost, and (b) after
// a call whose response has no `usage.cost`. So each entry holds the HIGHEST price among the model's
// endpoints that support structured output: the bound stays a bound whichever provider serves the call.
//
// Checked 2026-12-15 against GET https://openrouter.ai/api/v1/models/<id>/endpoints. A model that isn't
// listed here can't make a real call (the guard can't bound it): add it with its prices first.

/** USD per million tokens, from `minPromptTokens` prompt tokens up. */
export type AiPriceTier = {
  minPromptTokens: number;
  inputPerMTokUsd: number;
  outputPerMTokUsd: number;
};

/** Tiers sorted by `minPromptTokens`, the first one from 0. */
export type AiModelPrices = { checked: string; tiers: AiPriceTier[] };

/** The default model (D-172): one price on every structured-output endpoint, so cost is predictable. */
export const DEFAULT_AI_MODEL = 'anthropic/claude-haiku-5.5';

export const MODEL_PRICES: Readonly<Record<string, AiModelPrices>> = {
  // 3 of 5 endpoints support structured output, all at 0.10 / 0.50; 5x from 100k prompt tokens.
  'anthropic/claude-haiku-5.5': {
    checked: '2026-12-15',
    tiers: [
      { minPromptTokens: 0, inputPerMTokUsd: 0.1, outputPerMTokUsd: 0.5 },
      { minPromptTokens: 100_000, inputPerMTokUsd: 0.5, outputPerMTokUsd: 2.5 },
    ],
  },
  // 6 endpoints from 0.05 / 0.25 to 0.20 / 1.00 (the bound uses the top); 1.5x from 272k prompt tokens.
  'openai/gpt-6-luna': {
    checked: '2026-12-15',
    tiers: [
      { minPromptTokens: 0, inputPerMTokUsd: 0.2, outputPerMTokUsd: 1 },
      { minPromptTokens: 272_000, inputPerMTokUsd: 0.4, outputPerMTokUsd: 1.5 },
    ],
  },
};

/** Characters per token for the prompt estimate. Low on purpose, so the estimate runs high. */
export const CHARS_PER_TOKEN_ESTIMATE = 3;

export function pricesFor(model: string): AiModelPrices | null {
  return MODEL_PRICES[model] ?? null;
}

function tierFor(prices: AiModelPrices, promptTokens: number): AiPriceTier {
  let tier = prices.tiers[0]!;
  for (const t of prices.tiers) if (promptTokens >= t.minPromptTokens) tier = t;
  return tier;
}

/** The cost of a call with these token counts. */
export function costFromPrices(
  prices: AiModelPrices,
  inputTokens: number,
  outputTokens: number,
): number {
  const tier = tierFor(prices, inputTokens);
  return (inputTokens * tier.inputPerMTokUsd + outputTokens * tier.outputPerMTokUsd) / 1_000_000;
}

/**
 * The most a call can cost: the request body (messages and schema) as prompt tokens at
 * `CHARS_PER_TOKEN_ESTIMATE` characters each, plus `maxTokens` of output (reasoning included).
 */
export function worstCaseUsd(
  prices: AiModelPrices,
  requestChars: number,
  maxTokens: number,
): number {
  return costFromPrices(prices, Math.ceil(requestChars / CHARS_PER_TOKEN_ESTIMATE), maxTokens);
}
