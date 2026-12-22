// US lobbying filings (LDA.gov; SOURCES.md S57, P7.40): the pure parts. A company's reports of one year become
// one document for politics and tax: what was spent, on which issues, in the filer's own words. The company
// or its lobbyist wrote them, and lobbying is legal, so they are context and never give a signal.
//
// People are left out: a filing names its lobbyists and contacts, and none of that is read into the envelope.
import type { RecordInputOf } from '@sarvis/core';

import { SchemaValidationError } from '../../../errors.ts';
import { PASSAGE_TARGET_CHARS, assertVerbatim } from '../text.ts';
import type { LdaFiler } from './filers.ts';

export const LDA_KEY = 'us-lda';
export const LDA_JOB = 'us-lda';
export const LDA_VERSION = '1.0.0';
export const LDA_METHOD_VERSION = `${LDA_KEY}@${LDA_VERSION}`;
export const LDA_API = 'https://lda.gov/api/v1/filings/';
export const ENVELOPE_FORMAT = 'sarvis-us-lda/1';

/** The newest year whose four reports are all due: the fourth quarter's is due on 20 January. */
export function reportYear(now: Date): number {
  return now.getUTCFullYear() - (now.getUTCMonth() >= 1 ? 1 : 2);
}

/** A filer's filings of a year: the request, and the page a reader opens (the API serves both). */
export function filingsUrl(filer: LdaFiler, year: number, api = LDA_API): string {
  const url = new URL(api);
  for (const [k, v] of Object.entries(filer.query)) url.searchParams.set(k, String(v));
  url.searchParams.set('filing_year', String(year));
  return url.href;
}

export interface Filing {
  uuid: string;
  /** "Q1", "2A" (an amendment), "3T" (a termination), "Q4Y" (no activity). */
  type: string;
  quarter: 1 | 2 | 3 | 4;
  posted: string;
  registrant: string;
  client: string;
  /** What a hired firm was paid, or what a company with its own lobbyists spent, in US dollars. */
  income: string | null;
  expenses: string | null;
  issues: { code: string; name: string; description: string }[];
}

const QUARTERS = ['first_quarter', 'second_quarter', 'third_quarter', 'fourth_quarter'];
const oneLine = (v: unknown): string =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/** One page of an answer: its quarterly reports, and the next page. Registrations are left out. */
export function parsePage(body: string): { filings: Filing[]; next: string | null } {
  let page: { results?: unknown; next?: string | null };
  try {
    page = JSON.parse(body) as typeof page;
  } catch {
    throw new SchemaValidationError('LDA.gov gave no JSON.');
  }
  if (!Array.isArray(page.results)) throw new SchemaValidationError('LDA.gov gave no results.');
  const filings = (page.results as Record<string, unknown>[]).flatMap((f): Filing[] => {
    const type = oneLine(f.filing_type);
    if (!/^(?:Q[1-4]|[1-4][AT])/.test(type)) return [];
    const quarter = QUARTERS.indexOf(String(f.filing_period)) + 1;
    const registrant = oneLine((f.registrant as { name?: string } | null)?.name);
    const client = oneLine((f.client as { name?: string } | null)?.name);
    if (!quarter || !registrant || !client || !f.filing_uuid || !f.dt_posted) {
      throw new SchemaValidationError(`An LDA.gov filing misses a field: ${String(f.filing_uuid)}`);
    }
    const activities = (f.lobbying_activities ?? []) as Record<string, unknown>[];
    return [
      {
        uuid: String(f.filing_uuid),
        type,
        quarter: quarter as Filing['quarter'],
        posted: String(f.dt_posted),
        registrant,
        client,
        income: (f.income as string | null) ?? null,
        expenses: (f.expenses as string | null) ?? null,
        issues: activities.map((a) => ({
          code: oneLine(a.general_issue_code),
          name: oneLine(a.general_issue_code_display),
          description: oneLine(a.description),
        })),
      },
    ];
  });
  return { filings, next: page.next ?? null };
}

const posted = (f: Filing): number => Date.parse(f.posted);

/** The company's own filings: exact client names, and per registrant and quarter the last one posted. */
export function filingsOf(filer: LdaFiler, filings: readonly Filing[]): Filing[] {
  const last = new Map<string, Filing>();
  for (const f of filings) {
    if (!filer.clients.includes(f.client)) continue;
    const key = `${f.registrant}\n${f.quarter}`;
    const other = last.get(key);
    if (!other || posted(f) > posted(other)) last.set(key, f);
  }
  return [...last.values()].sort(
    (a, b) =>
      (a.registrant < b.registrant ? -1 : a.registrant > b.registrant ? 1 : 0) ||
      a.quarter - b.quarter,
  );
}

