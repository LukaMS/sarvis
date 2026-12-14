// Budget monitor (PLAN P6.10, D-155). `budget check` reads the sizes from one SQL function
// (public.budget_stats, service role only), compares them with the BUDGET §6 lines and writes one
// snapshot per metric, so next week's run can say how much a table grew. A crossed line is not a
// failure: the alarms go to a file, and the workflow opens or updates one `budget-alarm` issue per
// metric. Only a run that can't measure fails.
//
//   npm run pipeline -- budget check [--out <alarms.json>] [--dry-run] [--scale <n>]
//
// `--scale` multiplies every line (0.01 puts them near today's numbers) to test the alarm path; a
// scaled run never writes snapshots. Alarm text holds sizes and table names, never row data.
import type { ServiceClient } from '../db/client.ts';
import { DatabaseError } from '../errors.ts';
import { type Logger, logger as rootLogger } from '../log.ts';
import {
  LINES,
  type Level,
  type Metric,
  TABLE_GROWTH_ACTION,
  TABLE_GROWTH_BYTES,
  mb,
} from './lines.ts';

const DAY_MS = 86_400_000;
/** The growth baseline is the snapshot nearest 7 days old, no younger than 5 and no older than 10. */
export const BASELINE_MIN_DAYS = 5;
export const BASELINE_MAX_DAYS = 10;

export interface BudgetStats {
  database_bytes: number;
  catalog_bytes: number;
  tables: { name: string; bytes: number }[];
  buckets: { bucket: string; bytes: number; objects: number }[];
  ai_cost_usd_month: number;
}

export interface SnapshotRow {
  taken_on: string;
  metric: string;
  bytes: number;
}

export interface Alarm {
  /** One issue per key: `database`, `catalog`, `storage`, `openrouter`, `table-growth:<table>`. */
  key: string;
  metric: Metric;
  level: Level;
  title: string;
  body: string;
}

export interface BudgetReport {
  alarms: Alarm[];
  /** One line per measured metric, for the log. */
  readings: string[];
  /** The date of the snapshot the growth line used, or null when there was none. */
  baselineOn: string | null;
  skipped: string[];
}

export function parseStats(raw: unknown): BudgetStats {
  const o = raw as Partial<BudgetStats> | null;
  if (
    !o ||
    typeof o.database_bytes !== 'number' ||
    typeof o.catalog_bytes !== 'number' ||
    !Array.isArray(o.tables) ||
    !Array.isArray(o.buckets)
  ) {
    throw new DatabaseError('budget_stats returned an unexpected shape');
  }
  return {
    database_bytes: o.database_bytes,
    catalog_bytes: o.catalog_bytes,
    tables: o.tables,
    buckets: o.buckets,
    ai_cost_usd_month: Number(o.ai_cost_usd_month ?? 0),
  };
}

export function storageBytes(stats: BudgetStats): number {
  return stats.buckets.reduce((n, b) => n + b.bytes, 0);
}

/** The snapshot day nearest 7 days before `today`, if one lies 5 to 10 days back. */
export function pickBaselineDate(days: readonly string[], today: Date): string | null {
  const todayMs = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  let best: { day: string; off: number } | null = null;
  for (const day of new Set(days)) {
    const age = Math.round((todayMs - Date.parse(`${day}T00:00:00Z`)) / DAY_MS);
    if (age < BASELINE_MIN_DAYS || age > BASELINE_MAX_DAYS) continue;
    const off = Math.abs(age - 7);
    if (!best || off < best.off || (off === best.off && day > best.day)) best = { day, off };
  }
  return best?.day ?? null;
}

function alarmOf(key: string, metric: Metric, level: Level, what: string, action: string): Alarm {
  return {
    key,
    metric,
    level,
    title: `Budget alarm: ${key}`,
    body: `**${level}**: ${what}\n\nWhat to do: ${action}`,
  };
}

/**
 * Compares the numbers with the lines. `cap` is the OpenRouter monthly cap in dollars (null while
 * none is set: the measure is skipped). `baseline` maps `table:<name>` to last week's bytes.
 */
