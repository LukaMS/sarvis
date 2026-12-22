// `job catalog-evidence`: what each kind of catalog fact becomes, and that a second run changes nothing.
import { describe, expect, it } from 'vitest';

import { rateCategory } from '@sarvis/core';

import type { EvidencePayload } from '../../db/writers/evidence.ts';
import { runJob } from '../../jobs/runner.ts';
import { createLogger } from '../../log.ts';
import { createMemoryRunStore } from '../../runs/store.ts';
import {
  type CatalogDocument,
  type CatalogFacts,
  categoriesOf,
  createCatalogEvidenceJob,
  evidenceOf,
  exhibitPassages,
  isListedJurisdiction,
} from './catalog.ts';

const NOW = new Date('2026-12-21T12:00:00Z');
const silent = createLogger({ level: 'error', write: () => {} });

const doc = (id: string, o: Partial<CatalogDocument> = {}): CatalogDocument => ({
  id,
  title: id,
  kind: 'article',
  summary: null,
  source_id: 'src-1',
  source_url: `https://example.org/${id}`,
  fetched_at: '2026-11-04T12:00:00Z',
  raw_object_id: null,
  ...o,
});
const facts = (o: Partial<CatalogFacts> = {}): CatalogFacts => ({
  company: {
    id: 'c-1',
    slug: 'acme-foods',
    names: ['Acme Foods'],
    website: null,
    qid: 'Q1',
    cik: '0000023217',
    wikipediaDocumentId: 'd-wiki',
  },
  wikipedia: null,
  filings: [],
  certifications: [],
  ratings: [],
  statements: [],
  events: [],
  stored: [],
  ...o,
});
type Certification = CatalogFacts['certifications'][number];
type Rating = CatalogFacts['ratings'][number];
type Event = CatalogFacts['events'][number];
const certification = (o: Partial<Certification>): Certification => ({
  document: doc('d-cert'),
  scheme: 'other',
  scheme_name: null,
  status: 'certified',
  certified_on: null,
  expires_on: null,
  score: null,
  on: 'entered for this company',
  ...o,
});
const rating = (o: Partial<Rating>): Rating => ({
  document: doc('d-ktc'),
  scheme: 'knowthechain',
  period: '2026',
  score: 30,
  max_score: 100,
  cage_free_policy: null,
  cage_free_deadline: null,
  better_chicken_policy: null,
  ...o,
});
const event = (o: Partial<Event>): Event => ({
  document: doc('d-event'),
  kind: 'lawsuit',
  title: 'Bread price-fixing',
  description: null,
  event_date: null,
  date_text: null,
  ...o,
});
const EXHIBIT = `<table>
  <tr><td>Name</td><td>Jurisdiction</td></tr>
  <tr><td>Acme Canada Inc.</td><td>Canada</td></tr>
  <tr><td>Acme Holdings GmbH</td><td>Switzerland</td></tr>
  <tr><td>Acme Finance Limited</td><td>Ireland</td></tr>
  <tr><td>Acme Logistics LLC</td><td>Delaware</td></tr>
  <tr><td>Acme Trading Pte. Ltd.</td><td>Singapore</td></tr>
</table>`;

describe('catalog evidence: Exhibit 21', () => {
  it('knows the listed jurisdictions, also behind a town', () => {
    expect(isListedJurisdiction('Hong Kong')).toBe(true);
    expect(isListedJurisdiction('Zug, Switzerland')).toBe(true);
    expect(isListedJurisdiction('Delaware')).toBe(false);
    expect(isListedJurisdiction(null)).toBe(false);
  });

  it('copies only the listed lines, neighbours as one passage', () => {
    expect(exhibitPassages(EXHIBIT)).toEqual({
      passages: [
        'Acme Holdings GmbH Switzerland Acme Finance Limited Ireland',
        'Acme Trading Pte. Ltd. Singapore',
      ],
      listed: 3,
    });
  });
});

