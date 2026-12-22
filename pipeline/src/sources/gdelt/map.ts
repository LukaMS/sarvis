// GDELT DOC 2.0 (SOURCES.md S23): the query for a company, the window it covers, and the article list
// as records. Pure: index.ts does the fetching and the database reads.
//
// The API's documentation is https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/ (read 2026-12-21).
import type { RecordInputOf } from '@sarvis/core';

import { SchemaValidationError } from '../../errors.ts';
import type { ParseResult } from '../source.ts';
import { type CompanyNames, searchKey, spellingsOf, termsFor, titleNames } from './terms.ts';

export const GDELT_KEY = 'gdelt';
export const GDELT_JOB = 'gdelt-articles';
export const GDELT_VERSION = '1.0.0';
export const GDELT_API = 'https://api.gdeltproject.org/api/v2/doc/doc';
export const ENVELOPE_FORMAT = 'gdelt-artlist/1';

/** The most the API returns per query. */
export const MAX_RECORDS = 250;
/** Articles kept per company per run, newest first, so one news storm can't fill the table. */
export const MAX_PER_COMPANY = 50;
/** English and French, from outlets in Canada, the United States and the United Kingdom (FIPS codes). */
const LANGUAGES: Readonly<Record<string, string>> = { English: 'en', French: 'fr' };
const COUNTRIES = ['CA', 'US', 'UK'] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
/** The API refuses a start more than 3 months back; the shortest 3 months have 89 days. */
export const WINDOW_DAYS = 89;
/**
 * A window starts a week before the last one ended, so a weekly run asks for every day twice: GDELT can answer a
 * single question from a part of its index, and one missed answer shouldn't lose the articles for good.
 */
const OVERLAP_DAYS = 7;

export interface GdeltCompany extends CompanyNames {
  id: string;
  slug: string;
}

export interface Window {
  start: Date;
  end: Date;
}

const startOfDay = (d: Date): Date => new Date(Math.floor(d.getTime() / DAY_MS) * DAY_MS);

/**
 * Whole UTC days up to today's start, so a run repeated the same day asks the same questions and the
 * HTTP cache answers those it already has. `since` null: the whole 3 months.
 */
export function windowFor(now: Date, since: Date | null): Window {
  const end = startOfDay(now);
  const oldest = end.getTime() - WINDOW_DAYS * DAY_MS;
  const start = since ? startOfDay(since).getTime() - OVERLAP_DAYS * DAY_MS : oldest;
  return { start: new Date(Math.max(start, oldest)), end };
}

/** `any of` for GDELT: brackets are only allowed around two or more. */
const anyOf = (parts: readonly string[]): string =>
  parts.length === 1 ? (parts[0] as string) : `(${parts.join(' OR ')})`;

/** The query for a company, or null when none of its names is distinctive. */
export function queryFor(company: CompanyNames): string | null {
  const { terms, context } = termsFor(company);
  if (terms.length === 0) return null;
  return [
    anyOf(terms.flatMap(spellingsOf).map((t) => `"${t}"`)),
    ...(context.length > 0 ? [anyOf(context)] : []),
    anyOf(Object.keys(LANGUAGES).map((l) => `sourcelang:${l.toLowerCase()}`)),
    anyOf(COUNTRIES.map((c) => `sourcecountry:${c}`)),
  ].join(' ');
}

const stamp = (d: Date): string => d.toISOString().slice(0, 19).replace(/[-:T]/g, '');

export function articleListUrl(query: string, window: Window, api = GDELT_API): string {
  const url = new URL(api);
  url.search = new URLSearchParams({
    query,
    mode: 'ArtList',
    format: 'json',
    // By relevance: the newest 250 of a big company are a few hours of passing mentions.
    sort: 'HybridRel',
    maxrecords: String(MAX_RECORDS),
    startdatetime: stamp(window.start),
    enddatetime: stamp(window.end),
  }).toString();
  return url.href;
}

/** A word in the news every day, so the days without it are the days GDELT has nothing for. */
const CONTROL_QUERY = 'canada';
/**
 * The share of a window's days that must have articles before a run counts as having covered it. Measured on
 * 2026-12-21: 1 day of 89 when GDELT was overloaded, 71 of 89 every time it wasn't (it has lasting holes in
 * October and November, so asking for all of them would stop every run).
 */
export const MIN_COVERAGE = 0.5;

