# The OpenRouter module (D-009, D-171)

One set of files, imported unchanged by Deno edge functions and the Node pipeline. Every OpenRouter call
goes through `callAi` in `call.ts`.

## Rules for these files

- `fetch`, `AbortSignal`, `JSON` and zod only. No `Deno.*`, no `process.*`, no `node:` imports. The caller
  reads its environment and passes in the key, the model and the limits.
- Relative imports name the `.ts` file (`./call.ts`): Deno needs it, and Node runs `.ts` with
  `--experimental-strip-types`. Only erasable TypeScript syntax (no enums, no parameter properties).
- `zod` is a bare import. Node resolves it from the root `node_modules` (hoisted from `@sarvis/core` and
  `@sarvis/pipeline`, 4.6.7). Deno resolves it through the calling function's `deno.json`
  (`"zod": "npm:zod@4.6.7"`). Keep the two versions the same: the self-test compares zod's messages.
- The key goes in the `Authorization` header and nowhere else. The mock transport records URL and body,
  never headers. Error messages never include the request.

## Files

| File | What |
|---|---|
| `types.ts` | `AiCallInput`, `AiCallResult`, `AiTransport`, `AiLog`, the `ai_calls.status` and `purpose` values |
| `call.ts` | `callAi` (guard, send, retry, parse, log), `buildRequestBody`, `fetchTransport`, `retryDelayMs` |
| `prices.ts` | `DEFAULT_AI_MODEL`, `MODEL_PRICES` (the highest structured-output endpoint price per model, dated), `costFromPrices`, `worstCaseUsd` (P7.2) |
| `guard.ts` | `checkSpend`: the spend guard's rule, 95% of the monthly cap plus an optional run budget (P7.2) |
| `mock.ts` | `mockTransport` (canned replies, sends nothing) and `mockCompletion` |
| `selftest.ts`, `selftest.expected.json` | The two-runtime proof (P7.1): eight mock calls whose results both runtimes must reproduce exactly |

The Node side (P7.2) is in `pipeline/src/ai/`: `client.ts` (`createAiClient`: key and model from the
environment, prices, the guard, the log), `log.ts` (one `ai_calls` row per call, the response through
`raw_objects` under the `openrouter` source, `ai_month_spend_usd()`), `env.ts`, and `smoke.ts`.

## One call, in order (P7.2, D-172)

1. Build the body. With `prices`, the worst case is the body's length at 3 characters a token plus
   `maxTokens` of output, at the model's highest endpoint price.
2. `allowSend({ model, maxTokens, worstCaseUsd })`. A refusal ends the call as `budget_blocked`, with
   the guard's reason in `error`, and nothing is sent.
3. Send, with a 60 s timeout per attempt. HTTP 429 and 5xx are retried, 3 attempts in all, waiting
   `Retry-After` (seconds or a date) or 1 s then 2 s, at most 30 s. Nothing else is retried: not a
   timeout, a failed connection, a 4xx or a 200 with an `error`.
4. Parse and check (the statuses below). The cost is `usage.cost`; without it, the tokens at
   `prices`; for a delivered reply with no `usage` at all, the worst case. A mock costs 0.
5. `log(result)`, which returns the `ai_calls.id` the result carries as `callId`. A log failure throws.

## Statuses

| Status | When |
|---|---|
| `ok` | The reply parsed and matched the schema |
| `budget_blocked` | `allowSend` refused. Nothing was sent, and the call has 0 tokens and 0 cost |
| `http_error` | Connection failure or timeout, a non-2xx status (after the retries, for 429 and 5xx), a 200 whose body has `error`, a choice with `error` or `finish_reason: "error"`, no choice, or a body that isn't a chat completion |
| `invalid_json` | The message content is empty or not JSON (the error says when `finish_reason` was `length`) |
| `schema_error` | The JSON doesn't match the zod schema. `issues` lists the paths |

## Testing it in both runtimes

- **Node:** `pipeline/src/ai/shared-module.test.ts` runs in `npm test`.
- **Deno:** `npx --yes deno@2 run --no-lock --config supabase/functions/ai-selftest/deno.json supabase/functions/ai-selftest/check.ts`
- **Supabase edge runtime:** `supabase functions serve ai-selftest --no-verify-jwt` (needs the local stack running), then `GET http://127.0.0.1:56321/functions/v1/ai-selftest`.

The commands are also in `docs/COMMANDS.md`.

## What it relies on in OpenRouter's API (read 2026-12-15)

Sources:

