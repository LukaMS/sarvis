// Local-stack check for `job tag-articles` (P7.25), on fixture rows tagged `p725-check` with a mock model:
//
//   1. a run writes pending links with their provenance, queue rows for the good and bad ones, and marks every
//      candidate; a second run reads 0 and writes nothing
//   2. links an admin approved, rejected or retagged through the P7.13 RPCs survive a tagger that says
//      otherwise and the 30-link cap; what the cap removes takes its open queue row along
//   3. the two `rows cleanup` rules: a dry run deletes nothing; the cap; an unlinked document goes after 30 days
//      with its decided candidate, a linked, waiting or new one and a SEC filing stay
//   4. the show rule: only a neutral link, from an allow-listed publisher, over the threshold and made by the
//      measured model and prompt is approved, and `get_company_articles` returns those and nothing pending
//
// Only the documents this check made are given to the document rule. Removes what it wrote.
//
//   node scripts/local-stack.mjs --fresh node node_modules/vitest/vitest.mjs run --root pipeline \
//     --config vitest.local.config.ts src/jobs/tag-articles.localdb.ts
import { randomUUID } from 'node:crypto';

import { type Database, TAG_PROMPT_VERSION } from '@sarvis/core';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { mockCompletion } from '../../../supabase/functions/_shared/ai/mock.ts';
import { createAiClient } from '../ai/client.ts';
import { dbAiCallStore } from '../ai/log.ts';
import { getServiceClient } from '../db/client.ts';
import { loadEnv } from '../env.ts';
import { createLogger } from '../log.ts';
import { RAW_BUCKET } from '../raw/store.ts';
import { ROW_RULES } from '../rows/cleanup.ts';
import { removeLinks } from '../rows/links.ts';
import { createSupabaseRunStore } from '../runs/store.ts';
import { runJob } from './runner.ts';
import {
  type ShowRule,
  TAG_MODEL,
  createTagArticlesJob,
  supabaseTagArticlesDeps,
} from './tag-articles.ts';

const TAG = 'p725-check';
const HOST = 'p725-check.example';
const quiet = createLogger({}, () => {});
const OLD = '2026-01-01T00:00:00Z';

