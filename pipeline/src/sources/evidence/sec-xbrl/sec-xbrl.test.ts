// SEC tax rates on fixtures saved from real responses (SEC EDGAR, 2026-12-22; public information): Walmart's
// tax and pre-tax income concepts, cut to its last two 10-Ks and one 10-Q, the first eight reports of its
// FilingSummary.xml, and its income statement (R3.htm) without the pop-up definitions after the table.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { type RecordKind, validateBatch } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import { NotFoundError } from '../../../errors.ts';
import type { HttpClient, HttpRequest, HttpResponse } from '../../../http/client.ts';
import { createLogger } from '../../../log.ts';
import { type RecordWriter, runSource } from '../../../runs/driver.ts';
import { createMemoryRunStore } from '../../../runs/store.ts';
import type { SourceRow } from '../../source.ts';
import type { EvidenceCompany } from '../companies.ts';
import { filersOf } from '../sec.ts';
import { taxRateSignal } from '../signals.ts';
import { createSecXbrlSource } from './index.ts';
import {
  ENVELOPE_FORMAT,
  type Envelope,
  TAXONOMIES,
  annualFigures,
  recordsOf,
  statementPages,
  statementPassages,
  taxYears,
} from './map.ts';

const FIXTURE = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixture.walmart.json', import.meta.url)), 'utf8'),
) as { tax: unknown; pretax: unknown; summary: string; page: string };
const TAX = JSON.stringify(FIXTURE.tax);
const PRETAX = JSON.stringify(FIXTURE.pretax);
const FETCHED_AT = '2026-12-22T12:00:00.000Z';
const FOLDER = 'https://www.sec.gov/Archives/edgar/data/104169/000010416926000055/';
const GAAP = TAXONOMIES[0]!;
const STATEMENT = { prefix: GAAP.prefix, tax: GAAP.tax, pretax: GAAP.pretax[0]! };

const company = (slug: string, cik: string | null): EvidenceCompany => ({
  id: `id-${slug}`,
  slug,
  names: [slug],
  website: null,
  qid: null,
  cik,
  wikipediaDocumentId: null,
});
const envelope = (o: Partial<Envelope> = {}): Envelope => ({
  format: ENVELOPE_FORMAT,
  company: { slug: 'walmart' },
  matchedOn: 'cik: 0000104169; SEC name: Walmart Inc.',
  statement: STATEMENT,
  concepts: { tax: TAX, pretax: PRETAX },
  page: { url: `${FOLDER}R3.htm`, html: FIXTURE.page },
  ...o,
});

describe('sec-xbrl: the figures', () => {
  it('takes the full years of the newest annual report, never a quarter', () => {
    const tax = annualFigures(TAX)!;
    expect(tax).toMatchObject({ accession: '0000104169-26-000055', form: '10-K' });
    expect([...tax.byYear.keys()].sort()).toEqual(['2024-01-31', '2025-01-31', '2026-01-31']);
    expect(taxYears(tax, annualFigures(PRETAX, tax.accession)!)[0]).toEqual({
      end: '2026-01-31',
      tax: 7_199_000_000,
      pretax: 29_469_000_000,
    });
    expect(annualFigures(TAX, '0000000000-00-000000')).toBeNull();
    expect(() => annualFigures('<html>')).toThrow(/not JSON/);
    expect(() => annualFigures('{}')).toThrow(/no units/);
  });

  it('gives the signal of RUBRIC §3.5 on the three years together', () => {
    const of = (...years: [number, number][]) =>
      taxRateSignal(years.map(([tax, pretax]) => ({ tax, pretax }))).signal;
    expect(of([15, 100], [15, 100], [15, 100])).toBe('G');
    expect(of([14.9, 100], [15, 100], [15, 100])).toBe('M');
    expect(of([10, 100], [10, 100], [10, 100])).toBe('M');
    expect(of([9, 100], [10, 100], [10, 100])).toBe('P');
    // A refund on a profit is a low rate; no profit over the years gives no signal.
    expect(of([-30, 100], [10, 100], [10, 100])).toBe('P');
    expect(of([10, 100], [10, 50], [10, -150])).toBe('C');
    // One or two years are context.
    expect(of([20, 100], [20, 100])).toBe('C');
  });
});

