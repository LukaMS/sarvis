// The weekly backup (PLAN P6.4, D-154): everything a re-import can't bring back, as gzipped NDJSON
// per table, in the private `backups` bucket (`<UTC date>/`, the latest KEEP_BACKUPS folders), and,
// in the weekly workflow, also in a private GitHub repository (the second copy).
//
// What goes in:
//   - the decisions: rows an admin decided or reviewed (`decision_method = admin`, `reviewed_by`),
//     rows with `locked_fields`, every `manual`-source row, decided `match_candidates`, resolved
//     `review_queue` rows, `audit_log` and `profiles`;
//   - `companies` and `brands` whole, so their uuids (which the decisions point at) survive a
//     rebuild: a re-import upserts onto them by slug instead of minting new ids;
//   - the citations of kept scores and the documents kept rows cite;
//   - `product_keys`: source, external id and GTIN of every product a kept row names, so the
//     decisions can be pointed at re-imported products (product uuids aren't kept whole: 97k rows).
// Rows are exported whole (`select *`), so a restore loads them as they were.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import type { ServiceClient } from '../db/client.ts';
import { type AnyRow, PAGE_SIZE, type TableName, fail, from, selectIn } from '../db/query.ts';
import { DatabaseError } from '../errors.ts';
import type { Logger } from '../log.ts';
import { type ExportFile, type ExportStore, exportsToPrune, storageExportStore } from './odbl.ts';

export const BACKUP_BUCKET = 'backups';
export const KEEP_BACKUPS = 8;
export const BACKUP_VERSION = '1.0.0';
export const MANIFEST = 'manifest.json';
export const PRODUCT_KEYS = 'product_keys';

/** One condition a kept row meets (OR-ed). `manual` is the manual source's rows. */
type Cond = 'admin' | 'reviewed' | 'locked' | 'manual' | `raw:${string}`;

export interface BackupSet {
  table: TableName;
  /** null: every row. */
  conds: Cond[] | null;
}

const DECIDED: Cond[] = ['admin', 'reviewed', 'manual'];

/** The tables and the rows of each that go in. Order is the order of the files. */
export const BACKUP_SETS: readonly BackupSet[] = [
  { table: 'profiles', conds: null },
  { table: 'audit_log', conds: null },
  { table: 'companies', conds: null },
  { table: 'brands', conds: null },
  { table: 'products', conds: ['admin', 'reviewed', 'locked', 'manual'] },
  { table: 'stores', conds: ['locked', 'manual'] },
  { table: 'banners', conds: ['manual'] },
  { table: 'brand_ownership', conds: DECIDED },
  { table: 'company_ownership', conds: DECIDED },
  { table: 'category_mappings', conds: DECIDED },
  { table: 'certifications', conds: DECIDED },
  { table: 'external_ratings', conds: DECIDED },
  { table: 'company_events', conds: DECIDED },
  { table: 'company_statements', conds: DECIDED },
  { table: 'company_scores', conds: DECIDED },
  { table: 'document_entities', conds: DECIDED },
  { table: 'product_features', conds: DECIDED },
  { table: 'transparency_steps', conds: DECIDED },
  { table: 'documents', conds: ['manual'] },
  { table: 'company_evidence', conds: ['manual'] },
  { table: 'edge_sources', conds: ['manual'] },
  { table: 'company_sources', conds: ['manual'] },
  { table: 'product_sources', conds: ['manual'] },
  { table: 'product_identifiers', conds: ['manual'] },
  { table: 'stories', conds: ['manual'] },
  { table: 'match_candidates', conds: ['admin', 'raw:decided_by.not.is.null'] },
  { table: 'review_queue', conds: ['raw:status.neq.open'] },
];