describe('tag-articles on the local stack', () => {
  const db = getServiceClient();
  const store = createSupabaseRunStore(db);
  const runIds: string[] = [];
  let userId: string | undefined;
  let admin: ReturnType<typeof createClient<Database>>;
  let company = '';
  let sourceId = '';

  const ok = <T>(r: { data: T; error: { message: string } | null }): NonNullable<T> => {
    if (r.error) throw new Error(r.error.message);
    return r.data as NonNullable<T>;
  };
  const prov = () => ({
    source_id: sourceId,
    fetched_at: new Date().toISOString(),
    method: 'import' as const,
    method_version: `${TAG}@1`,
  });

  /** Documents named by their headline, and a waiting candidate for each unless told otherwise. */
  async function addArticles(titles: string[], over: object = {}, candidate = true) {
    const rows = titles.map((title) => {
      const url = `https://${HOST}/${encodeURIComponent(title)}`;
      return {
        url,
        url_normalized: url,
        kind: 'news' as const,
        title,
        domain: HOST,
        published_at: '2026-12-01T00:00:00Z',
        ...prov(),
        ...over,
      };
    });
    const docs = ok(await db.from('documents').insert(rows).select('id, title'));
    if (candidate) {
      ok(
        await db
          .from('article_candidates')
          .insert(docs.map((d) => ({ document_id: d.id, company_id: company, ...prov() })))
          .select('id'),
      );
    }
    return new Map(docs.map((d) => [d.title as string, d.id]));
  }

  /** The model: `<about> <stance> ...` in the headline is its answer. */
  async function run(rule: ShowRule | null = null) {
    const deps = supabaseTagArticlesDeps(db, rule);
    const job = createTagArticlesJob({
      ...deps,
      // Only this check's candidates: the seed or another check may have left some.
      scan: async (after, limit) =>
        (await deps.scan(after, limit)).filter((c) => c.companyId === company),
      createAi: (runId, runBudgetUsd) =>
        createAiClient({
          env: { apiKey: null, model: TAG_MODEL, capUsd: 10 },
          store: dbAiCallStore(db),
          runId,
          runBudgetUsd,
          transport: {
            mock: true,
            async send(request) {
              const { messages } = JSON.parse(request.body) as { messages: { content: string }[] };
              const answers = messages[1]!.content
                .split('\n')
                .filter((l) => l.startsWith('{"n":'))
                .map((l) => JSON.parse(l) as { n: number; headline: string })
                .map(({ n, headline }) => {
                  const [about, stance] = headline.split(' ');
                  return { n, about, stance, categories: stance === 'bad' ? ['labour'] : [] };
                });
              return { status: 200, bodyText: mockCompletion(JSON.stringify({ answers })) };
            },
          },
        }),
    });
    const result = await runJob(job, { mode: 'full', trigger: 'cli' }, { store, log: quiet });
    runIds.push(result.runId);
    return result;
  }

  const links = async () =>
    ok(
      await db
        .from('document_entities')
        .select('*, documents(title)')
        .eq('company_id', company)
        .order('id'),
    );
  const linkOf = async (title: string) => (await links()).find((l) => l.documents.title === title);
  const queued = async (ids: number[]) =>
    ok(
      await db
        .from('review_queue')
        .select('item_id, item_type, status')
        .eq('item_table', 'document_entities')
        .in('item_id', ids.map(String))
        .order('id'),
    );
  const rule = (name: string) => ROW_RULES.find((r) => r.name === name)!;

  async function cleanup() {
    const errors: string[] = [];
    const note = (e: { message: string } | null) => e && errors.push(e.message);
    const own = await db.from('companies').select('id').eq('slug', TAG);
    const entities = await db
      .from('document_entities')
      .select('id')
      .in(
        'company_id',
        (own.data ?? []).map((c) => c.id),
      );
    const ids = (entities.data ?? []).map((e) => String(e.id));
    if (ids.length > 0) {
      const mine = db.from('review_queue').delete().eq('item_table', 'document_entities');
      note((await mine.in('item_id', ids)).error);
    }
    note((await db.from('documents').delete().like('url', `https://${HOST}/%`)).error);
    note((await db.from('companies').delete().eq('slug', TAG)).error);
    if (runIds.length > 0) {
      const raws = await db.from('raw_objects').select('storage_path').in('run_id', runIds);
      const keys = (raws.data ?? []).map((r) => r.storage_path.slice(RAW_BUCKET.length + 1));
      if (keys.length > 0) note((await db.storage.from(RAW_BUCKET).remove(keys)).error);
      note((await db.from('ai_calls').delete().in('run_id', runIds)).error);
      note((await db.from('ingestion_runs').delete().in('id', runIds)).error);
    }
    if (userId) await db.auth.admin.deleteUser(userId);
    return errors;
  }

  beforeAll(async () => {
    expect(await cleanup()).toEqual([]);
    sourceId = ok(await db.from('sources').select('id').eq('key', 'fixture').single()).id;
    company = ok(
      await db
        .from('companies')
        .insert({ slug: TAG, name: 'P725 Check Co', ...prov() })
        .select('id')
        .single(),
    ).id;
    const email = `${TAG}-${randomUUID()}@example.test`;
    const password = randomUUID();
    const made = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (!made.data.user) throw new Error(`createUser: ${made.error?.message}`);
    userId = made.data.user.id;
    ok(await db.from('profiles').update({ role: 'admin' }).eq('id', userId).select('id'));
    admin = createClient<Database>(loadEnv().supabaseUrl, loadEnv().anonKey ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    expect((await admin.auth.signInWithPassword({ email, password })).error).toBeNull();
  });
  afterAll(async () => expect(await cleanup()).toEqual([]));

  it('writes pending links once, with provenance and queue rows', async () => {
    await addArticles([
      'subject bad strike',
      'subject good water',
      'market neutral shares',
      'mention neutral car park',
      'other neutral namesake',
    ]);
    const first = await run();
    expect(first).toMatchObject({ status: 'completed' });
    expect(first.counts).toMatchObject({ fetched: 5, inserted: 3, updated: 5 });

    const written = await links();
    const ai = ok(await db.from('sources').select('id').eq('key', 'sarvis-ai').single());
    const [call] = ok(await db.from('ai_calls').select('*').eq('run_id', first.runId));
    expect(call).toMatchObject({ purpose: 'tag_document', prompt_version: 'tag-article@1' });
    expect(call!.response_raw_object_id).not.toBeNull();
    expect(written.map((l) => [l.stance, l.relevance, l.categories])).toEqual([
      ['bad', 1, ['labour']],
      ['good', 1, []],
      ['neutral', 0.6, []],
    ]);
    for (const l of written) {
      expect(l).toMatchObject({
        review_status: 'pending',
        decision_method: null,
        method: 'ai',
        method_version: 'tag-article@1',
        model: TAG_MODEL,
        ai_call_id: call!.id,
        source_id: ai.id,
        ingestion_run_id: first.runId,
        summary: null,
      });
      expect(l.source_url).toContain(HOST);
    }
    // Good and bad wait in the queue; the neutral one doesn't.
    expect(await queued(written.map((l) => l.id))).toEqual(
      written.slice(0, 2).map((l) => ({
        item_id: String(l.id),
        item_type: 'document_entity',
        status: 'open',
      })),
    );
    const candidates = ok(
      await db
        .from('article_candidates')
        .select('outcome, relevance, ai_call_id')
        .eq('company_id', company)
        .order('id'),
    );
    expect(candidates.map((c) => [c.outcome, c.relevance])).toEqual([
      ['linked', 1],
      ['linked', 1],
      ['linked', 0.6],
      ['not_relevant', 0.3],
      ['not_relevant', 0],
    ]);
    expect(new Set(candidates.map((c) => c.ai_call_id))).toEqual(new Set([call!.id]));

    const second = await run();
    expect(second).toMatchObject({ status: 'completed' });
    expect(second.counts).toMatchObject({ fetched: 0, inserted: 0, updated: 0 });
    expect(await links()).toEqual(written);
  });

  it('never touches what an admin decided, and the cap goes around it', async () => {
    const [bad, good, neutral] = await links();
    ok(await admin.rpc('admin_review_articles', { p_ids: [bad!.id], p_decision: 'approve' }));
    ok(await admin.rpc('admin_review_articles', { p_ids: [good!.id], p_decision: 'reject' }));
    ok(await admin.rpc('admin_retag_article', { p_id: neutral!.id, p_stance: 'bad' }));
    const decided = (await links()).map((l) => ({ ...l }));
    expect(decided.map((l) => [l.review_status, l.decision_method])).toEqual([
      ['approved', 'admin'],
      ['rejected', 'admin'],
      ['approved', 'admin'],
    ]);

    // The candidates open again, as after an interrupted run, with a model that would say otherwise.
    const reopened = { outcome: null, decided_at: null, relevance: null, ai_call_id: null };
    ok(
      await db
        .from('article_candidates')
        .update(reopened)
        .eq('company_id', company)
        .eq('outcome', 'linked')
        .select('id'),
    );
    for (const l of decided) {
      const title = `market neutral again ${l.id}`;
      ok(await db.from('documents').update({ title }).eq('id', l.document_id).select('id'));
    }
    const again = await run();
    expect(again.counts).toMatchObject({ fetched: 3, inserted: 0, updated: 3 });
    const strip = (rows: typeof decided) => rows.map(({ documents: _d, ...l }) => l);
    expect(strip(await links())).toEqual(strip(decided));

    // 40 more: 28 places are left beside the two approved links. The 10 neutral ones go, though they are more
    // relevant than the 10 good ones, and so do 2 of those.
    await addArticles([
      ...Array.from({ length: 10 }, (_, i) => `subject neutral story ${i}`),
      ...Array.from({ length: 20 }, (_, i) => `subject bad story ${i}`),
      ...Array.from({ length: 10 }, (_, i) => `market good story ${i}`),
    ]);
    const capped = await run();
    expect(capped).toMatchObject({ status: 'completed' });
    expect(capped.counts).toMatchObject({ inserted: 40, updated: 40 });
    const left = await links();
    expect(strip(left.filter((l) => l.decision_method === 'admin'))).toEqual(strip(decided));
    const open = left.filter((l) => l.decision_method === null);
    const tags = open.map((l) => `${l.relevance} ${l.stance}`).sort();
    expect(tags).toEqual([...Array(8).fill('0.6 good'), ...Array(20).fill('1 bad')]);
    // Every open link has its queue row, and no queue row is left without its link.
    const all = ok(
      await db
        .from('review_queue')
        .select('item_id')
        .eq('item_table', 'document_entities')
        .eq('status', 'open')
        .gte('created_at', new Date(Date.now() - 10 * 60_000).toISOString()),
    );
    expect(all.map((q) => Number(q.item_id)).sort((a, b) => a - b)).toEqual(open.map((l) => l.id));
  });

  it('rows cleanup: the cap, and documents nothing links to', async () => {
    const now = new Date();
    // Three links past the cap, written around the job.
    const extra = await addArticles(['x1', 'x2', 'x3'], { created_at: OLD }, false);
    ok(
      await db
        .from('document_entities')
        .insert(
          [...extra.values()].map((document_id) => ({
            document_id,
            company_id: company,
            relevance: 0.6,
            stance: 'neutral',
            ...prov(),
          })),
        )
        .select('id'),
    );
    const caps = rule('article-links');
    const before = await links();
    const plan = await caps.plan(db, now);
    const mine = before.filter((l) => plan.delete.includes(l.id));
    expect(mine.map((l) => l.documents.title).sort()).toEqual(['x1', 'x2', 'x3']);
    expect(await links()).toEqual(before); // planning, all a dry run does, deletes nothing
    // A decided id slipped into the keys is refused by the delete itself.
    const approved = before.find((l) => l.review_status === 'approved')!.id;
    expect(await caps.remove(db, [...mine.map((l) => l.id), approved], now)).toBe(3);
    expect(await links()).toEqual(before.filter((l) => !mine.includes(l)));

    const waiting = await addArticles(['waiting'], { created_at: OLD });
    const lone = await addArticles(['young'], {}, false);
    const url = `https://${HOST}/filing`;
    const filing = await addArticles(
      ['filing'],
      { created_at: OLD, kind: 'sec_filing', url, url_normalized: url },
      false,
    );
    const undecided = await linkOf('subject bad story 0');
    // An old article that was judged and left out: its candidate goes with it.
    const judged = await addArticles(['judged'], { created_at: OLD });
    ok(
      await db
        .from('article_candidates')
        .update({ outcome: 'not_relevant', decided_at: OLD, relevance: 0 })
        .eq('document_id', judged.get('judged')!)
        .select('id'),
    );
    const documents = rule('unlinked-documents');
    const goes = await documents.plan(db, now);
    const own = new Map([...extra, ...waiting, ...lone, ...filing, ...judged]);
    const named = [...own].filter(([, id]) => goes.delete.includes(id)).map(([title]) => title);
    expect(named.sort()).toEqual(['judged', 'x1', 'x2', 'x3']);

    // One of them gets linked after the plan: the delete looks again and leaves it.
    ok(
      await db
        .from('document_entities')
        .insert({
          document_id: own.get('x1')!,
          company_id: company,
          relevance: 1,
          stance: 'neutral',
          ...prov(),
        })
        .select('id'),
    );
    expect(await documents.remove(db, [...own.values()], now)).toBe(3);
    const rest = ok(
      await db
        .from('documents')
        .select('title')
        .in('id', [...own.values()]),
    );
    expect(rest.map((d) => d.title).sort()).toEqual(['filing', 'waiting', 'x1', 'young']);
    const gone = await db
      .from('article_candidates')
      .select('id')
      .eq('document_id', judged.get('judged')!);
    expect(gone.data).toEqual([]);
    expect(undecided ?? null).toEqual((await linkOf('subject bad story 0')) ?? null);
  });

  it('the show rule approves neutral links from allow-listed publishers, and nothing else', async () => {
    // What the checks above left: links with their queue rows, and a candidate the mock model can't read.
    const old = (await links()).map((l) => l.id);
    await removeLinks(db, old);
    ok(await db.from('document_entities').delete().eq('company_id', company).select('id'));
    ok(await db.from('article_candidates').delete().eq('company_id', company).select('id'));
    ok(
      await db
        .from('companies')
        .update({
          review_status: 'approved',
          decision_method: 'auto',
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', company)
        .select('id'),
    );
    const rule = { minRelevance: 0.8, model: TAG_MODEL, promptVersion: TAG_PROMPT_VERSION };
    const cbc = { domain: 'cbc.ca' };
    await addArticles(['subject neutral opening', 'subject bad fine', 'market neutral tip'], cbc);
    await addArticles(['shared neutral deal'], { domain: 'www.cbc.ca' });
    await addArticles(['subject neutral elsewhere']);
    await addArticles(['subject neutral lookalike'], { domain: 'notcbc.ca' });
    // Links from before: one an admin rejected, one another model tagged, one this rule should still find.
    const before = await addArticles(['rejected', 'other model', 'older'], cbc, false);
    const link = (title: string, model: string) => ({
      document_id: before.get(title)!,
      company_id: company,
      relevance: 1,
      stance: 'neutral',
      model,
      ...prov(),
      method: 'ai' as const,
      method_version: TAG_PROMPT_VERSION,
    });
    ok(
      await db
        .from('document_entities')
        .insert([
          link('rejected', TAG_MODEL),
          link('other model', 'someone/else'),
          link('older', TAG_MODEL),
        ])
        .select('id'),
    );
    const rejected = (await linkOf('rejected'))!.id;
    ok(await admin.rpc('admin_review_articles', { p_ids: [rejected], p_decision: 'reject' }));

    // Off: everything the run writes waits.
    expect(await run()).toMatchObject({ status: 'completed', counts: { inserted: 6 } });
    const status = async () =>
      Object.fromEntries(
        (await links()).map((l) => [l.documents.title, `${l.review_status} ${l.decision_method}`]),
      );
    const off = await status();
    expect(Object.values(off).filter((s) => s === 'pending null')).toHaveLength(8);

    const shown = ['older', 'shared neutral deal', 'subject neutral opening'];
    expect(await run(rule)).toMatchObject({ status: 'completed', counts: { fetched: 0 } });
    const on = await status();
    expect(on).toEqual({ ...off, ...Object.fromEntries(shown.map((t) => [t, 'approved auto'])) });
    for (const l of (await links()).filter((x) => x.decision_method === 'auto')) {
      expect(l.reviewed_by).toBeNull();
      expect(l.reviewed_at).not.toBeNull();
    }
    const page = ok(await db.rpc('get_company_articles', { p_slug: TAG }));
    expect(page.map((a) => a.headline).sort()).toEqual(shown);

    // A second time there is nothing left to approve.
    expect(await supabaseTagArticlesDeps(db, rule).applyShowRule()).toBe(0);
    expect(await status()).toEqual(on);
  });
});
