// `run gdelt-gal` on lines of real Article List files (fixture.gal.ndjson: 12 from 2026-12-10 14:01 and 17 that
// name a company or look as if they do, from 2026-12-30 to 2027-01-01), and on made-up ones where a test needs
// a certain mix.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';

import { type RecordKind, validateBatch } from '@sarvis/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NetworkError, NotFoundError, SourceBlockedError } from '../../errors.ts';
import type { HttpClient } from '../../http/client.ts';
import { createLogger } from '../../log.ts';
import { type RecordWriter, type RunOptions, runSource } from '../../runs/driver.ts';
import { createMemoryRunStore } from '../../runs/store.ts';
import type { SourceRow } from '../source.ts';
import { type GalLine, FILES_PER_DAY, GAL_URL, fileUrl, readLines, stampsOf } from './files.ts';
import { type GalReads, createGalSource, daysOf } from './index.ts';
import { type FileCompany, type StoreBanner, nameIn, namesFor, wordsOf } from './names.ts';
import { type Outlets, countryOf, parseOutlets } from './outlets.ts';
import { type Envelope, cleanTitle, publisherOf, recordsOf, storiesOf } from './select.ts';

const FIXTURE = readFileSync(new URL('./fixture.gal.ndjson', import.meta.url), 'utf8');
const LIST = [
  'cbc.ca\tCA\tCanada',
  'citynews.ca\tCA\tCanada',
  'iheart.com\tUS\tUnited States',
  'grenadachronicle.com\tGJ\tGrenada',
  'herefordtimes.com\tUK\tUnited Kingdom',
  'perishablenews.com\tUS\tUnited States',
  'panow.com\tCA\tCanada',
  'mtlblog.com\tCA\tCanada',
  'droit-inc.com\tCA\tCanada',
  'wwd.com\tUS\tUnited States',
  'ky3.com\tUS\tUnited States',
  'cleveland19.com\tUS\tUnited States',
  'kfvs12.com\tUS\tUnited States',
  'wsbtv.com\tUS\tUnited States',
].join('\r\n');
const OUTLETS: Outlets = parseOutlets(LIST, 1);
const silent = createLogger({}, () => {});

const banner = (name: string, country = 'CA', names = [name]): StoreBanner => ({
  name,
  names,
  country,
});
const company = (slug: string, name: string, o: Partial<FileCompany> = {}): FileCompany => ({
  id: `id-${slug}`,
  slug,
  name,
  legalName: null,
  aliases: [],
  banners: [],
  ...o,
});
const EMPIRE = company('empire-company', 'Empire Company', {
  banners: [banner('Sobeys'), banner('Farm Boy', 'CA', ['Farm Boy', 'Farmboy']), banner('Safeway')],
});
const METRO = company('metro', 'Metro', {
  aliases: ['Metro Inc.'],
  banners: [banner('Food Basics'), banner('Jean Coutu')],
});
const COSTCO = company('costco', 'Costco', { banners: [banner('Costco')] });
const MAPLE_LEAF = company('maple-leaf-foods', 'Maple Leaf Foods');
const MARS = company('mars-incorporated', 'Mars, Incorporated');
const BIMBO = company('grupo-bimbo', 'Grupo Bimbo', { aliases: ['Bimbo'] });
const SAPUTO = company('saputo', 'Saputo', { legalName: 'SAPUTO INC.' });

const line = (n: number, o: Partial<GalLine> = {}): GalLine => ({
  file: '20261231120100',
  date: '2026-12-31T11:00:00.000Z',
  url: `https://www.example.com/story-${n}`,
  domain: 'example.com',
  outlet: 'Example',
  title: `Costco story ${n}`,
  desc: '',
  lang: 'en',
  country: 'US',
  ...o,
});

describe('gdelt-gal: outlets by country', () => {
  it('reads the list, subdomains included, and falls back to the address', () => {
    expect(countryOf('www.cbc.ca', OUTLETS)).toBe('CA');
    expect(countryOf('moose106.iheart.com', OUTLETS)).toBe('US');
    expect(countryOf('grenadachronicle.com', OUTLETS)).toBeNull();
    expect(countryOf('unlisted.ca', OUTLETS)).toBe('CA');
    expect(countryOf('unlisted.co.uk', OUTLETS)).toBe('UK');
    expect(countryOf('unlisted.com', OUTLETS)).toBeNull();
  });
  it('refuses a file that is not the list', () => {
    expect(() => parseOutlets('<html>Moved</html>')).toThrow(/only 0/);
  });
});