/** The control question: how many articles GDELT holds per day of the window. */
export function coverageUrl(window: Window, api = GDELT_API): string {
  const url = new URL(api);
  url.search = new URLSearchParams({
    query: CONTROL_QUERY,
    mode: 'TimelineVolRaw',
    format: 'json',
    startdatetime: stamp(window.start),
    enddatetime: stamp(window.end),
  }).toString();
  return url.href;
}

export interface Coverage {
  /** Days of the window with articles, and the days it has. */
  days: number;
  of: number;
  /** Every article GDELT holds for the window, whatever it is about. */
  articles: number;
  ok: boolean;
}

/** How much of the window GDELT answers for. Overloaded, it searches a part of its index and says so nowhere. */
export function coverageOf(answer: unknown, window: Window): Coverage {
  const { timeline } = (answer ?? {}) as {
    timeline?: { data?: { date?: unknown; norm?: unknown }[] }[];
  };
  const steps = (timeline?.[0]?.data ?? []).filter((d) => Number(d.norm) > 0);
  const days = new Set(steps.map((d) => String(d.date).slice(0, 8)));
  const of = Math.max(1, Math.round((window.end.getTime() - window.start.getTime()) / DAY_MS));
  // A timeline can name the day the window ends on too.
  const seen = Math.min(days.size, of);
  const articles = steps.reduce((n, d) => n + Number(d.norm), 0);
  return { days: seen, of, articles, ok: seen / of >= MIN_COVERAGE };
}

/**
 * The API's answer as JSON. Titles sometimes carry control characters or a stray backslash, which make the
 * JSON invalid; a refused query comes back as a sentence with HTTP 200, and throws.
 */
export function parseAnswer(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    if (!body.trimStart().startsWith('{')) {
      throw new SchemaValidationError(
        `GDELT refused the query: ${body.replace(/\s+/g, ' ').trim().slice(0, 200)}`,
      );
    }
  }
  const mended = body
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/\\(?:u[0-9a-fA-F]{4}|["\\/bfnrt])|\\/g, (m) => (m === '\\' ? '\\\\' : m));
  try {
    return JSON.parse(mended);
  } catch (err) {
    throw new SchemaValidationError('GDELT sent JSON that could not be read.', err);
  }
}

/** What is stored and parsed: the answer, with the company it was asked for. */
export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  company: string;
  query: string;
  /** What a headline may call the company (headlineNames). */
  names: string[];
  result: unknown;
}

export function parseEnvelope(body: string): Envelope {
  const env = JSON.parse(body) as Envelope;
  if (env.format !== ENVELOPE_FORMAT) {
    throw new SchemaValidationError(`Not a GDELT envelope: ${String(env.format)}.`);
  }
  return env;
}

const TRACKING =
  /^(?:utm_.*|fbclid|gclid|dclid|msclkid|igshid|mc_cid|mc_eid|cmpid|ocid|ncid|smid|taid|__twitter_impression)$/i;

/** The `documents` key: https, lower-case host, no fragment, no tracking parameters. Null: not a web URL. */
export function normalizeUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  url.protocol = 'https:';
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) {
    if (TRACKING.test(name)) url.searchParams.delete(name);
  }
  return url.href;
}

/**
 * GDELT puts spaces around punctuation ("U . S . sales up $1 . 8 billion"); this closes them up again. A
 * spaced hyphen may be a dash, so only those that can't be are joined ("Coca - Cola", "5 - cent", "Non - GMO").
 */
