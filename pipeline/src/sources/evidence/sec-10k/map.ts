// Legal proceedings in a 10-K (SOURCES.md S58, P7.17): the pure parts. Item 3 often only points to a note
// to the financial statements ("See Note 16"), so that note is read too. Paragraphs that name a legal
// matter in a rubric category become its passages. What they are (a finding, an allegation) is the
// model's to say: no row carries a signal.
import type { RatedCategory, RecordInputOf } from '@sarvis/core';

import { SchemaValidationError } from '../../../errors.ts';
import type { Filing } from '../../sec-edgar/map.ts';
import { filingDocument } from '../sec.ts';
import {
  PASSAGE_TARGET_CHARS,
  assertVerbatim,
  leadingSentences,
  textBlocks,
  textOfHtml,
} from '../text.ts';

export const SEC_10K_KEY = 'sec-10k';
export const SEC_10K_JOB = 'sec-legal-proceedings';
export const SEC_10K_VERSION = '1.0.0';
export const SEC_10K_METHOD_VERSION = `${SEC_10K_KEY}@${SEC_10K_VERSION}`;
export const ENVELOPE_FORMAT = 'sarvis-sec-10k/1';
/** A row's passages together. Twice D-186's target: one matter often takes a long paragraph. */
export const MAX_ROW_CHARS = 2 * PASSAGE_TARGET_CHARS;
const MAX_PASSAGES = 5;

const charsOf = (blocks: readonly string[]): number => blocks.reduce((n, b) => n + b.length, 0);

/** The longest run of blocks from a `start` to the next `end`: a table of contents has a short one. */
function longestSection(
  blocks: readonly string[],
  start: (b: string) => boolean,
  end: (b: string) => boolean,
): string[] {
  let best: string[] = [];
  blocks.forEach((b, i) => {
    if (!start(b)) return;
    const to = blocks.findIndex((x, j) => j > i && end(x));
    const section = to < 0 ? [] : blocks.slice(i, to);
    if (charsOf(section) > charsOf(best)) best = section;
  });
  return best;
}

const isHeading = (b: string): boolean => b.length < 120;

/** Item 3 and the notes it names, as paragraphs. Throws when the filing has no Item 3. */
export function legalSections(html: string): { paragraphs: string[]; notes: number[] } {
  const blocks = textBlocks(html);
  const item3 = longestSection(
    blocks,
    (b) => /^item\s*3\s*[.:—–-]?\s*(legal\s+proceedings|$)/i.test(b),
    (b) => /^item\s*4\b/i.test(b),
  );
  if (item3.length === 0) throw new SchemaValidationError('The 10-K has no Item 3.');
  const named = [...item3.join(' ').matchAll(/\bNotes?\s+(\d+)/g)].map((m) => Number(m[1]));
  const notes = [...new Set(named)].slice(0, 2);
  const paragraphs = [...item3];
  for (const n of notes) {
    const own = new RegExp(`^(note\\s*)?${n}\\s*[.:—–-]\\s*.*(conting|commit|legal|litig)`, 'i');
    const next = new RegExp(`^(note\\s*)?${n + 1}\\s*[.:—–-]\\s*\\p{L}`, 'iu');
    const note = longestSection(
      blocks,
      (b) => isHeading(b) && own.test(b),
      (b) => isHeading(b) && next.test(b),
    );
    if (note.length === 0) throw new SchemaValidationError(`Item 3 names Note ${n}: not found.`);
    paragraphs.push(...note);
  }
  return { paragraphs, notes };
}

/** Words that put a legal matter in a category. Narrower than catalog.ts's: this text is all legal. */
const CATEGORY_WORDS: readonly [RatedCategory, RegExp][] = [
  [
    'environment',
    /\b(environmental\w*|pollut\w*|plastics?|emissions?|clean (?:air|water) act|hazardous (?:substances?|waste)|superfund|CERCLA|groundwater|contaminat\w+|deforest\w*|climate)\b/i,
  ],
  [
    'animal_welfare',
    /\b(animal (?:welfare|cruelty|rights)|cage-free|humane\w*|slaughter\w*|livestock)\b/i,
  ],
  [
    'labour',
    /\b(wages?|wage[- ]and[- ]hour|overtime|equal (?:value|pay)|employment (?:tribunal|practices|law|discrimination)|EEOC|labou?r (?:relations|laws?|code|board|practices|agreements?|organi[sz]ing)|(?:labou?r|trade) unions?|unioni[sz]\w+|independent contractors?|misclassif\w+|driver classification|child labou?r|forced labou?r|working conditions|OSHA|no-(?:poach\w*|hir(?:e|ing)|solicitation))\b/i,
  ],
  [
    'human_rights',
    /\b(human rights|forced labou?r|child labou?r|slavery|traffick\w+|indigenous|land rights)\b/i,
  ],
  [
    'politics_tax',
    /\b(antitrust|Sherman Act|competition (?:law|act|commission|bureau|authority|council)|anti-?competitive|price[- ]fix\w*|fix(?:ed|ing)? prices|cartel|collu\w+|conspir\w+|monopol\w+|tax court|internal revenue|IRS|transfer pricing|tax (?:assessments?|deficienc\w+|disputes?|authorit\w+|claims?|matters?|positions?)|brib\w+|corrupt\w*|lobby\w*|campaign contributions?)\b/i,
  ],
];

