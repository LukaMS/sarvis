// `eval article_tags` (P7.26): the article tagger against 150 hand-labelled pairs of a company and a headline,
// and against a second run of itself. The show rule's threshold (SHOW_RULE in jobs/tag-articles.ts) comes from it.
//
//   npm run pipeline -- eval article_tags                       the report, from the saved answers; no model call
//   npm run pipeline -- eval article_tags --ask 2 [--save]      asks the model about every pair, twice (real calls,
//                                                                about US$0.02), through the job's own functions
//   ... --split tune|test                                       one half only
//
// The labels are in docs/catalog/gold/article_tags.csv, the saved answers in article_tags_runs.json beside it. The
// first run is the one measured; the others only show how steady the answers are.
//
// "News about the company" is a gold label of `subject` or `shared`: what a reader expects under "In the news". An
// article about its shares or its products as something to buy (`market`) is counted apart.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import {
  ARTICLE_RELEVANCE,
  ARTICLE_RELEVANCE_FLOOR,
  ARTICLE_STANCES,
  type ArticleAbout,
  type ArticleStance,
  type ArticleTag,
  TAG_PROMPT_VERSION,
} from '@sarvis/core';

import { type AiClient, createAiClient } from '../ai/client.ts';
import { parseAiEnv } from '../ai/env.ts';
import { dbAiCallStore } from '../ai/log.ts';
import { chunked } from '../db/query.ts';
import { ConfigurationError } from '../errors.ts';
import { parseBudget } from '../jobs/categorize-ai.ts';
import {
  ARTICLES_PER_CALL,
  SHOW_RULE,
  TAG_MODEL,
  askArticles,
  loadTagCompanies,
} from '../jobs/tag-articles.ts';
import type { EvalContext, EvalSet } from './eval-set.ts';
import { type Split, parseCsv, splitOf, wilson } from './gold.ts';

/** The precision the tune half must reach for a threshold to be chosen, and the test half to confirm it. */
export const PRECISION_BAR = 0.95;
const EVAL_BUDGET_USD = 0.1;
const MAX_RUNS = 5;

const GOLD_FILE = new URL('../../../docs/catalog/gold/article_tags.csv', import.meta.url);
const RUNS_FILE = new URL('../../../docs/catalog/gold/article_tags_runs.json', import.meta.url);

const ABOUTS = Object.keys(ARTICLE_RELEVANCE) as ArticleAbout[];
/** The thresholds there are to choose from: the relevance values that get a link, lowest first. */
export const THRESHOLDS = ABOUTS.map((a) => ARTICLE_RELEVANCE[a])
  .filter((r) => r >= ARTICLE_RELEVANCE_FLOOR)
  .sort((a, b) => a - b);

// ---------------------------------------------------------------------------------------------
// The labels

export interface ArticleGoldRow {
  pairId: string;
  /** Company slug. */
  company: string;
  headline: string;
  url: string;
  domain: string;
  /** What the pair was drawn as (gold README). */
  stratum: string;
  /** How many of the candidates at the time of the draw this pair stands for. */
  weight: number;
  /** Null: the labeller couldn't tell. */
  about: ArticleAbout | null;
  stance: ArticleStance;
  note: string;
  split: Split;
}

const COLUMNS = [
  'pair_id',
  'company',
  'headline',
  'url',
  'domain',
  'stratum',
  'weight',
  'about',
  'stance',
  'note',
];

