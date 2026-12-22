// `job score-companies` (P7.18): rates companies from their stored evidence, into the review queue.
//
//   for each company, by products: evidence per category (its own and its subsidiaries') → select
//   → one model call per category that has enough → citation check, rule, confidence (packages/core/src/scoring)
//   → one pending score event with its citations and one queue row (db/writers/scoring.ts)
//
// The model gives signals and quotes; code gives the ratings (D-176). Nothing is approved here (D-006).
// A category without two documents and a possible signal makes no call. A company whose event is
// pending or published for the same rubric and the same evidence isn't scored again, and neither is
// one whose last event an admin rejected, until its evidence changes. A company is written whole or not at all.
//
// `--dry-run` makes the same paid calls and writes no score. It ignores earlier events, since it adds
// none: P7.19 measures the scorer against itself that way.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  ANSWER_SCHEMA_NAME,
  type CategoryAnswer,
  CategoryAnswerSchema,
  type CheckedCategory,
  type EvidenceDocument,
  type FlagCode,
  PASSAGE_SEPARATOR,
  type PromptMessage,
  RATED_CATEGORIES,
  RUBRIC_CATEGORIES,
  RUBRIC_VERSION,
  type RatedCategory,
  type RollUp,
  SCORE_PROMPT_VERSION,
  buildCategoryPrompt,
  buildRewordPrompt,
  canBeRated,
  checkCategoryAnswer,
  contentHash,
  renumberRationale,
  rollUp,
  selectEvidence,
} from '@sarvis/core';

import type { AiCallFailure, AiCallOk } from '../../../supabase/functions/_shared/ai/types.ts';
import { type AiClient, createAiClient } from '../ai/client.ts';
import { parseAiEnv } from '../ai/env.ts';
import { dbAiCallStore } from '../ai/log.ts';
import { mockScorer } from '../ai/mock-scorer.ts';
import type { ServiceClient } from '../db/client.ts';
import { type AnyRow, PAGE_SIZE, fail, selectIn } from '../db/query.ts';
import {
  type NewScoreEvent,
  type ScoreEventRow,
  aiFactSourceId,
  removeUnqueuedScoreEvents,
  writeScoreEvent,
} from '../db/writers/scoring.ts';
import { loadEnv, requireTarget } from '../env.ts';
import { CancelledError, CatalogError, ConfigurationError } from '../errors.ts';
import { emptyUpsertCounts } from '../runs/progress.ts';
import { SCORED_ON } from '../sources/gdelt/index.ts';
import type { SourceEvent } from '../sources/source.ts';
import { parseBudget } from './categorize-ai.ts';
import type { CommandOptions, Job, JobSetup } from './job.ts';

export const SCORE_COMPANIES_JOB_NAME = 'score-companies';
export const SCORE_COMPANIES_JOB_VERSION = '1.1.0';

/** A run's budget when `--run-budget` isn't given. */
export const DEFAULT_SCORE_BUDGET_USD = 0.5;

/** Options beyond `--sample` and `--dry-run`. */
export const SCORE_COMPANIES_OPTIONS: CommandOptions = {
  /** Only these companies: a slug, or several with commas. */
  company: { type: 'string' },
  /** Call no model. */
  mock: { type: 'boolean' },
  /** Also save the answers in this folder, for the gold runs (P7.19). */
  out: { type: 'string' },
  /** US dollars this run may spend (default DEFAULT_SCORE_BUDGET_USD). */
  'run-budget': { type: 'string' },
};

/** Reasoning counts towards it, so it is well above the ~2,500 tokens of the longest answer. */
const MAX_TOKENS = 8_000;
const TIMEOUT_MS = 180_000;
/** A run stops after this many failed companies in a row: the provider is down, or out of credit. */
const MAX_FAILURES_IN_A_ROW = 3;

// ---------------------------------------------------------------------------------------------
// What there is to score

export type EvidenceByCategory = Partial<Record<RatedCategory, EvidenceDocument[]>>;

export interface ScoredCompany {
  id: string;
  slug: string;
  name: string;
}

/** A company on the list with everything stored about it and the companies it controls. */
export interface Candidate {
  company: ScoredCompany;
  evidence: EvidenceByCategory;
}

