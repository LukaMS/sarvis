// WBA company pages on fixtures saved from real responses (worldbenchmarkingalliance.org, 2026-12-21;
// © World Benchmarking Alliance, CC BY 4.0): Nestlé's page, its Food and Agriculture (171), Social (169)
// and Corporate Human Rights (187) tabs, and ten entries of the sitemap. Cut from the originals: scripts,
// drawings, menus' selects, the indicator tables and the page's own chart panels.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { type RecordKind, validateBatch } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import type { HttpClient, HttpRequest, HttpResponse } from '../../../http/client.ts';
import { createLogger } from '../../../log.ts';
import { type RecordWriter, runSource } from '../../../runs/driver.ts';
import { createMemoryRunStore } from '../../../runs/store.ts';
import type { SourceRow } from '../../source.ts';
import type { EvidenceCompany } from '../companies.ts';
import { textOfHtml } from '../text.ts';
import { createWbaSource } from './index.ts';
import {
  BENCHMARKS,
  ENVELOPE_FORMAT,
  type Envelope,
  candidatesFor,
  companySlugsOf,
  companyUrl,
  matchPage,
  parseEnvelope,
  readPage,
  recordsOf,
  tabHtml,
} from './map.ts';

const read = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), 'utf8');
const { page: PAGE, tabs: TABS } = JSON.parse(read('fixture.nestle.json')) as {
  page: string;
  /** Tab id → its HTML. */
  tabs: Record<string, string>;
};
const SITEMAP = read('fixture.sitemap.xml');
const FETCHED_AT = '2026-12-21T12:00:00.000Z';
const NESTLE_URL = companyUrl('nestle');
const silent = createLogger({ level: 'error', write: () => {} });

const company = (o: Partial<EvidenceCompany> & { slug: string }): EvidenceCompany => ({
  id: `id-${o.slug}`,
  names: [o.slug],
  website: null,
  qid: null,
  cik: null,
  wikipediaDocumentId: null,
  ...o,
});
const NESTLE = company({
  slug: 'nestle',
  names: ['Nestlé', 'Nestlé S.A.'],
  website: 'https://www.nestle.com/',
});

const envelope = (o: Partial<Envelope> = {}): Envelope => ({
  format: ENVELOPE_FORMAT,
  company: { slug: 'nestle' },
  matchedOn: 'website: nestle.com; name: Nestle',
  page: { url: NESTLE_URL, html: PAGE },
  tabs: BENCHMARKS.map((b) => ({
    benchmark: b.name,
    url: 'https://wba.example/tab',
    html: TABS[readPage(PAGE).tabs.get(b.name) as string] as string,
  })),
  ...o,
});

describe('wba: finding the page', () => {
  const slugs = companySlugsOf(SITEMAP);

  it('reads the company pages of the sitemap, and refuses one without any', () => {
    expect(slugs).toHaveLength(9);
    expect(slugs).toContain('lindt-sprungli');
    expect(slugs).not.toContain('about');
    expect(() => companySlugsOf('<urlset></urlset>')).toThrow(/no company page/);
  });

  it('takes as a candidate only a slug that is one of the names', () => {
    const of = (...names: string[]) => candidatesFor(company({ slug: 'x', names }), slugs);
    expect(of("Sobey's", 'Sobeys Inc.')).toEqual(['sobeys']);
    expect(of('Lindt & Sprüngli')).toEqual(['lindt-sprungli']);
    expect(of('The Hershey Company', 'Hershey')).toEqual(['hershey']);
    // A legal form isn't part of a name, so the German wholesaler is looked at; its website rules it out.
    expect(of('Metro', 'Metro Inc.')).toEqual(['metro-ag']);
  });

  it('reads the name, website, id and tabs of a page, and refuses another page', () => {
    const page = readPage(PAGE);
    expect(page).toMatchObject({ name: 'Nestle', website: 'https://www.nestle.com', nid: '3802' });
    expect(page.tabs.get('Social Benchmark')).toBe('169');
    expect(() => readPage('<h1>Page not found</h1>')).toThrow(/Not a WBA company page/);
  });

  it('joins on the website and the name together, never on one of them', () => {
    const page = readPage(PAGE);
    expect(matchPage(NESTLE, page)).toEqual({ matchedOn: 'website: nestle.com; name: Nestle' });
    expect(matchPage({ ...NESTLE, website: 'https://nestle.ca' }, page)).toEqual({
      mismatch: 'website nestle.com is not nestle.ca',
    });
    expect(matchPage({ ...NESTLE, website: null }, page)).toHaveProperty('mismatch');
    expect(matchPage({ ...NESTLE, names: ['Nestlé Waters'] }, page)).toEqual({
      mismatch: 'name "Nestle" is not one of ours',
    });
    expect(matchPage(NESTLE, { ...page, website: null })).toHaveProperty('mismatch');
    // A part of the company's own site is its site; another site that ends alike is not.
    const corporate = { ...page, website: 'https://corporate.nestle.com' };
    expect(matchPage(NESTLE, corporate)).toEqual({
      matchedOn: 'website: corporate.nestle.com; name: Nestle',
    });
    expect(matchPage(NESTLE, { ...page, website: 'https://notnestle.com' })).toHaveProperty(
      'mismatch',
    );
    const metro = company({ slug: 'metro', names: ['Metro'], website: 'https://www.metro.ca' });
    const metroAg = { ...page, name: 'Metro AG', website: 'https://www.metroag.de' };
    expect(matchPage(metro, metroAg)).toEqual({ mismatch: 'website metroag.de is not metro.ca' });
  });
});

