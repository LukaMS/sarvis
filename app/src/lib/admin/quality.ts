// The admin quality dashboard's data (P5.5): one RPC, `admin_quality_stats`.
import { supabase } from '../supabase';
import { toAdminError } from './reviewLogic';
import { STALE_PRICE_DAYS, parseQuality, type QualityStats } from './qualityLogic';

export async function fetchQuality(): Promise<QualityStats> {
  const { data, error } = await supabase.rpc('admin_quality_stats', {
    p_stale_days: STALE_PRICE_DAYS,
  });
  if (error) throw toAdminError(error);
  return parseQuality(data);
}
