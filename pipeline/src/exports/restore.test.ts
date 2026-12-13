import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { AnyRow } from '../db/query.ts';
import { buildBackupFiles, writeBackupDir } from './backup.ts';
import { failedChecks, parseChecks, readBackupDir, readManifest, restoreSql } from './restore.ts';

const ROWS: AnyRow[] = [
  { id: 'c1', name: "O'Neil $tag$ Foods" },
  { id: 'c2', name: 'Two' },
];

function backupDir() {
  const { files, manifest } = buildBackupFiles(
    {
      tables: new Map([['companies', ROWS]]),
      productKeys: [],
      filters: { companies: 'all' },
    },
    new Date('2026-12-13T00:00:00Z'),
  );
  const dir = writeBackupDir(mkdtempSync(join(tmpdir(), 'sarvis-backup-')), '2026-12-13', files);
  return { dir, manifest };
}

describe('readBackupDir', () => {
  it('reads each table file and checks it against the manifest', () => {
    const { dir, manifest } = backupDir();
    expect(readManifest(dir)).toEqual(manifest);
    const tables = readBackupDir(dir, manifest);
    expect([...tables.keys()]).toEqual(['companies']);
    expect(tables.get('companies')!.map((l) => JSON.parse(l) as AnyRow)).toEqual(ROWS);
  });

  it('refuses a file whose bytes changed', () => {
    const { dir, manifest } = backupDir();
    writeFileSync(join(dir, 'companies.ndjson.gz'), 'tampered');
    expect(() => readBackupDir(dir, manifest)).toThrow(/sha256/);
  });

  it('refuses a folder without a manifest', () => {
    expect(() => readManifest(mkdtempSync(join(tmpdir(), 'sarvis-empty-')))).toThrow(/No manifest/);
  });
});

describe('restoreSql', () => {
  it('loads in one transaction with foreign keys and triggers off, then checks each table', () => {
    const sql = restoreSql(new Map([['companies', ROWS.map((r) => JSON.stringify(r))]]), 'q1');
    expect(sql.startsWith('begin;\nset local session_replication_role = replica;')).toBe(true);
    expect(sql).toContain(
      `insert into _backup_rows select 'companies', jsonb_array_elements($q1$[${JSON.stringify(ROWS[0])},${JSON.stringify(ROWS[1])}]$q1$::jsonb);`,
    );
    expect(sql).toContain("select * from pg_temp.restore_table('companies');");
    expect(sql.trimEnd().endsWith('commit;')).toBe(true);
  });

  it('refuses a quote tag that occurs in the data', () => {
    expect(() => restoreSql(new Map([['companies', ['{"x":"$q1$"}']]]), 'q1')).toThrow(/quote tag/);
  });
});

describe('parseChecks and failedChecks', () => {
  it('reads the check rows and reports any table that differs', () => {
    const checks = parseChecks('companies,2,2,2\r\nbrands,3,3,2\nnoise line\n');
    expect(checks).toEqual([
      { table: 'companies', exported: 2, present: 2, equal: 2 },
      { table: 'brands', exported: 3, present: 3, equal: 2 },
    ]);
    const manifest = {
      format: 'sarvis-backup' as const,
      version: '1',
      exportedAt: '',
      gitSha: null,
      files: [
        {
          name: 'companies.ndjson.gz',
          table: 'companies',
          rows: 2,
          bytes: 0,
          sha256: '',
          filter: '',
        },
        { name: 'brands.ndjson.gz', table: 'brands', rows: 3, bytes: 0, sha256: '', filter: '' },
        {
          name: 'audit_log.ndjson.gz',
          table: 'audit_log',
          rows: 1,
          bytes: 0,
          sha256: '',
          filter: '',
        },
        { name: 'product_keys.ndjson.gz', table: null, rows: 5, bytes: 0, sha256: '', filter: '' },
      ],
    };
    expect(failedChecks(manifest, checks)).toEqual([
      'brands: manifest 3, loaded 3, present 3, equal 2',
      'audit_log: no check row',
    ]);
  });
});
