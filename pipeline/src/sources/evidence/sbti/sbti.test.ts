// SBTi rows saved from the real "data by company" file (files.sciencebasedtargets.org, 2026-12-17 edition).
// Source: Science Based Targets initiative, https://sciencebasedtargets.org/target-dashboard. The target texts
// are shortened.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type RecordKind, canonicalJson, validateBatch } from '@sarvis/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { HttpClient } from '../../../http/client.ts';
import { createLogger } from '../../../log.ts';
import { type RecordWriter, runSource } from '../../../runs/driver.ts';
import { createMemoryRunStore } from '../../../runs/store.ts';
import { EVIDENCE_COMPANIES, type EvidenceCompany } from '../companies.ts';
import { targetSignal } from '../signals.ts';
import { workbookOf } from '../xlsx.fixture.ts';
import { IDENTIFIERS } from './identifiers.ts';
import { createSbtiSource } from './index.ts';
import {
  ENVELOPE_FORMAT,
  type Envelope,
  type SbtiRow,
  assertColumns,
  matchRows,
  recordsOf,
} from './map.ts';

const ROWS = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixture.rows.json', import.meta.url)), 'utf8'),
) as SbtiRow[];
const rowOf = (name: string) => ROWS.find((r) => r.company_name === name) as SbtiRow;
const FETCHED_AT = '2026-12-22T12:00:00.000Z';

const company = (slug: string, ...names: string[]): EvidenceCompany => ({
  id: `id-${slug}`,
  slug,
  names,
  website: null,
  qid: null,
  cik: null,
  wikipediaDocumentId: null,
});
const METRO = company('metro', 'Metro', 'Metro Inc.');
const NESTLE = company('nestle-ch', 'Nestlé');
const DANONE = company('danone-es', 'Danone');
const LACTALIS = company('lactalis', 'Lactalis');
const HERSHEY = company('the-hershey-company', 'The Hershey Company');
const EMPIRE = company('empire-company', 'Empire Company');
const COSTCO = company('costco', 'Costco');

const envelope = (...matches: Envelope['matches']): Envelope => ({
  format: ENVELOPE_FORMAT,
  file: { url: 'https://sbti.example/companies.xlsx', sha256: 'x', lastModified: null },
  matches,
});
const match = (slug: string, row: SbtiRow) => ({ company: slug, matchedOn: 'lei: x', row });

describe('sbti: joining a row', () => {
  it('joins on the LEI or the ISIN together with the name', () => {
    const { matches } = matchRows([METRO, NESTLE, DANONE, HERSHEY], ROWS, IDENTIFIERS);
    expect(matches.map((m) => [m.company, m.matchedOn])).toEqual([
      ['metro', 'lei: 549300KQ7DCG4IXSNW78; isin: CA59162N1096; name: METRO'],
      ['nestle-ch', 'lei: KY37LUS27QQX7BB93L28; isin: CH0038863350; name: Nestlé'],
      ['danone-es', 'lei: 969500KMUQ2B6CBAF162; name: Danone'],
      ['the-hershey-company', 'isin: US4278661081; name: The Hershey Company'],
    ]);
  });

  it('never joins on a name alone, nor on a key whose row has another name', () => {
    const { matches, rejected, without } = matchRows(
      [METRO, DANONE, LACTALIS, COSTCO],
      ROWS,
      IDENTIFIERS,
    );
    expect(matches.map((m) => m.company)).toEqual(['metro', 'danone-es']);
    expect(rejected.map((r) => [r.company, r.row])).toEqual([
      ['metro', 'Metro AG (SBTi ID 40007503)'],
      ['danone-es', 'McCain Foods Limited (SBTi ID 40010687)'],
      ['lactalis', 'Lactalis (SBTi ID 40014370)'],
    ]);
    expect(without).toEqual(['costco']);
  });

  it("takes SBTi's own name for a row where the list gives it", () => {
    expect(matchRows([EMPIRE], ROWS, IDENTIFIERS).matches).toHaveLength(1);
    const bare = { 'empire-company': { lei: '549300VL84UPTQX2XR75' } };
    expect(matchRows([EMPIRE], ROWS, bare).matches).toEqual([]);
  });

  it('refuses two rows for one company', () => {
    const twice = [...ROWS, { ...rowOf('METRO'), sbti_id: '1' }];
    expect(() => matchRows([METRO], twice, IDENTIFIERS)).toThrow(/metro: SBTi has 2 rows/);
  });

  it('has one well-formed key per company, for companies of the scoring list and their arms', () => {
    const arms = [
      'loblaw-companies',
      'pattison-food-group',
      'whole-foods-market',
      'recipe-unlimited',
    ];
    const entries = Object.entries(IDENTIFIERS);
    for (const [slug, ids] of entries) {
      expect([...EVIDENCE_COMPANIES, ...arms]).toContain(slug);
      expect(ids.lei).toMatch(/^[0-9A-Z]{18}[0-9]{2}$/);
      if (ids.isin) expect(ids.isin).toMatch(/^[A-Z]{2}[0-9A-Z]{9}[0-9]$/);
      // ISO 17442: the LEI's own check digits (mod 97 of the letters as numbers is 1).
      const digits = [...(ids.lei as string)].map((c) => parseInt(c, 36)).join('');
      expect([slug, BigInt(digits) % 97n]).toEqual([slug, 1n]);
    }
    expect(new Set(entries.map(([, i]) => i.lei)).size).toBe(entries.length);
  });
});

