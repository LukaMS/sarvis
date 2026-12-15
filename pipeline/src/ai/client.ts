// The AI client for pipeline jobs (P7.2, D-172). It wraps the shared module's `callAi` with what Node
// jobs need: the key and model from the environment, the model's prices, the spend guard and the cost
// log. A job makes one client per run and stops its batch when `blocked` turns true.
//
//   const ai = createAiClient({ env: parseAiEnv(process.env), store: dbAiCallStore(db), runId });
//   const result = await ai.call({ purpose, promptVersion, messages, schema, schemaName, maxTokens });
//   if (ai.blocked) stop the batch;
import { callAi, fetchTransport } from '../../../supabase/functions/_shared/ai/call.ts';
import { checkSpend } from '../../../supabase/functions/_shared/ai/guard.ts';
import { pricesFor } from '../../../supabase/functions/_shared/ai/prices.ts';
import type {
  AiCallInput,
  AiCallResult,
  AiTransport,
} from '../../../supabase/functions/_shared/ai/types.ts';
import { ConfigurationError } from '../errors.ts';
import type { AiEnv } from './env.ts';
import { createAiLog, type AiCallStore } from './log.ts';

export interface AiClientOptions {
  env: AiEnv;
  store: AiCallStore;
  /** `fetchTransport()` (real calls) by default. Tests, e2e and CI pass `mockTransport`. */
  transport?: AiTransport;
  /** The run the calls belong to (`ai_calls.run_id`, and the raw files' folder). */
  runId?: string | null;
  /** Stops the run once its spend plus the next call's worst case would pass this. */
  runBudgetUsd?: number | null;
  /** Store each response through `raw_objects` (default true). */
  storeResponses?: boolean;
  /** Passed to every call: tests shorten the waits. */
  retry?: AiCallInput<unknown>['retry'];
  sleep?: AiCallInput<unknown>['sleep'];
  timeoutMs?: number;
}

/** What a job passes per call; the client fills in the rest. `model` overrides the environment's. */
export type AiClientCall<T> = Omit<
  AiCallInput<T>,
  'transport' | 'apiKey' | 'model' | 'prices' | 'allowSend' | 'log'
> & { model?: string };

export interface AiClient {
  readonly model: string;
  readonly mock: boolean;
  call<T>(input: AiClientCall<T>): Promise<AiCallResult<T>>;
  /** What this client's calls have cost so far, USD. */
  readonly runSpentUsd: number;
  /** True once a call came back `budget_blocked`: the caller stops its batch. */
  readonly blocked: boolean;
  /** The guard's last refusal, for the job's summary. */
  readonly blockedReason: string | null;
}

const MOCK_KEY = 'mock-key-never-sent';

export function createAiClient(options: AiClientOptions): AiClient {
  const transport = options.transport ?? fetchTransport();
  const { env } = options;
  if (!transport.mock && env.apiKey === null) {
    throw new ConfigurationError('OPENROUTER_API_KEY is not set, so only mock calls can run.');
  }
  const pricesOrThrow = (model: string) => {
    const prices = pricesFor(model);
    if (!prices && !transport.mock) {
      throw new ConfigurationError(
        `The model ${model} has no prices in supabase/functions/_shared/ai/prices.ts, so the spend guard can't bound a call. Add it first.`,
      );
    }
    return prices;
  };
  pricesOrThrow(env.model);

  const runId = options.runId ?? null;
  const log = createAiLog(options.store, {
    runId,
    storeResponses: options.storeResponses ?? true,
  });
  let runSpentUsd = 0;
  let blocked = false;
  let blockedReason: string | null = null;

  return {
    model: env.model,
    mock: transport.mock,
    get runSpentUsd() {
      return runSpentUsd;
    },
    get blocked() {
      return blocked;
    },
    get blockedReason() {
      return blockedReason;
    },
    async call<T>(input: AiClientCall<T>): Promise<AiCallResult<T>> {
      const model = input.model ?? env.model;
      const result = await callAi<T>({
        retry: options.retry,
        sleep: options.sleep,
        timeoutMs: options.timeoutMs,
        ...input,
        transport,
        apiKey: env.apiKey ?? MOCK_KEY,
        model,
        prices: pricesOrThrow(model),
        allowSend: async ({ worstCaseUsd }) => {
          const decision = checkSpend({
            capUsd: env.capUsd,
            monthSpentUsd: await options.store.monthSpendUsd(),
            worstCaseUsd,
            mock: transport.mock,
            runBudgetUsd: options.runBudgetUsd ?? null,
            runSpentUsd,
          });
          if (!decision.allow) {
            blocked = true;
            blockedReason = decision.reason;
          }
          return decision;
        },
        log,
      });
      if (!result.mock && result.status !== 'budget_blocked') {
        runSpentUsd += result.usage.costUsd ?? 0;
      }
      return result;
    },
  };
}
