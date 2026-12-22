// The pipeline command line (PLAN P2.17). From the repo root:
//
//   npm run pipeline -- run <source> [--sample N] [--dry-run] [--mode full|delta]
//   npm run pipeline -- job <name> [--sample N] [--dry-run]
//   npm run pipeline -- export odbl
//   npm run pipeline -- export backup [--out <dir>]
//   npm run pipeline -- restore backup [<dir>]
//   npm run pipeline -- raw cleanup [--dry-run]
//   npm run pipeline -- rows cleanup [--dry-run]
//   npm run pipeline -- eval <set>
//   npm run pipeline -- match <line>... [--banner <slug>]
//
// `--sample N` runs the first N records; `--dry-run` fetches, parses and validates but writes no
// catalog rows or raw files (the run row and its events are still recorded). Without either, the
// run is `--mode` (default full; `auto` picks delta or full, P6.1). Exit codes: 0 completed, 2
// completed with errors, 1 failed or a bad command, 130 cancelled. `export odbl` publishes the
// ODbL extract (P3.8): exit 0 or 1. `export backup` writes the weekly backup (P6.4) and `restore
// backup` loads one into the local stack and compares it: exit 0 or 1. `job` runs a derived job over our own tables (P4.7), with the
// same exit codes as `run`. `raw cleanup` deletes the raw files past their retention (P6.3), `rows cleanup` the bookkeeping rows
// past theirs (P6.9): exit 0 or 1. `match` prints the product matcher's ranked results for each line (P4.18): exit 0 or 1.
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { PRODUCT_AUTO_ACCEPT, type RunMode, type RunTrigger, brandMajority } from '@sarvis/core';

import { type ServiceClient, getServiceClient } from './db/client.ts';
import { createPriceBounds } from './db/price-bounds.ts';
import { writerFor } from './db/writers/index.ts';
import { parseContactEmail, parseMonthlyCapUsd } from './env.ts';
import {
  calibrate,
  evaluateBrands,
  formatCalibration,
  formatReport,
  loadBrandPredictions,
} from './eval/brand-company.ts';
import {
  brandAgreement,
  brandCounts,
  calibrateRules,
  evaluateAgreement,
  evaluateGold,
  formatAgreement,
  formatCalibration as formatCategoryCalibration,
  formatGold,
  loadGoldBrands,
  loadTagCategorised,
} from './eval/category.ts';
import {
  parseBrandGold,
  parseCategoryGold,
  parseProductGold,
  parseReceiptGold,
} from './eval/gold.ts';
import {
  evaluateReceipts,
  formatReceiptLines,
  formatReceiptReport,
  scoreReceiptLines,
} from './eval/receipt-lines.ts';
import { EVAL_SETS } from './eval/index.ts';
import {
  evaluatePairs,
  formatPairErrors,
  formatPairReport,
  scorePairs,
} from './eval/product-catalog.ts';
import { bannerIdForSlug, formatMatches, matchLines } from './eval/product.ts';
import { exportBackup } from './exports/backup.ts';
import { exportOdbl } from './exports/odbl.ts';
import {
  downloadBackup,
  failedChecks,
  readBackupDir,
  readManifest,
  restoreToLocal,
} from './exports/restore.ts';
import { exportSeed, readSeedDir } from './exports/seed.ts';
import { cleanupRaw, describePlan, kb } from './raw/cleanup.ts';
import { budgetCheck, describeBudget } from './budget/check.ts';
import { describeStale, staleCheck } from './budget/stale.ts';
import { cleanupRows, describeRows } from './rows/cleanup.ts';
import { ConfigurationError, classifyError } from './errors.ts';
import { chainJobs, runChain } from './jobs/chain.ts';
import {
  type CommandOptions,
  type Job,
  createJob,
  jobOptions,
  listJobNames,
} from './jobs/index.ts';
import { type JobMode, runJob } from './jobs/runner.ts';
import { type Logger, logger as rootLogger } from './log.ts';
import { chooseAutoMode } from './runs/auto-mode.ts';
import { type RunResult, runSource, storageRawWriter } from './runs/driver.ts';
import { createSupabaseRunStore } from './runs/store.ts';
import { createShutdownController } from './shutdown.ts';
import { type Source, createSource, listSourceKeys, registerAllSources } from './sources/index.ts';

