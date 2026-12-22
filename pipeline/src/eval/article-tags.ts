// `eval article_tags`: the article tagger's relevance and stance. Placeholder (P7.33): P7.26 replaces what is
// below and edits this file only. It is already registered in eval/index.ts, with its options.
import { NotBuiltYetError } from '../errors.ts';
import type { EvalSet } from './eval-set.ts';

export const ARTICLE_TAGS_EVAL: EvalSet = {
  name: 'article_tags',
  options: {},
  run() {
    return Promise.reject(new NotBuiltYetError('eval article_tags', 'P7.26'));
  },
};
