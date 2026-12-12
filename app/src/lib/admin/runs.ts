// The admin runs pages' data (P5.8). Admins read the bookkeeping tables directly (RLS, D-005); the
// raw files come through a short-lived signed URL (the `raw_bucket_admin_read` policy).
import { supabase } from '../supabase';
import { toAdminError } from './reviewLogic';
import {
  RUNS_PAGE_SIZE,
  parseEvent,
  parseFailure,
  parseRawFile,
  parseRun,
  type RawFile,
  type RunEvent,
  type RunFailure,
  type RunRow,
} from './runsLogic';

const RUN_COLUMNS =
  'id, job, job_version, mode, sample_size, status, started_at, finished_at, triggered_by, git_sha, actions_run_url, counts, expected_total, dump_url, error_summary, sources!inner(key, name)';

export interface RunsFilter {
  sourceKey: string | null;
  status: string | null;
}

export async function fetchRuns(
  filter: RunsFilter,
  page: number,
): Promise<{ rows: RunRow[]; total: number }> {
  let q = supabase.from('ingestion_runs').select(RUN_COLUMNS, { count: 'exact' });
  if (filter.sourceKey) q = q.eq('sources.key', filter.sourceKey);
  if (filter.status) q = q.eq('status', filter.status);
  const { data, error, count } = await q
    .order('started_at', { ascending: false })
    .range(page * RUNS_PAGE_SIZE, (page + 1) * RUNS_PAGE_SIZE - 1);
  if (error) throw toAdminError(error);
  return { rows: (data ?? []).map(parseRun), total: count ?? 0 };
}

export async function fetchRunSources(): Promise<{ key: string; name: string }[]> {
  const { data, error } = await supabase.from('sources').select('key, name').order('key');
  if (error) throw toAdminError(error);
  return (data ?? []).map((s) => ({ key: s.key, name: s.name }));
}

export interface RunDetail {
  run: RunRow;
  events: RunEvent[];
  failures: RunFailure[];
  raw: RawFile[];
}

export async function fetchRunDetail(id: string): Promise<RunDetail | null> {
  const [run, events, failures, raw] = await Promise.all([
    supabase.from('ingestion_runs').select(RUN_COLUMNS).eq('id', id).maybeSingle(),
    supabase
      .from('ingestion_run_events')
      .select('id, at, severity, event_type, message, details')
      .eq('run_id', id)
      .order('at', { ascending: true })
      .order('id', { ascending: true }),
    supabase
      .from('validation_failures')
      .select('id, rule, record_key, message, payload')
      .eq('run_id', id)
      .order('id', { ascending: true })
      .limit(500),
    supabase
      .from('raw_objects')
      .select(
        'id, storage_path, byte_size, content_type, request_url, http_status, fetched_at, expires_at, deleted_at',
      )
      .eq('run_id', id)
      .order('fetched_at', { ascending: true })
      .order('storage_path', { ascending: true })
      .limit(500),
  ]);
  for (const r of [run, events, failures, raw]) if (r.error) throw toAdminError(r.error);
  if (!run.data) return null;
  return {
    run: parseRun(run.data),
    events: (events.data ?? []).map(parseEvent),
    failures: (failures.data ?? []).map(parseFailure),
    raw: (raw.data ?? []).map(parseRawFile),
  };
}

/** A signed URL for one raw file, valid for a minute. Only an admin's session gets one. */
export async function signRawFile(storagePath: string, fileName: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from('raw')
    .createSignedUrl(storagePath, 60, { download: fileName });
  if (error || !data?.signedUrl) throw toAdminError(error ?? { message: 'No download link.' });
  return data.signedUrl;
}