/** Parses `article_tags.csv`. Throws on a bad header, label or weight, or a pair given twice. */
export function parseArticleGold(text: string): ArticleGoldRow[] {
  const [head, ...body] = parseCsv(text);
  if (!head || head.join() !== COLUMNS.join()) {
    throw new Error(`gold CSV header must be: ${COLUMNS.join(',')}`);
  }
  const seen = new Set<string>();
  return body.map((f, n) => {
    const [pairId = '', company = '', headline = '', url = '', domain = ''] = f;
    const [stratum = '', weight = '', about = '', stance = '', note = ''] = f.slice(5);
    const where = `row ${n + 2} (${pairId})`;
    if (f.length !== COLUMNS.length) throw new Error(`${where}: ${f.length} fields`);
    if (!company || !headline || !/^https?:\/\//.test(url)) {
      throw new Error(`${where}: a pair needs a company, a headline and a link`);
    }
    if (about !== 'unknown' && !(ABOUTS as string[]).includes(about)) {
      throw new Error(`${where}: about "${about}"`);
    }
    if (!(ARTICLE_STANCES as readonly string[]).includes(stance)) {
      throw new Error(`${where}: stance "${stance}"`);
    }
    if (!(Number(weight) > 0)) throw new Error(`${where}: weight "${weight}"`);
    for (const key of [pairId, `${company} ${url}`]) {
      if (seen.has(key)) throw new Error(`${where}: given twice`);
      seen.add(key);
    }
    return {
      pairId,
      company,
      headline,
      url,
      domain,
      stratum,
      weight: Number(weight),
      about: about === 'unknown' ? null : (about as ArticleAbout),
      stance: stance as ArticleStance,
      note,
      split: splitOf(pairId),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// The answers

export type SavedTag = Pick<ArticleTag, 'about' | 'stance' | 'categories'>;

export interface TagRun {
  model: string;
  prompt: string;
  /** `YYYY-MM-DD`. */
  askedOn: string;
  calls: number;
  costUsd: number;
  /** By pair id. A pair the model left out isn't there. */
  tags: Record<string, SavedTag>;
}

/** Asks about every pair once, as the job does: one company per call, a few articles at a time. */
export async function askGold(
  ai: Pick<AiClient, 'call'>,
  gold: readonly ArticleGoldRow[],
  companies: Awaited<ReturnType<typeof loadTagCompanies>>,
  model: string,
): Promise<{ tags: TagRun['tags']; calls: number }> {
  const byCompany = new Map<string, ArticleGoldRow[]>();
  for (const g of gold) byCompany.set(g.company, [...(byCompany.get(g.company) ?? []), g]);
  const tags: TagRun['tags'] = {};
  let calls = 0;
  for (const [slug, rows] of byCompany) {
    const company = companies.get(slug);
    if (!company) throw new ConfigurationError(`eval article_tags: no company ${slug}.`);
    for (const batch of chunked(rows, ARTICLES_PER_CALL)) {
      const articles = batch.map((g) => ({ headline: g.headline, publisher: g.domain }));
      const { tags: said } = await askArticles(ai, company, articles, model);
      calls++;
      for (const [i, g] of batch.entries()) {
        const tag = said[i];
        if (tag) {
          const { about, stance, categories } = tag;
          tags[g.pairId] = { about, stance, categories };
        }
      }
    }
  }
  return { tags, calls };
}

// ---------------------------------------------------------------------------------------------
// The measures

const isNews = (about: ArticleAbout) => about === 'subject' || about === 'shared';
const isAbout = (about: ArticleAbout) => isNews(about) || about === 'market';

export interface ThresholdRow {
  threshold: number;
  /** Pairs at or over the threshold. */
  over: number;
  /** Of those, news about the company; and about it in any way, its shares and products included. */
  news: number;
  about: number;
  /** News about the company in the half, whatever the model said: what recall counts against. */
  allNews: number;
  /** Precision and recall of "news" over all candidates, each pair counted by its weight. */
  weighted: { precision: number; recall: number };
  /** What the show rule would show, from any publisher: neutral and over the threshold. */
  neutral: number;
  /** Of those, news about the company with nothing good or bad in it. */
  neutralRight: number;
}

export interface TagReport {
  /** Pairs with a label and an answer. */
  pairs: number;
  unlabelled: number;
  unanswered: number;
  thresholds: ThresholdRow[];
  /** said → truth → count. */
  about: Record<string, Record<string, number>>;
  /** The same for the stance, over the pairs that got a link and are about the company. */
  stance: Record<string, Record<string, number>>;
  /** Pairs over the floor that are wrong about news or stance. */
  wrong: { row: ArticleGoldRow; said: SavedTag }[];
}

const ratio = (k: number, n: number) => (n === 0 ? 0 : k / n);

export function evaluateTags(gold: readonly ArticleGoldRow[], tags: TagRun['tags']): TagReport {
  const labelled = gold.filter((g) => g.about !== null);
  const pairs = labelled.flatMap((row) => {
    const said = tags[row.pairId];
    return said ? [{ row, truth: row.about!, said, relevance: ARTICLE_RELEVANCE[said.about] }] : [];
  });
  const count = (
    of: readonly (typeof pairs)[number][],
    key: (p: (typeof pairs)[number]) => [string, string],
  ) => {
    const out: Record<string, Record<string, number>> = {};
    for (const p of of) {
      const [said, truth] = key(p);
      (out[said] ??= {})[truth] = (out[said]?.[truth] ?? 0) + 1;
    }
    return out;
  };
  const weigh = (of: readonly (typeof pairs)[number][]) => of.reduce((n, p) => n + p.row.weight, 0);
  const news = pairs.filter((p) => isNews(p.truth));
  const linked = pairs.filter((p) => p.relevance >= ARTICLE_RELEVANCE_FLOOR);

  return {
    pairs: pairs.length,
    unlabelled: gold.length - labelled.length,
    unanswered: labelled.length - pairs.length,
    thresholds: THRESHOLDS.map((threshold) => {
      const over = pairs.filter((p) => p.relevance >= threshold);
      const right = over.filter((p) => isNews(p.truth));
      const neutral = over.filter((p) => p.said.stance === 'neutral');
      return {
        threshold,
        over: over.length,
        news: right.length,
        about: over.filter((p) => isAbout(p.truth)).length,
        allNews: news.length,
        weighted: {
          precision: ratio(weigh(right), weigh(over)),
          recall: ratio(weigh(right), weigh(news)),
        },
        neutral: neutral.length,
        neutralRight: neutral.filter((p) => isNews(p.truth) && p.row.stance === 'neutral').length,
      };
    }),
    about: count(pairs, (p) => [p.said.about, p.truth]),
    stance: count(
      linked.filter((p) => isAbout(p.truth)),
      (p) => [p.said.stance, p.row.stance],
    ),
    wrong: linked
      .filter((p) => isNews(p.truth) !== isNews(p.said.about) || p.said.stance !== p.row.stance)
      .map(({ row, said }) => ({ row, said })),
  };
}

/** The lowest threshold whose links are news about the company at least PRECISION_BAR of the time. */
export function pickThreshold(tune: TagReport): number | null {
  const met = tune.thresholds.find((t) => t.over > 0 && t.news / t.over >= PRECISION_BAR);
  return met?.threshold ?? null;
}

/** On how many of the pairs both runs answered they gave the same tag. */
export function compareRuns(a: TagRun['tags'], b: TagRun['tags'], ids: readonly string[]) {
  const both = ids.filter((id) => a[id] && b[id]);
  const link = (t: SavedTag) => ARTICLE_RELEVANCE[t.about] >= ARTICLE_RELEVANCE_FLOOR;
  return {
    both: both.length,
    about: both.filter((id) => a[id]!.about === b[id]!.about).length,
    linked: both.filter((id) => link(a[id]!) === link(b[id]!)).length,
    stance: both.filter((id) => a[id]!.stance === b[id]!.stance).length,
  };
}

// ---------------------------------------------------------------------------------------------
// The report

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
/** `61/63 (96.8% [89-99])`, with the 95% Wilson interval. */
const share = (k: number, n: number) => {
  if (n === 0) return '0/0';
  const { lo, hi } = wilson(k, n);
  return `${k}/${n} (${pct(k / n)} [${(lo * 100).toFixed(0)}-${(hi * 100).toFixed(0)}])`;
};

function matrix(counts: Record<string, Record<string, number>>, keys: readonly string[]): string[] {
  const cell = (s: string | number) => String(s).padStart(9);
  return [
    `  ${'said'.padEnd(8)}${keys.map((k) => cell(k)).join('')}   <- truth`,
    ...keys.map(
      (said) =>
        `  ${said.padEnd(8)}${keys.map((truth) => cell(counts[said]?.[truth] ?? 0)).join('')}`,
    ),
  ];
}

export function formatTagReport(title: string, r: TagReport): string {
  return [
    `== ${title}: ${r.pairs} pairs (${r.unlabelled} without a label, ${r.unanswered} without an answer) ==`,
    ...r.thresholds.flatMap((t) => [
      `relevance ${t.threshold.toFixed(1)} and over: news about the company ${share(t.news, t.over)}, ` +
        `its shares or products included ${share(t.about, t.over)}`,
      `  finds ${share(t.news, t.allNews)} of the news; over all candidates: ` +
        `precision ${pct(t.weighted.precision)}, recall ${pct(t.weighted.recall)}`,
      `  neutral ones, which the rule shows: right ${share(t.neutralRight, t.neutral)}`,
    ]),
    'how it is about the company:',
    ...matrix(r.about, ABOUTS),
    'stance, on linked articles about the company:',
    ...matrix(r.stance, ARTICLE_STANCES),
    ...r.wrong.map(
      ({ row, said }) =>
        `  WRONG ${row.pairId} ${row.company} "${row.headline}": said ${said.about}/${said.stance}, ` +
        `truth ${row.about}/${row.stance}`,
    ),
  ].join('\n');
}

function verdict(gold: readonly ArticleGoldRow[], tags: TagRun['tags']): string {
  const half = (split: Split) =>
    evaluateTags(
      gold.filter((g) => g.split === split),
      tags,
    );
  const threshold = pickThreshold(half('tune'));
  if (threshold === null) {
    return `No threshold reaches ${pct(PRECISION_BAR)} on the tune half: the show rule stays off.`;
  }
  const test = half('test').thresholds.find((t) => t.threshold === threshold)!;
  const held = test.over > 0 && test.news / test.over >= PRECISION_BAR;
  const now = SHOW_RULE ? `on at ${SHOW_RULE.minRelevance}` : 'off';
  return (
    `The tune half picks ${threshold}. The test half gives ${share(test.news, test.over)}: ` +
    `${held ? 'it holds' : `under ${pct(PRECISION_BAR)}, so the show rule stays off`}. In the code the rule is ${now}.`
  );
}

async function run(ctx: EvalContext): Promise<string> {
  const { options } = ctx;
  const which = options.split ?? 'both';
  if (which !== 'tune' && which !== 'test' && which !== 'both') {
    throw new ConfigurationError('--split must be tune, test or both.');
  }
  const asks = options.ask === undefined ? 0 : Number(options.ask);
  if (options.ask !== undefined && !(Number.isInteger(asks) && asks >= 1 && asks <= MAX_RUNS)) {
    throw new ConfigurationError(`--ask must be a number of runs from 1 to ${MAX_RUNS}.`);
  }
  if (options.save && asks === 0) throw new ConfigurationError('--save goes with --ask.');
  const gold = parseArticleGold(readFileSync(GOLD_FILE, 'utf8'));

  let runs: TagRun[] = [];
  if (asks > 0) {
    const db = ctx.db();
    const companies = await loadTagCompanies(
      db,
      gold.map((g) => g.company),
    );
    const env = { ...parseAiEnv(process.env), model: TAG_MODEL };
    if (env.apiKey === null) throw new ConfigurationError('OPENROUTER_API_KEY is not set.');
    const ai = createAiClient({
      env,
      store: dbAiCallStore(db),
      runBudgetUsd: parseBudget(options['run-budget'], EVAL_BUDGET_USD),
    });
    for (let n = 0; n < asks; n++) {
      const before = ai.runSpentUsd;
      const { tags, calls } = await askGold(ai, gold, companies, TAG_MODEL);
      runs.push({
        model: TAG_MODEL,
        prompt: TAG_PROMPT_VERSION,
        askedOn: new Date().toISOString().slice(0, 10),
        calls,
        costUsd: Number((ai.runSpentUsd - before).toFixed(6)),
        tags,
      });
    }
    if (options.save) writeFileSync(RUNS_FILE, `${JSON.stringify(runs, null, 1)}\n`, 'utf8');
  } else {
    if (!existsSync(RUNS_FILE)) {
      throw new ConfigurationError('No saved answers yet: run it with --ask 2 --save.');
    }
    runs = JSON.parse(readFileSync(RUNS_FILE, 'utf8')) as TagRun[];
  }

  const [first, ...others] = runs;
  const ids = gold.filter((g) => which === 'both' || g.split === which).map((g) => g.pairId);
  const splits: Split[] = which === 'both' ? ['tune', 'test'] : [which];
  return [
    `${first!.model}, prompt ${first!.prompt}, asked ${first!.askedOn}; ` +
      `US$${runs.reduce((n, r) => n + r.costUsd, 0).toFixed(4)} for ${runs.length} run(s)`,
    ...splits.map((split) =>
      formatTagReport(
        split,
        evaluateTags(
          gold.filter((g) => g.split === split),
          first!.tags,
        ),
      ),
    ),
    ...others.map((r, i) => {
      const same = compareRuns(first!.tags, r.tags, ids);
      return (
        `run 1 and run ${i + 2}, the same on ${same.both} pairs: about ${same.about}, ` +
        `linked or not ${same.linked}, stance ${same.stance}`
      );
    }),
    // With one half asked for, the other one stays unseen.
    ...(which === 'both' ? [verdict(gold, first!.tags)] : []),
  ].join('\n\n');
}

export const ARTICLE_TAGS_EVAL: EvalSet = {
  name: 'article_tags',
  options: {
    /** `tune`, `test` or `both` (default). */
    split: { type: 'string' },
    /** Ask the model this many times in place of reading the saved answers. */
    ask: { type: 'string' },
    /** Keep the answers `--ask` got as the saved ones. */
    save: { type: 'boolean' },
    /** US dollars `--ask` may spend. */
    'run-budget': { type: 'string' },
  },
  run,
};
