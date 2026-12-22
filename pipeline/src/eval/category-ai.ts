// `eval category_ai` (P7.27): the AI categoriser on the gold products the rules left without a category.
//
// It makes real calls (`classify_category`, logged in `ai_calls`), through the same functions as `job
// categorize-ai` (jobs/categorize-ai.ts), and writes no category. The rows are the ones the job would read:
// active and uncategorised today. An answer is right when it and the truth lie on one path, as for the name
// rules (eval/category.ts). Rows whose truth is `unknown` are asked too, because the job would ask them, and
// are left out of the precision; the report counts how many got an answer.
//
//   npm run pipeline -- eval category_ai                  the tune half, with the passes the job uses
//   npm run pipeline -- eval category_ai --compare        the tune half, every candidate pass and pair
//   npm run pipeline -- eval category_ai --split test     the test half (once the passes are chosen)
//   npm run pipeline -- eval category_ai --tagged 300     instead: products OFF's tags categorised, as a larger
//                                                         check. The tags are wrong now and then, so it ranks
//                                                         the passes; it doesn't replace the gold precision.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { categorizeName } from '@sarvis/core';

import { createAiClient } from '../ai/client.ts';
import { parseAiEnv } from '../ai/env.ts';
import { dbAiCallStore } from '../ai/log.ts';
import type { ServiceClient } from '../db/client.ts';
import { ConfigurationError, DatabaseError } from '../errors.ts';
import {
  AGREEMENT_LEVEL,
  type AiPass,
  type AiProduct,
  CATEGORIZE_AI_PASSES,
  CATEGORIZE_AI_PROMPT_VERSION,
  ONE_OFF_CAP_USD,
  PRODUCTS_PER_CALL,
  type PassResult,
  agree,
  askPass,
  classifySpendUsd,
  parseBudget,
} from '../jobs/categorize-ai.ts';
import { RULE_OFF_TAGS } from '../jobs/categorize-tags.ts';
import { compatible } from './category.ts';
import type { EvalContext, EvalSet } from './eval-set.ts';
import { type Split, parseCategoryGold, wilson } from './gold.ts';

/** The bar the name rules met (D-108), and the one the AI has to meet to be applied. */
export const PRECISION_BAR = 0.95;
const EVAL_BUDGET_USD = 0.1;

const CANDIDATES: readonly AiPass[] = [
  { model: 'anthropic/claude-haiku-5.5', reversed: false },
  { model: 'anthropic/claude-haiku-5.5', reversed: true },
  { model: 'openai/gpt-6-luna', reversed: false },
  { model: 'openai/gpt-6-luna', reversed: true },
];

export interface GoldItem extends AiProduct {
  /** The gold row's id, or the barcode of a tagged product. */
  pairId: string;
  /** Null: the labeller couldn't tell. */
  truth: string | null;
}

export interface Score {
  answered: number;
  correct: number;
  exact: number;
}

export interface CategoryAiReport {
  /** Rows asked that have a truth. */
  labelled: number;
  total: Score;
  /** Rows without a truth that were asked, and that got an answer. */
  unlabelled: { asked: number; answered: number };
  /** By the truth's aisle. */
  byAisle: Map<string, Score & { labelled: number }>;
  wrong: { pairId: string; name: string; truth: string; said: string }[];
}

const score = (): Score => ({ answered: 0, correct: 0, exact: 0 });

export function evaluateAnswers(
  items: readonly GoldItem[],
  answerOf: (item: GoldItem) => string | null,
): CategoryAiReport {
  const report: CategoryAiReport = {
    labelled: 0,
    total: score(),
    unlabelled: { asked: 0, answered: 0 },
    byAisle: new Map(),
    wrong: [],
  };
  for (const item of items) {
    const said = answerOf(item);
    if (item.truth === null) {
      report.unlabelled.asked++;
      if (said !== null) report.unlabelled.answered++;
      continue;
    }
    report.labelled++;
    const aisle = item.truth.split('/')[0]!;
    const row = report.byAisle.get(aisle) ?? { ...score(), labelled: 0 };
    report.byAisle.set(aisle, row);
    row.labelled++;
    if (said === null) continue;
    const right = compatible(item.truth, said);
    for (const s of [report.total, row]) {
      s.answered++;
      if (right) s.correct++;
      if (said === item.truth) s.exact++;
    }
    if (!right)
      report.wrong.push({ pairId: item.pairId, name: item.name, truth: item.truth, said });
  }
  return report;
}

const pct = (k: number, n: number) => (n === 0 ? '-' : `${((100 * k) / n).toFixed(1)}%`);

