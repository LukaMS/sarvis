// World Benchmarking Alliance company pages (SOURCES.md S35, P7.16): the pure parts. Which page may be
// ours, whether it is, and the evidence it gives. The page and its benchmark tabs are stored as one
// envelope per company, and the match is decided at fetch time and kept in it.
import type { RatedCategory, RecordInputOf } from '@sarvis/core';

import { SchemaValidationError } from '../../../errors.ts';
import { type EvidenceCompany, looseNameKey, websiteHost } from '../companies.ts';
import { benchmarkSignal, editionCounts } from '../signals.ts';
import { assertVerbatim, textOfHtml } from '../text.ts';

export const WBA_KEY = 'wba';
export const WBA_JOB = 'wba-benchmarks';
export const WBA_VERSION = '1.0.0';
export const WBA_METHOD_VERSION = `${WBA_KEY}@${WBA_VERSION}`;
export const WBA_SITE = 'https://www.worldbenchmarkingalliance.org';
export const ENVELOPE_FORMAT = 'sarvis-wba/1';

/**
 * The edition the pages show. They print no date of their own, only the year in the site's menu
 * ("2026 Company Scoreboard"). WBA presented the 2026 results on 27 January 2026:
 * https://www.worldbenchmarkingalliance.org/latest/kick-starting-2026-launching-wbas-new-findings-and-calls-action-worlds-2000-most-influential
 * A page of another year fails to parse, so a new edition can't be stored under the old date.
 */
export const EDITION = { year: 2026, publishedOn: '2026-01-27' } as const;

export interface Benchmark {
  /** As the page writes it. */
  name: string;
  category: RatedCategory;
  countedAs: string;
  /** The measurement areas quoted, as the page names them. One that isn't there is left out. */
  areas: readonly string[];
}

/**
 * The benchmarks RUBRIC v1 §3 gives a signal, one per category. The page's others (ACT Core, Just
 * Transition, Nature, Ocean, Gender) are in no table, so they are not collected.
 */
export const BENCHMARKS: readonly Benchmark[] = [
  {
    name: 'Food and Agriculture Benchmark',
    category: 'environment',
    countedAs: 'wba-food-agriculture',
    areas: ['Sustainable food systems', 'Governance'],
  },
  {
    name: 'Social Benchmark',
    category: 'labour',
    countedAs: 'wba-social',
    areas: ['Providing and promoting decent work', 'Respecting human rights'],
  },
  {
    name: 'Corporate Human Rights Benchmark',
    category: 'human_rights',
    countedAs: 'wba-chrb',
    areas: ['Human rights due diligence', 'Remedies and grievance mechanisms'],
  },
];

export interface WbaTab {
  benchmark: string;
  url: string;
  html: string;
}

export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  company: { slug: string };
  matchedOn: string;
  page: { url: string; html: string };
  tabs: WbaTab[];
}

export const companyUrl = (slug: string, site = WBA_SITE): string => `${site}/company/${slug}`;
export const sitemapUrl = (site = WBA_SITE): string => `${site}/sitemap.xml`;
export const tabUrl = (nid: string, tid: string, site = WBA_SITE): string =>
  `${site}/company_benchmarks/tab-content/${nid}/${tid}`;

/** The slugs of the company pages in the site's sitemap. */
export function companySlugsOf(sitemap: string): string[] {
  const slugs = [...sitemap.matchAll(/<loc>[^<]*\/company\/([a-z0-9-]+)<\/loc>/g)].map(
    (m) => m[1] as string,
  );
  if (slugs.length === 0) throw new SchemaValidationError('The WBA sitemap lists no company page.');
  return [...new Set(slugs)];
}

/** Pages whose slug reads like one of the company's names. Only a reason to look, not a match. */
export function candidatesFor(company: EvidenceCompany, slugs: readonly string[]): string[] {
  const own = new Set(company.names.map(looseNameKey).filter((k) => k.length >= 3));
  return slugs.filter((s) => own.has(looseNameKey(s.replace(/-/g, ' '))));
}

export interface PageFacts {
  name: string;
  website: string | null;
  /** WBA's own id of the page, which its tabs are fetched by. */
  nid: string | null;
  /** The benchmarks the page has a tab for: name → tab id. */
  tabs: Map<string, string>;
}

export function readPage(html: string): PageFacts {
  const name = textOfHtml(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? '');
  if (!name || !html.includes('class="score-tab"')) {
    throw new SchemaValidationError('Not a WBA company page (no name or no score table).');
  }
  const tabs = new Map<string, string>();
  for (const m of html.matchAll(/<a\b[^>]*data-benchmark-tab="(\d+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    tabs.set(textOfHtml(m[2] as string), m[1] as string);
  }
  return {
    name,
    website: /<a href="([^"]+)" class="tag tag-link[^"]*" target="_blank"/.exec(html)?.[1] ?? null,
    nid: /data-company-nid="(\d+)"/.exec(html)?.[1] ?? null,
    tabs,
  };
}

export type MatchOutcome = { matchedOn: string } | { mismatch: string };

/**
 * The page is the company's when both its official website and its name are ours. A name alone is
 * never enough ("Metro" is also a German wholesaler and a dozen transit systems). A part of the same
 * site is the same website: WBA gives Walmart's as corporate.walmart.com.
 */
