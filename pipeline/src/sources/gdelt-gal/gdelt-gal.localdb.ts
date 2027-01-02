// Local-stack check for `run gdelt-gal` (P7.60): a day of stubbed files is read three times on the local stack,
// under the real `gdelt-gal` source row, the seeded scoring list and its banners. The second run must write
// nothing: no document, no candidate, no raw file. Then an article that `run gdelt` stored and a decided
// candidate must survive a third run. Removes what it wrote.
//
//   node scripts/local-stack.mjs node node_modules/vitest/vitest.mjs run --root pipeline \
//     --config vitest.local.config.ts src/sources/gdelt-gal/gdelt-gal.localdb.ts
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getServiceClient } from '../../db/client.ts';
import { writerFor } from '../../db/writers/index.ts';
import type { HttpClient } from '../../http/client.ts';
import { createLogger } from '../../log.ts';
import { RAW_BUCKET } from '../../raw/store.ts';
import { runSource, storageRawWriter } from '../../runs/driver.ts';
import { createSupabaseRunStore } from '../../runs/store.ts';
import { createGalSource, galReads } from './index.ts';
import { parseOutlets } from './outlets.ts';

const HOST = 'p760-check.example';
const NOW = new Date('2026-12-21T15:30:00Z');
const quiet = createLogger({}, (level, line) => {
  if (level === 'error') process.stderr.write(line + '\n');
});

const article = (path: string, title: string) =>
  JSON.stringify({
    date: '2026-12-20T11:30:00.000Z',
    url: `http://${HOST}/${path}?utm_source=gal`,
    domain: HOST,
    outletName: 'P760 Check',
    title: `${title} - P760 Check`,
    desc: '',
    lang: 'en',
  });
/** Walmart's, one it shares with Empire through Sobeys' banner IGA, one only IGA is in, and no one's. */
const FILE = [
  article('walmart', 'Walmart opens a store'),
  article('both', 'Walmart and IGA stores settle'),
  article('iga', 'IGA supermarket opens in Laval'),
  article('metro', 'Metro Vancouver gets snow'),
].join('\n');

const unused = () => Promise.reject(new Error('unused'));
const http: HttpClient = {
  async stream({ url }) {
    return {
      url,
      status: 200,
      headers: {},
      fetchedAt: NOW.toISOString(),
      body: Readable.from([gzipSync(url.includes('20261220120100') ? FILE : '')]),
    };
  },
  request: unused,
  get: unused,
  download: unused,
};

