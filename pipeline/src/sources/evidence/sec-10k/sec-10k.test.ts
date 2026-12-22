// Legal proceedings on fixtures saved from real responses (SEC EDGAR, 2026-12-22; public information):
// Mondelez's submissions JSON cut to three filings, and from its 10-K the contents row, Item 3 and Note 11
// up to the next note; PepsiCo's Item 3.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { validateBatch } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import type { HttpClient, HttpResponse } from '../../../http/client.ts';
import type { Filing } from '../../sec-edgar/map.ts';
import type { SourceRunContext } from '../../source.ts';
import type { EvidenceCompany } from '../companies.ts';
import { PASSAGE_TARGET_CHARS, textBlocks, textOfHtml } from '../text.ts';
import { createSec10kSource } from './index.ts';
import {
  ENVELOPE_FORMAT,
  type Envelope,
  MAX_ROW_CHARS,
  legalSections,
  passagesFor,
  recordsOf,
} from './map.ts';

const FIXTURE = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixture.filings.json', import.meta.url)), 'utf8'),
) as { submissions: unknown; mondelez: string; pepsico: string };
const FETCHED_AT = '2026-12-22T12:00:00.000Z';
const URL_10K =
  'https://www.sec.gov/Archives/edgar/data/1103982/000162828026005345/mdlz-20251231.htm';
const FILING: Filing = {
  form: '10-K',
  accession: '0001628280-26-005345',
  filedOn: '2026-02-04',
  reportDate: '2025-12-31',
  primaryDocument: 'mdlz-20251231.htm',
  filerName: 'Mondelez International, Inc.',
};
const envelope = (html: string): Envelope => ({
  format: ENVELOPE_FORMAT,
  company: { slug: 'mondelez-international' },
  matchedOn: 'cik: 0001103982; SEC name: Mondelez International, Inc.',
  filing: FILING,
  page: { url: URL_10K, html },
});
const filing = (item3: string, rest = '') =>
  `<p>Item 3. Legal Proceedings</p>${item3}<p>Item 4. Mine Safety Disclosures</p>${rest}`;

describe('sec-10k: finding the text', () => {
  it('cuts a page into the blocks a reader sees, each word for word in its text', () => {
    const html =
      '<ix:header><div>hidden</div></ix:header><div>A fine of $<ix:nonFraction>5</ix:nonFraction> million</div><p>Next</p>';
    expect(textBlocks(html)).toEqual(['A fine of $5 million', 'Next']);
    expect(textOfHtml(html)).toBe('A fine of $5 million Next');
  });

  it('follows Item 3 to the note it names, past the table of contents', () => {
    const { paragraphs, notes } = legalSections(FIXTURE.mondelez);
    expect(notes).toEqual([11]);
    expect(paragraphs[1]).toMatch(
      /^Information regarding legal proceedings is available in Note 11/,
    );
    expect(paragraphs[2]).toBe('Note 11. Commitments and Contingencies');
    expect(paragraphs.some((p) => p.startsWith('Note 12'))).toBe(false);
  });

  it('refuses a filing without Item 3, and an Item 3 whose note is missing', () => {
    expect(() => legalSections('<p>Item 1. Business</p>')).toThrow(/no Item 3/);
    expect(() => legalSections(filing('<p>See Note 16.</p>'))).toThrow(/Note 16: not found/);
  });
});

