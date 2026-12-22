// Writes `article_candidate` records to `article_candidates` (D-186): keyed on (document, company), and an
// article that is there already is left alone, decided or not.
import type { TablesInsert } from '@sarvis/core';

import type { ServiceClient } from '../../db/client.ts';
import type { KeyedSpec } from '../../db/keyed.ts';
import { selectIn } from '../../db/query.ts';
import {
  type DomainWriter,
  loadSources,
  resolverFor,
  writeRecords,
} from '../../db/writers/common.ts';

type CandidatePayload = TablesInsert<'article_candidates'>;

const COLUMNS = 'id, document_id, company_id, source_id';

export const articleCandidateSpec: KeyedSpec<CandidatePayload> = {
  table: 'article_candidates',
  columns: COLUMNS,
  load: (db, payloads) =>
    selectIn(
      db,
      'article_candidates',
      COLUMNS,
      'document_id',
      payloads.map((p) => p.document_id),
    ),
  keys: (r) => [`${r.document_id as string}>${r.company_id as string}`],
  label: (p) => `${p.document_id}>${p.company_id}`,
  // Finding an article again says nothing new about it, and a decided one must stay decided.
  stale: () => true,
};

export function articleCandidateWriter(db: ServiceClient): DomainWriter<'article_candidate'> {
  return {
    async upsert(records, ctx) {
      const refs = resolverFor(db, ctx);
      await loadSources(refs, records);
      await refs.loadSlugs(
        'companies',
        records.map((r) => r.company_slug),
      );
      const documents = new Map(
        (
          await selectIn(
            db,
            'documents',
            'id, url_normalized',
            'url_normalized',
            records.map((r) => r.document_url_normalized),
          )
        ).map((d) => [d.url_normalized as string, d.id as string]),
      );
      return writeRecords({
        db,
        kind: 'article_candidate',
        spec: articleCandidateSpec,
        records,
        refs,
        ctx,
        build: ({ document_url_normalized, company_slug }, prov) => {
          const documentId = documents.get(document_url_normalized);
          if (!documentId) return { missing: `document ${document_url_normalized}` };
          const companyId = refs.slug('companies', company_slug);
          if (!companyId) return { missing: `company ${company_slug}` };
          return { document_id: documentId, company_id: companyId, ...prov };
        },
      });
    },
  };
}
