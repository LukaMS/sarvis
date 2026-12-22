// `job categorize-ai`: a model picks a category for products the rules left out. Placeholder (P7.33): P7.27 replaces what is below and edits this
// file only. It is already registered in jobs/index.ts, with its options.
import type { ServiceClient } from '../db/client.ts';
import { NotBuiltYetError } from '../errors.ts';
import type { CommandOptions, Job, JobSetup } from './job.ts';

export const CATEGORIZE_AI_JOB_NAME = 'categorize-ai';

/** Options beyond `--sample` and `--dry-run`. */
export const CATEGORIZE_AI_OPTIONS: CommandOptions = {};

/** The registered factory: builds the job against `db`. Throwing here stops before a run row exists. */
export function categorizeAiJob(_db: ServiceClient, _setup: JobSetup): Job {
  throw new NotBuiltYetError(`job ${CATEGORIZE_AI_JOB_NAME}`, 'P7.27');
}