/** The documents each category's call is offered; a category that can't be rated isn't in it. */
export function offerEvidence(evidence: EvidenceByCategory): EvidenceByCategory {
  const offered: EvidenceByCategory = {};
  for (const category of RATED_CATEGORIES) {
    const documents = selectEvidence(evidence[category] ?? []);
    if (canBeRated(documents)) offered[category] = documents;
  }
  return offered;
}

/** Identifies what the model would read: the same documents, texts and signals give the same value. */
export function evidenceSetOf(offered: EvidenceByCategory): string {
  const categories = RATED_CATEGORIES.map((category) =>
    (offered[category] ?? [])
      .map((d) => [
        d.id,
        d.source,
        d.origin,
        d.date,
        d.signal ?? null,
        d.finding ?? null,
        d.title,
        d.text,
      ])
      .sort((a, b) => (a[0]! < b[0]! ? -1 : 1)),
  );
  return contentHash({ categories }).slice(0, 16);
}

/** `company_scores.method_version`: the prompt, and the evidence set it was given. */
export const methodVersionOf = (evidenceSet: string) =>
  `${SCORE_PROMPT_VERSION}|evidence:${evidenceSet}`;
const evidenceSetIn = (methodVersion: string): string | null =>
  /\|evidence:([0-9a-f]{16})$/.exec(methodVersion)?.[1] ?? null;

/** An earlier event of a company, as the job needs it. */
export interface PastEvent {
  rubricVersion: string;
  evidenceSet: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'superseded' | null;
}

/** An event's state from its rows, as `private.score_event_status` gives it. */
export function pastEventOf(
  rubricVersion: string,
  rows: readonly { review_status: string; method_version: string }[],
): PastEvent {
  const has = (status: string) => rows.some((r) => r.review_status === status);
  const status = (['pending', 'approved', 'rejected', 'superseded'] as const).find(has) ?? null;
  // An admin's edit is a row of its own, so not every row carries the evidence set.
  const evidenceSet = rows.map((r) => evidenceSetIn(r.method_version)).find((s) => s !== null);
  return { rubricVersion, evidenceSet: evidenceSet ?? null, status };
}