describe('sbti: evidence', () => {
  it('gives M for targets in place and P when one was removed, never G', () => {
    expect(targetSignal(['Validated Targets'])).toBe('M');
    expect(targetSignal(['Commitment to Set Targets'])).toBe('M');
    expect(targetSignal(['Validated Targets', 'Commitment Removed'])).toBe('P');
    expect(targetSignal([])).toBeNull();
    const { evidence } = recordsOf(
      envelope(
        match('nestle-ch', rowOf('Nestlé')),
        match('walmart', rowOf('Walmart Inc.')),
        match('metro', rowOf('METRO')),
      ),
      FETCHED_AT,
    );
    expect(evidence.map((e) => [e.company_slug, e.category, e.counted_as, e.signal])).toEqual([
      ['nestle-ch', 'environment', 'sbti', 'M'],
      ['walmart', 'environment', 'sbti', 'P'],
      ['metro', 'environment', 'sbti', 'P'],
    ]);
  });

  it('quotes the cells by column, then the target, and credits SBTi', () => {
    const { documents, evidence } = recordsOf(
      envelope(match('walmart', rowOf('Walmart Inc.'))),
      FETCHED_AT,
    );
    expect(evidence[0]?.passages).toEqual([
      'company_name: Walmart Inc.; near_term_status: Validated Targets; near_term_target_classification: 1.5°C; ' +
        'near_term_target_year: FY2031; net_zero_status: Commitment Removed; status_reason: Expired commitment',
      'Walmart Inc. commits to a target. (Shortened.)',
    ]);
    expect(documents[0]).toMatchObject({
      url_normalized: 'https://sciencebasedtargets.org/target-dashboard?sbti_id=40012486',
      title: 'Walmart Inc.: SBTi target status (newest target or commitment published 2026-07-23)',
      publisher: 'Science Based Targets initiative',
      published_at: '2026-07-23T00:00:00Z',
    });
    expect(validateBatch('document', documents).failures).toEqual([]);
    expect(validateBatch('company_evidence', evidence).failures).toEqual([]);
  });

  it('cuts a long target text to the passage target', () => {
    const row = { ...rowOf('METRO'), full_target_language: 'A sentence.\r\n'.repeat(300) };
    const passages = recordsOf(envelope(match('metro', row)), FETCHED_AT).evidence[0]?.passages;
    expect((passages as string[]).join('').length).toBeLessThanOrEqual(1000);
    expect(passages?.[1]).toMatch(/^A sentence\. A sentence\./);
  });

  it('gives nothing for a row without a target, and refuses words it does not know', () => {
    const none = { near_term_status: '', long_term_status: '', net_zero_status: '' };
    const empty = envelope(match('metro', { ...rowOf('METRO'), ...none }));
    expect(recordsOf(empty, FETCHED_AT)).toEqual({ documents: [], evidence: [] });
    const other = envelope(match('metro', { ...rowOf('METRO'), near_term_status: 'Paused' }));
    expect(() => recordsOf(other, FETCHED_AT)).toThrow(/unknown near_term_status: Paused/);
  });

  it('refuses a file without the columns it reads', () => {
    expect(() => assertColumns([])).toThrow(/no rows/);
    const { lei: _, ...row } = rowOf('METRO');
    expect(() => assertColumns([row])).toThrow(/no column lei/);
  });
});

describe('sbti: through the run driver', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sbti-'));
    await writeFile(join(dir, 'companies.xlsx'), workbookOf(ROWS));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  async function run(stored: ReadonlyMap<string, string> = new Map()) {
    const store = createMemoryRunStore({
      sources: [{ id: 's', key: 'sbti', verdict: 'use', enabled: true, rate_limit_per_sec: 1 }],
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
      download: async (url) => ({
        url,
        path: join(dir, 'companies.xlsx'),
        sha256: 'abc',
        bytes: 1,
        fetchedAt: FETCHED_AT,
        etag: null,
        lastModified: 'Thu, 17 Dec 2026 14:50:12 GMT',
        cache: null,
      }),
      request: () => Promise.reject(new Error('unused')),
      get: () => Promise.reject(new Error('unused')),
      stream: () => Promise.reject(new Error('unused')),
    };
    const result = await runSource(
      createSbtiSource({
        loadTargets: async () => ({
          targets: [
            { top: 'metro', companies: [METRO, company('super-c', 'Super C')] },
            { top: 'nestle-ch', companies: [NESTLE] },
            { top: 'lactalis', companies: [LACTALIS] },
          ],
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
    return { result, raws, written };
  }

  it('stores the matched rows only, and writes the documents before their evidence', async () => {
    const { result, raws, written } = await run();
    expect(result.status).toBe('completed');
    expect(raws).toHaveLength(1);
    expect((JSON.parse(raws[0] as string) as Envelope).matches.map((m) => m.row)).toEqual([
      rowOf('METRO'),
      rowOf('Nestlé'),
    ]);
    expect(written.map((w) => [w.kind, w.records.length])).toEqual([
      ['document', 2],
      ['company_evidence', 2],
    ]);
  });

  it('stores no file when the evidence is stored already', async () => {
    const { documents, evidence } = recordsOf(
      envelope(...matchRows([METRO, NESTLE], ROWS, IDENTIFIERS).matches),
      FETCHED_AT,
    );
    const stored = new Map(
      evidence.map((e, i) => [
        `${e.company_slug}:environment>${e.document_url_normalized}`,
        canonicalJson([
          documents[i]?.title,
          Date.parse(documents[i]?.published_at as string),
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
    stored.delete([...stored.keys()][0] as string);
    expect((await run(stored)).raws).toHaveLength(1);
  });
});
