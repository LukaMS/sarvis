// The AI module's environment (P7.2, D-172). Read here, not in ../env.ts, which scheduled jobs load
// (PLAN.md freeze until P6.16). Errors name the variable, never its value.
import { z } from 'zod';

import { DEFAULT_AI_MODEL } from '../../../supabase/functions/_shared/ai/prices.ts';
import { ConfigurationError } from '../errors.ts';
import { parseMonthlyCapUsd } from '../env.ts';

const empty = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const AiEnvSchema = z.object({
  OPENROUTER_API_KEY: z.preprocess(
    empty,
    z.string().trim().min(20, 'looks too short to be a key').optional(),
  ),
  OPENROUTER_MODEL: z.preprocess(
    empty,
    z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i, 'is not an OpenRouter model id')
      .optional(),
  ),
});

export interface AiEnv {
  /** Null when unset: only mock calls can run. Never logged or stored. */
  apiKey: string | null;
  /** `OPENROUTER_MODEL`, or the default model. */
  model: string;
  /** `OPENROUTER_MONTHLY_CAP_USD`, or null: then real calls are refused. */
  capUsd: number | null;
}

export function parseAiEnv(source: Record<string, string | undefined>): AiEnv {
  const parsed = AiEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new ConfigurationError(`Invalid AI environment. Fix your .env:\n${issues}`);
  }
  return {
    apiKey: parsed.data.OPENROUTER_API_KEY ?? null,
    model: parsed.data.OPENROUTER_MODEL ?? DEFAULT_AI_MODEL,
    capUsd: parseMonthlyCapUsd(source),
  };
}
