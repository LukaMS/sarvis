// What GDELT is asked for per company (P7.23): the company's name and the aliases that are distinctive.
// GDELT matches a quoted phrase anywhere in an article, so a name that is also a common word, a place or
// a surname brings back other people's news. Such a name is searched in its legal form ("Metro Inc"),
// else beside words from its trade, else not at all. Pure; the source counts what is left out.

export interface CompanyNames {
  name: string;
  legalName: string | null;
  aliases: readonly string[];
}

export interface CompanyTerms {
  /** Phrases, any of which finds the company. Empty: the company is skipped. */
  terms: string[];
  /** Any of these must be in the article too. Only set for a common name with no better form. */
  context: string[];
  /** Aliases not searched, with why. */
  dropped: { alias: string; why: 'too_short' | 'other_name' | 'common_word' }[];
}

/**
 * Names that mean something else on their own, in searchKey form, with the words that tell the company
 * apart when it has no longer form to search. An empty list: no words would, so it is skipped.
 */
const COMMON_NAMES: Readonly<Record<string, readonly string[]>> = {
  amazon: [],
  bimbo: ['bakery', 'bread'],
  campbell: ['soup'],
  campbells: ['soup'],
  dare: ['cookies', 'crackers'],
  'del monte': ['canned', 'fruit'],
  empire: ['sobeys'],
  ferrero: ['chocolate', 'nutella'],
  hershey: ['chocolate', 'candy'],
  hersheys: ['chocolate', 'candy'],
  kellogg: ['cereal', 'snacks'],
  kelloggs: ['cereal', 'snacks'],
  mars: ['candy', 'chocolate', 'petcare'],
  mccormick: ['spices', 'seasoning'],
  metro: ['grocer', 'supermarket'],
  'old dutch': ['chips', 'snacks'],
  // The family owns a football club, whose stadium carries the name.
  saputo: ['dairy', 'cheese', 'milk'],
  weston: ['loblaw'],
};

/** A trailing legal form. "Company" and "Group" stay: they are what makes "Empire Company" a name. */
const LEGAL_FORM =
  /[\s,]+(?:inc|incorporated|ltd|limited|limitee|limitée|ltee|ltée|corp|corporation|llc|plc|ag|s\.?a\.?|s\.?p\.?a|n\.?v)\.?$/i;
/** The legal forms the press writes ("Metro Inc"), so a common name with one can be searched as it is. */
const PRESS_FORM = /[\s,](?:inc|incorporated|ltd|limited|corporation)\.?$/i;
/** GDELT refuses very short phrases, and "KO", "LU" or "COST" would find anything. */
const MIN_LETTERS = 5;

const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Lower case, no accents or apostrophes, other punctuation as spaces: how two names are compared. */
export const searchKey = (s: string): string =>
  fold(s)
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The phrase as it is sent: no brackets, quotes, leading "The" or trailing full stop. */
const phraseOf = (raw: string): string =>
  raw
    .replace(/\([^)]*\)/g, ' ')
    .replace(/["“”]/g, ' ')
    .replace(/’/g, "'")
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the\s+/i, '')
    .replace(/\.$/, '');

const withoutLegalForm = (s: string): string => {
  const out = s.replace(LEGAL_FORM, '').trim();
  return out === '' ? s : out;
};

const isCommon = (s: string): boolean => Object.hasOwn(COMMON_NAMES, searchKey(s));

/** Whether an article holding `long` always holds `short` too. */
const contains = (long: string, short: string): boolean =>
  ` ${searchKey(long)} `.includes(` ${searchKey(short)} `);

/** Words that open many names and so don't tie an alias to the company. */
const OPENERS = new Set(['the', 'groupe', 'group', 'grupo', 'les', 'aliments', 'industries']);
/** The words that tie an alias to the company; "Kellogg" and "Kellogg's" count as one. */
const ownWords = (s: string): string[] =>
  searchKey(s)
    .split(' ')
    .filter((w) => w.length > 2 && !OPENERS.has(w))
    .map((w) => w.replace(/s$/, ''));

export function termsFor(company: CompanyNames): CompanyTerms {
  const dropped: CompanyTerms['dropped'] = [];
  const first = ownWords(withoutLegalForm(phraseOf(company.name)))[0];
  /** By searchKey, spelled as first met: the name comes before the register's capitals. */
  const found = new Map<string, string>();
  const add = (phrase: string) => {
    if (!found.has(searchKey(phrase))) found.set(searchKey(phrase), phrase);
  };
  const common = new Map<string, string>();

  for (const raw of [company.name, company.legalName, ...company.aliases]) {
    if (!raw) continue;
    const phrase = phraseOf(raw);
    // An alias that shares no first word is a brand, a former name or a predecessor ("Christie",
    // "National Dairy Products"): its news isn't this company's.
    if (
      raw !== company.name &&
      raw !== company.legalName &&
      !ownWords(phrase).includes(first ?? '')
    )
      dropped.push({ alias: raw, why: 'other_name' });
    else if (!isCommon(phrase) && searchKey(phrase).replace(/ /g, '').length < MIN_LETTERS)
      dropped.push({ alias: raw, why: 'too_short' });
    else {
      const short = withoutLegalForm(phrase);
      if (!isCommon(short)) add(short);
      // "Metro Inc" is as good as a name of its own; a bare "Metro" is not.
      else if (PRESS_FORM.test(phrase)) add(phrase);
      else {
        if (!common.has(searchKey(short))) common.set(searchKey(short), short);
        dropped.push({ alias: raw, why: 'common_word' });
      }
    }
  }

  const phrases = [...found.values()];
  const terms = phrases.filter((t) => !phrases.some((o) => o !== t && contains(t, o)));
  if (terms.length > 0) return { terms, context: [], dropped };
  for (const [key, phrase] of common) {
    const context = COMMON_NAMES[key] ?? [];
    if (context.length > 0) return { terms: [phrase], context: [...context], dropped };
  }
  return { terms: [], context: [], dropped };
}

/** What a headline may leave off a name: "Empire" for Empire Company, "Hershey" for The Hershey Company. */
const HEADLINE_FORM =
  /\s+(?:company|co|group|international|foods?|brands|financial|market|cooperative|stores|wholesale)$/i;

/**
 * The names a headline can call the company by, in searchKey form. Common names count here: the query has
 * already found the company in the article, and the headline only has to be about it.
 */
export function headlineNames(company: CompanyNames): string[] {
  const { terms, dropped } = termsFor(company);
  const short = (s: string) => withoutLegalForm(phraseOf(s)).replace(HEADLINE_FORM, '');
  const names = [
    company.name,
    ...terms,
    ...dropped.filter((d) => d.why === 'common_word').map((d) => d.alias),
  ].map((n) => searchKey(short(n)));
  return [...new Set(names)].filter((n) => n !== '');
}

/** Whether a headline holds one of `headlineNames`, on word boundaries ("Hershey's" holds "Hershey"). */
export function titleNames(title: string, names: readonly string[]): boolean {
  const words = ` ${searchKey(title)} `;
  return names.some((n) => words.includes(` ${n} `) || words.includes(` ${n}s `));
}