describe('gdelt-gal: a file', () => {
  it('keeps English and French lines from Canada, the US and the UK', () => {
    const { articles, lines, broken } = readLines(`${FIXTURE}not json\n`, 'F', OUTLETS);
    expect([lines, broken]).toEqual([30, 1]);
    expect(new Set(articles.map((a) => a.country))).toEqual(new Set(['CA', 'US', 'UK']));
    expect(articles.map((a) => a.domain)).not.toContain('causeur.fr');
    expect(articles.find((a) => a.domain === 'herefordtimes.com')).toMatchObject({
      file: 'F',
      title: 'Scottish life expectancy reaches record level',
      country: 'UK',
      lang: 'en',
    });
  });
  it('names the 192 files of a day', () => {
    const stamps = stampsOf('2026-12-10');
    expect(stamps).toHaveLength(FILES_PER_DAY);
    expect([stamps[0], stamps.at(-1)]).toEqual(['20261210000100', '20261210234700']);
  });
});

describe('gdelt-gal: what names a company', () => {
  const named = (c: FileCompany, title: string, desc = '', country: GalLine['country'] = 'CA') => {
    const hit = nameIn(wordsOf(title), wordsOf(desc), country, namesFor(c));
    return hit && (hit.weak ? 'weak' : hit.name);
  };

  it.each<[string, FileCompany, string, string, GalLine['country'], string | null]>([
    ['a distinctive name', COSTCO, 'Costco recalls meatballs', '', 'US', 'costco'],
    ['a common word alone', METRO, 'Metro lines reopen in Montreal', '', 'CA', 'weak'],
    ['a place, whatever it sells', METRO, 'Metro Vancouver grocery store', '', 'CA', null],
    [
      'a banner that needs no trade word',
      METRO,
      'Whitby gets Food Basics',
      '',
      'CA',
      'food basics',
    ],
    ['with its trade in the headline', METRO, 'Metro and other grocers report', '', 'CA', 'metro'],
    ['or in the description', METRO, 'Metro profit up', 'The supermarket chain …', 'CA', 'metro'],
    ['beside a rival', METRO, 'Will No Frills, Metro and Costco be open?', '', 'CA', 'metro'],
    ['the same abroad', METRO, 'Free groceries in metro Atlanta', '', 'US', null],
    ['in its legal form', METRO, 'Metro Inc. raises dividend', '', 'US', 'metro inc'],
    [
      'a name cut short',
      EMPIRE,
      'Dollarama beats as Empire falls short',
      'Empire Co. …',
      'CA',
      'empire',
    ],
    ['a hockey team', MAPLE_LEAF, 'Maple Leafs GM sends letter', '', 'CA', 'weak'],
    [
      'the food company',
      MAPLE_LEAF,
      'Maple Leaf Foods names a president',
      '',
      'CA',
      'maple leaf foods',
    ],
    ['a banner', EMPIRE, 'Sobeys opens a store in Halifax', '', 'CA', 'sobeys'],
    ['a banner that is a phrase', EMPIRE, 'The farm boy who became a senator', '', 'CA', 'weak'],
    ['the same, with its trade', EMPIRE, 'Recall at Farm Boy', '', 'CA', 'farm boy'],
    ['a recall', EMPIRE, 'Shop at Farm Boy? This meal was just recalled', '', 'CA', 'farm boy'],
    ['a banner abroad', EMPIRE, 'Safeway supermarket closes in Seattle', '', 'US', null],
    ['the same at home', EMPIRE, 'Safeway supermarket closes in Calgary', '', 'CA', 'safeway'],
    ['a planet', MARS, 'A rover finds water on Mars', '', 'US', 'weak'],
    ['beside another food maker', MARS, 'Nestlé, Mars and others sign pact', '', 'UK', 'mars'],
    ['an insult', BIMBO, 'Silly bimbo hosts a lecture', '', 'US', 'weak'],
    ['a strike', BIMBO, 'BIMBO BAKERIES TEAMSTERS LAUNCH ULP STRIKE', '', 'US', 'bimbo'],
    ['part of a word', COSTCO, 'Costcoville votes', '', 'US', null],
  ])('%s', (_, c, title, desc, country, want) => {
    expect(named(c, title, desc, country)).toBe(want);
  });
});

