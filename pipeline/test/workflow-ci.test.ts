// Guards on CI (ci.yml) since P6.12: the checks that write run on a local Supabase stack on every
// push and pull request, with no secrets and no target but `local`. The e2e has its own workflow
// (workflow-e2e.test.ts). Plain text checks, as in
// workflow-off.test.ts.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const text = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const lines = text.split(/\r?\n/);
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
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

const WRITE_CHECKS = [
  'check:writers',
  'check:raw',
  'check:admin-decisions',
  'check:off-lookup',
  'e2e',
];

describe('CI workflow', () => {
  it('runs on every push and pull request, and holds no secret', () => {
    expect(text).toMatch(/^ {2}push:$/m);
    expect(text).toMatch(/^ {2}pull_request:$/m);
    expect(text).not.toMatch(/\$\{\{\s*secrets\./);
    expect(text).not.toMatch(/PIPELINE_TARGET: dev/);
  });

  it('leaves the Playwright e2e to e2e.yml, so the run stays quick to watch (P6.14)', () => {
    expect(text).not.toMatch(/npm run e2e$/m);
    expect(text).not.toMatch(/playwright/);
  });

  it('runs every check that writes on the local stack, each even after an earlier one failed', () => {
    const local = job('local-stack');
    expect(local).toMatch(/run: supabase start$/m);
    let last = local.indexOf('supabase start');
    for (const check of WRITE_CHECKS) {
      const at = local.indexOf(`run: npm run ${check} --workspace @sarvis/pipeline`);
      expect(at, check).toBeGreaterThan(last);
      last = at;
    }
    const steps = local.slice(local.indexOf('- name: check:writers')).split('- name:').slice(2);
    expect(steps).toHaveLength(WRITE_CHECKS.length - 1);
    for (const step of steps) expect(step).toMatch(/\n\s+if: \$\{\{ !cancelled\(\) \}\}/);
  });

  it('runs those checks through the local-stack wrapper, without the repo-root .env', () => {
    for (const check of WRITE_CHECKS) {
      const script = pkg.scripts[check] ?? '';
      expect(script, check).toMatch(/^node \.\.\/scripts\/local-stack\.mjs node /);
      expect(script, check).not.toContain('--env-file');
    }
  });
});
