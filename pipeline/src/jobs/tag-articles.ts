// `job tag-articles` (P7.25): a model says how each article candidate is about its company, and in what light.
//
// The candidates of one company go to the model a few at a time: the headline, the publisher, and the
// company's names and brands, all as quoted material (the question is packages/core/src/articles/tag.ts). An
// article about the company becomes a `document_entities` row, `pending`. One tagged good or bad also gets a
// review_queue row. An article under the relevance floor gets no row. Either way the candidate is marked
// decided, so it is asked about once.
//
// The owner's show rule (D-170, P7.26) runs last: a pending neutral link from an allow-listed publisher is
// approved (`decision_method = auto`) when its relevance reaches SHOW_RULE's. It is the only thing here that
// can show a link to a user, and it never touches one tagged good or bad.
//
// `read` returns undecided candidates, so a stopped run resumes and a second run asks nothing. A person's
// decision is never overwritten: a link that exists already is left as it is (D-181). After each batch the
// companies in it are cut back to 30 links (D-070). The runner's `--dry-run` makes the same (paid) calls and
// writes nothing.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import {
  ARTICLE_RELEVANCE_FLOOR,
  type ArticleTag,
  TAG_PROMPT_VERSION,
  TAG_SCHEMA_NAME,
  TagAnswerSchema,
  type TagArticle,
  type TagCompany,
  type TablesInsert,
  buildTagPrompt,
  readTagAnswers,
} from '@sarvis/core';

import { type AiClient, createAiClient } from '../ai/client.ts';
import { parseAiEnv } from '../ai/env.ts';
import { dbAiCallStore } from '../ai/log.ts';
import type { ServiceClient } from '../db/client.ts';
import { PAGE_SIZE, chunked, fail, selectIn } from '../db/query.ts';
import { queueForReview } from '../db/writers/review.ts';
import { CatalogError, ConfigurationError, DatabaseError } from '../errors.ts';
import { loadLinks, planLinkCap, removeLinks } from '../rows/links.ts';
import { type UpsertCounts, emptyUpsertCounts } from '../runs/progress.ts';
import { loadBanners } from '../sources/gdelt-gal/names.ts';
import type { SourceEvent } from '../sources/source.ts';
import { AiBatchError, parseBudget } from './categorize-ai.ts';
import type { CommandOptions, Job, JobSetup } from './job.ts';

export const TAG_ARTICLES_JOB_NAME = 'tag-articles';
export const TAG_ARTICLES_JOB_VERSION = '1.2.0';
/** The `sources` row of links the AI module makes (D-186). */
export const TAG_SOURCE_KEY = 'sarvis-ai';

/** Pinned, not read from OPENROUTER_MODEL: P7.26 measures the tags of one model. `--model` asks another. */
export const TAG_MODEL = 'anthropic/claude-haiku-5.5';
/** Articles of one company per call. */
export const ARTICLES_PER_CALL = 10;
/** A run's budget when `--run-budget` isn't given. */
export const TAG_RUN_BUDGET_USD = 0.25;

/**
 * The publishers whose neutral links show without review (owner, D-174; their terms are in SOURCES S24g, and
 * a domain is added only after its terms are quoted there).
 */
export const ARTICLE_ALLOW_LIST = ['cbc.ca', 'theglobeandmail.com', 'thenarwhal.ca'] as const;

/** Whether the domain is on the allow-list, or under one that is (`www.`, `newsinteractives.cbc.ca`). */
export function isAllowListed(domain: string | null): boolean {
  const host = domain?.toLowerCase() ?? '';
  return ARTICLE_ALLOW_LIST.some((d) => host === d || host.endsWith(`.${d}`));
}

export interface ShowRule {
  minRelevance: number;
  /** What the threshold was measured on. Links another model or prompt made stay pending. */
  model: string;
  promptVersion: string;
}
/**
 * Null: the rule is off, and every link stays pending. P7.26 found no threshold that is right 95% of the time
 * (D-205; `eval article_tags`), and a unit test keeps this null until the saved answers allow one.
 */
export const SHOW_RULE: ShowRule | null = null;

/** Options beyond `--sample` and `--dry-run`. */
export const TAG_ARTICLES_OPTIONS: CommandOptions = {
  /** US dollars this run may spend (default TAG_RUN_BUDGET_USD). */
  'run-budget': { type: 'string' },
  /** Another model than TAG_MODEL, for a comparison. */
  model: { type: 'string' },
  /** Articles per call (default ARTICLES_PER_CALL), for a comparison. */
  'per-call': { type: 'string' },
  /** Also append every tag to this file as JSON lines, for a check by hand. */
  out: { type: 'string' },
};

