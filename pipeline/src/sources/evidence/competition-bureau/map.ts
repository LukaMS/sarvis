// Competition Bureau news releases (SOURCES.md S54, P7.39): the pure parts. The feed gives a headline, a date
// and a link; what a release means for a company was read by hand and stands in matters.ts. D-173 allows
// the headline, the date, the link and our own one-line summary, never the text, so the feed's teasers
// aren't stored either.
import type { RecordInputOf } from '@sarvis/core';

import { SchemaValidationError } from '../../../errors.ts';
import { findingCounts } from '../signals.ts';
import { matterOf } from '../catalog.ts';
import { READ_ON, RELEASES, type Release } from './matters.ts';

export const CB_KEY = 'competition-bureau';
export const CB_JOB = 'competition-bureau-news';
export const CB_VERSION = '1.0.0';
export const CB_METHOD_VERSION = `${CB_KEY}@${CB_VERSION}`;
export const CB_FEED =
  'https://api.io.canada.ca/io-server/gc/news/en/v2?dept=competitionbureau&format=json';
export const CB_NEWS = 'https://www.canada.ca/en/competition-bureau/news/';
export const ENVELOPE_FORMAT = 'sarvis-competition-bureau/1';
export const OWN_SUMMARY = "Sarvis's summary of the release:";

export interface FeedEntry {
  title: string;
  link: string;
  /** With the Bureau's own time zone: its first ten characters are the day on the release. */
  publishedDate: string;
  teaser?: string | null;
}

export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  feed: { url: string; entries: number };
  releases: {
    title: string;
    link: string;
    publishedDate: string;
    /** The companies of the release that are in the catalog. */
    companies: string[];
  }[];
}

export function parseFeed(body: string): FeedEntry[] {
  let entries: unknown;
  try {
    entries = (JSON.parse(body) as { feed?: { entry?: unknown } }).feed?.entry;
  } catch {
    entries = undefined;
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new SchemaValidationError('The Competition Bureau feed has no entries.');
  }
  return entries.map((e: Partial<FeedEntry>) => {
    const { title, link, publishedDate, teaser } = e;
    if (!title?.trim() || !link || !/^\d{4}-\d{2}-\d{2}T/.test(publishedDate ?? '')) {
      throw new SchemaValidationError('A Competition Bureau entry lacks its title, link or date.');
    }
    return {
      title: title.replace(/\s+/g, ' ').trim(),
      link,
      publishedDate: publishedDate as string,
      teaser: teaser ?? null,
    };
  });
}

export const releaseUrl = (path: string): string => `${CB_NEWS}${path}`;

/** The releases of matters.ts about these companies, with the feed's headline and date. */
export function selectReleases(
  entries: readonly FeedEntry[],
  companies: ReadonlySet<string>,
  releases: readonly Release[] = RELEASES,
): { releases: Envelope['releases']; notInFeed: string[] } {
  const byLink = new Map(entries.map((e) => [e.link, e]));
  const out: Envelope['releases'] = [];
  const notInFeed: string[] = [];
  for (const r of releases) {
    const about = r.about.map((a) => a.company).filter((slug) => companies.has(slug));
    if (about.length === 0) continue;
    const entry = byLink.get(releaseUrl(r.path));
    if (!entry) {
      notInFeed.push(r.path);
      continue;
    }
    const { title, link, publishedDate } = entry;
    out.push({ title, link, publishedDate, companies: about });
  }
  return { releases: out, notInFeed };
}

/** The grocery trade, for releases that name the companies only in their text. */
const TRADE =
  /\b(grocer\w*|supermarkets?|food|bread|bakery|beverages?|coffee|chocolate|dairy|milk|meat|restaurants?)\b/i;

/**
 * The releases published after the last reading, and the ones among them whose headline or teaser names a
 * listed company or its trade. Nobody has read those yet, so nothing is stored about them.
 */
export function unreadReleases(
  entries: readonly FeedEntry[],
  names: readonly string[],
  readOn = READ_ON,
): { unread: FeedEntry[]; likely: FeedEntry[] } {
  // Case counts: "Metro" and "Mars" are also words.
  const escaped = names
    .filter((n) => n.length >= 4)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const named =
    escaped.length > 0
      ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join('|')})(?![\\p{L}\\p{N}])`, 'u')
      : null;
  const unread = entries.filter((e) => e.publishedDate.slice(0, 10) > readOn);
  const likely = unread.filter((e) => {
    const text = `${e.title} ${e.teaser ?? ''}`;
    return named?.test(text) || TRADE.test(text);
  });
  return { unread, likely };
}

export const isEnvelope = (body: string): boolean =>
  body.startsWith(`{"format":"${ENVELOPE_FORMAT}"`);

export interface BureauRecords {
  documents: RecordInputOf<'document'>[];
  evidence: RecordInputOf<'company_evidence'>[];
}

/** One document per release, and one politics and tax row per company it is about. */
export function recordsOf(
  env: Envelope,
  fetchedAt: string,
  releases: readonly Release[] = RELEASES,
): BureauRecords {
  const byUrl = new Map(releases.map((r) => [releaseUrl(r.path), r]));
  const prov = {
    source_key: CB_KEY,
    source_url: env.feed.url,
    fetched_at: fetchedAt,
    method: 'api' as const,
    method_version: CB_METHOD_VERSION,
  };
  const out: BureauRecords = { documents: [], evidence: [] };
  for (const { title, link, publishedDate, companies } of env.releases) {
    const release = byUrl.get(link);
    if (!release) continue;
    const date = publishedDate.slice(0, 10);
    const about = release.about.filter((a) => companies.includes(a.company));
    if (about.length === 0) continue;
    out.documents.push({
      url: link,
      url_normalized: link,
      kind: 'other',
      title: title.slice(0, 500),
      publisher: 'Competition Bureau Canada',
      domain: new URL(link).hostname,
      published_at: `${date}T00:00:00Z`,
      language: 'en',
      ...prov,
    });
    for (const a of about) {
      // A finding has no signal here: the scorer marks it lesser or serious, which a set signal would
      // rule out (RUBRIC §1, D-176). Everything else is context, whatever a model makes of it.
      const counts = a.finding !== 'none' && findingCounts(a.finding, date, fetchedAt);
      out.evidence.push({
        document_url_normalized: link,
        company_slug: a.company,
        category: 'politics_tax',
        origin: 'independent',
        counted_as: matterOf(release.matter),
        signal: counts ? null : 'C',
        passages: [title, `${OWN_SUMMARY} ${a.summary}`],
        matched_on: `named in the release: ${a.named}; read by hand on ${READ_ON}`.slice(0, 300),
        ...prov,
      });
    }
  }
  return out;
}
