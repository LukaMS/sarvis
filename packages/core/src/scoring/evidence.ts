// Which stored documents one category's call is offered (P7.18), and whether a call can give a
// rating at all. Pure: the pipeline loads the evidence, and hashes what this returns.

import type { EvidenceDocument } from './types.ts';
import { MAX_CITATIONS } from './answer.ts';

/** Between two passages of one document: no passage holds it, so no quote can span two (D-186). */
export const PASSAGE_SEPARATOR = '\n[…]\n';

/** Evidence text per call, about 8,000 tokens at 3 characters each. */
export const MAX_EVIDENCE_CHARS = 24_000;

/** Whether code already knows the document can't count (context); one without a signal still may. */
const mayCount = (d: EvidenceDocument): boolean => d.signal !== 'C';

/**
 * The documents to offer, best first: independent before the company's own, then those that may
 * count before context, the newest, the rated company's own before a subsidiary's, and the id. At
 * most one citation's worth of documents and `maxChars` of text; one that doesn't fit is passed over.
 */
export function selectEvidence(
  documents: readonly EvidenceDocument[],
  maxChars = MAX_EVIDENCE_CHARS,
): EvidenceDocument[] {
  const rank = (d: EvidenceDocument) => [
    d.origin === 'independent' ? 0 : 1,
    mayCount(d) ? 0 : 1,
    d.date === null ? 0 : -Number(d.date.replaceAll('-', '')),
    d.about ? 1 : 0,
  ];
  const sorted = [...documents].sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    const i = x.findIndex((v, k) => v !== y[k]);
    return i >= 0 ? x[i]! - y[i]! : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const out: EvidenceDocument[] = [];
  let chars = 0;
  for (const d of sorted) {
    if (out.length === MAX_CITATIONS) break;
    if (chars + d.text.length > maxChars) continue;
    out.push(d);
    chars += d.text.length;
  }
  return out;
}

/**
 * Whether these documents could meet the least evidence (RUBRIC §2): two of them, and one that may
 * give a signal. When they can't, the answer is "not enough evidence" whatever a model says.
 */
export function canBeRated(documents: readonly EvidenceDocument[]): boolean {
  return new Set(documents.map((d) => d.id)).size >= 2 && documents.some(mayCount);
}
