// The two-runtime self-test (P7.1, D-171). The same mock calls run under Node (Vitest:
// pipeline/src/ai/shared-module.test.ts) and under Deno (supabase/functions/ai-selftest), and each prints
// `runSelfTest()`'s result. The two outputs must be identical. No key, no network: mock transport only.
import { z } from 'zod';

import { callAi } from './call.ts';
import { checkSpend } from './guard.ts';
import { mockTransport, type MockReply } from './mock.ts';
import { pricesFor } from './prices.ts';
import type { AiCallResult } from './types.ts';

type MockReplyCase = {
  name: string;
  reply: MockReply | MockReply[];
  blocked?: boolean;
  /** Runs the spend guard's rule with this run budget (P7.2). */
  runBudgetUsd?: number;
};

/** A small reply shape with the features later schemas use: enums, numbers in a range, nested arrays. */
export const selfTestSchema = z.object({
  rating: z.enum(['Good', 'Mixed', 'Poor']),
  confidence: z.number().min(0).max(1),
  citations: z.array(z.object({ documentId: z.string().min(1), quote: z.string().min(1) })).min(1),
});

export const SELF_TEST_CASES: MockReplyCase[] = [
  {
    name: 'ok',
    reply: JSON.stringify({
      rating: 'Mixed',
      confidence: 0.7,
      citations: [{ documentId: 'doc-1', quote: 'recalled 12 products in 2024' }],
    }),
  },
  // Breaks the schema twice: a rating outside the enum, and a confidence above 1.
  {
    name: 'schema_error',
    reply: JSON.stringify({ rating: 'Great', confidence: 1.5, citations: [] }),
  },
  { name: 'invalid_json', reply: 'Sure! Here is the rating: Mixed' },
  {
    name: 'http_error',
    reply: {
      status: 429,
      bodyText: JSON.stringify({ error: { code: 429, message: 'Rate limited' } }),
    },
  },
  // OpenRouter sends most provider errors with HTTP 200 and an `error` field.
  {
    name: 'http_error_200',
    reply: {
      status: 200,
      bodyText: JSON.stringify({ error: { code: 502, message: 'Provider down' } }),
    },
  },
  { name: 'budget_blocked', reply: '{}', blocked: true },
  // P7.2: a 429 with Retry-After, then a valid reply on the second attempt.
  {
    name: 'retry_then_ok',
    reply: [
      { status: 429, bodyText: '{"error":{"code":429,"message":"Rate limited"}}', retryAfter: '2' },
      JSON.stringify({
        rating: 'Good',
        confidence: 0.6,
        citations: [{ documentId: 'doc-1', quote: 'recalled 12 products in 2024' }],
      }),
    ],
  },
  // P7.2: the guard's own rule, with the default model's prices: a run budget below the worst case.
  { name: 'run_budget_blocked', reply: '{}', runBudgetUsd: 0.00001 },
];

/** What both runtimes print: the result without its latency, which differs run to run. */
export type SelfTestRow = Omit<AiCallResult<unknown>, 'latencyMs'> & {
  name: string;
  sentRequests: number;
  /** The body the module would have sent (it holds the JSON schema made by `z.toJSONSchema`). */
  sentBody: unknown;
  /** The waits the module asked for between attempts, in ms. */
  sleeps: number[];
};

export async function runSelfTest(): Promise<SelfTestRow[]> {
  const rows: SelfTestRow[] = [];
  for (const testCase of SELF_TEST_CASES) {
    const transport = mockTransport(testCase.reply);
    const sleeps: number[] = [];
    const runBudgetUsd = testCase.runBudgetUsd;
    const result = await callAi({
      transport,
      apiKey: 'sk-or-selftest-not-a-key',
      model: 'mock/model',
      prices: runBudgetUsd === undefined ? undefined : pricesFor('anthropic/claude-haiku-5.5'),
      purpose: 'score_company',
      promptVersion: 'selftest@1',
      messages: [
        { role: 'system', content: 'Rate the company. Reply with JSON only.' },
        { role: 'user', content: '<document id="doc-1">recalled 12 products in 2024</document>' },
      ],
      schema: selfTestSchema,
      schemaName: 'selftest_rating',
      maxTokens: 200,
      temperature: 0,
      allowSend: testCase.blocked
        ? () => false
        : runBudgetUsd !== undefined
          ? ({ worstCaseUsd }) =>
              checkSpend({ capUsd: 10, monthSpentUsd: 0, worstCaseUsd, mock: true, runBudgetUsd })
          : undefined,
      retry: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 5_000 },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    const { latencyMs: _latency, ...rest } = result;
    rows.push({
      name: testCase.name,
      ...rest,
      sentRequests: transport.requests.length,
      sentBody: transport.requests[0]?.body ?? null,
      sleeps,
    });
  }
  return rows;
}

/** JSON with object keys sorted, so two runtimes' outputs compare byte for byte. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value), null, 2);
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entries.map(([k, v]) => [k, sortKeys(v)]));
  }
  return value;
}