export const USAGE = `Usage: npm run pipeline -- run <source> [--sample N] [--dry-run] [--mode full|delta]
       npm run pipeline -- job <name> [--sample N] [--dry-run]
       npm run pipeline -- chain derived
       npm run pipeline -- export odbl
       npm run pipeline -- export backup [--out <dir>]
       npm run pipeline -- restore backup [<dir>]
       npm run pipeline -- export seed [--out <dir>]
       npm run pipeline -- restore seed [<dir>]
       npm run pipeline -- raw cleanup [--dry-run]
       npm run pipeline -- rows cleanup [--dry-run]
       npm run pipeline -- budget check [--out <alarms.json>] [--dry-run] [--scale <n>]
       npm run pipeline -- budget stale [--out <alarms.json>] [--scale <n>]
       npm run pipeline -- eval <set>
       npm run pipeline -- match <line>... [--banner <slug>]

  --sample N   Run the first N records only (mode sample).
  --dry-run    Fetch, parse and validate, but write no catalog rows or raw files.
               With --sample, a dry run of the first N records.
  --mode M     full (default), delta, or auto. Not with --sample or --dry-run.
               auto: delta while the source's delta window reaches back to its last
               completed full or delta run, else full (sources without deltas: full).
  --help       Show this help.

  job <name>   Run a derived job over our own tables (only the rows that need work).
               Takes --sample and --dry-run, not --mode. score-companies also takes
               --company <slug>, --mock and --out <dir>.

  chain <name>  Run a chain of derived jobs in dependency order, stopping at the first that
               does not complete (P6.5). Chains: derived (link-brands, categorize-tags,
               categorize-names, brand-candidates, apply-brand-links, price-bounds). No options.

  export odbl  Publish the ODbL extract (OFF products, Open Prices stores and prices) to the
               public-exports bucket, keeping the latest 2 exports.

  export backup  Back up what a re-import can't rebuild (admin decisions, manual rows, the
               audit log, profiles, companies and brands whole) as NDJSON.gz to the private
               backups bucket, <UTC date>/, keeping the latest 8. --out <dir> also writes
               the folder there.

  restore backup  Load a backup into the LOCAL Supabase stack (docker) and compare it with the
               export, table by table. <dir> is a backup folder (with manifest.json); without
               it, the newest backup in the dev bucket is downloaded to .cache/backups/.

  raw cleanup  Delete the raw files past their source's retention (DATA_MODEL §5) and mark
               their rows. With --dry-run, list what would go and delete nothing.

  rows cleanup  Delete the bookkeeping rows past their retention (run events and validation
               failures after 30 days, stale on-scan lookups, candidates the job superseded,
               resolved queue rows whose item is gone; DATA_MODEL §3). Never a row a person
               decided or one a job reads. With --dry-run, count per rule and delete nothing.

  budget check  Measure the database, the catalog tables, each table, Storage and this month's
               OpenRouter cost against the BUDGET §6 lines, and write today's snapshots. --out
               writes the alarms (JSON) for the workflow's issues; --dry-run writes no snapshot;
               --scale <n> multiplies every line (to test the alarm path; writes no snapshot).
               Crossing a line is not a failure.

  budget stale  Compare the newest completed scheduled run of each job with its limit (PLAN
               Phase 6, "Refresh intervals") and print the ones that are older. --out writes the
               alarms (JSON) for the workflow's "Stale: <job>" issues; --scale <n> multiplies
               every limit (to test the issue path). Stale jobs are not a failure.

  eval <set>   Score the matcher's current output against a gold set in docs/catalog/gold
               (read-only): per tier and threshold, tune and test halves. Sets: brand_company,
               category (the name rules, P4.17), product_catalog (the product matcher on catalog pairs, P4.19),
               receipt_lines (the matcher on the owner's receipt lines, P4.20), company_scores,
               article_tags and category_ai (the Phase 7 models).

  match <line>...  Run the product matcher on each line (receipt or search text) against
               the dev catalog and print the ranked products, scores and reasons (read-only).
               --banner <slug> also looks for the banner's linked listings.`;

export type CliCommand =
  | { command: 'help' }
  | { command: 'export'; target: 'odbl' }
  | { command: 'export-backup'; outDir: string | null }
  | { command: 'export-seed'; outDir: string | null }
  | { command: 'restore-backup'; dir: string | null }
  | { command: 'restore-seed'; dir: string | null }
  | { command: 'raw-cleanup'; dryRun: boolean }
  | { command: 'rows-cleanup'; dryRun: boolean }
  | { command: 'budget-check'; dryRun: boolean; out: string | null; scale: number | null }
  | { command: 'budget-stale'; out: string | null; scale: number | null }
  | { command: 'eval'; set: string; options: OwnOptions }
  | { command: 'match'; lines: string[]; banner: string | null }
  | { command: 'run'; sourceKey: string; mode: RunMode | 'auto'; sampleSize: number | null }
  | { command: 'chain'; name: string }
  | {
      command: 'job';
      name: string;
      mode: JobMode;
      sampleSize: number | null;
      options: OwnOptions;
    };

/** The values of the options a job or a gold set declares itself (P7.33). */
type OwnOptions = Record<string, string | boolean>;

