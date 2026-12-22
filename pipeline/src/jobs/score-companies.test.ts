// P7.18: the scoring job on the mock scorer. Nothing is sent, and no database is used.
import { type CategoryAnswer, type EvidenceDocument, PASSAGE_SEPARATOR } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import { type MockReply, mockCompletion } from '../../../supabase/functions/_shared/ai/mock.ts';
import { createAiClient } from '../ai/client.ts';
import type { AiCallRow, AiCallStore } from '../ai/log.ts';
import { mockAnswer } from '../ai/mock-scorer.ts';
import type { NewScoreEvent } from '../db/writers/scoring.ts';
import { createLogger } from '../log.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import { JOB_SOURCE_KEY, type JobOptions, runJob } from './runner.ts';
import {
  type Candidate,
  type CompanyResult,
  type EvidenceByCategory,
  type PastEvent,
  type StoredEvidenceRow,
  createScoreCompaniesJob,
  evidenceFor,
  evidenceSetOf,
  methodVersionOf,
  offerEvidence,
  pastEventOf,
  standingEvent,
} from './score-companies.ts';

const NOW = new Date('2026-12-22T12:00:00Z');
const full: JobOptions = { mode: 'full', trigger: 'cli' };
const silent = createLogger({}, () => {});
const JOB_SOURCE: SourceRow = {
  id: 'src-derived',
  key: JOB_SOURCE_KEY,
  verdict: 'use',
  enabled: true,
  rate_limit_per_sec: 1,
};

const doc = (id: string, over: Partial<EvidenceDocument> = {}): EvidenceDocument => ({
  id,
  source: `source-${id}`,
  origin: 'independent',
  title: `Title ${id}`,
  url: `https://example.com/${id}`,
  date: '2026-06-01',
  text: `The benchmark gave document ${id} this score.`,
  signal: 'G',
  ...over,
});
/** A category's evidence that can be rated: a signal and a context document. */
const pair = (id: string, signal: EvidenceDocument['signal'] = 'G') => [
  doc(`${id}-1`, { signal }),
  doc(`${id}-2`, { signal: 'C', date: null }),
];
const FIVE: EvidenceByCategory = {
  environment: pair('env', 'G'),
  labour: pair('lab', 'P'),
  animal_welfare: pair('ani', 'M'),
  politics_tax: pair('tax', 'G'),
  human_rights: pair('hum', 'M'),
};
const candidate = (slug: string, evidence: EvidenceByCategory): Candidate => ({
  company: { id: `id-${slug}`, slug, name: `The ${slug} Company` },
  evidence,
});

/** The job over in-memory companies. `reply` stands in for the model; the mock scorer by default. */
function setup(
  candidates: Candidate[],
  over: {
    reply?: (prompt: string, call: number) => MockReply;
    budget?: number;
    past?: Record<string, PastEvent[]>;
  } = {},
) {
  const written: NewScoreEvent[] = [];
  const recorded: CompanyResult[] = [];
  const calls: AiCallRow[] = [];
  const callStore: AiCallStore = {
    insertCall: async (call) => calls.push(call),
    storeResponse: async (callId) => `raw-${callId}`,
    monthSpendUsd: async () => 0,
  };
  let removals = 0;
  let sent = 0;
  const past = new Map(Object.entries(over.past ?? {}).map(([slug, e]) => [`id-${slug}`, e]));
  const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
  const run = (options: JobOptions = full) =>
    runJob(
      createScoreCompaniesJob({
        now: () => NOW,
        loadCandidates: async () => ({ candidates, missing: [] }),
        async loadEvents() {
          const events = new Map(past);
          for (const w of written) {
            const evidenceSet = /evidence:(\w+)$/.exec(w.methodVersion)![1]!;
            const e: PastEvent = { rubricVersion: 'v2', evidenceSet, status: 'pending' };
            events.set(w.companyId, [e, ...(events.get(w.companyId) ?? [])]);
          }
          return events;
        },
        loadRubricId: async (version) => `rubric-${version}`,
        createAi: (runId) =>
          createAiClient({
            env: { apiKey: null, model: 'anthropic/claude-haiku-5.5', capUsd: 10 },
            store: callStore,
            runId,
            runBudgetUsd: over.budget ?? null,
            retry: { maxAttempts: 1 },
            transport: {
              mock: true,
              async send(request) {
                const { messages } = JSON.parse(request.body) as {
                  messages: { content: string }[];
                };
                const prompt = messages[1]!.content;
                const reply = over.reply?.(prompt, ++sent) ?? JSON.stringify(mockAnswer(prompt));
                return typeof reply === 'string'
                  ? { status: 200, bodyText: mockCompletion(reply) }
                  : reply;
              },
            },
          }),
        async removeUnqueued() {
          removals++;
          return 0;
        },
        async write(event) {
          written.push(event);
          return `event-${written.length}`;
        },
        record: (result) => recorded.push(result),
      }),
      options,
      { store, log: silent },
    );
  return { run, written, recorded, calls, removals: () => removals };
}

