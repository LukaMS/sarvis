// The register's columns are those of the real files (open.canada.ca, 2026-12-22); the reports are made up.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type RecordKind, canonicalJson, validateBatch } from '@sarvis/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { NotFoundError } from '../../../errors.ts';
import type { HttpClient } from '../../../http/client.ts';
import { createLogger } from '../../../log.ts';
import { type RecordWriter, runSource } from '../../../runs/driver.ts';
import { createMemoryRunStore } from '../../../runs/store.ts';
import { EVIDENCE_COMPANIES, type EvidenceCompany } from '../companies.ts';
import { pdfOf } from '../pdf.fixture.ts';
import { S211_FILERS, type S211Filer } from './filers.ts';
import { createS211Source } from './index.ts';
import {
  ENVELOPE_FORMAT,
  type Envelope,
  collectionsOf,
  decodeCsv,
  recordsOf,
  reportsIn,
  reportsOf,
  searchUrl,
} from './map.ts';
import { isProse, passagesFor } from './passages.ts';

const FETCHED_AT = '2026-12-22T12:00:00.000Z';
const BLOB = 'https://blob.example/lib';

const CSV_2026 = `Language,Submission Date,Revised report?,Title,Main author,Joint report,Joint authors,Subject,URL,Unique ID
English,26-05-01 10:31:34,No,Acme Foods Inc.: Annual S-211 Report (2026),"Acme Foods Inc.,
author.",No,,Food,${BLOB}/acme-26.pdf?display_text=x,1
English,26-05-02 10:31:34,No,Other Ltd.: Annual S-211 Report (2026),"Other Ltd.,
author.",Yes,"Someone Inc.,
author.

Acme Foods Inc.,
contributor.",Food,${BLOB}/other.pdf,2
`;
const CSV_2025 = `Language,Submission Date,Revised Report,Title,Main Author,Joint Report,Joint authors,Subjects,URL,Unique ID
French,25-05-01 10:31:34,No,Acme Foods Inc. : Rapport annuel S-211 (2025),"Acme Foods Inc.,
auteur.",No,,Food,${BLOB}/acme-25-fr.pdf,3
English,25-05-01 10:31:34,No,Acme Foods Inc.: Annual S-211 Report (2025),"Acme Foods Inc.,
author.",No,,Food,${BLOB}/acme-25.pdf,4
English,25-06-01 10:31:34,Yes,Acme Foods Inc.: Annual S-211 Report (2025),"Acme Foods Inc.,
author.",No,,Food,${BLOB}/acme-25-revised.pdf,5
`;
const CSV_2024 = `Title/Titre,Authors/Auteurs,Subjects/Sujet,Unique ID,URL
Holding Ltd.: Annual S-211 Report (2024),"Holding Ltd., <n>author.</n>|Acme Foods Inc., <n>author.</n>",Food,6,${BLOB}/acme-24.pdf
Broken: no address,"Acme Foods Inc., author.",Food,7,
`;
const ACME: S211Filer = { company: 'acme', authors: ['Acme Foods Inc.'], is: 'the company itself' };

const SEARCH = {
  result: {
    results: [
      ...[2024, 2026, 2025].map((y) => ({
        title: `${y} S-211: Fighting Against Forced Labour Reports`,
        resources: [
          { format: 'CSV', language: ['fr'], url: `/data/fr-${y}.csv` },
          { format: 'CSV', language: ['en'], url: `/data/en-${y}.csv` },
          { format: 'HTML', language: ['en'], url: '/x' },
        ],
      })),
      { title: 'Another dataset', resources: [] },
    ],
  },
};

const REPORT = [
  [
    'Acme Foods Inc. annual report under the Act',
    'We have not identified any instances of forced labour or child labour in our supply chain.',
    'Any corrective action plan for child labour is agreed with the supplier within 30 days.',
    'We found no loss of income for families, so no measures against forced labour did harm.',
    'The highest risk of child labour is in cocoa and sugar from three countries we buy from.',
    'I attest that I have reviewed the forced labour information in this report, a signatory.',
  ],
  [
    'In 2025 we audited 41 suppliers with a questionnaire about working conditions and wages.',
    'All 120 buyers completed training on forced labour before the end of the financial year.',
    'Our human rights policy applies to every site and to every supplier we have a contract with.',
  ],
];

