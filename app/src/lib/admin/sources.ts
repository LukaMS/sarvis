// The admin sources page's data (P5.9). Admins read `sources`, `ingestion_runs` and `products`
// directly (RLS, D-005); nothing is hard-coded here.
import { supabase } from '../supabase';
import { toAdminError } from './reviewLogic';
import { RUN_MODES, lastRunsBySource, parseSource, type SourceRow } from './sourcesLogic';

const SOURCE_COLUMNS =
  'id, key, sources_md_id, name, homepage_url, licence, licence_url, access_method, terms_url, terms_checked_at, verdict, rate_limit_per_sec, refresh_interval, enabled';

export async function fetchSources(): Promise<{ rows: SourceRow[]; catalogTotal: number }> {
  const [src, total] = await Promise.all([
    supabase.from('sources').select(SOURCE_COLUMNS).order('key'),
    supabase.from('products').select('id', { count: 'exact', head: true }),
  ]);
  if (src.error) throw toAdminError(src.error);
  if (total.error) throw toAdminError(total.error);
  const sources = (src.data ?? []).map(parseSource);

  const [runLists, counts] = await Promise.all([
    Promise.all(
      RUN_MODES.map((mode) =>
        supabase
          .from('ingestion_runs')
          .select('id, mode, status, started_at, sources!inner(key)')
          .eq('mode', mode)
          .order('started_at', { ascending: false })
          .limit(400),
      ),
    ),
    Promise.all(
      sources.map(async (s) => {
        const all = await supabase
          .from('products')
          .select('id', { count: 'exact', head: true })
          .eq('source_id', s.id);
        if (all.error) throw toAdminError(all.error);
        // The unreviewed-approved count scans the source's rows, so only sources with products pay.
        let autoCount = 0;
        if ((all.count ?? 0) > 0) {
          const auto = await supabase
            .from('products')
            .select('id', { count: 'exact', head: true })
            .eq('source_id', s.id)
            .eq('review_status', 'approved')
            .is('reviewed_by', null);
          if (auto.error) throw toAdminError(auto.error);
          autoCount = auto.count ?? 0;
        }
        return { id: s.id, all: all.count ?? 0, auto: autoCount };
      }),
    ),
  ]);
  const runs = runLists.flatMap((r) => {
    if (r.error) throw toAdminError(r.error);
    return (r.data ?? []).map((x) => {
      const srcRel = x.sources as unknown as { key?: string } | { key?: string }[] | null;
      const key = Array.isArray(srcRel) ? srcRel[0]?.key : srcRel?.key;
      return {
        id: x.id as string,
        sourceKey: key ?? '',
        mode: x.mode as string,
        status: x.status as string,
        startedAt: x.started_at as string,
      };
    });
  });
  const last = lastRunsBySource(runs);
  const byId = new Map(counts.map((c) => [c.id, c]));
  return {
    catalogTotal: total.count ?? 0,
    rows: sources.map((s) => ({
      ...s,
      lastRuns: last.get(s.key) ?? {},
      products: byId.get(s.id)?.all ?? 0,
      autoApproved: byId.get(s.id)?.auto ?? 0,
    })),
  };
}
