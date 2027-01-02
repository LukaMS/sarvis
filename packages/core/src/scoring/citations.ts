// The citation check (P7.7, RUBRIC §6): every quote must be found, in code, in the stored text of
// the document it names. A citation that fails is dropped before anyone sees the score, a category
// left under the least evidence becomes "not enough evidence", and the rule, not the model, gives
// the rating. Whatever the model answers, nothing here trusts it beyond what the evidence shows.

import { MAX_QUOTE_CHARS, type CategoryAnswer, type CitationAnswer } from './answer.ts';
import { OWN_WORDS_LABELS, PASSAGE_SEPARATOR } from './evidence.ts';
import {
  findingInWindow,
  rateCategory,
  stanceOf,
  type CountedEvidence,
  type SignalCounts,
} from './rule.ts';
import type { CategoryOutcome, EvidenceDocument, Finding, Signal, Stance } from './types.ts';

/** A quote shorter than this, after normalising, proves nothing and is dropped. */
export const MIN_QUOTE_CHARS = 10;

const ZERO_WIDTH = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g;
const SINGLE_QUOTES = /[\u2018\u2019\u201A\u201B\u2032\u2035`\u00B4\u2039\u203A]/g;
const DOUBLE_QUOTES = /[\u201C\u201D\u201E\u201F\u2033\u2036\u00AB\u00BB]/g;
const DASHES = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;
const EDGE = /^(?:["'\s]|\.\.\.)+|(?:["'\s]|\.\.\.)+$/g;

/**
 * Normalises text for the quote match: compatibility forms (NFKC), no zero-width characters or
 * soft hyphens, one kind of single and double quote mark, one kind of dash, lower case, single
 * spaces. Nothing else: a changed word, number or letter still fails.
 */
export function normaliseForQuote(text: string): string {
  return text
    .normalize('NFKC')
    .replace(ZERO_WIDTH, '')
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(DASHES, '-')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** The quote as it is searched for: normalised, without the quote marks or "..." a model adds at its ends. */
export function quoteNeedle(quote: string): string {
  return normaliseForQuote(quote).replace(EDGE, '');
}

/**
 * The quote as it is stored: one that stands only in a passage of Sarvis's own wording gets that
 * passage's label, so it can't read as the publisher's words (RUBRIC §6.2). Cut to the length a
 * citation may have.
 */
export function labelOwnWords(quote: string, documentText: string): string {
  const needle = quoteNeedle(quote);
  const holding = documentText
    .split(PASSAGE_SEPARATOR)
    .filter((p) => normaliseForQuote(p).includes(needle));
  const labels = holding.map((p) => OWN_WORDS_LABELS.find((l) => p.startsWith(l)));
  const label = labels[0];
  if (label === undefined || labels.includes(undefined)) return quote;
  if (needle.startsWith(normaliseForQuote(label))) return quote;
  const labelled = `${label} ${quote}`;
  return labelled.length <= MAX_QUOTE_CHARS
    ? labelled
    : `${labelled.slice(0, MAX_QUOTE_CHARS - 1).trimEnd()}…`;
}

/** Whether a stored quote carries an own-words label: show it without quotation marks (D-201). */
export function isOwnWords(quote: string): boolean {
  const needle = quoteNeedle(quote);
  return OWN_WORDS_LABELS.some((l) => needle.startsWith(normaliseForQuote(l)));
}

export type DropReason =
  /** The citation names a document the prompt never offered. */
  | 'not_offered'
  /** Too short to show anything (MIN_QUOTE_CHARS). */
  | 'quote_too_short'
  /** The quote is in no offered document. */
  | 'quote_not_found'
  /** The quote is in another offered document, not the one it names. */
  | 'quote_in_other_document'
  /** The document is already cited (one citation per document, as `score_citations` keeps). */
  | 'duplicate_document';

export type DroppedCitation = {
  /** 1-based, as the rationale numbers them. */
  index: number;
  document: string;
  quote: string;
  reason: DropReason;
  /** For `quote_in_other_document`: where the quote is. */
  foundIn?: string[];
};

export type FlagCode =
  /** The rule's rating differs from the model's; the rule's is kept (RUBRIC §6.3). */
  | 'rating_overridden'
  /** The code's signal from the tables, or a finding read by hand, replaced the model's (RUBRIC §6.3). */
  | 'signal_overridden'
  /** A company's own document given G or M: a claim, so context (RUBRIC §1). */
  | 'claim_not_counted'
  /** A company's own document given P or a finding: counted as an admission against interest. Check it. */
  | 'admission_against_interest'
  /** A finding outside its 10- or 5-year window, or with no date: context. */
  | 'finding_out_of_window'
  /** A finding with a signal other than P: counted as P. */
  | 'finding_signal_mismatch'
  /** A document whose signal or finding is known counts, and no citation stands for its source. */
  | 'counting_evidence_not_cited'
  /** A citation was dropped, so the rationale's citation numbers may point at nothing. */
  | 'citations_dropped'
  /** A citation named a document the prompt never offered: the answer may be manipulated. */
  | 'unoffered_document_cited';

export type Flag = { code: FlagCode; detail: string; citation?: number };

export type CheckedCitation = {
  /** 1-based index in the model's answer. */
  index: number;
  documentId: string;
  /** As the model gave it, with a label where it is Sarvis's own wording (`labelOwnWords`). */
  quote: string;
  /** The model's signal and finding. */
  modelSignal: Signal;
  modelFinding: Finding;
  /** After the checks: what the rule counts. */
  signal: Signal;
  finding: Finding;
  stance: Stance;
  source: string;
  origin: 'independent' | 'company';
  about: string | null;
  date: string | null;
};

export type CheckedCategory = {
  outcome: CategoryOutcome;
  modelOutcome: CategoryAnswer['rating'];
  rationale: string;
  citations: CheckedCitation[];
  dropped: DroppedCitation[];
  flags: Flag[];
  counts: SignalCounts;
  documents: number;
  confidence: number | null;
};

/**
 * The rationale with its citation numbers pointing into the kept citations, which are stored and
 * shown as [1], [2] and so on in their order. A number whose citation was dropped is taken out.
 */
export function renumberRationale(
  rationale: string,
  kept: readonly Pick<CheckedCitation, 'index'>[],
): string {
  const place = new Map(kept.map((c, i) => [c.index, i + 1]));
  let removed = false;
  const text = rationale.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (_, list: string) => {
    const numbers = list.split(',').flatMap((n) => place.get(Number(n)) ?? []);
    if (numbers.length === 0) removed = true;
    return numbers.length ? `[${numbers.join(', ')}]` : '';
  });
  // Close the gaps a removed number leaves.
  return removed ? text.replace(/ +(?=[.,;:]|$)/g, '').replace(/ {2,}/g, ' ') : text;
}

/** What a citation counts as once the rubric's rules on structure, claims and windows are applied. */
function effective(
  c: CitationAnswer,
  doc: EvidenceDocument,
  index: number,
  scoredOn: string,
  flags: Flag[],
): { signal: Signal; finding: Finding } {
  let signal: Signal = c.signal;
  let finding: Finding = c.finding;

  if (doc.signal != null) {
    // Structured evidence: the table decides; a benchmark row is not a finding.
    if (signal !== doc.signal || finding !== 'none') {
      flags.push({
        code: 'signal_overridden',
        citation: index,
        detail: `Model gave ${signal}${finding !== 'none' ? ` (${finding} finding)` : ''}; the rubric's table gives ${doc.signal}.`,
      });
    }
    return { signal: doc.signal, finding: 'none' };
  }

  if (doc.finding != null) {
    if (signal !== 'P' || finding !== doc.finding) {
      flags.push({
        code: 'signal_overridden',
        citation: index,
        detail: `Model gave ${signal} (finding: ${finding}); read by hand as a ${doc.finding} finding.`,
      });
    }
    signal = 'P';
    finding = doc.finding;
  }

  if (finding !== 'none' && signal !== 'P') {
    flags.push({
      code: 'finding_signal_mismatch',
      citation: index,
      detail: `A ${finding} finding marked ${signal}; counted as P.`,
    });
    signal = 'P';
  }

  if (finding !== 'none' && !findingInWindow(finding, doc.date, scoredOn)) {
    flags.push({
      code: 'finding_out_of_window',
      citation: index,
      detail: doc.date
        ? `A ${finding} finding dated ${doc.date} is outside its window on ${scoredOn}; context.`
        : `A ${finding} finding in an undated document; context.`,
    });
    return { signal: 'C', finding: 'none' };
  }

  if (doc.origin === 'company') {
    if (signal === 'G' || signal === 'M') {
      flags.push({
        code: 'claim_not_counted',
        citation: index,
        detail: `The company's own document given ${signal}; a claim, so context.`,
      });
      return { signal: 'C', finding: 'none' };
    }
    if (signal === 'P') {
      flags.push({
        code: 'admission_against_interest',
        citation: index,
        detail:
          "The company's own document counted against it as an admission; check the quote says so.",
      });
    }
  }
  return { signal, finding };
}