/** What `job <name>` and `eval <set>` take beyond the shared options, by the name given. */
function ownOptionsOf(command: string | undefined, name: string | undefined): CommandOptions {
  if (command === 'job') return jobOptions(name);
  return (command === 'eval' && name !== undefined && EVAL_SETS[name]?.options) || {};
}

/** Parses argv (without node and the script). Throws ConfigurationError on a bad command. */
export function parseCliArgs(argv: string[]): CliCommand {
  const own = ownOptionsOf(argv[0], argv[1]);
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        sample: { type: 'string' },
        'dry-run': { type: 'boolean' },
        mode: { type: 'string' },
        banner: { type: 'string' },
        out: { type: 'string' },
        scale: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        ...own,
      },
    });
  } catch (err) {
    throw new ConfigurationError(`${(err as Error).message}\n\n${USAGE}`);
  }
  const { positionals } = parsed;
  // A job's or gold set's own options are taken out first, so the checks below see only the shared ones.
  const values = { ...parsed.values };
  const options: OwnOptions = {};
  for (const name of Object.keys(own)) {
    const value = (parsed.values as Record<string, string | boolean | undefined>)[name];
    if (value !== undefined) options[name] = value;
    delete (values as Record<string, unknown>)[name];
  }
  if (values.help || positionals.length === 0) return { command: 'help' };

  const [command, sourceKey, ...extra] = positionals;
  if (command === 'match') {
    const lines = positionals.slice(1).filter((l) => l.trim() !== '');
    if (lines.length === 0)
      throw new ConfigurationError(`match needs at least one line.

${USAGE}`);
    const { banner, ...rest } = values;
    if (Object.keys(rest).length > 0) throw new ConfigurationError('match takes --banner only.');
    return { command: 'match', lines, banner: banner ?? null };
  }
  if (values.banner !== undefined) throw new ConfigurationError('--banner is for match only.');
  if (command === 'budget') {
    if (sourceKey !== 'check' && sourceKey !== 'stale') {
      throw new ConfigurationError(
        `Unknown budget command: ${sourceKey ?? '(none)'}. Commands: check, stale.`,
      );
    }
    if (extra.length > 0) throw new ConfigurationError(`Unexpected arguments: ${extra.join(' ')}`);
    const { 'dry-run': dryRun, out, scale, ...rest } = values;
    if (Object.keys(rest).length > 0 || (sourceKey === 'stale' && dryRun !== undefined)) {
      throw new ConfigurationError(
        sourceKey === 'stale'
          ? 'budget stale takes --out and --scale only.'
          : 'budget check takes --dry-run, --out and --scale only.',
      );
    }
    let scaleValue: number | null = null;
    if (scale !== undefined) {
      scaleValue = Number(scale);
      if (!Number.isFinite(scaleValue) || scaleValue <= 0) {
        throw new ConfigurationError('--scale must be a number above 0.');
      }
    }
    if (sourceKey === 'stale')
      return { command: 'budget-stale', out: out ?? null, scale: scaleValue };
    return {
      command: 'budget-check',
      dryRun: dryRun === true,
      out: out ?? null,
      scale: scaleValue,
    };
  }
  if (values.scale !== undefined) throw new ConfigurationError('--scale is for budget check only.');
  if (command === 'export' && sourceKey === 'seed') {
    if (extra.length > 0) throw new ConfigurationError(`Unexpected arguments: ${extra.join(' ')}`);
    const { out, ...rest } = values;
    if (Object.keys(rest).length > 0) throw new ConfigurationError('export seed takes --out only.');
    return { command: 'export-seed', outDir: out ?? null };
  }
  if (command === 'export' && sourceKey === 'backup') {
    if (extra.length > 0) throw new ConfigurationError(`Unexpected arguments: ${extra.join(' ')}`);
    const { out, ...rest } = values;
    if (Object.keys(rest).length > 0)
      throw new ConfigurationError('export backup takes --out only.');
    return { command: 'export-backup', outDir: out ?? null };
  }
  if (values.out !== undefined)
    throw new ConfigurationError('--out is for export backup and export seed only.');
  if (command === 'restore') {
    if (sourceKey !== 'backup' && sourceKey !== 'seed') {
      throw new ConfigurationError(
        `Unknown restore: ${sourceKey ?? '(none)'}. Restores: backup, seed.`,
      );
    }
    if (extra.length > 1)
      throw new ConfigurationError(`Unexpected arguments: ${extra.slice(1).join(' ')}`);
    if (Object.keys(values).length > 0)
      throw new ConfigurationError(`restore ${sourceKey} takes no options.`);
    return {
      command: sourceKey === 'seed' ? 'restore-seed' : 'restore-backup',
      dir: extra[0] ?? null,
    };
  }
  if (command === 'export') {
    if (sourceKey !== 'odbl') {
      throw new ConfigurationError(
        `Unknown export: ${sourceKey ?? '(none)'}. Exports: odbl, backup, seed.`,
      );
    }
    if (extra.length > 0) throw new ConfigurationError(`Unexpected arguments: ${extra.join(' ')}`);
    if (Object.keys(values).length > 0) {
      throw new ConfigurationError('export odbl takes no options.');
    }
    return { command: 'export', target: 'odbl' };
  }
  if (command === 'eval') {
    if (
      sourceKey !== 'brand_company' &&
      sourceKey !== 'category' &&
      sourceKey !== 'category-calibrate' &&
      sourceKey !== 'product_catalog' &&
      sourceKey !== 'receipt_lines' &&
      !(sourceKey !== undefined && Object.hasOwn(EVAL_SETS, sourceKey))
    ) {
      throw new ConfigurationError(
        `Unknown gold set: ${sourceKey ?? '(none)'}. Sets: brand_company, category, category-calibrate, product_catalog, receipt_lines, ${Object.keys(EVAL_SETS).join(', ')}.`,
      );
    }
    if (extra.length > 0) throw new ConfigurationError(`Unexpected arguments: ${extra.join(' ')}`);
    if (Object.keys(values).length > 0) {
      throw new ConfigurationError(`eval ${sourceKey} doesn't take --${Object.keys(values)[0]}.`);
    }
    return { command: 'eval', set: sourceKey, options };
  }
  if (command === 'chain') {
    if (!sourceKey) throw new ConfigurationError(`Missing the chain name.\n\n${USAGE}`);
    chainJobs(sourceKey);
    if (extra.length > 0) throw new ConfigurationError(`Unexpected arguments: ${extra.join(' ')}`);
    if (Object.keys(values).length > 0) throw new ConfigurationError('chain takes no options.');
    return { command: 'chain', name: sourceKey };
  }
  if (command === 'raw' || command === 'rows') {
    if (sourceKey !== 'cleanup') {
      throw new ConfigurationError(
        `Unknown ${command} command: ${sourceKey ?? '(none)'}. Commands: cleanup.`,
      );
    }
    if (extra.length > 0) throw new ConfigurationError(`Unexpected arguments: ${extra.join(' ')}`);
    const { 'dry-run': dryRun, ...rest } = values;
    if (Object.keys(rest).length > 0) {
      throw new ConfigurationError(`${command} cleanup takes --dry-run only.`);
    }
    return { command: command === 'raw' ? 'raw-cleanup' : 'rows-cleanup', dryRun: dryRun === true };
  }
  if (command !== 'run' && command !== 'job') {
    throw new ConfigurationError(`Unknown command: ${command}\n\n${USAGE}`);
  }
  if (!sourceKey) {
    const what = command === 'job' ? 'job name' : 'source key';
    throw new ConfigurationError(`Missing the ${what}.\n\n${USAGE}`);
  }
  if (extra.length > 0) throw new ConfigurationError(`Unexpected arguments: ${extra.join(' ')}`);

  let sampleSize: number | null = null;
  if (values.sample !== undefined) {
    sampleSize = Number(values.sample);
    if (!/^\d+$/.test(values.sample) || sampleSize < 1) {
      throw new ConfigurationError(
        `--sample needs a positive whole number, got "${values.sample}".`,
      );
    }
  }
  const dryRun = values['dry-run'] === true;
  if (command === 'job') {
    if (values.mode !== undefined) {
      throw new ConfigurationError('A job takes --sample and --dry-run, not --mode.');
    }
    const jobMode: JobMode = dryRun ? 'dry_run' : sampleSize !== null ? 'sample' : 'full';
    return { command: 'job', name: sourceKey, mode: jobMode, sampleSize, options };
  }
  if (values.mode !== undefined) {
    if (values.mode !== 'full' && values.mode !== 'delta' && values.mode !== 'auto') {
      throw new ConfigurationError(`--mode must be full, delta or auto, got "${values.mode}".`);
    }
    if (dryRun || sampleSize !== null) {
      throw new ConfigurationError('--mode cannot be combined with --sample or --dry-run.');
    }
  }
  const mode: RunMode | 'auto' = dryRun
    ? 'dry_run'
    : sampleSize !== null
      ? 'sample'
      : ((values.mode as 'full' | 'delta' | 'auto' | undefined) ?? 'full');
  return { command: 'run', sourceKey, mode, sampleSize };
}