describe('score-companies job', () => {
  it('rates five categories and the overall, each citation from its own document', async () => {
    const t = setup([candidate('acme', FIVE)]);
    const result = await t.run();
    expect(result.status).toBe('completed');
    expect(result.counts).toMatchObject({ fetched: 1, valid: 1, inserted: 1, unchanged: 0 });
    expect(t.calls).toHaveLength(5);
    expect(t.calls[0]).toMatchObject({
      purpose: 'score_company',
      prompt_version: 'score-category-v3',
      rubric_version: 'v2',
      status: 'ok',
    });

    const [event] = t.written;
    expect(event).toMatchObject({
      companyId: 'id-acme',
      rubricId: 'rubric-v2',
      model: 'anthropic/claude-haiku-5.5',
      scoredAt: NOW.toISOString(),
      methodVersion: methodVersionOf(evidenceSetOf(FIVE)),
    });
    expect(event!.rows.map((r) => [r.category, r.rating ?? r.score])).toEqual([
      ['environment', 'Good'],
      ['animal_welfare', 'Mixed'],
      ['labour', 'Poor'],
      ['human_rights', 'Mixed'],
      ['politics_tax', 'Good'],
      // (100 + 50 + 0 + 50 + 100) / 5
      ['overall', 60],
    ]);
    // One source, agreeing, from this year: 0.2 + 0.2 + 0.2 (RUBRIC §5).
    expect(event!.rows[0]).toMatchObject({
      confidence: 0.6,
      aiCallId: 1,
      citations: [
        { documentId: 'env-1', stance: 'supports_good' },
        { documentId: 'env-2', stance: 'context' },
      ],
    });
    expect(event!.rows.at(-1)).toMatchObject({ grade: 'C+', aiCallId: null, citations: [] });
    expect(event!.reason).toContain('Environment Good (confidence 0.6)');
  });

  it('makes no call for a category with too little evidence, and gives no overall under three', async () => {
    const t = setup([
      candidate('acme', {
        environment: pair('env'),
        labour: [doc('lab-1')],
        human_rights: [doc('h-1', { signal: 'C' }), doc('h-2', { signal: 'C' })],
      }),
    ]);
    await t.run();
    expect(t.calls).toHaveLength(1);
    expect(t.written[0]!.rows.map((r) => r.category)).toEqual(['environment']);
    expect(t.written[0]!.reason).toMatch(/Not enough evidence: .*Labour/);
  });

  it('passes over a company with nothing to rate: it takes no place in a sample', async () => {
    const t = setup([
      candidate('empty', {}),
      candidate('thin', { labour: [doc('lab-1')] }),
      candidate('acme', FIVE),
    ]);
    const result = await t.run({ mode: 'sample', sampleSize: 1, trigger: 'cli' });
    expect(result.counts.fetched).toBe(1);
    expect(t.written.map((w) => w.companyId)).toEqual(['id-acme']);
  });

  it('drops a citation whose quote is not in the document, and renumbers the rationale', async () => {
    const environment = [doc('a', { signal: 'P' }), doc('b', { signal: 'P' }), doc('c')];
    const cite = (id: string, quote?: string): CategoryAnswer['citations'][number] => ({
      document: id,
      quote: quote ?? environment.find((d) => d.id === id)!.text,
      signal: 'P',
      finding: 'none',
    });
    const t = setup([candidate('acme', { environment })], {
      reply: () =>
        JSON.stringify({
          rating: 'Poor',
          rationale: 'Invented [1]. Scored low [2, 3].',
          citations: [cite('c', 'Words that no document holds.'), cite('a'), cite('b')],
        }),
    });
    await t.run();
    const [row] = t.written[0]!.rows;
    expect(row!.citations.map((c) => c.documentId)).toEqual(['a', 'b']);
    expect(row!.rationale).toBe('Invented. Scored low [1, 2].');
    expect(t.written[0]!.reason).toContain('1 of 3 citation(s) dropped');
  });

  describe('when the rule overrides the model’s rating', () => {
    const environment = pair('env', 'P');
    const answer = (rating: string, rationale: string, ids = ['env-1', 'env-2']) =>
      JSON.stringify({
        rating,
        rationale,
        citations: ids.map((id) => ({
          document: id,
          quote: environment.find((d) => d.id === id)!.text,
          signal: 'P',
          finding: 'none',
        })),
      });

    it('asks once for wording that fits, and keeps the rule’s rating', async () => {
      const t = setup([candidate('acme', { environment })], {
        reply: (_prompt, call) =>
          call === 1 ? answer('Mixed', 'So Mixed [1].') : answer('Poor', 'So Poor [1].'),
      });
      await t.run();
      expect(t.calls).toHaveLength(2);
      const [row] = t.written[0]!.rows;
      expect(row).toMatchObject({ rating: 'Poor', rationale: 'So Poor [1].', aiCallId: 2 });
      expect(t.written[0]!.reason).not.toContain('Check:');
      expect(t.recorded[0]!.categories[0]!.firstAnswer).toMatchObject({ rating: 'Mixed' });
    });

    it.each([
      ['insists', answer('Mixed', 'Still Mixed [1].')],
      ['changes what it cites, so the rating would differ', answer('Poor', 'x', ['env-2'])],
      ['gives no usable reply', 'not json'],
    ])('keeps the first answer, flagged, when the model %s', async (_, second) => {
      const t = setup([candidate('acme', { environment })], {
        reply: (_prompt, call) => (call === 1 ? answer('Mixed', 'So Mixed [1].') : second),
      });
      expect((await t.run()).status).toBe('completed');
      expect(t.calls).toHaveLength(2);
      const [row] = t.written[0]!.rows;
      expect(row).toMatchObject({ rating: 'Poor', rationale: 'So Mixed [1].', aiCallId: 1 });
      expect(t.written[0]!.reason).toContain('Model rated Mixed');
    });
  });

  it('writes nothing when no citation holds', async () => {
    const t = setup([candidate('acme', { environment: pair('env') })], {
      reply: () => JSON.stringify({ rating: 'Good', rationale: 'Good.', citations: [] }),
    });
    const result = await t.run();
    expect(result).toMatchObject({ status: 'completed', counts: { valid: 0, unchanged: 1 } });
    expect(t.written).toEqual([]);
  });

  it('a blocked call stops the batch, writes no part of its company, and is no clean run', async () => {
    // The budget holds two calls' worst cases, so the second company is cut off or never starts.
    const t = setup([candidate('acme', FIVE), candidate('next', FIVE)], { budget: 0.000001 });
    const result = await t.run();
    expect(result.status).toBe('completed_with_errors');
    expect(result.errorSummary).toMatch(/acme, environment: AI call budget_blocked/);
    expect(result.counts.fetched).toBe(1);
    expect(t.calls.map((c) => c.status)).toEqual(['budget_blocked']);
    expect(t.written).toEqual([]);
  });

  it('asks a bad reply again once; a company that still fails is not written, the next one is', async () => {
    const t = setup([candidate('acme', FIVE), candidate('next', { labour: pair('lab') })], {
      // acme: environment fails once, then labour's neighbour animal welfare fails twice.
      reply: (prompt, call) =>
        [1, 3, 4].includes(call) ? 'not json' : JSON.stringify(mockAnswer(prompt)),
    });
    const result = await t.run();
    expect(result.status).toBe('completed_with_errors');
    expect(t.calls.map((c) => c.status)).toEqual([
      'invalid_json',
      'ok',
      'invalid_json',
      'invalid_json',
      'ok',
    ]);
    expect(t.written.map((w) => w.companyId)).toEqual(['id-next']);
  });

  it('stops after three failed companies in a row', async () => {
    const t = setup(
      ['a', 'b', 'c', 'd', 'e'].map((s) => candidate(s, { labour: pair(s) })),
      { reply: () => 'not json' },
    );
    const result = await t.run();
    expect(result.counts.fetched).toBe(3);
    expect(t.calls).toHaveLength(6);
  });

  it('leaves a rejected company alone until its evidence changes', async () => {
    const rejected = (evidence: EvidenceByCategory): PastEvent[] => [
      {
        rubricVersion: 'v2',
        evidenceSet: evidenceSetOf(offerEvidence(evidence)),
        status: 'rejected',
      },
    ];
    const same = setup([candidate('acme', FIVE)], { past: { acme: rejected(FIVE) } });
    expect((await same.run()).counts.fetched).toBe(0);
    expect(same.calls).toHaveLength(0);

    const more = { ...FIVE, labour: [...FIVE.labour!, doc('new')] };
    const changed = setup([candidate('acme', more)], { past: { acme: rejected(FIVE) } });
    await changed.run();
    expect(changed.written).toHaveLength(1);
  });

  it('a second run calls nothing and writes nothing', async () => {
    const t = setup([candidate('acme', FIVE), candidate('next', { labour: pair('lab') })]);
    await t.run();
    expect(t.written).toHaveLength(2);
    const calls = t.calls.length;
    expect((await t.run()).counts).toMatchObject({ fetched: 0, inserted: 0 });
    expect(t.calls).toHaveLength(calls);
    expect(t.written).toHaveLength(2);
  });

  it('a dry run asks, records and writes nothing, also for a company already scored', async () => {
    const t = setup([candidate('acme', FIVE)]);
    await t.run();
    const result = await t.run({ mode: 'dry_run', trigger: 'cli' });
    expect(result.counts).toMatchObject({ fetched: 1, valid: 1, inserted: 0 });
    expect(t.calls).toHaveLength(10);
    expect(t.recorded).toHaveLength(2);
    expect(t.written).toHaveLength(1);
    // Only the real run cleans up after a killed one.
    expect(t.removals()).toBe(1);
  });
});

