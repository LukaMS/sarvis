// `run gdelt` on answers saved from the real API on 2026-12-21 (fixture.answers.json: "Walmart" over a week,
// "Saputo" and "Costco" over two, and the coverage of 3 months), all from an evening when GDELT searched only a
// part of its index, and on made-up articles where a test needs a certain mix.
import { readFileSync } from 'node:fs';

import { type RecordKind, validateBatch } from '@sarvis/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NetworkError, SourceBlockedError } from '../../errors.ts';
import { type HttpClient, type HttpResponse, createHttpClient } from '../../http/client.ts';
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
  coverageOf,
  coverageUrl,
  normalizeUrl,
  parseAnswer,
  queryFor,
  recordsOf,
  seenAt,
  selectArticles,
  tidyTitle,
  windowFor,
} from './map.ts';
import { type CompanyNames, headlineNames, termsFor, titleNames } from './terms.ts';

const NOW = new Date('2026-12-21T15:30:00Z');
const ANSWERS = JSON.parse(
  readFileSync(new URL('./fixture.answers.json', import.meta.url), 'utf8'),
) as Record<'walmart' | 'saputo' | 'costco' | 'coverage', unknown>;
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
  title: `Costco and Agropur, story ${n}`,
  seendate: `20261220T${String(23 - (n % 24)).padStart(2, '0')}0000Z`,
  socialimage: '',
  domain: 'example.com',
  language: 'English',
  sourcecountry: 'Canada',
  ...o,
});

