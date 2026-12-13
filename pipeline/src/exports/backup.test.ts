import { gunzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import type { AnyRow } from '../db/query.ts';
import {
  BACKUP_SETS,
  KEEP_BACKUPS,
  MANIFEST,
  backupIdOf,
  buildBackupFiles,
  byId,
  orFilter,
  publishBackup,
  referencedUuids,
  toNdjson,
} from './backup.ts';
import type { ExportFile, ExportStore } from './odbl.ts';

const MANUAL = '11111111-1111-4111-8111-111111111111';
const P1 = '22222222-2222-4222-8222-222222222222';
const B1 = '33333333-3333-4333-8333-333333333333';

describe('BACKUP_SETS', () => {
  it('names each table once and keeps the whole of the anchor tables', () => {
    const tables = BACKUP_SETS.map((s) => s.table);
    expect(new Set(tables).size).toBe(tables.length);
    for (const t of ['companies', 'brands', 'audit_log', 'profiles'] as const) {
      expect(BACKUP_SETS.find((s) => s.table === t)?.conds).toBeNull();
    }
  });
});

describe('orFilter', () => {
  it('builds the PostgREST or filter, null for every row', () => {
    expect(orFilter(null, MANUAL)).toBeNull();
    expect(orFilter(['admin', 'reviewed', 'locked', 'manual'], MANUAL)).toBe(
      `decision_method.eq.admin,reviewed_by.not.is.null,locked_fields.neq.{},source_id.eq.${MANUAL}`,
    );
    expect(orFilter(['raw:status.neq.open'], MANUAL)).toBe('status.neq.open');
  });
});

describe('referencedUuids', () => {
  it('collects uuids from kept rows, not from companies and brands', () => {
    const tables = new Map<string, AnyRow[]>([
      ['brands', [{ id: B1, company_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }]],
      ['match_candidates', [{ id: 7, subject_id: P1, candidate_id: B1, reason: 'not-a-uuid' }]],
      ['audit_log', [{ id: 1, row_id: P1, table_name: 'products' }]],
    ]);
    expect(referencedUuids(tables)).toEqual([P1, B1]);
  });
});

describe('byId', () => {
  it('orders numeric ids as numbers and uuids as text', () => {
    expect([{ id: 10 }, { id: 9 }].sort(byId).map((r) => r.id)).toEqual([9, 10]);
    expect([{ id: B1 }, { id: P1 }].sort(byId).map((r) => r.id)).toEqual([P1, B1]);
  });
});

describe('buildBackupFiles', () => {
  const data = {
    tables: new Map<string, AnyRow[]>([
      ['companies', [{ id: B1, slug: 'acme', name: 'Acme, "Inc."' }]],
      ['review_queue', []],
    ]),
    productKeys: [{ id: P1, source: 'off', external_id: '0069', gtin: '00000000000069' }],
    filters: { companies: 'all', review_queue: 'status.neq.open' },
  };
  const at = new Date('2026-12-13T21:44:25.750Z');

  it('writes one NDJSON.gz per table, product keys, and the manifest last', () => {
    const { files, manifest } = buildBackupFiles(data, at, 'abc123');
    expect(files.map((f) => f.name)).toEqual([
      'companies.ndjson.gz',
      'review_queue.ndjson.gz',
      'product_keys.ndjson.gz',
      MANIFEST,
    ]);
    const companies = gunzipSync(files[0]!.body).toString('utf8');
    expect(companies).toBe(`${JSON.stringify(data.tables.get('companies')![0])}\n`);
    expect(gunzipSync(files[1]!.body).toString('utf8')).toBe('');
    expect(manifest).toMatchObject({
      format: 'sarvis-backup',
      exportedAt: '2026-12-13T21:44:25.750Z',
      gitSha: 'abc123',
    });
    expect(manifest.files.map((f) => [f.name, f.table, f.rows])).toEqual([
      ['companies.ndjson.gz', 'companies', 1],
      ['review_queue.ndjson.gz', 'review_queue', 0],
      ['product_keys.ndjson.gz', null, 1],
    ]);
    expect(manifest.files[0]!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.parse(Buffer.from(files[3]!.body).toString('utf8'))).toEqual(manifest);
  });

  it('round-trips rows through NDJSON', () => {
    const rows = [{ id: 1, s: 'line\nbreak', a: [1, 2], n: null }];
    const back = toNdjson(rows)
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as AnyRow);
    expect(back).toEqual(rows);
  });

  it('names the folder by UTC date', () => {
    expect(backupIdOf(new Date('2026-12-13T23:59:59-05:00'))).toBe('2026-12-14');
  });
});

describe('publishBackup', () => {
  function fakeStore(folders: string[]) {
    const objects = new Map<string, ExportFile>();
    for (const f of folders) objects.set(`${f}/${MANIFEST}`, {} as ExportFile);
    const store: ExportStore = {
      upload: async (path, file) => void objects.set(path, file),
      list: async (prefix) => {
        const names = new Set<string>();
        for (const key of objects.keys()) {
          if (prefix === '') names.add(key.split('/')[0]!);
          else if (key.startsWith(`${prefix}/`)) names.add(key.slice(prefix.length + 1));
        }
        return [...names];
      },
      remove: async (paths) => paths.forEach((p) => objects.delete(p)),
      publicUrl: (path) => path,
    };
    return { store, objects };
  }

  it('uploads the folder and keeps only the newest KEEP_BACKUPS', async () => {
    const old = Array.from({ length: KEEP_BACKUPS }, (_, i) => `2026-10-${String(i + 10)}`);
    const { store, objects } = fakeStore(old);
    const file: ExportFile = { name: MANIFEST, body: new Uint8Array(), contentType: 'x' };
    const { pruned, kept } = await publishBackup(store, [file], '2026-12-13');
    expect(pruned).toEqual(['2026-10-10']);
    expect(kept).toHaveLength(KEEP_BACKUPS);
    expect(kept[0]).toBe('2026-12-13');
    expect(objects.has('2026-10-10/manifest.json')).toBe(false);
    expect(objects.has('2026-12-13/manifest.json')).toBe(true);
  });
});