describe('catalog evidence: what a fact becomes', () => {
  it('makes a Wikipedia summary context for the environment only, with its own provenance', () => {
    const wikipedia = doc('d-wiki', { summary: 'Acme makes food.', raw_object_id: 'raw-1' });
    const { rows } = evidenceOf(facts({ wikipedia }), NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      document_id: 'd-wiki',
      category: 'environment',
      origin: 'independent',
      signal: 'C',
      passages: ['Acme makes food.'],
      matched_on: 'wikidata_qid: Q1',
      source_id: 'src-1',
      raw_object_id: 'raw-1',
      method: 'derived',
    });
  });

  it('makes a filing with listed subsidiaries context for politics and tax', () => {
    const filing = { document: doc('d-sec', { kind: 'sec_filing' }), exhibitHtml: EXHIBIT };
    const none = { document: doc('d-old'), exhibitHtml: '<p>No subsidiaries</p>' };
    const { rows } = evidenceOf(facts({ filings: [filing, none] }), NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      category: 'politics_tax',
      origin: 'company',
      counted_as: 'company:acme-foods',
      signal: 'C',
    });
  });

  it('never gives a certification a signal, and reports one that fits no category', () => {
    const { rows, unplaced } = evidenceOf(
      facts({
        certifications: [
          certification({ scheme: 'canada_organic', document: doc('d-org') }),
          certification({ scheme: 'fairtrade', certified_on: '2024-05-01' }),
          certification({ scheme_name: 'Kosher', document: doc('d-kosher') }),
        ],
      }),
      NOW,
    );
    expect(rows.map((r) => [r.category, r.signal])).toEqual([
      ['animal_welfare', 'C'],
      ['human_rights', 'C'],
    ]);
    expect(rows[1]?.passages).toEqual([
      'Entered by hand from the cited page: fairtrade, status certified, certified on 2024-05-01.',
    ]);
    expect(unplaced).toEqual(['certification "Kosher"']);
  });

  it('gives only the newest KnowTheChain edition its band', () => {
    const old = rating({ period: '2023', score: 60, document: doc('d-2023') });
    const { rows } = evidenceOf(facts({ ratings: [old, rating({ period: '2026-03' })] }), NOW);
    expect(rows.map((r) => [r.document_id, r.category, r.signal])).toEqual([
      ['d-ktc', 'labour', 'M'],
    ]);
    const stale = evidenceOf(facts({ ratings: [rating({ period: '2020', score: 60 })] }), NOW);
    expect(stale.rows[0]?.signal).toBe('C');
  });

  it('places a BBFAW tier and the scorecard in animal welfare, as two sources', () => {
    const bbfaw = rating({ scheme: 'bbfaw', period: '2025', score: 6, max_score: 6 });
    const scorecard = rating({
      document: doc('d-mfa'),
      scheme: 'mfa_canada',
      score: 17.5,
      cage_free_policy: 'partial',
      cage_free_deadline: 2025,
      better_chicken_policy: 'none',
    });
    const { rows, unplaced } = evidenceOf(facts({ ratings: [bbfaw, scorecard] }), NOW);
    expect(unplaced).toEqual([]);
    expect(rows.map((r) => [r.category, r.counted_as, r.signal])).toEqual([
      ['animal_welfare', 'bbfaw', 'P'],
      ['animal_welfare', 'mfa-canada-scorecard', 'P'],
    ]);
    expect(rows.map((r) => r.passages[0])).toEqual([
      'Entered by hand from the cited page: Business Benchmark on Farm Animal Welfare (BBFAW) 2025, ' +
        'Tier 6 (1 is the best, 6 the lowest): not disclosed (BBFAW Tier 6).',
      'Entered by hand from the cited page: Mercy For Animals Canada Animal Welfare Scorecard 2026. ' +
        'Cage-free eggs: has a partial policy with a 2025 deadline, 17.5% cage-free. ' +
        'Better Chicken Commitment: no policy.',
    ]);
  });

  it("makes a company's own statement context, in its own words, one source with its other papers", () => {
    const quote = 'We source 40% of our eggs from cage-free farms.';
    const bbfaw = rating({ scheme: 'bbfaw', period: '2025', score: 6, max_score: 6 });
    const page = doc('d-own', { kind: 'company_site' });
    const { rows, unplaced } = evidenceOf(
      facts({
        ratings: [bbfaw],
        statements: [{ document: page, category: 'animal_welfare', quote }],
      }),
      NOW,
    );
    expect(unplaced).toEqual([]);
    expect(rows.find((r) => r.document_id === 'd-own')).toMatchObject({
      category: 'animal_welfare',
      origin: 'company',
      counted_as: 'company:acme-foods',
      signal: 'C',
      passages: [quote],
    });
    // The second document the rubric asks for (§2), and never a signal of its own.
    const evidence = rows.map((r) => ({
      documentId: r.document_id,
      source: r.counted_as,
      origin: r.origin as 'independent' | 'company',
      signal: r.signal as 'P' | 'C',
      finding: 'none' as const,
      date: null,
    }));
    const bbfawAlone = evidence.filter((e) => e.source === 'bbfaw');
    expect(rateCategory(bbfawAlone, '2026-12-22').outcome).toBe('not_enough_evidence');
    expect(rateCategory(evidence, '2026-12-22')).toMatchObject({
      outcome: 'Poor',
      counts: { g: 0, m: 0, p: 1 },
    });
  });

  it('reports a rating whose scheme no category takes', () => {
    const { rows, unplaced } = evidenceOf(facts({ ratings: [rating({ scheme: 'other' })] }), NOW);
    expect(rows).toEqual([]);
    expect(unplaced).toEqual(['rating other 2026']);
  });

  it('leaves an event unsignalled, counts one matter once, and skips recalls', () => {
    const { rows, unplaced } = evidenceOf(
      facts({
        events: [
          event({ event_date: '2023-06-21', description: 'It pleaded guilty.' }),
          event({ document: doc('d-admission', { kind: 'company_site' }) }),
          event({ kind: 'recall', title: 'Listeria in poultry', document: doc('d-recall') }),
          event({ title: 'New logo', kind: 'other', document: doc('d-logo') }),
        ],
      }),
      NOW,
    );
    expect(rows.map((r) => [r.document_id, r.category, r.origin, r.signal])).toEqual([
      ['d-event', 'politics_tax', 'independent', null],
      ['d-admission', 'politics_tax', 'company', null],
    ]);
    expect(new Set(rows.map((r) => r.counted_as)).size).toBe(1);
    expect(rows[0]?.passages).toEqual([
      'Entered by hand from the cited page: Bread price-fixing (2023-06-21). It pleaded guilty.',
    ]);
    expect(unplaced).toEqual(['other "New logo"']);
  });

  it('places words in the categories they name', () => {
    expect(categoriesOf('Strike over wages')).toEqual(['labour']);
    expect(categoriesOf('Water extraction on Indigenous land')).toEqual([
      'environment',
      'human_rights',
    ]);
    expect(categoriesOf('A baking competition')).toEqual([]);
  });
});