export function matchPage(company: EvidenceCompany, page: PageFacts): MatchOutcome {
  const ours = websiteHost(company.website);
  const theirs = websiteHost(page.website);
  if (!ours) return { mismatch: 'our row has no website to check against' };
  const same = theirs === ours || theirs?.endsWith(`.${ours}`) || ours.endsWith(`.${theirs}`);
  if (!same) return { mismatch: `website ${theirs ?? 'none'} is not ${ours}` };
  const key = looseNameKey(page.name);
  if (!company.names.some((n) => looseNameKey(n) === key)) {
    return { mismatch: `name "${page.name}" is not one of ours` };
  }
  return { matchedOn: `website: ${theirs}; name: ${page.name}`.slice(0, 300) };
}

/** The HTML of a tab response (`{"html": "…"}`). */
export function tabHtml(body: string): string {
  let html: unknown;
  try {
    html = (JSON.parse(body) as { html?: unknown }).html;
  } catch {
    html = undefined;
  }
  if (typeof html !== 'string' || html === '') {
    throw new SchemaValidationError('A WBA benchmark tab gave no HTML.');
  }
  return html;
}

export function isEnvelope(body: string): boolean {
  return body.startsWith(`{"format":"${ENVELOPE_FORMAT}"`);
}

export function parseEnvelope(body: string): Envelope {
  const env = JSON.parse(body) as Partial<Envelope>;
  if (
    env.format !== ENVELOPE_FORMAT ||
    !env.company?.slug ||
    !env.matchedOn ||
    !env.page?.html ||
    !Array.isArray(env.tabs)
  ) {
    throw new SchemaValidationError('Not a WBA envelope.');
  }
  return env as Envelope;
}

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The score table at the top of the page, as text ("… Social Benchmark 7.4/100 …"). */
function scoreTableText(html: string): string {
  const from = html.indexOf('class="score-tab"');
  const to = html.indexOf('on-this-page', from);
  return textOfHtml(`<div ${html.slice(from, to < 0 ? undefined : to)}`);
}

/** The rank line and the quoted measurement areas of one tab. */
function tabPassages(benchmark: Benchmark, html: string, score: number): string[] {
  const text = textOfHtml(html);
  const out: string[] = [];
  const total = new RegExp(
    `${escapeRegex(benchmark.name)} =?\\d+/\\d+ Global Rank Position (\\d+(?:\\.\\d+)?)/100 Benchmark total score`,
  ).exec(text);
  if (total) {
    if (Number(total[1]) !== score) {
      throw new SchemaValidationError(
        `${benchmark.name}: the page says ${score} and its tab ${total[1]}.`,
      );
    }
    out.push(total[0]);
  }
  // One block per area: its name, its score and what it measures, up to the chart.
  const areas = html
    .split('<div class="accordwrapper')
    .slice(1)
    .map((block) => textOfHtml(`<div ${block.split('<div class="beeswarm"')[0] as string}`));
  for (const name of benchmark.areas) {
    const area = areas.find(
      (a) => a.startsWith(`${name} `) && /^\d/.test(a.slice(name.length + 1)),
    );
    if (area) out.push(area);
  }
  assertVerbatim(text, out);
  return out;
}

export interface WbaRecords {
  documents: RecordInputOf<'document'>[];
  evidence: RecordInputOf<'company_evidence'>[];
}

/** The page as a document, and one evidence record per benchmark that scored the company. */
export function recordsOf(env: Envelope, fetchedAt: string): WbaRecords {
  const page = readPage(env.page.html);
  const pageText = textOfHtml(env.page.html);
  const year = /(\d{4}) Company Scoreboard/.exec(pageText)?.[1];
  if (Number(year) !== EDITION.year) {
    throw new SchemaValidationError(
      `WBA shows the ${year ?? 'undated'} edition, not ${EDITION.year}: read its launch date and update EDITION.`,
    );
  }
  const prov = {
    source_key: WBA_KEY,
    source_url: env.page.url,
    fetched_at: fetchedAt,
    method: 'import' as const,
    method_version: WBA_METHOD_VERSION,
  };
  const table = scoreTableText(env.page.html);
  const current = editionCounts(EDITION.publishedOn, fetchedAt);
  const evidence: WbaRecords['evidence'] = [];
  for (const b of BENCHMARKS) {
    const row = new RegExp(`${escapeRegex(b.name)} (\\d+(?:\\.\\d+)?)/100`).exec(table);
    if (!row) continue;
    const score = Number(row[1]);
    const tab = env.tabs.find((t) => t.benchmark === b.name);
    assertVerbatim(pageText, [row[0]]);
    evidence.push({
      document_url_normalized: env.page.url,
      company_slug: env.company.slug,
      category: b.category,
      origin: 'independent',
      counted_as: b.countedAs,
      signal: current ? benchmarkSignal(score) : 'C',
      passages: [row[0], ...(tab ? tabPassages(b, tab.html, score) : [])],
      matched_on: env.matchedOn,
      ...prov,
    });
  }
  if (evidence.length === 0) return { documents: [], evidence };
  return {
    documents: [
      {
        url: env.page.url,
        url_normalized: env.page.url,
        kind: 'report',
        title: `${page.name}: ${EDITION.year} benchmark scores`,
        publisher: 'World Benchmarking Alliance',
        domain: new URL(env.page.url).hostname,
        published_at: `${EDITION.publishedOn}T00:00:00Z`,
        language: 'en',
        ...prov,
      },
    ],
    evidence,
  };
}
