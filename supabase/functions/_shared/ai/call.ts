// `callAi`: one OpenRouter chat completion with a structured reply (D-009, P7.1; P7.2, D-172).
// `fetch` and zod only: no `Deno.*`, no `process.*`, no Node built-ins, so the Deno edge runtime and the
// Node pipeline import this same file. Relative imports name the `.ts` file (both runtimes need it).
// What it relies on in OpenRouter's API is in README.md beside it.
import { z } from 'zod';

import { costFromPrices, worstCaseUsd, type AiModelPrices } from './prices.ts';
import type {
  AiCallFailure,
  AiCallInput,
  AiCallResult,
  AiHttpResponse,
  AiSendDecision,
  AiTransport,
  AiUsage,
} from './types.ts';

export const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';

export const DEFAULT_TIMEOUT_MS = 60_000;
export const DEFAULT_RETRY = { maxAttempts: 3, baseDelayMs: 1_000, maxDelayMs: 30_000 };

const NO_USAGE: AiUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0, costSource: 'none' };

/** The parts of a chat completion response the module reads. Anything else is ignored. */
const responseSchema = z.object({
  id: z.string().optional(),
  model: z.string().optional(),
  error: z
    .object({ code: z.union([z.number(), z.string()]).optional(), message: z.string().optional() })
    .optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({ content: z.string().nullish() }).nullish(),
        error: z.object({ message: z.string().optional() }).nullish(),
      }),
    )
    .optional(),
  usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative().optional(),
      completion_tokens: z.number().int().nonnegative().optional(),
      cost: z.number().nonnegative().nullish(),
    })
    .nullish(),
});

/** `fetch` with a timeout. The production transport. */
export function fetchTransport(fetchImpl: typeof fetch = fetch): AiTransport {
  return {
    mock: false,
    async send(request): Promise<AiHttpResponse> {
      const response = await fetchImpl(request.url, {
        method: 'POST',
        headers: request.headers,
        body: request.body,
        signal: request.signal,
      });
      return {
        status: response.status,
        bodyText: await response.text(),
        retryAfter: response.headers.get('retry-after'),
      };
    },
  };
}

/** The request body. Exported so tests can check what would be sent. */
export function buildRequestBody<T>(input: AiCallInput<T>): Record<string, unknown> {
  return {
    model: input.model,
    messages: input.messages,
    max_tokens: input.maxTokens,
    ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
    response_format: {
      type: 'json_schema',
      json_schema: { name: input.schemaName, strict: true, schema: z.toJSONSchema(input.schema) },
    },
    // Only providers that honour every parameter (response_format included) may serve the call.
    provider: { require_parameters: true },
  };
}

/** Sends one call, retrying 429 and 5xx, and passes the result to `input.log` before returning it. */
export async function callAi<T>(input: AiCallInput<T>): Promise<AiCallResult<T>> {
  const result = await sendCall(input);
  if (!input.log) return result;
  const callId = await input.log(result as AiCallResult<unknown>);
  return { ...result, callId };
}

/** Whether a status is worth another attempt: rate limited or a server error. */
export function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

/** The wait before attempt `attempt + 1`: `Retry-After` when given, else doubling from the base. */
export function retryDelayMs(
  attempt: number,
  retryAfter: string | null | undefined,
  retry: { baseDelayMs: number; maxDelayMs: number },
  now = Date.now(),
): number {
  let ms = retry.baseDelayMs * 2 ** (attempt - 1);
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const date = Date.parse(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) ms = seconds * 1000;
    else if (Number.isFinite(date)) ms = Math.max(0, date - now);
  }
  return Math.min(ms, retry.maxDelayMs);
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function decisionOf(decision: AiSendDecision): { allow: boolean; reason: string | null } {
  return typeof decision === 'boolean'
    ? { allow: decision, reason: null }
    : { allow: decision.allow, reason: decision.reason ?? null };
}

