// Local-stack check for `run gdelt` (P7.23): the source runs twice on the local stack against a stubbed API,
// under the real `gdelt` source row and the seeded scoring list. The second run must write nothing: no
// document, no candidate, no raw file. Then a decided candidate must survive a third run. Removes what it wrote.
//
//   node scripts/local-stack.mjs node node_modules/vitest/vitest.mjs run --root pipeline \
//     --config vitest.local.config.ts src/sources/gdelt/gdelt.localdb.ts
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getServiceClient } from '../../db/client.ts';
import { writerFor } from '../../db/writers/index.ts';
import type { HttpClient, HttpResponse } from '../../http/client.ts';
import { createLogger } from '../../log.ts';
import { RAW_BUCKET } from '../../raw/store.ts';
import { runSource, storageRawWriter } from '../../runs/driver.ts';
import { createSupabaseRunStore } from '../../runs/store.ts';
import { createGdeltSource } from './index.ts';

const HOST = 'p723-check.example';
const quiet = createLogger({}, (level, line) => {
  if (level === 'error') process.stderr.write(line + '\n');
});

/** Two articles per query; the second is the same for every company. */
const http: HttpClient = {
  async request({ url }) {
    const query = new URL(url).searchParams.get('query') ?? '';
    // Every article must name its company in the headline: the first words of the query do.
    const named = query.replace(/ \(?source.*/, '');
    const own = [...query].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    const item = (path: string, title: string) => ({
      url: `http://${HOST}/${path}?utm_source=gdelt`,
      title,
      seendate: '20261220T120000Z',
      domain: HOST,
      language: 'English',
      sourcecountry: 'Canada',
    });
    return {
      url,
      status: 200,
      headers: {},
      body: JSON.stringify({
        articles: [item(`${own}`, `Story ${own}: ${named}`), item('all', `Shared: ${named}`)],
      }),
      fetchedAt: new Date().toISOString(),
      cache: null,
    } as HttpResponse;
  },
  get: () => Promise.reject(new Error('unused')),
  stream: () => Promise.reject(new Error('unused')),
  download: () => Promise.reject(new Error('unused')),
};

describe('gdelt twice on the local stack', () => {
  const db = getServiceClient();
  const runIds: string[] = [];

  const documents = async () => {
    const { data, error } = await db
      .from('documents')
      .select('id, kind, source_id, domain, summary')
      .eq('domain', HOST);
    if (error) throw new Error(error.message);
    return data;
  };
  const candidates = async () => {
    const ids = (await documents()).map((d) => d.id);
    const { data, error } = await db.from('article_candidates').select('*').in('document_id', ids);
    if (error) throw new Error(error.message);
    return data;
  };
  const run = async () => {
    const result = await runSource(
      createGdeltSource(),
      { mode: 'sample', sampleSize: 3, trigger: 'cli', politenessDelayMs: 0 },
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

  /** The search is out of use (P7.60), so its row is on for this check only. */
  const use = async (enabled: boolean) =>
    (await db.from('sources').update({ enabled }).eq('key', 'gdelt')).error;

  beforeAll(async () => {
    expect(await cleanup()).toEqual([]);
    expect(await use(true)).toBeNull();
  });
  afterAll(async () => {
    expect(await use(false)).toBeNull();
    expect(await cleanup()).toEqual([]);
  });

  it('writes once, then nothing, and leaves a decided candidate alone', async () => {
    const first = await run();
    expect(first).toMatchObject({ status: 'completed', raws: 3 });
    // 3 companies: 3 stories of their own and the shared one, 6 links.
    expect(first.counts).toMatchObject({ inserted: 10, invalid: 0 });
    const docs = await documents();
    expect(docs).toHaveLength(4);
    const { data: source } = await db.from('sources').select('id').eq('key', 'gdelt').single();
    for (const d of docs) {
      expect(d).toMatchObject({ kind: 'news', source_id: source?.id, summary: null });
    }
    const links = await candidates();
    expect(links).toHaveLength(6);
    for (const l of links) {
      expect(l).toMatchObject({ outcome: null, method: 'api', source_id: source?.id });
      expect(l.raw_object_id).not.toBeNull();
      expect(l.source_url).toContain('api.gdeltproject.org');
    }

    const second = await run();
    expect(second).toMatchObject({ status: 'completed', raws: 0 });
    expect(second.counts).toMatchObject({ inserted: 0, updated: 0, unchanged: 6 });
    expect(await candidates()).toEqual(links);

    const decided = { outcome: 'not_relevant', decided_at: '2026-12-21T00:00:00+00:00' };
    const id = links[0]?.id as number;
    expect((await db.from('article_candidates').update(decided).eq('id', id)).error).toBeNull();
    expect((await run()).counts).toMatchObject({ inserted: 0, updated: 0 });
    expect((await candidates()).find((l) => l.id === id)).toMatchObject(decided);
  });
});