/** The PostgREST `or` filter for a set, or null for every row. */
export function orFilter(conds: Cond[] | null, manualSourceId: string): string | null {
  if (conds === null) return null;
  return conds
    .map((c) => {
      if (c === 'admin') return 'decision_method.eq.admin';
      if (c === 'reviewed') return 'reviewed_by.not.is.null';
      if (c === 'locked') return 'locked_fields.neq.{}';
      if (c === 'manual') return `source_id.eq.${manualSourceId}`;
      return c.slice('raw:'.length);
    })
    .join(',');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The values of `column` across rows (non-null, distinct). */
function valuesOf(rows: readonly AnyRow[], column: string): string[] {
  return [...new Set(rows.map((r) => r[column]).filter((v): v is string => typeof v === 'string'))];
}

/**
 * Every uuid a kept row names, other than in `companies` and `brands` (exported whole): the
 * candidates for `product_keys`. Top-level columns only.
 */
export function referencedUuids(tables: ReadonlyMap<string, readonly AnyRow[]>): string[] {
  const out = new Set<string>();
  for (const [table, rows] of tables) {
    if (table === 'companies' || table === 'brands') continue;
    for (const row of rows) {
      for (const v of Object.values(row)) if (typeof v === 'string' && UUID.test(v)) out.add(v);
    }
  }
  return [...out].sort();
}

/**
 * Every row of `table` that matches `filter`. First one unordered page: a filter that matches few
 * of many rows (products) would make `order by id limit n` walk the whole primary key (4.7 s a page
 * on dev, past the API's statement timeout). A set that fills that page is read again a page at a
 * time, keyset on id.
 */
async function readSet(db: ServiceClient, table: TableName, filter: string | null) {
  const query = () => {
    const q = from(db, table).select('*');
    return filter === null ? q : (q as unknown as { or(f: string): typeof q }).or(filter);
  };
  const first = await query().limit(PAGE_SIZE);
  if (first.error) fail(`Reading ${table}`, first.error);
  if ((first.data ?? []).length < PAGE_SIZE) return [...(first.data ?? [])].sort(byId);
  const out: AnyRow[] = [];
  let after: unknown = null;
  for (;;) {
    let q = query();
    if (after !== null) q = q.gt('id', after);
    const { data, error } = await q.order('id').limit(PAGE_SIZE);
    if (error) fail(`Reading ${table}`, error);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < PAGE_SIZE) return out;
    after = rows.at(-1)?.id ?? null;
  }
}

/** Id order: numeric ids as numbers, uuids as text (the files come out the same each week). */
export function byId(a: AnyRow, b: AnyRow): number {
  return typeof a.id === 'number' && typeof b.id === 'number'
    ? a.id - b.id
    : String(a.id).localeCompare(String(b.id));
}

/** Adds `more` to `rows` by id, keeping id order. */
function mergeById(rows: readonly AnyRow[], more: readonly AnyRow[]): AnyRow[] {
  const merged = new Map(rows.map((r) => [String(r.id), r]));
  for (const r of more) merged.set(String(r.id), r);
  return [...merged.values()].sort(byId);
}

export interface BackupTables {
  /** table → rows, in BACKUP_SETS order plus `score_citations`. */
  tables: Map<string, AnyRow[]>;
  productKeys: AnyRow[];
  filters: Record<string, string>;
}

export async function readBackupTables(db: ServiceClient, log?: Logger): Promise<BackupTables> {
  const { data: sources, error } = await db.from('sources').select('id, key');
  if (error) fail('Reading sources', error);
  const sourceKey = new Map((sources ?? []).map((s) => [s.id, s.key]));
  const manual = sources?.find((s) => s.key === 'manual');
  if (!manual) throw new DatabaseError('The manual source row is missing.');

  const tables = new Map<string, AnyRow[]>();
  const filters: Record<string, string> = {};
  for (const set of BACKUP_SETS) {
    const filter = orFilter(set.conds, manual.id);
    filters[set.table] = filter ?? 'all';
    tables.set(set.table, await readSet(db, set.table, filter));
  }

  // The citations of kept scores, and the documents that kept rows and citations cite.
  const scoreIds = valuesOf(tables.get('company_scores') ?? [], 'id');
  const citations = await selectIn(db, 'score_citations', '*', 'score_id', scoreIds);
  tables.set('score_citations', citations);
  filters.score_citations = 'score_id in the kept company_scores';
  const cited = [...tables.entries()]
    .filter(([t]) => t !== 'documents')
    .flatMap(([, rows]) => valuesOf(rows, 'document_id'));
  const citedDocs = await selectIn(db, 'documents', '*', 'id', cited);
  tables.set('documents', mergeById(tables.get('documents') ?? [], citedDocs));
  filters.documents = `${filters.documents}, or cited by a kept row`;

  const productRows = await selectIn(
    db,
    'products',
    'id, source_id, external_id, gtin, name',
    'id',
    referencedUuids(tables),
  );
  const productKeys = productRows
    .map((p) => ({
      id: p.id,
      source: sourceKey.get(p.source_id as string) ?? null,
      external_id: p.external_id,
      gtin: p.gtin,
      name: p.name,
    }))
    .sort(byId);
  log?.info('Backup tables read.', {
    rows: Object.fromEntries([...tables].map(([t, r]) => [t, r.length])),
    productKeys: productKeys.length,
  });
  return { tables, productKeys, filters };
}