/** Why a company isn't scored again, or null. `events` is newest first. */
export function standingEvent(
  events: readonly PastEvent[],
  evidenceSet: string,
): 'pending' | 'approved' | 'rejected' | null {
  const last = events[0];
  if (last?.status === 'rejected' && last.evidenceSet === evidenceSet) return 'rejected';
  for (const e of events) {
    if (e.rubricVersion !== RUBRIC_VERSION || e.evidenceSet !== evidenceSet) continue;
    if (e.status === 'pending' || e.status === 'approved') return e.status;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Asking

/** A company that couldn't be scored this time: nothing of it is written, and the next company still runs. */
export class ScoreCallError extends CatalogError {
  readonly blocked: boolean;

  constructor(
    company: ScoredCompany,
    category: RatedCategory,
    result: Pick<AiCallFailure, 'status' | 'error'>,
  ) {
    super(
      'source_response_error',
      `${company.slug}, ${category}: AI call ${result.status}: ${result.error}`,
      { retryable: false },
    );
    this.name = 'ScoreCallError';
    this.blocked = result.status === 'budget_blocked';
  }
}

export interface ScoredCategory {
  category: RatedCategory;
  evidence: EvidenceDocument[];
  answer: CategoryAnswer;
  checked: CheckedCategory;
  callId: number | null;
  /** The model's first answer, when the rule overrode its rating and it was asked for new wording. */
  firstAnswer?: CategoryAnswer;
}

export interface Spent {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
}

/**
 * One category: the call, asked again once when the reply is unusable, then the checks. When the rule
 * overrides the model's rating, one more call asks for a rationale that fits. Only the wording may
 * come from it: its citations must give the same rating, or the first answer stays, flagged.
 */
async function scoreCategory(
  ai: Pick<AiClient, 'call'>,
  company: ScoredCompany,
  category: RatedCategory,
  evidence: EvidenceDocument[],
  scoredOn: string,
  spent: Spent,
): Promise<ScoredCategory> {
  const ask = async (messages: PromptMessage[]) => {
    const result = await ai.call({
      purpose: 'score_company',
      promptVersion: SCORE_PROMPT_VERSION,
      rubricVersion: RUBRIC_VERSION,
      messages,
      schema: CategoryAnswerSchema,
      schemaName: ANSWER_SCHEMA_NAME,
      maxTokens: MAX_TOKENS,
      timeoutMs: TIMEOUT_MS,
    });
    spent.calls += result.attempts > 0 ? 1 : 0;
    spent.inputTokens += result.usage.inputTokens;
    spent.outputTokens += result.usage.outputTokens;
    spent.costUsd += result.usage.costUsd ?? 0;
    spent.latencyMs += result.latencyMs ?? 0;
    if (!result.ok && result.status === 'budget_blocked') {
      throw new ScoreCallError(company, category, result);
    }
    return result;
  };
  const scored = (r: AiCallOk<CategoryAnswer>): ScoredCategory => ({
    category,
    evidence,
    answer: r.data,
    checked: checkCategoryAnswer(r.data, evidence, scoredOn),
    callId: r.callId,
  });

  const messages = buildCategoryPrompt({ company, category, evidence, scoredOn });
  let reply = await ask(messages);
  if (!reply.ok) reply = await ask(messages);
  if (!reply.ok) throw new ScoreCallError(company, category, reply);
  const first = scored(reply);
  const { outcome, modelOutcome } = first.checked;
  if (outcome === modelOutcome || outcome === 'not_enough_evidence') return first;

  const again = await ask(buildRewordPrompt(messages, first.answer, first.checked));
  if (!again.ok) return first;
  const second = scored(again);
  const fits = second.checked.outcome === outcome && second.checked.modelOutcome === outcome;
  return fits ? { ...second, firstAnswer: first.answer } : first;
}

/** Everything one company's calls gave. */
export interface CompanyResult {
  company: ScoredCompany;
  scoredAt: string;
  model: string;
  evidenceSet: string;
  /** Every category that made a call. The others had too little evidence. */
  categories: ScoredCategory[];
  overall: RollUp;
  spent: Spent;
}

const label = (category: RatedCategory) => RUBRIC_CATEGORIES[category].label;

/** The flags a reviewer should look at. The others say what the rule does with every claim or table. */
const WORTH_A_LOOK: ReadonlySet<FlagCode> = new Set([
  'rating_overridden',
  'citations_dropped',
  'unoffered_document_cited',
  'admission_against_interest',
  'finding_out_of_window',
  'counting_evidence_not_cited',
]);
const MAX_REASON_CHARS = 2_000;

/** The queue row's text: the ratings, what has no rating, and what to check. */
export function reviewReason(result: CompanyResult): string {
  const rated = result.categories.filter((c) => c.checked.outcome !== 'not_enough_evidence');
  const ratings = rated.map(
    (c) => `${label(c.category)} ${c.checked.outcome} (confidence ${c.checked.confidence})`,
  );
  const unrated = RATED_CATEGORIES.filter((k) => !rated.some((c) => c.category === k)).map(label);
  const checks = result.categories.flatMap((c) =>
    c.checked.flags
      .filter((f) => WORTH_A_LOOK.has(f.code))
      .map((f) => `${label(c.category)}: ${f.detail}`),
  );
  return [
    `AI ratings, rubric ${RUBRIC_VERSION}: ${ratings.join(', ')}.`,
    ...(unrated.length ? [`Not enough evidence: ${unrated.join(', ')}.`] : []),
    ...(checks.length ? [`Check: ${checks.join(' ')}`] : []),
  ]
    .join(' ')
    .slice(0, MAX_REASON_CHARS);
}

/** The event's rows: the rated categories, and the overall when there is one (three of them, RUBRIC §4). */
export function scoreRows(result: CompanyResult): ScoreEventRow[] {
  const rows: ScoreEventRow[] = result.categories.flatMap(({ checked, category, callId }) =>
    checked.outcome === 'not_enough_evidence' || checked.confidence === null
      ? []
      : [
          {
            category,
            rating: checked.outcome,
            score: null,
            grade: null,
            rationale: renumberRationale(checked.rationale, checked.citations),
            confidence: checked.confidence,
            aiCallId: callId,
            citations: checked.citations.map((c) => ({
              documentId: c.documentId,
              quote: c.quote,
              stance: c.stance,
            })),
          },
        ],
  );
  const { score, grade, confidence } = result.overall;
  if (score !== null && confidence !== null) {
    // Its citations are copied from the categories when it is approved (D-178).
    rows.push({
      category: 'overall',
      rating: null,
      score,
      grade,
      rationale: null,
      confidence,
      aiCallId: null,
      citations: [],
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------
// The job

export interface ScoreCompaniesDeps {
  /** The companies to score with their evidence, in the order to take them; and the slugs that name none. */
  loadCandidates(): Promise<{ candidates: Candidate[]; missing: string[] }>;
  /** Earlier events by company, newest first. */
  loadEvents(companyIds: string[]): Promise<Map<string, PastEvent[]>>;
  /** The id of the rubric the ratings follow. */
  loadRubricId(version: string): Promise<string>;
  createAi(runId: string): AiClient;
  /** Removes the events a killed run left; returns how many. */
  removeUnqueued(): Promise<number>;
  write(event: NewScoreEvent): Promise<string>;
  /** Keeps one company's evidence and answers (`--out`). */
  record?(result: CompanyResult): void;
  now?: () => Date;
}

interface Todo {
  /** The place in the order, as text the runner can page by. */
  id: string;
  company: ScoredCompany;
  offered: EvidenceByCategory;
  evidenceSet: string;
}

export function createScoreCompaniesJob(deps: ScoreCompaniesDeps): Job<Todo, NewScoreEvent> {
  const now = deps.now ?? (() => new Date());
  let todo: Todo[] = [];
  let rubricId = '';
  let ai: AiClient | undefined;
  let failures = 0;
  let stopped = false;
  const total: Spent & { scored: number; unrated: number } = {
    scored: 0,
    unrated: 0,
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    latencyMs: 0,
  };

  return {
    name: SCORE_COMPANIES_JOB_NAME,
    version: SCORE_COMPANIES_JOB_VERSION,
    // One company per batch: a failed one costs itself only.
    batchSize: 1,

    async prepare(ctx) {
      rubricId = await deps.loadRubricId(RUBRIC_VERSION);
      ai = deps.createAi(ctx.runId);
      const removed = ctx.dryRun ? 0 : await deps.removeUnqueued();
      const { candidates, missing } = await deps.loadCandidates();
      if (missing.length > 0) {
        ctx.log.warn('Companies on the list that are not shown to users are left out.', {
          missing: missing.slice(0, 20),
        });
      }
      const withEvidence = candidates.flatMap(({ company, evidence }, i): Todo[] => {
        const offered = offerEvidence(evidence);
        if (Object.keys(offered).length === 0) return [];
        const id = String(i + 1).padStart(6, '0');
        return [{ id, company, offered, evidenceSet: evidenceSetOf(offered) }];
      });
      const events = ctx.dryRun
        ? new Map<string, PastEvent[]>()
        : await deps.loadEvents(withEvidence.map((t) => t.company.id));
      const standing = { pending: 0, approved: 0, rejected: 0 };
      todo = withEvidence.filter((t) => {
        const why = standingEvent(events.get(t.company.id) ?? [], t.evidenceSet);
        if (why) standing[why]++;
        return why === null;
      });
      ctx.log.info('Scorer ready.', {
        model: ai.model,
        mock: ai.mock,
        listed: candidates.length,
        withoutEnoughEvidence: candidates.length - withEvidence.length,
        standing,
        toScore: todo.length,
        unqueuedEventsRemoved: removed,
      });
    },

    // Nothing more to read once the run has stopped: the rest is the next run's.
    read: async (after, limit) =>
      stopped ? [] : todo.filter((t) => after === null || t.id > after).slice(0, limit),
    idOf: (t) => t.id,

    async work([item], ctx) {
      const { company, offered, evidenceSet } = item!;
      const scoredAt = now().toISOString();
      const spent: Spent = { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, latencyMs: 0 };
      const categories: ScoredCategory[] = [];
      try {
        for (const category of RATED_CATEGORIES) {
          const evidence = offered[category];
          if (!evidence) continue;
          if (ctx.signal.aborted) throw new CancelledError();
          categories.push(
            await scoreCategory(ai!, company, category, evidence, scoredAt.slice(0, 10), spent),
          );
        }
        failures = 0;
      } catch (err) {
        // Thrown on, so the run ends "completed with errors" (exit 2) and this company stays unwritten.
        if (err instanceof ScoreCallError) {
          stopped = err.blocked || ++failures >= MAX_FAILURES_IN_A_ROW;
        }
        throw err;
      } finally {
        total.calls += spent.calls;
        total.inputTokens += spent.inputTokens;
        total.outputTokens += spent.outputTokens;
        total.costUsd += spent.costUsd;
        total.latencyMs += spent.latencyMs;
      }

      const result: CompanyResult = {
        company,
        scoredAt,
        model: ai!.model,
        evidenceSet,
        categories,
        overall: rollUp(
          Object.fromEntries(
            categories.map((c) => [
              c.category,
              { outcome: c.checked.outcome, confidence: c.checked.confidence },
            ]),
          ),
        ),
        spent,
      };
      deps.record?.(result);
      const rows = scoreRows(result);
      const event: SourceEvent = {
        severity: rows.length > 0 ? 'info' : 'warn',
        eventType: rows.length > 0 ? 'company_scored' : 'company_unrated',
        message:
          rows.length > 0
            ? `${company.slug}: ${reviewReason(result)}`
            : `${company.slug}: no category could be rated from the citations that held, so nothing is queued.`,
        details: {
          company: company.slug,
          ratings: Object.fromEntries(categories.map((c) => [c.category, c.checked.outcome])),
          skipped: RATED_CATEGORIES.filter((c) => !offered[c]),
          overall: result.overall.score,
          citations: categories.reduce((n, c) => n + c.checked.citations.length, 0),
          dropped: categories.reduce((n, c) => n + c.checked.dropped.length, 0),
          reworded: categories.filter((c) => c.firstAnswer).map((c) => c.category),
          evidence_set: evidenceSet,
          calls: spent.calls,
          input_tokens: spent.inputTokens,
          output_tokens: spent.outputTokens,
          cost_usd: spent.costUsd,
          seconds: Math.round(spent.latencyMs / 100) / 10,
        },
      };
      if (rows.length === 0) {
        total.unrated++;
        return { changes: [], unchanged: 1, events: [event] };
      }
      total.scored++;
      return {
        changes: [
          {
            companyId: company.id,
            rubricId,
            model: ai!.model,
            methodVersion: methodVersionOf(evidenceSet),
            scoredAt,
            runId: ctx.runId,
            reason: reviewReason(result),
            rows,
          },
        ],
        unchanged: 0,
        events: [event],
      };
    },

    async write(changes) {
      for (const event of changes) await deps.write(event);
      return { ...emptyUpsertCounts(), inserted: changes.length };
    },

    finish() {
      const done = total.scored + total.unrated;
      return [
        {
          severity: stopped ? 'warn' : 'info',
          eventType: 'score_companies_summary',
          message:
            `${total.scored} companies scored, ${total.unrated} without a rating, US$${total.costUsd.toFixed(4)}.` +
            (stopped ? ` Stopped early: ${ai?.blockedReason ?? 'too many failed calls'}.` : ''),
          details: {
            scored: total.scored,
            unrated: total.unrated,
            calls: total.calls,
            input_tokens: total.inputTokens,
            output_tokens: total.outputTokens,
            cost_usd: total.costUsd,
            cost_per_company_usd: done > 0 ? total.costUsd / done : null,
            model: ai?.model ?? null,
            prompt_version: SCORE_PROMPT_VERSION,
            rubric_version: RUBRIC_VERSION,
          },
        },
      ];
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The database

/** One `company_evidence` row with its document. */
export interface StoredEvidenceRow {
  company_id: string;
  category: RatedCategory;
  origin: 'independent' | 'company';
  counted_as: string;
  signal: EvidenceDocument['signal'];
  finding: EvidenceDocument['finding'];
  passages: string[];
  document: { id: string; title: string | null; publisher: string | null; url: string };
  /** `YYYY-MM-DD`. */
  date: string | null;
}

/**
 * The evidence of `company`: its own rows and those of the companies under it. `pathOf` gives a
 * company's owners from itself up; a company users can't see, on the way or at its end, breaks it
 * off (D-144). A page stored for two companies of the group is one document with both passages.
 */
export function evidenceFor(
  company: ScoredCompany,
  rows: readonly StoredEvidenceRow[],
  pathOf: (companyId: string) => readonly string[],
  shown: ReadonlyMap<string, { name: string }>,
): EvidenceByCategory {
  const out: EvidenceByCategory = {};
  const inGroup = (id: string) => {
    if (id === company.id) return true;
    const path = pathOf(id);
    const top = path.indexOf(company.id);
    return top > 0 && path.slice(0, top).every((p) => shown.has(p));
  };
  const mine = rows.filter((r) => inGroup(r.company_id));
  // The company's own rows first, so a shared page keeps what was recorded for the company itself.
  mine.sort((a, b) => Number(b.company_id === company.id) - Number(a.company_id === company.id));
  for (const r of mine) {
    const documents = (out[r.category] ??= []);
    const same = documents.find((d) => d.id === r.document.id);
    if (same) {
      const passages = new Set([...same.text.split(PASSAGE_SEPARATOR), ...r.passages]);
      same.text = [...passages].join(PASSAGE_SEPARATOR);
      continue;
    }
    documents.push({
      id: r.document.id,
      source: r.counted_as,
      origin: r.origin,
      ...(r.company_id === company.id ? {} : { about: shown.get(r.company_id)!.name }),
      title: r.document.title ?? r.document.url,
      publisher: r.document.publisher,
      url: r.document.url,
      date: r.date,
      text: r.passages.join(PASSAGE_SEPARATOR),
      signal: r.signal ?? null,
      finding: r.finding ?? null,
    });
  }
  return out;
}

/** The scoring list's slugs, by products. */
async function listedSlugs(db: ServiceClient): Promise<string[]> {
  const slugs: string[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await db
      .rpc('admin_scoring_targets')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) fail('Reading the scoring list', error);
    slugs.push(...data.map((t) => t.slug));
    if (data.length < PAGE_SIZE) return slugs;
  }
}

const COMPANY_COLUMNS = 'id, slug, name, status, review_status';
/** As `private.company_shown`; a defunct company's facts count, but it is never scored itself. */
const isShown = (c: AnyRow) =>
  c.review_status === 'approved' && (c.status === 'active' || c.status === 'defunct');

/** The candidates in order: `slugs`, or the whole scoring list. Four groups are rated on their arm (D-188). */
export async function loadCandidates(
  db: ServiceClient,
  slugs: readonly string[] | null,
): Promise<{ candidates: Candidate[]; missing: string[] }> {
  const wanted = [
    ...new Set((slugs ?? (await listedSlugs(db))).map((slug) => SCORED_ON[slug] ?? slug)),
  ];
  const targets = new Map(
    (await selectIn(db, 'companies', COMPANY_COLUMNS, 'slug', wanted))
      .filter((c) => isShown(c) && c.status === 'active')
      .map((c) => [c.slug as string, c]),
  );

  const stored: AnyRow[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await db
      .from('company_evidence')
      .select(
        'id, company_id, category, origin, counted_as, signal, finding, passages, documents(id, title, publisher, url, published_at)',
      )
      .order('id')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) fail('Reading company_evidence', error);
    stored.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  const rows = stored.map((r): StoredEvidenceRow => {
    const { published_at, ...document } = r.documents as StoredEvidenceRow['document'] & {
      published_at: string | null;
    };
    return {
      ...(r as unknown as StoredEvidenceRow),
      document,
      date: published_at?.slice(0, 10) ?? null,
    };
  });

  const owners = new Map<string, string[]>();
  const ids = [...new Set(rows.map((r) => r.company_id))];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db
      .from('company_ultimate_parent')
      .select('company_id, path')
      .in('company_id', ids.slice(i, i + 200));
    if (error) fail('Reading company_ultimate_parent', error);
    for (const r of data) owners.set(r.company_id!, r.path ?? []);
  }
  const shown = new Map(
    (
      await selectIn(db, 'companies', COMPANY_COLUMNS, 'id', [
        ...ids,
        ...[...owners.values()].flat(),
      ])
    )
      .filter(isShown)
      .map((c) => [c.id as string, { name: c.name as string }]),
  );

  const candidates: Candidate[] = [];
  const missing: string[] = [];
  for (const slug of wanted) {
    const c = targets.get(slug);
    if (!c) {
      missing.push(slug);
      continue;
    }
    const company = { id: c.id as string, slug, name: c.name as string };
    candidates.push({
      company,
      evidence: evidenceFor(company, rows, (id) => owners.get(id) ?? [], shown),
    });
  }
  return { candidates, missing };
}

export async function loadPastEvents(
  db: ServiceClient,
  companyIds: string[],
): Promise<Map<string, PastEvent[]>> {
  const events = await selectIn(
    db,
    'score_events',
    'id, company_id, created_at, rubrics(version)',
    'company_id',
    companyIds,
  );
  const rows = new Map<string, { review_status: string; method_version: string }[]>();
  for (const r of await selectIn(
    db,
    'company_scores',
    'id, event_id, review_status, method_version',
    'event_id',
    events.map((e) => e.id),
  )) {
    const list = rows.get(r.event_id as string) ?? [];
    list.push(r as { review_status: string; method_version: string });
    rows.set(r.event_id as string, list);
  }
  const newestFirst = events
    .map((e) => ({ e, at: Date.parse(e.created_at as string) }))
    .sort((a, b) => b.at - a.at);
  const out = new Map<string, PastEvent[]>();
  for (const { e } of newestFirst) {
    const list = out.get(e.company_id as string) ?? [];
    list.push(
      pastEventOf((e.rubrics as { version: string }).version, rows.get(e.id as string) ?? []),
    );
    out.set(e.company_id as string, list);
  }
  return out;
}

/** The database half of the job. `slugs`: only these companies; null for the scoring list. */
export function supabaseScoreCompaniesDeps(
  db: ServiceClient,
  slugs: readonly string[] | null,
): Omit<ScoreCompaniesDeps, 'createAi' | 'record'> {
  let sourceId: Promise<string> | undefined;
  return {
    async loadCandidates() {
      const loaded = await loadCandidates(db, slugs);
      if (slugs && loaded.missing.length > 0) {
        throw new ConfigurationError(
          `--company: no active, approved company ${loaded.missing.join(', ')}.`,
        );
      }
      return loaded;
    },
    loadEvents: (companyIds) => loadPastEvents(db, companyIds),
    async loadRubricId(version) {
      const { data, error } = await db
        .from('rubrics')
        .select('id')
        .eq('version', version)
        .maybeSingle();
      if (error) fail('Reading the rubric', error);
      if (!data) throw new ConfigurationError(`The rubrics table has no ${version}.`);
      return data.id;
    },
    removeUnqueued: () => removeUnqueuedScoreEvents(db),
    async write(event) {
      sourceId ??= aiFactSourceId(db);
      return writeScoreEvent(db, event, await sourceId);
    },
  };
}

/** One file per company in `dir`: the evidence each category was offered, the model's answer and the checked result. */
function recordTo(dir: string): (result: CompanyResult) => void {
  mkdirSync(dir, { recursive: true });
  return (result) =>
    writeFileSync(
      resolve(dir, `${result.company.slug}.json`),
      `${JSON.stringify({ rubric: RUBRIC_VERSION, prompt: SCORE_PROMPT_VERSION, ...result }, null, 2)}\n`,
      'utf8',
    );
}

/** The registered factory: builds the job against `db`. Throwing here stops before a run row exists. */
export function scoreCompaniesJob(db: ServiceClient, setup: JobSetup): Job<Todo, NewScoreEvent> {
  const { company, mock, out } = setup.options;
  const runBudgetUsd = parseBudget(setup.options['run-budget'], DEFAULT_SCORE_BUDGET_USD);
  const slugs =
    typeof company === 'string'
      ? company
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : null;
  if (slugs?.length === 0) throw new ConfigurationError('--company needs a slug.');
  // A mock's scores mean nothing, so they never reach the hosted project's review queue (D-168).
  if (mock) requireTarget(loadEnv(), 'local', `job ${SCORE_COMPANIES_JOB_NAME} --mock`);
  const env = parseAiEnv(process.env);
  if (!mock && env.apiKey === null) throw new ConfigurationError('OPENROUTER_API_KEY is not set.');

  return createScoreCompaniesJob({
    ...supabaseScoreCompaniesDeps(db, slugs),
    createAi: (runId) =>
      createAiClient({
        env,
        store: dbAiCallStore(db),
        runId,
        runBudgetUsd,
        ...(mock ? { transport: mockScorer() } : {}),
      }),
    record: typeof out === 'string' ? recordTo(resolve(setup.cwd, out)) : undefined,
  });
}
