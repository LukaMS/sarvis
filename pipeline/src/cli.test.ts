import { describe, expect, it } from 'vitest';

import { parseCliArgs, runTrigger } from './cli.ts';
import { ConfigurationError } from './errors.ts';

describe('parseCliArgs', () => {
  it('parses the seed export and restore', () => {
    expect(parseCliArgs(['export', 'seed'])).toEqual({ command: 'export-seed', outDir: null });
    expect(parseCliArgs(['export', 'seed', '--out', 'x'])).toEqual({
      command: 'export-seed',
      outDir: 'x',
    });
    expect(parseCliArgs(['restore', 'seed'])).toEqual({ command: 'restore-seed', dir: null });
    expect(() => parseCliArgs(['restore', 'nothing'])).toThrow(/backup, seed/);
  });

  it('shows help with no arguments or --help', () => {
    expect(parseCliArgs([])).toEqual({ command: 'help' });
    expect(parseCliArgs(['run', 'fixture', '--help'])).toEqual({ command: 'help' });
  });

  it.each([
    [['run', 'fixture'], 'full', null],
    [['run', 'fixture', '--mode', 'delta'], 'delta', null],
    [['run', 'fixture', '--mode', 'auto'], 'auto', null],
    [['run', 'fixture', '--sample', '10'], 'sample', 10],
    [['run', 'fixture', '--dry-run'], 'dry_run', null],
    [['run', 'fixture', '--sample', '10', '--dry-run'], 'dry_run', 10],
  ] as const)('%j → %s', (argv, mode, sampleSize) => {
    expect(parseCliArgs([...argv])).toEqual({
      command: 'run',
      sourceKey: 'fixture',
      mode,
      sampleSize,
    });
  });

  it('parses export odbl', () => {
    expect(parseCliArgs(['export', 'odbl'])).toEqual({ command: 'export', target: 'odbl' });
  });

  it('parses export backup and restore backup', () => {
    expect(parseCliArgs(['export', 'backup'])).toEqual({ command: 'export-backup', outDir: null });
    expect(parseCliArgs(['export', 'backup', '--out', 'out'])).toEqual({
      command: 'export-backup',
      outDir: 'out',
    });
    expect(parseCliArgs(['restore', 'backup'])).toEqual({ command: 'restore-backup', dir: null });
    expect(parseCliArgs(['restore', 'backup', 'b/2026-12-13'])).toEqual({
      command: 'restore-backup',
      dir: 'b/2026-12-13',
    });
  });

  it('parses raw cleanup, with and without --dry-run', () => {
    expect(parseCliArgs(['raw', 'cleanup'])).toEqual({ command: 'raw-cleanup', dryRun: false });
    expect(parseCliArgs(['raw', 'cleanup', '--dry-run'])).toEqual({
      command: 'raw-cleanup',
      dryRun: true,
    });
  });

  it('parses budget check with --out, --dry-run and --scale, and refuses the rest', () => {
    expect(parseCliArgs(['budget', 'check'])).toEqual({
      command: 'budget-check',
      dryRun: false,
      out: null,
      scale: null,
    });
    expect(
      parseCliArgs(['budget', 'check', '--out', 'a.json', '--dry-run', '--scale', '0.01']),
    ).toEqual({ command: 'budget-check', dryRun: true, out: 'a.json', scale: 0.01 });
    expect(() => parseCliArgs(['budget', 'check', '--scale', '0'])).toThrow(/above 0/);
    expect(() => parseCliArgs(['budget', 'check', '--scale', 'x'])).toThrow(/above 0/);
    expect(parseCliArgs(['budget', 'stale', '--out', 'a.json', '--scale', '0.01'])).toEqual({
      command: 'budget-stale',
      out: 'a.json',
      scale: 0.01,
    });
    expect(() => parseCliArgs(['budget', 'stale', '--dry-run'])).toThrow(/takes --out and --scale/);
    expect(() => parseCliArgs(['budget', 'show'])).toThrow(/Unknown budget command: show/);
    expect(() => parseCliArgs(['budget', 'check', '--sample', '5'])).toThrow(/takes --dry-run/);
    expect(() => parseCliArgs(['rows', 'cleanup', '--scale', '2'])).toThrow(
      /--scale is for budget/,
    );
  });

  it('parses rows cleanup, with and without --dry-run, and refuses other options', () => {
    expect(parseCliArgs(['rows', 'cleanup'])).toEqual({ command: 'rows-cleanup', dryRun: false });
    expect(parseCliArgs(['rows', 'cleanup', '--dry-run'])).toEqual({
      command: 'rows-cleanup',
      dryRun: true,
    });
    expect(() => parseCliArgs(['rows', 'purge'])).toThrow(/Unknown rows command: purge/);
    expect(() => parseCliArgs(['rows', 'cleanup', '--sample', '5'])).toThrow(
      /rows cleanup takes --dry-run only/,
    );
  });

  it('parses match, with and without --banner', () => {
    expect(parseCliArgs(['match', 'BTRMLK 1L MRJ', 'BANANA'])).toEqual({
      command: 'match',
      lines: ['BTRMLK 1L MRJ', 'BANANA'],
      banner: null,
    });
    expect(parseCliArgs(['match', 'BANANA', '--banner', 'fortinos'])).toEqual({
      command: 'match',
      lines: ['BANANA'],
      banner: 'fortinos',
    });
  });

  it.each([
    [['match'], /at least one line/],
    [['match', ' '], /at least one line/],
    [['match', 'x', '--sample', '5'], /--banner only/],
    [['run', 'fixture', '--banner', 'x'], /match only/],
    [['raw'], /Unknown raw command/],
    [['raw', 'purge'], /Unknown raw command/],
    [['raw', 'cleanup', 'x'], /Unexpected arguments/],
    [['raw', 'cleanup', '--sample', '5'], /--dry-run only/],
    [['export'], /Unknown export/],
    [['export', 'csv'], /Unknown export/],
    [['export', 'odbl', 'x'], /Unexpected arguments/],
    [['export', 'odbl', '--sample', '5'], /takes no options/],
    [['export', 'backup', 'x'], /Unexpected arguments/],
    [['export', 'backup', '--dry-run'], /--out only/],
    [['export', 'odbl', '--out', 'x'], /export backup and export seed only/],
    [['restore'], /Unknown restore/],
    [['restore', 'odbl'], /Unknown restore/],
    [['restore', 'backup', 'a', 'b'], /Unexpected arguments/],
    [['restore', 'backup', '--dry-run'], /takes no options/],
    [['sync', 'fixture'], /Unknown command/],
    [['run'], /Missing the source key/],
    [['run', 'a', 'b'], /Unexpected arguments/],
    [['run', 'fixture', '--sample', '0'], /positive whole number/],
    [['run', 'fixture', '--sample', '2.5'], /positive whole number/],
    [['run', 'fixture', '--mode', 'sample'], /full, delta or auto/],
    [['run', 'fixture', '--mode', 'full', '--dry-run'], /cannot be combined/],
    [['run', 'fixture', '--mode', 'delta', '--sample', '5'], /cannot be combined/],
    [['run', 'fixture', '--mode', 'auto', '--sample', '5'], /cannot be combined/],
    [['run', 'fixture', '--verbose'], /Unknown option/],
  ])('%j is refused', (argv, message) => {
    expect(() => parseCliArgs(argv)).toThrow(ConfigurationError);
    expect(() => parseCliArgs(argv)).toThrow(message);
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

describe('runTrigger', () => {
  it.each([
    [{}, 'cli'],
    [{ GITHUB_EVENT_NAME: 'schedule' }, 'cli'],
    [{ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'schedule' }, 'schedule'],
    [{ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' }, 'dispatch'],
    [{ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'push' }, 'cli'],
  ] as const)('%j → %s', (env, trigger) => {
    expect(runTrigger({ ...env })).toBe(trigger);
  });
});
