// Guards on the hosted-DB checks workflow (P6.2, renamed in P6.15, D-168): it runs the read-only
// checks of the hosted project after the scheduled OFF run, never on push or for a pull request; the
// secrets stay out of reach of forks; the run shares the hosted-database queue; a missing secret
// fails instead of skipping; and nothing in it writes. Plain text checks, as in workflow-off.test.ts.
import { existsSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const path = new URL('../../.github/workflows/hosted-db-checks.yml', import.meta.url);
const text = readFileSync(path, 'utf8');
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

const CHECKS = ['check:gtin', 'check:taxonomy', 'check:units', 'check:takeover'];

describe('hosted-db-checks workflow', () => {
  it('replaces dev-db-checks.yml', () => {
    expect(existsSync(new URL('../../.github/workflows/dev-db-checks.yml', import.meta.url))).toBe(
      false,
    );
    expect(text).toMatch(/^name: Hosted DB checks$/m);
  });

  it('runs after a scheduled Pipeline OFF run on main, and by hand; never on push or for a pull request', () => {
    expect(childKeys('on')).toEqual(['workflow_run', 'workflow_dispatch']);
    expect(text).toMatch(/^ {4}workflows: \[Pipeline OFF\]$/m);
    expect(text).toMatch(/^ {4}types: \[completed\]$/m);
    expect(text).toMatch(/^ {4}branches: \[main\]$/m);
    expect(text).toMatch(
      /^ {4}if: \$\{\{ github\.event_name == 'workflow_dispatch' \|\| github\.event\.workflow_run\.event == 'schedule' \}\}$/m,
    );
    expect(text).not.toMatch(/^ {2}(push|pull_request|pull_request_target|schedule):/m);
  });

  it('shares the hosted-database concurrency group and never cancels a running check', () => {
    expect(childKeys('concurrency')).toEqual(['group', 'queue']);
    expect(text).toMatch(/^ {2}group: dev-db$/m);
    expect(text).toMatch(/^ {2}queue: max$/m);
    expect(text).not.toMatch(/cancel-in-progress: true/);
  });

  it('names its target: the hosted project, for every step (P6.12)', () => {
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
    expect(job).toMatch(/title: Hosted DB checks failed/);
    expect(job).not.toMatch(/secrets\./);
    expect(text.match(/issues: write/g)).toHaveLength(1);
    expect(job).toMatch(/^ {6}issues: write$/m);
  });

  it('passes the hosted secrets under their neutral names, and never echoes them', () => {
    const secrets = [...text.matchAll(/\$\{\{\s*secrets\.(\w+)\s*\}\}/g)].map((m) => m[1]);
    expect(secrets).toEqual(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']);
    expect(text).toMatch(/EXPO_PUBLIC_SUPABASE_URL: \$\{\{ secrets\.SUPABASE_URL \}\}/);
    expect(text).toMatch(/EXPO_PUBLIC_SUPABASE_ANON_KEY: \$\{\{ secrets\.SUPABASE_ANON_KEY \}\}/);
    expect(text).toMatch(
      /SUPABASE_SERVICE_ROLE_KEY: \$\{\{ secrets\.SUPABASE_SERVICE_ROLE_KEY \}\}/,
    );
    expect(text).not.toMatch(/echo[^\n]*(secrets\.|\$EXPO_PUBLIC|\$SUPABASE)/);
  });

  it('fails when a secret is missing, before any check could skip itself', () => {
    const guard = text.indexOf('Check the secrets are set');
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(guard).toBeLessThan(text.indexOf('check:gtin'));
    expect(text).toMatch(/exit 1/);
  });

  it('runs the four read-only checks, each even after one before it failed', () => {
    const runs = [
      ...text.matchAll(/^ {8}run: npm run (check:[\w-]+) --workspace @sarvis\/pipeline$/gm),
    ];
    expect(runs.map((m) => m[1])).toEqual(CHECKS);
    expect(text.match(/if: \$\{\{ !cancelled\(\) \}\}/g)).toHaveLength(CHECKS.length - 1);
  });

  it('runs nothing that writes: those checks and both e2e suites run on the local stack', () => {
    for (const check of [
      'check:writers',
      'check:raw',
      'check:admin-decisions',
      'check:off-lookup',
      'check:off-delta',
    ]) {
      expect(text).not.toContain(check);
    }
    expect(text).not.toMatch(/npm run e2e|npx playwright|ms-playwright|npm run pipeline/);
  });

  it('uploads no artifact', () => {
    expect(text).not.toMatch(/upload-artifact/);
  });
});