describe('gdelt: what is searched per company', () => {
  it.each<[string, CompanyNames, string[]]>([
    ['drops the legal form', names('Agropur', [], 'AGROPUR INC.'), ['Agropur']],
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
    [
      'a grocer by its short name',
      names('Loblaw Companies', ['Loblaw Companies Ltd.']),
      ['Loblaw'],
    ],
    [
      'a phrase that is a common word',
      names('Whole Foods Market', ['Whole Foods']),
      ['Whole Foods Market'],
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

  it('asks for the spellings GDELT may have indexed', () => {
    expect(queryFor(names("Nature's Path"))).toMatch(
      /^\("Nature's Path" OR "Natures Path" OR "Nature Path"\) /,
    );
    expect(queryFor(names('Nestlé'))).toMatch(/^\("Nestlé" OR "Nestle"\) /);
    expect(headlineNames(names("Bob's Red Mill"))).toEqual(['bobs red mill', 'bob red mill']);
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
    expect(iso('2026-12-14T09:00:00Z')).toEqual(['2026-12-07', '2026-12-21']);
    expect(iso('2026-01-01T00:00:00Z')).toEqual(['2026-09-23', '2026-12-21']);
  });

  it('carries the language and country limits', () => {
    const url = new URL(articleListUrl(queryFor(names('Costco')) as string, windowFor(NOW, null)));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      query:
        '"Costco" (sourcelang:english OR sourcelang:french) ' +
        '(sourcecountry:CA OR sourcecountry:US OR sourcecountry:UK)',
      mode: 'ArtList',
      format: 'json',
      sort: 'HybridRel',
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
    expect(tidyTitle('U . S . stock up $1 . 8 billion , No . 1 in L . A . ')).toBe(
      'U.S. stock up $1.8 billion, No. 1 in L.A.',
    );
    expect(
      tidyTitle('Coca - Cola aids Co - op after 8 - year - old finds 5 - cent coin - CBC'),
    ).toBe('Coca-Cola aids Co-op after 8-year-old finds 5-cent coin - CBC');
    expect(tidyTitle('x'.repeat(600))).toHaveLength(500);
    expect(seenAt('20261215T101500Z')).toBe('2026-12-15T10:15:00Z');
    expect(seenAt('2026')).toBeNull();
  });

  it('keeps the newest 50, once each, and counts the rest', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      article(i, { seendate: `202612${String(20 - Math.floor(i / 6)).padStart(2, '0')}T120000Z` }),
    );
    const { articles, counts } = selectArticles(
      {
        articles: [
          ...many.reverse(),
          article(1, { url: 'https://other.example/copy', seendate: '20261101T000000Z' }),
          article(900, { title: ' ' }),
          article(901, { language: 'Spanish' }),
          article(902, { title: 'What is open on Christmas Day' }),
        ],
      },
      ['costco'],
    );
    expect(counts).toEqual({
      returned: 64,
      unusable: 2,
      notNamed: 1,
      repeated: 1,
      overCap: 10,
      kept: MAX_PER_COMPANY,
    });
    const dates = articles.map((a) => a.seenAt);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(selectArticles({}, ['costco']).articles).toEqual([]);
  });

  it('drops passing mentions in a real answer', () => {
    const walmart = selectArticles(ANSWERS.walmart, headlineNames(names('Walmart')));
    expect(walmart.counts.returned).toBe(55);
    expect(walmart.articles.length).toBeGreaterThan(0);
    for (const a of walmart.articles) expect(a.title).toMatch(/walmart/i);
    const titles = selectArticles(ANSWERS.costco, headlineNames(names('Costco'))).articles;
    expect(titles.map((a) => a.title)).toEqual([
      'Costco, Sprouts competition forces Bay Area butcher to close',
      'The Costco Return Policy That Sam Club Simply Cant Beat',
      '8 Costco Side Dishes Shoppers Say Are Worth Buying Again and Again',
      'Woman Humiliated After Waiting Outside Costco in Cold Demands Executive Membership',
    ]);
    const saputo = selectArticles(ANSWERS.saputo, headlineNames(names('Saputo', ['Saputo Inc.'])));
    expect(saputo.articles).toEqual([
      {
        url: expect.stringContaining('tickerreport.com'),
        urlNormalized: expect.stringMatching(/^https:/),
        title: 'Saputo Q2 Earnings Call Highlights',
        domain: 'tickerreport.com',
        seenAt: '2026-11-09T00:30:00Z',
        language: 'en',
      },
    ]);
  });

  it('knows a headline by the short name too', () => {
    const named = (title: string, c: CompanyNames) => titleNames(title, headlineNames(c));
    expect(named('Sobeys owner Empire raises its dividend', names('Empire Company'))).toBe(true);
    expect(named("Hershey's raises prices", names('The Hershey Company'))).toBe(true);
    expect(named('Metro strike ends in Toronto', names('Metro', ['Metro Inc.']))).toBe(true);
    expect(named('Lindt recalls bars', names('Lindt & Sprüngli', ['Lindt']))).toBe(true);
    expect(named('Coca - Cola moves bottling', names('The Coca-Cola Company'))).toBe(true);
    const wholeFoods = names('Whole Foods Market', ['Whole Foods']);
    expect(named('Whole Foods cuts prices', wholeFoods)).toBe(true);
    expect(named('Eat whole grains', wholeFoods)).toBe(false);
    expect(named('Metropolitan news', names('Metro', ['Metro Inc.']))).toBe(false);
  });

  it('makes valid records, without a document that is stored already', () => {
    const env = {
      format: ENVELOPE_FORMAT as typeof ENVELOPE_FORMAT,
      company: 'agropur',
      query: '"Agropur"',
      names: ['agropur'],
      result: { articles: [article(1), article(2)] },
    };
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
        title: 'Costco and Agropur, story 2',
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

describe('gdelt: coverage', () => {
  const window = windowFor(NOW, null);
  const days = (n: number) => ({
    timeline: [
      {
        data: Array.from({ length: n }, (_, i) => ({
          date: `${new Date(window.start.getTime() + i * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '')}T000000Z`,
          value: 900,
          norm: 200_000,
        })),
      },
    ],
  });

  it('asks how much GDELT holds per day of the window', () => {
    const url = new URL(coverageUrl(window));
    expect(url.searchParams.get('mode')).toBe('TimelineVolRaw');
    expect(url.searchParams.get('startdatetime')).toBe('20260923000000');
  });

  it('tells a partial index from a whole one', () => {
    expect(coverageOf(ANSWERS.coverage, window)).toEqual({
      days: 1,
      of: 89,
      articles: 2301,
      ok: false,
    });
    expect(coverageOf({}, window)).toMatchObject({ days: 0, ok: false });
    expect(coverageOf(days(90), window)).toMatchObject({ days: 89, ok: true });
    expect(coverageOf(days(71), window).ok).toBe(true);
    expect(coverageOf(days(40), window).ok).toBe(false);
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
    company('agropur', 'Agropur'),
  ];

  /** Articles on every day from the window's start to NOW. */
  function wholeCoverage(start: string) {
    const from = Date.parse(`${start.slice(0, 4)}-${start.slice(4, 6)}-${start.slice(6, 8)}`);
    const data = [];
    for (let t = from; t < NOW.getTime(); t += 86_400_000)
      data.push({
        date: new Date(t).toISOString().slice(0, 10).replace(/-/g, ''),
        value: 9,
        norm: 99,
      });
    return { timeline: [{ data }] };
  }

  async function run(
    opts: Partial<RunOptions> = {},
    o: {
      busy?: number;
      partial?: boolean;
      reads?: Partial<GdeltReads>;
      http?: HttpClient;
    } = {},
  ) {
    const urls: URL[] = [];
    let busy = o.busy ?? 0;
    const http: HttpClient = {
      async request({ url }) {
        if (busy-- > 0)
          throw busy % 2 ? new SourceBlockedError(429, url) : new NetworkError('timeout');
        if (url.includes('TimelineVolRaw')) {
          const at = new URL(url).searchParams;
          const body = o.partial ? ANSWERS.coverage : wholeCoverage(at.get('startdatetime') ?? '');
          return {
            url,
            status: 200,
            headers: {},
            body: JSON.stringify(body),
            fetchedAt: FETCHED_AT,
            cache: null,
          };
        }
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
        http: o.http ?? http,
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
      '"Agropur"',
    ]);
    expect(raws).toHaveLength(2);
    expect(written.map((w) => [w.kind, w.records.length])).toEqual([
      ['document', 2],
      ['article_candidate', 2],
      ['document', 2],
      ['article_candidate', 2],
    ]);
    expect(events.find((e) => e.event_type === 'gdelt_articles')?.details).toMatchObject({
      companies: { costco: { kept: 2 }, agropur: { kept: 2 } },
      skipped: [{ company: 'amazon' }],
    });
  });

  it('covers the days since the last run, and 3 months for a company with no article', async () => {
    expect(starts((await run({ mode: 'delta' })).urls)).toEqual([
      '20261207000000',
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

  it('stops a full or delta run when GDELT answers only in part, but not a sample', async () => {
    for (const mode of ['full', 'delta'] as const) {
      const { result, written, urls } = await run({ mode }, { partial: true });
      expect(result.status).toBe('failed');
      expect(result.errorSummary).toContain('its index is only partly available');
      expect([written, urls]).toEqual([[], []]);
    }
    const sample = await run({ mode: 'sample', sampleSize: 3 }, { partial: true });
    expect(sample.result.status).toBe('completed');
    expect(sample.urls.map((u) => u.hash)).toEqual(['#partial', '#partial']);
  });

  it('waits out a 429 or a failed connection a few times, then stops', async () => {
    expect((await run({}, { busy: 2 })).result.status).toBe('completed');
    const stopped = await run({}, { busy: 99 });
    expect(stopped.result.status).toBe('failed');
    expect(stopped.written).toEqual([]);
  });

  describe('robots.txt, through the real client', () => {
    afterEach(() => vi.unstubAllGlobals());

    /** A sample of one company; `robots` is what each robots.txt request gets, the last one repeated. */
    async function withRobots(robots: (Response | 'dropped')[]) {
      const sent: string[] = [];
      vi.stubGlobal('fetch', async (input: URL) => {
        const url = new URL(input);
        sent.push(url.pathname);
        if (url.pathname === '/robots.txt') {
          const next = robots.length > 1 ? robots.shift() : robots[0];
          if (next instanceof Response) return next.clone();
          throw new DOMException('timed out', 'TimeoutError');
        }
        return Response.json(
          url.searchParams.get('mode') === 'TimelineVolRaw'
            ? wholeCoverage(url.searchParams.get('startdatetime') ?? '')
            : { articles: [article(1)] },
        );
      });
      const http = createHttpClient({ cache: null, log: silent });
      const { result, written } = await run({ mode: 'sample', sampleSize: 1 }, { http });
      return { result, written, sent };
    }
    const QUESTION = '/api/v2/doc/doc';

    it('gives a connection 30 seconds, robots.txt included, within the 60 of a request', async () => {
      const source = createGdeltSource();
      expect(source.connectTimeoutMs).toBe(30_000);
      expect(source.timeoutMs).toBeGreaterThan(source.connectTimeoutMs ?? Infinity);
    });

    it('waits and asks again when it was unreachable, then goes on', async () => {
      const { result, sent } = await withRobots(['dropped', new Response(null, { status: 404 })]);
      expect(result.status).toBe('completed');
      expect(sent).toEqual(['/robots.txt', '/robots.txt', QUESTION, QUESTION]);
    }, 20_000);

    it('stops without a question when it stays unreachable', async () => {
      const { result, written, sent } = await withRobots(['dropped']);
      expect(result.status).toBe('failed');
      expect(result.errorSummary).toContain('robots.txt unreachable');
      expect(sent).toEqual(['/robots.txt', '/robots.txt', '/robots.txt']);
      expect(written).toEqual([]);
    }, 20_000);

    it('stops at once when it disallows the path', async () => {
      const { result, sent } = await withRobots([new Response('User-agent: *\nDisallow: /api/')]);
      expect(result.status).toBe('failed');
      expect(result.errorSummary).toContain('robots.txt disallows');
      expect(sent).toEqual(['/robots.txt']);
    }, 20_000);
  });
});
