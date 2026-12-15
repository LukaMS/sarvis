// Guards on the e2e workflow (e2e.yml, P6.14, D-167): the Playwright suite runs on a local Supabase
// stack with the seed, on every push and pull request, with no secrets and nothing aimed at the dev
// project; a red run on main opens a failure issue. Plain text checks, as in workflow-ci.test.ts.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const text = readFileSync(new URL('../../.github/workflows/e2e.yml', import.meta.url), 'utf8');
const lines = text.split(/\r?\n/);
const root = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  scripts: Record<string, string>;
};

/** The text of one job, up to the next job. */
function job(name: string): string {
  const start = lines.indexOf(`  ${name}:`);
  expect(start, `no job ${name}`).toBeGreaterThanOrEqual(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^ {2}[\w-]+:$/.test(l));
  return rest.slice(0, end === -1 ? undefined : end).join('\n');
}

describe('e2e workflow', () => {
  it('runs on every push and pull request, and holds no secret or dev target', () => {
    expect(text).toMatch(/^ {2}push:$/m);
    expect(text).toMatch(/^ {2}pull_request:$/m);
    expect(text).not.toMatch(/\$\{\{\s*secrets\./);
    expect(text).not.toMatch(/PIPELINE_TARGET/);
    expect(text).not.toMatch(/EXPO_PUBLIC_SUPABASE|SUPABASE_DEV/);
  });

  it('starts the local stack, loads the seed, then runs the suite', () => {
    const e2e = job('e2e');
    let last = -1;
    for (const step of ['run: supabase start', 'run: npm run seed:local', 'run: npm run e2e']) {
      const at = e2e.indexOf(step);
      expect(at, step).toBeGreaterThan(last);
      last = at;
    }
  });

  it('runs the suite through scripts/e2e.mjs, without the repo-root .env', () => {
    expect(root.scripts.e2e).toMatch(/ scripts\/e2e\.mjs$/);
    expect(root.scripts.e2e).not.toContain('--env-file');
  });

  it('uploads no artifact (traces hold sessions and request headers)', () => {
    expect(text).not.toMatch(/upload-artifact/);
  });

  it('opens a failure issue for a red run on main, from a job with the only write token', () => {
    const report = job('report');
    expect(report).toMatch(/^ {4}needs: e2e$/m);
    expect(report).toMatch(/needs\.e2e\.result == 'failure'/);
    // A timeout ends the job cancelled; a newer push cancelling the run doesn't count.
    expect(report).toMatch(/needs\.e2e\.result == 'cancelled' && !cancelled\(\)/);
    expect(report).toMatch(/github\.ref == 'refs\/heads\/main'/);
    expect(report).toMatch(/uses: \.\/\.github\/actions\/failure-issue/);
    expect(text.match(/issues: write/g)).toHaveLength(1);
    expect(report).toMatch(/^ {6}issues: write$/m);
  });

  it('skips a commit that only changes the plan and log documents, never all of docs/', () => {
    expect(text).toMatch(/^ {6}- docs\/PROGRESS\.md$/m);
    expect(text).not.toMatch(/^ {6}- docs\/\*\*$/m);
  });
});
