import { type RecordKind, validateBatch } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import { SourceBlockedError } from '../../errors.ts';
import type { HttpClient, HttpResponse } from '../../http/client.ts';
import { createLogger } from '../../log.ts';
import { type RecordWriter, type RunOptions, runSource } from '../../runs/driver.ts';
import { createMemoryRunStore } from '../../runs/store.ts';
import type { SourceRow } from '../source.ts';
import { type GdeltReads, createGdeltSource } from './index.ts';
import {
  ENVELOPE_FORMAT,
  type GdeltCompany,
  MAX_PER_COMPANY,
  articleListUrl,
  normalizeUrl,
  parseAnswer,
  queryFor,
  recordsOf,
  seenAt,
  selectArticles,
  tidyTitle,
  windowFor,
} from './map.ts';
import { type CompanyNames, termsFor } from './terms.ts';

const NOW = new Date('2026-12-21T15:30:00Z');
const FETCHED_AT = '2026-12-21T15:30:05.000Z';
const silent = createLogger({}, () => {});

const names = (name: string, aliases: string[] = [], legalName: string | null = null) =>
  ({ name, legalName, aliases }) satisfies CompanyNames;
const company = (slug: string, name: string, aliases: string[] = []): GdeltCompany => ({
  id: `id-${slug}`,
  slug,
  ...names(name, aliases),
});

/** An article as the API lists it. */
const article = (n: number, o: Record<string, unknown> = {}) => ({
  url: `https://www.example.com/story-${n}`,
  url_mobile: '',
  title: `Story number ${n}`,
  seendate: `20261220T${String(23 - (n % 24)).padStart(2, '0')}0000Z`,
  socialimage: '',
  domain: 'example.com',
  language: 'English',
  sourcecountry: 'Canada',
  ...o,
});

describe('gdelt: what is searched per company', () => {
  it.each<[string, CompanyNames, string[]]>([
    ['drops the legal form', names('Saputo', ['Groupe Saputo', 'Saputo Inc.']), ['Saputo']],
    [
      'keeps the shortest distinctive form',
      names('The Coca-Cola Company', ['Coca-Cola', 'KO']),
      ['Coca-Cola'],
    ],
    ['a common word in its legal form', names('Metro', ['Metro Inc.']), ['Metro Inc']],
    [
      'a short common word too',
      names('Mars, Incorporated', ['Mars', 'Mars Inc.']),
      ['Mars Incorporated', 'Mars Inc'],
    ],
    ['a name of two common words', names('Empire Company'), ['Empire Company']],
    [
      'no brands or predecessors',
      names('Mondelez International', ['Cadbury', 'Christie', 'LU', 'Mondelez']),
      ['Mondelez'],
    ],
  ])('%s', (_, c, terms) => expect(termsFor(c)).toMatchObject({ terms, context: [] }));

  it('adds words from the trade to a common name with no better form', () => {
    expect(termsFor(names('Old Dutch'))).toMatchObject({
      terms: ['Old Dutch'],
      context: ['chips', 'snacks'],
    });
    expect(queryFor(names('Old Dutch'))).toMatch(/^"Old Dutch" \(chips OR snacks\) /);
  });

  it('says why an alias is not searched', () => {
    expect(termsFor(names('Costco', ['COST', 'Costco Wholesale'])).dropped).toEqual([
      { alias: 'COST', why: 'other_name' },
    ]);
    expect(termsFor(names('Metro', ['Metro Inc.'])).dropped).toEqual([
      { alias: 'Metro', why: 'common_word' },
    ]);
  });

  it('skips a company whose names mean something else', () => {
    expect(queryFor(names('Amazon', ['AMZN']))).toBeNull();
  });
});