describe('sec-xbrl: the income statement', () => {
  it('finds the statement in the filing, the plain one before the comprehensive one', () => {
    expect(statementPages(FIXTURE.summary)).toEqual(['R3.htm', 'R4.htm']);
  });

  it('quotes the heading and the two rows, once they show the tagged figures', () => {
    const { document, evidence, rate } = recordsOf(envelope(), FETCHED_AT);
    expect(rate).toBeCloseTo(0.2438, 4);
    expect(evidence).toMatchObject({
      category: 'politics_tax',
      origin: 'independent',
      counted_as: 'sec-tax-rate',
      signal: 'G',
      passages: [
        'Consolidated Statements of Income - USD ($) shares in Millions, $ in Millions 12 Months Ended Jan. 31, 2026 Jan. 31, 2025 Jan. 31, 2024',
        'Income before income taxes 29,469 26,309 21,848',
        'Provision for income taxes 7,199 6,152 5,578',
      ],
    });
    expect(document).toMatchObject({
      kind: 'sec_filing',
      title: 'Walmart Inc. 10-K for 2026-01-31: Consolidated Statements of Income',
      sec_accession: '0000104169-26-000055',
      sec_filed_on: '2026-03-13',
    });
    expect(validateBatch('document', [document]).failures).toEqual([]);
    expect(validateBatch('company_evidence', [evidence]).failures).toEqual([]);
  });

  it('refuses a statement that shows another figure, or none', () => {
    const wrong = envelope({
      page: { url: `${FOLDER}R3.htm`, html: FIXTURE.page.replace('7,199', '7,991') },
    });
    expect(() => recordsOf(wrong, FETCHED_AT)).toThrow(/doesn't show 7199000000, /);
    expect(statementPassages('<p>Cover page</p>', STATEMENT, [])).toBeNull();
    expect(statementPassages(FIXTURE.page.replaceAll(GAAP.tax, 'Other'), STATEMENT, [])).toBeNull();
  });

  it('finds the pre-tax row by its figures when the statement tags it otherwise', () => {
    const years = taxYears(annualFigures(TAX)!, annualFigures(PRETAX)!);
    const html = FIXTURE.page.replaceAll(STATEMENT.pretax, 'IncomeLossAttributableToParent');
    expect(statementPassages(html, STATEMENT, years)?.passages[1]).toBe(
      'Income before income taxes 29,469 26,309 21,848',
    );
  });

  it('reads a tax printed as a deduction', () => {
    const years = taxYears(annualFigures(TAX)!, annualFigures(PRETAX)!);
    const html = FIXTURE.page.replace('>7,199<', '>$ (7,199)<');
    expect(statementPassages(html, STATEMENT, years)?.passages[2]).toContain('$ (7,199)');
  });
});

describe('sec-xbrl: through the run driver', () => {
  const SOURCE_ROW: SourceRow = {
    id: 'src-sec-xbrl',
    key: 'sec-xbrl',
    verdict: 'use',
    enabled: true,
    rate_limit_per_sec: 1,
  };

  it('reads only top parents with a CIK, and says who has none', () => {
    const { filers, without } = filersOf([
      { top: 'amazon', companies: [company('amazon', '1018724'), company('whole', '865436')] },
      { top: 'keurig-dr-pepper', companies: [company('keurig-dr-pepper', null)] },
      { top: 'mars-incorporated', companies: [company('mars-incorporated', null)] },
    ]);
    // Keurig Dr Pepper's comes from the list in sec.ts, because its row has none.
    expect(filers.map((f) => [f.company.slug, f.cik])).toEqual([
      ['amazon', '0001018724'],
      ['keurig-dr-pepper', '0001418135'],
    ]);
    expect(without).toEqual(['mars-incorporated']);
  });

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
      async request({ url }: HttpRequest) {
        requests.push(url);
        const bodies: Record<string, string> = {
          [`${GAAP.tax}.json`]: TAX,
          [`${GAAP.pretax[0]}.json`]: PRETAX,
          'FilingSummary.xml': FIXTURE.summary,
          'R3.htm': FIXTURE.page,
        };
        const body = bodies[url.split('/').pop() as string];
        // Nestlé has a CIK but files nothing with figures.
        if (body === undefined || url.includes('CIK0000792990')) throw new NotFoundError(url);
        return {
          url,
          status: 200,
          headers: {},
          body,
          fetchedAt: FETCHED_AT,
          cache: null,
        } as HttpResponse;
      },
      get: () => Promise.reject(new Error('unused')),
      stream: () => Promise.reject(new Error('unused')),
      download: () => Promise.reject(new Error('unused')),
    };
    const result = await runSource(
      createSecXbrlSource({
        loadTargets: async () => ({
          targets: [
            { top: 'walmart', companies: [company('walmart', '0000104169')] },
            { top: 'nestle-ch', companies: [company('nestle-ch', '0000792990')] },
          ],
          missing: [],
        }),
        loadStored: async () => stored,
        now: () => new Date(FETCHED_AT),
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
        contactEmail: 'check@example.com',
        log: createLogger({ level: 'error', write: () => {} }),
      },
    );
    return { result, raws, requests, written };
  }

  it('stores one file and writes the document before its evidence', async () => {
    const { result, raws, requests, written } = await run();
    expect(result.status).toBe('completed');
    expect(requests.map((r) => r.split('/').pop())).toEqual([
      `${GAAP.tax}.json`,
      `${GAAP.pretax[0]}.json`,
      'FilingSummary.xml',
      'R3.htm',
      // Nestlé: neither taxonomy.
      `${GAAP.tax}.json`,
      'IncomeTaxExpenseContinuingOperations.json',
    ]);
    expect(raws).toHaveLength(1);
    expect(written.map((w) => [w.kind, w.records.length])).toEqual([
      ['document', 1],
      ['company_evidence', 1],
    ]);
  });

  it('stores no file when the evidence is stored already', async () => {
    const { document: d, evidence: e } = recordsOf(envelope(), FETCHED_AT);
    const stored = new Map([
      [
        `walmart:politics_tax>${FOLDER}R3.htm`,
        JSON.stringify([
          d.title,
          Date.parse(d.published_at as string),
          e.origin,
          e.counted_as,
          e.signal,
          e.finding ?? null,
          e.passages,
          e.matched_on,
          e.method_version,
        ]),
      ],
    ]);
    expect((await run(stored)).raws).toEqual([]);
  });
});