export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  company: string;
  year: number;
  url: string;
  query: LdaFiler['query'];
  filings: Filing[];
}

export const isEnvelope = (body: string): boolean =>
  body.startsWith(`{"format":"${ENVELOPE_FORMAT}"`);

/** The issues whose descriptions are quoted first: the category's own, then what bears on the others. */
const FIRST_ISSUES = ['TAX', 'LBR', 'TRD', 'ENV', 'FOO', 'AGR'];
const MAX_DESCRIPTIONS = 3;
const DESCRIPTION_CHARS = 220;
const ISSUE_LIST_CHARS = 400;

/** The start of a description, cut after a sentence or a semicolon (never at "H.R." or "S."), or at a word. */
function opening(text: string): string {
  if (text.length <= DESCRIPTION_CHARS) return text;
  const head = text.slice(0, DESCRIPTION_CHARS);
  const ends = [...head.matchAll(/[\p{Ll}\d)]{2}[.;](?= )/gu)].map((m) => m.index + 3);
  const end = ends.at(-1) ?? 0;
  return head.slice(0, end > DESCRIPTION_CHARS / 3 ? end : head.lastIndexOf(' '));
}

/** `field: value`, as the filings give them; only the grouping by quarter is ours. */
function passagesOf(env: Envelope): string[] {
  const { filings } = env;
  const passages: string[] = [];
  for (const registrant of new Set(filings.map((f) => f.registrant))) {
    const own = filings.filter((f) => f.registrant === registrant);
    const amounts = own.map((f) => {
      const [field, value] = f.income !== null ? ['income', f.income] : ['expenses', f.expenses];
      return `Q${f.quarter} ${field}: ${value === null ? 'not reported' : `USD ${value}`}`;
    });
    passages.push(
      `registrant: ${registrant}; client: ${own[0]?.client}; filing_year: ${env.year}; ${amounts.join('; ')}`,
    );
  }
  // The issues named in most of the reports first, as many as fit.
  const times = new Map<string, number>();
  for (const { name } of filings.flatMap((f) => f.issues))
    times.set(name, (times.get(name) ?? 0) + 1);
  let list = '';
  for (const [name] of [...times].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    if (list.length + name.length <= ISSUE_LIST_CHARS) list += `${list ? '; ' : ''}${name}`;
  }
  if (list) passages.push(`general_issue: ${list}`);

  // The newest wording of each issue.
  const issues = [...filings]
    .sort((a, b) => posted(b) - posted(a))
    .flatMap((f) => f.issues)
    .filter((i) => i.description !== '');
  let chars = passages.join('').length;
  const quoted: string[] = [];
  for (const code of FIRST_ISSUES) {
    const issue = issues.find((i) => i.code === code);
    if (!issue || quoted.length === MAX_DESCRIPTIONS) continue;
    const text = opening(issue.description);
    assertVerbatim(issue.description, [text]);
    const passage = `${issue.name}: ${text}`;
    if (chars + passage.length > PASSAGE_TARGET_CHARS) continue;
    quoted.push(passage);
    chars += passage.length;
  }
  return [...passages, ...quoted].slice(0, 5);
}

export interface LdaRecords {
  documents: RecordInputOf<'document'>[];
  evidence: RecordInputOf<'company_evidence'>[];
}

export function recordsOf(env: Envelope, fetchedAt: string): LdaRecords {
  const { filings } = env;
  if (filings.length === 0) return { documents: [], evidence: [] };
  const prov = {
    source_key: LDA_KEY,
    source_url: env.url,
    fetched_at: fetchedAt,
    method: 'api' as const,
    method_version: LDA_METHOD_VERSION,
  };
  const clients = [...new Set(filings.map((f) => f.client))];
  const how =
    'registrant_id' in env.query
      ? `LDA.gov registrant ${env.query.registrant_id}; client: ${clients.join(', ')}`
      : `exact client name on LDA.gov: ${clients.join(', ')}`;
  return {
    documents: [
      {
        url: env.url,
        url_normalized: env.url,
        kind: 'other',
        title: `US lobbying reports for ${clients[0]}, ${env.year} (LDA.gov)`,
        publisher: 'US Senate, Office of Public Records (LDA.gov)',
        domain: 'lda.gov',
        published_at: new Date(Math.max(...filings.map(posted))).toISOString(),
        language: 'en',
        ...prov,
      },
    ],
    evidence: [
      {
        document_url_normalized: env.url,
        company_slug: env.company,
        category: 'politics_tax',
        origin: 'company',
        counted_as: `company:${env.company}`,
        signal: 'C',
        passages: passagesOf(env),
        matched_on: how.slice(0, 300),
        ...prov,
      },
    ],
  };
}