describe('gdelt: the request', () => {
  it('asks for whole days, 3 months at most', () => {
    const iso = (since: string | null) => {
      const w = windowFor(NOW, since ? new Date(since) : null);
      return [w.start.toISOString().slice(0, 10), w.end.toISOString().slice(0, 10)];
    };
    expect(iso(null)).toEqual(['2026-09-23', '2026-12-21']);
    expect(iso('2026-12-14T09:00:00Z')).toEqual(['2026-12-13', '2026-12-21']);
    expect(iso('2026-01-01T00:00:00Z')).toEqual(['2026-09-23', '2026-12-21']);
  });

  it('carries the language and country limits', () => {
    const url = new URL(articleListUrl(queryFor(names('Saputo')) as string, windowFor(NOW, null)));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      query:
        '"Saputo" (sourcelang:english OR sourcelang:french) ' +
        '(sourcecountry:CA OR sourcecountry:US OR sourcecountry:UK)',
      mode: 'ArtList',
      format: 'json',
      sort: 'DateDesc',
      maxrecords: '250',
      startdatetime: '20260923000000',
      enddatetime: '20261221000000',
    });
  });
});

describe('gdelt: the answer', () => {
  it('reads broken JSON, and throws on a refusal', () => {
    expect(parseAnswer('{"articles":[{"title":"A \\B\u0009 \\"C\\""}]}')).toEqual({
      articles: [{ title: 'A \\B  "C"' }],
    });
    expect(() => parseAnswer('The specified phrase is too short.\n')).toThrow(
      'GDELT refused the query: The specified phrase is too short.',
    );
  });

  it('normalizes addresses', () => {
    expect(normalizeUrl('http://WWW.CBC.ca/news/A?utm_source=x&id=7&fbclid=1#top')).toBe(
      'https://www.cbc.ca/news/A?id=7',
    );
    expect(normalizeUrl('ftp://a.b/c')).toBeNull();
    expect(normalizeUrl('nonsense')).toBeNull();
  });

  it('tidies headlines and dates', () => {
    expect(tidyTitle(" Saputo ' s profit , sales rise ( again ) :  what next ? ")).toBe(
      "Saputo's profit, sales rise (again): what next?",
    );
    expect(tidyTitle('x'.repeat(600))).toHaveLength(500);
    expect(seenAt('20261215T101500Z')).toBe('2026-12-15T10:15:00Z');
    expect(seenAt('2026')).toBeNull();
  });

  it('keeps the newest 50, once each, and counts the rest', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      article(i, { seendate: `202612${String(20 - Math.floor(i / 6)).padStart(2, '0')}T120000Z` }),
    );
    const { articles, counts } = selectArticles({
      articles: [
        ...many.reverse(),
        article(1, { url: 'https://other.example/copy', seendate: '20261101T000000Z' }),
        article(900, { title: ' ' }),
        article(901, { language: 'Spanish' }),
      ],
    });
    expect(counts).toEqual({
      returned: 63,
      unusable: 2,
      repeated: 1,
      overCap: 10,
      kept: MAX_PER_COMPANY,
    });
    const dates = articles.map((a) => a.seenAt);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(selectArticles({}).articles).toEqual([]);
  });

  it('makes valid records, without a document that is stored already', () => {
    const env = {
      format: ENVELOPE_FORMAT,
      company: 'saputo',
      query: '"Saputo"',
      result: { articles: [article(1), article(2)] },
    } as const;
    const out = recordsOf(env, {
      fetchedAt: FETCHED_AT,
      requestUrl: 'https://api.gdeltproject.org/api/v2/doc/doc?query=x',
      known: new Set(['https://www.example.com/story-1']),
    });
    const docs = validateBatch('document', out.records);
    const links = validateBatch('article_candidate', out.batches?.[0]?.records ?? []);
    expect([docs.failures, links.failures]).toEqual([[], []]);
    expect(docs.valid).toMatchObject([
      {
        url_normalized: 'https://www.example.com/story-2',
        kind: 'news',
        title: 'Story number 2',
        domain: 'example.com',
        language: 'en',
        source_key: 'gdelt',
        source_url: 'https://www.example.com/story-2',
      },
    ]);
    expect(links.valid.map((l) => l.document_url_normalized)).toEqual([
      'https://www.example.com/story-1',
      'https://www.example.com/story-2',
    ]);
  });
});

