// Loads a backup (P6.4, backup.ts) into the LOCAL Supabase stack (P5B.3) and compares it with the
// export: per table, the rows in the file, the rows now present with those ids, and how many of them
// are equal to the exported row (jsonb equality, column by column).
//
// The target is always the local stack's database container (`docker exec`, as the SQL tests run),
// never a URL, so a restore can't write to dev or production. Rows are loaded as they were: foreign
// keys and triggers are off for the load (`session_replication_role = replica`), because a backup
// holds the rows that can't be rebuilt, not the catalog rows they point at. A row with the same id
// is replaced. One transaction: a failed restore leaves the stack as it was.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import type { ServiceClient } from '../db/client.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';
import { BACKUP_BUCKET, MANIFEST, type Manifest } from './backup.ts';

/** Rows per insert statement; a statement stays a few MB. */
const ROWS_PER_STATEMENT = 2000;

export interface TableCheck {
  table: string;
  exported: number;
  present: number;
  equal: number;
}

export function readManifest(dir: string): Manifest {
  const path = join(dir, MANIFEST);
  if (!existsSync(path)) throw new ConfigurationError(`No ${MANIFEST} in ${dir}.`);
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as Manifest;
  if (manifest.format !== 'sarvis-backup') {
    throw new ConfigurationError(`${path} isn't a Sarvis backup manifest.`);
  }
  return manifest;
}

/** The NDJSON lines of each table file, checked against the manifest's sha256 and row count. */
export function readBackupDir(dir: string, manifest: Manifest): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of manifest.files) {
    if (f.table === null) continue;
    const body = readFileSync(join(dir, f.name));
    const sha = createHash('sha256').update(body).digest('hex');
    if (sha !== f.sha256) throw new ConfigurationError(`${f.name}: sha256 differs from manifest.`);
    const lines = gunzipSync(body)
      .toString('utf8')
      .split('\n')
      .filter((l) => l !== '');
    if (lines.length !== f.rows) {
      throw new ConfigurationError(`${f.name}: ${lines.length} rows, manifest says ${f.rows}.`);
    }
    out.set(f.table, lines);
  }
  return out;
}

const quoteLiteral = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The restore script for psql (pure): load, replace, compare, commit. */
export function restoreSql(
  tables: ReadonlyMap<string, string[]>,
  tag = randomTag(),
  replaceAll: readonly string[] = [],
): string {
  const dollar = `$${tag}$`;
  const out: string[] = [
    'begin;',
    'set local session_replication_role = replica;',
    "set local timezone = 'UTC';",
    // Tables the migrations seed with ids of their own (the seed folder's `replaceAll`).
    ...replaceAll.map((t) => `delete from public.${t.replace(/[^a-z_]/g, '')};`),
    'create temp table _backup_rows (tbl text not null, r jsonb not null) on commit drop;',
    `create function pg_temp.restore_table(t text)
  returns table (tbl text, exported bigint, present bigint, equal bigint)
  language plpgsql as $fn$
declare cols text;
begin
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into cols
    from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = t and c.is_generated = 'NEVER';
  if cols is null then raise exception 'No table public.%', t; end if;
  execute format(
    'delete from public.%I x using _backup_rows b where b.tbl = %L and x.id::text = b.r->>''id''',
    t, t);
  execute format(
    'insert into public.%I (%s) overriding system value select %s from jsonb_populate_recordset('
    'null::public.%I, (select coalesce(jsonb_agg(b.r), ''[]'') from _backup_rows b where b.tbl = %L))',
    t, cols, cols, t, t);
  return query execute format(
    'select %L::text, count(*), count(x.id), count(*) filter (where to_jsonb(x) = b.r) '
    'from _backup_rows b left join public.%I x on x.id::text = b.r->>''id'' where b.tbl = %L',
    t, t, t);
end $fn$;`,
  ];
  for (const [table, lines] of tables) {
    for (let i = 0; i < lines.length; i += ROWS_PER_STATEMENT) {
      const json = `[${lines.slice(i, i + ROWS_PER_STATEMENT).join(',')}]`;
      if (json.includes(dollar)) throw new Error(`The quote tag ${dollar} occurs in ${table}.`);
      out.push(
        `insert into _backup_rows select ${quoteLiteral(table)}, jsonb_array_elements(${dollar}${json}${dollar}::jsonb);`,
      );
    }
  }
  for (const table of tables.keys()) {
    out.push(`select * from pg_temp.restore_table(${quoteLiteral(table)});`);
  }
  // Rows came in with their ids: move each table's sequence past them, so the next insert is free.
  const list = [...tables.keys()].map(quoteLiteral).join(', ');
  out.push(`do $seq$
declare t text; s text;
begin
  foreach t in array array[${list}] loop
    s := pg_get_serial_sequence(format('public.%I', t), 'id');
    if s is not null then
      execute format('select setval(%L, (select max(id) from public.%I)) where exists (select 1 from public.%I)', s, t, t);
    end if;
  end loop;
end $seq$;`);
  out.push('commit;', '');
  return out.join('\n');
}