/** An article's answer takes about 40 tokens; the rest is room for reasoning. */
const MAX_TOKENS = 4_000;
const TIMEOUT_MS = 120_000;
/** A failed or incomplete reply is usually a one-off, so it is asked once more. */
const MAX_SENDS = 2;
/** Calls sent at the same time: they don't see each other's cost, so few of them. */
const CALLS_AT_ONCE = 4;
/** A run stops after this many failed calls in a row: the provider is down, or out of credit. */
const MAX_FAILURES_IN_A_ROW = 3;
const EXAMPLES = 12;
/** Ids per update: they travel in the URL. */
const WRITE_BATCH = 200;

/** One undecided `article_candidates` row with what the question needs. */
export interface CandidateItem extends TagArticle {
  id: number;
  documentId: string;
  url: string;
  companyId: string;
  company: TagCompany;
}

export interface TagChange {
  candidateId: number;
  documentId: string;
  companyId: string;
  url: string;
  tag: ArticleTag;
  /** False: under the floor, so no link. */
  linked: boolean;
  model: string;
  aiCallId: number | null;
}

/** What one batch's write did. */
export interface TagWritten {
  /** New `document_entities` rows. */
  links: number;
  /** Candidates marked decided. */
  decided: number;
  /** Links the cap removed again, this batch's or older ones. */
  overCap: number;
}

export interface TagArticlesDeps {
  /** A client for this run, held to `runBudgetUsd`. */
  createAi(runId: string, runBudgetUsd: number): AiClient;
  /** Up to `limit` undecided candidates with an id above `after`, in id order. */
  scan(after: number, limit: number): Promise<CandidateItem[]>;
  write(changes: TagChange[], runId: string): Promise<TagWritten>;
  /** Approves the pending links the show rule covers, older ones too, and returns how many. */
  applyShowRule(): Promise<number>;
  /** Keeps the tags for a check by hand (`--out`). */
  record?(lines: object[]): void;
}

/** The runner compares ids as text, so a number is padded to one width. */
const idText = (id: number) => String(id).padStart(15, '0');

/** Asks about one company's articles (at most `per-call`). An article the reply left out has a null tag. */
export async function askArticles(
  ai: Pick<AiClient, 'call'>,
  company: TagCompany,
  articles: readonly TagArticle[],
  model: string,
): Promise<{ tags: (ArticleTag | null)[]; aiCallId: number | null }> {
  for (let send = 1; ; send++) {
    const result = await ai.call({
      model,
      purpose: 'tag_document',
      promptVersion: TAG_PROMPT_VERSION,
      messages: buildTagPrompt(company, articles),
      schema: TagAnswerSchema,
      schemaName: TAG_SCHEMA_NAME,
      maxTokens: MAX_TOKENS,
      timeoutMs: TIMEOUT_MS,
    });
    const last = send === MAX_SENDS;
    if (!result.ok) {
      if (last || result.status === 'budget_blocked') throw new AiBatchError(result);
      continue;
    }
    const tags = readTagAnswers(articles.length, result.data);
    if (last || !tags.includes(null)) return { tags, aiCallId: result.callId };
  }
}

