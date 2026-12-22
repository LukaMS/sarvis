// P7.33: the commands registered before they are built. A task that builds one takes its line out here.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { main, parseCliArgs, runCommand } from './cli.ts';
import type { ServiceClient } from './db/client.ts';
import { writerFor } from './db/writers/index.ts';
import { NotBuiltYetError } from './errors.ts';
import { createJob, listJobNames } from './jobs/index.ts';
import type { Logger } from './log.ts';
import { listSourceKeys, registerAllSources } from './sources/index.ts';

/** No placeholder may touch the database: any use of this client throws. */
const noDb = new Proxy({} as ServiceClient, {
  get() {
    throw new Error('A placeholder used the database.');
  },
});

afterEach(() => vi.restoreAllMocks());

describe('registered, not built yet', () => {
  it.each([
    ['score-companies', 'P7.18'],
    ['tag-articles', 'P7.25'],
    ['categorize-ai', 'P7.27'],
  ])('job %s names its task', (name, task) => {
    expect(listJobNames()).toContain(name);
    expect(() => createJob(name, noDb)).toThrow(NotBuiltYetError);
    expect(() => createJob(name, noDb)).toThrow(`job ${name} is not built yet (${task}).`);
  });

  it('run gdelt names its task', async () => {
    registerAllSources();
    expect(listSourceKeys()).toContain('gdelt');
    const cmd = parseCliArgs(['run', 'gdelt', '--sample', '5', '--dry-run']);
    if (cmd.command !== 'run') throw new Error('not a run');
    await expect(runCommand(cmd, { db: noDb })).rejects.toThrow(
      'run gdelt is not built yet (P7.23).',
    );
    expect(() => writerFor(noDb, 'article_candidate')).toThrow(NotBuiltYetError);
  });

  it.each([
    ['company_scores', 'P7.19'],
    ['article_tags', 'P7.26'],
    ['category_ai', 'P7.27'],
  ])('eval %s names its task and exits 1', async (set, task) => {
    const error = vi.fn();
    const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error } as unknown as Logger;
    expect(await main(['eval', set], log)).toBe(1);
    const { err } = error.mock.calls[0]![1] as { err: Error };
    expect(err.message).toBe(`eval ${set} is not built yet (${task}).`);
  });
});

describe('a job declares its own options', () => {
  it('score-companies takes --company, --mock and --out', () => {
    expect(
      parseCliArgs(
        'job score-companies --company saputo --mock --out .cache/x --sample 2 --dry-run'.split(
          ' ',
        ),
      ),
    ).toEqual({
      command: 'job',
      name: 'score-companies',
      mode: 'dry_run',
      sampleSize: 2,
      options: { company: 'saputo', mock: true, out: '.cache/x' },
    });
  });

  it.each([
    [['job', 'fixture', '--company', 'saputo'], /Unknown option/],
    [['job', 'link-brands', '--out', 'x'], /--out is for/],
    [['run', 'fixture', '--mock'], /Unknown option/],
    [['eval', 'company_scores', '--sample', '5'], /doesn't take --sample/],
    [['eval', 'toString'], /Unknown gold set/],
  ])('%j is refused', (argv, message) => {
    expect(() => parseCliArgs(argv)).toThrow(message);
  });
});