describe('wba: evidence', () => {
  it('gives one document and one row per benchmark, with the rubric signal', () => {
    const { documents, evidence } = recordsOf(envelope(), FETCHED_AT);
    expect(documents).toHaveLength(1);
    expect(documents[0]).toMatchObject({
      url_normalized: NESTLE_URL,
      kind: 'report',
      title: 'Nestle: 2026 benchmark scores',
      published_at: '2026-01-27T00:00:00Z',
    });
    expect(evidence.map((e) => [e.category, e.counted_as, e.signal, e.passages[0]])).toEqual([
      ['environment', 'wba-food-agriculture', 'G', 'Food and Agriculture Benchmark 53.2/100'],
      ['labour', 'wba-social', 'G', 'Social Benchmark 73.2/100'],
      ['human_rights', 'wba-chrb', 'G', 'Corporate Human Rights Benchmark 79.0/100'],
    ]);
    expect(validateBatch('document', documents).failures).toEqual([]);
    expect(validateBatch('company_evidence', evidence).failures).toEqual([]);
  });

  it('quotes the rank and the measurement areas word for word', () => {
    const { evidence } = recordsOf(envelope(), FETCHED_AT);
    const chrb = evidence[2];
    expect(chrb?.passages).toHaveLength(4);
    expect(chrb?.passages[1]).toBe(
      'Corporate Human Rights Benchmark =9/105 Global Rank Position 79/100 Benchmark total score',
    );
    expect(chrb?.passages[2]).toMatch(/^Human rights due diligence 85\.0 This measurement area/);
    const stored = [PAGE, ...Object.values(TABS)].map(textOfHtml);
    for (const p of evidence.flatMap((e) => e.passages)) {
      expect(stored.some((t) => t.includes(p))).toBe(true);
    }
  });

  it('keeps the score when a benchmark has no tab', () => {
    const { evidence } = recordsOf(envelope({ tabs: [] }), FETCHED_AT);
    expect(evidence.map((e) => e.passages.length)).toEqual([1, 1, 1]);
  });

  it('leaves out a benchmark that did not score the company', () => {
    const html = PAGE.replaceAll('Corporate Human Rights Benchmark', 'Some Other Benchmark');
    const { evidence } = recordsOf(envelope({ page: { url: NESTLE_URL, html } }), FETCHED_AT);
    expect(evidence.map((e) => e.category)).toEqual(['environment', 'labour']);
  });

  it('refuses a tab that gives another score than the page', () => {
    const tabs = envelope().tabs.map((t) => ({ ...t, html: t.html.replaceAll('73.2', '37.2') }));
    expect(() => recordsOf(envelope({ tabs }), FETCHED_AT)).toThrow(/73\.2 and its tab 37\.2/);
  });

  it('refuses another edition, whose date it does not know', () => {
    const html = PAGE.replaceAll('2026 Company Scoreboard', '2028 Company Scoreboard');
    expect(() => recordsOf(envelope({ page: { url: NESTLE_URL, html } }), FETCHED_AT)).toThrow(
      /2028 edition, not 2026/,
    );
  });

  it('is context once the edition is past its four years', () => {
    const { evidence } = recordsOf(envelope(), '2030-02-01T00:00:00.000Z');
    expect(evidence.map((e) => e.signal)).toEqual(['C', 'C', 'C']);
  });

  it('refuses a tab response without HTML', () => {
    expect(tabHtml('{"html":"<p>x</p>"}')).toBe('<p>x</p>');
    expect(() => tabHtml('{"html":""}')).toThrow(/no HTML/);
    expect(() => tabHtml('<html>')).toThrow(/no HTML/);
  });
});

