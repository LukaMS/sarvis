// One trivial structured call through the AI client (P7.2, D-172), to prove the cost log, the response
// store and the spend guard end to end. From the repo root:
//
//   Local stack, mock (writes one ai_calls row and one raw object, sends nothing):
//     node scripts/local-stack.mjs node --experimental-strip-types --no-warnings=ExperimentalWarning pipeline/src/ai/smoke.ts --mock
//   Local stack, a blocked call (a run budget below the worst case; one budget_blocked row):
//     node scripts/local-stack.mjs node --experimental-strip-types --no-warnings=ExperimentalWarning pipeline/src/ai/smoke.ts --mock --run-budget 0
//   PIPELINE_TARGET's project, one real call (needs OPENROUTER_API_KEY and OPENROUTER_MONTHLY_CAP_USD):
//     node --experimental-strip-types --no-warnings=ExperimentalWarning --env-file=.env pipeline/src/ai/smoke.ts --real
//
// A mock writes rows, so it runs on the local stack only (D-168). The response is stored on the local
// stack only: the hosted `raw` bucket gets nothing new before P6.16 (PLAN.md freeze). Prints no key.
// Exit code: 0 ok, 2 budget_blocked, 1 anything else. P7.29 makes this an npm script.
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { mockTransport } from '../../../supabase/functions/_shared/ai/mock.ts';
import { getServiceClient } from '../db/client.ts';
import { loadEnv } from '../env.ts';
import { ConfigurationError } from '../errors.ts';
import { createAiClient } from './client.ts';
import { parseAiEnv } from './env.ts';
import { dbAiCallStore } from './log.ts';

const answerSchema = z.object({ answer: z.number().int() });

async function main() {
  const { values } = parseArgs({
    options: {
      mock: { type: 'boolean', default: false },
      real: { type: 'boolean', default: false },
      'run-budget': { type: 'string' },
    },
  });
  if (values.mock === values.real) {
    throw new ConfigurationError('Pass exactly one of --mock and --real.');
  }
  const env = loadEnv();
  if (values.mock && env.target !== 'local') {
    throw new ConfigurationError(
      `A mock call writes a test row, so it runs on the local stack only (PIPELINE_TARGET=${env.target}).`,
    );
  }
  const runBudget = values['run-budget'] === undefined ? null : Number(values['run-budget']);
  if (runBudget !== null && !(runBudget >= 0)) {
    throw new ConfigurationError('--run-budget must be a number of dollars, 0 or more.');
  }

  const store = dbAiCallStore(getServiceClient());
  const ai = createAiClient({
    env: parseAiEnv(process.env),
    store,
    transport: values.mock ? mockTransport(JSON.stringify({ answer: 5 })) : undefined,
    runBudgetUsd: runBudget,
    storeResponses: env.target === 'local',
  });
  const before = await store.monthSpendUsd();
  const result = await ai.call({
    purpose: 'score_company',
    promptVersion: 'smoke@1',
    messages: [
      { role: 'system', content: 'You answer with JSON only.' },
      { role: 'user', content: 'What is 2 + 3? Reply as {"answer": <the number>}.' },
    ],
    schema: answerSchema,
    schemaName: 'smoke_answer',
    maxTokens: 200,
  });
  const after = await store.monthSpendUsd();

  console.log(
    JSON.stringify(
      {
        target: env.target,
        model: result.model,
        mock: result.mock,
        status: result.status,
        aiCallId: result.callId,
        data: result.ok ? result.data : null,
        error: result.ok ? null : result.error,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        costUsd: result.usage.costUsd,
        costSource: result.usage.costSource,
        latencyMs: result.latencyMs,
        attempts: result.attempts,
        monthSpendUsd: { before, after },
      },
      null,
      2,
    ),
  );
  process.exitCode = result.ok ? 0 : result.status === 'budget_blocked' ? 2 : 1;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
  process.exitCode = 1;
});
