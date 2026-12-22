// Which stored documents one category's call is offered (P7.18), and whether a call can give a
// rating at all. Pure: the pipeline loads the evidence, and hashes what this returns.

import type { EvidenceDocument, Signal } from './types.ts';
import { MAX_CITATIONS } from './answer.ts';
import { compareRecords } from './rule.ts';

/** Between two passages of one document: no passage holds it, so no quote can span two (D-186). */
export const PASSAGE_SEPARATOR = '\n[…]\n';

/** How our own summary of a regulator's release starts (D-173 allows the summary, not the text). */
export const SUMMARY_LABEL = "Sarvis's summary of the release:";
/** How a fact an admin entered starts: nothing of its page is stored (D-190). */
export const BY_HAND_LABEL = 'Entered by hand from the cited page:';
/** The passages that are Sarvis's wording, not the document's (RUBRIC §8). */
export const OWN_WORDS_LABELS: readonly string[] = [SUMMARY_LABEL, BY_HAND_LABEL];

/** Evidence text per call, about 8,000 tokens at 3 characters each. */
export const MAX_EVIDENCE_CHARS = 24_000;

/** Whether code already knows the document can't count (context); one without a signal still may. */
const mayCount = (d: EvidenceDocument): boolean => d.signal !== 'C';

/**
 * The documents with one table signal per source: where a source has several, the record that stands
 * for it keeps its signal and the others become context. Settled before the model is asked, so what
 * it chooses to cite can't put a subsidiary's record in the place of the company's own.
 */
export function settleSources(documents: readonly EvidenceDocument[]): EvidenceDocument[] {
  type Scored = EvidenceDocument & { signal: Signal };
  const scored = documents.filter((d): d is Scored => d.signal != null && d.signal !== 'C');
  const standing = new Map<string, Scored>();
  for (const d of scored) {
    const seen = standing.get(d.source);
    const order = seen ? compareRecords(d, seen) || (d.id < seen.id ? -1 : 1) : -1;
    if (order < 0) standing.set(d.source, d);
  }
  return documents.map((d) =>
    d.signal != null && d.signal !== 'C' && standing.get(d.source) !== d
      ? { ...d, signal: 'C' }
      : d,
  );
}

/**
 * The documents to offer, each source settled, best first: independent before the company's own, then those that may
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
  const sorted = settleSources(documents).sort((a, b) => {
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