/** `61/63 right (96.8% [89–99])`, with the 95% Wilson interval. */
export function formatPrecision(s: Pick<Score, 'correct' | 'answered'>): string {
  const ci = wilson(s.correct, s.answered);
  return `${s.correct}/${s.answered} right (${pct(s.correct, s.answered)} [${(ci.lo * 100).toFixed(0)}–${(ci.hi * 100).toFixed(0)}])`;
}

export function formatCategoryAi(title: string, r: CategoryAiReport, detail: boolean): string {
  const lines = [
    `${title}: ${formatPrecision(r.total)}, exact ${r.total.exact}; answered ${pct(r.total.answered, r.labelled)} of ${r.labelled}; ` +
      `without a truth: ${r.unlabelled.answered} of ${r.unlabelled.asked} answered`,
  ];
  if (!detail) return lines[0]!;
  for (const [aisle, s] of [...r.byAisle].sort((a, b) => b[1].labelled - a[1].labelled)) {
    lines.push(
      `  ${aisle}: ${s.correct}/${s.answered} right (${pct(s.correct, s.answered)}), answered ${s.answered} of ${s.labelled}`,
    );
  }
  for (const w of r.wrong) {
    lines.push(`  WRONG ${w.pairId} "${w.name}" said ${w.said}, truth ${w.truth}`);
  }
  return lines.join('\n');
}

/** One half of the gold products: those active and uncategorised now, in gold order. */
async function loadHalf(db: ServiceClient, split: Split): Promise<GoldItem[]> {
  const gold = parseCategoryGold(
    readFileSync(new URL('../../../docs/catalog/gold/category.csv', import.meta.url), 'utf8'),
  ).filter((row) => row.split === split);
  const products = new Map<string, AiProduct>();
  for (let i = 0; i < gold.length; i += 100) {
    const { data, error } = await db
      .from('products')
      .select('id, external_id, name, brand_text, quantity_text, brands(name)')
      .in(
        'external_id',
        gold.slice(i, i + 100).map((g) => g.externalId),
      )
      .eq('status', 'active')
      .is('category_id', null);
    if (error) throw new DatabaseError(`eval: reading gold products: ${error.message}`, error);
    for (const r of data) {
      if (!r.external_id) continue;
      products.set(r.external_id, {
        id: r.id,
        name: r.name,
        brand: r.brands?.name ?? r.brand_text,
        quantity: r.quantity_text,
      });
    }
  }
  return gold.flatMap((g) => {
    const product = products.get(g.externalId);
    return product ? [{ ...product, pairId: g.pairId, truth: g.truth }] : [];
  });
}

/**
 * Up to `n` products that OFF's tags categorised and no name rule matches, so their names are like the ones the
 * job reads. The first by id, which is random (uuid v4), so it is the same sample until products change.
 */
async function loadTagged(db: ServiceClient, n: number): Promise<GoldItem[]> {
  const { data, error } = await db
    .from('products')
    .select('id, external_id, name, brand_text, quantity_text, brands(name), categories(slug)')
    .eq('category_rule', RULE_OFF_TAGS)
    .eq('status', 'active')
    .order('id')
    .limit(1000);
  if (error) throw new DatabaseError(`eval: reading tagged products: ${error.message}`, error);
  return data
    .filter((r) => r.categories !== null && categorizeName(r.name) === null)
    .slice(0, n)
    .map((r) => ({
      id: r.id,
      name: r.name,
      brand: r.brands?.name ?? r.brand_text,
      quantity: r.quantity_text,
      pairId: r.external_id ?? r.id,
      truth: r.categories!.slug,
    }));
}

const passName = (p: AiPass) => `${p.model}${p.reversed ? ' (reversed)' : ''}`;

