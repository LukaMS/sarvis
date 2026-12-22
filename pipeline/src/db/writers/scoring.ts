// Company scores, certifications and company events (DATA_MODEL §3.6, D-038). Every row arrives
// `pending`, and a reviewed row is left alone. Legacy scores key on (company, category); AI and
// manual scores are append-only events, so they are always inserted. The scoring job's events (P7.18,
// D-178) go through `writeScoreEvent` at the end of this file.
import { randomUUID } from 'node:crypto';

import type { TablesInsert } from '@sarvis/core';

import { ConfigurationError } from '../../errors.ts';
import { logger } from '../../log.ts';
import type { ServiceClient } from '../client.ts';
import type { KeyedSpec } from '../keyed.ts';
import { type AnyRow, chunked, fail, PAGE_SIZE, READ_CHUNK, selectIn } from '../query.ts';
import { type DomainWriter, loadSources, resolverFor, writeRecords } from './common.ts';
import { queueForReview, scoreEventItem } from './review.ts';

const reviewed = (stored: AnyRow) => stored.review_status !== 'pending';
const PROV = 'review_status, source_id, source_url, method';

type ScorePayload = TablesInsert<'company_scores'>;

const SCORE_COLUMNS = `id, company_id, rubric_id, category, rating, score, grade, rationale, confidence, model, ai_call_id, ${PROV}`;

const scoreSpec: KeyedSpec<ScorePayload> = {
  table: 'company_scores',
  columns: SCORE_COLUMNS,
  load: (db, payloads) =>
    selectIn(
      db,
      'company_scores',
      SCORE_COLUMNS,
      'company_id',
      payloads.filter((p) => p.method === 'legacy-import').map((p) => p.company_id),
      (q) => q.eq('method', 'legacy-import'),
    ),
  keys: (r) => [
    r.method === 'legacy-import' && `legacy:${r.company_id as string}:${r.category as string}`,
  ],
  label: (p) => `${p.company_id}:${p.category}@${p.method === 'legacy-import' ? '' : p.fetched_at}`,
  keep: ['company_id', 'category'],
  frozen: reviewed,
};

export function companyScoreWriter(db: ServiceClient): DomainWriter<'company_score'> {
  return {
    async upsert(records, ctx) {
      const refs = resolverFor(db, ctx);
      await loadSources(refs, records);
      await refs.loadSlugs(
        'companies',
        records.map((r) => r.company_slug),
      );
      const rubrics = new Map(
        (
          await selectIn(
            db,
            'rubrics',
            'id, version',
            'version',
            records.map((r) => r.rubric_version),
          )
        ).map((r) => [r.version as string, r.id as string]),
      );
      return writeRecords({
        db,
        kind: 'company_score',
        spec: scoreSpec,
        records,
        refs,
        ctx,
        build: (r, prov) => {
          const companyId = refs.slug('companies', r.company_slug);
          if (!companyId) return { missing: `company ${r.company_slug}` };
          const rubricId = r.rubric_version ? rubrics.get(r.rubric_version) : null;
          if (rubricId === undefined) return { missing: `rubric ${r.rubric_version}` };
          return {
            company_id: companyId,
            rubric_id: rubricId,
            category: r.category,
            rating: r.rating ?? null,
            score: r.score ?? null,
            grade: r.grade ?? null,
            rationale: r.rationale ?? null,
            confidence: r.confidence ?? null,
            model: r.model ?? null,
            ai_call_id: r.ai_call_id ?? null,
            ...prov,
            method: r.method as ScorePayload['method'],
          };
        },
      });
    },
  };
}

type CertificationPayload = TablesInsert<'certifications'>;

const CERTIFICATION_COLUMNS = `id, company_id, brand_id, product_id, scheme, scheme_name, status, certified_on, expires_on, score, ${PROV}`;

const certificationSpec: KeyedSpec<CertificationPayload> = {
  table: 'certifications',
  columns: CERTIFICATION_COLUMNS,
  async load(db, payloads) {
    const rows: AnyRow[] = [];
    for (const column of ['company_id', 'brand_id', 'product_id'] as const) {
      rows.push(
        ...(await selectIn(
          db,
          'certifications',
          CERTIFICATION_COLUMNS,
          column,
          payloads.map((p) => p[column]),
        )),
      );
    }
    return rows;
  },
  keys: (r) => [
    [r.company_id, r.brand_id, r.product_id, r.scheme, r.scheme_name].map((v) => v ?? '').join('|'),
  ],
  label: (p) =>
    [p.company_id, p.brand_id, p.product_id, p.scheme, p.scheme_name].map((v) => v ?? '').join('|'),
  keep: ['company_id', 'brand_id', 'product_id', 'scheme', 'scheme_name'],
  frozen: reviewed,
};

