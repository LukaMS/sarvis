// The one OpenRouter module (D-009). Imported unchanged by Deno edge functions and the Node pipeline
// (proven in P7.1, D-171; real calls, prices and the spend guard's rule in P7.2, D-172). See README.md
// for the API facts it relies on.
export {
  buildRequestBody,
  callAi,
  DEFAULT_RETRY,
  DEFAULT_TIMEOUT_MS,
  fetchTransport,
  isRetryableStatus,
  OPENROUTER_CHAT_URL,
  retryDelayMs,
} from './call.ts';
export { checkSpend, GUARD_CAP_SHARE } from './guard.ts';
export type { SpendCheck, SpendDecision } from './guard.ts';
export { mockCompletion, mockTransport } from './mock.ts';
export type { MockReply, MockTransport } from './mock.ts';
export {
  CHARS_PER_TOKEN_ESTIMATE,
  costFromPrices,
  DEFAULT_AI_MODEL,
  MODEL_PRICES,
  pricesFor,
  worstCaseUsd,
} from './prices.ts';
export type { AiModelPrices, AiPriceTier } from './prices.ts';
export type * from './types.ts';
