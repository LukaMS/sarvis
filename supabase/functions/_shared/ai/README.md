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
| `types.ts` | `AiCallInput`, `AiCallResult`, `AiTransport`, the `ai_calls.status` and `purpose` values |
| `call.ts` | `callAi`, `buildRequestBody`, `fetchTransport` |
| `mock.ts` | `mockTransport` (canned replies, sends nothing) and `mockCompletion` |
| `selftest.ts`, `selftest.expected.json` | The two-runtime proof (P7.1): six mock calls whose results both runtimes must reproduce exactly |

## Statuses

| Status | When |
|---|---|
| `ok` | The reply parsed and matched the schema |
| `budget_blocked` | `allowSend` returned false. Nothing was sent, and the call has 0 tokens and 0 cost |
| `http_error` | Connection failure or timeout, a non-2xx status, a 200 whose body has `error`, a choice with `error` or `finish_reason: "error"`, no choice, or a body that isn't a chat completion |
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
  - The SDK type still marks `cost` optional, so a missing cost is `costUsd: null`. P7.2 decides the fallback.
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
- **A possible cross-check for the P7.2 spend guard:** the key's `limit_remaining`.
