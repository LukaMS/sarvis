// P7.2 (D-172): the AI client with the spend guard and the cost log, against a fake store. Mock and
// fake-fetch transports only: nothing is sent anywhere.
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { fetchTransport, retryDelayMs } from '../../../supabase/functions/_shared/ai/call.ts';
import { checkSpend } from '../../../supabase/functions/_shared/ai/guard.ts';
import { mockCompletion, mockTransport } from '../../../supabase/functions/_shared/ai/mock.ts';
import {
  costFromPrices,
  DEFAULT_AI_MODEL,
  MODEL_PRICES,
  pricesFor,
  worstCaseUsd,
} from '../../../supabase/functions/_shared/ai/prices.ts';
import type { AiTransport } from '../../../supabase/functions/_shared/ai/types.ts';
import { ConfigurationError } from '../errors.ts';
import { createAiClient, type AiClientOptions } from './client.ts';
import { parseAiEnv, type AiEnv } from './env.ts';
import { aiCallRow, type AiCallRow, type AiCallStore } from './log.ts';

const KEY = 'sk-or-v1-0123456789abcdef-unit-test-secret';
const schema = z.object({ answer: z.number().int() });
const call = {
  purpose: 'score_company' as const,
  promptVersion: 'unit@1',
  messages: [{ role: 'user' as const, content: 'What is 2 + 3?' }],
  schema,
  schemaName: 'unit_answer',
  maxTokens: 200,
};

function fakeStore(monthSpend = 0) {
  const rows: (AiCallRow & { id: number; response_raw_object_id?: string })[] = [];
  const responses: {
    callId: number;
    body: string;
    httpStatus: number | null;
    runId: string | null;
  }[] = [];
  const store: AiCallStore = {
    async insertCall(row) {
      const id = rows.length + 1;
      rows.push({ ...row, id });
      return id;
    },
    async storeResponse(callId, response) {
      responses.push({ callId, ...response });
      const rawId = `raw-${callId}`;
      rows.find((r) => r.id === callId)!.response_raw_object_id = rawId;
      return rawId;
    },
    async monthSpendUsd() {
      return monthSpend + rows.reduce((sum, r) => sum + r.cost_usd, 0);
    },
  };
  return { store, rows, responses };
}

const env = (over: Partial<AiEnv> = {}): AiEnv => ({
  apiKey: KEY,
  model: DEFAULT_AI_MODEL,
  capUsd: 10,
  ...over,
});

/** A non-mock transport over a fake fetch: the real code path, nothing sent. */
function fakeFetchTransport(
  replies: { status: number; body: unknown; headers?: Record<string, string> }[],
): AiTransport & { sent: { url: string; init: RequestInit }[] } {
  const sent: { url: string; init: RequestInit }[] = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    const reply = replies[Math.min(sent.length - 1, replies.length - 1)]!;
    const text = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body);
    return new Response(text, { status: reply.status, headers: reply.headers });
  }) as unknown as typeof fetch;
  return Object.assign(fetchTransport(fakeFetch), { sent });
}

const completion = (content: string, usage: Record<string, number> | null) => ({
  id: 'gen-unit',
  choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }],
  ...(usage ? { usage } : {}),
});

function client(options: Partial<AiClientOptions> & { store: AiCallStore }) {
  return createAiClient({
    env: env(),
    retry: { baseDelayMs: 0 },
    sleep: async () => undefined,
    ...options,
  });
}

