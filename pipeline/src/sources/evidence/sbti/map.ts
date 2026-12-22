// The SBTi target dashboard's "data by company" file (SOURCES.md S33, P7.39): the pure parts. Which row is a
// company's, and the evidence it gives. Only the matched rows are stored, whole, in one envelope per run;
// the file itself (16,000 companies) is not ours to keep.
import type { RecordInputOf } from '@sarvis/core';

import { SchemaValidationError } from '../../../errors.ts';
import { type EvidenceCompany, looseNameKey } from '../companies.ts';
import { TARGET_STATUSES, type TargetStatus, targetSignal } from '../signals.ts';
import { PASSAGE_TARGET_CHARS, leadingSentences } from '../text.ts';
import { serialDate } from '../xlsx.ts';
import type { Identifiers } from './identifiers.ts';

export const SBTI_KEY = 'sbti';
export const SBTI_JOB = 'sbti-targets';
export const SBTI_VERSION = '1.0.0';
export const SBTI_METHOD_VERSION = `${SBTI_KEY}@${SBTI_VERSION}`;
export const SBTI_FILE =
  'https://files.sciencebasedtargets.org/production/files/companies-excel.xlsx';
export const SBTI_DASHBOARD = 'https://sciencebasedtargets.org/target-dashboard';
export const ENVELOPE_FORMAT = 'sarvis-sbti/1';

const STATUS_COLUMNS = ['near_term_status', 'long_term_status', 'net_zero_status'] as const;
/** The cells quoted, in this order, as `column: value`. */
const QUOTED_COLUMNS = [
  'company_name',
  'near_term_status',
  'near_term_target_classification',
  'near_term_target_year',
  'long_term_status',
  'long_term_target_year',
  'net_zero_status',
  'net_zero_year',
  'status_reason',
] as const;
const NEEDED = [
  ...QUOTED_COLUMNS,
  'sbti_id',
  'isin',
  'lei',
  'full_target_language',
  'date_updated',
] as const;

/** A row of the file: column name → value. */
export type SbtiRow = Record<string, string>;

export interface MatchedRow {
  company: string;
  matchedOn: string;
  row: SbtiRow;
}

export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  file: { url: string; sha256: string; lastModified: string | null };
  matches: MatchedRow[];
}

/** Throws when the file no longer has the columns read here. */
export function assertColumns(rows: readonly SbtiRow[]): void {
  const first = rows[0];
  if (!first) throw new SchemaValidationError('The SBTi file has no rows.');
  const missing = NEEDED.filter((c) => !(c in first));
  if (missing.length > 0) {
    throw new SchemaValidationError(`The SBTi file has no column ${missing.join(', ')}.`);
  }
}

export interface MatchOutcome {
  matches: MatchedRow[];
  /** Rows that look like a company's but aren't joined, and why. */
  rejected: { company: string; row: string; reason: string }[];
  /** Companies with no row at all. */
  without: string[];
}

/**
 * A row is a company's when its LEI or ISIN is the company's *and* its name is one of the company's. The
 * name alone is never enough, and neither is the key: SBTi's row for McCain Foods has Danone's ISIN.
 */
