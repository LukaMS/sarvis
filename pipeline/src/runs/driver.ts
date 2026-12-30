// The generic run lifecycle every source plugs into (adapted from legacy worker/job-runner.ts and
// commands/shared.ts). One call = one `ingestion_runs` row:
//
//   check source → sweep the source's stale runs → create run (refused if one is running) → verifyContext → plan
//   → per step: fetch → store raw → parse → validate → safeguards → upsert
//   → run-level safeguards → expected total → final status → conservative deactivation
//
// Upserts and raw writes are injected, so a dry run skips both and tests use memory (D-045).
import {
  type RecordKind,
  type RecordOf,
  type RunCounts,
  type RunMode,
  type RunStatus,
  type RunTrigger,
  type SafeguardThresholds,
  type ValidateOptions,
  DEFAULT_SAFEGUARDS,
  computeQuality,
  emptyRunCounts,
  evaluateBatch,
  isDryRun,
  qualityOf,
  validateBatch,
} from '@sarvis/core';

import type { ServiceClient } from '../db/client.ts';
import {
  CancelledError,
  ConfigurationError,
  DatabaseError,
  SourceBlockedError,
  classifyError,
} from '../errors.ts';
import { type HttpClient, createHttpClient } from '../http/client.ts';
import { jitteredDelayMs, sleep } from '../http/retry.ts';
import { userAgent } from '../index.ts';
import type { Logger } from '../log.ts';
import { type RawInput, envelopeOf, storeRaw } from '../raw/store.ts';
import type {
  FetchResult,
  ParseResult,
  RawPayload,
  RecordBatch,
  Source,
  SourceEvent,
  SourceRow,
  SourceRunContext,
} from '../sources/source.ts';
import { type UpsertCounts, addCounts, computeFinalStatus } from './progress.ts';
import { SourceRefusedError, checkSource, finishRun, startRun } from './start.ts';
import type { RunStore } from './store.ts';

export { DEFAULT_RUN_TIMEOUT_MS, MAX_RUN_EVENTS, SourceRefusedError } from './start.ts';

/** At most this many `validation_failures` rows per run; `counts.invalid` holds the full number. */
export const MAX_VALIDATION_FAILURES = 50;
/** Pause between fetches, on top of the HTTP client's per-host limit, jittered up to 1.5×. */
export const DEFAULT_POLITENESS_DELAY_MS = 500;

/** Stores one raw response for the run. The default writes to Storage with storeRaw(). */
export interface RawWriter {
  store(
    seq: number,
    input: RawInput,
    onRetry?: (info: { path: string; attempt: number; delayMs: number; error: string }) => void,
  ): Promise<{ id: string }>;
}

/** The default raw writer factory: gzip to the raw bucket plus a raw_objects row (P2.14). */
export function storageRawWriter(db: ServiceClient): RunDeps<RecordKind>['raw'] {
  return ({ runId, source, mode }) => ({
    store: (seq, input, onRetry) =>
      storeRaw(
        { db, sourceId: source.id, sourceKey: source.key, runId, delta: mode === 'delta', onRetry },
        seq,
        input,
      ),
  });
}

export interface WriteContext {
  /** Null for a write outside an ingestion run: the on-scan OFF lookup (P4B.6, D-121). */
  runId: string | null;
  source: SourceRow;
  rawObjectId: string | null;
}

/** A valid record the writer couldn't store (an unknown reference, or a row the DB refused). */
export interface RejectedRecord {
  key: string;
  message: string;
  /** A machine-readable cause a source can list in `expectedRejections` (e.g. `unmatched_product`). */
  reason?: string;
}

/** The domain writes for one record kind (src/db/writers). */
export interface RecordWriter<K extends RecordKind> {
  upsert(
    records: RecordOf<K>[],
    ctx: WriteContext,
  ): Promise<UpsertCounts & { rejected?: RejectedRecord[]; events?: SourceEvent[] }>;
  /**
   * Marks the source's rows that this run did not see as inactive. Only called after a clean,
   * full, uncancelled run of a source that supports it. Returns how many rows changed.
   */
  deactivateUnseen?(ctx: {
    runId: string;
    source: SourceRow;
    runStartedAt: string;
    /**
     * The `external_id` of every record of the source's kind this run fetched, valid or not, so
     * a record that failed validation still counts as seen.
     */
    seen: ReadonlySet<string>;
    /** The newest change in the run's dump (`DumpInfo.snapshotAt`), if the source gave one. */
    snapshotAt?: string | null;
  }): Promise<number>;
}

