// The budget lines of BUDGET §6 as one typed table (PLAN P6.10, D-155). The code compares bytes;
// every message uses decimal MB (10^6 bytes), as BUDGET §1, §3 and §5 do.

export const MB = 1_000_000;

export type Level = 'warning' | 'critical';
/** What a line measures. `table-growth` is one alarm per table, keyed `table-growth:<name>`. */
export type Metric = 'database' | 'catalog' | 'storage' | 'openrouter' | 'table-growth';

export interface Line {
  metric: Exclude<Metric, 'table-growth'>;
  level: Level;
  /** Bytes, or a share of the monthly cap (0 to 1) for `openrouter`. */
  limit: number;
  /** What the owner does, from BUDGET §6 (shown in the issue). */
  action: string;
}

export const LINES: readonly Line[] = [
  {
    metric: 'database',
    level: 'warning',
    limit: 330 * MB,
    action: 'Apply the reserve BUDGET §7 lever 1 (D-070): tighten the OFF filter.',
  },
  {
    metric: 'database',
    level: 'warning',
    limit: 400 * MB,
    action: 'Apply the BUDGET §7 levers now; the free tier ends at 500 MB.',
  },
  {
    metric: 'database',
    level: 'critical',
    limit: 450 * MB,
    action: 'Pause the non-essential imports (GDELT, RSS) and apply the BUDGET §7 levers.',
  },
  {
    metric: 'catalog',
    level: 'warning',
    limit: 320 * MB,
    action: 'The catalog is near its 350 MB budget: check BUDGET §3 for the table that grew.',
  },
  {
    metric: 'catalog',
    level: 'critical',
    limit: 350 * MB,
    action: 'The catalog budget is exceeded: apply the BUDGET §7 levers.',
  },
  {
    metric: 'storage',
    level: 'warning',
    limit: 700 * MB,
    action: 'Storage is near the free 1 GB: shorten raw retention (DATA_MODEL §5) soon.',
  },
  {
    metric: 'storage',
    level: 'critical',
    limit: 800 * MB,
    action: 'Run the raw cleanup now and shorten retention.',
  },
  {
    metric: 'openrouter',
    level: 'warning',
    limit: 0.8,
    action:
      'OpenRouter spend is at 80% of the monthly cap: look at ai_calls before the next batch.',
  },
  {
    metric: 'openrouter',
    level: 'critical',
    limit: 0.95,
    action:
      'OpenRouter spend is at 95% of the cap: the spend guard blocks batch jobs (status budget_blocked).',
  },
];

/** BUDGET §6: a table that grew this much since the snapshot about a week ago. */
export const TABLE_GROWTH_BYTES = 20 * MB;
export const TABLE_GROWTH_ACTION = 'Investigate this table before the next scale-up.';

export const mb = (bytes: number): string => `${(bytes / MB).toFixed(1)} MB`;
