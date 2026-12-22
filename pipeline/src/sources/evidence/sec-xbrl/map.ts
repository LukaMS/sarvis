// SEC XBRL tax figures (SOURCES.md S59, P7.17): the pure parts. The rate comes from the tagged figures of
// the company's newest annual report; the document and its passages are that report's income statement as
// SEC renders it (R3.htm), which must show the same figures.
import type { RecordInputOf } from '@sarvis/core';

import { SchemaValidationError } from '../../../errors.ts';
import { SEC_DATA } from '../../sec-edgar/map.ts';
import { filingDocument } from '../sec.ts';
import { taxRateSignal } from '../signals.ts';
import { assertVerbatim, textOfHtml } from '../text.ts';

export const SEC_XBRL_KEY = 'sec-xbrl';
export const SEC_XBRL_JOB = 'sec-tax-rates';
export const SEC_XBRL_VERSION = '1.0.0';
export const SEC_XBRL_METHOD_VERSION = `${SEC_XBRL_KEY}@${SEC_XBRL_VERSION}`;
export const ENVELOPE_FORMAT = 'sarvis-sec-xbrl/1';
/** Figures older than this say nothing about the company today (it stopped filing). */
export const MAX_AGE_YEARS = 2;

export interface Taxonomy {
  prefix: string;
  tax: string;
  /** Pre-tax income. Companies tag it before or after their share of associates' profit. */
  pretax: readonly string[];
}

/** 10-K filers use US GAAP. The 20-F filers on the list (Unilever, Magnum) use IFRS. */
export const TAXONOMIES: readonly Taxonomy[] = [
  {
    prefix: 'us-gaap',
    tax: 'IncomeTaxExpenseBenefit',
    pretax: [
      'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest',
      'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments',
    ],
  },
  {
    prefix: 'ifrs-full',
    tax: 'IncomeTaxExpenseContinuingOperations',
    pretax: ['ProfitLossBeforeTax'],
  },
];

const ANNUAL_FORMS = new Set(['10-K', '10-KT', '20-F', '40-F']);

export const conceptUrl = (cik: string, prefix: string, tag: string, data = SEC_DATA): string =>
  `${data}/api/xbrl/companyconcept/CIK${cik}/${prefix}/${tag}.json`;

interface Fact {
  start?: string;
  end: string;
  val: number;
  accn: string;
  form: string;
  filed: string;
}

export interface AnnualFigures {
  entityName: string;
  accession: string;
  form: string;
  filedOn: string;
  /** Fiscal year end → the figure, in the report's currency. */
  byYear: Map<string, number>;
}

/**
 * The full-year figures of one annual report: of `accession`, or of the newest report. An annual report
 * also tags quarters, so only periods of about a year count. Null when there are none.
 */
export function annualFigures(body: string, accession?: string): AnnualFigures | null {
  let json: { entityName?: string; units?: Record<string, Fact[]> };
  try {
    json = JSON.parse(body) as typeof json;
  } catch {
    throw new SchemaValidationError('An SEC company concept is not JSON.');
  }
  if (!json.units || !json.entityName) {
    throw new SchemaValidationError('An SEC company concept has no units or no entity name.');
  }
  const facts = Object.values(json.units)
    .flat()
    .filter((f) => {
      const days = f.start ? (Date.parse(f.end) - Date.parse(f.start)) / 86_400_000 : 0;
      return ANNUAL_FORMS.has(f.form) && days >= 340 && days <= 380;
    });
  const of = (a: string) => facts.filter((f) => f.accn === a);
  const newest = facts.reduce<Fact | null>((a, f) => (!a || f.filed > a.filed ? f : a), null);
  const report = of(accession ?? newest?.accn ?? '');
  const [first] = report;
  if (!first) return null;
  return {
    entityName: json.entityName,
    accession: first.accn,
    form: first.form,
    filedOn: first.filed,
    byYear: new Map(report.map((f) => [f.end, f.val])),
  };
}

export interface TaxYear {
  end: string;
  tax: number;
  pretax: number;
}

/** The years both figures are given for, newest first. */
export function taxYears(tax: AnnualFigures, pretax: AnnualFigures): TaxYear[] {
  return [...tax.byYear]
    .flatMap(([end, t]) => {
      const p = pretax.byYear.get(end);
      return p === undefined ? [] : [{ end, tax: t, pretax: p }];
    })
    .sort((a, b) => (a.end < b.end ? 1 : -1));
}

/** The files that may hold the income statement, most likely first (FilingSummary.xml). */
export function statementPages(summaryXml: string): string[] {
  const tag = (report: string, name: string) =>
    new RegExp(`<${name}>([^<]*)</${name}>`).exec(report)?.[1] ?? '';
  const pages = (summaryXml.match(/<Report\b[\s\S]*?<\/Report>/g) ?? [])
    .map((r) => ({ file: tag(r, 'HtmlFileName'), name: tag(r, 'ShortName') }))
    .filter(
      (r) =>
        /^R\d+\.htm$/.test(r.file) &&
        /\b(income|operations|earnings|loss)\b/i.test(r.name) &&
        /\bstatements?\b/i.test(r.name) &&
        !/parenthetical/i.test(r.name),
    );
  const comprehensive = (r: { name: string }) => (/comprehensive/i.test(r.name) ? 1 : 0);
  return pages.sort((a, b) => comprehensive(a) - comprehensive(b)).map((r) => r.file);
}

