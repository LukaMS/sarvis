import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { AnyRow } from '../db/query.ts';
import { restoreSql } from './restore.ts';
import { buildSeedFiles, nullDanglingLinks, readSeedDir, writeSeedDir } from './seed.ts';

const tables = () =>
  new Map<string, AnyRow[]>([
    ['sources', [{ id: 's1', key: 'fixture' }]],
    [
      'products',
      [
        {
          id: 'p2',
          name: 'B',
          ingestion_run_id: 'r-gone',
          reviewed_by: 'u1',
          merged_into_id: 'p1',
        },
        { id: 'p1', name: 'A', ingestion_run_id: 'r1', reviewed_by: null, merged_into_id: null },
      ],
    ],
    ['ingestion_runs', [{ id: 'r1', source_id: 's1' }]],
    ['ingestion_run_events', [{ id: 1, run_id: 'r1' }]],
    ['match_candidates', [{ id: 7, run_id: 'r-gone' }]],
  ]);

describe('nullDanglingLinks', () => {
  const out = nullDanglingLinks(tables());
  it('nulls links to rows the seed leaves out, and keeps the others', () => {
    const products = out.get('products')!;
    expect(products.find((p) => p.id === 'p2')).toMatchObject({
      ingestion_run_id: null,
      reviewed_by: null,
      merged_into_id: 'p1',
    });
    expect(products.find((p) => p.id === 'p1')?.ingestion_run_id).toBe('r1');
  });
  it('treats a loose run_id like any link, and a run-owned table as part of the row', () => {
    expect(out.get('match_candidates')![0]!.run_id).toBeNull();
    expect(out.get('ingestion_run_events')![0]!.run_id).toBe('r1');
  });
  it('leaves the input alone', () => {
    expect(tables().get('products')![0]!.reviewed_by).toBe('u1');
  });
});

describe('seed files', () => {
  it('are NDJSON in table order, with a manifest that counts and hashes them', () => {
    const { files, manifest } = buildSeedFiles(nullDanglingLinks(tables()));
    expect(manifest.files.map((f) => f.table)).toEqual([
      'sources',
      'ingestion_runs',
      'ingestion_run_events',
      'products',
      'match_candidates',
    ]);
    expect(files.at(-1)?.name).toBe('manifest.json');
    expect(manifest.replaceAll).toContain('sources');
    expect(manifest.files[0]).toMatchObject({ rows: 1, name: 'sources.ndjson' });
  });

  it('come out as the same bytes twice, and read back checked', () => {
    const a = buildSeedFiles(nullDanglingLinks(tables())).files;
    const b = buildSeedFiles(nullDanglingLinks(tables())).files;
    expect(a).toEqual(b);
    const dir = mkdtempSync(join(tmpdir(), 'sarvis-seed-'));
    writeSeedDir(dir, a);
    writeFileSync(join(dir, 'old.ndjson'), 'x\n');
    writeSeedDir(dir, a);
    expect(readdirSync(dir)).not.toContain('old.ndjson');
    const { tables: read } = readSeedDir(dir);
    expect(read.get('products')).toHaveLength(2);
    writeFileSync(join(dir, 'products.ndjson'), '{"id":"p9"}\n');
    expect(() => readSeedDir(dir)).toThrow(/sha256/);
  });

  it('are loaded with the replaced tables emptied and the sequences moved past the ids', () => {
    const sql = restoreSql(new Map([['review_queue', ['{"id":5}']]]), 'tg', ['sources']);
    expect(sql).toContain('delete from public.sources;');
    expect(sql).toContain('pg_get_serial_sequence');
    expect(sql.indexOf('delete from public.sources')).toBeLessThan(
      sql.indexOf('insert into _backup_rows'),
    );
  });
});
