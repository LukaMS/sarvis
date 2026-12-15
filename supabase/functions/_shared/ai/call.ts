// `callAi`: one OpenRouter chat completion with a structured reply (D-009, P7.1).
// `fetch` and zod only: no `Deno.*`, no `process.*`, no Node built-ins, so the Deno edge runtime and the
// Node pipeline import this same file. Relative imports name the `.ts` file (both runtimes need it).
// What it relies on in OpenRouter's API is in README.md beside it.
import { z } from 'zod';

import type {
  AiCallFailure,
  AiCallInput,
  AiCallResult,
  AiHttpResponse,
  AiTransport,
  AiUsage,
} from './types.ts';

export const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';

const NO_USAGE: AiUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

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
      return { status: response.status, bodyText: await response.text() };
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

export async function callAi<T>(input: AiCallInput<T>): Promise<AiCallResult<T>> {
  const { transport } = input;
  const base = {
    model: input.model,
    purpose: input.purpose,
    promptVersion: input.promptVersion,
    mock: transport.mock,
  };
  const fail = (
    status: AiCallFailure['status'],
    error: string,
    rest: Partial<AiCallFailure> &
      Pick<AiCallFailure, 'usage' | 'latencyMs' | 'httpStatus' | 'responseText'>,
  ): AiCallFailure => ({ ...base, ...rest, ok: false, status, error });

  if (
    input.allowSend &&
    !(await input.allowSend({ model: input.model, maxTokens: input.maxTokens }))
  ) {
    return fail('budget_blocked', 'the spend guard refused the call', {
      usage: NO_USAGE,
      latencyMs: null,
      httpStatus: null,
      responseText: null,
    });
  }

  const started = Date.now();
  let response: AiHttpResponse;
  try {
    response = await transport.send({
      url: input.endpoint ?? OPENROUTER_CHAT_URL,
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        'Content-Type': 'application/json',
        'X-Title': 'Sarvis',
      },
      body: JSON.stringify(buildRequestBody(input)),
      signal: input.timeoutMs ? AbortSignal.timeout(input.timeoutMs) : undefined,
    });
  } catch (error) {
    // The message of a network error or a timeout; never the request, which holds the key.
    const name = error instanceof Error ? error.name : 'Error';
    return fail('http_error', `request failed (${name})`, {
      usage: NO_USAGE,
      latencyMs: Date.now() - started,
      httpStatus: null,
      responseText: null,
    });
  }
  const latencyMs = Date.now() - started;
  const sent = { latencyMs, httpStatus: response.status, responseText: response.bodyText };

  let parsedBody: z.infer<typeof responseSchema> | undefined;
  try {
    const result = responseSchema.safeParse(JSON.parse(response.bodyText));
    if (result.success) parsedBody = result.data;
  } catch {
    parsedBody = undefined;
  }
  const usage = readUsage(parsedBody, transport.mock);

  // OpenRouter sends most errors with HTTP 200 and an `error` field, so both are checked.
  if (response.status < 200 || response.status >= 300) {
    return fail('http_error', `HTTP ${response.status}${errorMessage(parsedBody)}`, {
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

function readUsage(body: z.infer<typeof responseSchema> | undefined, mock: boolean): AiUsage {
  const usage = body?.usage;
  return {
    inputTokens: usage?.prompt_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
    // A mock never reaches OpenRouter, so it costs nothing whatever its canned reply says.
    costUsd: mock ? 0 : (usage?.cost ?? null),
  };
}

function errorMessage(body: z.infer<typeof responseSchema> | undefined): string {
  const message = body?.error?.message ?? body?.choices?.[0]?.error?.message;
  return message ? `: ${message.slice(0, 200)}` : '';
}
