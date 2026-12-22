// `job score-companies`: rates companies from their stored evidence, into the review queue. Placeholder (P7.33): P7.18 replaces what is below and edits this
// file only. It is already registered in jobs/index.ts, with its options.
import type { ServiceClient } from '../db/client.ts';
import { NotBuiltYetError } from '../errors.ts';
import type { CommandOptions, Job, JobSetup } from './job.ts';

export const SCORE_COMPANIES_JOB_NAME = 'score-companies';

/** Options beyond `--sample` and `--dry-run`. */
export const SCORE_COMPANIES_OPTIONS: CommandOptions = {
  /** One company, by slug. */
  company: { type: 'string' },
  /** Call no model. */
  mock: { type: 'boolean' },
  /** Also save the answers in this folder, for the gold runs (P7.19). */
  out: { type: 'string' },
};

/** The registered factory: builds the job against `db`. Throwing here stops before a run row exists. */
export function scoreCompaniesJob(_db: ServiceClient, _setup: JobSetup): Job {
  throw new NotBuiltYetError(`job ${SCORE_COMPANIES_JOB_NAME}`, 'P7.18');
}
