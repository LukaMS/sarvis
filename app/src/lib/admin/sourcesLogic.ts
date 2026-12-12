// Pure helpers for the admin sources page (P5.9): the shape of a `sources` row, its last run per
// mode, and its share of the catalog. No Supabase import, so it's unit-tested without a client.
export const RUN_MODES = ['full', 'delta', 'sample'] as const;
export type RunMode = (typeof RUN_MODES)[number];

export interface LastRun {
  id: string;
  status: string;
  startedAt: string;
}

export interface SourceRow {
  id: string;
  key: string;
  sourcesMdId: string | null;
  name: string;
  kind: string; // access_method
  verdict: string;
  enabled: boolean;
  licence: string | null;
  licenceUrl: string | null;
  termsUrl: string | null;
  termsCheckedAt: string | null;
  homepageUrl: string | null;
  rateLimitPerSec: number;
  refreshInterval: string | null;
  lastRuns: Partial<Record<RunMode, LastRun>>;
  products: number;
  autoApproved: number;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export function parseSource(
  row: unknown,
): Omit<SourceRow, 'lastRuns' | 'products' | 'autoApproved'> {
  const r = obj(row);
  const rate =
    typeof r.rate_limit_per_sec === 'number' ? r.rate_limit_per_sec : Number(r.rate_limit_per_sec);
  return {
    id: str(r.id) ?? '',
    key: str(r.key) ?? '',
    sourcesMdId: str(r.sources_md_id),
    name: str(r.name) ?? str(r.key) ?? '',
    kind: str(r.access_method) ?? '',
    verdict: str(r.verdict) ?? '',
    enabled: r.enabled === true,
    licence: str(r.licence),
    licenceUrl: str(r.licence_url),
    termsUrl: str(r.terms_url),
    termsCheckedAt: str(r.terms_checked_at),
    homepageUrl: str(r.homepage_url),
    rateLimitPerSec: Number.isFinite(rate) ? rate : 0,
    refreshInterval: str(r.refresh_interval),
  };
}

/** The newest run of each mode per source key, from runs sorted newest first. */
export function lastRunsBySource(
  runs: { id: string; sourceKey: string; mode: string; status: string; startedAt: string }[],
): Map<string, Partial<Record<RunMode, LastRun>>> {
  const out = new Map<string, Partial<Record<RunMode, LastRun>>>();
  for (const r of runs) {
    if (!(RUN_MODES as readonly string[]).includes(r.mode)) continue;
    const mode = r.mode as RunMode;
    const entry = out.get(r.sourceKey) ?? {};
    const prev = entry[mode];
    if (!prev || r.startedAt > prev.startedAt)
      entry[mode] = { id: r.id, status: r.status, startedAt: r.startedAt };
    out.set(r.sourceKey, entry);
  }
  return out;
}

/** "96,330 (99.8%)", or "–" when the source provides nothing. */
export function shareText(n: number, total: number): string {
  if (n <= 0) return '–';
  const pct = total > 0 ? (n / total) * 100 : 0;
  const p = pct >= 10 ? pct.toFixed(0) : pct >= 0.1 ? pct.toFixed(1) : '<0.1';
  return `${n.toLocaleString('en-CA')} (${p}%)`;
}

/** "1 req/s", "0.5 req/s", "1 req / 20 s". */
export function rateText(perSec: number): string {
  if (!(perSec > 0)) return '–';
  if (perSec >= 1) return `${perSec} req/s`;
  const every = 1 / perSec;
  return every <= 2 ? `${perSec} req/s` : `1 req / ${Math.round(every)} s`;
}

/** What the verdict means for the pipeline, as a status word for the pill. */
export function verdictStatus(verdict: string): string {
  return verdict === 'use' ? 'approved' : verdict === 'manual_only' ? 'pending' : 'rejected';
}