async function run(ctx: EvalContext): Promise<string> {
  const { options } = ctx;
  const which = options.split ?? 'tune';
  if (which !== 'tune' && which !== 'test' && which !== 'both') {
    throw new ConfigurationError('--split must be tune, test or both.');
  }
  const splits: Split[] = which === 'both' ? ['tune', 'test'] : [which];
  const tagged = options.tagged === undefined ? null : Number(options.tagged);
  if (tagged !== null && !(Number.isInteger(tagged) && tagged >= 1 && tagged <= 500)) {
    throw new ConfigurationError('--tagged must be a whole number from 1 to 500.');
  }
  if (tagged !== null && options.split !== undefined) {
    throw new ConfigurationError('--tagged asks no gold rows, so it takes no --split.');
  }
  const db = ctx.db();
  const spentBefore = await classifySpendUsd(db);
  if (spentBefore >= ONE_OFF_CAP_USD) {
    throw new ConfigurationError(`The one-off cap of US$${ONE_OFF_CAP_USD} is used up (D-080).`);
  }
  const ai = createAiClient({
    env: parseAiEnv(process.env),
    store: dbAiCallStore(db),
    runBudgetUsd: Math.min(
      parseBudget(options['run-budget'], EVAL_BUDGET_USD),
      ONE_OFF_CAP_USD - spentBefore,
    ),
  });
  const groups =
    tagged !== null
      ? [{ title: "products OFF's tags categorised", items: await loadTagged(db, tagged) }]
      : await Promise.all(
          splits.map(async (split) => ({
            title: `gold: ${split}`,
            items: await loadHalf(db, split),
          })),
        );
  const items = groups.flatMap((group) => group.items);
  const passes = options.compare ? CANDIDATES : CATEGORIZE_AI_PASSES;

  // All calls run side by side, so the budget can be passed by the calls already in flight, at about US$0.003 each.
  // The groups are never mixed in one call.
  const batches = groups.flatMap((group) =>
    Array.from({ length: Math.ceil(group.items.length / PRODUCTS_PER_CALL) }, (_, i) =>
      group.items.slice(i * PRODUCTS_PER_CALL, (i + 1) * PRODUCTS_PER_CALL),
    ),
  );
  const results: PassResult[][] = await Promise.all(
    passes.map((pass) => Promise.all(batches.map((batch) => askPass(ai, batch, pass)))),
  );
  const answers = results.map((calls) => new Map(calls.flatMap((c) => [...c.slugs])));
  const saidBy = (indexes: readonly number[]) => (item: GoldItem) =>
    indexes.map((i) => answers[i]!.get(item.id) ?? null);

  const out = [
    `prompt ${CATEGORIZE_AI_PROMPT_VERSION}; ${groups.map((group) => `${group.title}, ${group.items.length} products`).join('; ')}`,
    '',
    'tokens and cost per pass:',
    ...results.map((calls, i) => {
      const sum = (f: (c: PassResult) => number) => calls.reduce((n, c) => n + f(c), 0);
      const cost = sum((c) => c.costUsd);
      return (
        `  ${passName(passes[i]!)}: ${sum((c) => c.inputTokens)} in, ${sum((c) => c.outputTokens)} out, US$${cost.toFixed(6)} ` +
        `(US$${((1000 * cost) / items.length).toFixed(5)} per 1,000 products); off the list ${sum((c) => c.offList.length)}, no answer ${sum((c) => c.unanswered)}` +
        calls.flatMap((c) => c.offList.map((o) => `\n    off the list: ${o.category}`)).join('')
      );
    }),
  ];
  for (const { title: groupTitle, items: half } of groups) {
    out.push('', `== ${groupTitle} ==`);
    for (const [i, pass] of passes.entries()) {
      out.push(
        formatCategoryAi(
          passName(pass),
          evaluateAnswers(half, (x) => saidBy([i])(x)[0]!),
          true,
        ),
      );
    }
    // The job's rule on every pair: the same leaf, and the shared group for comparison.
    for (let i = 0; i < passes.length; i++) {
      for (let j = i + 1; j < passes.length; j++) {
        for (const level of [AGREEMENT_LEVEL, 1]) {
          const report = evaluateAnswers(half, (x) => agree(saidBy([i, j])(x), level));
          const title = `${passName(passes[i]!)} + ${passName(passes[j]!)}, same ${level === 2 ? 'leaf' : 'group'}`;
          out.push(formatCategoryAi(title, report, level === AGREEMENT_LEVEL));
        }
      }
    }
  }
  out.push(
    '',
    `spent US$${ai.runSpentUsd.toFixed(6)} in this run; classify_category in total US$${(await classifySpendUsd(db)).toFixed(6)} of US$${ONE_OFF_CAP_USD}`,
  );
  if (typeof options.out === 'string') {
    const file = resolve(ctx.cwd, options.out);
    mkdirSync(dirname(file), { recursive: true });
    const rows = items.map((x) => ({ ...x, said: answers.map((a) => a.get(x.id) ?? null) }));
    writeFileSync(file, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
  }
  return out.join('\n');
}

export const CATEGORY_AI_EVAL: EvalSet = {
  name: 'category_ai',
  options: {
    /** `tune` (default), `test` or `both`. */
    split: { type: 'string' },
    /** Ask this many products that OFF's tags categorised, in place of the gold rows. */
    tagged: { type: 'string' },
    /** Ask every candidate pass, not only the job's. */
    compare: { type: 'boolean' },
    /** US dollars this run may spend. */
    'run-budget': { type: 'string' },
    /** Also save each product's answers in this file, as JSON lines. */
    out: { type: 'string' },
  },
  run,
};
