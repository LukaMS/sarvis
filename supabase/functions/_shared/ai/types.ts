// Types of the one OpenRouter module (D-009, P7.1). Runtime-neutral: nothing here touches Deno or Node.
import type { z } from 'zod';

import type { AiModelPrices } from './prices.ts';

/** The `ai_calls.status` values. Every call ends in exactly one of them. */
export type AiCallStatus = 'ok' | 'invalid_json' | 'schema_error' | 'http_error' | 'budget_blocked';

/** The `ai_calls.purpose` values. */
export type AiPurpose =
  | 'score_company'
  | 'tag_document'
  | 'classify_category'
  | 'parse_receipt'
  | 'research_brand_owner'
  | 'research_company';

export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string };

/** One HTTP request as the module sends it. The key is only ever in `headers`. */
export type AiHttpRequest = {
  url: string;
  headers: Record<string, string>;
  body: string;
  signal?: AbortSignal;
};

export type AiHttpResponse = {
  status: number;
  bodyText: string;
  /** The `Retry-After` header, when the response has one (429, 503). */
  retryAfter?: string | null;
};

/** Sends one request. `fetchTransport` in production, `mockTransport` in tests. */
export type AiTransport = {
  readonly mock: boolean;
  send(request: AiHttpRequest): Promise<AiHttpResponse>;
};

export type AiUsage = {
  inputTokens: number;
  outputTokens: number;
  /**
   * USD. `costSource` says where it came from:
   * - `response`: the response's `usage.cost` (OpenRouter's charge);
   * - `prices`: computed from `prices` and the tokens; for a delivered reply with no `usage` at all,
   *   the call's worst case, so spend is never under-counted;
   * - `mock`: 0, since a mock sends nothing;
   * - `none`: 0 when nothing was delivered and there is no usage (a blocked call, a failed
   *   connection, an error status), or null when there is usage but no cost and no prices.
   */
  costUsd: number | null;
  costSource: 'response' | 'prices' | 'mock' | 'none';
};

/** Everything a call needs. The caller reads its own environment and passes the values in (D-009). */
export type AiCallInput<T> = {
  transport: AiTransport;
  /** The OpenRouter key. Sent in the Authorization header and nowhere else. */
  apiKey: string;
  model: string;
  purpose: AiPurpose;
  promptVersion: string;
  messages: AiMessage[];
  /** The reply's shape. Sent as a JSON schema in `response_format` and checked with zod on the way back. */
  schema: z.ZodType<T>;
  /** `response_format.json_schema.name`: letters, digits, `_` and `-`. */
  schemaName: string;
  maxTokens: number;
  temperature?: number;
  /** Per attempt; 60 s by default. */
  timeoutMs?: number;
  /** Stored with the call (`ai_calls.rubric_version`); the module doesn't use it. */
  rubricVersion?: string;
  /**
   * The model's prices (`prices.ts`). They give the worst case passed to `allowSend`, and the cost
   * when the response has no `usage.cost`. Without them both are null.
   */
  prices?: AiModelPrices | null;
  /**
   * Asked before anything is sent (the spend guard, D-172). Returning false, or `{ allow: false }`,
   * ends the call as `budget_blocked` with no request.
   */
  allowSend?: (call: AiSendRequest) => AiSendDecision | Promise<AiSendDecision>;
  /**
   * Called once with every result, `budget_blocked` included, before `callAi` returns. Returns the
   * logged row's id (`ai_calls.id`), which the result carries as `callId`. A throw propagates: a call
   * that can't be logged must not go unnoticed, since the guard counts logged spend.
   */
  log?: AiLog;
  /** Retries on HTTP 429 and 5xx only. Default: 3 attempts, 1 s then 2 s (or `Retry-After`, up to 30 s). */
  retry?: { maxAttempts?: number; baseDelayMs?: number; maxDelayMs?: number };
  /** Waits between attempts. `setTimeout` by default; tests pass their own. */
  sleep?: (ms: number) => Promise<void>;
  /** Defaults to OpenRouter's chat completions endpoint. */
  endpoint?: string;
};

export type AiSendRequest = {
  model: string;
  maxTokens: number;
  /** The call's worst-case cost from `prices`, or null without prices. */
  worstCaseUsd: number | null;
};

export type AiSendDecision = boolean | { allow: boolean; reason?: string | null };

/** Records one call. Returns its `ai_calls.id`, or null when nothing was stored. */
export type AiLog = (result: AiCallResult<unknown>) => Promise<number | null>;

type AiResultBase = {
  model: string;
  purpose: AiPurpose;
  promptVersion: string;
  mock: boolean;
  usage: AiUsage;
  /** Null when nothing was sent. */
  latencyMs: number | null;
  /** The HTTP status, or null when nothing was sent or the connection failed. */
  httpStatus: number | null;
  /** The response body as received, for `raw_objects` (P7.2). Null when nothing came back. */
  responseText: string | null;
  rubricVersion: string | null;
  /** Requests sent: 0 when blocked, more than 1 after a 429 or 5xx was retried. */
  attempts: number;
  /** `ai_calls.id` from `log`, or null without a log. */
  callId: number | null;
};

export type AiCallOk<T> = AiResultBase & { ok: true; status: 'ok'; data: T };

export type AiCallFailure = AiResultBase & {
  ok: false;
  status: Exclude<AiCallStatus, 'ok'>;
  /** A short reason without the key or the prompt. */
  error: string;
  /** For `schema_error`: where the reply broke the schema. */
  issues?: { path: string; message: string }[];
};

export type AiCallResult<T> = AiCallOk<T> | AiCallFailure;