/**
 * Checks one category's answer against the evidence that was offered, and applies the rule.
 * `scoredOn` is the scoring date (`YYYY-MM-DD`): the windows and the recency are measured from it.
 */
export function checkCategoryAnswer(
  answer: CategoryAnswer,
  evidence: readonly EvidenceDocument[],
  scoredOn: string,
): CheckedCategory {
  const offered = new Map(evidence.map((d) => [d.id, d]));
  const texts = evidence.map((d) => ({ id: d.id, text: normaliseForQuote(d.text) }));
  const citations: CheckedCitation[] = [];
  const dropped: DroppedCitation[] = [];
  const flags: Flag[] = [];

  answer.citations.forEach((c, i) => {
    const index = i + 1;
    const id = c.document.trim();
    const drop = (reason: DropReason, foundIn?: string[]) =>
      dropped.push({
        index,
        document: c.document,
        quote: c.quote,
        reason,
        ...(foundIn ? { foundIn } : {}),
      });

    const doc = offered.get(id);
    if (!doc) {
      flags.push({
        code: 'unoffered_document_cited',
        citation: index,
        detail: `Cited "${c.document.slice(0, 100)}", which was not offered.`,
      });
      return drop('not_offered');
    }
    const needle = quoteNeedle(c.quote);
    if (needle.length < MIN_QUOTE_CHARS) return drop('quote_too_short');
    if (!texts.find((t) => t.id === id)!.text.includes(needle)) {
      const elsewhere = texts
        .filter((t) => t.id !== id && t.text.includes(needle))
        .map((t) => t.id);
      return elsewhere.length
        ? drop('quote_in_other_document', elsewhere)
        : drop('quote_not_found');
    }
    if (citations.some((k) => k.documentId === id)) return drop('duplicate_document');

    const { signal, finding } = effective(c, doc, index, scoredOn, flags);
    citations.push({
      index,
      documentId: id,
      quote: labelOwnWords(c.quote, doc.text),
      modelSignal: c.signal,
      modelFinding: c.finding,
      signal,
      finding,
      stance: stanceOf(signal, finding),
      source: doc.source,
      origin: doc.origin,
      about: doc.about ?? null,
      date: doc.date,
    });
  });

  if (dropped.length) {
    flags.push({
      code: 'citations_dropped',
      detail: `${dropped.length} of ${answer.citations.length} citation(s) dropped: ${dropped.map((d) => `[${d.index}] ${d.reason}`).join(', ')}.`,
    });
  }

  const counted: CountedEvidence[] = citations.map((c) => ({
    documentId: c.documentId,
    source: c.source,
    origin: c.origin,
    about: c.about,
    date: c.date,
    signal: c.signal,
    finding: c.finding,
  }));
  const ruling = rateCategory(counted, scoredOn);

  // What code knows to count but the answer left out: the rating would be another with it cited.
  const cited = new Set(citations.filter((c) => c.signal !== 'C').map((c) => c.source));
  const left = evidence.filter(
    (d) =>
      !cited.has(d.source) &&
      (d.finding != null
        ? findingInWindow(d.finding, d.date, scoredOn)
        : d.signal != null && d.signal !== 'C'),
  );
  if (left.length) {
    flags.push({
      code: 'counting_evidence_not_cited',
      detail: `Counts but isn't cited, so the rating leaves it out: ${left.map((d) => `${d.title.slice(0, 100)} (${d.finding ? `${d.finding} finding` : d.signal})`).join('; ')}.`,
    });
  }

  if (ruling.outcome !== answer.rating) {
    flags.push({
      code: 'rating_overridden',
      detail: `Model rated ${answer.rating}; the rule on the kept citations gives ${ruling.outcome} (g ${ruling.counts.g}, m ${ruling.counts.m}, p ${ruling.counts.p}, serious ${ruling.counts.serious}, ${ruling.documents} document(s)).`,
    });
  }

  return {
    outcome: ruling.outcome,
    modelOutcome: answer.rating,
    rationale: answer.rationale,
    citations,
    dropped,
    flags,
    counts: ruling.counts,
    documents: ruling.documents,
    confidence: ruling.confidence,
  };
}