async function sendCall<T>(input: AiCallInput<T>): Promise<AiCallResult<T>> {
  const { transport } = input;
  const prices = input.prices ?? null;
  const base = {
    model: input.model,
    purpose: input.purpose,
    promptVersion: input.promptVersion,
    rubricVersion: input.rubricVersion ?? null,
    mock: transport.mock,
    callId: null,
  };
  const fail = (
    status: AiCallFailure['status'],
    error: string,
    rest: Partial<AiCallFailure> &
      Pick<AiCallFailure, 'usage' | 'latencyMs' | 'httpStatus' | 'responseText' | 'attempts'>,
  ): AiCallFailure => ({ ...base, ...rest, ok: false, status, error });

  const body = JSON.stringify(buildRequestBody(input));
  const worstCase = prices ? worstCaseUsd(prices, body.length, input.maxTokens) : null;

  if (input.allowSend) {
    const decision = decisionOf(
      await input.allowSend({
        model: input.model,
        maxTokens: input.maxTokens,
        worstCaseUsd: worstCase,
      }),
    );
    if (!decision.allow) {
      const why = decision.reason ? `: ${decision.reason}` : '';
      return fail('budget_blocked', `the spend guard refused the call${why}`, {
        usage: NO_USAGE,
        latencyMs: null,
        httpStatus: null,
        responseText: null,
        attempts: 0,
      });
    }
  }

  const retry = { ...DEFAULT_RETRY, ...input.retry };
  const sleep = input.sleep ?? defaultSleep;
  const started = Date.now();
  let response: AiHttpResponse | undefined;
  let attempts = 0;
  while (attempts < Math.max(1, retry.maxAttempts)) {
    attempts += 1;
    try {
      response = await transport.send({
        url: input.endpoint ?? OPENROUTER_CHAT_URL,
        headers: {
          Authorization: `Bearer ${input.apiKey}`,
          'Content-Type': 'application/json',
          'X-Title': 'Sarvis',
        },
        body,
        signal: AbortSignal.timeout(input.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
    } catch (error) {
      // The name of a network error or a timeout; never its message or the request, which hold the key.
      const name = error instanceof Error ? error.name : 'Error';
      return fail('http_error', `request failed (${name})`, {
        usage: NO_USAGE,
        latencyMs: Date.now() - started,
        httpStatus: null,
        responseText: null,
        attempts,
      });
    }
    if (!isRetryableStatus(response.status) || attempts >= retry.maxAttempts) break;
    await sleep(retryDelayMs(attempts, response.retryAfter, retry));
  }
  // The loop runs at least once and either returns or sets `response`.
  const final = response!;
  const latencyMs = Date.now() - started;
  const sent = {
    latencyMs,
    httpStatus: final.status,
    responseText: final.bodyText,
    attempts,
  };

  let parsedBody: z.infer<typeof responseSchema> | undefined;
  try {
    const result = responseSchema.safeParse(JSON.parse(final.bodyText));
    if (result.success) parsedBody = result.data;
  } catch {
    parsedBody = undefined;
  }
  const statusOk = final.status >= 200 && final.status < 300;
  const delivered = statusOk && !!parsedBody?.choices?.[0];
  const usage = readUsage(parsedBody, transport.mock, prices, delivered ? worstCase : null);

  // OpenRouter sends most errors with HTTP 200 and an `error` field, so both are checked.
  if (!statusOk) {
    return fail('http_error', `HTTP ${final.status}${errorMessage(parsedBody)}`, {
      ...sent,
      usage,
    });
  }
  if (!parsedBody) {
    return fail('http_error', 'the response is not a chat completion', { ...sent, usage });
  }
  const choice = parsedBody.choices?.[0];
  if (parsedBody.error || choice?.error || choice?.finish_reason === 'error' || !choice) {
    return fail('http_error', `provider error${errorMessage(parsedBody)}`, { ...sent, usage });
  }

  const content = choice.message?.content;
  let json: unknown;
  try {
    if (content == null) throw new Error('empty');
    json = JSON.parse(content);
  } catch {
    const reason = choice.finish_reason === 'length' ? ' (cut off at max_tokens)' : '';
    return fail('invalid_json', `the reply is not JSON${reason}`, { ...sent, usage });
  }

  const checked = input.schema.safeParse(json);
  if (!checked.success) {
    return fail('schema_error', 'the reply does not match the schema', {
      ...sent,
      usage,
      issues: checked.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.'),
        message: issue.message,
      })),
    });
  }
  return { ...base, ...sent, usage, ok: true, status: 'ok', data: checked.data };
}

function readUsage(
  body: z.infer<typeof responseSchema> | undefined,
  mock: boolean,
  prices: AiModelPrices | null,
  deliveredWorstCase: number | null,
): AiUsage {
  const usage = body?.usage;
  const inputTokens = usage?.prompt_tokens ?? 0;
  const outputTokens = usage?.completion_tokens ?? 0;
  const tokens = { inputTokens, outputTokens };
  // A mock never reaches OpenRouter, so it costs nothing whatever its canned reply says.
  if (mock) return { ...tokens, costUsd: 0, costSource: 'mock' };
  if (usage?.cost != null) return { ...tokens, costUsd: usage.cost, costSource: 'response' };
  if (usage && prices) {
    return {
      ...tokens,
      costUsd: costFromPrices(prices, inputTokens, outputTokens),
      costSource: 'prices',
    };
  }
  // A reply came back without any usage: count the worst case rather than nothing.
  if (!usage && deliveredWorstCase !== null) {
    return { ...tokens, costUsd: deliveredWorstCase, costSource: 'prices' };
  }
  return { ...tokens, costUsd: usage ? null : 0, costSource: 'none' };
}

function errorMessage(body: z.infer<typeof responseSchema> | undefined): string {
  const message = body?.error?.message ?? body?.choices?.[0]?.error?.message;
  return message ? `: ${message.slice(0, 200)}` : '';
}
