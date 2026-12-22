// `eval company_scores`: the scorer against the owner's ratings and against itself. Placeholder (P7.33): P7.19 replaces what is
// below and edits this file only. It is already registered in eval/index.ts, with its options.
import { NotBuiltYetError } from '../errors.ts';
import type { EvalSet } from './eval-set.ts';

export const COMPANY_SCORES_EVAL: EvalSet = {
  name: 'company_scores',
  options: {},
  run() {
    return Promise.reject(new NotBuiltYetError('eval company_scores', 'P7.19'));
  },
};