const SCALES: Record<string, number> = { thousands: 1e3, millions: 1e6, billions: 1e9 };

export interface Statement {
  prefix: string;
  /** The tag of the tax expense and of the pre-tax income. */
  tax: string;
  pretax: string;
}

/** The table row of a tagged figure on a rendered statement, or null. */
function rowOf(html: string, prefix: string, tag: string): string | null {
  const at = html.indexOf(`'defref_${prefix}_${tag}'`);
  if (at < 0) return null;
  return html.slice(html.lastIndexOf('<tr', at), html.indexOf('</tr>', at) + 5);
}

/** Whether a row prints every figure. Signs aside: a statement may print tax as a deduction. */
function shows(row: string, figures: readonly number[], scale: number): boolean {
  const cells = [...row.matchAll(/<td class="nump?">([\s\S]*?)<\/td>/g)].map((m) =>
    Number(textOfHtml(m[1] as string).replace(/[^\d.]/g, '')),
  );
  return figures.every((f) => cells.some((c) => Math.abs(c * scale - Math.abs(f)) < 1));
}

/**
 * The statement's heading and its two rows, which must show the tagged figures. Null when the page has
 * no such rows. Pre-tax income may carry another tag here than in the tax note (Costco): then the row
 * that prints the same figures is it.
 */
export function statementPassages(
  html: string,
  t: Statement,
  years: readonly TaxYear[],
): { title: string; passages: string[] } | null {
  const start = html.indexOf('<table class="report"');
  if (start < 0) return null;
  const heading = textOfHtml(html.slice(start, html.indexOf('<tr class="r', start)));
  const unit = [...heading.matchAll(/(\S+) in (Thousands|Millions|Billions)/gi)].find(
    (m) => !/^shares$/i.test(m[1] as string),
  );
  const scale = SCALES[(unit?.[2] ?? '').toLowerCase()] ?? 1;
  const pretaxFigures = years.map((y) => y.pretax);
  const tax = rowOf(html, t.prefix, t.tax);
  const pretax =
    rowOf(html, t.prefix, t.pretax) ??
    (html.match(/<tr class="r[\s\S]*?<\/tr>/g) ?? []).find((r) => shows(r, pretaxFigures, scale));
  if (!pretax || !tax) return null;
  for (const [row, figures] of [
    [pretax, pretaxFigures],
    [tax, years.map((y) => y.tax)],
  ] as const) {
    if (!shows(row, figures, scale)) {
      throw new SchemaValidationError(
        `The statement doesn't show ${figures.join(', ')}: "${textOfHtml(row)}".`,
      );
    }
  }
  const passages = [heading, textOfHtml(pretax), textOfHtml(tax)];
  assertVerbatim(textOfHtml(html), passages);
  return { title: heading.split(' - ')[0] as string, passages };
}

export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  company: { slug: string };
  matchedOn: string;
  statement: Statement;
  /** The two company-concept responses as fetched. */
  concepts: { tax: string; pretax: string };
  page: { url: string; html: string };
}

export const isEnvelope = (body: string): boolean =>
  body.startsWith(`{"format":"${ENVELOPE_FORMAT}"`);

export interface TaxRecords {
  document: RecordInputOf<'document'>;
  evidence: RecordInputOf<'company_evidence'>;
  years: TaxYear[];
  rate: number | null;
}

export function recordsOf(env: Envelope, fetchedAt: string): TaxRecords {
  const tax = annualFigures(env.concepts.tax);
  const pretax = tax && annualFigures(env.concepts.pretax, tax.accession);
  if (!tax || !pretax) throw new SchemaValidationError('The stored SEC figures have no full year.');
  const years = taxYears(tax, pretax);
  const { signal, rate } = taxRateSignal(years);
  const statement = statementPassages(env.page.html, env.statement, years);
  if (!statement) throw new SchemaValidationError('The stored page is not the income statement.');
  const { title, passages } = statement;
  const prov = {
    source_key: SEC_XBRL_KEY,
    source_url: env.page.url,
    fetched_at: fetchedAt,
    method: 'api' as const,
    method_version: SEC_XBRL_METHOD_VERSION,
  };
  return {
    document: filingDocument({
      url: env.page.url,
      title: `${tax.entityName} ${tax.form} for ${years[0]?.end}: ${title}`,
      accession: tax.accession,
      filedOn: tax.filedOn,
      prov,
    }),
    evidence: {
      document_url_normalized: env.page.url,
      company_slug: env.company.slug,
      category: 'politics_tax',
      // Audited figures count as independent (RUBRIC §1).
      origin: 'independent',
      counted_as: 'sec-tax-rate',
      signal,
      passages,
      matched_on: env.matchedOn,
      ...prov,
    },
    years,
    rate,
  };
}
