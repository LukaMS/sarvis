// `eval category_ai`: the AI categoriser on the products the rules left out. Placeholder (P7.33): P7.27 replaces what is
// below and edits this file only. It is already registered in eval/index.ts, with its options.
import { NotBuiltYetError } from '../errors.ts';
import type { EvalSet } from './eval-set.ts';

export const CATEGORY_AI_EVAL: EvalSet = {
  name: 'category_ai',
  options: {},
  run() {
    return Promise.reject(new NotBuiltYetError('eval category_ai', 'P7.27'));
  },
};