/** The directory the user ran npm from (npm runs the workspace script in pipeline/). */
function userCwd(): string {
  return process.env.INIT_CWD ?? process.cwd();
}

/** The Actions run, when the CLI runs inside one. */
function actionsRunUrl(env: NodeJS.ProcessEnv): string | null {
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: id } = env;
  return server && repo && id ? `${server}/${repo}/actions/runs/${id}` : null;
}

/** `ingestion_runs.triggered_by`: the Actions event that started the run, else `cli`. */
export function runTrigger(env: NodeJS.ProcessEnv): RunTrigger {
  if (env.GITHUB_ACTIONS !== 'true') return 'cli';
  if (env.GITHUB_EVENT_NAME === 'schedule') return 'schedule';
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') return 'dispatch';
  return 'cli';
}

export interface RunCommandDeps {
  db?: ServiceClient;
  /** Overrides the registry (tests wrap the fixture source). */
  source?: Source;
  signal?: AbortSignal;
  log?: Logger;
  /** Overrides `PIPELINE_CONTACT_EMAIL` from the environment (null means unset). */
  contactEmail?: string | null;
  /** Overrides `process.env` for the trigger, git SHA and Actions URL. */
  env?: NodeJS.ProcessEnv;
}

/** One `run` command against the dev project, with the real run store, raw store and writer. */
export async function runCommand(
  cmd: Extract<CliCommand, { command: 'run' }>,
  deps: RunCommandDeps = {},
): Promise<RunResult & { mode: RunMode }> {
  registerAllSources();
  const source = deps.source ?? createSource(cmd.sourceKey);
  const db = deps.db ?? getServiceClient();
  const env = deps.env ?? process.env;
  const store = createSupabaseRunStore(db);
  let mode: RunMode;
  if (cmd.mode === 'auto') {
    const choice = await chooseAutoMode(source, store);
    (deps.log ?? rootLogger).info(`--mode auto chose ${choice.mode}.`, {
      sourceKey: source.key,
      ...choice,
    });
    mode = choice.mode;
  } else {
    mode = cmd.mode;
  }
  const result = await runSource(
    source,
    {
      mode,
      sampleSize: cmd.sampleSize,
      trigger: runTrigger(env),
      gitSha: env.GITHUB_SHA ?? null,
      actionsRunUrl: actionsRunUrl(env),
      signal: deps.signal,
    },
    {
      store,
      raw: storageRawWriter(db),
      writer: writerFor(db, source.recordKind),
      writerFor: (kind) => writerFor(db, kind),
      priceBounds: createPriceBounds(db),
      log: deps.log,
      contactEmail: deps.contactEmail === undefined ? parseContactEmail(env) : deps.contactEmail,
    },
  );
  return { ...result, mode };
}