describe('AI client: outcomes and the cost log', () => {
  it('logs an ok mock call with cost 0 and stores the response', async () => {
    const { store, rows, responses } = fakeStore();
    const ai = client({ store, transport: mockTransport('{"answer":5}'), runId: 'run-1' });
    const result = await ai.call({ ...call, rubricVersion: 'rubric@1' });
    expect(result).toMatchObject({ status: 'ok', data: { answer: 5 }, callId: 1, attempts: 1 });
    expect(rows).toEqual([
      {
        id: 1,
        purpose: 'score_company',
        model: DEFAULT_AI_MODEL,
        prompt_version: 'unit@1',
        rubric_version: 'rubric@1',
        input_tokens: 42,
        output_tokens: 17,
        cost_usd: 0,
        latency_ms: expect.any(Number),
        status: 'ok',
        mock: true,
        run_id: 'run-1',
        response_raw_object_id: 'raw-1',
      },
    ]);
    expect(responses).toEqual([
      { callId: 1, body: mockCompletion('{"answer":5}'), httpStatus: 200, runId: 'run-1' },
    ]);
  });

  it('logs schema_error, invalid_json and http_error calls too', async () => {
    const { store, rows } = fakeStore();
    const transport = mockTransport([
      '{"answer":"five"}',
      'five',
      { status: 400, bodyText: '{"error":{"code":400,"message":"bad request"}}' },
    ]);
    const ai = client({ store, transport });
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await ai.call(call)).status);
    expect(statuses).toEqual(['schema_error', 'invalid_json', 'http_error']);
    expect(rows.map((r) => r.status)).toEqual(statuses);
    // A 400 is not retried.
    expect(transport.requests).toHaveLength(3);
  });

  it('takes a real call cost from usage.cost', async () => {
    const { store, rows } = fakeStore();
    const transport = fakeFetchTransport([
      {
        status: 200,
        body: completion('{"answer":5}', {
          prompt_tokens: 30,
          completion_tokens: 8,
          cost: 0.0000071,
        }),
      },
    ]);
    const ai = client({ store, transport });
    const result = await ai.call(call);
    expect(result.usage).toEqual({
      inputTokens: 30,
      outputTokens: 8,
      costUsd: 0.0000071,
      costSource: 'response',
    });
    expect(rows[0]).toMatchObject({ mock: false, cost_usd: 0.0000071, status: 'ok' });
    expect(ai.runSpentUsd).toBe(0.0000071);
  });

  it('computes the cost from the price table when usage has no cost, and counts the worst case when there is no usage', async () => {
    const prices = pricesFor(DEFAULT_AI_MODEL)!;
    const { store } = fakeStore();
    const noCost = fakeFetchTransport([
      {
        status: 200,
        body: completion('{"answer":5}', { prompt_tokens: 1000, completion_tokens: 100 }),
      },
    ]);
    const a = await client({ store, transport: noCost }).call(call);
    expect(a.usage).toMatchObject({
      costSource: 'prices',
      costUsd: costFromPrices(prices, 1000, 100),
    });
    expect(a.usage.costUsd).toBeCloseTo((1000 * 0.1 + 100 * 0.5) / 1e6, 12);

    const noUsage = fakeFetchTransport([{ status: 200, body: completion('{"answer":5}', null) }]);
    const b = await client({ store, transport: noUsage }).call(call);
    const body = noUsage.sent[0]!.init.body as string;
    expect(b.usage).toMatchObject({
      costSource: 'prices',
      costUsd: worstCaseUsd(prices, body.length, call.maxTokens),
    });
  });

  it('uses the higher tier from 100k prompt tokens', () => {
    const prices = MODEL_PRICES[DEFAULT_AI_MODEL]!;
    expect(costFromPrices(prices, 99_999, 0)).toBeCloseTo(99_999 * 0.1e-6, 12);
    expect(costFromPrices(prices, 100_000, 1_000)).toBeCloseTo(0.05 + 0.0025, 12);
  });
});