describe('evidenceSetOf', () => {
  it('ignores the order of the documents, and changes with a text, a signal or a new document', () => {
    const base = evidenceSetOf(FIVE);
    expect(base).toMatch(/^[0-9a-f]{16}$/);
    expect(evidenceSetOf({ ...FIVE, labour: [...FIVE.labour!].reverse() })).toBe(base);
    const [first, second] = FIVE.labour!;
    for (const labour of [
      [{ ...first!, text: 'Other words.' }, second!],
      [{ ...first!, signal: 'M' as const }, second!],
      [{ ...first!, finding: 'lesser' as const }, second!],
      [first!, second!, doc('new')],
    ]) {
      expect(evidenceSetOf({ ...FIVE, labour })).not.toBe(base);
    }
  });
});

describe('standingEvent', () => {
  const e = (status: PastEvent['status'], evidenceSet = 'a', rubricVersion = 'v2'): PastEvent => ({
    rubricVersion,
    evidenceSet,
    status,
  });
  it.each([
    [[], null],
    [[e('pending')], 'pending'],
    [[e('approved')], 'approved'],
    [[e('superseded')], null],
    [[e('pending', 'b')], null],
    [[e('approved', 'a', 'v1')], null],
    [[e('rejected')], 'rejected'],
    [[e('rejected', 'b')], null],
    // Rejected before the version that is published now.
    [[e('approved'), e('rejected')], 'approved'],
    // The last word on other evidence doesn't reopen the published version of this evidence.
    [[e('rejected', 'b'), e('approved')], 'approved'],
    [[e('pending', 'b'), e('rejected')], null],
  ] as const)('%j → %s', (events, expected) => {
    expect(standingEvent(events, 'a')).toBe(expected);
  });
});