describe('gdelt: a run', () => {
  const ROW: SourceRow = {
    id: 'src',
    key: 'gdelt',
    verdict: 'use',
    enabled: true,
    rate_limit_per_sec: 0.2,
  };
  const COMPANIES = [
    company('amazon', 'Amazon'),
    company('costco', 'Costco'),
    company('saputo', 'Saputo'),
  ];

  async function run(
    opts: Partial<RunOptions> = {},
    o: { busy?: number; reads?: Partial<GdeltReads> } = {},
  ) {
    const urls: URL[] = [];
    let busy = o.busy ?? 0;
    const http: HttpClient = {
      async request({ url }) {
        if (busy-- > 0) throw new SourceBlockedError(429, url);
        urls.push(new URL(url));
        return {
          url,
          status: 200,
          headers: {},
          body: JSON.stringify({ articles: [article(1), article(2)] }),
          fetchedAt: FETCHED_AT,
          cache: null,
        } as HttpResponse;
      },
      get: () => Promise.reject(new Error('unused')),
      stream: () => Promise.reject(new Error('unused')),
      download: () => Promise.reject(new Error('unused')),
    };
    const store = createMemoryRunStore({ sources: [ROW] });
    const written: { kind: RecordKind; records: unknown[] }[] = [];
    const writerOf = (kind: RecordKind): RecordWriter<RecordKind> => ({
      async upsert(records) {
        written.push({ kind, records });
        return { inserted: records.length, updated: 0, unchanged: 0, skipped_locked: 0 };
      },
    });
    const raws: string[] = [];
    const result = await runSource(
      createGdeltSource({
        now: () => NOW,
        busyWaitsMs: [0, 0],
        reads: {
          companies: async () => COMPANIES,
          lastRunAt: async () => new Date('2026-12-14T09:00:00Z'),
          hasArticles: async (id) => id === 'id-costco',
          knownDocuments: async () => new Set(),
          storedRaw: async () => null,
          ...o.reads,
        },
      }),
      { mode: 'full', trigger: 'cli', politenessDelayMs: 0, ...opts },
      {
        store,
        raw: () => ({
          store: async (_seq, input) => {
            raws.push(input.body);
            return { id: `00000000-0000-4000-8000-00000000000${raws.length}` };
          },
        }),
        writer: writerOf('document'),
        writerFor: writerOf,
        http,
        log: silent,
      },
    );
    return { result, urls, written, raws, events: store.events };
  }
  const starts = (urls: URL[]) => urls.map((u) => u.searchParams.get('startdatetime'));

  it('asks once per company and reports the skipped one', async () => {
    const { result, urls, written, raws, events } = await run();
    expect(result.status).toBe('completed');
    expect(urls.map((u) => u.searchParams.get('query')?.split(' (')[0])).toEqual([
      '"Costco"',
      '"Saputo"',
    ]);
    expect(raws).toHaveLength(2);
    expect(written.map((w) => [w.kind, w.records.length])).toEqual([
      ['document', 2],
      ['article_candidate', 2],
      ['document', 2],
      ['article_candidate', 2],
    ]);
    expect(events.find((e) => e.event_type === 'gdelt_articles')?.details).toMatchObject({
      companies: { costco: { kept: 2 }, saputo: { kept: 2 } },
      skipped: [{ company: 'amazon' }],
    });
  });

  it('covers the days since the last run, and 3 months for a company with no article', async () => {
    expect(starts((await run({ mode: 'delta' })).urls)).toEqual([
      '20261213000000',
      '20260923000000',
    ]);
    expect(starts((await run()).urls)).toEqual(['20260923000000', '20260923000000']);
  });

  it('takes the ready companies first in a sample', async () => {
    const { urls } = await run({ mode: 'sample', sampleSize: 1 });
    expect(urls.map((u) => u.searchParams.get('query')?.split(' (')[0])).toEqual(['"Costco"']);
  });

  it('does not store an answer it has, and names the file that holds it', async () => {
    const rawObjectId = '11111111-1111-4111-8111-111111111111';
    const { raws, written } = await run({}, { reads: { storedRaw: async () => rawObjectId } });
    expect(raws).toEqual([]);
    expect(written[0]?.records[0]).toMatchObject({ raw_object_id: rawObjectId });
  });

  it('waits out a 429 a few times, then stops', async () => {
    expect((await run({}, { busy: 2 })).result.status).toBe('completed');
    const stopped = await run({}, { busy: 99 });
    expect(stopped.result.status).toBe('failed');
    expect(stopped.written).toEqual([]);
  });
});