describe('s211: the register', () => {
  it('finds the yearly collections, the newest first', () => {
    expect(collectionsOf(JSON.stringify(SEARCH))).toEqual(
      [2026, 2025, 2024].map((edition) => ({
        edition,
        csv: `https://open.canada.ca/data/en-${edition}.csv`,
      })),
    );
    expect(() => collectionsOf('{}')).toThrow(/no list/);
    expect(() => collectionsOf('{"result":{"results":[]}}')).toThrow(/No yearly/);
  });

  it('decodes windows-1252 as well as UTF-8', () => {
    expect(decodeCsv(Buffer.from([0x4e, 0xe9, 0x20, 0x92, 0x96]))).toBe('Né ’–');
    expect(decodeCsv(Buffer.from('Né’–', 'utf8'))).toBe('Né’–');
  });

  it("reads each year's columns, and the authors who answer for a report", () => {
    expect(reportsIn(2026, CSV_2026).map((r) => [r.authors, r.submittedOn, r.url])).toEqual([
      [['Acme Foods Inc.'], '2026-05-01', `${BLOB}/acme-26.pdf`],
      [['Other Ltd.', 'Someone Inc.'], '2026-05-02', `${BLOB}/other.pdf`],
    ]);
    expect(reportsIn(2024, CSV_2024)).toEqual([
      {
        edition: 2024,
        title: 'Holding Ltd.: Annual S-211 Report (2024)',
        authors: ['Holding Ltd.', 'Acme Foods Inc.'],
        language: 'en',
        submittedOn: null,
        revised: false,
        url: `${BLOB}/acme-24.pdf`,
      },
    ]);
    expect(() => reportsIn(2027, 'A,B\n1,2\n')).toThrow(/no title, author or URL/);
  });

  it('orders a company’s reports: newest, English, revised', () => {
    const all = [
      ...reportsIn(2024, CSV_2024),
      ...reportsIn(2025, CSV_2025),
      ...reportsIn(2026, CSV_2026),
    ];
    expect(reportsOf(ACME, all).map((r) => r.url.slice(BLOB.length + 1))).toEqual([
      'acme-26.pdf',
      'acme-25-revised.pdf',
      'acme-25.pdf',
      'acme-25-fr.pdf',
      'acme-24.pdf',
    ]);
  });

  it('has each company and author once, for companies of the scoring list and their arms', () => {
    const arms = [
      'loblaw-companies',
      'walmart-canada',
      'pattison-food-group',
      'ferrara-candy-company',
      'jelly-belly',
      'wk-kellogg-co',
      'whole-foods-market',
      'bimbo-canada',
      'recipe-unlimited',
    ];
    const slugs = S211_FILERS.map((f) => f.company);
    const authors = S211_FILERS.flatMap((f) => f.authors);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(new Set(authors).size).toBe(authors.length);
    for (const s of slugs) expect([...EVIDENCE_COMPANIES, ...arms]).toContain(s);
  });
});

describe('s211: passages', () => {
  const pages = REPORT.map((p) => p.join('\n'));

  it('quotes what was found, done, at risk, checked and taught, in the report’s order', () => {
    expect(passagesFor('labour', pages)).toEqual([
      REPORT[0]?.[1],
      REPORT[0]?.[2],
      REPORT[0]?.[4],
      REPORT[1]?.[0],
      REPORT[1]?.[1],
    ]);
    expect(passagesFor('human_rights', pages)).toEqual([REPORT[1]?.[2]]);
    expect(passagesFor('environment', pages)).toEqual([]);
  });

  it('falls back to the rule a company sets itself', () => {
    const rule =
      'Acme does not tolerate forced labour in its own sites or anywhere in its supply chain.';
    expect(passagesFor('labour', [rule])).toEqual([rule]);
  });

  it('leaves out signatures, pointers, contents lines and pieces', () => {
    const ends = 'the audits we did of suppliers for child labour in the year.';
    expect(isProse(`We describe ${ends}`)).toBe(true);
    for (const s of [
      `I attest that this is ${ends}`,
      `Please see page 12 for ${ends}`,
      `This report describes ${ends}`,
      `and also of ${ends}`,
      `Remediation of child labour in the supply chain ………… p.15`,
      `We describe ${ends.replace('.', ' a.')}`,
    ]) {
      expect([s, isProse(s)]).toEqual([s, false]);
    }
  });
});