export interface JobCommandDeps {
  db?: ServiceClient;
  /** Overrides the registry (tests pass their own job). */
  job?: Job;
  signal?: AbortSignal;
  log?: Logger;
  /** Overrides `process.env` for the trigger, git SHA and Actions URL. */
  env?: NodeJS.ProcessEnv;
}

/** One `job` command against the dev project, with the real run store. */
export async function jobCommand(
  cmd: Extract<CliCommand, { command: 'job' }>,
  deps: JobCommandDeps = {},
): Promise<RunResult> {
  const db = deps.db ?? getServiceClient();
  const env = deps.env ?? process.env;
  const job = deps.job ?? createJob(cmd.name, db, { options: cmd.options, cwd: userCwd() });
  return runJob(
    job,
    {
      mode: cmd.mode,
      sampleSize: cmd.sampleSize,
      trigger: runTrigger(env),
      gitSha: env.GITHUB_SHA ?? null,
      actionsRunUrl: actionsRunUrl(env),
      signal: deps.signal,
    },
    { store: createSupabaseRunStore(db), log: deps.log },
  );
}

export const EXIT_CODES: Record<RunResult['status'], number> = {
  completed: 0,
  completed_with_errors: 2,
  failed: 1,
  cancelled: 130,
};

/** Runs the CLI and returns the exit code. */
export async function main(argv: string[], log: Logger = rootLogger): Promise<number> {
  let cmd: CliCommand;
  try {
    cmd = parseCliArgs(argv);
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    return 1;
  }
  if (cmd.command === 'help') {
    registerAllSources();
    process.stdout.write(
      `${USAGE}\n\nSources: ${listSourceKeys().join(', ')}\nJobs: ${listJobNames().join(', ')}\n`,
    );
    return 0;
  }

  if (cmd.command === 'export') {
    try {
      const result = await exportOdbl(getServiceClient(), { log });
      const files = result.files.map(
        (f) => `  ${f.path}  ${f.bytes} B${f.rows === undefined ? '' : `, ${f.rows} rows`}`,
      );
      process.stdout.write(
        [
          '',
          `export odbl ${result.exportId}: completed`,
          ...files,
          `  kept    ${result.kept.join(', ')}`,
          `  deleted ${result.pruned.join(', ') || '(none)'}`,
          `  url     ${result.files[0]?.url.replace(/[^/]+$/, '') ?? ''}`,
          '',
        ].join('\n'),
      );
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('ODbL export failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'export-backup') {
    try {
      const outDir = cmd.outDir ? resolve(userCwd(), cmd.outDir) : null;
      const result = await exportBackup(getServiceClient(), {
        log,
        outDir,
        gitSha: process.env.GITHUB_SHA ?? null,
      });
      const files = result.manifest.files.map(
        (f) =>
          `  ${f.name.padEnd(32)} ${String(f.rows).padStart(6)} rows ${String(f.bytes).padStart(9)} B`,
      );
      process.stdout.write(
        [
          '',
          `export backup ${result.backupId}: completed, ${result.bytes} B`,
          ...files,
          `  kept    ${result.kept.join(', ')}`,
          `  deleted ${result.pruned.join(', ') || '(none)'}`,
          ...(result.outDir ? [`  written ${result.outDir}`] : []),
          '',
        ].join('\n'),
      );
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('backup export failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'export-seed') {
    try {
      const outDir = resolve(userCwd(), cmd.outDir ?? 'supabase/seed');
      const manifest = await exportSeed(getServiceClient(), { outDir, log });
      const total = manifest.files.reduce((n, f) => n + f.bytes, 0);
      process.stdout.write(
        [
          '',
          `export seed: ${outDir}, ${total} B`,
          ...manifest.files.map(
            (f) =>
              `  ${f.table.padEnd(26)} ${String(f.rows).padStart(6)} rows ${String(f.bytes).padStart(9)} B`,
          ),
          '',
        ].join('\n'),
      );
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('seed export failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'restore-seed') {
    try {
      const dir = resolve(userCwd(), cmd.dir ?? 'supabase/seed');
      const { manifest, tables } = readSeedDir(dir);
      const started = Date.now();
      const checks = restoreToLocal(tables, undefined, manifest.replaceAll);
      const bad = checks.filter((c) => c.exported !== c.present || c.present !== c.equal);
      process.stdout.write(
        [
          '',
          `restore seed ${dir} into the local stack: ${bad.length === 0 ? 'ok' : 'MISMATCH'} in ${((Date.now() - started) / 1000).toFixed(1)} s`,
          '  table                        exported  present    equal',
          ...checks.map(
            (c) =>
              `  ${c.table.padEnd(26)} ${String(c.exported).padStart(10)} ${String(c.present).padStart(8)} ${String(c.equal).padStart(8)}`,
          ),
          '',
        ].join('\n'),
      );
      return bad.length === 0 ? 0 : 1;
    } catch (err) {
      const c = classifyError(err);
      log.error('seed restore failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'restore-backup') {
    try {
      const dir = cmd.dir
        ? resolve(userCwd(), cmd.dir)
        : await downloadBackup(
            getServiceClient(),
            fileURLToPath(new URL('../../.cache/backups/', import.meta.url)),
          );
      const manifest = readManifest(dir);
      const started = Date.now();
      const checks = restoreToLocal(readBackupDir(dir, manifest));
      const failed = failedChecks(manifest, checks);
      process.stdout.write(
        [
          '',
          `restore backup ${dir} (exported ${manifest.exportedAt}) into the local stack: ${failed.length === 0 ? 'ok' : 'MISMATCH'} in ${((Date.now() - started) / 1000).toFixed(1)} s`,
          '  table                        exported  present    equal',
          ...checks.map(
            (c) =>
              `  ${c.table.padEnd(26)} ${String(c.exported).padStart(10)} ${String(c.present).padStart(8)} ${String(c.equal).padStart(8)}`,
          ),
          ...failed.map((f) => `  FAIL ${f}`),
          '',
        ].join('\n'),
      );
      return failed.length === 0 ? 0 : 1;
    } catch (err) {
      const c = classifyError(err);
      log.error('backup restore failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'match') {
    try {
      const db = getServiceClient();
      const bannerId = cmd.banner ? await bannerIdForSlug(db, cmd.banner) : null;
      const { results, ms } = await matchLines(db, cmd.lines, { bannerId, limit: 5 });
      process.stdout.write(`
${formatMatches(results)}

`);
      process.stderr.write(
        `${cmd.lines.length} line(s) in ${ms.toFixed(0)} ms (${(ms / cmd.lines.length).toFixed(0)} ms a line, round trip included)
`,
      );
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('match failed', { errorType: c.type, err });
      return 1;
    }
  }

  const evalSet = cmd.command === 'eval' ? EVAL_SETS[cmd.set] : undefined;
  if (cmd.command === 'eval' && evalSet) {
    try {
      const report = await evalSet.run({
        db: getServiceClient,
        options: cmd.options,
        cwd: userCwd(),
        log,
      });
      process.stdout.write(`\n${report}\n\n`);
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('eval failed', { set: cmd.set, errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'eval' && cmd.set === 'category-calibrate') {
    try {
      const { calibration, passes } = calibrateRules(await loadTagCategorised(getServiceClient()));
      process.stderr.write(
        `calibrated in ${passes + 1} passes: ${Object.keys(calibration).length} entries changed\n`,
      );
      process.stdout.write(formatCategoryCalibration(calibration));
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('eval failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'eval' && cmd.set === 'product_catalog') {
    try {
      const gold = parseProductGold(
        readFileSync(
          new URL('../../docs/catalog/gold/product_catalog.csv', import.meta.url),
          'utf8',
        ),
      );
      const results = await scorePairs(getServiceClient(), gold);
      const out = (['tune', 'test', 'all'] as const).map((s) =>
        formatPairReport(evaluatePairs(results, s)),
      );
      out.push(formatPairErrors(results, PRODUCT_AUTO_ACCEPT.catalog));
      process.stdout.write(`\n${out.join('\n\n')}\n\n`);
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('eval failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'eval' && cmd.set === 'receipt_lines') {
    try {
      const gold = parseReceiptGold(
        readFileSync(new URL('../../docs/catalog/gold/receipt_lines.csv', import.meta.url), 'utf8'),
      );
      const results = await scoreReceiptLines(getServiceClient(), gold);
      const out = [formatReceiptReport(evaluateReceipts(results)), formatReceiptLines(results)];
      process.stdout.write(`\n${out.join('\n\n')}\n\n`);
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('eval failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'eval' && cmd.set === 'category') {
    try {
      const gold = parseCategoryGold(
        readFileSync(new URL('../../docs/catalog/gold/category.csv', import.meta.url), 'utf8'),
      );
      const db = getServiceClient();
      const tagged = await loadTagCategorised(db);
      const counts = brandCounts(tagged);
      const brandIds = await loadGoldBrands(
        db,
        gold.map((g) => g.externalId),
      );
      const brandOf = (row: { externalId: string }) => {
        const id = brandIds.get(row.externalId);
        return id ? brandMajority(counts.get(id) ?? new Map()) : null;
      };
      const out = (['tune', 'test', 'all'] as const).map((s) =>
        formatGold(evaluateGold(gold, s, brandOf)),
      );
      out.push(formatAgreement(evaluateAgreement(tagged)));
      const b = brandAgreement(tagged, counts);
      out.push(
        `brand rule on tag-categorised products (leave one out): ${b.correct}/${b.fired} ` +
          `(${b.fired ? ((b.correct / b.fired) * 100).toFixed(1) : '-'}%)`,
      );
      process.stdout.write(`\n${out.join('\n\n')}\n\n`);
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('eval failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'eval') {
    try {
      const gold = parseBrandGold(
        readFileSync(new URL('../../docs/catalog/gold/brand_company.csv', import.meta.url), 'utf8'),
      );
      const predictions = await loadBrandPredictions(
        getServiceClient(),
        gold.map((r) => r.brandSlug),
      );
      const reports = (['tune', 'test', 'all'] as const).map((s) =>
        formatReport(evaluateBrands(gold, predictions, s)),
      );
      reports.push(formatCalibration(calibrate(gold, predictions)));
      process.stdout.write(`\n${reports.join('\n\n')}\n\n`);
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('eval failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'raw-cleanup') {
    try {
      const { plan, deleted, readBack } = await cleanupRaw(getServiceClient(), {
        dryRun: cmd.dryRun,
        log,
      });
      const sources = Object.entries(plan.bySource)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(
          ([key, s]) =>
            `  ${key.padEnd(17)} ${String(s.files).padStart(6)} files ${kb(s.bytes).padStart(11)}   delete ${String(s.deleteFiles).padStart(5)} ${kb(s.deleteBytes).padStart(11)}`,
        );
      const freed = plan.delete.reduce((n, d) => n + d.file.byteSize, 0);
      process.stdout.write(
        [
          '',
          `raw cleanup${cmd.dryRun ? ' (dry run)' : ''}: ${cmd.dryRun ? 'would delete' : 'deleted'} ${cmd.dryRun ? plan.delete.length : deleted} files, ${kb(freed)}`,
          ...sources,
          '',
          cmd.dryRun ? 'Would go:' : 'Went:',
          ...(plan.delete.length > 0 ? describePlan(plan) : ['  (nothing)']),
          '',
          'Protected:',
          ...plan.protectedRuns.map((r) => `  ${r.sourceKey.padEnd(17)} ${r.runId}  ${r.why}`),
          ...(readBack.length > 0
            ? [
                '',
                `Read back with readRaw: ${readBack.map((r) => `${r.sourceKey} ${r.rawObjectId}`).join(', ')}`,
              ]
            : []),
          '',
        ].join('\n'),
      );
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('raw cleanup failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'budget-check') {
    try {
      const report = await budgetCheck(getServiceClient(), {
        dryRun: cmd.dryRun,
        capUsd: parseMonthlyCapUsd(process.env),
        scale: cmd.scale ?? undefined,
        log,
      });
      process.stdout.write(['', ...describeBudget(report), ''].join('\n'));
      if (cmd.out) {
        await mkdir(dirname(cmd.out), { recursive: true });
        await writeFile(cmd.out, JSON.stringify(report.alarms, null, 2));
      }
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('budget check failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'budget-stale') {
    try {
      const report = await staleCheck(getServiceClient(), { scale: cmd.scale ?? undefined, log });
      process.stdout.write(['', ...describeStale(report), ''].join('\n'));
      if (cmd.out) {
        await mkdir(dirname(cmd.out), { recursive: true });
        await writeFile(cmd.out, JSON.stringify(report.alarms, null, 2));
      }
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('stale check failed', { errorType: c.type, err });
      return 1;
    }
  }

  if (cmd.command === 'rows-cleanup') {
    try {
      const results = await cleanupRows(getServiceClient(), { dryRun: cmd.dryRun, log });
      const total = results.reduce(
        (n, r) => n + (cmd.dryRun ? r.plan.delete.length : r.deleted),
        0,
      );
      process.stdout.write(
        [
          '',
          `rows cleanup${cmd.dryRun ? ' (dry run)' : ''}: ${cmd.dryRun ? 'would delete' : 'deleted'} ${total} rows`,
          ...describeRows(results, cmd.dryRun),
          '',
        ].join('\n'),
      );
      return 0;
    } catch (err) {
      const c = classifyError(err);
      log.error('rows cleanup failed', { errorType: c.type, err });
      return 1;
    }
  }

  const shutdown = createShutdownController({ log });
  if (cmd.command === 'chain') {
    try {
      const db = getServiceClient();
      const result = await runChain(chainJobs(cmd.name), async (name) => {
        const r = await jobCommand(
          { command: 'job', name, mode: 'full', sampleSize: null, options: {} },
          { db, signal: shutdown.signal, log },
        );
        log.info('pipeline chain step', {
          chain: cmd.name,
          job: name,
          runId: r.runId,
          runStatus: r.status,
          counts: r.counts,
        });
        process.stdout.write(
          `${name}: ${r.status} (${Object.entries(r.counts)
            .map(([k, v]) => `${k} ${v}`)
            .join(', ')})\n`,
        );
        return { status: r.status, runId: r.runId };
      });
      log.info('pipeline chain finished', {
        chain: cmd.name,
        ok: result.ok,
        ran: result.steps.length,
      });
      return EXIT_CODES[result.exitStatus];
    } catch (err) {
      const c = classifyError(err);
      log.error('pipeline chain failed', { chain: cmd.name, errorType: c.type, err });
      return 1;
    } finally {
      shutdown.dispose();
    }
  }
  if (cmd.command === 'job') {
    try {
      const { runId, status, counts, errorSummary } = await jobCommand(cmd, {
        signal: shutdown.signal,
        log,
      });
      log.info('pipeline job finished', {
        job: cmd.name,
        mode: cmd.mode,
        runId,
        runStatus: status,
        counts,
        errorSummary,
      });
      process.stdout.write(
        `\njob ${cmd.name} ${cmd.mode}${cmd.sampleSize ? ` (sample ${cmd.sampleSize})` : ''}: ${status}\n` +
          Object.entries(counts)
            .map(([k, v]) => `  ${k.padEnd(15)} ${v}`)
            .join('\n') +
          `\n  run ${runId}\n`,
      );
      return EXIT_CODES[status];
    } catch (err) {
      // Refused before a run row existed: unknown job, the job already running, bad options.
      const c = classifyError(err);
      log.error('pipeline job refused', { job: cmd.name, errorType: c.type, err });
      return 1;
    } finally {
      shutdown.dispose();
    }
  }
  try {
    const result = await runCommand(cmd, { signal: shutdown.signal, log });
    const { runId, status, counts, expectedTotal, errorSummary, mode } = result;
    log.info('pipeline run finished', {
      sourceKey: cmd.sourceKey,
      mode,
      runId,
      runStatus: status,
      counts,
      expectedTotal,
      errorSummary,
    });
    process.stdout.write(
      `\n${cmd.sourceKey} ${mode}${cmd.mode === 'auto' ? ' (auto)' : ''}${cmd.sampleSize ? ` (sample ${cmd.sampleSize})` : ''}: ${status}\n` +
        Object.entries(counts)
          .map(([k, v]) => `  ${k.padEnd(15)} ${v}`)
          .join('\n') +
        `\n  run ${runId}\n`,
    );
    return EXIT_CODES[status];
  } catch (err) {
    // Refused before a run row existed: unknown source, bad verdict, bad env or options.
    const c = classifyError(err);
    log.error('pipeline run refused', { sourceKey: cmd.sourceKey, errorType: c.type, err });
    return 1;
  } finally {
    shutdown.dispose();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
