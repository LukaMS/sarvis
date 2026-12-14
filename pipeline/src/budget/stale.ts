// Stale schedules (PLAN P6.11, D-155). Each row of the "Refresh intervals" table in PLAN Phase 6 is
// one typed row here: the newest *completed scheduled* run of a job must be younger than its limit,
// or the check opens one `Stale: <job>` issue. It catches one job that stopped starting (a cron
// edit, a failed `needs`, a disabled workflow), not Actions being off altogether: the admin Quality
// page's banner covers that, because it doesn't depend on Actions.
//
//   npm run pipeline -- budget stale [--out <alarms.json>] [--scale <n>]
//
// `--scale` multiplies every limit (0.01 makes today's runs stale) to test the issue path. A run a
// person started (dispatch, CLI) doesn't count: it proves the job works, not that the schedule does.
import type { ServiceClient } from '../db/client.ts';
import { DatabaseError } from '../errors.ts';
import { type Logger, logger as rootLogger } from '../log.ts';
import { BACKUP_BUCKET } from '../exports/backup.ts';
import type { Alarm } from './check.ts';

const DAY_MS = 86_400_000;

export interface StaleRow {
  /** The job name in `ingestion_runs.job`, or `budget-check` / `backup` for the two read elsewhere. */
  job: string;
  /** Shown in the issue: how the job is scheduled. */
  schedule: string;
  maxAgeDays: number;
  /**
   * The day the schedule went live. A job that has no scheduled run yet counts its age from here,
   * so switching a schedule on doesn't open an issue before its first run was due.
   */
  since: string;
  /** Where the newest run is read: the run table (default), the weekly snapshots or the backups. */
  from?: 'budget_snapshots' | 'backups';
}

const DERIVED = [
  'link-brands',
  'categorize-tags',
  'categorize-names',
  'brand-candidates',
  'apply-brand-links',
  'price-bounds',
];

/** PLAN Phase 6, "Refresh intervals" (D-155). Change a schedule's cron, change its row. */
export const STALE_ROWS: readonly StaleRow[] = [
  { job: 'off-import', schedule: 'daily', maxAgeDays: 2, since: '2026-11-01' },
  ...DERIVED.map((job) => ({
    job,
    schedule: 'after every OFF run',
    maxAgeDays: 2,
    since: '2026-12-15',
  })),
  { job: 'open-prices-import', schedule: 'Mondays', maxAgeDays: 15, since: '2026-12-14' },
  { job: 'statcan-reference-prices', schedule: 'Mondays', maxAgeDays: 15, since: '2026-12-14' },
  { job: 'wikipedia-summaries', schedule: 'Mondays', maxAgeDays: 15, since: '2026-12-14' },
  {
    job: 'wikidata-ownership',
    schedule: 'the 2nd of each month',
    maxAgeDays: 62,
    since: '2026-12-14',
  },
  { job: 'defunct-owners', schedule: 'the 2nd of each month', maxAgeDays: 62, since: '2026-12-14' },
  { job: 'sec-exhibit21', schedule: 'the 1st of each month', maxAgeDays: 62, since: '2026-12-14' },
  {
    job: 'corp-canada-identity',
    schedule: 'the 1st of each month',
    maxAgeDays: 62,
    since: '2026-12-14',
  },
  // The weekly Sunday jobs. The raw and row cleanups leave no record of their own; the budget check
  // runs after both in the same workflow, so its snapshot also says the Sunday run happened.
  {
    job: 'budget-check',
    schedule: 'Sundays',
    maxAgeDays: 15,
    since: '2026-12-14',
    from: 'budget_snapshots',
  },
  { job: 'backup', schedule: 'Sundays', maxAgeDays: 15, since: '2026-12-14', from: 'backups' },
];

export interface StaleReading {
  row: StaleRow;
  /** When the newest scheduled run finished, or null when there is none. */
  lastAt: Date | null;
  /** Days since `lastAt`, or since `row.since` when there is no run. */
  ageDays: number;
  limitDays: number;
  stale: boolean;
}

/** Pure: compare the newest scheduled run of each row with its limit. */
export function evaluateStale(
  rows: readonly StaleRow[],
  newest: ReadonlyMap<string, Date>,
  now: Date,
  scale = 1,
): StaleReading[] {
  return rows.map((row) => {
    const lastAt = newest.get(row.job) ?? null;
    const from = lastAt ?? new Date(`${row.since}T00:00:00Z`);
    const ageDays = Math.max(0, (now.getTime() - from.getTime()) / DAY_MS);
    const limitDays = row.maxAgeDays * scale;
    return { row, lastAt, ageDays, limitDays, stale: ageDays > limitDays };
  });
}

