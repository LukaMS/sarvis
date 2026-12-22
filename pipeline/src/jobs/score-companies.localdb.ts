// Local-stack check for `job score-companies` (P7.18): the registered job with `--mock` on a made-up company and
// its subsidiary. No model is asked. Removes what it wrote, even when a step fails.
//
//   1. The first run writes one pending event with its rows, citations and queue row; the second calls and
//      writes nothing.
//   2. An admin approves it through the review RPC, which finds the same overall score. The next run writes nothing.
//   3. New evidence gives a second, pending event; the published rows stay as they were. The admin
//      rejects it, and the next run leaves the company alone.
//   4. A write that fails leaves nothing behind, and an event a killed run left is removed by the next run.
//
//   node scripts/local-stack.mjs --fresh node node_modules/vitest/vitest.mjs run --root pipeline \
//     --config vitest.local.config.ts src/jobs/score-companies.localdb.ts
import { randomUUID } from 'node:crypto';

import type { Database } from '@sarvis/core';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getServiceClient } from '../db/client.ts';
import { aiFactSourceId, writeScoreEvent } from '../db/writers/scoring.ts';
import { loadEnv } from '../env.ts';
import { createLogger } from '../log.ts';
import { RAW_BUCKET } from '../raw/store.ts';
import { createSupabaseRunStore } from '../runs/store.ts';
import { createJob } from './index.ts';
import { runJob } from './runner.ts';

const TAG = 'p718-check';
const TOP = `${TAG}-top`;
const SUB = `${TAG}-sub`;
const HOST = `https://${TAG}.example`;
const quiet = createLogger({}, (level, line) => {
  if (level === 'error') process.stderr.write(line + '\n');
});
const must = <T>(r: { data: T; error: { message: string } | null }): NonNullable<T> => {
  if (r.error || r.data === null) throw new Error(r.error?.message ?? 'no row');
  return r.data as NonNullable<T>;
};

