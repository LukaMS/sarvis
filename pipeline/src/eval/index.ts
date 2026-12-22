// The gold sets that are files of their own (P7.33).
import { ARTICLE_TAGS_EVAL } from './article-tags.ts';
import { CATEGORY_AI_EVAL } from './category-ai.ts';
import { COMPANY_SCORES_EVAL } from './company-scores.ts';
import type { EvalSet } from './eval-set.ts';

export type { EvalContext, EvalSet } from './eval-set.ts';

export const EVAL_SETS: Readonly<Record<string, EvalSet>> = Object.fromEntries(
  [ARTICLE_TAGS_EVAL, CATEGORY_AI_EVAL, COMPANY_SCORES_EVAL].map((s) => [s.name, s]),
);
