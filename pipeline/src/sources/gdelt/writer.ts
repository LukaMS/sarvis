// Writes `article_candidate` records to `article_candidates` (D-186): keyed on (document, company), and an
// article that is there already is left alone, decided or not. Placeholder (P7.33): P7.23 builds it.
import type { ServiceClient } from '../../db/client.ts';
import type { DomainWriter } from '../../db/writers/common.ts';
import { NotBuiltYetError } from '../../errors.ts';

export function articleCandidateWriter(_db: ServiceClient): DomainWriter<'article_candidate'> {
  throw new NotBuiltYetError('The article candidate writer', 'P7.23');
}