describe('AI client: retries', () => {
  it('retries a 429 and then succeeds, waiting as Retry-After asks', async () => {
    const { store, rows } = fakeStore();
    const sleeps: number[] = [];
    const transport = fakeFetchTransport([
      {
        status: 429,
        body: { error: { code: 429, message: 'slow down' } },
        headers: { 'Retry-After': '3' },
      },
      {
        status: 200,
        body: completion('{"answer":5}', {
          prompt_tokens: 5,
          completion_tokens: 3,
          cost: 0.000002,
        }),
      },
    ]);
    const ai = client({ store, transport, sleep: async (ms) => void sleeps.push(ms) });
    const result = await ai.call(call);
    expect(result).toMatchObject({ status: 'ok', attempts: 2, httpStatus: 200 });
    expect(sleeps).toEqual([3000]);
    expect(rows).toHaveLength(1);
  });

  it('gives up on a 5xx after 3 attempts, doubling the wait', async () => {
    const { store } = fakeStore();
    const sleeps: number[] = [];
    const transport = mockTransport({ status: 502, bodyText: '{"error":{"message":"down"}}' });
    const ai = createAiClient({
      env: env(),
      store,
      transport,
      retry: { baseDelayMs: 1000 },
      sleep: async (ms) => void sleeps.push(ms),
    });
    const result = await ai.call(call);
    expect(result).toMatchObject({ status: 'http_error', attempts: 3, httpStatus: 502 });
    expect(sleeps).toEqual([1000, 2000]);
  });

  it('does not retry a timeout', async () => {
    const { store } = fakeStore();
    let sent = 0;
    const transport: AiTransport = {
      mock: true,
      send: async () => {
        sent++;
        throw new DOMException('The operation timed out.', 'TimeoutError');
      },
    };
    const result = await client({ store, transport }).call(call);
    expect(result).toMatchObject({ status: 'http_error', error: 'request failed (TimeoutError)' });
    expect(sent).toBe(1);
  });

  it('reads Retry-After as seconds or a date, and caps the wait', () => {
    const r = { baseDelayMs: 1000, maxDelayMs: 30_000 };
    expect(retryDelayMs(1, null, r)).toBe(1000);
    expect(retryDelayMs(2, null, r)).toBe(2000);
    expect(retryDelayMs(1, '120', r)).toBe(30_000);
    const now = Date.parse('2026-12-15T12:00:00Z');
    expect(retryDelayMs(1, 'Tue, 15 Dec 2026 12:00:05 GMT', r, now)).toBe(5000);
  });
});

describe('the spend guard', () => {
  it('lets a call through under the 95% line and blocks one that would reach it', async () => {
    const prices = pricesFor(DEFAULT_AI_MODEL)!;
    // The worst case of `call` is well under a cent; the line is 9.50 of a 10.00 cap.
    const under = fakeStore(9.49);
    const okResult = await client({
      store: under.store,
      transport: mockTransport('{"answer":5}'),
    }).call(call);
    expect(okResult.status).toBe('ok');

    const over = fakeStore(9.4999);
    const transport = mockTransport('{"answer":5}');
    const ai = client({ store: over.store, transport });
    const blocked = await ai.call(call);
    expect(blocked.status).toBe('budget_blocked');
    expect(blocked.ok ? '' : blocked.error).toContain('would reach 95% of the US$10.00 cap');
    expect(transport.requests).toHaveLength(0);
    expect(over.rows).toEqual([
      expect.objectContaining({
        status: 'budget_blocked',
        cost_usd: 0,
        input_tokens: 0,
        latency_ms: null,
      }),
    ]);
    expect(ai.blocked).toBe(true);
    expect(worstCaseUsd(prices, 1000, 200)).toBeGreaterThan(0.0001);
  });

  it('applies the rule exactly at the line', () => {
    const base = { capUsd: 10, worstCaseUsd: 0.5, mock: false };
    expect(checkSpend({ ...base, monthSpentUsd: 8.99 }).allow).toBe(true);
    expect(checkSpend({ ...base, monthSpentUsd: 9 }).allow).toBe(false);
  });

  it('refuses every real call when no cap is set, but lets a mock through', async () => {
    const { store, rows } = fakeStore();
    const transport = fakeFetchTransport([{ status: 200, body: completion('{"answer":5}', null) }]);
    const result = await client({ store, transport, env: env({ capUsd: null }) }).call(call);
    expect(result).toMatchObject({ status: 'budget_blocked' });
    expect(result.ok ? '' : result.error).toContain('no monthly cap is set');
    expect(transport.sent).toHaveLength(0);
    expect(rows[0]).toMatchObject({ status: 'budget_blocked', mock: false });

    const mock = await client({
      store,
      transport: mockTransport('{"answer":5}'),
      env: env({ capUsd: null, apiKey: null }),
    }).call(call);
    expect(mock.status).toBe('ok');
  });

  it('stops a run at its own budget, counting what the run has spent', async () => {
    const { store } = fakeStore();
    const reply = {
      status: 200,
      body: completion('{"answer":5}', { prompt_tokens: 5, completion_tokens: 3, cost: 0.0004 }),
    };
    const transport = fakeFetchTransport([reply]);
    // Each call's worst case is about 0.00013, so the second call (0.0004 spent) passes 0.0005.
    const ai = client({ store, transport, runBudgetUsd: 0.0005 });
    expect((await ai.call(call)).status).toBe('ok');
    const second = await ai.call(call);
    expect(second.status).toBe('budget_blocked');
    expect(second.ok ? '' : second.error).toContain('would pass its US$0.0005 budget');
    expect(transport.sent).toHaveLength(1);
    expect(ai.runSpentUsd).toBe(0.0004);
    expect(ai.blockedReason).toContain('budget');
  });

  it('refuses a real client without a key, and a model without prices', () => {
    const { store } = fakeStore();
    const real = fakeFetchTransport([]);
    expect(() => createAiClient({ env: env({ apiKey: null }), store, transport: real })).toThrow(
      ConfigurationError,
    );
    expect(() =>
      createAiClient({ env: env({ model: 'someone/unpriced-model' }), store, transport: real }),
    ).toThrow(/has no prices/);
    // A mock needs neither.
    expect(() =>
      createAiClient({
        env: env({ apiKey: null, model: 'mock/model' }),
        store,
        transport: mockTransport('{}'),
      }),
    ).not.toThrow();
  });
});

