// Types of the one OpenRouter module (D-009, P7.1). Runtime-neutral: nothing here touches Deno or Node.
import type { z } from 'zod';

/** The `ai_calls.status` values. Every call ends in exactly one of them. */
export type AiCallStatus = 'ok' | 'invalid_json' | 'schema_error' | 'http_error' | 'budget_blocked';

/** The `ai_calls.purpose` values. */
export type AiPurpose =
  'score_company' | 'tag_document' | 'parse_receipt' | 'research_brand_owner' | 'research_company';

export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string };

/** One HTTP request as the module sends it. The key is only ever in `headers`. */
export type AiHttpRequest = {
  url: string;
  headers: Record<string, string>;
  body: string;
  signal?: AbortSignal;
};

export type AiHttpResponse = { status: number; bodyText: string };

/** Sends one request. `fetchTransport` in production, `mockTransport` in tests. */
export type AiTransport = {
  readonly mock: boolean;
  send(request: AiHttpRequest): Promise<AiHttpResponse>;
};

export type AiUsage = {
  inputTokens: number;
  outputTokens: number;
  /** From the response's `usage.cost` (USD). Null when the response has none. Always 0 for a mock. */
  costUsd: number | null;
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
  timeoutMs?: number;
  /**
   * Asked before anything is sent. Returning false ends the call as `budget_blocked` with no request
   * (the spend guard itself is P7.2; the module only honours its answer).
   */
  allowSend?: (call: { model: string; maxTokens: number }) => boolean | Promise<boolean>;
  /** Defaults to OpenRouter's chat completions endpoint. */
  endpoint?: string;
};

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
