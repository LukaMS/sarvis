// Company evidence (P7.16, D-186): keyed on (document, company, category). An unchanged row isn't
// written, so its `raw_object_id` keeps naming the stored response its passages were copied from.
import type { TablesInsert } from '@sarvis/core';

import type { ServiceClient } from '../client.ts';
import type { KeyedSpec } from '../keyed.ts';
import { selectIn } from '../query.ts';
import { type DomainWriter, loadSources, resolverFor, writeRecords } from './common.ts';

export type EvidencePayload = TablesInsert<'company_evidence'>;

export const EVIDENCE_COLUMNS =
  'id, document_id, company_id, category, origin, counted_as, signal, finding, passages, matched_on, ' +
  'source_id, source_url, method, method_version, raw_object_id';

const keyOf = (r: { document_id?: unknown; company_id?: unknown; category?: unknown }): string =>
  `${r.document_id as string}:${r.company_id as string}:${r.category as string}`;

export const evidenceSpec: KeyedSpec<EvidencePayload> = {
  table: 'company_evidence',
  columns: EVIDENCE_COLUMNS,
  load: (db, payloads) =>
    selectIn(
      db,
      'company_evidence',
      EVIDENCE_COLUMNS,
      'company_id',
      payloads.map((p) => p.company_id),
    ),
  keys: (r) => [keyOf(r)],
  label: keyOf,
  keep: ['document_id', 'company_id', 'category'],
};

export function companyEvidenceWriter(db: ServiceClient): DomainWriter<'company_evidence'> {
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
        kind: 'company_evidence',
        spec: evidenceSpec,
        records,
        refs,
        ctx,
        build: (r, prov) => {
          const companyId = refs.slug('companies', r.company_slug);
          if (!companyId) return { missing: `company ${r.company_slug}` };
          const documentId = documents.get(r.document_url_normalized);
          if (!documentId) return { missing: `document ${r.document_url_normalized}` };
          return {
            document_id: documentId,
            company_id: companyId,
            category: r.category,
            origin: r.origin,
            counted_as: r.counted_as,
            signal: r.signal ?? null,
            finding: r.finding ?? null,
            passages: r.passages,
            matched_on: r.matched_on,
            ...prov,
          };
        },
      });
    },
  };
}