describe('s211: evidence', () => {
  const env: Envelope = {
    format: ENVELOPE_FORMAT,
    company: 'acme',
    author: 'Acme Foods Inc.',
    is: 'the company itself',
    report: reportsIn(2026, CSV_2026)[0] as Envelope['report'],
    pdf: { sha256: 'x', bytes: 1 },
    pages: REPORT.map((p) => p.join('\n')),
  };

  it('is the company’s own word and never a signal', () => {
    const { documents, evidence } = recordsOf(env, FETCHED_AT);
    expect(evidence.map((e) => [e.category, e.origin, e.counted_as, e.signal])).toEqual([
      ['labour', 'company', 'company:acme', 'C'],
      ['human_rights', 'company', 'company:acme', 'C'],
    ]);
    expect(evidence[0]?.matched_on).toBe(
      'author of the report: Acme Foods Inc. (the company itself)',
    );
    expect(documents).toMatchObject([
      {
        url: `${BLOB}/acme-26.pdf`,
        kind: 'report',
        publisher: 'Acme Foods Inc.',
        published_at: '2026-05-01T00:00:00Z',
        language: 'en',
      },
    ]);
    expect(validateBatch('document', documents).failures).toEqual([]);
    expect(validateBatch('company_evidence', evidence).failures).toEqual([]);
  });

  it('gives no document for a report without anything to quote', () => {
    expect(recordsOf({ ...env, pages: ['Nothing here.'] }, FETCHED_AT).documents).toEqual([]);
  });
});

describe('s211: through the run driver', () => {
  let dir: string;
  const files: Record<string, string> = {};
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 's211-'));
    const put = async (url: string, name: string, body: string | Buffer) => {
      files[url] = join(dir, name);
      await writeFile(join(dir, name), body);
    };
    await put('https://open.canada.ca/data/en-2026.csv', '26.csv', CSV_2026);
    await put('https://open.canada.ca/data/en-2025.csv', '25.csv', CSV_2025);
    await put('https://open.canada.ca/data/en-2024.csv', '24.csv', CSV_2024);
    // The 2026 report is a scan and the revised 2025 one is gone.
    await put(`${BLOB}/acme-26.pdf`, 'a26.pdf', pdfOf([[], []]));
    await put(`${BLOB}/acme-25.pdf`, 'a25.pdf', pdfOf(REPORT));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  async function run(
    filers: readonly S211Filer[],
    stored: ReadonlyMap<string, string> = new Map(),
  ) {
    const store = createMemoryRunStore({
      sources: [
        { id: 's', key: 's211-reports', verdict: 'use', enabled: true, rate_limit_per_sec: 1 },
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
    const asked: string[] = [];
    const raws: string[] = [];
    const http = {
      request: async ({ url }: { url: string }) => {
        expect(url).toBe(searchUrl());
        return { url, status: 200, body: JSON.stringify(SEARCH), fetchedAt: FETCHED_AT };
      },
      download: async (url: string) => {
        asked.push(url);
        const path = files[url];
        if (!path) throw new NotFoundError(`404 ${url}`);
        return { url, path, sha256: 'abc', bytes: 1, fetchedAt: FETCHED_AT };
      },
    } as unknown as HttpClient;
    const company = (slug: string): EvidenceCompany => ({
      id: `id-${slug}`,
      slug,
      names: [slug],
      website: null,
      qid: null,
      cik: null,
      wikipediaDocumentId: null,
    });
    const result = await runSource(
      createS211Source({
        filers,
        loadTargets: async () => ({
          targets: ['acme', 'nobody'].map((s) => ({ top: s, companies: [company(s)] })),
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
    return { result, raws, written, asked };
  }
  const NOBODY: S211Filer = { company: 'nobody', authors: ['Nobody Ltd.'], is: 'x' };
  const UNLISTED: S211Filer = { company: 'unlisted', authors: ['Other Ltd.'], is: 'x' };

  it('passes over a scan and a missing file, and stores the text of the first readable report', async () => {
    const { result, raws, written, asked } = await run([ACME, NOBODY, UNLISTED]);
    expect(result.status).toBe('completed');
    expect(asked.slice(3)).toEqual(
      ['acme-26.pdf', 'acme-25-revised.pdf', 'acme-25.pdf'].map((f) => `${BLOB}/${f}`),
    );
    expect(raws).toHaveLength(1);
    const env = JSON.parse(raws[0] as string) as Envelope;
    expect([env.company, env.report.url, env.pages.length]).toEqual([
      'acme',
      `${BLOB}/acme-25.pdf`,
      2,
    ]);
    expect(written.map((w) => [w.kind, w.records.length])).toEqual([
      ['document', 1],
      ['company_evidence', 2],
    ]);
  });

  it('stores no file when the evidence is stored already', async () => {
    const env = JSON.parse((await run([ACME])).raws[0] as string) as Envelope;
    const { documents, evidence } = recordsOf(env, FETCHED_AT);
    const stored = new Map(
      evidence.map((e) => [
        `acme:${e.category}>${e.document_url_normalized}`,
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
    expect((await run([ACME], stored)).raws).toEqual([]);
    stored.delete('acme:labour>' + env.report.url);
    expect((await run([ACME], stored)).raws).toHaveLength(1);
  });
});