const fmtDays = (d: number): string => (d >= 10 ? d.toFixed(0) : d.toFixed(1));

export function staleAlarm(r: StaleReading): Alarm {
  const what = r.lastAt
    ? `the newest completed scheduled run finished ${fmtDays(r.ageDays)} days ago (${r.lastAt.toISOString().slice(0, 16)}Z)`
    : `it has had no completed scheduled run since the schedule went live on ${r.row.since} (${fmtDays(r.ageDays)} days)`;
  return {
    key: r.row.job,
    metric: 'database',
    level: 'warning',
    title: `Stale: ${r.row.job}`,
    body: `**Stale**: \`${r.row.job}\` is scheduled ${r.row.schedule} and should never be older than ${fmtDays(r.limitDays)} days, but ${what}.\n\nWhat to do: docs/RUNBOOK.md, "A job stopped running". Check the Actions tab for a disabled workflow, a skipped job or a failed run, then dispatch the job by hand.`,
  };
}

export async function newestScheduledRuns(
  db: ServiceClient,
  now: Date,
  rows: readonly StaleRow[] = STALE_ROWS,
): Promise<Map<string, Date>> {
  const newest = new Map<string, Date>();
  const widest = Math.max(...rows.map((r) => r.maxAgeDays)) + 30;
  const since = new Date(now.getTime() - widest * DAY_MS).toISOString();
  const runs = await db
    .from('ingestion_runs')
    .select('job, finished_at')
    .eq('triggered_by', 'schedule')
    .eq('status', 'completed')
    .gte('finished_at', since)
    .order('finished_at', { ascending: false })
    .limit(5000);
  if (runs.error)
    throw new DatabaseError(`Reading ingestion_runs failed: ${runs.error.message}`, runs.error);
  for (const r of runs.data as { job: string; finished_at: string | null }[]) {
    if (r.finished_at && !newest.has(r.job)) newest.set(r.job, new Date(r.finished_at));
  }

  if (rows.some((r) => r.from === 'budget_snapshots')) {
    const snap = await db
      .from('budget_snapshots')
      .select('taken_on')
      .order('taken_on', { ascending: false })
      .limit(1);
    if (snap.error)
      throw new DatabaseError(`Reading budget_snapshots failed: ${snap.error.message}`, snap.error);
    const day = (snap.data as { taken_on: string }[])[0]?.taken_on;
    if (day) newest.set('budget-check', new Date(`${day}T12:00:00Z`));
  }
  if (rows.some((r) => r.from === 'backups')) {
    const list = await db.storage.from(BACKUP_BUCKET).list('', { limit: 100 });
    if (list.error)
      throw new DatabaseError(
        `Listing the backups bucket failed: ${list.error.message}`,
        list.error,
      );
    const days = list.data.map((f) => f.name).filter((n) => /^\d{4}-\d{2}-\d{2}/.test(n));
    const day = days.sort().at(-1)?.slice(0, 10);
    if (day) newest.set('backup', new Date(`${day}T12:00:00Z`));
  }
  return newest;
}

export interface StaleReport {
  readings: StaleReading[];
  alarms: Alarm[];
}

export async function staleCheck(
  db: ServiceClient,
  options: { scale?: number; now?: Date; log?: Logger } = {},
): Promise<StaleReport> {
  const log = options.log ?? rootLogger;
  const now = options.now ?? new Date();
  const newest = await newestScheduledRuns(db, now);
  const readings = evaluateStale(STALE_ROWS, newest, now, options.scale ?? 1);
  const alarms = readings.filter((r) => r.stale).map(staleAlarm);
  log.info('stale check', { rows: readings.length, stale: alarms.map((a) => a.key) });
  return { readings, alarms };
}

export function describeStale(report: StaleReport): string[] {
  const lines = ['Newest completed scheduled run per job:'];
  for (const r of report.readings) {
    const seen = r.lastAt ? `${fmtDays(r.ageDays)} d ago` : `none (counted from ${r.row.since})`;
    lines.push(
      `  ${r.stale ? 'STALE' : 'ok   '} ${r.row.job}: ${seen}, limit ${fmtDays(r.limitDays)} d`,
    );
  }
  lines.push('', report.alarms.length === 0 ? 'Nothing stale.' : `${report.alarms.length} stale.`);
  return lines;
}
