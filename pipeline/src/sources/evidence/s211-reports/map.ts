// Supply Chains Act (S-211) reports (SOURCES.md S42, P7.40): the pure parts. Which reports of the register
// are a company's, which of them is read, and the evidence it gives. The company wrote the report, so it is
// a claim and never gives a signal (RUBRIC §1, §3.3).
import type { RatedCategory, RecordInputOf } from '@sarvis/core';

import { SchemaValidationError } from '../../../errors.ts';
import { parseCsv } from '../../../eval/gold.ts';
import { flatPage } from '../pdf.ts';
import { assertVerbatim } from '../text.ts';
import type { S211Filer } from './filers.ts';
import { passagesFor } from './passages.ts';

export const S211_KEY = 's211-reports';
export const S211_JOB = 's211-reports';
export const S211_VERSION = '1.0.0';
export const S211_METHOD_VERSION = `${S211_KEY}@${S211_VERSION}`;
export const ENVELOPE_FORMAT = 'sarvis-s211/1';
export const OPEN_CANADA = 'https://open.canada.ca';
/** Every year's collection is a dataset of its own, so the search finds next year's too. */
export const searchUrl = (base = OPEN_CANADA): string =>
  `${base}/data/en/api/3/action/package_search?q=${encodeURIComponent('"Fighting Against Forced Labour"')}&rows=50`;

export interface Collection {
  edition: number;
  csv: string;
}

/** The yearly collections in a search answer ("2025 S-211: Fighting …"), the newest first. */
export function collectionsOf(body: string, base = OPEN_CANADA): Collection[] {
  let packages: unknown;
  try {
    packages = (JSON.parse(body) as { result?: { results?: unknown } }).result?.results;
  } catch {
    packages = undefined;
  }
  if (!Array.isArray(packages)) {
    throw new SchemaValidationError('open.canada.ca gave no list of datasets.');
  }
  const out: Collection[] = [];
  for (const p of packages as { title?: string; resources?: Record<string, unknown>[] }[]) {
    const edition = Number(/^(20\d\d) S-211\b/.exec(p.title ?? '')?.[1]);
    if (!edition) continue;
    // One file per language of the page around it; both list the reports in both languages.
    const files = (p.resources ?? []).filter((r) => r.format === 'CSV');
    const file = files.find((r) => String(r.language) === 'en') ?? files[0];
    if (typeof file?.url === 'string') out.push({ edition, csv: new URL(file.url, base).href });
  }
  if (out.length === 0) throw new SchemaValidationError('No yearly S-211 collection was found.');
  return out.sort((a, b) => b.edition - a.edition);
}

/** 0x80 to 0x9F in windows-1252. Node 22's own decoder reads them as control characters. */
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

/** The register's files are windows-1252, without saying so; a UTF-8 one is read as such. */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return Buffer.from(bytes)
      .toString('latin1')
      .replace(/[\u0080-\u009f]/g, (c) => CP1252[c.charCodeAt(0) - 0x80] as string);
  }
}

export interface Report {
  edition: number;
  title: string;
  /** Who answers for the report: contributors and "associated names" are left out. */
  authors: string[];
  language: 'en' | 'fr';
  /** The day it was submitted; the 2024 file doesn't say. */
  submittedOn: string | null;
  revised: boolean;
  /** Of the PDF. */
  url: string;
}

const ROLE =
  /,?\s*(?:<n>)?\s*(author|auteure?|contributor|contributeur|associated name|nom associé)\s*\.?\s*(?:<\/n>)?\s*$/i;

function authorsOf(cells: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of cells.join('\n\n').split(/\||\n\s*\n/)) {
    const text = entry.replace(/\s+/g, ' ').trim();
    const role = ROLE.exec(text)?.[1] ?? 'author';
    const name = text.replace(ROLE, '').replace(/,$/, '').trim();
    if (name !== '' && /^aut/i.test(role)) out.push(name);
  }
  return [...new Set(out)];
}

