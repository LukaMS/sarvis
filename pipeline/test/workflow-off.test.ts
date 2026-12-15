// Guards on the scheduled OFF workflow (P6.1) that a careless edit could break unnoticed: the
// secrets must stay out of reach of forks, and the run must share the dev-database queue. Plain
// text checks, so no YAML parser is needed.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const text = readFileSync(
  new URL('../../.github/workflows/pipeline-off.yml', import.meta.url),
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

describe('pipeline-off workflow', () => {
  it('runs only on the schedule and by hand, never for a push or pull request', () => {
    expect(childKeys('on')).toEqual(['schedule', 'workflow_dispatch']);
  });

  it('shares the dev-database concurrency group and never cancels a running import', () => {
    expect(childKeys('concurrency')).toEqual(['group', 'queue']);
    expect(text).toMatch(/^ {2}group: dev-db$/m);
    // `queue: max` keeps up to 100 runs waiting; the default cancelled the older pending one.
    expect(text).toMatch(/^ {2}queue: max$/m);
    expect(text).not.toMatch(/cancel-in-progress: true/);
  });

  it("quotes 'off' in the task input: bare, YAML reads it as false and a dispatch skips every job", () => {
    const options = /^ {8}options:\r?\n((?: {10}- .*\r?\n)+)/m.exec(text)?.[1] ?? '';
    const items = options.split(/\r?\n/).filter(Boolean);
    expect(items.map((l) => l.trim())).toEqual([
      "- 'off'",
      '- derived',
      '- raw-cleanup',
      '- raw-cleanup-dry-run',
      '- rows-cleanup',
      '- rows-cleanup-dry-run',
      '- budget-check',
      '- backup',
      '- stale-check',
      '- keep-enabled',
    ]);
    expect(text).toMatch(/^ {8}default: 'off'$/m);
  });

  it('names its target: the dev project, for every step (P6.12)', () => {
    expect(childKeys('env')).toEqual(['PIPELINE_TARGET']);
    expect(text).toMatch(/^ {2}PIPELINE_TARGET: dev$/m);
    expect(text.match(/PIPELINE_TARGET:/g)).toHaveLength(1);
  });

  it('asks only for read access to the code and write access to issues', () => {
    expect(childKeys('permissions')).toEqual(['contents', 'issues']);
    expect(text).toMatch(/^ {2}contents: read$/m);
    expect(text).toMatch(/^ {2}issues: write$/m);
  });

  it('passes the secrets to the OFF, cleanup and backup steps only, as the env names the pipeline reads', () => {
    const secrets = [...text.matchAll(/\$\{\{\s*secrets\.(\w+)\s*\}\}/g)].map((m) => m[1]);
    expect(secrets).toEqual([
      'SUPABASE_DEV_URL',
      'SUPABASE_DEV_SERVICE_ROLE_KEY',
      'PIPELINE_CONTACT_EMAIL',
      // The derived chain reads our own tables only: no contact email.
      'SUPABASE_DEV_URL',
      'SUPABASE_DEV_SERVICE_ROLE_KEY',
      // The cleanups send nothing to an outside host, so they don't get the contact email.
      'SUPABASE_DEV_URL',
      'SUPABASE_DEV_SERVICE_ROLE_KEY',
      'SUPABASE_DEV_URL',
      'SUPABASE_DEV_SERVICE_ROLE_KEY',
      // The budget check: sizes only; the OpenRouter cap is a repository variable, not a secret.
      'SUPABASE_DEV_URL',
      'SUPABASE_DEV_SERVICE_ROLE_KEY',
      // The backup: the export, then the deploy key that can write the backup repository only.
      'SUPABASE_DEV_URL',
      'SUPABASE_DEV_SERVICE_ROLE_KEY',
      'BACKUP_REPO_DEPLOY_KEY',
      // The stale check reads run dates and the backup listing; sends nothing out.
      'SUPABASE_DEV_URL',
      'SUPABASE_DEV_SERVICE_ROLE_KEY',
    ]);
    expect(text).toMatch(/EXPO_PUBLIC_SUPABASE_URL: \$\{\{ secrets\.SUPABASE_DEV_URL \}\}/);
    expect(text).not.toMatch(/echo[^\n]*secrets\./);
  });

  it('runs OFF in auto mode unless a dispatch picks another', () => {
    expect(text).toMatch(/MODE: \$\{\{ inputs\.mode \|\| 'auto' \}\}/);
    expect(text).toMatch(/npm run pipeline -- run off --mode "\$MODE"/);
  });

  it('runs OFF daily and the raw cleanup weekly, each on its own schedule or by dispatch', () => {
    expect(text).toMatch(/- cron: '17 9 \* \* \*'/);
    expect(text).toMatch(/- cron: '47 10 \* \* 0'/);
    // Each job names its own cron, so the weekly schedule never starts a second OFF import.
    expect(text).toMatch(
      /^ {4}if: .*github\.event\.schedule == '17 9 \* \* \*'.*inputs\.task == 'off'/m,
    );
    expect(text).toMatch(
      /^ {4}if: .*github\.event\.schedule == '47 10 \* \* 0'.*startsWith\(inputs\.task, 'raw-cleanup'\)/m,
    );
    expect(text).toMatch(/npm run pipeline -- raw cleanup \$DRY_RUN/);
  });

  it('runs the row cleanup weekly after the raw cleanup, whatever its result, or by dispatch', () => {
    expect(text).toMatch(/^ {2}rows-cleanup:\r?\n {4}needs: raw-cleanup$/m);
    expect(text).toMatch(
      /^ {4}if: \$\{\{ always\(\) && \(github\.event\.schedule == '47 10 \* \* 0'.*startsWith\(inputs\.task, 'rows-cleanup'\)/m,
    );
    expect(text).toMatch(
      /DRY_RUN: \$\{\{ inputs\.task == 'rows-cleanup-dry-run' && '--dry-run' \|\| '' \}\}/,
    );
    expect(text).toMatch(/npm run pipeline -- rows cleanup \$DRY_RUN/);
  });

  it('runs the budget check weekly after the row cleanup, whatever its result, or by dispatch', () => {
    expect(text).toMatch(/^ {2}budget:\r?\n {4}needs: rows-cleanup$/m);
    expect(text).toMatch(
      /^ {4}if: \$\{\{ always\(\) && \(github\.event\.schedule == '47 10 \* \* 0' \|\| \(github\.event_name == 'workflow_dispatch' && inputs\.task == 'budget-check'\)\) \}\}$/m,
    );
    expect(text).toMatch(
      /npm run pipeline -- budget check --out "\$RUNNER_TEMP\/budget-alarms\.json"/,
    );
    // A scale goes to the CLI only when the dispatch gave one.
    expect(text).toMatch(/\$\{SCALE:\+--scale "\$SCALE"\}/);
    expect(text).toMatch(/uses: \.\/\.github\/actions\/budget-alarm/);
    const action = readFileSync(
      new URL('../../.github/actions/budget-alarm/action.yml', import.meta.url),
      'utf8',
    );
    expect(action).toMatch(/gh issue create --title "\$title" --label "\$LABEL"/);
    expect(action).toMatch(/default: budget-alarm/);
    expect(action).toMatch(/gh issue comment/);
  });

  it('checks for stale schedules daily and re-enables the scheduled workflows weekly (P6.11)', () => {
    expect(text).toMatch(
      /^ {2}stale:\r?\n {4}if: .*github\.event\.schedule == '17 9 \* \* \*'.*inputs\.task == 'stale-check'/m,
    );
    expect(text).toMatch(
      /npm run pipeline -- budget stale --out "\$RUNNER_TEMP\/stale-alarms\.json"/,
    );
    expect(text).toMatch(/label: pipeline-failure/);
    expect(text).toMatch(/- cron: '17 12 \* \* 0'/);
    expect(text).toMatch(
      /^ {2}keep-enabled:\r?\n {4}if: .*github\.event\.schedule == '17 12 \* \* 0'.*inputs\.task == 'keep-enabled'/m,
    );
    // Every scheduled workflow is enabled; no step but this job's token can write to Actions.
    for (const wf of ['pipeline-off.yml', 'pipeline-sources.yml']) expect(text).toContain(wf);
    expect(text).toMatch(/gh workflow enable "\$wf"/);
  });

  it('gives `actions: write` to the keep-enabled job alone', () => {
    const writes = lines.filter((l) => /^\s+actions: write$/.test(l));
    expect(writes).toHaveLength(1);
    const jobStart = lines.findIndex((l) => l === '  keep-enabled:');
    const permAt = lines.findIndex((l) => /^\s+actions: write$/.test(l));
    expect(permAt).toBeGreaterThan(jobStart);
    // It is below the job's own `permissions:` line, still inside that job (4 to 8 lines on).
    expect(lines.slice(jobStart, permAt).some((l) => l === '    permissions:')).toBe(true);
    expect(lines.slice(jobStart + 1, permAt).some((l) => /^ {2}\w[\w-]*:$/.test(l))).toBe(false);
  });

  it('runs the derived chain after a successful OFF run, or alone by dispatch', () => {
    expect(text).toMatch(/npm run pipeline -- chain derived/);
    expect(text).toMatch(/needs\.off\.result == 'success'/);
    expect(text).toMatch(/inputs\.task == 'derived'/);
  });

  it('backs up weekly to the bucket and to the private backup repository, keeping 8', () => {
    expect(text).toMatch(/- cron: '17 11 \* \* 0'/);
    expect(text).toMatch(
      /^ {4}if: .*github\.event\.schedule == '17 11 \* \* 0'.*inputs\.task == 'backup'/m,
    );
    expect(text).toMatch(/npm run pipeline -- export backup --out "\$RUNNER_TEMP\/backup"/);
    expect(text).toMatch(/repository: \$\{\{ github\.repository_owner \}\}\/sarvis-backups/);
    expect(text).toMatch(/tail -n \+9/);
    expect(text).toMatch(/git push -q --force origin snapshot:main/);
  });

  it('opens a failure issue when any job fails, from a step in that job', () => {
    // A separate job that `needs` both hung for 30 minutes when one of them was skipped (P6.3).
    // Each `needs` (derived -> off, rows-cleanup -> raw-cleanup, budget -> rows-cleanup) has `always()` in its condition,
    // so a skipped job before it can't hang it.
    expect([...text.matchAll(/^ {4}needs:.*$/gm)].map((m) => m[0].trim())).toEqual([
      'needs: off',
      'needs: raw-cleanup',
      'needs: rows-cleanup',
    ]);
    expect([...text.matchAll(/^ {4}needs:.*\r?\n {4}if: \$\{\{ always\(\) && /gm)]).toHaveLength(3);
    const steps = [
      ...text.matchAll(
        /if: \$\{\{ failure\(\) \|\| cancelled\(\) \}\}\r?\n\s+uses: \.\/\.github\/actions\/failure-issue/g,
      ),
    ];
    expect(steps).toHaveLength(8);
    expect(text).toMatch(/title: Pipeline OFF failed/);
    expect(text).toMatch(/title: Derived jobs failed/);
    expect(text).toMatch(/title: Raw cleanup failed/);
    expect(text).toMatch(/title: Row cleanup failed/);
    expect(text).toMatch(/title: Budget check failed/);
    expect(text).toMatch(/title: Backup failed/);
    expect(text).toMatch(/title: Stale check failed/);
    expect(text).toMatch(/title: Keep-enabled failed/);
    const action = readFileSync(
      new URL('../../.github/actions/failure-issue/action.yml', import.meta.url),
      'utf8',
    );
    expect(action).toMatch(/gh issue create/);
    expect(action).toMatch(/gh issue comment/);
  });
});
