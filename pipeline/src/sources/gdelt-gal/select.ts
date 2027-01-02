// From the lines that name a company to the articles that are kept, and to records (P7.60). Pure.
import type { RecordInputOf } from '@sarvis/core';

import { SchemaValidationError } from '../../errors.ts';
import { MAX_PER_COMPANY, normalizeUrl } from '../gdelt/map.ts';
import { searchKey } from '../gdelt/terms.ts';
import type { ParseResult } from '../source.ts';
import { type GalLine, fileUrl } from './files.ts';
import type { HeadlineName } from './names.ts';

export const GAL_KEY = 'gdelt-gal';
export const GAL_JOB = 'gdelt-gal-articles';
export const GAL_VERSION = '1.1.0';
export const ENVELOPE_FORMAT = 'gdelt-gal/1';
/** The stories stored per company and run: Walmart alone has about 20 a day. */
export const MAX_STORIES = 250;
/** GDELT also finds pages that are years old. Older than this when it did, an article isn't news. */
const MAX_AGE_DAYS = 30;
const DAY_MS = 86_400_000;
const MAX_TITLE = 500;

/** `20261210140100` as ISO. */
const timeOf = (file: string): string =>
  `${file.slice(0, 4)}-${file.slice(4, 6)}-${file.slice(6, 8)}T${file.slice(8, 10)}:${file.slice(10, 12)}:00Z`;

/** What separates a headline from the outlet's name after it. */
const SEPARATOR = /\s+[-–—|•·»⋆]\s+/gu;

/**
 * The headline without the outlet's name at its end ("… | CBC News"). It would name the company by accident
 * ("… - Metro"), and it makes the copies of one wire story look like different ones.
 */
export function cleanTitle(raw: string, outlet: string, domain: string): string {
  const title = raw.replace(/\s+/g, ' ').trim();
  const name = searchKey(outlet);
  const label =
    domain
      .toLowerCase()
      .replace(/^www\./, '')
      .split('.')[0] ?? '';
  let out = title;
  for (const m of title.matchAll(SEPARATOR)) {
    if (m.index === 0) continue;
    const tail = searchKey(title.slice(m.index + m[0].length));
    if (tail === '') continue;
    const named =
      (name !== '' && `${tail} `.startsWith(`${name} `)) ||
      // Cut short, or the outlet's name has more to it than the headline gives.
      (tail.length >= 3 && name.startsWith(tail)) ||
      (label.length >= 3 && tail.replace(/ /g, '').startsWith(label));
    if (named) {
      out = title.slice(0, m.index);
      break;
    }
  }
  return out.length <= MAX_TITLE ? out : `${out.slice(0, MAX_TITLE - 1)}…`;
}

/** Pages that list, sell or quote instead of reporting. Weekly flyers alone would fill a grocer's 50. */
const PAGE_TITLE =
  /\b(?:flyers?|coupons?|promo codes?|circulaires?|stock quote)\b|\bstock price(?:,| and) news\b|^tag:/i;
const PAGE_PATH = /^\/(?:tags?|flyers?|coupons?)\/|^\/stocks\/quote\b/i;

/** Sites that post a grocer's deals, share notes written by a program, or paid market studies and releases. */
const NOT_NEWS: ReadonlySet<string> = new Set([
  'dailypolitical.com',
  'markets.financialcontent.com',
  'openpr.com',
  'smartcanucks.ca',
  'themarketsdaily.com',
  'tickerreport.com',
]);

/** Closed papers whose pages GDELT reads again and dates today: a 2023 story would show as this week's. */
const ARCHIVES: ReadonlySet<string> = new Set(['digbycourier.ca', 'southerngazette.ca']);

/** The last moment an address allows when it holds a year or a month (`/2019/03/…`), or Infinity. */
function latestByPath(path: string): number {
  const m = /\/((?:19|20)\d{2})(?:\/(0[1-9]|1[0-2]))?\//.exec(path);
  if (!m) return Infinity;
  // The first moment of the next month, or of the next year.
  return m[2] ? Date.UTC(Number(m[1]), Number(m[2])) : Date.UTC(Number(m[1]) + 1, 0);
}

export interface GalArticle {
  url: string;
  urlNormalized: string;
  title: string;
  domain: string;
  publishedAt: string;
  language: 'en' | 'fr';
  /** The file it was in. */
  file: string;
}

/** A line as an article; or why it can't be one. */
function articleOf(line: GalLine): GalArticle | 'unusable' | 'notNews' | 'old' {
  const urlNormalized = normalizeUrl(line.url);
  const title = cleanTitle(line.title, line.outlet, line.domain);
  const domain = line.domain.toLowerCase().replace(/^www\./, '');
  const found = Date.parse(timeOf(line.file));
  const date = Date.parse(line.date);
  if (!urlNormalized || title === '' || Number.isNaN(date) || !/^[a-z0-9.-]+$/.test(domain)) {
    return 'unusable';
  }
  const path = new URL(urlNormalized).pathname;
  if (NOT_NEWS.has(domain) || PAGE_TITLE.test(title) || PAGE_PATH.test(path)) return 'notNews';
  if (ARCHIVES.has(domain) || found - Math.min(date, latestByPath(path)) > MAX_AGE_DAYS * DAY_MS) {
    return 'old';
  }
  return {
    url: line.url,
    urlNormalized,
    title,
    domain,
    // Some outlets date an article in their own time zone, hours ahead.
    publishedAt: new Date(Math.min(date, found)).toISOString(),
    language: line.lang,
    file: line.file,
  };
}