/** The paragraph is about a legal matter, not a purchase commitment or a guarantee. */
const LEGAL =
  /\b(lawsuits?|litigation|complaints?|courts?|tribunal|plaintiffs?|settle\w*|penalt\w+|fine[sd]?|judgments?|violat\w+|investigat\w+|consent (?:order|decree)|alleg\w+|notice of|administrative (?:process|proceeding)|statement of objections)\b/i;

/** It says how a matter ended, or what it cost: what RUBRIC §1 calls a finding is among these. */
const OUTCOME =
  /\b(settlements?|settled|agreed to pay|penalt(?:y|ies) (?:of|totall?ing)|fined|fines? of|judgment (?:of|against|in favou?r)|verdict|convict\w+|pleaded|pled|consent (?:order|decree)|stipulated order|entered a decision|ordered (?:the company|us) to|damages of)\b/i;

/** The passages of one category, in the filing's order; matters with an outcome are chosen first. */
export function passagesFor(category: RatedCategory, paragraphs: readonly string[]): string[] {
  const words = CATEGORY_WORDS.find(([c]) => c === category)?.[1] as RegExp;
  let listed = false;
  const about = [...new Set(paragraphs)].flatMap((text, i) => {
    // The words must stand in what is quoted, not only further down a long paragraph.
    const passage = leadingSentences(text);
    // The points of a list belong to the line that introduces it, which may alone name the subject. A
    // page break can cut a point in two, so a block that starts mid-sentence is still the list.
    const point = /^[•·▪(\p{Ll}]/u.test(text);
    listed = point ? listed : words.test(passage) && /\bfollowing\b/i.test(passage);
    return (words.test(passage) || (point && listed)) && LEGAL.test(passage) && !isHeading(passage)
      ? [{ i, passage, rank: OUTCOME.test(passage) ? 0 : 1 }]
      : [];
  });
  const taken: typeof about = [];
  for (const p of about.sort((a, b) => a.rank - b.rank || a.i - b.i)) {
    if (taken.length === MAX_PASSAGES) break;
    if (charsOf([...taken.map((t) => t.passage), p.passage]) <= MAX_ROW_CHARS) taken.push(p);
  }
  return taken.sort((a, b) => a.i - b.i).map((t) => t.passage);
}

export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  company: { slug: string };
  matchedOn: string;
  filing: Filing;
  page: { url: string; html: string };
}

export const isEnvelope = (body: string): boolean =>
  body.startsWith(`{"format":"${ENVELOPE_FORMAT}"`);

export interface LegalRecords {
  documents: RecordInputOf<'document'>[];
  evidence: RecordInputOf<'company_evidence'>[];
  notes: number[];
}

/** The 10-K as a document with one row per category its legal matters touch; nothing without any. */
export function recordsOf(env: Envelope, fetchedAt: string): LegalRecords {
  const { filing, page } = env;
  const { paragraphs, notes } = legalSections(page.html);
  const prov = {
    source_key: SEC_10K_KEY,
    source_url: page.url,
    fetched_at: fetchedAt,
    method: 'api' as const,
    method_version: SEC_10K_METHOD_VERSION,
  };
  const evidence: LegalRecords['evidence'] = CATEGORY_WORDS.flatMap(([category]) => {
    const passages = passagesFor(category, paragraphs);
    if (passages.length === 0) return [];
    return [
      {
        document_url_normalized: page.url,
        company_slug: env.company.slug,
        category,
        // The company's own account. An admission in it is a finding, which the model marks (RUBRIC §1).
        origin: 'company' as const,
        counted_as: `company:${env.company.slug}`,
        signal: null,
        passages,
        matched_on: env.matchedOn,
        ...prov,
      },
    ];
  });
  if (evidence.length === 0) return { documents: [], evidence, notes };
  assertVerbatim(
    textOfHtml(page.html),
    evidence.flatMap((e) => e.passages),
  );
  const period = filing.reportDate ? ` for ${filing.reportDate}` : '';
  return {
    documents: [
      filingDocument({
        url: page.url,
        title: `${filing.filerName || env.company.slug} ${filing.form}${period}`,
        accession: filing.accession,
        filedOn: filing.filedOn,
        prov,
      }),
    ],
    evidence,
    notes,
  };
}