describe('catalog evidence: the job', () => {
  /** The table in memory: what the job writes is what its next run finds. */
  function table(start: CatalogFacts[]) {
    let id = 0;
    const rows = new Map<number, EvidencePayload>();
    const calls = { written: 0, removed: 0 };
    const state = { facts: start };
    const job = () =>
      createCatalogEvidenceJob({
        now: () => NOW,
        load: async () =>
          state.facts.map((f) => ({
            ...f,
            stored: [...rows].map(([rowId, r]) => ({ id: rowId, ...r })),
          })),
        async write(payloads) {
          for (const p of payloads) rows.set(++id, p);
          calls.written += payloads.length;
          return { inserted: payloads.length, updated: 0 };
        },
        async remove(ids) {
          ids.forEach((i) => rows.delete(i));
          calls.removed += ids.length;
        },
      });
    return { job, rows, calls, state };
  }
  const store = () =>
    createMemoryRunStore({
      sources: [
        {
          id: 'src-derived',
          key: 'sarvis-derived',
          verdict: 'use',
          enabled: true,
          rate_limit_per_sec: 1,
        },
      ],
    });
  const full = { mode: 'full', sampleSize: null, trigger: 'cli' } as const;

  it('writes once, then nothing, and removes the row of a withdrawn fact', async () => {
    const t = table([
      facts({ wikipedia: doc('d-wiki', { summary: 'Acme.' }), events: [event({})] }),
    ]);
    const s = store();
    const first = await runJob(t.job(), full, { store: s, log: silent });
    expect(first.status).toBe('completed');
    expect(t.calls).toEqual({ written: 2, removed: 0 });

    const second = await runJob(t.job(), full, { store: s, log: silent });
    expect(second.counts).toMatchObject({ inserted: 0, updated: 0, unchanged: 2 });
    expect(t.calls).toEqual({ written: 2, removed: 0 });

    t.state.facts = [facts({ wikipedia: doc('d-wiki', { summary: 'Acme.' }) })];
    await runJob(t.job(), full, { store: s, log: silent });
    expect(t.calls).toEqual({ written: 2, removed: 1 });
    expect([...t.rows.values()].map((r) => r.document_id)).toEqual(['d-wiki']);
  });

  it('writes nothing in a dry run', async () => {
    const t = table([facts({ events: [event({})] })]);
    await runJob(t.job(), { ...full, mode: 'dry_run' }, { store: store(), log: silent });
    expect(t.calls).toEqual({ written: 0, removed: 0 });
  });
});
