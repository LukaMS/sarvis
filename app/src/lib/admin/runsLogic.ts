// Pure helpers for the admin runs pages (P5.8): the shape of an `ingestion_runs` row and its
// children, duration and counts text, validation failures grouped by rule, the raw-file state.
// No Supabase import, so it's unit-tested without a client.
import type { AdminTone } from '../../theme/admin';

export const RUNS_PAGE_SIZE = 25;
/**
 * Events and validation failures are deleted 30 days after they were written (`rows cleanup`,
 * P6.9; the pipeline's RUN_DETAIL_DAYS). The run row and its counts stay.
 */
export const RUN_DETAIL_DAYS = 30;
export const RUN_STATUSES = [
  'running',
  'completed',
  'completed_with_errors',
  'failed',
  'cancelled',
] as const;

export interface RunRow {
  id: string;
  sourceKey: string;
  sourceName: string;
  job: string;
  jobVersion: string;
  mode: string;
  sampleSize: number | null;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  triggeredBy: string;
  gitSha: string | null;
  actionsRunUrl: string | null;
  counts: Record<string, number>;
  expectedTotal: number | null;
  dumpUrl: string | null;
  errorSummary: string | null;
}

export interface RunEvent {
  id: number;
  at: string;
  severity: string;
  eventType: string;
  message: string;
  details: unknown;
}

export interface RunFailure {
  id: number;
  rule: string;
  recordKey: string | null;
  message: string;
  payload: unknown;
}

export interface RawFile {
  id: string;
  storagePath: string;
  byteSize: number;
  contentType: string;
  requestUrl: string | null;
  httpStatus: number | null;
  fetchedAt: string;
  expiresAt: string | null;
  deletedAt: string | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

export function parseRun(row: unknown): RunRow {
  const r = obj(row);
  const src = obj(r.sources);
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(r.counts))) {
    if (typeof v === 'number' && Number.isFinite(v)) counts[k] = v;
  }
  return {
    id: str(r.id) ?? '',
    sourceKey: str(src.key) ?? '',
    sourceName: str(src.name) ?? str(src.key) ?? '',
    job: str(r.job) ?? '',
    jobVersion: str(r.job_version) ?? '',
    mode: str(r.mode) ?? '',
    sampleSize: numOrNull(r.sample_size),
    status: str(r.status) ?? '',
    startedAt: str(r.started_at) ?? '',
    finishedAt: str(r.finished_at),
    triggeredBy: str(r.triggered_by) ?? '',
    gitSha: str(r.git_sha),
    actionsRunUrl: str(r.actions_run_url),
    counts,
    expectedTotal: numOrNull(r.expected_total),
    dumpUrl: str(r.dump_url),
    errorSummary: str(r.error_summary),
  };
}

export function parseEvent(row: unknown): RunEvent {
  const r = obj(row);
  return {
    id: numOrNull(r.id) ?? 0,
    at: str(r.at) ?? '',
    severity: str(r.severity) ?? 'info',
    eventType: str(r.event_type) ?? '',
    message: str(r.message) ?? '',
    details: r.details ?? null,
  };
}

export function parseFailure(row: unknown): RunFailure {
  const r = obj(row);
  return {
    id: numOrNull(r.id) ?? 0,
    rule: str(r.rule) ?? '',
    recordKey: str(r.record_key),
    message: str(r.message) ?? '',
    payload: r.payload ?? null,
  };
}

export function parseRawFile(row: unknown): RawFile {
  const r = obj(row);
  return {
    id: str(r.id) ?? '',
    storagePath: str(r.storage_path) ?? '',
    byteSize: numOrNull(r.byte_size) ?? 0,
    contentType: str(r.content_type) ?? '',
    requestUrl: str(r.request_url),
    httpStatus: numOrNull(r.http_status),
    fetchedAt: str(r.fetched_at) ?? '',
    expiresAt: str(r.expires_at),
    deletedAt: str(r.deleted_at),
  };
}