/**
 * Price bounds for price observations (P4.22). `load` runs once per batch, before validation, so
 * `boundsFor` (synchronous, as validateBatch needs) has the products of the batch's records.
 */
export interface PriceBoundsSource {
  load(records: readonly unknown[]): Promise<void>;
  boundsFor: NonNullable<ValidateOptions['priceBounds']>;
}

export interface RunDeps<K extends RecordKind> {
  store: RunStore;
  /** Creates the raw writer once the run exists. Not called in a dry run. */
  raw: (ctx: { runId: string; source: SourceRow; mode: RunMode }) => RawWriter;
  writer: RecordWriter<K>;
  /** Writers for steps whose parse names another record kind (ParseResult.kind). */
  writerFor?: (kind: RecordKind) => RecordWriter<RecordKind>;
  /** Bounds for `price_observation` batches; none means only the hard price limits apply. */
  priceBounds?: PriceBoundsSource;
  /** Defaults to a polite client limited by the source row's rate. */
  http?: HttpClient;
  /**
   * `PIPELINE_CONTACT_EMAIL`. Required by a source with `contact: 'email'`, which is refused
   * without it; other sources never send it.
   */
  contactEmail?: string | null;
  log?: Logger;
  now?: () => Date;
}

export interface RunOptions {
  mode: RunMode;
  /** Required for `sample`, optional for `dry_run`, not allowed for `full` and `delta`. */
  sampleSize?: number | null;
  trigger: RunTrigger;
  gitSha?: string | null;
  actionsRunUrl?: string | null;
  signal?: AbortSignal;
  runTimeoutMs?: number;
  /** Overrides the source's and the default delay (tests use 0). */
  politenessDelayMs?: number;
  safeguards?: SafeguardThresholds;
}

export interface RunResult {
  runId: string;
  status: Exclude<RunStatus, 'running'>;
  counts: RunCounts;
  expectedTotal: number | null;
  errorSummary: string | null;
  /** Rows marked inactive, or null when deactivation didn't run. */
  deactivated: number | null;
  sweptStaleRuns: number;
}

function checkOptions(source: Source, opts: RunOptions): number | null {
  const sampleSize = opts.sampleSize ?? null;
  if (sampleSize !== null && (!Number.isInteger(sampleSize) || sampleSize < 1)) {
    throw new ConfigurationError(`Sample size must be a positive integer, got ${sampleSize}.`);
  }
  if (opts.mode === 'sample' && sampleSize === null) {
    throw new ConfigurationError('A sample run needs a sample size.');
  }
  if ((opts.mode === 'full' || opts.mode === 'delta') && sampleSize !== null) {
    throw new ConfigurationError(`A ${opts.mode} run can't have a sample size; use mode sample.`);
  }
  if (opts.mode === 'delta' && !source.capabilities.supportsDelta) {
    throw new ConfigurationError(`Source ${source.key} does not support delta runs.`);
  }
  return sampleSize;
}

/** The contact email the source's User-Agent carries, or null for the repo URL only. */
function contactFor(source: Source, contactEmail: string | null | undefined): string | null {
  const contact = source.capabilities.contact;
  if (contact !== 'email' && contact !== 'email_only') return null;
  if (!contactEmail) {
    throw new SourceRefusedError(
      `Source ${source.key} asks for a contact email. Set PIPELINE_CONTACT_EMAIL in the repo-root .env.`,
    );
  }
  return contactEmail;
}