export function certificationWriter(db: ServiceClient): DomainWriter<'certification'> {
  return {
    async upsert(records, ctx) {
      const refs = resolverFor(db, ctx);
      await loadSources(refs, records);
      await refs.loadSlugs(
        'companies',
        records.map((r) => r.company_slug),
      );
      await refs.loadSlugs(
        'brands',
        records.map((r) => r.brand_slug),
      );
      await refs.loadProducts(records.map((r) => r.product));
      return writeRecords({
        db,
        kind: 'certification',
        spec: certificationSpec,
        records,
        refs,
        ctx,
        build: (r, prov) => {
          const companyId = r.company_slug ? refs.slug('companies', r.company_slug) : null;
          const brandId = r.brand_slug ? refs.slug('brands', r.brand_slug) : null;
          const productId = r.product ? refs.product(r.product) : null;
          if (companyId === undefined) return { missing: `company ${r.company_slug}` };
          if (brandId === undefined) return { missing: `brand ${r.brand_slug}` };
          if (productId === undefined) return { missing: 'product' };
          return {
            company_id: companyId,
            brand_id: brandId,
            product_id: productId,
            scheme: r.scheme,
            scheme_name: r.scheme_name ?? null,
            status: r.status,
            certified_on: r.certified_on ?? null,
            expires_on: r.expires_on ?? null,
            score: r.score ?? null,
            ...prov,
          };
        },
      });
    },
  };
}

type EventPayload = TablesInsert<'company_events'>;

const EVENT_COLUMNS = `id, company_id, kind, title, description, event_date, date_text, status, severity, ${PROV}`;

const eventSpec: KeyedSpec<EventPayload> = {
  table: 'company_events',
  columns: EVENT_COLUMNS,
  load: (db, payloads) =>
    selectIn(
      db,
      'company_events',
      EVENT_COLUMNS,
      'company_id',
      payloads.map((p) => p.company_id),
    ),
  keys: (r) => [
    `${r.company_id as string}:${r.kind as string}:${r.title as string}@${(r.event_date as string | null) ?? ''}`,
  ],
  label: (p) => `${p.company_id}:${p.kind}:${p.title}@${p.event_date ?? ''}`,
  keep: ['company_id', 'kind', 'title', 'event_date'],
  frozen: reviewed,
};