describe('wba: through the run driver', () => {
  const SOURCE_ROW: SourceRow = {
    id: 'src-wba',
    key: 'wba',
    verdict: 'use',
    enabled: true,
    rate_limit_per_sec: 1,
  };
  /** Our Hershey row with another website: the page's name fits and its site doesn't. */
  const IMPOSTOR = company({
    slug: 'the-hershey-company',
    names: ['Hershey'],
    website: 'https://hershey.example',
  });

  function bodyOf(url: string): string {
    if (url.endsWith('/sitemap.xml')) return SITEMAP;
    const tid = /\/tab-content\/3802\/(\d+)$/.exec(url)?.[1];
    if (tid) return JSON.stringify({ html: TABS[tid] });
    if (/\/company\/(nestle|hershey)$/.test(url)) return PAGE;
    throw new Error(`unexpected ${url}`);
  }

  async function run(stored: ReadonlyMap<string, string> = new Map()) {
    const store = createMemoryRunStore({ sources: [SOURCE_ROW] });
    const written: { kind: RecordKind; records: unknown[] }[] = [];
    const writerOf = (kind: RecordKind): RecordWriter<RecordKind> => ({
      async upsert(records) {
        written.push({ kind, records });
        return {
          inserted: records.length,
          updated: 0,
          unchanged: 0,
          skipped_locked: 0,
          rejected: [],
        };
      },
    });
    const raws: string[] = [];
    const requests: string[] = [];
    const http: HttpClient = {
      async request(req: HttpRequest) {
        requests.push(req.url);
        return {
          url: req.url,
          status: 200,
          headers: {},
          body: bodyOf(req.url),
          fetchedAt: FETCHED_AT,
          cache: null,
        } as HttpResponse;
      },
      get: () => Promise.reject(new Error('unused')),
      stream: () => Promise.reject(new Error('unused')),
      download: () => Promise.reject(new Error('unused')),
    };
    const result = await runSource(
      createWbaSource({
        loadTargets: async () => ({
          targets: [
            { top: 'nestle', companies: [NESTLE] },
            { top: 'the-hershey-company', companies: [IMPOSTOR] },
          ],
          missing: [],
        }),
        loadStored: async () => stored,
      }),
      { mode: 'sample', sampleSize: 2, trigger: 'cli', politenessDelayMs: 0 },
      {
        store,
        writer: writerOf('document'),
        writerFor: writerOf,
        raw: () => ({
          store: async (seq, input) => {
            raws.push(input.body);
            return { id: `raw-${seq}` };
          },
        }),
        http,
        log: silent,
      },
    );
    return { result, raws, requests, written };
  }

  it('reads the page and its three tabs, and writes the document before its evidence', async () => {
    const { result, raws, requests, written } = await run();
    expect(result.status).toBe('completed');
    // Sitemap, Nestlé's page and three tabs, and the page that turned out to be another company's.
    expect(requests).toHaveLength(6);
    expect(raws).toHaveLength(1);
    expect(parseEnvelope(raws[0] as string).company.slug).toBe('nestle');
    expect(written.map((w) => [w.kind, w.records.length])).toEqual([
      ['document', 1],
      ['company_evidence', 3],
    ]);
  });

  it('stores no file when the evidence is already stored (the writer then finds no change)', async () => {
    const { documents, evidence } = recordsOf(envelope(), FETCHED_AT);
    const stored = new Map(
      evidence.map((e) => [
        `nestle:${e.category}>${NESTLE_URL}`,
        JSON.stringify([
          documents[0]?.title,
          Date.parse('2026-01-27T00:00:00Z'),
          e.origin,
          e.counted_as,
          e.signal,
          e.finding ?? null,
          e.passages,
          e.matched_on,
          e.method_version,
        ]),
      ]),
    );
    const { result, raws } = await run(stored);
    expect(result.status).toBe('completed');
    expect(raws).toEqual([]);

    // One changed passage is enough to store and write again.
    stored.set(`nestle:labour>${NESTLE_URL}`, '[]');
    expect((await run(stored)).raws).toHaveLength(1);
  });
});
