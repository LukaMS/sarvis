// What the two SEC evidence sources share (SOURCES.md S58, S59): whose filings are read, and how a page of
// a filing becomes a document. A 10-K is consolidated, so it speaks for the whole group: only the top
// parent's is read. A subsidiary that filed for itself did so before the parent owned it (Kellanova,
// Whole Foods Market), and conduct of that time isn't the parent's (RUBRIC §1).
import type { RecordInputOf } from '@sarvis/core';

import { SEC_WWW } from '../sec-edgar/map.ts';
import type { EvidenceCompany, EvidenceTarget } from './companies.ts';

/**
 * CIKs the catalog doesn't hold yet, read from https://www.sec.gov/files/company_tickers.json on
 * 2026-12-22 with the name SEC gives. `companies.sec_cik` wins; remove a line once the row has it.
 */
const MISSING_CIKS: Readonly<Record<string, string>> = {
  'unilever-2': '0000217410', // UNILEVER PLC
  'restaurant-brands-international': '0001618756', // Restaurant Brands International Inc.
  'the-magnum-ice-cream-company': '0002071668', // Magnum Ice Cream Co N.V.
  'keurig-dr-pepper': '0001418135', // Keurig Dr Pepper Inc.
};

export interface Filer {
  company: EvidenceCompany;
  /** Ten digits. */
  cik: string;
}

/** The top parents with a CIK, in the list's order, and the slugs of those without. */
export function filersOf(targets: readonly EvidenceTarget[]): {
  filers: Filer[];
  without: string[];
} {
  const filers: Filer[] = [];
  const without: string[] = [];
  for (const { top, companies } of targets) {
    const company = companies.find((c) => c.slug === top);
    const cik = company?.cik ?? MISSING_CIKS[top];
    if (company && cik) filers.push({ company, cik: cik.padStart(10, '0') });
    else without.push(top);
  }
  return { filers, without };
}

export const matchedOnCik = (cik: string, secName: string): string =>
  `cik: ${cik}; SEC name: ${secName}`.slice(0, 300);

/** The folder of a filing's files, with a slash at the end. */
export const filingFolder = (cik: string, accession: string, www = SEC_WWW): string =>
  `${www}/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, '')}/`;

/** A page of a filing as a document. */
export function filingDocument(d: {
  url: string;
  title: string;
  accession: string;
  filedOn: string;
  prov: Pick<
    RecordInputOf<'document'>,
    'source_key' | 'source_url' | 'fetched_at' | 'method' | 'method_version'
  >;
}): RecordInputOf<'document'> {
  return {
    url: d.url,
    url_normalized: d.url,
    kind: 'sec_filing',
    title: d.title.slice(0, 500),
    publisher: 'U.S. Securities and Exchange Commission',
    domain: new URL(d.url).hostname,
    published_at: `${d.filedOn}T00:00:00Z`,
    language: 'en',
    sec_accession: d.accession,
    sec_filed_on: d.filedOn,
    ...d.prov,
  };
}
