// The admin quality dashboard's data (P5.5): one RPC, `admin_quality_stats`.
import { supabase } from '../supabase';
import { toAdminError } from './reviewLogic';
import {
  STALE_PRICE_DAYS,
  parseQuality,
  scheduleAge,
  type QualityStats,
  type ScheduleAge,
} from './qualityLogic';

export async function fetchQuality(): Promise<QualityStats> {
  const { data, error } = await supabase.rpc('admin_quality_stats', {
    p_stale_days: STALE_PRICE_DAYS,
  });
  if (error) throw toAdminError(error);
  return parseQuality(data);
}

/**
 * The newest completed scheduled run (`triggered_by = 'schedule'`), read from `ingestion_runs`
 * (admins can read it). It doesn't depend on Actions: if Actions stops, this ages, and the page
 * says so (P6.11).
 */
export async function fetchScheduleAge(): Promise<ScheduleAge> {
  const { data, error } = await supabase
    .from('ingestion_runs')
    .select('finished_at')
    .eq('triggered_by', 'schedule')
    .eq('status', 'completed')
    .not('finished_at', 'is', null)
    .order('finished_at', { ascending: false })
    .limit(1);
  if (error) throw toAdminError(error);
  return scheduleAge(data[0]?.finished_at ?? null);
}