// ---- Files -----------------------------------------------------------------------------------

export interface ManifestFile {
  name: string;
  /** The table it restores into, or null (`product_keys`, not loaded). */
  table: string | null;
  rows: number;
  bytes: number;
  sha256: string;
  filter: string;
}

export interface Manifest {
  format: 'sarvis-backup';
  version: string;
  exportedAt: string;
  gitSha: string | null;
  files: ManifestFile[];
}

/** `2026-12-13`: one folder a day; a second export that day replaces the first. */
export function backupIdOf(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** One JSON object per line, LF-terminated. */
export function toNdjson(rows: readonly AnyRow[]): string {
  return rows.map((r) => JSON.stringify(r) + '\n').join('');
}

/** The backup's files, manifest last (pure). */
export function buildBackupFiles(
  data: BackupTables,
  exportedAt: Date,
  gitSha: string | null = null,
): { files: ExportFile[]; manifest: Manifest } {
  const files: ExportFile[] = [];
  const entries: ManifestFile[] = [];
  const add = (name: string, table: string | null, rows: AnyRow[], filter: string) => {
    const body = new Uint8Array(gzipSync(Buffer.from(toNdjson(rows), 'utf8'), { level: 9 }));
    files.push({ name, body, contentType: 'application/gzip', rows: rows.length });
    entries.push({
      name,
      table,
      rows: rows.length,
      bytes: body.byteLength,
      sha256: createHash('sha256').update(body).digest('hex'),
      filter,
    });
  };
  for (const [table, rows] of data.tables) {
    add(`${table}.ndjson.gz`, table, rows, data.filters[table] ?? 'all');
  }
  add(`${PRODUCT_KEYS}.ndjson.gz`, null, data.productKeys, 'products a kept row names');
  const manifest: Manifest = {
    format: 'sarvis-backup',
    version: BACKUP_VERSION,
    exportedAt: exportedAt.toISOString(),
    gitSha,
    files: entries,
  };
  files.push({
    name: MANIFEST,
    body: new Uint8Array(Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8')),
    contentType: 'application/json',
  });
  return { files, manifest };
}

export interface BackupResult {
  backupId: string;
  manifest: Manifest;
  bytes: number;
  pruned: string[];
  kept: string[];
  outDir: string | null;
}

/** Uploads one backup folder (manifest last), then deletes folders beyond KEEP_BACKUPS. */
export async function publishBackup(
  store: ExportStore,
  files: ExportFile[],
  backupId: string,
  log?: Logger,
): Promise<{ pruned: string[]; kept: string[] }> {
  for (const f of files) await store.upload(`${backupId}/${f.name}`, f);
  log?.info('Backup uploaded.', { backupId, files: files.length });
  const folders = await store.list('');
  const pruned = exportsToPrune(folders, KEEP_BACKUPS);
  for (const old of pruned) {
    const names = await store.list(old);
    await store.remove(names.map((n) => `${old}/${n}`));
  }
  if (pruned.length > 0) log?.info('Old backups deleted.', { pruned });
  return { pruned, kept: exportsToPrune(folders, 0).filter((f) => !pruned.includes(f)) };
}

/** Writes the files to `<dir>/<backupId>/` (the workflow pushes that folder to the second copy). */
export function writeBackupDir(dir: string, backupId: string, files: ExportFile[]): string {
  const folder = join(dir, backupId);
  mkdirSync(folder, { recursive: true });
  for (const f of files) writeFileSync(join(folder, f.name), f.body);
  return folder;
}

/** `npm run pipeline -- export backup [--out <dir>]`: read, build, upload, prune. */
export async function exportBackup(
  db: ServiceClient,
  opts: {
    now?: Date;
    store?: ExportStore;
    log?: Logger;
    outDir?: string | null;
    gitSha?: string | null;
  } = {},
): Promise<BackupResult> {
  const exportedAt = opts.now ?? new Date();
  const backupId = backupIdOf(exportedAt);
  const data = await readBackupTables(db, opts.log);
  const { files, manifest } = buildBackupFiles(data, exportedAt, opts.gitSha ?? null);
  const outDir = opts.outDir ? writeBackupDir(opts.outDir, backupId, files) : null;
  const { pruned, kept } = await publishBackup(
    opts.store ?? storageExportStore(db, BACKUP_BUCKET),
    files,
    backupId,
    opts.log,
  );
  return {
    backupId,
    manifest,
    bytes: files.reduce((n, f) => n + f.body.byteLength, 0),
    pruned,
    kept,
    outDir,
  };
}