export function tidyTitle(raw: string): string {
  const title = raw
    .replace(/\s+/g, ' ')
    .replace(/(\d) ([.,]) (?=\d)/g, '$1$2')
    .replace(/ ([,;:!?%)\]]|\.(?= |$))/g, '$1')
    .replace(/([([$£€]) /g, '$1')
    .replace(/(?<=\b\p{Lu}\.) (?=\p{Lu}\.)/gu, '')
    .replace(/\b(coca|wi) - (cola|fi)\b/gi, '$1-$2')
    .replace(/\b(co|non|anti|pre|self|e) - (?=\p{L})/giu, '$1-')
    .replace(/(\d) - (?=\p{Ll})/gu, '$1-')
    .replace(/(\d-year) - (?=old)/g, '$1-')
    .replace(/(\p{L}) (['’]) (s|t|re|ve|ll|d|m)\b/giu, '$1$2$3')
    .trim();
  return title.length <= 500 ? title : `${title.slice(0, 499)}…`;
}

/** `20261215T101500Z` as ISO, or null. */
export function seenAt(raw: unknown): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(String(raw ?? ''));
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

export interface ArticleCounts {
  /** Articles in the answer. */
  returned: number;
  /** Not usable: no headline, no web address, no date, or a language that wasn't asked for. */
  unusable: number;
  /** The headline doesn't name the company: a passing mention, or not one the headline shows. */
  notNamed: number;
  /** The same address or the same headline as a newer one (a wire story on many sites). */
  repeated: number;
  /** Past MAX_PER_COMPANY. */
  overCap: number;
  kept: number;
}

export interface Article {
  url: string;
  urlNormalized: string;
  title: string;
  domain: string;
  seenAt: string;
  language: string;
}

/**
 * The articles to keep from one answer, newest first. Only the headline is ever read, by the tagging job and
 * by users, so an article whose headline doesn't name the company can't be judged or shown as about it.
 */
export function selectArticles(
  result: unknown,
  names: readonly string[],
): { articles: Article[]; counts: ArticleCounts } {
  // No match is an empty object.
  const list = (result as { articles?: unknown } | null)?.articles ?? [];
  if (!Array.isArray(list)) throw new SchemaValidationError('GDELT sent no article list.');
  const counts: ArticleCounts = {
    returned: list.length,
    unusable: 0,
    notNamed: 0,
    repeated: 0,
    overCap: 0,
    kept: 0,
  };
  const usable: Article[] = [];
  for (const raw of list as Record<string, unknown>[]) {
    const url = String(raw.url ?? '').trim();
    const urlNormalized = normalizeUrl(url);
    const title = tidyTitle(String(raw.title ?? ''));
    const seen = seenAt(raw.seendate);
    const language = LANGUAGES[String(raw.language)];
    if (!urlNormalized || title === '' || !seen || !language) {
      counts.unusable++;
      continue;
    }
    if (!titleNames(title, names)) {
      counts.notNamed++;
      continue;
    }
    const host = String(raw.domain || new URL(urlNormalized).hostname).toLowerCase();
    usable.push({
      url,
      urlNormalized,
      title,
      domain: host.replace(/^www\./, ''),
      seenAt: seen,
      language,
    });
  }
  usable.sort((a, b) => (a.seenAt === b.seenAt ? 0 : a.seenAt < b.seenAt ? 1 : -1));
  const seen = new Set<string>();
  const unique = usable.filter((a) => {
    const keys = [a.urlNormalized, searchKey(a.title)];
    if (keys.some((k) => seen.has(k))) return false;
    for (const k of keys) seen.add(k);
    return true;
  });
  counts.repeated = usable.length - unique.length;
  const articles = unique.slice(0, MAX_PER_COMPANY);
  counts.overCap = unique.length - articles.length;
  counts.kept = articles.length;
  return { articles, counts };
}

export interface RecordContext {
  fetchedAt: string;
  /** The GDELT request the articles came from. */
  requestUrl: string | null;
  /** The raw file that already holds this answer, when it wasn't stored again. */
  rawObjectId?: string;
  /** Addresses already in `documents`: only their link to the company is new. */
  known?: ReadonlySet<string>;
}

/** Documents first: a candidate names its document by address. */
export function recordsOf(env: Envelope, ctx: RecordContext): ParseResult {
  const prov = {
    source_key: GDELT_KEY,
    fetched_at: ctx.fetchedAt,
    method: 'api' as const,
    method_version: `${GDELT_JOB}@${GDELT_VERSION}`,
    raw_object_id: ctx.rawObjectId ?? null,
  };
  const { articles } = selectArticles(env.result, env.names);
  const documents: RecordInputOf<'document'>[] = articles
    .filter((a) => !ctx.known?.has(a.urlNormalized))
    .map((a) => ({
      url: a.url,
      url_normalized: a.urlNormalized,
      kind: 'news',
      title: a.title,
      domain: a.domain,
      published_at: a.seenAt,
      language: a.language,
      // The article itself: the request's address changes every run.
      source_url: a.url,
      ...prov,
    }));
  const candidates: RecordInputOf<'article_candidate'>[] = articles.map((a) => ({
    document_url_normalized: a.urlNormalized,
    company_slug: env.company,
    source_url: ctx.requestUrl,
    ...prov,
  }));
  return {
    records: documents,
    batches: candidates.length > 0 ? [{ kind: 'article_candidate', records: candidates }] : [],
  };
}
