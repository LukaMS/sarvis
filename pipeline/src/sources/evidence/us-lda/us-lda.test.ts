// LDA.gov filings of 2025 as the API gives them, cut to the fields read here; the people in them are replaced.
// Source: https://lda.gov, accessed 2026-12-22. The Senate Office of Public Records cannot vouch for the
// data or analyses derived from these data after the data have been retrieved from LDA.gov.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { type RecordKind, canonicalJson, validateBatch } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import type { HttpClient } from '../../../http/client.ts';
import { createLogger } from '../../../log.ts';
import { type RecordWriter, runSource } from '../../../runs/driver.ts';
import { createMemoryRunStore } from '../../../runs/store.ts';
import { EVIDENCE_COMPANIES, type EvidenceCompany } from '../companies.ts';
import { LDA_FILERS, type LdaFiler } from './filers.ts';
import { createLdaSource } from './index.ts';
import {
  ENVELOPE_FORMAT,
  type Envelope,
  filingsOf,
  filingsUrl,
  parsePage,
  recordsOf,
  reportYear,
} from './map.ts';

const PAGES = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixture.filings.json', import.meta.url)), 'utf8'),
) as Record<'mondelez' | 'campbells', { results: { filing_uuid: string }[] }>;
const filer = (company: string) => LDA_FILERS.find((f) => f.company === company) as LdaFiler;
const FETCHED_AT = '2026-12-22T12:00:00.000Z';

const envelope = (company: string, page: unknown): Envelope => ({
  format: ENVELOPE_FORMAT,
  company,
  year: 2025,
  url: filingsUrl(filer(company), 2025),
  query: filer(company).query,
  filings: filingsOf(filer(company), parsePage(JSON.stringify(page)).filings),
});
const MONDELEZ = envelope('mondelez-international', PAGES.mondelez);
const CAMPBELLS = envelope('campbells', PAGES.campbells);

describe('us-lda: reading', () => {
  it('takes the last year whose four reports are due', () => {
    expect(reportYear(new Date('2026-12-22'))).toBe(2025);
    expect(reportYear(new Date('2027-01-31'))).toBe(2025);
    expect(reportYear(new Date('2027-02-01'))).toBe(2026);
  });

  it('asks by registrant or by client name', () => {
    expect(MONDELEZ.url).toBe(
      'https://lda.gov/api/v1/filings/?registrant_id=401003839&filing_year=2025',
    );
    expect(CAMPBELLS.url).toBe(
      'https://lda.gov/api/v1/filings/?client_name=CAMPBELL&filing_year=2025',
    );
  });

  it('lets an amendment replace its report', () => {
    expect(PAGES.mondelez.results).toHaveLength(6);
    expect(MONDELEZ.filings.map((f) => [f.type, f.expenses])).toEqual([
      ['Q1', '250000.00'],
      ['2A', '180000.00'],
      ['Q3', '150000.00'],
      ['4A', '370000.00'],
    ]);
  });

  it('keeps the exact client names only, and no registration', () => {
    expect([...new Set(CAMPBELLS.filings.map((f) => f.client))]).toEqual([
      'THE CAMPBELLS COMPANY',
      "THE CAMPBELL'S COMPANY",
    ]);
    expect(CAMPBELLS.filings.map((f) => f.type)).toEqual([
      'Q2',
      'Q3',
      'Q4',
      'Q1',
      'Q2',
      'Q3',
      'Q4',
    ]);
  });

  it('keeps no person', () => {
    expect(JSON.stringify([MONDELEZ, CAMPBELLS])).not.toMatch(/person/i);
  });

  it('refuses an answer that is not a list of filings', () => {
    expect(() => parsePage('<html>')).toThrow(/no JSON/);
    expect(() => parsePage('{"detail":"no"}')).toThrow(/no results/);
    expect(() =>
      parsePage(JSON.stringify({ results: [{ ...PAGES.mondelez.results[0], client: null }] })),
    ).toThrow(/misses a field/);
  });

  it('lists companies of the scoring list or their arms once', () => {
    const slugs = LDA_FILERS.map((f) => f.company);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) expect([...EVIDENCE_COMPANIES, 'wk-kellogg-co']).toContain(s);
  });
});