describe('gdelt-gal: stories', () => {
  it.each([
    ['Metro Vancouver | CBC News', 'CBC', 'cbc.ca', 'Metro Vancouver'],
    [
      'Police - Connect FM | Local | Dubois, PA',
      'Connect FM | Local | Dubois, PA',
      'connectradio.fm',
      'Police',
    ],
    ['Big win | Metro News', 'metro.co.uk', 'metro.co.uk', 'Big win'],
    [
      'Launches - Grenada Chronicle – Daily',
      'Grenada Chronicle – Daily Grenada',
      'g.com',
      'Launches',
    ],
    ['Costco - a history', 'Example', 'example.com', 'Costco - a history'],
    ['  Two   spaces ', '', 'example.com', 'Two spaces'],
  ])('takes the outlet off "%s"', (title, outlet, domain, want) => {
    expect(cleanTitle(title, outlet, domain)).toBe(want);
  });

  it('knows one publisher behind many addresses', () => {
    expect(
      ['moose106.iheart.com', 'iheart.com', 'news.bbc.co.uk', 'cbc.ca'].map(publisherOf),
    ).toEqual(['iheart.com', 'iheart.com', 'bbc.co.uk', 'cbc.ca']);
  });

  it('puts the most carried first, keeps a Canadian copy, and counts the rest', () => {
    const { stories, counts } = storiesOf([
      line(1, { date: '2026-12-31T11:30:00.000Z' }),
      line(2, { title: 'Costco recall' }),
      line(3, {
        title: 'Costco recall',
        domain: 'cbc.ca',
        country: 'CA',
        date: '2026-12-31T09:00:00Z',
      }),
      line(3, {
        title: 'Costco recall, updated',
        domain: 'cbc.ca',
        country: 'CA',
        date: '2026-12-31T08:00:00Z',
      }),
      line(4, { date: '2016-12-31T11:00:00.000Z' }),
      line(5, { url: 'not a link' }),
    ]);
    expect(stories.map((s) => [s.line.url.at(-1), s.publishers])).toEqual([
      ['3', 2],
      ['1', 1],
    ]);
    expect(counts).toEqual({
      named: 6,
      unusable: 1,
      notNews: 0,
      old: 1,
      repeated: 2,
      overCap: 0,
      kept: 2,
    });
  });

  it('leaves out pages that report nothing', () => {
    const { stories, counts } = storiesOf([
      line(1, { title: 'Costco Flyer Deals January 1st to 6th' }),
      line(2, { title: 'Costco (COST) Stock Price, News & Analysis' }),
      line(3, { title: 'Costco', url: 'https://example.com/tag/costco/' }),
      line(4, { title: 'Costco Wholesale', url: 'https://example.com/stocks/quote?Symbol=COST' }),
      line(5, { title: 'Costco stock price falls after a recall' }),
      line(6, { title: 'Costco Wholesale Stock Price and News' }),
      line(7, { title: 'Costco (NASDAQ:COST) Trading Up 2%', domain: 'www.dailypolitical.com' }),
    ]);
    expect([counts.notNews, stories.map((s) => s.line.url.at(-1))]).toEqual([6, ['5']]);
  });

  it('takes an old story for old, whatever date the file gives it', () => {
    const at = (url: string, domain = 'example.com') => line(1, { url, domain });
    const { counts } = storiesOf([
      at('https://example.com/2019/03/costco-opens/'),
      at('https://example.com/2026/11/costco-opens/'),
      at('https://example.com/2025/costco-opens/'),
      at('https://www.digbycourier.ca/costco-fires', 'www.digbycourier.ca'),
    ]);
    // November ended 30 days and 12 hours before the file.
    expect([counts.old, counts.kept]).toEqual([4, 0]);
    expect(storiesOf([at('https://example.com/2026/12/costco-opens/')]).counts.kept).toBe(1);
    expect(storiesOf([at('https://example.com/2026/costco-opens/')]).counts.kept).toBe(1);
  });

  it('keeps 50 of a big company', () => {
    const { stories, counts } = storiesOf(Array.from({ length: 70 }, (_, i) => line(i)));
    expect(stories).toHaveLength(70);
    expect(counts).toMatchObject({ kept: 50, overCap: 20 });
  });

  it('makes valid records, without a document that is stored already', () => {
    const { stories } = storiesOf([
      line(1, { date: '2026-12-31T15:00:00.000Z' }),
      line(2, { url: 'http://www.Example.com/story-2?utm_source=x#top', lang: 'fr' }),
    ]);
    const env: Envelope = {
      format: 'gdelt-gal/1',
      company: 'costco',
      names: [],
      from: '2026-12-31',
      to: '2026-12-31',
      stories,
    };
    const { records, batches } = recordsOf(env, {
      fetchedAt: '2027-01-01T00:00:00.000Z',
      known: new Set(['https://www.example.com/story-1']),
    });
    expect(validateBatch('document', records).failures).toEqual([]);
    expect(validateBatch('article_candidate', batches![0]!.records).failures).toEqual([]);
    expect(records).toEqual([
      expect.objectContaining({
        url_normalized: 'https://www.example.com/story-2',
        language: 'fr',
        source_key: 'gdelt-gal',
        method: 'import',
      }),
    ]);
    expect(batches![0]!.records).toHaveLength(2);
    expect(batches![0]!.records[0]).toMatchObject({
      company_slug: 'costco',
      source_url: fileUrl('20261231120100'),
    });
    // A date ahead of the file's is the outlet's time zone.
    const all = recordsOf(env, { fetchedAt: '2027-01-01T00:00:00.000Z' }).records;
    expect(all).toContainEqual(
      expect.objectContaining({ published_at: '2026-12-31T12:01:00.000Z' }),
    );
  });
});

