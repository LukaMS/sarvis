// The chains of derived jobs that run after a source refresh (P6.5). One definition, in
// dependency order, so the scheduled workflows (P6.5, P6.7, P6.8) and the CLI share it.
import { ConfigurationError } from '../errors.ts';

/**
 * Order matters:
 *  1. link-brands       OFF brand strings become brands; products get brand_id.
 *  2. categorize-tags   category from OFF tags (sets category_rule 1).
 *  3. categorize-names  a category from the name, only for products still without one.
 *  4. brand-candidates  scored owner candidates for brands with no owner (needs 1).
 *  5. apply-brand-links accepts candidates and queues big ownerless brands (needs 4).
 *  6. price-bounds      bounds per category (needs 2 and 3, and the day's prices).
 */
export const DERIVED_CHAIN: readonly string[] = [
  'link-brands',
  'categorize-tags',
  'categorize-names',
  'brand-candidates',
  'apply-brand-links',
  'price-bounds',
];

export const CHAINS: Record<string, readonly string[]> = { derived: DERIVED_CHAIN };

export function chainJobs(name: string): readonly string[] {
  const jobs = CHAINS[name];
  if (!jobs) {
    throw new ConfigurationError(
      `Unknown chain: ${name}. Chains: ${Object.keys(CHAINS).sort().join(', ')}.`,
    );
  }
  return jobs;
}

export interface ChainStep {
  job: string;
  status: 'completed' | 'completed_with_errors' | 'failed' | 'cancelled';
  runId: string;
}

/** Runs the jobs in order and stops after the first one that did not complete cleanly. */
export async function runChain(
  jobs: readonly string[],
  runOne: (job: string) => Promise<{ status: ChainStep['status']; runId: string }>,
): Promise<{ steps: ChainStep[]; ok: boolean; exitStatus: ChainStep['status'] }> {
  const steps: ChainStep[] = [];
  for (const job of jobs) {
    const { status, runId } = await runOne(job);
    steps.push({ job, status, runId });
    if (status !== 'completed') return { steps, ok: false, exitStatus: status };
  }
  return { steps, ok: true, exitStatus: 'completed' };
}