export function matchRows(
  companies: readonly EvidenceCompany[],
  rows: readonly SbtiRow[],
  identifiers: Readonly<Record<string, Identifiers>>,
): MatchOutcome {
  const out: MatchOutcome = { matches: [], rejected: [], without: [] };
  for (const company of companies) {
    const ids = identifiers[company.slug];
    if (!ids) continue;
    const names = new Set([...company.names, ...(ids.as ? [ids.as] : [])].map(looseNameKey));
    const found: MatchedRow[] = [];
    let looked = 0;
    for (const row of rows) {
      const name = row.company_name as string;
      const keys = [
        ...(ids.lei && row.lei?.trim() === ids.lei ? [`lei: ${ids.lei}`] : []),
        ...(ids.isin && row.isin?.trim() === ids.isin ? [`isin: ${ids.isin}`] : []),
      ];
      const named = names.has(looseNameKey(name));
      if (keys.length === 0 && !named) continue;
      looked++;
      if (keys.length > 0 && named) {
        found.push({
          company: company.slug,
          matchedOn: [...keys, `name: ${name}`].join('; ').slice(0, 300),
          row,
        });
        continue;
      }
      out.rejected.push({
        company: company.slug,
        row: `${name} (SBTi ID ${row.sbti_id})`,
        reason: named
          ? `the name fits, but its LEI is ${row.lei || 'empty'} and its ISIN ${row.isin || 'empty'}`
          : `${keys.join(' and ')} fits, but the name is not one of ours`,
      });
    }
    if (found.length > 1) {
      throw new SchemaValidationError(
        `${company.slug}: SBTi has ${found.length} rows with its key and name.`,
      );
    }
    if (found[0]) out.matches.push(found[0]);
    else if (looked === 0) out.without.push(company.slug);
  }
  return out;
}

export const isEnvelope = (body: string): boolean =>
  body.startsWith(`{"format":"${ENVELOPE_FORMAT}"`);

/** The dashboard, with the row's id: SBTi has no page per company, so a reader searches it by name. */
export const rowUrl = (sbtiId: string): string => `${SBTI_DASHBOARD}?sbti_id=${sbtiId}`;

/** The row's statuses, checked against the words the rubric's table was written for. */
function statusesOf(row: SbtiRow): TargetStatus[] {
  return STATUS_COLUMNS.flatMap((column) => {
    const value = row[column] as string;
    if (value === '') return [];
    if (!(TARGET_STATUSES as readonly string[]).includes(value)) {
      throw new SchemaValidationError(
        `SBTi gives ${row.company_name} an unknown ${column}: ${value}`,
      );
    }
    return [value as TargetStatus];
  });
}

export interface SbtiRecords {
  documents: RecordInputOf<'document'>[];
  evidence: RecordInputOf<'company_evidence'>[];
}

/** One document per matched row, with its environment evidence. */
export function recordsOf(env: Envelope, fetchedAt: string): SbtiRecords {
  const prov = {
    source_key: SBTI_KEY,
    source_url: env.file.url,
    fetched_at: fetchedAt,
    method: 'import' as const,
    method_version: SBTI_METHOD_VERSION,
  };
  const out: SbtiRecords = { documents: [], evidence: [] };
  for (const { company, matchedOn, row } of env.matches) {
    const signal = targetSignal(statusesOf(row));
    if (signal === null) continue;
    if (!/^\d+$/.test(row.sbti_id as string)) {
      throw new SchemaValidationError(`SBTi gives ${row.company_name} no id: "${row.sbti_id}"`);
    }
    // SBTi's `date_updated` is the day the company's newest target or commitment was published; it gives no
    // date for a removal, which is later. The file's own date is new every week, so it would make the same
    // evidence look new and have every company scored again.
    const published = serialDate(row.date_updated as string);
    const url = rowUrl(row.sbti_id as string);
    const cells = QUOTED_COLUMNS.filter((c) => row[c] !== '')
      .map((c) => `${c}: ${row[c]}`)
      .join('; ');
    const target = (row.full_target_language as string).replace(/\s+/g, ' ').trim();
    out.documents.push({
      url,
      url_normalized: url,
      kind: 'report',
      title: `${row.company_name}: SBTi target status (newest target or commitment published ${published})`,
      publisher: 'Science Based Targets initiative',
      domain: new URL(url).hostname,
      published_at: `${published}T00:00:00Z`,
      language: 'en',
      ...prov,
    });
    out.evidence.push({
      document_url_normalized: url,
      company_slug: company,
      category: 'environment',
      origin: 'independent',
      counted_as: SBTI_KEY,
      signal,
      passages: [
        cells,
        ...(target ? [leadingSentences(target, PASSAGE_TARGET_CHARS - cells.length)] : []),
      ],
      matched_on: matchedOn,
      ...prov,
    });
  }
  return out;
}
