// Which sentences of a Supply Chains Act report the scorer reads (P7.40). A report runs to 60,000 characters
// and mostly describes the company; the Act asks every one for the same few things, so each topic below
// takes the report's most concrete sentence: what was found, what was done about it, where the risks are,
// how it checks. One passage is one sentence, copied word for word.
import type { RatedCategory } from '@sarvis/core';

import { paragraphsOf, sentencesOf } from '../pdf.ts';
import { PASSAGE_TARGET_CHARS } from '../text.ts';

const FORCED =
  /\b(?:(?:forced|child|involuntary|underage)(?: (?:and|or|and\/or) (?:forced|child))?[ -]labou?r|modern slavery|travail (?:forcé|des enfants))\b/i;
const RIGHTS =
  /\b(?:human rights|indigenous|land rights|droits (?:de la personne|humains|de l’homme))\b/i;
/** What the Act asks about and nearly every report answers with "none": income lost through the measures. */
const LOST_INCOME = /\b(?:loss of income|lost income|income loss|perte de revenus?)\b/i;
const REMEDY = /\b(?:remediat\w+|corrective|réparation|correcti\w+|remédi\w+)\b/i;

type Test = (sentence: string) => boolean;
/** Every one of `words` in the sentence. */
const all =
  (...words: RegExp[]): Test =>
  (s) =>
    words.every((w) => w.test(s));
const allButIncome =
  (...words: RegExp[]): Test =>
  (s) =>
    !LOST_INCOME.test(s) && all(...words)(s);

/** In the order they are chosen. A topic's later tests are for a report where no sentence passes the first. */
const TOPICS: Readonly<Partial<Record<RatedCategory, readonly (readonly Test[])[]>>> = {
  labour: [
    // What was found, or that nothing was.
    [
      allButIncome(
        FORCED,
        /\b(?:(?:cases?|instances?|incidents?|occurrences?) (?:of|where|were|was)|(?:not|never) (?:\w+ )?(?:aware|identif\w+|find|found|detect\w+|discover\w+)|(?:were|was) (?:identified|detected|found)|(?:cas|aucune? \w+) d[e’'])/i,
        /\b(?:identif(?:y|ied)|find|found|detected|aware|discovered|reported|confirmed|décelé\w*|constaté\w*)\b/i,
      ),
    ],
    [allButIncome(REMEDY, FORCED), allButIncome(REMEDY)],
    [
      all(
        FORCED,
        /\b(?:risks?|risques?)\b/i,
        /\b(?:commodit\w+|countr\w+|cocoa|coffee|palm|sugar|seafood|agricultur\w+|regions?|tiers?|sectors?|pays|matières?|fournisseurs?)\b/i,
      ),
    ],
    [
      all(
        /\b(?:audit\w*|assessments?|questionnaires?|SMETA|Sedex|EcoVadis|évaluations?)\b/i,
        /\b(?:suppliers?|vendors?|facilit\w+|fournisseurs?)\b/i,
      ),
    ],
    [all(FORCED, /\b(?:train(?:ed|ing)|formations?)\b/i)],
  ],
  human_rights: [
    [
      all(
        RIGHTS,
        /\b(?:impacts?|violations?|grievances?|remed\w+|salient|incidences?|plaintes?)\b/i,
      ),
    ],
    [
      all(
        RIGHTS,
        /\b(?:due diligence|assess\w+|risks?|diligence raisonnable|évalu\w+|risques?)\b/i,
      ),
    ],
    [
      all(
        RIGHTS,
        /\b(?:polic\w+|statements?|commit\w+|principles|politiques?|engage\w+|principes)\b/i,
      ),
    ],
  ],
};

/** The rule a company sets itself: read only when a short report says nothing of the above. */
const LAST_RESORT: Readonly<Partial<Record<RatedCategory, readonly Test[]>>> = {
  labour: [
    allButIncome(
      FORCED,
      /\b(?:tolera\w+|prohibit\w*|oppose\w*|prevent|polic\w+|interdi\w+|politiques?)\b/i,
    ),
  ],
};

/** About the report or the law itself, or pointing elsewhere: not about what the company does. */
const FORMAL =
  /\b(?:attest\w*|authority to bind|governing body|section \d|subsection|reporting (?:entity|entities|period|obligations?|requirements?)|pursuant to|(?:this|the|joint) (?:summary )?(?:report|statement) (?:is|has been|was|covers|constitutes|sets out|describes|outlines|summari[sz]es|will)|docusign|refers? to|(?:is|are) designed to identify|any measures taken|the training provided|it (?:sets out|outlines)|paragraphe|présent rapport|(?:more|additional) (?:information|details)|please (?:refer|see)|see (?:page|section|due)|can be found|p(?:age)?\.? ?\d+)\b/i;

/** A whole sentence of prose: not a heading, a table's row or a piece cut off by a page. */
export function isProse(s: string): boolean {
  return (
    s.length >= 50 &&
    s.length <= 500 &&
    /^["“]?\p{Lu}/u.test(s) &&
    // Ends as a sentence does, a footnote's number after it included; not with a list's next "a." or "4.".
    /[\p{L}\d%)][.!?]["”’)]?\d{0,2}$/u.test(s) &&
    !/ (?:\d{1,2}|\p{L}|[ivx]+)\.$/u.test(s) &&
    // Contents pages, links, and letters a font's ligatures were mapped to ("gesƟon").
    !/\.{4}|…{2}|https?:|www\.|[ƟƩƞ]/.test(s) &&
    (s.match(/\p{Ll}/gu)?.length ?? 0) > 0.6 * s.length &&
    !FORMAL.test(s)
  );
}

/** A number is a fact that can be held against the company; a plan or a hope isn't. */
function weight(s: string): number {
  let n = 0;
  if (/\d/.test(s.replace(/\b(?:19|20)\d\d\b/g, ''))) n += 2;
  if (/\b(?:19|20)\d\d\b/.test(s)) n += 1;
  if (
    /\b(?:will|may|might|could|would|intends?|aims?|plans?|expects?|strives?|believes?)\b/i.test(s)
  )
    n -= 2;
  if (/^(?:if|where|when|should|in (?:the event|cases?|situations?|instances?))\b/i.test(s)) n -= 3;
  if (/\p{Ll}- \p{Ll}/u.test(s)) n -= 1;
  return n;
}

/** The passages of one category, in the report's order, about 1,000 characters together. */
export function passagesFor(category: RatedCategory, pages: readonly string[]): string[] {
  const sentences = [...new Set(pages.flatMap(paragraphsOf).flatMap(sentencesOf).filter(isProse))];
  const weighed = sentences.map((s, i) => ({ s, i, w: weight(s) }));
  const taken = new Map<number, string>();
  let chars = 0;
  const take = (topic: readonly Test[]): void => {
    const fits = weighed.filter(
      ({ s, i }) => !taken.has(i) && chars + s.length <= PASSAGE_TARGET_CHARS,
    );
    const best = topic
      .map((test) => fits.filter(({ s }) => test(s)).sort((a, b) => b.w - a.w || a.i - b.i)[0])
      .find((found) => found !== undefined);
    if (!best) return;
    taken.set(best.i, best.s);
    chars += best.s.length;
  };
  for (const topic of TOPICS[category] ?? []) take(topic);
  if (taken.size === 0) take(LAST_RESORT[category] ?? []);
  return [...taken].sort(([a], [b]) => a - b).map(([, s]) => s);
}