/** Whose outlet it is: 611 iHeart stations with one article each are one publisher. */
export function publisherOf(domain: string): string {
  const labels = domain.split('.');
  const twoPart = /^(?:ac|co|com|gov|net|nhs|on|org|qc)$/.test(labels.at(-2) ?? '');
  return labels.slice(twoPart && labels.length > 2 ? -3 : -2).join('.');
}

/** One headline, by the line that is kept of it. */
export interface GalStory {
  line: GalLine;
  /** Publishers that carried it. */
  publishers: number;
}

export interface GalCounts {
  /** Lines whose headline names the company. */
  named: number;
  /** No headline, web address or date. */
  unusable: number;
  /** A flyer, coupon, tag or stock-quote page, or a site of such pages. */
  notNews: number;
  /** Published more than MAX_AGE_DAYS before GDELT found it, by its date, its address or its outlet. */
  old: number;
  /** The same address or headline as another one (a wire story on many sites). */
  repeated: number;
  /** Past MAX_PER_COMPANY. */
  overCap: number;
  kept: number;
}

const newestFirst = (a: GalArticle, b: GalArticle): number =>
  a.publishedAt === b.publishedAt ? 0 : a.publishedAt < b.publishedAt ? 1 : -1;

/**
 * The stories in one company's lines, best first: those most publishers carried, then the newest. Only the
 * first MAX_PER_COMPANY are kept, and the newest 50 about Walmart would be two days of police reports.
 */
export function storiesOf(lines: readonly GalLine[]): { stories: GalStory[]; counts: GalCounts } {
  const counts: GalCounts = {
    named: lines.length,
    unusable: 0,
    notNews: 0,
    old: 0,
    repeated: 0,
    overCap: 0,
    kept: 0,
  };
  const usable: { line: GalLine; article: GalArticle }[] = [];
  for (const line of lines) {
    const article = articleOf(line);
    if (typeof article === 'string') counts[article]++;
    else usable.push({ line, article });
  }
  // Of the same headline, a Canadian outlet's copy is kept, then the newest.
  const canadian = (x: { line: GalLine }) => Number(x.line.country === 'CA');
  usable.sort((a, b) => canadian(b) - canadian(a) || newestFirst(a.article, b.article));
  const urls = new Set<string>();
  const byTitle = new Map<
    string,
    { line: GalLine; article: GalArticle; publishers: Set<string> }
  >();
  for (const { line, article } of usable) {
    if (urls.has(article.urlNormalized)) continue;
    urls.add(article.urlNormalized);
    const key = searchKey(article.title);
    const publisher = publisherOf(article.domain);
    const same = byTitle.get(key);
    if (same) same.publishers.add(publisher);
    else byTitle.set(key, { line, article, publishers: new Set([publisher]) });
  }
  const unique = [...byTitle.values()].sort(
    (a, b) => b.publishers.size - a.publishers.size || newestFirst(a.article, b.article),
  );
  counts.repeated = usable.length - unique.length;
  counts.kept = Math.min(unique.length, MAX_PER_COMPANY);
  counts.overCap = unique.length - counts.kept;
  return {
    stories: unique.map((s) => ({ line: s.line, publishers: s.publishers.size })),
    counts,
  };
}

/** The articles kept of a company's stories, newest first. */
export const articlesOf = (stories: readonly GalStory[]): GalArticle[] =>
  stories
    .slice(0, MAX_PER_COMPANY)
    .map((s) => articleOf(s.line))
    .filter((a) => typeof a !== 'string')
    .sort(newestFirst);

/** What is stored and parsed: one company's stories, with how they were found. */
export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  company: string;
  names: HeadlineName[];
  /** First and last day read. */
  from: string;
  to: string;
  /** At most MAX_STORIES, best first. */
  stories: GalStory[];
}

export function parseEnvelope(body: string): Envelope {
  const env = JSON.parse(body) as Envelope;
  if (env.format !== ENVELOPE_FORMAT) {
    throw new SchemaValidationError(`Not an Article List envelope: ${String(env.format)}.`);
  }
  return env;
}

export interface RecordContext {
  fetchedAt: string;
  rawObjectId?: string;
  /** Addresses already in `documents`: only their link to the company is new. */
  known?: ReadonlySet<string>;
}

/** Documents first: a candidate names its document by address. The same shape as `run gdelt`'s. */
export function recordsOf(env: Envelope, ctx: RecordContext): ParseResult {
  const prov = {
    source_key: GAL_KEY,
    fetched_at: ctx.fetchedAt,
    method: 'import' as const,
    method_version: `${GAL_JOB}@${GAL_VERSION}`,
    raw_object_id: ctx.rawObjectId ?? null,
  };
  const articles = articlesOf(env.stories);
  const documents: RecordInputOf<'document'>[] = articles
    .filter((a) => !ctx.known?.has(a.urlNormalized))
    .map((a) => ({
      url: a.url,
      url_normalized: a.urlNormalized,
      kind: 'news',
      title: a.title,
      domain: a.domain,
      published_at: a.publishedAt,
      language: a.language,
      source_url: a.url,
      ...prov,
    }));
  const candidates: RecordInputOf<'article_candidate'>[] = articles.map((a) => ({
    document_url_normalized: a.urlNormalized,
    company_slug: env.company,
    source_url: fileUrl(a.file),
    ...prov,
  }));
  return {
    records: documents,
    batches: candidates.length > 0 ? [{ kind: 'article_candidate', records: candidates }] : [],
  };
}