describe('the key is never logged or stored', () => {
  it('stays out of rows, stored responses, results, errors and the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    try {
      const { store, rows, responses } = fakeStore();
      const transport = fakeFetchTransport([
        { status: 429, body: { error: { message: 'slow down' } } },
        {
          status: 200,
          body: completion('{"answer":5}', {
            prompt_tokens: 5,
            completion_tokens: 3,
            cost: 0.000002,
          }),
        },
        { status: 401, body: { error: { code: 401, message: 'No auth credentials found' } } },
      ]);
      const ai = client({ store, transport, runBudgetUsd: 1 });
      const results = [await ai.call(call), await ai.call(call)];
      const failing: AiTransport = {
        mock: false,
        send: async (request) => {
          throw new Error(`connect failed: ${request.headers.Authorization}`);
        },
      };
      results.push(await client({ store, transport: failing }).call(call));
      results.push(await client({ store, transport, runBudgetUsd: 0 }).call(call));
      expect(results.map((r) => r.status)).toEqual([
        'ok',
        'http_error',
        'http_error',
        'budget_blocked',
      ]);
      // The key was sent: in the Authorization header and nowhere else.
      expect(
        transport.sent.every(
          (s) => (s.init.headers as Record<string, string>).Authorization === `Bearer ${KEY}`,
        ),
      ).toBe(true);
      expect(transport.sent.some((s) => String(s.init.body).includes(KEY))).toBe(false);

      const everything = JSON.stringify({
        rows,
        responses,
        results,
        console: spies.map((s) => s.mock.calls),
      });
      expect(everything).not.toContain(KEY);
      expect(everything).not.toContain(KEY.slice(6, 30));
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  it('is not echoed by a bad environment', () => {
    const tooShort = 'sk-or-short';
    expect(() => parseAiEnv({ OPENROUTER_API_KEY: tooShort })).toThrow(ConfigurationError);
    try {
      parseAiEnv({ OPENROUTER_API_KEY: tooShort, OPENROUTER_MODEL: 'not a model' });
    } catch (e) {
      expect((e as Error).message).toContain('OPENROUTER_API_KEY');
      expect((e as Error).message).toContain('OPENROUTER_MODEL');
      expect((e as Error).message).not.toContain(tooShort);
    }
    expect(parseAiEnv({ OPENROUTER_API_KEY: KEY, OPENROUTER_MONTHLY_CAP_USD: '10' })).toEqual({
      apiKey: KEY,
      model: DEFAULT_AI_MODEL,
      capUsd: 10,
    });
  });
});

describe('aiCallRow', () => {
  it('writes cost 0 for a mock whatever its reply claims', () => {
    const row = aiCallRow(
      {
        ok: true,
        status: 'ok',
        data: {},
        model: 'm/m',
        purpose: 'tag_document',
        promptVersion: 'p@1',
        rubricVersion: null,
        mock: true,
        usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.5, costSource: 'response' },
        latencyMs: 3,
        httpStatus: 200,
        responseText: '{}',
        attempts: 1,
        callId: null,
      },
      null,
    );
    expect(row).toMatchObject({ cost_usd: 0, mock: true, run_id: null });
  });
});