describe('score-companies on the local stack', () => {
  const db = getServiceClient();
  const store = createSupabaseRunStore(db);
  const runIds: string[] = [];
  let admin: ReturnType<typeof createClient<Database>>;
  let adminId = '';
  let top = '';
  let sub = '';
  let prov: { source_id: string; fetched_at: string; method: string; method_version: string };

  const run = async () => {
    const setup = { options: { company: TOP, mock: true }, cwd: process.cwd() };
    const r = await runJob(
      createJob('score-companies', db, setup),
      { mode: 'full', trigger: 'cli' },
      {
        store,
        log: quiet,
      },
    );
    runIds.push(r.runId);
    const calls = must(await db.from('ai_calls').select('id, mock').eq('run_id', r.runId));
    return { ...r, calls: calls.length };
  };
  const events = async () =>
    must(await db.from('score_events').select('id').eq('company_id', top).order('created_at'));
  const rowsOf = async (eventId: string) =>
    must(
      await db
        .from('company_scores')
        .select('*, score_citations(document_id, quote, stance, added_by_method)')
        .eq('event_id', eventId)
        .order('category'),
    );
  const queueOf = async (eventId: string) =>
    must(await db.from('review_queue').select('*').eq('item_id', eventId));

  /** One document as evidence for `company` in `category`. */
  async function addEvidence(
    n: number,
    company: string,
    category: string,
    signal: string | null,
    finding: 'lesser' | 'serious' | null = null,
  ): Promise<string> {
    const url = `${HOST}/${n}`;
    const doc = must(
      await db
        .from('documents')
        .insert({
          url,
          url_normalized: url,
          kind: 'news',
          title: `Document ${n}`,
          published_at: '2026-06-01T00:00:00Z',
          ...prov,
        })
        .select('id')
        .single(),
    );
    must(
      await db
        .from('company_evidence')
        .insert({
          document_id: doc.id,
          company_id: company,
          category,
          origin: 'independent',
          counted_as: `${TAG}-${n}`,
          signal,
          finding,
          passages: [`Passage one of document ${n}.`, `Passage two of document ${n}.`],
          matched_on: 'made up for a check',
          ...prov,
        })
        .select('id'),
    );
    return doc.id;
  }

  async function cleanup(): Promise<string[]> {
    const errors: string[] = [];
    const note = (r: { error: { message: string } | null }) =>
      r.error && errors.push(r.error.message);
    const ids = (await db.from('companies').select('id').in('slug', [TOP, SUB])).data!.map(
      (c) => c.id,
    );
    const eventIds = (await db.from('score_events').select('id').in('company_id', ids)).data!.map(
      (e) => e.id,
    );
    note(await db.from('review_queue').delete().in('item_id', eventIds));
    note(await db.from('audit_log').delete().in('row_id', eventIds));
    // A published row can't lose its citations, so the rows go whole, the superseding ones last.
    note(await db.from('company_scores').update({ superseded_by_id: null }).in('company_id', ids));
    note(await db.from('company_scores').delete().in('company_id', ids));
    note(await db.from('score_events').delete().in('company_id', ids));
    note(await db.from('company_evidence').delete().in('company_id', ids));
    note(await db.from('documents').delete().like('url', `${HOST}/%`));
    note(await db.from('company_ownership').delete().in('child_company_id', ids));
    note(await db.from('companies').delete().in('id', ids));
    if (runIds.length > 0) {
      note(await db.from('ai_calls').delete().in('run_id', runIds));
      const raws = await db.from('raw_objects').select('storage_path').in('run_id', runIds);
      const keys = (raws.data ?? []).map((r) => r.storage_path.slice(RAW_BUCKET.length + 1));
      if (keys.length > 0) note(await db.storage.from(RAW_BUCKET).remove(keys));
      note(await db.from('ingestion_runs').delete().in('id', runIds));
    }
    if (adminId) await db.auth.admin.deleteUser(adminId);
    return errors;
  }

  beforeAll(async () => {
    expect(await cleanup()).toEqual([]);
    const password = `p718-${randomUUID()}`;
    const email = `${TAG}-${randomUUID().slice(0, 8)}@test.invalid`;
    const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (!created.data.user) throw new Error(`createUser: ${created.error?.message}`);
    adminId = created.data.user.id;
    must(await db.from('profiles').update({ role: 'admin' }).eq('id', adminId).select('id'));
    admin = createClient<Database>(loadEnv().supabaseUrl, loadEnv().anonKey ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signedIn = await admin.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw new Error(`signIn: ${signedIn.error.message}`);

    const source = must(await db.from('sources').select('id').eq('key', 'fixture').single());
    prov = {
      source_id: source.id,
      fetched_at: new Date().toISOString(),
      method: 'import',
      method_version: `${TAG}@1.0.0`,
    };
    const approved = {
      review_status: 'approved',
      reviewed_at: prov.fetched_at,
      decision_method: 'auto',
    };
    const companies = must(
      await db
        .from('companies')
        .insert([
          { slug: TOP, name: 'P718 Top', ...prov, ...approved },
          { slug: SUB, name: 'P718 Sub', ...prov, ...approved },
        ])
        .select('id, slug'),
    );
    top = companies.find((c) => c.slug === TOP)!.id;
    sub = companies.find((c) => c.slug === SUB)!.id;
    must(
      await db
        .from('company_ownership')
        .insert({
          parent_company_id: top,
          child_company_id: sub,
          relation: 'subsidiary',
          ...prov,
          ...approved,
        })
        .select('id'),
    );
    // Three categories that can be rated (one through the subsidiary) and one with a single document.
    await addEvidence(1, top, 'environment', 'G');
    await addEvidence(2, top, 'environment', 'C');
    await addEvidence(3, top, 'labour', null, 'lesser');
    await addEvidence(4, sub, 'labour', 'P');
    await addEvidence(5, sub, 'human_rights', 'M');
    await addEvidence(6, sub, 'human_rights', null);
    await addEvidence(7, top, 'politics_tax', 'G');
  });
  afterAll(async () => expect(await cleanup()).toEqual([]));

  it('writes one pending event, then nothing', async () => {
    const first = await run();
    expect(first).toMatchObject({ status: 'completed', calls: 3 });
    expect(first.counts).toMatchObject({ fetched: 1, valid: 1, inserted: 1 });
    const [event, ...others] = await events();
    expect(others).toEqual([]);

    const rows = await rowsOf(event!.id);
    const aiSource = await aiFactSourceId(db);
    expect(rows.map((r) => [r.category, r.rating ?? `${r.score} ${r.grade}`])).toEqual([
      ['environment', 'Good'],
      ['human_rights', 'Mixed'],
      ['labour', 'Poor'],
      ['overall', '50 C'],
    ]);
    for (const r of rows) {
      expect(r).toMatchObject({
        review_status: 'pending',
        method: 'ai',
        source_id: aiSource,
        ingestion_run_id: first.runId,
        company_id: top,
      });
      expect(r.method_version).toMatch(/^score-category-v3\|evidence:[0-9a-f]{16}$/);
      expect(r.model).toBeTruthy();
      expect(r.confidence).toBeGreaterThan(0);
      if (r.category === 'overall') continue;
      expect(r.ai_call_id).not.toBeNull();
      expect(r.score_citations).toHaveLength(2);
      for (const c of r.score_citations) {
        const [stored] = must(
          await db
            .from('company_evidence')
            .select('passages')
            .eq('document_id', c.document_id)
            .eq('category', r.category),
        );
        expect(stored!.passages).toContain(c.quote);
      }
    }
    const queue = await queueOf(event!.id);
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({
      item_type: 'company_score',
      item_table: 'score_events',
      status: 'open',
    });

    expect(await run()).toMatchObject({ calls: 0, counts: { fetched: 0, inserted: 0 } });
    expect(await events()).toHaveLength(1);
    expect(await rowsOf(event!.id)).toEqual(rows);
  });

  it('keeps an admin’s decisions', async () => {
    const [published] = await events();
    const approve = await admin.rpc('admin_approve_score_event', { p_event_id: published!.id });
    expect(approve.error).toBeNull();
    // The SQL roll-up gives the job's own overall.
    expect(approve.data).toMatchObject({ overall: { score: 50, grade: 'C', rated: 3 } });
    const publishedRows = await rowsOf(published!.id);
    expect(new Set(publishedRows.map((r) => r.review_status))).toEqual(new Set(['approved']));
    expect((await queueOf(published!.id))[0]!.status).toBe('done');
    expect(await run()).toMatchObject({ calls: 0, counts: { fetched: 0 } });

    await addEvidence(8, top, 'politics_tax', 'P');
    expect((await run()).counts).toMatchObject({ fetched: 1, inserted: 1 });
    const [, second, ...more] = await events();
    expect(more).toEqual([]);
    expect(await rowsOf(second!.id)).toHaveLength(5);
    expect(await rowsOf(published!.id)).toEqual(publishedRows);

    const reject = await admin.rpc('admin_reject_score_event', {
      p_event_id: second!.id,
      p_note: 'P7.18 check',
    });
    expect(reject.error).toBeNull();
    expect(await run()).toMatchObject({ calls: 0, counts: { fetched: 0 } });
    expect(await events()).toHaveLength(2);
  });

  it('leaves no half-written event', async () => {
    const before = await events();
    const rubric = must(await db.from('rubrics').select('id').eq('version', 'v2').single());
    const sourceId = await aiFactSourceId(db);
    const event = (documentId: string) => ({
      companyId: top,
      rubricId: rubric.id,
      model: 'mock/model',
      methodVersion: 'check',
      scoredAt: new Date().toISOString(),
      runId: runIds[0]!,
      reason: 'check',
      rows: [
        {
          category: 'environment',
          rating: 'Good',
          score: null,
          grade: null,
          rationale: 'Check.',
          confidence: 0.5,
          aiCallId: null,
          citations: [{ documentId, quote: 'A quote.', stance: 'context' }],
        },
      ],
    });
    // The citation names no document, so the third of the four writes fails.
    await expect(writeScoreEvent(db, event(randomUUID()), sourceId)).rejects.toThrow(/citations/);
    expect(await events()).toEqual(before);

    // As a killed run leaves it: everything but the queue row.
    const [doc] = must(await db.from('documents').select('id').eq('url', `${HOST}/1`));
    const orphan = await writeScoreEvent(db, event(doc!.id), sourceId);
    must(await db.from('review_queue').delete().eq('item_id', orphan).select('id'));
    expect(await events()).toHaveLength(before.length + 1);
    await run();
    // Gone, and the decided events, whose queue rows are done, are still there.
    expect(await events()).toEqual(before);
  });
});
