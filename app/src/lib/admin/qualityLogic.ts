// Pure helpers for the admin quality dashboard (P5.5): the shape of `admin_quality_stats()`, shares,
// decimal-MB formatting and the free-tier budget lines (BUDGET §3, §5, §6). No Supabase import.

/** A price counts as stale after this many days (Phase 6 sets the freshness policy). */
export const STALE_PRICE_DAYS = 90;

export interface Coverage {
  products: number;
  withBrand: number;
  withOwner: number;
  withCategory: number;
  withLeaf: number;
  withSize: number;
  leafAndSize: number;
  leafAndOwner: number;
  leafSizeOwner: number;
}

export interface SourceRow {
  key: string;
  name: string;
  products: number;
  brands: number;
  companies: number;
  prices: number;
  lastStatus: string | null;
  lastMode: string | null;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastError: string | null;
}

export interface QualityStats {
  generatedAt: string;
  staleDays: number;
  coverage: Coverage;
  brandsUnowned20Plus: { brands: number; products: number };
  unscored: {
    companies: number;
    products: number;
    top: { id: string; slug: string; name: string; products: number }[];
  };
  prices: {
    total: number;
    d30: number;
    d90: number;
    d180: number;
    older: number;
    stale: number;
    products: number;
    stores: number;
  };
  queue: Record<string, number>;
  sources: SourceRow[];
  budget: {
    databaseBytes: number;
    catalogBytes: number;
    storageBytes: number;
    largestTables: { name: string; bytes: number }[];
    buckets: { bucket: string; bytes: number; objects: number }[];
  };
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const num = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : 0;
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export function parseQuality(data: unknown): QualityStats {
  const d = obj(data);
  const c = obj(d.coverage);
  const un = obj(d.unscored);
  const p = obj(d.prices);
  const b = obj(d.budget);
  return {
    generatedAt: str(d.generated_at) ?? '',
    staleDays: num(d.stale_days) || STALE_PRICE_DAYS,
    coverage: {
      products: num(c.products),
      withBrand: num(c.with_brand),
      withOwner: num(c.with_owner),
      withCategory: num(c.with_category),
      withLeaf: num(c.with_leaf),
      withSize: num(c.with_size),
      leafAndSize: num(c.leaf_and_size),
      leafAndOwner: num(c.leaf_and_owner),
      leafSizeOwner: num(c.leaf_size_owner),
    },
    brandsUnowned20Plus: {
      brands: num(obj(d.brands_unowned_20plus).brands),
      products: num(obj(d.brands_unowned_20plus).products),
    },
    unscored: {
      companies: num(un.companies),
      products: num(un.products),
      top: arr(un.top).map((t) => ({
        id: str(t.id) ?? '',
        slug: str(t.slug) ?? '',
        name: str(t.name) ?? '',
        products: num(t.products),
      })),
    },
    prices: {
      total: num(p.total),
      d30: num(p.d30),
      d90: num(p.d90),
      d180: num(p.d180),
      older: num(p.older),
      stale: num(p.stale),
      products: num(p.products),
      stores: num(p.stores),
    },
    queue: Object.fromEntries(Object.entries(obj(d.queue)).map(([k, v]) => [k, num(v)])),
    sources: arr(d.sources).map((s) => ({
      key: str(s.key) ?? '',
      name: str(s.name) ?? '',
      products: num(s.products),
      brands: num(s.brands),
      companies: num(s.companies),
      prices: num(s.prices),
      lastStatus: str(s.last_status),
      lastMode: str(s.last_mode),
      lastStartedAt: str(s.last_started_at),
      lastFinishedAt: str(s.last_finished_at),
      lastError: str(s.last_error),
    })),
    budget: {
      databaseBytes: num(b.database_bytes),
      catalogBytes: num(b.catalog_bytes),
      storageBytes: num(b.storage_bytes),
      largestTables: arr(b.largest_tables).map((t) => ({
        name: str(t.name) ?? '',
        bytes: num(t.bytes),
      })),
      buckets: arr(b.buckets).map((t) => ({
        bucket: str(t.bucket) ?? '',
        bytes: num(t.bytes),
        objects: num(t.objects),
      })),
    },
  };
}

/** `n` as a share of `total`, one decimal: "37.2%". An empty total reads "0%". */
export function share(n: number, total: number): string {
  if (total <= 0) return '0%';
  return `${((n / total) * 100).toFixed(1)}%`;
}

/** Decimal megabytes (10^6 bytes), as BUDGET §2 counts them. */
export function formatMb(bytes: number): string {
  const mb = bytes / 1_000_000;
  return `${mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
}

export interface BudgetLine {
  key: 'database' | 'catalog' | 'storage';
  label: string;
  bytes: number;
  /** Decimal MB. */
  limitMb: number;
  warnMb: number;
  criticalMb: number;
}

/** BUDGET §1 and §6: the free-tier limit, the warning line and the critical line of each measure. */
export const BUDGET_LINES: Omit<BudgetLine, 'bytes'>[] = [
  { key: 'database', label: 'Whole database', limitMb: 500, warnMb: 400, criticalMb: 450 },
  { key: 'catalog', label: 'Catalog tables', limitMb: 350, warnMb: 320, criticalMb: 350 },
  { key: 'storage', label: 'Storage', limitMb: 1000, warnMb: 700, criticalMb: 800 },
];

export type BudgetLevel = 'ok' | 'warn' | 'critical';

export function budgetLevel(
  bytes: number,
  line: Pick<BudgetLine, 'warnMb' | 'criticalMb'>,
): BudgetLevel {
  const mb = bytes / 1_000_000;
  if (mb >= line.criticalMb) return 'critical';
  if (mb >= line.warnMb) return 'warn';
  return 'ok';
}

export function budgetLines(b: QualityStats['budget']): BudgetLine[] {
  const bytes = { database: b.databaseBytes, catalog: b.catalogBytes, storage: b.storageBytes };
  return BUDGET_LINES.map((l) => ({ ...l, bytes: bytes[l.key] }));
}

/** Bar fill as a 0–100 percentage of `limitMb`, never over 100. */
export function barPercent(bytes: number, limitMb: number): number {
  if (limitMb <= 0) return 0;
  return Math.max(0, Math.min(100, (bytes / 1_000_000 / limitMb) * 100));
}

/** "3 days ago", "today", "never" for a run time. */
export function ago(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'never';
  const ms = now.getTime() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return 'never';
  const days = Math.floor(ms / 86_400_000);
  if (days < 1) return 'today';
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

/** The banner turns red when the newest completed scheduled run is older than this (P6.11). */
export const SCHEDULE_STALE_HOURS = 48;

export interface ScheduleAge {
  /** The finish time of the newest completed scheduled run, or null when there is none. */
  finishedAt: string | null;
  hours: number | null;
  stale: boolean;
  /** For the page: "5 hours ago", "3 days ago" or "never". */
  label: string;
}

/** How old the newest scheduled run is. No run at all counts as stale. */
export function scheduleAge(finishedAt: string | null, now: Date = new Date()): ScheduleAge {
  const ms = finishedAt ? now.getTime() - new Date(finishedAt).getTime() : Number.NaN;
  if (!Number.isFinite(ms)) return { finishedAt: null, hours: null, stale: true, label: 'never' };
  const hours = Math.max(0, ms / 3_600_000);
  const label =
    hours < 1
      ? 'under an hour ago'
      : hours < 48
        ? `${Math.floor(hours)} ${Math.floor(hours) === 1 ? 'hour' : 'hours'} ago`
        : `${Math.floor(hours / 24)} days ago`;
  return { finishedAt, hours, stale: hours > SCHEDULE_STALE_HOURS, label };
}