export function evaluate(
  stats: BudgetStats,
  options: { baseline: ReadonlyMap<string, number> | null; capUsd: number | null; scale?: number },
): BudgetReport {
  const scale = options.scale ?? 1;
  const alarms: Alarm[] = [];
  const readings: string[] = [];
  const skipped: string[] = [];

  const measured: Record<'database' | 'catalog' | 'storage', number> = {
    database: stats.database_bytes,
    catalog: stats.catalog_bytes,
    storage: storageBytes(stats),
  };
  for (const metric of ['database', 'catalog', 'storage'] as const) {
    const value = measured[metric];
    readings.push(`${metric}: ${mb(value)}`);
    // The highest line crossed wins.
    const crossed = LINES.filter((l) => l.metric === metric && value >= l.limit * scale).at(-1);
    if (crossed) {
      alarms.push(
        alarmOf(
          metric,
          metric,
          crossed.level,
          `${metric} is ${mb(value)}, over the ${mb(crossed.limit * scale)} ${crossed.level} line.`,
          crossed.action,
        ),
      );
    }
  }

  if (options.capUsd === null) {
    skipped.push('openrouter: no monthly cap configured (OPENROUTER_MONTHLY_CAP_USD), skipped');
  } else {
    const spent = stats.ai_cost_usd_month;
    const share = spent / options.capUsd;
    readings.push(
      `openrouter: $${spent.toFixed(2)} of $${options.capUsd.toFixed(2)} this month (${(share * 100).toFixed(1)}%)`,
    );
    const crossed = LINES.filter((l) => l.metric === 'openrouter' && share >= l.limit * scale).at(
      -1,
    );
    if (crossed) {
      alarms.push(
        alarmOf(
          'openrouter',
          'openrouter',
          crossed.level,
          `OpenRouter spend is $${spent.toFixed(2)} of the $${options.capUsd.toFixed(2)} monthly cap (${(share * 100).toFixed(1)}%), over the ${(crossed.limit * scale * 100).toFixed(0)}% ${crossed.level} line.`,
          crossed.action,
        ),
      );
    }
  }

  if (options.baseline === null) {
    skipped.push('table growth: no snapshot 5 to 10 days old yet, skipped');
  } else {
    for (const t of stats.tables) {
      const before = options.baseline.get(`table:${t.name}`);
      if (before === undefined) continue;
      const grew = t.bytes - before;
      if (grew >= TABLE_GROWTH_BYTES * scale) {
        alarms.push(
          alarmOf(
            `table-growth:${t.name}`,
            'table-growth',
            'warning',
            `${t.name} grew ${mb(grew)} in about a week (${mb(before)} to ${mb(t.bytes)}), over the ${mb(TABLE_GROWTH_BYTES * scale)} line.`,
            TABLE_GROWTH_ACTION,
          ),
        );
      }
    }
  }
  return { alarms, readings, baselineOn: null, skipped };
}

/** The snapshot rows for today: three totals and every table. */
export function snapshotRows(stats: BudgetStats, takenOn: string): SnapshotRow[] {
  return [
    { taken_on: takenOn, metric: 'database_bytes', bytes: stats.database_bytes },
    { taken_on: takenOn, metric: 'catalog_bytes', bytes: stats.catalog_bytes },
    { taken_on: takenOn, metric: 'storage_bytes', bytes: storageBytes(stats) },
    ...stats.tables.map((t) => ({ taken_on: takenOn, metric: `table:${t.name}`, bytes: t.bytes })),
  ];
}

export interface BudgetCheckOptions {
  /** Don't write today's snapshots. */
  dryRun: boolean;
  capUsd: number | null;
  scale?: number;
  now?: Date;
  log?: Logger;
}

export async function budgetCheck(
  db: ServiceClient,
  options: BudgetCheckOptions,
): Promise<BudgetReport> {
  const log = options.log ?? rootLogger;
  const now = options.now ?? new Date();
  const today = now.toISOString().slice(0, 10);

  const statsRes = await db.rpc('budget_stats');
  if (statsRes.error)
    throw new DatabaseError(`budget_stats failed: ${statsRes.error.message}`, statsRes.error);
  const stats = parseStats(statsRes.data);

  const since = new Date(now.getTime() - (BASELINE_MAX_DAYS + 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const snaps = await db
    .from('budget_snapshots')
    .select('taken_on, metric, bytes')
    .gte('taken_on', since)
    .lt('taken_on', today)
    .limit(5000);
  if (snaps.error)
    throw new DatabaseError(`Reading budget_snapshots failed: ${snaps.error.message}`, snaps.error);
  const rows = snaps.data as SnapshotRow[];
  const baselineOn = pickBaselineDate(
    rows.map((r) => r.taken_on),
    now,
  );
  const baseline = baselineOn
    ? new Map(rows.filter((r) => r.taken_on === baselineOn).map((r) => [r.metric, r.bytes]))
    : null;

  const report = evaluate(stats, { baseline, capUsd: options.capUsd, scale: options.scale });
  report.baselineOn = baselineOn;

  const scaled = options.scale !== undefined && options.scale !== 1;
  if (!options.dryRun && !scaled) {
    const write = await db
      .from('budget_snapshots')
      .upsert(snapshotRows(stats, today), { onConflict: 'taken_on,metric' });
    if (write.error)
      throw new DatabaseError(
        `Writing budget_snapshots failed: ${write.error.message}`,
        write.error,
      );
  }
  log.info('budget check', {
    alarms: report.alarms.map((a) => `${a.key}:${a.level}`),
    baselineOn,
    snapshots: options.dryRun || scaled ? 'not written' : 'written',
  });
  return report;
}

/** The text the CLI prints. */
export function describeBudget(report: BudgetReport): string[] {
  const lines = ['Measured:', ...report.readings.map((r) => `  ${r}`)];
  for (const s of report.skipped) lines.push(`  (${s})`);
  lines.push('', report.alarms.length === 0 ? 'No line crossed.' : 'Lines crossed:');
  for (const a of report.alarms)
    lines.push(`  [${a.level}] ${a.key}: ${a.body.split('\n')[0]?.replace(/^\*\*\w+\*\*: /, '')}`);
  return lines;
}
