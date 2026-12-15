// P7.1 (D-171): the Node half of the two-runtime proof. It imports the shared OpenRouter module from
// supabase/functions/_shared/ai/ by path (the same files the Deno function `ai-selftest` imports), runs the
// mock self-test and compares it with selftest.expected.json, which the Deno side compares with too.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  buildRequestBody,
  callAi,
  mockCompletion,
  mockTransport,
} from '../../../supabase/functions/_shared/ai/index.ts';
import {
  canonicalJson,
  runSelfTest,
  selfTestSchema,
} from '../../../supabase/functions/_shared/ai/selftest.ts';

const expectedPath = new URL(
  '../../../supabase/functions/_shared/ai/selftest.expected.json',
  import.meta.url,
);

const baseInput = {
  apiKey: 'sk-or-v1-unit-test-key',
  model: 'mock/model',
  purpose: 'score_company' as const,
  promptVersion: 'unit@1',
  messages: [{ role: 'user' as const, content: 'Rate it.' }],
  schema: selfTestSchema,
  schemaName: 'unit_rating',
  maxTokens: 100,
  // P7.2 retries 429 and 5xx; the tests don't wait.
  sleep: async () => undefined,
};

describe('shared AI module under Node', () => {
  it('gives the same self-test result as Deno (selftest.expected.json)', async () => {
    const actual = canonicalJson(await runSelfTest());
    const expected = canonicalJson(JSON.parse(readFileSync(expectedPath, 'utf8')));
    expect(actual).toBe(expected);
  });

  it('parses a valid reply', async () => {
    const reply = { rating: 'Good', confidence: 0.9, citations: [{ documentId: 'd', quote: 'q' }] };
    const result = await callAi({ ...baseInput, transport: mockTransport(JSON.stringify(reply)) });
    expect(result).toMatchObject({ ok: true, status: 'ok', data: reply, mock: true });
    expect(result.usage).toEqual({
      inputTokens: 42,
      outputTokens: 17,
      costUsd: 0,
      costSource: 'mock',
    });
  });

  it('gives schema_error for a reply that breaks the schema', async () => {
    const transport = mockTransport(
      JSON.stringify({ rating: 'Great', confidence: 0.5, citations: [] }),
    );
    const result = await callAi({ ...baseInput, transport });
    expect(result.status).toBe('schema_error');
    expect(result.ok ? [] : result.issues?.map((i) => i.path)).toEqual(['rating', 'citations']);
  });

  it('gives invalid_json for prose, and says when the reply was cut off', async () => {
    const cut = JSON.stringify({
      choices: [{ finish_reason: 'length', message: { content: '{"rating": "Go' } }],
    });
    const result = await callAi({
      ...baseInput,
      transport: mockTransport({ status: 200, bodyText: cut }),
    });
    expect(result).toMatchObject({
      status: 'invalid_json',
      error: 'the reply is not JSON (cut off at max_tokens)',
    });
  });

  it('gives http_error for a non-2xx status, a 200 with an error and a failed connection', async () => {
    const statuses = await Promise.all([
      callAi({ ...baseInput, transport: mockTransport({ status: 503, bodyText: 'unavailable' }) }),
      callAi({
        ...baseInput,
        transport: mockTransport({
          status: 200,
          bodyText: JSON.stringify({
            choices: [
              { finish_reason: 'error', message: { content: '' }, error: { message: 'boom' } },
            ],
          }),
        }),
      }),
      callAi({
        ...baseInput,
        transport: {
          mock: true,
          send: () => Promise.reject(new TypeError(`fetch failed for ${baseInput.apiKey}`)),
        },
      }),
    ]);
    expect(statuses.map((r) => [r.status, r.httpStatus])).toEqual([
      ['http_error', 503],
      ['http_error', 200],
      ['http_error', null],
    ]);
    // The connection error's message is not passed on, so the key in it can't leak.
    expect(JSON.stringify(statuses[2])).not.toContain(baseInput.apiKey);
  });

  it('gives budget_blocked and sends nothing when the guard refuses', async () => {
    const transport = mockTransport('{}');
    const result = await callAi({ ...baseInput, transport, allowSend: async () => false });
    expect(result).toMatchObject({ status: 'budget_blocked', latencyMs: null, httpStatus: null });
    expect(result.usage).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      costSource: 'none',
    });
    expect(transport.requests).toHaveLength(0);
  });

  it('keeps the key out of the body and the result; a mock costs 0 whatever its reply says', async () => {
    const body = JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
      usage: { prompt_tokens: 5, completion_tokens: 5, cost: 0.25 },
    });
    const transport = mockTransport({ status: 200, bodyText: body });
    const result = await callAi({ ...baseInput, schema: z.object({}), transport });
    expect(result.usage.costUsd).toBe(0);
    expect(JSON.stringify(transport.requests)).not.toContain(baseInput.apiKey);
    expect(JSON.stringify(result)).not.toContain(baseInput.apiKey);
  });

  it('asks for a strict JSON schema and providers that honour it', () => {
    const body = buildRequestBody({ ...baseInput, transport: mockTransport(mockCompletion('{}')) });
    expect(body).toMatchObject({
      max_tokens: 100,
      response_format: { type: 'json_schema', json_schema: { name: 'unit_rating', strict: true } },
      provider: { require_parameters: true },
    });
    expect(body).not.toHaveProperty('temperature');
  });
});