function randomTag(): string {
  return `b${randomBytes(6).toString('hex')}`;
}

/** The local stack's database container, from supabase/config.toml (as scripts/test-sql.mjs). */
export function localDbContainer(): string {
  const config = readFileSync(new URL('../../../supabase/config.toml', import.meta.url), 'utf8');
  const match = /^project_id\s*=\s*"([^"]+)"/m.exec(config);
  if (!match) throw new ConfigurationError('No project_id in supabase/config.toml.');
  return `supabase_db_${match[1]}`;
}

/** Parses psql's `--csv -t` output: the rows of the restore_table selects. */
export function parseChecks(stdout: string): TableCheck[] {
  return stdout
    .split(/\r?\n/)
    .map((l) => l.split(','))
    .filter((c) => c.length === 4 && c.slice(1).every((n) => /^\d+$/.test(n)))
    .map(([table, exported, present, equal]) => ({
      table: table!,
      exported: Number(exported),
      present: Number(present),
      equal: Number(equal),
    }));
}

/** Runs the restore in the local stack and returns the checks per table. */
export function restoreToLocal(
  tables: ReadonlyMap<string, string[]>,
  container = localDbContainer(),
  replaceAll: readonly string[] = [],
): TableCheck[] {
  const ping = spawnSync('docker', ['exec', container, 'pg_isready', '-U', 'postgres'], {
    encoding: 'utf8',
  });
  if (ping.status !== 0) {
    throw new ConfigurationError(
      `The local database (${container}) isn't running. Start it with \`supabase start\`.`,
    );
  }
  const res = spawnSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-q',
      '-t',
      '--csv',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    {
      input: restoreSql(tables, undefined, replaceAll),
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new DatabaseError(
      `The restore failed (psql exit ${res.status}): ${(res.stderr || res.stdout).trim().slice(0, 2000)}`,
    );
  }
  return parseChecks(res.stdout);
}

/** Every table whose rows didn't all come back equal, or whose count differs from the manifest. */
export function failedChecks(manifest: Manifest, checks: readonly TableCheck[]): string[] {
  const byTable = new Map(checks.map((c) => [c.table, c]));
  const out: string[] = [];
  for (const f of manifest.files) {
    if (f.table === null) continue;
    const c = byTable.get(f.table);
    if (!c) out.push(`${f.table}: no check row`);
    else if (c.exported !== f.rows || c.present !== f.rows || c.equal !== f.rows) {
      out.push(
        `${f.table}: manifest ${f.rows}, loaded ${c.exported}, present ${c.present}, equal ${c.equal}`,
      );
    }
  }
  return out;
}

/** Downloads the newest backup in the bucket (or `backupId`) to `<dir>/<id>/`; returns that path. */
export async function downloadBackup(
  db: ServiceClient,
  dir: string,
  backupId?: string,
): Promise<string> {
  const bucket = db.storage.from(BACKUP_BUCKET);
  let id = backupId;
  if (!id) {
    const { data, error } = await bucket.list('', { limit: 1000 });
    if (error) throw new DatabaseError(`Listing ${BACKUP_BUCKET} failed: ${error.message}`, error);
    id = (data ?? [])
      .map((o) => o.name)
      .filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n))
      .sort()
      .at(-1);
    if (!id) throw new ConfigurationError(`The ${BACKUP_BUCKET} bucket holds no backup.`);
  }
  const folder = join(dir, id);
  mkdirSync(folder, { recursive: true });
  const get = async (name: string) => {
    const { data, error } = await bucket.download(`${id}/${name}`);
    if (error || !data) {
      throw new DatabaseError(
        `Downloading ${BACKUP_BUCKET}/${id}/${name} failed: ${error?.message}`,
      );
    }
    const body = Buffer.from(await data.arrayBuffer());
    writeFileSync(join(folder, name), body);
    return body;
  };
  const manifest = JSON.parse((await get(MANIFEST)).toString('utf8')) as Manifest;
  for (const f of manifest.files) await get(f.name);
  return folder;
}
