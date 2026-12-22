// The derived jobs `pipeline job <name>` can run (P4.7). Each factory builds its job against the
// dev database.
import type { ServiceClient } from '../db/client.ts';
import { ConfigurationError } from '../errors.ts';
import {
  CATALOG_EVIDENCE_JOB_NAME,
  createCatalogEvidenceJob,
  supabaseCatalogEvidenceDeps,
} from '../sources/evidence/catalog.ts';
import { CATEGORIZE_AI_JOB_NAME, CATEGORIZE_AI_OPTIONS, categorizeAiJob } from './categorize-ai.ts';
import {
  APPLY_BRAND_LINKS_JOB_NAME,
  createApplyBrandLinksJob,
  supabaseApplyBrandLinksDeps,
} from './apply-brand-links.ts';
import {
  BANNER_SEED_JOB_NAME,
  createBannerSeedJob,
  supabaseBannerSeedDeps,
} from './banner-seed.ts';
import {
  BRAND_CANDIDATES_JOB_NAME,
  createBrandCandidatesJob,
  supabaseBrandCandidatesDeps,
} from './brand-candidates.ts';
import { BRAND_FIX_JOB_NAME, createBrandFixJob, supabaseBrandFixDeps } from './brand-fix.ts';
import { BRAND_SEED_JOB_NAME, createBrandSeedJob, supabaseBrandSeedDeps } from './brand-seed.ts';
import {
  CATEGORIZE_TAGS_JOB_NAME,
  createCategorizeTagsJob,
  supabaseCategorizeTagsDeps,
} from './categorize-tags.ts';
import {
  CATEGORIZE_NAMES_JOB_NAME,
  createCategorizeNamesJob,
  supabaseCategorizeNamesDeps,
} from './categorize-names.ts';
import {
  DEFUNCT_OWNERS_JOB_NAME,
  createDefunctOwnersJob,
  supabaseDefunctOwnersDeps,
} from './defunct-owners.ts';
import { FIXTURE_JOB_NAME, createFixtureJob, supabaseFixtureTable } from './fixture.ts';
import {
  GENERIC_ITEMS_JOB_NAME,
  createGenericItemsJob,
  supabaseGenericItemsDeps,
} from './generic-items.ts';
import {
  LINK_BRANDS_JOB_NAME,
  createLinkBrandsJob,
  supabaseLinkBrandsDeps,
} from './link-brands.ts';
import type { CommandOptions, Job, JobSetup } from './job.ts';
import {
  PRICE_BOUNDS_JOB_NAME,
  createPriceBoundsJob,
  supabasePriceBoundsDeps,
} from './price-bounds.ts';
import {
  SCORE_COMPANIES_JOB_NAME,
  SCORE_COMPANIES_OPTIONS,
  scoreCompaniesJob,
} from './score-companies.ts';
import { TAG_ARTICLES_JOB_NAME, TAG_ARTICLES_OPTIONS, tagArticlesJob } from './tag-articles.ts';

export type { CommandOptions, Job, JobContext, JobSetup, JobWork } from './job.ts';

// Generic in each job's own item and change types; the runner only sees `Job`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const JOBS: Record<string, (db: ServiceClient, setup: JobSetup) => Job<any, any>> = {
  [APPLY_BRAND_LINKS_JOB_NAME]: (db) => createApplyBrandLinksJob(supabaseApplyBrandLinksDeps(db)),
  [BANNER_SEED_JOB_NAME]: (db) => createBannerSeedJob(supabaseBannerSeedDeps(db)),
  [BRAND_CANDIDATES_JOB_NAME]: (db) => createBrandCandidatesJob(supabaseBrandCandidatesDeps(db)),
  [BRAND_FIX_JOB_NAME]: (db) => createBrandFixJob(supabaseBrandFixDeps(db)),
  [BRAND_SEED_JOB_NAME]: (db) => createBrandSeedJob(supabaseBrandSeedDeps(db)),
  [CATALOG_EVIDENCE_JOB_NAME]: (db) => createCatalogEvidenceJob(supabaseCatalogEvidenceDeps(db)),
  [CATEGORIZE_AI_JOB_NAME]: categorizeAiJob,
  [CATEGORIZE_NAMES_JOB_NAME]: (db) => createCategorizeNamesJob(supabaseCategorizeNamesDeps(db)),
  [CATEGORIZE_TAGS_JOB_NAME]: (db) => createCategorizeTagsJob(supabaseCategorizeTagsDeps(db)),
  [DEFUNCT_OWNERS_JOB_NAME]: (db) => createDefunctOwnersJob(supabaseDefunctOwnersDeps(db)),
  [FIXTURE_JOB_NAME]: (db) => createFixtureJob(supabaseFixtureTable(db)),
  [GENERIC_ITEMS_JOB_NAME]: (db) => createGenericItemsJob(supabaseGenericItemsDeps(db)),
  [LINK_BRANDS_JOB_NAME]: (db) => createLinkBrandsJob(supabaseLinkBrandsDeps(db)),
  [PRICE_BOUNDS_JOB_NAME]: (db) => createPriceBoundsJob(supabasePriceBoundsDeps(db)),
  [SCORE_COMPANIES_JOB_NAME]: scoreCompaniesJob,
  [TAG_ARTICLES_JOB_NAME]: tagArticlesJob,
};

/** The options a job takes beyond `--sample` and `--dry-run`. Declared in the job's own file (P7.33). */
const JOB_OPTIONS: Readonly<Record<string, CommandOptions>> = {
  [CATEGORIZE_AI_JOB_NAME]: CATEGORIZE_AI_OPTIONS,
  [SCORE_COMPANIES_JOB_NAME]: SCORE_COMPANIES_OPTIONS,
  [TAG_ARTICLES_JOB_NAME]: TAG_ARTICLES_OPTIONS,
};

export function jobOptions(name: string | undefined): CommandOptions {
  return (name !== undefined && JOB_OPTIONS[name]) || {};
}

export function listJobNames(): string[] {
  return Object.keys(JOBS).sort();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createJob(name: string, db: ServiceClient, setup?: JobSetup): Job<any, any> {
  const factory = JOBS[name];
  if (!factory) {
    throw new ConfigurationError(`Unknown job: ${name}. Jobs: ${listJobNames().join(', ')}.`);
  }
  return factory(db, setup ?? { options: {}, cwd: process.cwd() });
}