/** The reports in one year's file. The columns' names differ from year to year. */
export function reportsIn(edition: number, csv: string): Report[] {
  const [head, ...rows] = parseCsv(csv);
  const columns = (head ?? []).map((h) => h.toLowerCase());
  const at = (start: string) => columns.findIndex((c) => c.startsWith(start));
  const [title, url, joint, language, submitted, revised] = [
    at('title'),
    at('url'),
    at('joint authors'),
    at('language'),
    at('submission date'),
    at('revised'),
  ] as [number, number, number, number, number, number];
  const main = Math.max(at('main author'), at('authors'));
  if (title < 0 || url < 0 || main < 0 || rows.length === 0) {
    throw new SchemaValidationError(
      `The ${edition} S-211 file has no title, author or URL column.`,
    );
  }
  return rows.flatMap((r) => {
    let pdf: URL;
    try {
      pdf = new URL(r[url] ?? '');
    } catch {
      return [];
    }
    pdf.search = '';
    const name = (r[title] ?? '').replace(/\s+/g, ' ').trim();
    const day = /^(\d\d)-(\d\d)-(\d\d)\b/.exec(r[submitted] ?? '');
    const french = language < 0 ? /\brapport\b/i.test(name) : /^\s*fr/i.test(r[language] ?? '');
    return [
      {
        edition,
        title: name,
        authors: authorsOf([r[main] ?? '', r[joint] ?? '']),
        language: french ? ('fr' as const) : ('en' as const),
        submittedOn: day ? `20${day[1]}-${day[2]}-${day[3]}` : null,
        revised: /^y/i.test(r[revised] ?? ''),
        url: pdf.href,
      },
    ];
  });
}

const sameName = (a: string): string => a.replace(/’/g, "'").replace(/\.$/, '').toLowerCase();

/**
 * A filer's reports, the one to read first: the newest edition, English before French (most are filed in
 * both), a revised one before the one it replaces.
 */
export function reportsOf(filer: S211Filer, reports: readonly Report[]): Report[] {
  const names = new Set(filer.authors.map(sameName));
  return reports
    .filter((r) => r.authors.some((a) => names.has(sameName(a))))
    .sort(
      (a, b) =>
        b.edition - a.edition ||
        Number(a.language === 'fr') - Number(b.language === 'fr') ||
        Number(b.revised) - Number(a.revised) ||
        (a.submittedOn === b.submittedOn
          ? 0
          : (a.submittedOn ?? '') > (b.submittedOn ?? '')
            ? -1
            : 1) ||
        (a.url < b.url ? -1 : 1),
    );
}

export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  company: string;
  /** The author's name as the register writes it, and what it is to the company. */
  author: string;
  is: string;
  report: Report;
  /** The file the text was read from. It is public and up to 5 MB, so its text is kept, not the file. */
  pdf: { sha256: string; bytes: number };
  pages: string[];
}

export const isEnvelope = (body: string): boolean =>
  body.startsWith(`{"format":"${ENVELOPE_FORMAT}"`);

export const CATEGORIES: readonly RatedCategory[] = ['labour', 'human_rights'];

export interface S211Records {
  documents: RecordInputOf<'document'>[];
  evidence: RecordInputOf<'company_evidence'>[];
}

/** The report as a document, with a row for each category it says something about. */
export function recordsOf(env: Envelope, fetchedAt: string): S211Records {
  const { report } = env;
  const prov = {
    source_key: S211_KEY,
    source_url: report.url,
    fetched_at: fetchedAt,
    method: 'import' as const,
    method_version: S211_METHOD_VERSION,
  };
  const evidence: S211Records['evidence'] = CATEGORIES.flatMap((category) => {
    const passages = passagesFor(category, env.pages);
    if (passages.length === 0) return [];
    return [
      {
        document_url_normalized: report.url,
        company_slug: env.company,
        category,
        origin: 'company' as const,
        counted_as: `company:${env.company}`,
        signal: 'C' as const,
        passages,
        matched_on: `author of the report: ${env.author} (${env.is})`.slice(0, 300),
        ...prov,
      },
    ];
  });
  if (evidence.length === 0) return { documents: [], evidence };
  assertVerbatim(
    env.pages.map(flatPage).join('\n'),
    evidence.flatMap((e) => e.passages),
  );
  return {
    documents: [
      {
        url: report.url,
        url_normalized: report.url,
        kind: 'report',
        title: report.title.slice(0, 500),
        publisher: env.author.slice(0, 200),
        domain: new URL(report.url).hostname,
        published_at: report.submittedOn ? `${report.submittedOn}T00:00:00Z` : null,
        language: report.language,
        ...prov,
      },
    ],
    evidence,
  };
}
