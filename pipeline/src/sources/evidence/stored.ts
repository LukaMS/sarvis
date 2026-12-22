// What the catalog already holds of a source's evidence, so a source stores a response again only when
// the evidence in it changed (DATA_MODEL §5). Without this every run would store the same pages.
import { type RecordInputOf, canonicalJson } from '@sarvis/core';

import type { ServiceClient } from '../../db/client.ts';
import { selectIn } from '../../db/query.ts';

/** Company, category and document → the content of the evidence, as one comparable string. */
export type StoredEvidence = ReadonlyMap<string, string>;

const at = (t: unknown): number | null => (typeof t === 'string' ? Date.parse(t) : null);

const keyOf = (company: string, category: string, url: string) => `${company}:${category}>${url}`;

/** The evidence `sourceKey` already gave these companies. */
export async function loadStoredEvidence(
  db: ServiceClient,
  sourceKey: string,
  companies: readonly { id: string; slug: string }[],
): Promise<StoredEvidence> {
  const slugs = new Map(companies.map((c) => [c.id, c.slug]));
  const [source] = await selectIn(db, 'sources', 'id, key', 'key', [sourceKey]);
  const rows = await selectIn(
    db,
    'company_evidence',
    'id, company_id, document_id, category, origin, counted_as, signal, finding, passages, matched_on, method_version',
    'company_id',
    [...slugs.keys()],
    (q) => q.eq('source_id', source?.id),
  );
  const docs = new Map(
    (
      await selectIn(
        db,
        'documents',
        'id, url_normalized, title, published_at',
        'id',
        rows.map((r) => r.document_id),
      )
    ).map((d) => [d.id as string, d]),
  );
  const out = new Map<string, string>();
  for (const r of rows) {
    const d = docs.get(r.document_id as string);
    if (!d) continue;
    const slug = slugs.get(r.company_id as string) as string;
    out.set(
      keyOf(slug, r.category as string, d.url_normalized as string),
      canonicalJson([
        d.title,
        at(d.published_at),
        r.origin,
        r.counted_as,
        r.signal,
        r.finding,
        r.passages,
        r.matched_on,
        r.method_version,
      ]),
    );
  }
  return out;
}

/** Whether every record is stored already with the same content, so the response need not be kept. */
export function isStored(
  stored: StoredEvidence,
  documents: readonly RecordInputOf<'document'>[],
  evidence: readonly RecordInputOf<'company_evidence'>[],
): boolean {
  const docs = new Map(documents.map((d) => [d.url_normalized, d]));
  return evidence.every((e) => {
    const d = docs.get(e.document_url_normalized);
    const content = canonicalJson([
      d?.title ?? null,
      at(d?.published_at),
      e.origin,
      e.counted_as,
      e.signal ?? null,
      e.finding ?? null,
      e.passages,
      e.matched_on,
      e.method_version,
    ]);
    return stored.get(keyOf(e.company_slug, e.category, e.document_url_normalized)) === content;
  });
}

/**
 * Stored rows of the source that this reading no longer gives (`company:category>url`): a company that
 * left a register keeps its old evidence, so the run names it for a person to look at.
 */
export function goneFrom(
  stored: StoredEvidence,
  evidence: readonly RecordInputOf<'company_evidence'>[],
): string[] {
  const now = new Set(
    evidence.map((e) => keyOf(e.company_slug, e.category, e.document_url_normalized)),
  );
  return [...stored.keys()].filter((k) => !now.has(k));
}
