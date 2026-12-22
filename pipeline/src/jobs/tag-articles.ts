// `job tag-articles`: gives each article candidate a relevance and a stance. Placeholder (P7.33): P7.25 replaces what is below and edits this
// file only. It is already registered in jobs/index.ts, with its options.
import type { ServiceClient } from '../db/client.ts';
import { NotBuiltYetError } from '../errors.ts';
import type { CommandOptions, Job, JobSetup } from './job.ts';

export const TAG_ARTICLES_JOB_NAME = 'tag-articles';

/** Options beyond `--sample` and `--dry-run`. */
export const TAG_ARTICLES_OPTIONS: CommandOptions = {};

/** The registered factory: builds the job against `db`. Throwing here stops before a run row exists. */
export function tagArticlesJob(_db: ServiceClient, _setup: JobSetup): Job {
  throw new NotBuiltYetError(`job ${TAG_ARTICLES_JOB_NAME}`, 'P7.25');
}