describe('pastEventOf', () => {
  it('reads the evidence set from the AI rows, also when an admin edited one', () => {
    const ai = methodVersionOf('0123456789abcdef');
    expect(
      pastEventOf('v1', [
        { review_status: 'superseded', method_version: ai },
        { review_status: 'approved', method_version: 'admin-score-review@1.0.0' },
      ]),
    ).toEqual({ rubricVersion: 'v1', evidenceSet: '0123456789abcdef', status: 'approved' });
  });
});

describe('evidenceFor', () => {
  const row = (company_id: string, id: string, over: Partial<StoredEvidenceRow> = {}) => ({
    company_id,
    category: 'labour' as const,
    origin: 'independent' as const,
    counted_as: `source-${id}`,
    signal: null,
    finding: null,
    passages: [`Passage of ${id}.`],
    document: { id, title: `Title ${id}`, publisher: null, url: `https://example.com/${id}` },
    date: null,
    ...over,
  });
  // sub → arm → top; hidden → arm; below → hidden.
  const paths: Record<string, string[]> = {
    top: ['top'],
    arm: ['arm', 'top'],
    sub: ['sub', 'arm', 'top'],
    hidden: ['hidden', 'arm', 'top'],
    below: ['below', 'hidden', 'arm', 'top'],
    other: ['other'],
  };
  const shown = new Map(['top', 'arm', 'sub', 'below', 'other'].map((id) => [id, { name: id }]));
  const of = (id: string, rows: StoredEvidenceRow[]) =>
    evidenceFor({ id, slug: id, name: id }, rows, (c) => paths[c] ?? [], shown).labour ?? [];

  it('takes the company’s own and its shown subsidiaries’ evidence, and never the parent’s', () => {
    const rows = Object.keys(paths).map((c) => row(c, `d-${c}`));
    expect(of('arm', rows).map((d) => [d.id, d.about])).toEqual([
      ['d-arm', undefined],
      ['d-sub', 'sub'],
    ]);
    expect(of('top', rows).map((d) => d.id)).toEqual(['d-top', 'd-arm', 'd-sub']);
  });

  it('takes the finding a release was read as', () => {
    expect(of('arm', [row('arm', 'release', { finding: 'serious' })])[0]).toMatchObject({
      signal: null,
      finding: 'serious',
    });
  });

  it('makes one document of a page stored for two companies of the group', () => {
    const documents = of('arm', [
      row('sub', 'page', { passages: ['Shared.', 'Of the subsidiary.'], signal: 'P' }),
      row('arm', 'page', { passages: ['Shared.', 'Of the arm.'], signal: 'M' }),
    ]);
    expect(documents).toHaveLength(1);
    expect(documents[0]).toMatchObject({ signal: 'M' });
    expect(documents[0]!.text).toBe(
      ['Shared.', 'Of the arm.', 'Of the subsidiary.'].join(PASSAGE_SEPARATOR),
    );
  });
});