export function statusTone(status: string): AdminTone {
  switch (status) {
    case 'completed':
      return 'accent';
    case 'completed_with_errors':
      return 'warning';
    case 'failed':
      return 'danger';
    case 'running':
      return 'info';
    default:
      return 'neutral';
  }
}

/** "2 min 5 s", "45 s", "1 h 3 min"; a run still going says so. */
export function formatDuration(startedAt: string, finishedAt: string | null): string {
  if (!finishedAt) return 'running';
  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '–';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** The mode with its sample size: "sample 20". */
export function modeLabel(run: Pick<RunRow, 'mode' | 'sampleSize'>): string {
  return run.mode === 'sample' && run.sampleSize ? `sample ${run.sampleSize}` : run.mode;
}

const COUNT_ORDER = [
  'fetched',
  'valid',
  'invalid',
  'inserted',
  'updated',
  'unchanged',
  'skipped_locked',
];

/** The counts in a fixed order (known keys first, then any others), as label/value pairs. */
export function countEntries(counts: Record<string, number>): { key: string; value: number }[] {
  const keys = Object.keys(counts);
  const known = COUNT_ORDER.filter((k) => keys.includes(k));
  const rest = keys.filter((k) => !COUNT_ORDER.includes(k)).sort();
  return [...known, ...rest].map((key) => ({ key, value: counts[key] as number }));
}

/** "1,234 fetched · 3 invalid", for the list; only the figures that matter at a glance. */
export function countsSummary(counts: Record<string, number>): string {
  const parts: string[] = [];
  const f = counts.fetched;
  if (f !== undefined) parts.push(`${f.toLocaleString('en-CA')} fetched`);
  const w = (counts.inserted ?? 0) + (counts.updated ?? 0);
  if (counts.inserted !== undefined || counts.updated !== undefined)
    parts.push(`${w.toLocaleString('en-CA')} written`);
  if (counts.invalid) parts.push(`${counts.invalid.toLocaleString('en-CA')} invalid`);
  return parts.length ? parts.join(' · ') : '–';
}

export interface FailureGroup {
  rule: string;
  count: number;
  /** The first few failures of the rule, with their payloads. */
  sample: RunFailure[];
}

/** Failures grouped by rule, biggest group first; at most `perRule` examples each. */
export function groupFailures(failures: readonly RunFailure[], perRule = 3): FailureGroup[] {
  const by = new Map<string, RunFailure[]>();
  for (const f of failures) by.set(f.rule, [...(by.get(f.rule) ?? []), f]);
  return [...by.entries()]
    .map(([rule, list]) => ({ rule, count: list.length, sample: list.slice(0, perRule) }))
    .sort((a, b) => b.count - a.count || a.rule.localeCompare(b.rule));
}

/** Short JSON for a payload cell; long values are cut. */
export function payloadText(payload: unknown, max = 400): string {
  if (payload === null || payload === undefined) return '';
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(1)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export type RawState = 'available' | 'deleted';

export const rawState = (f: Pick<RawFile, 'deletedAt'>): RawState =>
  f.deletedAt ? 'deleted' : 'available';

/** The file name a download is saved as: the last part of the storage path. */
export function rawFileName(storagePath: string): string {
  return storagePath.split('/').pop() || 'raw.json.gz';
}

/** "2026-12-12 09:17" in local time, for the tables. */
export function formatWhen(iso: string | null): string {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Whether a run's events and failure examples have been purged: the run started more than
 * RUN_DETAIL_DAYS ago and none are left. A run with rows left (the weekly cleanup hasn't reached
 * them yet) shows them as usual.
 */
export function runDetailPurged(
  run: Pick<RunRow, 'startedAt'>,
  rows: number,
  now: Date = new Date(),
): boolean {
  return rows === 0 && now.getTime() - Date.parse(run.startedAt) > RUN_DETAIL_DAYS * 86_400_000;
}