describe('gdelt-gal: a run', () => {
  const NOW = new Date('2027-01-03T15:30:00Z');
  const ROW: SourceRow = {
    id: 'src',
    key: 'gdelt-gal',
    verdict: 'use',
    enabled: true,
    rate_limit_per_sec: 1,
  };
  let dayDir = '';
  beforeEach(() => void (dayDir = mkdtempSync(join(tmpdir(), 'gal-'))));
  afterEach(() => rmSync(dayDir, { recursive: true, force: true }));

  async function run(
    opts: Partial<RunOptions> = {},
    o: { reads?: Partial<GalReads>; answer?: (stamp: string) => Buffer | Error } = {},
  ) {
    const asked: string[] = [];
    const unused = () => Promise.reject(new Error('unused'));
    const http: HttpClient = {
      async stream({ url }) {
        const stamp = /(\d{14})\.gal/.exec(url)?.[1] ?? '';
        asked.push(stamp);
        // The real lines are in one file a day; the others are empty.
        const body = o.answer?.(stamp) ?? gzipSync(stamp.endsWith('120100') ? FIXTURE : '');
        if (body instanceof Error) throw body;
        return {
          url,
          status: 200,
          headers: {},
          fetchedAt: NOW.toISOString(),
          body: Readable.from([body]),
        };
      },
      request: unused,
      get: unused,
      download: unused,
    };
    const store = createMemoryRunStore({ sources: [ROW] });
    const written: { kind: RecordKind; records: Record<string, unknown>[] }[] = [];
    const writerOf = (kind: RecordKind): RecordWriter<RecordKind> => ({
      async upsert(records) {
        written.push({ kind, records: records as Record<string, unknown>[] });
        return { inserted: records.length, updated: 0, unchanged: 0, skipped_locked: 0 };
      },
    });
    const raws: string[] = [];
    const result = await runSource(
      createGalSource({
        now: () => NOW,
        dayDir,
        outlets: OUTLETS,
        retryDelayMs: 0,
        reads: {
          companies: async () => [EMPIRE, METRO, COSTCO, MAPLE_LEAF, SAPUTO],
          lastRunAt: async () => new Date('2027-01-01T09:00:00Z'),
          knownDocuments: async () => new Set(),
          storedRaw: async () => null,
          ...o.reads,
        },
      }),
      { mode: 'sample', sampleSize: 1, trigger: 'cli', politenessDelayMs: 0, ...opts },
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
    const days = [...new Set(asked.map((s) => s.slice(0, 8)))];
    return { result, asked, days, written, raws, events: store.events };
  }
  const titles = (w: Awaited<ReturnType<typeof run>>['written']) =>
    w.filter((x) => x.kind === 'document').map((x) => x.records.map((r) => r.title));

  it('reads whole days, newest first', () => {
    expect(daysOf(NOW, null)).toHaveLength(89);
    expect(daysOf(NOW, null, 2)).toEqual(['2027-01-02', '2027-01-01']);
    expect(daysOf(NOW, new Date('2027-01-01T23:00:00Z'))).toEqual(['2027-01-02', '2027-01-01']);
    expect(daysOf(NOW, new Date('2027-01-03T01:00:00Z'))).toEqual([]);
  });

  it('keeps what names a company in a real file, and nothing else', async () => {
    const { result, asked, written, raws, events } = await run();
    expect(result.status).toBe('completed');
    expect(asked).toHaveLength(FILES_PER_DAY);
    expect(titles(written)).toEqual([
      // Farm Boy's recall is on a coupon site, which isn't news.
      [
        'I compared the price of my toiletries at Jean Coutu, Pharmaprix and Uniprix — One was cheaper',
      ],
      [
        "What's Open On New Year's Day 2027? Walmart, Costco, Restaurants And More",
        'Costco recalls meatballs sold in multiple states',
        'Costco to Pay $15M in Class Action Labor Settlement',
      ],
      ['Maple Leaf Foods Announces the Sudden Passing of President and COO Adam Grogan'],
    ]);
    // One file per company that has something; only the lines that name it are in it.
    expect(raws.map((r) => (JSON.parse(r) as Envelope).company)).toEqual([
      'metro',
      'costco',
      'maple-leaf-foods',
    ]);
    expect(raws.join()).not.toContain('Ebola');
    expect(events.find((e) => e.event_type === 'gdelt_gal_articles')?.details).toMatchObject({
      days: 1,
      files: FILES_PER_DAY,
      companies: { costco: { kept: 3, repeated: 4 }, saputo: { kept: 0, weak: 1 } },
    });
  });

  it('covers the days since the last run began', async () => {
    const { days } = await run({ mode: 'delta', sampleSize: null });
    expect(days).toEqual(['20270102', '20270101']);
  });

  it('does nothing when it ran earlier the same day, unless it is a full run', async () => {
    const o = {
      reads: { lastRunAt: async () => new Date('2027-01-03T01:00:00Z') },
      // Ends the run at its first file.
      answer: () => new SourceBlockedError(403, GAL_URL),
    };
    const delta = await run({ mode: 'delta', sampleSize: null }, o);
    expect([delta.result.status, delta.asked.length]).toEqual(['completed', 0]);
    const full = await run({ mode: 'full', sampleSize: null }, o);
    expect([full.result.status, full.asked.length]).toEqual(['failed', 1]);
  });

  it('throws away kept days it will not need again, and nothing else', async () => {
    const files = ['2026-10-05.v1.json.gz', '2026-10-06.v1.json.gz', 'notes.txt'];
    for (const f of files) writeFileSync(join(dayDir, f), '');
    await run();
    expect(readdirSync(dayDir)).toEqual([...files.slice(1, 2), '2027-01-02.v1.json.gz', files[2]]);
  });

  it('goes on where a stopped run was: a finished day is not read again', async () => {
    const first = await run(
      { sampleSize: 2 },
      {
        answer: (s) => (s === '20270101120100' ? new NetworkError('down') : gzipSync('')),
      },
    );
    expect(first.result.status).toBe('completed_with_errors');
    expect(readdirSync(dayDir)).toEqual(['2027-01-02.v1.json.gz']);
    const second = await run({ sampleSize: 2 });
    expect([second.result.status, second.days]).toEqual(['completed', ['20270101']]);
  });

  it('takes a missing file as normal, and a day without most of them as not there yet', async () => {
    const without = (share: number) => (s: string) =>
      Number(s.slice(8, 10)) < 24 * share ? new NotFoundError('404') : gzipSync('');
    expect((await run({}, { answer: without(0.25) })).result.status).toBe('completed');
    rmSync(dayDir, { recursive: true, force: true });
    const { result, events } = await run({}, { answer: without(0.75) });
    expect(result.status).toBe('completed_with_errors');
    expect(events.map((e) => e.message).join()).toContain('GDELT has 48 of the 192 files');
  });

  it('asks again for a file that came broken', async () => {
    const asks: string[] = [];
    const { result, asked } = await run(
      {},
      {
        answer: (stamp) => {
          const nth = asks.push(stamp) && asks.filter((a) => a === stamp).length;
          return stamp.endsWith('120100') && nth < 3 ? Buffer.from('half') : gzipSync('');
        },
      },
    );
    expect([result.status, asked.length]).toEqual(['completed', FILES_PER_DAY + 2]);
  });

  it('does not store a file it has, and names it on the records', async () => {
    const rawObjectId = '11111111-1111-4111-8111-111111111111';
    const { raws, written } = await run({}, { reads: { storedRaw: async () => rawObjectId } });
    expect(raws).toEqual([]);
    expect(written[0]?.records[0]).toMatchObject({ raw_object_id: rawObjectId });
  });
});
