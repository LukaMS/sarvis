// Guards on the dev-DB checks workflow (P6.2): the secrets stay out of reach of forks, the run
// shares the dev-database queue with the OFF refresh, a missing secret fails instead of skipping,
// and its checks stay in it. The checks that write moved to the local stack (ci.yml, P6.12). Plain
// text checks, as in workflow-off.test.ts.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const text = readFileSync(
  new URL('../../.github/workflows/dev-db-checks.yml', import.meta.url),
  'utf8',
);
const lines = text.split(/\r?\n/);

/** The keys directly under a top-level block (`on:`, `permissions:`, …). */
function childKeys(block: string): string[] {
  const start = lines.indexOf(`${block}:`);
  expect(start, `no top-level ${block}:`).toBeGreaterThanOrEqual(0);
  const keys: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const m = /^ {2}([\w-]+):/.exec(line);
    if (m?.[1]) keys.push(m[1]);
  }
  return keys;
}

describe('dev-db-checks workflow', () => {
  it('runs on pushes to main and by hand, never for a pull request', () => {
    expect(childKeys('on')).toEqual(['push', 'workflow_dispatch']);
    expect(text).toMatch(/^ {2}push:\r?\n {4}branches: \[main\]$/m);
  });

  it('shares the dev-database concurrency group and never cancels a running check', () => {
    expect(childKeys('concurrency')).toEqual(['group', 'queue']);
    expect(text).toMatch(/^ {2}group: dev-db$/m);
    // `queue: max` keeps up to 100 runs waiting; the default cancelled the older pending one.
    expect(text).toMatch(/^ {2}queue: max$/m);
    expect(text).not.toMatch(/cancel-in-progress: true/);
  });

  it('names its target: the dev project, for every step (P6.12)', () => {
    expect(childKeys('env')).toEqual(['PIPELINE_TARGET']);
    expect(text).toMatch(/^ {2}PIPELINE_TARGET: dev$/m);
    expect(text.match(/PIPELINE_TARGET:/g)).toHaveLength(1);
  });

  it('asks only for read access to the code', () => {
    expect(childKeys('permissions')).toEqual(['contents']);
    expect(text).toMatch(/^ {2}contents: read$/m);
  });

  it('opens the failure issue from its own job, which holds the only write token and no secrets', () => {
    const report = text.indexOf('\n  report:');
    expect(report).toBeGreaterThan(text.indexOf('\n  checks:'));
    const job = text.slice(report);
    expect(job).toMatch(/^ {4}needs: checks$/m);
    expect(job).toMatch(/needs\.checks\.result == 'cancelled'/);
    expect(job).toMatch(/needs\.checks\.result == 'failure'/);
    expect(job).toMatch(/github\.ref == 'refs\/heads\/main'/);
    expect(job).toMatch(/uses: \.\/\.github\/actions\/failure-issue/);
    expect(job).not.toMatch(/secrets\./);
    expect(text.match(/issues: write/g)).toHaveLength(1);
    expect(job).toMatch(/^ {6}issues: write$/m);
  });

  it('skips a commit that only changes the plan and log documents, never all of docs/', () => {
    expect(text).toMatch(/^ {4}paths-ignore:$/m);
    expect(text).toMatch(/^ {6}- docs\/PROGRESS\.md$/m);
    expect(text).not.toMatch(/^ {6}- docs\/\*\*$/m);
  });

  it('passes the dev secrets as the env names the checks read, and never echoes them', () => {
    const secrets = [...text.matchAll(/\$\{\{\s*secrets\.(\w+)\s*\}\}/g)].map((m) => m[1]);
    expect(secrets).toEqual([
      'SUPABASE_DEV_URL',
      'SUPABASE_DEV_ANON_KEY',
      'SUPABASE_DEV_SERVICE_ROLE_KEY',
    ]);
    expect(text).toMatch(/EXPO_PUBLIC_SUPABASE_URL: \$\{\{ secrets\.SUPABASE_DEV_URL \}\}/);
    expect(text).toMatch(
      /EXPO_PUBLIC_SUPABASE_ANON_KEY: \$\{\{ secrets\.SUPABASE_DEV_ANON_KEY \}\}/,
    );
    expect(text).not.toMatch(/echo[^\n]*(secrets\.|\$EXPO_PUBLIC|\$SUPABASE)/);
  });

  it('fails when a secret is missing, before any check could skip itself', () => {
    const guard = text.indexOf('Check the secrets are set');
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(guard).toBeLessThan(text.indexOf('check:gtin'));
    expect(text).toMatch(/exit 1/);
  });

  it('runs check:gtin and the Playwright e2e, each even after an earlier one failed', () => {
    const commands = [
      'npm run check:gtin --workspace @sarvis/pipeline',
      'npx playwright install --with-deps chromium',
      'npm run e2e',
    ];
    let last = -1;
    for (const command of commands) {
      const at = lines.findIndex((l, i) => i > last && l.trim() === `run: ${command}`);
      expect(at, command).toBeGreaterThan(last);
      last = at;
    }
    // Every step after the first check runs unless the run was cancelled (the Chromium cache steps add
    // their own cache-hit condition after `!cancelled()`, P5B.2).
    const job = text.slice(text.indexOf('- name: check:gtin'), text.indexOf('\n  report:'));
    const later = job.split('- name:').slice(2);
    expect(later.length).toBeGreaterThanOrEqual(commands.length - 1);
    for (const step of later) {
      expect(step, step.split('\n')[0]).toMatch(/\n\s+if: \$\{\{ !cancelled\(\)( \}\}| &&)/);
    }
  });

  it('runs none of the checks that write: they run on the local stack (P6.12)', () => {
    for (const check of [
      'check:writers',
      'check:raw',
      'check:admin-decisions',
      'check:off-lookup',
    ]) {
      expect(text).not.toContain(check);
    }
    expect(text).not.toContain('npm run e2e --workspace @sarvis/pipeline');
  });

  it('uploads no artifact (traces would hold the dev URL and sessions)', () => {
    expect(text).not.toMatch(/upload-artifact/);
  });
});