/** Errors that end the whole run rather than one step. */
export function isFatal(err: unknown): boolean {
  return (
    err instanceof CancelledError ||
    err instanceof SourceBlockedError ||
    err instanceof DatabaseError ||
    err instanceof ConfigurationError ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

/** See the not-written rule in runSource (D-151). */
const MIN_TOLERATED_NOT_WRITTEN = 10;

export async function runSource<K extends RecordKind>(
  source: Source<K>,
  opts: RunOptions,
  deps: RunDeps<K>,
): Promise<RunResult> {
  const now = deps.now ?? (() => new Date());
  const { store } = deps;
  const sampleSize = checkOptions(source, opts);
  const contactEmail = contactFor(source, deps.contactEmail);
  const row = checkSource(source.key, await store.loadSource(source.key));
  await source.validateConfiguration?.();

  const signal = opts.signal ?? new AbortController().signal;
  const dryRun = isDryRun(opts.mode);
  const {
    runId,
    sweptStaleRuns,
    startedAt: started,
    log,
    event,
    eventsDropped,
  } = await startRun(
    store,
    row,
    {
      job: source.job,
      job_version: source.version,
      mode: opts.mode,
      sample_size: sampleSize,
      triggered_by: opts.trigger,
      git_sha: opts.gitSha ?? null,
      actions_run_url: opts.actionsRunUrl ?? null,
    },
    { now, runTimeoutMs: opts.runTimeoutMs, log: deps.log },
  );

  const ctx: SourceRunContext = {
    runId,
    source: row,
    mode: opts.mode,
    sampleSize,
    http:
      deps.http ??
      createHttpClient({
        sourceRateLimitPerSec: Number(row.rate_limit_per_sec),
        userAgent: userAgent(undefined, contactEmail, source.capabilities.contact !== 'email_only'),
        robotsExempt: source.robotsExemptions?.map((e) => e.prefix),
        timeoutMs: source.timeoutMs,
        connectTimeoutMs: source.connectTimeoutMs,
        maxRetryAfterMs: source.throttle?.maxRetryAfterMs,
        missingRetryAfterMs: source.throttle?.missingRetryAfterMs,
        signal,
        log,
      }),
    signal,
    log,
    storedRequestUrls: (urls) => store.storedRequestUrls(row.id, source.job, opts.mode, urls),
  };
  const thresholds = opts.safeguards ?? DEFAULT_SAFEGUARDS;
  const delayMs = opts.politenessDelayMs ?? source.politenessDelayMs ?? DEFAULT_POLITENESS_DELAY_MS;

  let counts = emptyRunCounts();
  let duplicates = 0;
  // Records a writer turned away for a reason the source expects, by reason.
  const skipped: Record<string, number> = {};
  const expectedReasons = new Set(source.expectedRejections ?? []);
  let expectedTotal: number | null = null;
  let failuresStored = 0;
  let cancelled = false;
  let failed = false;
  const deactivates =
    opts.mode === 'full' &&
    source.capabilities.supportsDeactivation &&
    deps.writer.deactivateUnseen !== undefined;
  const seen = new Set<string>();
  let snapshotAt: string | null = null;
  let hadErrors = false;
  let notWritten = 0;
  let errorSummary: string | null = null;
  let deactivated: number | null = null;

  const stepError = async (err: unknown, phase: string, details: Record<string, unknown>) => {
    if (isFatal(err) || signal.aborted) throw err;
    hadErrors = true;
    const c = classifyError(err);
    await event('error', `${phase}_failed`, c.message, { ...details, errorType: c.type });
  };

  try {
    if (source.verifyContext) {
      await source.verifyContext(ctx);
      await event('info', 'context_verified', 'Source context verified.');
    }

    const queue: unknown[] = [...(await source.plan(ctx))];
    const raw = dryRun ? null : deps.raw({ runId, source: row, mode: opts.mode });
    const validateOptions = source.validateOptions?.() ?? {};
    let seq = 0;

    // A source that samples itself stops on its own; otherwise the cap counts records.
    const cap = source.capabilities.samplesItself ? null : sampleSize;
    while (queue.length > 0) {
      if (signal.aborted) throw new CancelledError();
      if (cap !== null && counts.fetched >= cap) break;
      if (seq > 0 && delayMs > 0) await sleep(jitteredDelayMs(delayMs, delayMs * 1.5), signal);
      const step = queue.shift();
      seq++;

      let fetched: FetchResult<unknown>;
      try {
        fetched = await source.fetch(step, ctx);
      } catch (err) {
        await stepError(err, 'fetch', { seq });
        // A chained source would otherwise lose every step that only this one led to.
        queue.push(...(source.recover?.(step, ctx) ?? []));
        continue;
      }
      queue.push(...(fetched.next ?? []));
      if (fetched.dump) {
        if (fetched.dump.snapshotAt !== undefined) snapshotAt = fetched.dump.snapshotAt;
        await store.updateRun(runId, {
          dump_url: fetched.dump.url,
          dump_sha256: fetched.dump.sha256 ?? null,
          dump_fetched_at: fetched.dump.fetchedAt,
        });
      }
      for (const e of fetched.events ?? []) {
        await event(e.severity, e.eventType, e.message, { seq, ...e.details });
      }

      const envelope = envelopeOf(fetched.response);
      const retries: { path: string; attempt: number; delayMs: number; error: string }[] = [];
      let rawObjectId: string | null = null;
      try {
        rawObjectId =
          raw && !fetched.skipRaw
            ? (await raw.store(seq, fetched.response, (info) => retries.push(info))).id
            : null;
      } finally {
        for (const r of retries) {
          await event('warn', 'raw_store_retry', `Raw upload retry ${r.attempt}: ${r.error}`, {
            seq,
            ...r,
          });
        }
      }
      const payload: RawPayload = {
        rawObjectId,
        body: envelope.body,
        contentType: envelope.content_type,
        requestUrl: envelope.request_url,
        httpStatus: envelope.http_status,
        headers: envelope.headers,
        fetchedAt: envelope.fetched_at,
      };

      let parsed: ParseResult;
      try {
        parsed = source.parse(payload);
      } catch (err) {
        await stepError(err, 'parse', { seq, rawObjectId });
        continue;
      }
      if (parsed.expectedTotal != null) expectedTotal = parsed.expectedTotal;

      const groups: RecordBatch[] = [
        ...(parsed.records.length > 0 || !parsed.batches
          ? [{ kind: source.recordKind, records: parsed.records }]
          : []),
        ...(parsed.batches ?? []),
      ];
      for (const group of groups) {
        const { kind } = group;
        if (cap !== null && counts.fetched >= cap) break;
        const records = cap === null ? group.records : group.records.slice(0, cap - counts.fetched);
        if (deactivates && kind === source.recordKind) {
          for (const r of records) {
            const id = (r as { external_id?: unknown } | null)?.external_id;
            if (typeof id === 'string') seen.add(id);
          }
        }
        let options = validateOptions;
        if (kind === 'price_observation' && deps.priceBounds && !options.priceBounds) {
          await deps.priceBounds.load(records);
          options = { ...options, priceBounds: deps.priceBounds.boundsFor };
        }
        const batch = validateBatch(kind, records, options);
        counts = addCounts(counts, {
          fetched: records.length,
          valid: batch.stats.valid,
          invalid: batch.stats.invalid,
        });
        duplicates += batch.stats.byRule.duplicate;

        const room = MAX_VALIDATION_FAILURES - failuresStored;
        if (room > 0 && batch.failures.length > 0) {
          const rows = batch.failures.slice(0, room).map((f) => ({
            run_id: runId,
            raw_object_id: rawObjectId,
            record_key: f.record_key,
            rule: f.rule,
            message: f.message,
            payload: f.payload,
          }));
          await store.addValidationFailures(rows);
          failuresStored += rows.length;
        }

        const verdict = evaluateBatch(
          { fetched: records.length, quality: qualityOf(batch.stats), previousCount: null },
          thresholds,
        );
        for (const w of verdict.warnings)
          await event('warn', 'safeguard_warning', w, { seq, kind });
        if (verdict.fail) {
          // A suspect batch isn't written, and the run can't end clean.
          hadErrors = true;
          await event('error', 'safeguard_failed', verdict.reason ?? 'Batch failed safeguards.', {
            seq,
            kind,
            rawObjectId,
          });
        } else if (!dryRun && batch.valid.length > 0) {
          const writer =
            kind === source.recordKind
              ? (deps.writer as RecordWriter<RecordKind>)
              : deps.writerFor?.(kind);
          if (!writer) throw new ConfigurationError(`No writer for ${kind} records.`);
          const written = await writer.upsert(batch.valid, { runId, source: row, rawObjectId });
          counts = addCounts(counts, written);
          for (const e of written.events ?? []) {
            await event(e.severity, e.eventType, e.message, {
              seq,
              kind,
              rawObjectId,
              ...e.details,
            });
          }
          const all = written.rejected ?? [];
          const rejected = all.filter((r) => !r.reason || !expectedReasons.has(r.reason));
          const expected = new Map<string, RejectedRecord[]>();
          for (const r of all) {
            if (!r.reason || !expectedReasons.has(r.reason)) continue;
            expected.set(r.reason, [...(expected.get(r.reason) ?? []), r]);
          }
          for (const [reason, list] of expected) {
            skipped[reason] = (skipped[reason] ?? 0) + list.length;
            await event('info', reason, `${list.length} records skipped: ${reason}.`, {
              seq,
              kind,
              rawObjectId,
              count: list.length,
              examples: list.slice(0, 5),
            });
          }
          if (rejected.length > 0) {
            // Valid but unwritten: the first few say why. Whether the run ends clean is decided
            // once the whole run is counted (a few turned away every day must not fail it).
            notWritten += rejected.length;
            await event(
              'warn',
              'records_not_written',
              `${rejected.length} valid records were not written.`,
              {
                seq,
                kind,
                rawObjectId,
                examples: rejected.slice(0, 5),
              },
            );
          }
        }
      }
      await store.updateRun(runId, { counts, expected_total: expectedTotal });
    }

    // D-151: a handful of valid records the writer turns away is normal for a big source (one
    // record can be rejected every day); a run is clean enough with up to 0.1% of its valid
    // records (at least 10) unwritten. More than that means something is wrong.
    if (notWritten > 0) {
      const allowed = Math.max(MIN_TOLERATED_NOT_WRITTEN, Math.floor(counts.valid * 0.001));
      if (notWritten > allowed) {
        hadErrors = true;
        errorSummary ??= `${notWritten} valid records were not written (more than ${allowed}).`;
      } else {
        await event(
          'warn',
          'records_not_written_tolerated',
          `${notWritten} valid records were not written; within the ${allowed} a run may leave.`,
          { notWritten, allowed },
        );
      }
    }

    // Whole-run safeguards: mostly invalid, or a full run that fell to 0 from a previous count.
    const fullRun = opts.mode === 'full';
    // A changes-only source returns 0 records when nothing changed, so 0 isn't a failure there.
    const previousCount =
      fullRun && !source.capabilities.changesOnly
        ? await store.previousFullCount(row.id, source.job)
        : null;
    const verdict = evaluateBatch(
      {
        fetched: counts.fetched,
        quality: computeQuality({
          valid: counts.valid,
          failedCount: counts.invalid,
          duplicates,
        }),
        previousCount,
      },
      thresholds,
    );
    for (const w of verdict.warnings) await event('warn', 'safeguard_warning', w);
    if (verdict.fail) {
      failed = true;
      errorSummary = verdict.reason ?? 'Run failed safeguards.';
      await event('error', 'run_safeguard_failed', errorSummary);
    }

    // Capped pagination shows up as fewer records than the source said it had.
    if (sampleSize === null && expectedTotal !== null && expectedTotal !== counts.fetched) {
      hadErrors = true;
      errorSummary ??= `Expected ${expectedTotal} records, fetched ${counts.fetched}.`;
      await event('warn', 'expected_total_mismatch', errorSummary, {
        expectedTotal,
        fetched: counts.fetched,
      });
    }
  } catch (err) {
    if (err instanceof CancelledError || signal.aborted) {
      cancelled = true;
      await event('warn', 'cancelled', 'Run cancelled.');
    } else {
      failed = true;
      const c = classifyError(err);
      errorSummary = c.message;
      await event('error', 'run_failed', c.message, { errorType: c.type, alert: c.alert });
    }
  } finally {
    await source.dispose?.();
  }

  let status = computeFinalStatus({ cancelled, failed, hadErrors });

  // Conservative deactivation (legacy lesson): only a clean, full, uncancelled, written run may
  // mark rows it didn't see as gone. A sample, a dry run or any error leaves them alone.
  if (status === 'completed' && deactivates && deps.writer.deactivateUnseen) {
    try {
      deactivated = await deps.writer.deactivateUnseen({
        runId,
        source: row,
        runStartedAt: started.toISOString(),
        seen,
        snapshotAt,
      });
    } catch (err) {
      status = 'completed_with_errors';
      errorSummary = `Deactivation failed: ${classifyError(err).message}`;
      await event('error', 'deactivation_failed', errorSummary);
    }
  }

  await finishRun(
    store,
    runId,
    {
      status,
      finished_at: now().toISOString(),
      counts,
      expected_total: expectedTotal,
      error_summary: errorSummary,
    },
    log,
  );
  await event(
    status === 'completed' ? 'info' : status === 'failed' ? 'error' : 'warn',
    'run_finished',
    `Run ${status}.`,
    {
      counts,
      expectedTotal,
      deactivated,
      eventsDropped: eventsDropped(),
      validationFailuresStored: failuresStored,
      ...(Object.keys(skipped).length > 0 ? { skipped } : {}),
    },
    true,
  );
  return { runId, status, counts, expectedTotal, errorSummary, deactivated, sweptStaleRuns };
}
