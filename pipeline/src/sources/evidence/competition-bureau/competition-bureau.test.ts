// The Competition Bureau source on entries as the feed gives them (api.io.canada.ca, 2026-12-22): headlines,
// dates and links are real; the teasers are placeholders, because D-173 allows no more than those three.
import { type RecordKind, SUMMARY_LABEL, canonicalJson, validateBatch } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import type { HttpClient, HttpResponse } from '../../../http/client.ts';
import { createLogger } from '../../../log.ts';
import { type RecordWriter, runSource } from '../../../runs/driver.ts';
import { createMemoryRunStore } from '../../../runs/store.ts';
import { EVIDENCE_COMPANIES, type EvidenceCompany } from '../companies.ts';
import { findingCounts } from '../signals.ts';
import { createCompetitionBureauSource } from './index.ts';
import {
  CB_FEED,
  ENVELOPE_FORMAT,
  type Envelope,
  type FeedEntry,
  parseFeed,
  recordsOf,
  releaseUrl,
  selectReleases,
  unreadReleases,
} from './map.ts';
import { READ_ON, RELEASES } from './matters.ts';

const FETCHED_AT = '2026-12-22T12:00:00.000Z';
const BREAD =
  '2023/06/canada-bread-sentenced-to-50-million-fine-after-pleading-guilty-to-fixing-wholesale-bread-prices.html';
const EMPIRE =
  '2026/09/competition-bureau-reaches-agreement-with-sobeys-parent-company-empire-to-address-grocery-property-controls.html';
const FCL =
  '2021/07/competition-bureau-reaches-agreement-with-federated-co-operatives-limited-and-blairs-on-their-proposed-joint-venture.html';

const entry = (path: string, title: string, publishedDate: string, teaser = ''): FeedEntry => ({
  link: releaseUrl(path),
  title,
  publishedDate,
  teaser,
});
const FEED: FeedEntry[] = [
  entry(
    BREAD,
    'Canada Bread sentenced to $50 million fine after pleading guilty to fixing wholesale bread prices',
    '2023-06-21T14:58:00-04:00',
  ),
  entry(
    EMPIRE,
    'Competition Bureau reaches agreement with Sobeys’ parent company Empire to address grocery property controls',
    '2026-09-22T21:30:00-04:00',
  ),
  entry(
    FCL,
    'Competition Bureau reaches agreement with Federated Co-operatives Limited and Blair’s on their proposed joint venture',
    '2021-07-07T11:00:00-04:00',
  ),
];
const envelope = (...companies: string[]): Envelope => ({
  format: ENVELOPE_FORMAT,
  feed: { url: CB_FEED, entries: FEED.length },
  releases: selectReleases(FEED, new Set(companies)).releases,
});

describe('competition-bureau: the feed', () => {
  it('reads the entries, and refuses an answer without any', () => {
    const body = JSON.stringify({
      feed: { entry: [{ ...FEED[0], title: ' Canada Bread \n sentenced ' }] },
    });
    expect(parseFeed(body)[0]?.title).toBe('Canada Bread sentenced');
    expect(() => parseFeed('{"feed":{"entry":[]}}')).toThrow(/no entries/);
    expect(() => parseFeed('<html>')).toThrow(/no entries/);
    expect(() => parseFeed('{"feed":{"entry":[{"title":"x"}]}}')).toThrow(/lacks its title/);
  });

  it('names a release that is no longer in the feed', () => {
    const { releases, notInFeed } = selectReleases([], new Set(['maple-leaf-foods']));
    expect(releases).toEqual([]);
    expect(notInFeed).toContain(BREAD);
  });

  it('reports newer releases, and which of them name a company or the food trade', () => {
    const later = [
      entry('2027/01/a.html', 'Metro to sell pharmacies', '2027-01-04T10:00:00-05:00'),
      entry(
        '2027/01/b.html',
        'Consent agreement on retail',
        '2027-01-05T10:00:00-05:00',
        'Grocers',
      ),
      entry('2027/01/c.html', 'A metro line is built', '2027-01-06T10:00:00-05:00'),
      entry('2026/12/d.html', 'Metro again', `${READ_ON}T10:00:00-05:00`),
    ];
    const { unread, likely } = unreadReleases([...FEED, ...later], ['Metro', 'Lay']);
    expect(unread.map((e) => e.title)).toEqual(later.slice(0, 3).map((e) => e.title));
    // "Grocers" is the trade; "metro" in lower case is not the company.
    expect(likely.map((e) => e.title)).toEqual([
      'Metro to sell pharmacies',
      'Consent agreement on retail',
    ]);
    expect(unreadReleases(later, []).likely).toHaveLength(1);
  });
});

describe('competition-bureau: what the releases are', () => {
  it('has each release once, each company once in it, and a one-line summary', () => {
    expect(new Set(RELEASES.map((r) => r.path)).size).toBe(RELEASES.length);
    for (const r of RELEASES) {
      expect(r.path).toMatch(/^20\d\d\/[01]\d\/[a-z0-9-]+\.html$/);
      expect(r.about.length).toBeGreaterThan(0);
      expect(new Set(r.about.map((a) => a.company)).size).toBe(r.about.length);
      for (const a of r.about) {
        expect(a.summary.length).toBeLessThanOrEqual(400);
        expect(a.summary).toMatch(/^[A-Z][^\n]+\.$/);
      }
    }
  });

  it("gives Canada Bread's plea to its owner of the time, not to Bimbo", () => {
    const about = RELEASES.find((r) => r.path === BREAD)?.about ?? [];
    const findings = about.filter((a) => a.finding === 'serious').map((a) => a.company);
    expect(findings).toEqual(['maple-leaf-foods', 'loblaw-companies', 'george-weston-limited']);
    expect(about.some((a) => a.company === 'grupo-bimbo')).toBe(false);
    // Searched, never charged: context (RUBRIC §3.5).
    expect(about.filter((a) => a.finding === 'none').map((a) => a.company)).toEqual([
      'sobeys',
      'metro',
      'walmart-canada',
    ]);
  });

  it('is about companies of the scoring list or under them', () => {
    const under = ['loblaw-companies', 'george-weston-limited', 'sobeys', 'walmart-canada'];
    for (const a of RELEASES.flatMap((r) => r.about)) {
      expect([...EVIDENCE_COMPANIES, ...under]).toContain(a.company);
    }
  });
});

