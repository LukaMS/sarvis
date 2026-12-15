// Guards on the scheduled other-source workflow (P6.7, P6.8), as workflow-off.test.ts does for OFF:
// no fork can reach the secrets, runs share the dev-database queue, each job has its own cron
// and its own failure issue. Plain text checks.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const text = readFileSync(
  new URL('../../.github/workflows/pipeline-sources.yml', import.meta.url),
  'utf8',
);
const lines = text.split(/\r?\n/);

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

/** The text of one job, up to the next job. */
function job(name: string): string {
  const start = lines.indexOf(`  ${name}:`);
  expect(start, `no job ${name}`).toBeGreaterThanOrEqual(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^ {2}[\w-]+:/.test(l));
  return rest.slice(0, end < 0 ? undefined : end).join('\n');
}

describe('pipeline-sources workflow', () => {
  it('runs only on the schedule and by hand, never for a push or pull request', () => {
    expect(childKeys('on')).toEqual(['schedule', 'workflow_dispatch']);
  });

  it('shares the dev-database queue and never cancels a running import', () => {
    expect(childKeys('concurrency')).toEqual(['group', 'queue']);
    expect(text).toMatch(/^ {2}group: dev-db$/m);
    expect(text).toMatch(/^ {2}queue: max$/m);
    expect(text).not.toMatch(/cancel-in-progress: true/);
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

  it('has one job per source, each with its own cron and dispatch choice', () => {
    expect(childKeys('jobs')).toEqual([
      'open-prices',
      'statcan',
      'sec-edgar',
      'corp-canada',
      'wikidata',
      'wikipedia',
    ]);
    expect(text).toMatch(
      /options: \[open-prices, statcan, sec-edgar, corp-canada, wikidata, wikipedia\]/,
    );
    const crons: Record<string, string> = {
      'open-prices': '7 10 * * 1',
      statcan: '27 10 * * 1',
      'sec-edgar': '7 10 1 * *',
      'corp-canada': '37 10 1 * *',
      wikidata: '7 10 2 * *',
      wikipedia: '47 10 * * 1',
    };
    expect([...text.matchAll(/- cron: '/g)]).toHaveLength(Object.keys(crons).length);
    for (const [name, cron] of Object.entries(crons)) {
      expect(text).toContain(`- cron: '${cron}'`);
      expect(job(name)).toContain(
        `if: \${{ github.event.schedule == '${cron}' || (github.event_name == 'workflow_dispatch' && inputs.source == '${name}') }}`,
      );
    }
  });

  it('runs every source in full mode (none has deltas); the two price sources then update the bounds', () => {
    expect(text).toMatch(/npm run pipeline -- run open-prices --mode full/);
    expect(text).toMatch(/npm run pipeline -- run statcan-18100245 --mode full/);
    expect(text).toMatch(/npm run pipeline -- run sec-edgar --mode full/);
    expect(text).toMatch(/npm run pipeline -- run corp-canada --mode full/);
    expect(job('open-prices')).toContain('npm run pipeline -- job price-bounds');
    expect(job('statcan')).toContain('npm run pipeline -- job price-bounds');
    expect(job('sec-edgar')).not.toContain('price-bounds');
    expect(job('corp-canada')).not.toContain('price-bounds');
    expect(text).toMatch(/npm run pipeline -- run wikipedia --mode full/);
    expect(job('wikipedia')).not.toContain('price-bounds');
  });

  it('runs Wikidata in full with room for a throttled run, then defunct-owners and the derived chain', () => {
    const wd = job('wikidata');
    expect(wd).toMatch(/timeout-minutes: 300/);
    const order = [
      'npm run pipeline -- run wikidata --mode full',
      'npm run pipeline -- job defunct-owners',
      'npm run pipeline -- chain derived',
    ].map((cmd) => wd.indexOf(cmd));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("keeps Wikidata's HTTP cache under its own key, out of the shared one", () => {
    const wd = job('wikidata');
    expect(wd).toContain('key: wikidata-http-${{ github.run_id }}');
    expect(wd).toContain('restore-keys: wikidata-http-');
    expect(wd).not.toContain('pipeline-http-');
    for (const name of ['open-prices', 'statcan', 'sec-edgar', 'corp-canada', 'wikipedia']) {
      expect(job(name)).not.toContain('wikidata-http-');
    }
  });

  it('gives the contact email to SEC EDGAR only, and never prints a secret', () => {
    const secrets = [...text.matchAll(/\$\{\{\s*secrets\.(\w+)\s*\}\}/g)].map((m) => m[1]);
    expect(secrets.filter((s) => s === 'PIPELINE_CONTACT_EMAIL')).toHaveLength(1);
    expect(job('sec-edgar')).toContain('secrets.PIPELINE_CONTACT_EMAIL');
    expect(text).toMatch(/EXPO_PUBLIC_SUPABASE_URL: \$\{\{ secrets\.SUPABASE_DEV_URL \}\}/);
    expect(text).not.toMatch(/echo[^\n]*secrets\./);
  });

  it('does not cache the Corporations Canada dump', () => {
    expect(job('corp-canada')).not.toMatch(/path: \.cache\/dumps/);
    expect(text).toMatch(/not cache/);
  });

  it('opens a failure issue per job, each under its own title', () => {
    const steps = [
      ...text.matchAll(
        /if: \$\{\{ failure\(\) \|\| cancelled\(\) \}\}\r?\n\s+uses: \.\/\.github\/actions\/failure-issue/g,
      ),
    ];
    expect(steps).toHaveLength(6);
    for (const title of [
      'Open Prices refresh failed',
      'StatCan refresh failed',
      'SEC EDGAR refresh failed',
      'Corporations Canada refresh failed',
      'Wikidata refresh failed',
      'Wikipedia refresh failed',
    ]) {
      expect(text).toContain(`title: ${title}`);
    }
    expect(text).not.toMatch(/^ {4}needs:/m);
  });
});
