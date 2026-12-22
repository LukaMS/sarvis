// `run gdelt`: news links about the scoring-list companies, from the GDELT DOC 2.0 API (SOURCES S23).
// Placeholder (P7.33): P7.23 replaces what is below and stays in this folder. The source is already
// registered in sources/index.ts, and its writer (writer.ts) in db/writers/index.ts.
import { NotBuiltYetError } from '../../errors.ts';
import type { Source } from '../source.ts';

export const GDELT_KEY = 'gdelt';

export function createGdeltSource(): Source {
  throw new NotBuiltYetError(`run ${GDELT_KEY}`, 'P7.23');
}