describe('gdelt-gal three times on the local stack', () => {
  const db = getServiceClient();
  const runIds: string[] = [];

  const documents = async () => {
    const { data, error } = await db
      .from('documents')
      .select('id, url_normalized, title, kind, source_id, method')
      .eq('domain', HOST)
      .order('url_normalized');
    if (error) throw new Error(error.message);
    return data;
  };
  const candidates = async () => {
    const ids = (await documents()).map((d) => d.id);
    const { data, error } = await db
      .from('article_candidates')
      .select('*, companies!inner(slug), documents!inner(url_normalized)')
      .in('document_id', ids)
      .order('id');
    if (error) throw new Error(error.message);
    return data;
  };
  const run = async () => {
    const result = await runSource(
      createGalSource({
        now: () => NOW,
        dayDir: null,
        outlets: parseOutlets(`${HOST}\tCA\tCanada`, 1),
      }),
      { mode: 'sample', sampleSize: 1, trigger: 'cli' },
      {
        store: createSupabaseRunStore(db),
        raw: storageRawWriter(db),
        writer: writerFor(db, 'document'),
        writerFor: (kind) => writerFor(db, kind),
        http,
        log: quiet,
      },
    );
    runIds.push(result.runId);
    const raws = await db.from('raw_objects').select('id').eq('run_id', result.runId);
    return { ...result, raws: raws.data?.length };
  };

  async function cleanup() {
    const errors: string[] = [];
    const note = (e: { message: string } | null) => e && errors.push(e.message);
    // Candidates go with their document (on delete cascade).
    note((await db.from('documents').delete().eq('domain', HOST)).error);
    if (runIds.length > 0) {
      const raws = await db.from('raw_objects').select('storage_path').in('run_id', runIds);
      const keys = (raws.data ?? []).map((r) => r.storage_path.slice(RAW_BUCKET.length + 1));
      if (keys.length > 0) note((await db.storage.from(RAW_BUCKET).remove(keys)).error);
      note((await db.from('ingestion_runs').delete().in('id', runIds)).error);
    }
    return errors;
  }

  beforeAll(async () => expect(await cleanup()).toEqual([]));
  afterAll(async () => expect(await cleanup()).toEqual([]));

  it('reads the banners a grocer runs through its approved links', async () => {
    const list = await galReads(db).companies();
    const names = (slug: string) =>
      list.find((c) => c.slug === slug)?.banners.map((b) => b.name) ?? [];
    expect(names('empire-company')).toEqual(expect.arrayContaining(['IGA']));
    expect(names('metro')).toContain('Jean Coutu');
    expect(names('the-coca-cola-company')).toEqual([]);
  });

  it('writes once, then nothing, and leaves stored and decided rows alone', async () => {
    const { data: sources } = await db
      .from('sources')
      .select('id, key')
      .in('key', ['gdelt', 'gdelt-gal']);
    const sourceId = (key: string) => sources?.find((s) => s.key === key)?.id as string;
    // `run gdelt` found this one first.
    const stored = {
      url: `http://${HOST}/walmart`,
      url_normalized: `https://${HOST}/walmart`,
      kind: 'news',
      title: 'As the search gave it',
      domain: HOST,
      source_id: sourceId('gdelt'),
      source_url: `http://${HOST}/walmart`,
      fetched_at: '2026-12-20T12:00:00Z',
      method: 'api',
      method_version: 'gdelt-articles@1.0.0',
    };
    expect((await db.from('documents').insert(stored)).error).toBeNull();

    const first = await run();
    expect(first).toMatchObject({ status: 'completed', raws: 2 });
    // 2 new documents and 4 links.
    expect(first.counts).toMatchObject({ inserted: 6, invalid: 0 });
    expect(await documents()).toMatchObject([
      {
        title: 'Walmart and IGA stores settle',
        source_id: sourceId('gdelt-gal'),
        method: 'import',
      },
      { title: 'IGA supermarket opens in Laval', kind: 'news' },
      { title: 'As the search gave it', source_id: sourceId('gdelt'), method: 'api' },
    ]);
    const links = await candidates();
    const pairs = links.map(
      (l) => `${l.companies.slug} ${l.documents.url_normalized.split('/').at(-1)}`,
    );
    expect(pairs.sort()).toEqual([
      'empire-company both',
      'empire-company iga',
      'walmart both',
      'walmart walmart',
    ]);
    for (const l of links) {
      expect(l).toMatchObject({ outcome: null, source_id: sourceId('gdelt-gal') });
      expect(l.raw_object_id).not.toBeNull();
      expect(l.source_url).toContain('/gal/20261220120100.gal.json.gz');
    }

    const second = await run();
    expect(second).toMatchObject({ status: 'completed', raws: 0 });
    expect(second.counts).toMatchObject({ inserted: 0, updated: 0, unchanged: 4 });
    expect(await candidates()).toEqual(links);

    const decided = { outcome: 'not_relevant', decided_at: '2026-12-21T00:00:00+00:00' };
    const id = links[0]?.id as number;
    expect((await db.from('article_candidates').update(decided).eq('id', id)).error).toBeNull();
    expect((await run()).counts).toMatchObject({ inserted: 0, updated: 0 });
    expect((await candidates()).find((l) => l.id === id)).toMatchObject(decided);
  });
});