export function companyEventWriter(db: ServiceClient): DomainWriter<'company_event'> {
  return {
    async upsert(records, ctx) {
      const refs = resolverFor(db, ctx);
      await loadSources(refs, records);
      await refs.loadSlugs(
        'companies',
        records.map((r) => r.company_slug),
      );
      return writeRecords({
        db,
        kind: 'company_event',
        spec: eventSpec,
        records,
        refs,
        ctx,
        build: (r, prov) => {
          const companyId = refs.slug('companies', r.company_slug);
          if (!companyId) return { missing: `company ${r.company_slug}` };
          return {
            company_id: companyId,
            kind: r.kind,
            title: r.title,
            description: r.description ?? null,
            event_date: r.event_date ?? null,
            date_text: r.date_text ?? null,
            status: r.status,
            severity: r.severity ?? null,
            ...prov,
          };
        },
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Scoring events (P7.18, D-178)

/** The `sources` row of facts the AI module makes (D-186). */
export const AI_FACT_SOURCE_KEY = 'sarvis-ai';

/** One row of an event: a rated category, or `overall`. */
export interface ScoreEventRow {
  category: string;
  rating: string | null;
  score: number | null;
  grade: string | null;
  rationale: string | null;
  confidence: number;
  aiCallId: number | null;
  /** In the order the rationale numbers them. */
  citations: { documentId: string; quote: string; stance: string }[];
}

export interface NewScoreEvent {
  companyId: string;
  rubricId: string;
  model: string;
  methodVersion: string;
  scoredAt: string;
  runId: string;
  /** What the queue says about it. */
  reason: string;
  rows: ScoreEventRow[];
}

/** The id of the source every AI score is filed under. */
export async function aiFactSourceId(db: ServiceClient): Promise<string> {
  const { data, error } = await db
    .from('sources')
    .select('id')
    .eq('key', AI_FACT_SOURCE_KEY)
    .maybeSingle();
  if (error) fail(`Reading the ${AI_FACT_SOURCE_KEY} source`, error);
  if (!data) throw new ConfigurationError(`The sources table has no ${AI_FACT_SOURCE_KEY} row.`);
  return data.id;
}

/**
 * Writes one event, pending: the event, its rows, their citations, and last its queue row. PostgREST
 * has no transaction over several tables, so the order does its work: a reviewer is sent to an event
 * by its queue row, and an event without all its citations can't be approved. A failed step removes
 * the event again; a process killed in between leaves one without a queue row, which the next run
 * removes (`removeUnqueuedScoreEvents`). The ids are made here, so a retried request (D-083) that had
 * already landed changes nothing.
 */
export async function writeScoreEvent(
  db: ServiceClient,
  event: NewScoreEvent,
  sourceId: string,
): Promise<string> {
  const eventId = randomUUID();
  const rows = event.rows.map((r) => ({ id: randomUUID(), row: r }));
  const once = { ignoreDuplicates: true };
  try {
    const inserted = await db
      .from('score_events')
      .upsert(
        { id: eventId, company_id: event.companyId, rubric_id: event.rubricId },
        { onConflict: 'id', ...once },
      );
    if (inserted.error) fail('Writing the score event', inserted.error);
    const scores = await db.from('company_scores').upsert(
      rows.map(({ id, row }): ScorePayload & { id: string } => ({
        id,
        event_id: eventId,
        company_id: event.companyId,
        rubric_id: event.rubricId,
        category: row.category,
        rating: row.rating,
        score: row.score,
        grade: row.grade,
        rationale: row.rationale,
        confidence: row.confidence,
        model: event.model,
        ai_call_id: row.aiCallId,
        source_id: sourceId,
        fetched_at: event.scoredAt,
        method: 'ai',
        method_version: event.methodVersion,
        ingestion_run_id: event.runId,
      })),
      { onConflict: 'id', ...once },
    );
    if (scores.error) fail('Writing the scores', scores.error);
    const citations = await db.from('score_citations').upsert(
      rows.flatMap(({ id, row }) =>
        row.citations.map((c) => ({
          score_id: id,
          document_id: c.documentId,
          quote: c.quote,
          stance: c.stance,
          added_by_method: 'ai',
        })),
      ),
      { onConflict: 'score_id,document_id', ...once },
    );
    if (citations.error) fail('Writing the citations', citations.error);
    await queueForReview(db, [scoreEventItem(eventId, event.reason)]);
  } catch (err) {
    await deleteScoreEvents(db, [eventId]).catch((undo: unknown) =>
      logger.error('A half-written score event is left for the next run to remove.', {
        eventId,
        err: undo,
      }),
    );
    throw err;
  }
  return eventId;
}

/** Deletes pending events with their rows; the citations go with the rows. */
async function deleteScoreEvents(db: ServiceClient, ids: string[]): Promise<void> {
  for (const chunk of chunked(ids, READ_CHUNK)) {
    const scores = await db
      .from('company_scores')
      .delete()
      .in('event_id', chunk)
      .eq('review_status', 'pending');
    if (scores.error) fail('Removing scores', scores.error);
    const events = await db.from('score_events').delete().in('id', chunk);
    if (events.error) fail('Removing score events', events.error);
  }
}

/**
 * Removes what a killed run left: events that were never queued and that nobody decided. The caller
 * holds the job's run lock, so none of them is being written now. Returns how many went.
 */
export async function removeUnqueuedScoreEvents(db: ServiceClient): Promise<number> {
  const ids: string[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await db
      .from('score_events')
      .select('id')
      .order('id')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) fail('Reading score events', error);
    ids.push(...data.map((r) => r.id));
    if (data.length < PAGE_SIZE) break;
  }
  const queued = await selectIn(db, 'review_queue', 'id, item_id', 'item_id', ids, (q) =>
    q.eq('item_table', 'score_events'),
  );
  const seen = new Set(queued.map((r) => r.item_id as string));
  const unqueued = ids.filter((id) => !seen.has(id));
  const decided = new Set(
    (
      await selectIn(db, 'company_scores', 'id, event_id', 'event_id', unqueued, (q) =>
        q.neq('review_status', 'pending'),
      )
    ).map((r) => r.event_id as string),
  );
  const left = unqueued.filter((id) => !decided.has(id));
  await deleteScoreEvents(db, left);
  return left.length;
}
