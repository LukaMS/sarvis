// The AI module's cost log on the Node side (P7.2, D-172): one `ai_calls` row per call, the response
// stored through `raw_objects` under the `openrouter` source, and this month's spend for the guard.
// The request is never stored (its headers hold the key); the response body is OpenRouter's reply.
import { OPENROUTER_CHAT_URL } from '../../../supabase/functions/_shared/ai/call.ts';
import type { AiCallResult, AiLog } from '../../../supabase/functions/_shared/ai/types.ts';
import type { ServiceClient } from '../db/client.ts';
import { DatabaseError } from '../errors.ts';
import { storeRaw } from '../raw/store.ts';

export const AI_SOURCE_KEY = 'openrouter';

/** One `ai_calls` insert. */
export interface AiCallRow {
  purpose: AiCallResult<unknown>['purpose'];
  model: string;
  prompt_version: string;
  rubric_version: string | null;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  latency_ms: number | null;
  status: AiCallResult<unknown>['status'];
  mock: boolean;
  run_id: string | null;
}

/** Where calls are written. `dbAiCallStore` in production; tests pass a fake. */
export interface AiCallStore {
  /** Inserts the row and returns its id. */
  insertCall(row: AiCallRow): Promise<number>;
  /** Stores the response body and links it to the call (`response_raw_object_id`). Returns the raw id. */
  storeResponse(
    callId: number,
    response: { body: string; httpStatus: number | null; runId: string | null },
  ): Promise<string>;
  /** This UTC month's `sum(ai_calls.cost_usd)`. */
  monthSpendUsd(): Promise<number>;
}

export function aiCallRow(result: AiCallResult<unknown>, runId: string | null): AiCallRow {
  return {
    purpose: result.purpose,
    model: result.model,
    prompt_version: result.promptVersion,
    rubric_version: result.rubricVersion,
    input_tokens: result.usage.inputTokens,
    output_tokens: result.usage.outputTokens,
    // Null only with usage but no cost and no prices, which the client never allows for a real call.
    cost_usd: result.mock || result.status === 'budget_blocked' ? 0 : (result.usage.costUsd ?? 0),
    latency_ms: result.latencyMs,
    status: result.status,
    mock: result.mock,
    run_id: runId,
  };
}

/**
 * The module's `log` callback: writes the row first (so the guard counts the spend even if storing
 * the response fails), then the response when there is one and `storeResponses` is on.
 */
export function createAiLog(
  store: AiCallStore,
  options: { runId: string | null; storeResponses: boolean },
): AiLog {
  return async (result) => {
    const id = await store.insertCall(aiCallRow(result, options.runId));
    if (options.storeResponses && result.responseText !== null) {
      await store.storeResponse(id, {
        body: result.responseText,
        httpStatus: result.httpStatus,
        runId: options.runId,
      });
    }
    return id;
  };
}

/** The store on the database. A raw file in a run is numbered by its call id, unique in the run. */
export function dbAiCallStore(db: ServiceClient): AiCallStore {
  let sourceId: string | undefined;
  return {
    async insertCall(row) {
      const { data, error } = await db.from('ai_calls').insert(row).select('id').single();
      if (error) throw new DatabaseError(`Logging the AI call failed: ${error.message}`, error);
      return data.id;
    },
    async storeResponse(callId, response) {
      if (sourceId === undefined) {
        const { data, error } = await db
          .from('sources')
          .select('id')
          .eq('key', AI_SOURCE_KEY)
          .single();
        if (error) {
          throw new DatabaseError(`Loading the ${AI_SOURCE_KEY} source failed: ${error.message}`);
        }
        sourceId = data.id;
      }
      const stored = await storeRaw(
        { db, sourceId, sourceKey: AI_SOURCE_KEY, runId: response.runId },
        response.runId === null ? null : callId,
        {
          body: response.body,
          fetchedAt: new Date(),
          url: OPENROUTER_CHAT_URL,
          status: response.httpStatus,
          contentType: 'application/json',
        },
      );
      const { error } = await db
        .from('ai_calls')
        .update({ response_raw_object_id: stored.id })
        .eq('id', callId);
      if (error) {
        throw new DatabaseError(
          `Linking AI call ${callId} to its response failed: ${error.message}`,
        );
      }
      return stored.id;
    },
    async monthSpendUsd() {
      const { data, error } = await db.rpc('ai_month_spend_usd');
      if (error) throw new DatabaseError(`Reading this month's AI spend failed: ${error.message}`);
      const spend = Number(data);
      if (!Number.isFinite(spend)) {
        throw new DatabaseError(`This month's AI spend is not a number: ${String(data)}`);
      }
      return spend;
    },
  };
}