export function createTagArticlesJob(
  deps: TagArticlesDeps,
  opts: { runBudgetUsd?: number; model?: string; perCall?: number } = {},
): Job<CandidateItem, TagChange> {
  const model = opts.model ?? TAG_MODEL;
  const perCall = opts.perCall ?? ARTICLES_PER_CALL;
  let ai: AiClient | undefined;
  let failures = 0;
  let stopped: string | null = null;
  const tally = {
    tagged: 0,
    linked: 0,
    underFloor: 0,
    unanswered: 0,
    failed: 0,
    overCap: 0,
    byStance: { good: 0, bad: 0, neutral: 0 } as Record<string, number>,
    byAbout: {} as Record<string, number>,
    withCategory: 0,
    examples: [] as object[],
  };

  const askCall = async (items: CandidateItem[]): Promise<TagChange[]> => {
    const { tags, aiCallId } = await askArticles(ai!, items[0]!.company, items, model);
    const changes: TagChange[] = [];
    const lines: object[] = [];
    for (const [i, item] of items.entries()) {
      const tag = tags[i] ?? null;
      const { id, headline, publisher, company } = item;
      const line = { id, company: company.name, publisher, headline, ...tag };
      lines.push(line);
      if (tag === null) {
        tally.unanswered++;
        continue;
      }
      const linked = tag.relevance >= ARTICLE_RELEVANCE_FLOOR;
      const { documentId, companyId, url } = item;
      changes.push({
        candidateId: id,
        documentId,
        companyId,
        url,
        tag,
        linked,
        model,
        aiCallId,
      });
      tally.tagged++;
      tally.byAbout[tag.about] = (tally.byAbout[tag.about] ?? 0) + 1;
      if (!linked) {
        tally.underFloor++;
        continue;
      }
      tally.linked++;
      tally.byStance[tag.stance]!++;
      if (tag.categories.length > 0) tally.withCategory++;
      if (tag.stance !== 'neutral' && tally.examples.length < EXAMPLES) tally.examples.push(line);
    }
    deps.record?.(lines);
    return changes;
  };

  return {
    name: TAG_ARTICLES_JOB_NAME,
    version: TAG_ARTICLES_JOB_VERSION,
    batchSize: 200,

    async prepare(ctx) {
      const budget = opts.runBudgetUsd ?? TAG_RUN_BUDGET_USD;
      ai = deps.createAi(ctx.runId, budget);
      ctx.log.info('Article tagger ready.', { model, perCall, runBudgetUsd: budget });
    },

    // Nothing more to read once the run has stopped: the rest is the next run's.
    read: async (after, limit) =>
      stopped === null ? deps.scan(after === null ? 0 : Number(after), limit) : [],
    idOf: (item) => idText(item.id),

    async work(items) {
      const byCompany = new Map<string, CandidateItem[]>();
      for (const item of items) {
        byCompany.set(item.companyId, [...(byCompany.get(item.companyId) ?? []), item]);
      }
      const calls = [...byCompany.values()].flatMap((own) => [...chunked(own, perCall)]);
      const changes: TagChange[] = [];
      const events: SourceEvent[] = [];
      let lost: AiBatchError | null = null;
      let answered = false;
      for (const group of chunked(calls, CALLS_AT_ONCE)) {
        if (stopped !== null) break;
        for (const [i, result] of (await Promise.allSettled(group.map(askCall))).entries()) {
          if (result.status === 'fulfilled') {
            changes.push(...result.value);
            answered = true;
            failures = 0;
            continue;
          }
          // A database or configuration error ends the run; a bad reply costs its own articles only.
          if (!(result.reason instanceof AiBatchError)) throw result.reason;
          failures++;
          lost = result.reason;
          tally.failed += group[i]!.length;
          events.push({
            severity: 'warn',
            eventType: 'ai_batch_failed',
            message: result.reason.message,
            details: { firstId: group[i]![0]!.id, articles: group[i]!.length },
          });
        }
        if (ai!.blocked) stopped = ai!.blockedReason ?? 'the spend guard refused a call';
        else if (failures >= MAX_FAILURES_IN_A_ROW) stopped = `${failures} calls failed in a row`;
      }
      // Only a throw marks the run as having errors, and it drops the batch's changes: throw when there are none.
      if (lost && !answered) throw lost;
      return { changes, unchanged: items.length - changes.length, events };
    },

    async write(changes, ctx): Promise<UpsertCounts> {
      const { links, decided, overCap } = await deps.write(changes, ctx.runId);
      tally.overCap += overCap;
      return {
        ...emptyUpsertCounts(),
        inserted: links,
        updated: decided,
        unchanged: changes.length - decided,
      };
    },

    async finish(ctx) {
      const shown = ctx.dryRun ? 0 : await deps.applyShowRule();
      const cost = ai?.runSpentUsd ?? 0;
      const message = `Article tags: ${tally.linked} of ${tally.tagged} about their company, US$${cost.toFixed(4)}.`;
      // A run cut short must not look complete. What it wrote stays; the next run reads the rest.
      if (stopped !== null) {
        throw new CatalogError('source_response_error', `${message} Stopped early: ${stopped}.`, {
          retryable: false,
        });
      }
      return [
        {
          severity: tally.failed + tally.unanswered > 0 ? 'warn' : 'info',
          eventType: 'tag_articles_summary',
          message,
          details: {
            tagged: tally.tagged,
            linked: tally.linked,
            under_floor: tally.underFloor,
            over_cap: tally.overCap,
            shown_by_rule: shown,
            unanswered: tally.unanswered,
            in_failed_calls: tally.failed,
            by_stance: tally.byStance,
            by_about: tally.byAbout,
            with_category: tally.withCategory,
            examples: tally.examples,
            cost_usd: cost,
            prompt_version: TAG_PROMPT_VERSION,
            model,
            per_call: perCall,
          },
        },
      ];
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The database.

/** Company id → the names of the brands it owns now, by name. */
async function brandsOf(db: ServiceClient, companyIds: string[]): Promise<Map<string, string[]>> {
  const edges = await selectIn(
    db,
    'brand_ownership',
    'id, company_id, brands!inner(name)',
    'company_id',
    companyIds,
    (q) =>
      q
        .eq('review_status', 'approved')
        .is('valid_to', null)
        .eq('brands.status', 'active')
        .eq('brands.review_status', 'approved'),
  );
  const out = new Map<string, string[]>();
  for (const e of edges) {
    const id = e.company_id as string;
    out.set(id, [...(out.get(id) ?? []), (e.brands as { name: string }).name]);
  }
  for (const list of out.values()) list.sort((a, b) => a.localeCompare(b));
  return out;
}

/** Company id → the store chains it runs under another name than its own. */
async function storesOf(db: ServiceClient, companyIds: string[]): Promise<Map<string, string[]>> {
  const banners = await loadBanners(db, [...new Set(companyIds)]);
  return new Map([...banners].map(([id, list]) => [id, [...new Set(list.map((b) => b.name))]]));
}

/** Slug → the company as the question describes it, for `eval article_tags`. */
export async function loadTagCompanies(
  db: ServiceClient,
  slugs: readonly string[],
): Promise<Map<string, TagCompany>> {
  const rows = await selectIn(
    db,
    'companies',
    'id, slug, name, legal_name, aliases',
    'slug',
    slugs,
  );
  const ids = rows.map((r) => r.id as string);
  const [brands, stores] = await Promise.all([brandsOf(db, ids), storesOf(db, ids)]);
  return new Map(
    rows.map((r) => [
      r.slug as string,
      {
        name: r.name as string,
        legalName: r.legal_name as string | null,
        aliases: r.aliases as string[],
        brands: brands.get(r.id as string) ?? [],
        stores: stores.get(r.id as string) ?? [],
      },
    ]),
  );
}

/** The database half, apart from the AI client: also what the local-stack check runs. */
export function supabaseTagArticlesDeps(
  db: ServiceClient,
  rule: ShowRule | null = SHOW_RULE,
): Pick<TagArticlesDeps, 'scan' | 'write' | 'applyShowRule'> {
  let sourceId: string | undefined;

  return {
    async scan(after, limit) {
      const { data, error } = await db
        .from('article_candidates')
        .select(
          'id, document_id, company_id, documents!inner(url, title, publisher, domain), companies!inner(name, legal_name, aliases)',
        )
        .is('outcome', null)
        // Without a headline there is nothing to judge.
        .not('documents.title', 'is', null)
        .gt('id', after)
        .order('id')
        .limit(limit);
      if (error) {
        throw new DatabaseError(`Reading article_candidates failed: ${error.message}`, error);
      }
      const ids = data.map((r) => r.company_id);
      const [brands, stores] = await Promise.all([brandsOf(db, ids), storesOf(db, ids)]);
      return data.map((r) => ({
        id: r.id,
        documentId: r.document_id,
        url: r.documents.url,
        headline: r.documents.title as string,
        publisher: r.documents.publisher ?? r.documents.domain,
        companyId: r.company_id,
        company: {
          name: r.companies.name,
          legalName: r.companies.legal_name,
          aliases: r.companies.aliases,
          brands: brands.get(r.company_id) ?? [],
          stores: stores.get(r.company_id) ?? [],
        },
      }));
    },

    // The candidates are marked last, so a run that dies halfway asks again and finds its own links.
    async write(changes, runId) {
      if (sourceId === undefined) {
        const { data, error } = await db
          .from('sources')
          .select('id')
          .eq('key', TAG_SOURCE_KEY)
          .single();
        if (error) fail(`Loading the ${TAG_SOURCE_KEY} source`, error);
        sourceId = data.id;
      }
      const now = new Date().toISOString();
      const kept = changes.filter((c) => c.linked);
      let links = 0;
      if (kept.length > 0) {
        const rows: TablesInsert<'document_entities'>[] = kept.map((c) => ({
          document_id: c.documentId,
          company_id: c.companyId,
          relevance: c.tag.relevance,
          stance: c.tag.stance,
          categories: c.tag.categories,
          model: c.model,
          ai_call_id: c.aiCallId,
          review_status: 'pending',
          source_id: sourceId!,
          source_url: c.url,
          fetched_at: now,
          method: 'ai',
          method_version: TAG_PROMPT_VERSION,
          ingestion_run_id: runId,
        }));
        const { data, error } = await db
          .from('document_entities')
          .upsert(rows, { onConflict: 'document_id,company_id,brand_id', ignoreDuplicates: true })
          .select('id');
        if (error) fail('Inserting into document_entities', error);
        links = data.length;

        // Read back, not taken from the insert: a link an interrupted run left may still need its queue row.
        const pairs = new Set(kept.map((c) => `${c.documentId}>${c.companyId}`));
        const tagged = await selectIn(
          db,
          'document_entities',
          'id, document_id, company_id, stance',
          'document_id',
          kept.map((c) => c.documentId),
          (q) => q.eq('review_status', 'pending').in('stance', ['good', 'bad']),
        );
        await queueForReview(
          db,
          tagged
            .filter((r) => pairs.has(`${r.document_id as string}>${r.company_id as string}`))
            .map((r) => ({
              item_type: 'document_entity',
              item_table: 'document_entities',
              item_id: String(r.id),
              reason: `Article tagged ${r.stance as string} by the tagging job.`,
            })),
        );
      }

      let decided = 0;
      const groups = new Map<string, TagChange[]>();
      for (const c of changes) {
        const key = `${c.linked}|${c.tag.relevance}|${c.aiCallId}`;
        groups.set(key, [...(groups.get(key) ?? []), c]);
      }
      for (const group of groups.values()) {
        const { linked, tag, aiCallId } = group[0]!;
        const { data, error } = await db
          .from('article_candidates')
          .update({
            outcome: linked ? 'linked' : 'not_relevant',
            decided_at: now,
            relevance: tag.relevance,
            ai_call_id: aiCallId,
          })
          .in(
            'id',
            group.map((c) => c.candidateId),
          )
          .is('outcome', null)
          .select('id');
        if (error) fail('Deciding article_candidates', error);
        decided += data.length;
      }

      const companies = kept.map((c) => c.companyId);
      const over = companies.length > 0 ? planLinkCap(await loadLinks(db, companies)).delete : [];
      return { links, decided, overCap: await removeLinks(db, over) };
    },

    async applyShowRule() {
      if (rule === null) return 0;
      const ids: number[] = [];
      for (let after = 0; ;) {
        const { data, error } = await db
          .from('document_entities')
          .select('id, documents!inner(domain)')
          .eq('review_status', 'pending')
          .eq('stance', 'neutral')
          .eq('method', 'ai')
          .eq('model', rule.model)
          .eq('method_version', rule.promptVersion)
          .gte('relevance', rule.minRelevance)
          .gt('id', after)
          .order('id')
          .limit(PAGE_SIZE);
        if (error) fail('Reading the links the show rule covers', error);
        ids.push(...data.filter((r) => isAllowListed(r.documents.domain)).map((r) => r.id));
        if (data.length < PAGE_SIZE) break;
        after = data.at(-1)!.id;
      }
      let shown = 0;
      for (const batch of chunked(ids, WRITE_BATCH)) {
        const { data, error } = await db
          .from('document_entities')
          .update({
            review_status: 'approved',
            decision_method: 'auto',
            reviewed_at: new Date().toISOString(),
          })
          .in('id', batch)
          // An admin may have decided or retagged one since it was read.
          .eq('review_status', 'pending')
          .eq('stance', 'neutral')
          .select('id');
        if (error) fail('Approving links by the show rule', error);
        shown += data.length;
      }
      return shown;
    },
  };
}

function parsePerCall(value: string | boolean | undefined): number {
  if (value === undefined) return ARTICLES_PER_CALL;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 50) {
    throw new ConfigurationError('--per-call must be a whole number from 1 to 50.');
  }
  return n;
}

/** The registered factory: builds the job against `db`. Throwing here stops before a run row exists. */
export function tagArticlesJob(
  db: ServiceClient,
  { options, cwd }: JobSetup,
): Job<CandidateItem, TagChange> {
  const runBudgetUsd = parseBudget(options['run-budget'], TAG_RUN_BUDGET_USD);
  const perCall = parsePerCall(options['per-call']);
  const model = typeof options.model === 'string' ? options.model : TAG_MODEL;
  const env = { ...parseAiEnv(process.env), model };
  if (env.apiKey === null) throw new ConfigurationError('OPENROUTER_API_KEY is not set.');
  const out = typeof options.out === 'string' ? resolve(cwd, options.out) : null;
  if (out) mkdirSync(dirname(out), { recursive: true });

  return createTagArticlesJob(
    {
      ...supabaseTagArticlesDeps(db),
      createAi: (runId, budget) =>
        createAiClient({ env, store: dbAiCallStore(db), runId, runBudgetUsd: budget }),
      record: out
        ? (lines) => appendFileSync(out, lines.map((l) => `${JSON.stringify(l)}\n`).join(''))
        : undefined,
    },
    { runBudgetUsd, model, perCall },
  );
}