- [A] https://openrouter.ai/docs/api-reference/overview
- [B] https://openrouter.ai/docs/features/structured-outputs
- [C] https://openrouter.ai/docs/use-cases/usage-accounting
- [D] https://openrouter.ai/docs/api-reference/errors
- [E] https://openrouter.ai/docs/api-reference/limits
- [F] https://openrouter.ai/docs/api_reference/parameters.md
- [G] https://openrouter.ai/docs/guides/routing/provider-selection.md
- [H] https://openrouter.ai/docs/guides/overview/models.md

**Request**
- **Endpoint and headers:** `POST https://openrouter.ai/api/v1/chat/completions` with `Authorization: Bearer <key>` and `Content-Type: application/json`. `X-Title` names the app; `X-OpenRouter-Title` is the newer name, and `X-Title` is still accepted [A].
- **Body:** `model`, `messages`, `max_tokens` (an integer of at least 1), and `temperature` (0 to 2) [A][F].
  - When `temperature` is left out, the provider's own default applies [F].
  - Parameters a provider doesn't support are ignored [A].

**Structured output**
- **Shape:** `response_format: { type: "json_schema", json_schema: { name, strict: true, schema } }` [B]. The schema is `z.toJSONSchema(schema)`.
- **Support is per provider endpoint, not per model** [B]. To find models that support it:
  - the models page filter `?supported_parameters=structured_outputs`;
  - `supported_parameters` on `GET /api/v1/models`, which takes the same filter [H].
- **`strict` is a strong hint on some providers, not a guarantee** [B]. So the reply is always checked with zod.
- **The pages disagree on a model that doesn't support it:** [B] says the request fails, [G] says the parameter is ignored. We send `provider: { require_parameters: true }`, so only providers that honour every parameter serve the call [G].

**Response**
- **Content:** `choices[0].message.content` (can be null), with `finish_reason` normalized to `stop`, `length`, `tool_calls`, `content_filter` or `error` [A].
- **Usage:** `usage.prompt_tokens`, `usage.completion_tokens` and `usage.cost` (USD).
  - Full usage is now always returned. The `usage: { include: true }` request flag is deprecated and has no effect [C].
  - The SDK type still marks `cost` optional. P7.2's fallback: the tokens at `prices.ts` (`costSource: "prices"`). The first real call (2026-12-15, Haiku 5.5) returned `cost` 0.0000307 for 257 + 10 tokens: exactly 257 × 0.10 + 10 × 0.50 per million.
- **Generation id:** the response `id` (`gen-…`) can be looked up at `GET /api/v1/generation?id=` [A][C].
- **Reasoning models** can spend the whole `max_tokens` on reasoning. They then return 200, `finish_reason: "length"` and empty content [D][F].

**Errors**
- **Body:** `{ error: { code, message, metadata? } }` [D].
- **The HTTP status matches only for an invalid request or no credit.** Other errors come back with HTTP 200 and an `error` field: either top-level with no `choices`, or `choices[0].error` with `finish_reason: "error"`. The docs say to check the body for `error` even on a 200 [D].
- **Statuses:**

  | Status | Meaning |
  |---|---|
  | 400 | Bad request |
  | 401 | Bad key |
  | 402 | No credit |
  | 403 | Moderation, guardrail or spent budget |
  | 408 | Timeout |
  | 429 | Rate limited |
  | 502 | Model down |
  | 503 | No provider meets the routing |

- **`Retry-After`** may come with 429, 503 and some 402s. `error.metadata.error_type` gives a category [D].

**Key limit and credit** [E]
- **`GET /api/v1/key`** (any key) returns `data` with:
  - `limit` (null means unlimited), `limit_remaining` and `limit_reset`;
  - `usage`, `usage_daily`, `usage_weekly` and `usage_monthly`;
  - `is_free_tier`.

  These cover this key's own cap, not the account balance.
- **`GET /api/v1/credits`** returns `total_credits` and `total_usage`. It needs a management key or an admin's key; other keys get 403.
- **A possible cross-check for the P7.2 spend guard:** the key's `limit_remaining`. Not used: the guard
  counts `ai_calls`, and the key's own credit limit is the hard stop behind it (D-172).

**Models and parameters** (checked 2026-12-15, `GET /api/v1/models/<id>/endpoints`)
- A model's endpoints can differ in price (`openai/gpt-6-luna`: 0.05 to 0.20 in, 0.25 to 1.00 out per
  million tokens), so `prices.ts` keeps the highest among the endpoints that support structured output.
- Prices step up above a prompt size (`pricing.overrides[].min_prompt_tokens`): 100k for Haiku 5.5, 272k
  for GPT-6 Luna. `prices.ts` holds them as tiers.
- **Neither Haiku 5.5 nor GPT-6 Luna lists `temperature`.** With `require_parameters: true`, a call that
  sends `temperature` to them should find no provider [G] (not tried). Leave `temperature` out for these models.