describe('us-lda: evidence', () => {
  it('is context for politics and tax, by the company', () => {
    const { documents, evidence } = recordsOf(MONDELEZ, FETCHED_AT);
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({
      category: 'politics_tax',
      origin: 'company',
      counted_as: 'company:mondelez-international',
      signal: 'C',
      matched_on: 'LDA.gov registrant 401003839; client: MONDELEZ GLOBAL LLC',
    });
    expect(evidence[0]?.passages.slice(0, 2)).toEqual([
      'registrant: MONDELEZ GLOBAL, LLC; client: MONDELEZ GLOBAL LLC; filing_year: 2025; ' +
        'Q1 expenses: USD 250000.00; Q2 expenses: USD 180000.00; Q3 expenses: USD 150000.00; Q4 expenses: USD 370000.00',
      expect.stringMatching(/^general_issue: .*Taxation\/Internal Revenue Code/),
    ]);
    expect(evidence[0]?.passages[2]).toMatch(/^Taxation\/Internal Revenue Code: /);
    expect(evidence[0]?.passages.join('').length).toBeLessThanOrEqual(1000);
    expect(validateBatch('document', documents).failures).toEqual([]);
    expect(validateBatch('company_evidence', evidence).failures).toEqual([]);
  });

  it('names each firm hired with what it was paid', () => {
    const passages = recordsOf(CAMPBELLS, FETCHED_AT).evidence[0]?.passages ?? [];
    expect(passages[0]).toMatch(/^registrant: CAPITOL 6 ADVISORS; .*; Q2 income: USD 20000\.00;/);
    expect(passages[1]).toMatch(/^registrant: INVARIANT LLC; .*; Q1 income: USD 50000\.00;/);
  });

  it('never cuts a description at a bill number', () => {
    const filing = MONDELEZ.filings[0] as Envelope['filings'][number];
    const description = `${'Support for the policy named here. '.repeat(5)}Including H.R. 2145 and ${'x'.repeat(200)}`;
    const issues = [{ code: 'TAX', name: 'Tax', description }];
    const cut = recordsOf({ ...MONDELEZ, filings: [{ ...filing, issues }] }, FETCHED_AT);
    expect(cut.evidence[0]?.passages.at(-1)).toMatch(/policy named here\.$/);
  });

  it('gives nothing without a filing', () => {
    expect(recordsOf({ ...MONDELEZ, filings: [] }, FETCHED_AT)).toEqual({
      documents: [],
      evidence: [],
    });
  });
});

describe('us-lda: through the run driver', () => {
  const company = (slug: string): EvidenceCompany => ({
    id: `id-${slug}`,
    slug,
    names: [slug],
    website: null,
    qid: null,
    cik: null,
    wikipediaDocumentId: null,
  });

  async function run(stored: ReadonlyMap<string, string> = new Map()) {
    const store = createMemoryRunStore({
      sources: [{ id: 's', key: 'us-lda', verdict: 'use', enabled: true, rate_limit_per_sec: 1 }],
    });
    const written: [RecordKind, number][] = [];
    const writerOf = (kind: RecordKind): RecordWriter<RecordKind> => ({
      async upsert(records) {
        written.push([kind, records.length]);
        return {
          inserted: records.length,
          updated: 0,
          unchanged: 0,
          skipped_locked: 0,
          rejected: [],
        };
      },
    });
    const asked: string[] = [];
    const raws: string[] = [];
    // Two pages: the second is only reached through the first one's `next`.
    const results = PAGES.mondelez.results;
    const second = `${MONDELEZ.url}&page=2`;
    const bodies: Record<string, unknown> = {
      [MONDELEZ.url]: { results: results.slice(0, 3), next: second },
      [second]: { results: results.slice(3), next: null },
    };
    const http = {
      request: async ({ url }: { url: string }) => {
        asked.push(url);
        return { url, status: 200, body: JSON.stringify(bodies[url]), fetchedAt: FETCHED_AT };
      },
    } as unknown as HttpClient;
    const result = await runSource(
      createLdaSource({
        now: () => new Date('2026-12-22'),
        loadTargets: async () => ({
          targets: ['mondelez-international', 'metro', 'wk-kellogg-co'].map((slug) => ({
            top: slug,
            companies: [company(slug)],
          })),
          missing: [],
        }),
        loadStored: async () => stored,
      }),
      { mode: 'sample', sampleSize: 3, trigger: 'cli', politenessDelayMs: 0 },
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
    return { result, raws, written, asked, second };
  }

  it('reads every page, and skips a company that was not the parent’s in that year', async () => {
    const { result, raws, written, asked, second } = await run();
    expect(result.status).toBe('completed');
    expect(asked).toEqual([MONDELEZ.url, second]);
    expect(raws.map((r) => JSON.parse(r))).toEqual([MONDELEZ]);
    expect(written).toEqual([
      ['document', 1],
      ['company_evidence', 1],
    ]);
  });

  it('stores no file when the evidence is stored already', async () => {
    const { documents, evidence } = recordsOf(MONDELEZ, FETCHED_AT);
    const [d, e] = [documents[0], evidence[0]];
    const content = [
      d?.title,
      Date.parse(d?.published_at as string),
      e?.origin,
      e?.counted_as,
      e?.signal,
      e?.finding ?? null,
      e?.passages,
      e?.matched_on,
      e?.method_version,
    ];
    const key = `mondelez-international:politics_tax>${MONDELEZ.url}`;
    expect((await run(new Map([[key, canonicalJson(content)]]))).raws).toEqual([]);
    expect((await run(new Map([[key, 'older']]))).raws).toHaveLength(1);
  });
});