describe('sec-10k: evidence', () => {
  it('gives a row per category, without a signal, as the company’s own account', () => {
    const { documents, evidence } = recordsOf(envelope(FIXTURE.mondelez), FETCHED_AT);
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({
      category: 'politics_tax',
      origin: 'company',
      counted_as: 'company:mondelez-international',
      signal: null,
    });
    expect(evidence[0]?.passages[0]).toContain('a liability of €337.5 million ($376 million)');
    expect(documents[0]).toMatchObject({
      url: URL_10K,
      title: 'Mondelez International, Inc. 10-K for 2025-12-31',
      published_at: '2026-02-04T00:00:00Z',
    });
    expect(validateBatch('document', documents).failures).toEqual([]);
    expect(validateBatch('company_evidence', evidence).failures).toEqual([]);
  });

  it('keeps the points of a list with the line that names the subject, dismissals included', () => {
    const { evidence } = recordsOf(envelope(FIXTURE.pepsico), FETCHED_AT);
    expect(evidence.map((e) => e.category)).toEqual(['environment']);
    const text = evidence[0]?.passages.join('\n') ?? '';
    expect(text).toContain('allegedly resulting in plastic pollution');
    expect(text).toContain('the court granted our motion to dismiss the complaint in its entirety');
    // A page break cuts this point in two.
    expect(text).toContain('dismissed with prejudice all claims except for public nuisance');
  });

  it('gives nothing when there is no matter in a rubric category', () => {
    const none = filing('<p>There are no material pending legal proceedings against us.</p>');
    expect(recordsOf(envelope(none), FETCHED_AT)).toMatchObject({ documents: [], evidence: [] });
  });

  it('takes legal matters only, and not the European Union for a labour union', () => {
    const labour = (p: string) => passagesFor('labour', [p.padEnd(130, '.')]);
    expect(labour('A court fined us for unpaid overtime at two plants.')).toHaveLength(1);
    expect(labour('Collective agreements with labor unions cover 28% of our employees.')).toEqual(
      [],
    );
    expect(labour('The Unified Patent Court of the European Union took the complaint.')).toEqual(
      [],
    );
  });

  it('chooses matters with an outcome first, in the filing’s order, within the limits', () => {
    const matter = (n: number, end: string) =>
      `Matter ${n}: an antitrust complaint was filed against us. ${'It is pending. '.repeat(40)}${end}`;
    const all = [1, 2, 3, 4, 5].map((n) => matter(n, n === 4 ? 'We settled it.' : ''));
    const passages = passagesFor('politics_tax', all);
    expect(passages.map((p) => p.slice(0, 8))).toEqual(['Matter 1', 'Matter 2', 'Matter 4']);
    expect(passages.join('').length).toBeLessThanOrEqual(MAX_ROW_CHARS);
    expect(
      passagesFor('politics_tax', [matter(1, 'x'.repeat(3000))])[0]?.length,
    ).toBeLessThanOrEqual(PASSAGE_TARGET_CHARS);
  });
});

describe('sec-10k: the source', () => {
  const company: EvidenceCompany = {
    id: 'id-mondelez',
    slug: 'mondelez-international',
    names: ['Mondelez International'],
    website: null,
    qid: null,
    cik: '0001103982',
    wikipediaDocumentId: null,
  };
  const context = (submissions: unknown, requests: string[]) =>
    ({
      sampleSize: null,
      log: { info: () => {} },
      http: {
        async request({ url }) {
          requests.push(url);
          const body = url.includes('/submissions/')
            ? JSON.stringify(submissions)
            : FIXTURE.mondelez;
          return {
            url,
            status: 200,
            headers: {},
            body,
            fetchedAt: FETCHED_AT,
            cache: null,
          } as HttpResponse;
        },
      } as Partial<HttpClient>,
    }) as unknown as SourceRunContext;
  const source = () =>
    createSec10kSource({
      loadTargets: async () => ({
        targets: [{ top: company.slug, companies: [company] }],
        missing: [],
      }),
      loadStored: async () => new Map(),
      now: () => new Date(FETCHED_AT),
    });

  it('reads the newest 10-K and gives the same records from the stored file', async () => {
    const requests: string[] = [];
    const ctx = context(FIXTURE.submissions, requests);
    const s = source();
    const [step] = await s.plan(ctx);
    const { response, skipRaw } = await s.fetch(step!, ctx);
    expect(requests[1]).toBe(URL_10K);
    expect(skipRaw).toBe(false);
    const parsed = s.parse({
      rawObjectId: null,
      body: response.body as string,
      contentType: 'application/json',
      requestUrl: URL_10K,
      httpStatus: 200,
      headers: {},
      fetchedAt: FETCHED_AT,
    });
    expect(parsed.records).toHaveLength(1);
    expect(parsed.batches?.[0]?.records).toHaveLength(1);
  });

  it('reports a company that files no 10-K, and stores nothing', async () => {
    const recent = { form: ['20-F'], accessionNumber: ['x'], filingDate: ['2026-03-12'] };
    const ctx = context({ name: 'UNILEVER PLC', filings: { recent } }, []);
    const s = source();
    const [step] = await s.plan(ctx);
    const got = await s.fetch(step!, ctx);
    expect(got.skipRaw).toBe(true);
    expect(got.events?.map((e) => e.eventType)).toEqual(['sec_10k_plan', 'sec_10k_none']);
  });
});