describe('competition-bureau: evidence', () => {
  it('leaves a finding for the scorer to mark, and fixes everything else as context', () => {
    const { documents, evidence } = recordsOf(
      envelope('maple-leaf-foods', 'metro', 'empire-company'),
      FETCHED_AT,
    );
    expect(
      evidence.map((e) => [
        e.company_slug,
        e.category,
        e.origin,
        e.counted_as,
        e.signal,
        e.finding,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [
          'maple-leaf-foods',
          'politics_tax',
          'independent',
          'matter:bread-price-fixing',
          null,
          'serious',
        ],
        ['metro', 'politics_tax', 'independent', 'matter:bread-price-fixing', 'C', null],
        [
          'empire-company',
          'politics_tax',
          'independent',
          'matter:grocery-property-controls',
          null,
          'lesser',
        ],
      ]),
    );
    expect(documents).toHaveLength(2);
    // The day on the release, not the next day in UTC.
    expect(documents.map((d) => d.published_at)).toContain('2026-09-22T00:00:00Z');
    expect(validateBatch('document', documents).failures).toEqual([]);
    expect(validateBatch('company_evidence', evidence).failures).toEqual([]);
  });

  it('quotes the headline and our own summary, marked as ours', () => {
    const { evidence } = recordsOf(envelope('maple-leaf-foods'), FETCHED_AT);
    expect(evidence[0]?.passages).toHaveLength(2);
    expect(evidence[0]?.passages[0]).toBe(FEED[0]?.title);
    expect(evidence[0]?.passages[1]?.startsWith(SUMMARY_LABEL)).toBe(true);
  });

  it('turns a finding into context once its years are over', () => {
    expect(findingCounts('lesser', '2021-07-07', '2026-07-07T00:00:00Z')).toBe(true);
    expect(findingCounts('lesser', '2021-07-07', FETCHED_AT)).toBe(false);
    const signalAt = (company: string, at: string) => {
      const row = recordsOf(envelope(company), at).evidence[0]!;
      // The class goes with the finding: a row has one or the other.
      expect(row.finding === null).toBe(row.signal === 'C');
      return row.signal;
    };
    expect(signalAt('federated-co-operatives', '2026-07-01T00:00:00.000Z')).toBeNull();
    expect(signalAt('federated-co-operatives', FETCHED_AT)).toBe('C');
    expect(signalAt('maple-leaf-foods', '2033-06-01T00:00:00.000Z')).toBeNull();
    expect(signalAt('maple-leaf-foods', '2033-07-01T00:00:00.000Z')).toBe('C');
  });
});

describe('competition-bureau: through the run driver', () => {
  const company = (slug: string, name: string): EvidenceCompany => ({
    id: `id-${slug}`,
    slug,
    names: [name],
    website: null,
    qid: null,
    cik: null,
    wikipediaDocumentId: null,
  });

  async function run(stored: ReadonlyMap<string, string> = new Map()) {
    const store = createMemoryRunStore({
      sources: [
        {
          id: 's',
          key: 'competition-bureau',
          verdict: 'use',
          enabled: true,
          rate_limit_per_sec: 1,
        },
      ],
    });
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
    const http: HttpClient = {
      request: async (req) =>
        ({
          url: req.url,
          status: 200,
          headers: {},
          body: JSON.stringify({ feed: { entry: FEED.map((e) => ({ ...e, teaser: 'TEASER' })) } }),
          fetchedAt: FETCHED_AT,
          cache: null,
        }) as HttpResponse,
      get: () => Promise.reject(new Error('unused')),
      stream: () => Promise.reject(new Error('unused')),
      download: () => Promise.reject(new Error('unused')),
    };
    const result = await runSource(
      createCompetitionBureauSource({
        loadTargets: async () => ({
          targets: [
            {
              top: 'maple-leaf-foods',
              companies: [company('maple-leaf-foods', 'Maple Leaf Foods')],
            },
            { top: 'metro', companies: [company('metro', 'Metro')] },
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
        log: createLogger({ level: 'error', write: () => {} }),
      },
    );
    return { result, raws, written };
  }

  it("stores no teaser, and writes a shared release once with each company's row", async () => {
    const { result, raws, written } = await run();
    expect(result.status).toBe('completed');
    expect(raws).toHaveLength(1);
    expect(raws[0]).not.toContain('TEASER');
    expect(written.map((w) => [w.kind, w.records.length])).toEqual([
      ['document', 1],
      ['company_evidence', 2],
    ]);
  });

  it('stores no file when the evidence is stored already', async () => {
    const { documents, evidence } = recordsOf(envelope('maple-leaf-foods', 'metro'), FETCHED_AT);
    const stored = new Map(
      evidence.map((e) => [
        `${e.company_slug}:politics_tax>${e.document_url_normalized}`,
        canonicalJson([
          documents[0]?.title,
          Date.parse(documents[0]?.published_at as string),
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
    expect((await run(stored)).raws).toEqual([]);
  });
});
