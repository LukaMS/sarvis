// SBTi climate targets as evidence (SOURCES.md S33, P7.39): environment.
//
//   plan  the scoring list's companies that have an LEI or ISIN (identifiers.ts)
//   file  the dashboard's "data by company" workbook, updated every Thursday (downloaded to the dump
//         cache, so an unchanged file costs one conditional request). The rows that are ours are stored
//         together, whole, in one envelope.
//
// The terms allow non-commercial use with the credit "Science Based Targets initiative" and a link
// (D-173), so this source has to go if Sarvis becomes commercial.
import { readFile } from 'node:fs/promises';

import { getServiceClient } from '../../../db/client.ts';
import type { FetchResult, ParseResult, RawPayload, Source, SourceEvent } from '../../source.ts';
import { type EvidenceCompany, type EvidenceTarget, loadEvidenceTargets } from '../companies.ts';
import { type StoredEvidence, goneFrom, isStored, loadStoredEvidence } from '../stored.ts';
import { readXlsxTable } from '../xlsx.ts';
import { IDENTIFIERS, type Identifiers } from './identifiers.ts';
import {
  ENVELOPE_FORMAT,
  type Envelope,
  SBTI_FILE,
  SBTI_JOB,
  SBTI_KEY,
  SBTI_VERSION,
  assertColumns,
  isEnvelope,
  matchRows,
  recordsOf,
} from './map.ts';

export { SBTI_JOB, SBTI_KEY, SBTI_VERSION } from './map.ts';

export interface SbtiStep {
  companies: EvidenceCompany[];
  /** Slugs of the scoring list the catalog doesn't show. */
  missing: string[];
}

export interface SbtiSourceOptions {
  file?: string;
  identifiers?: Readonly<Record<string, Identifiers>>;
  loadTargets?: (limit: number | null) => Promise<{ targets: EvidenceTarget[]; missing: string[] }>;
  loadStored?: (companies: readonly EvidenceCompany[]) => Promise<StoredEvidence>;
}

export function createSbtiSource(options: SbtiSourceOptions = {}): Source<'document', SbtiStep> {
  const file = options.file ?? SBTI_FILE;
  const identifiers = options.identifiers ?? IDENTIFIERS;
  const loadTargets =
    options.loadTargets ?? ((limit) => loadEvidenceTargets(getServiceClient(), limit));
  const loadStored =
    options.loadStored ??
    ((companies) => loadStoredEvidence(getServiceClient(), SBTI_KEY, companies));

  return {
    key: SBTI_KEY,
    job: SBTI_JOB,
    version: SBTI_VERSION,
    recordKind: 'document',
    capabilities: {
      supportsDelta: false,
      supportsDeactivation: false,
      storeSpecificPricing: false,
      // A sample counts top parents, not records.
      samplesItself: true,
      changesOnly: true,
    },

    async plan(ctx) {
      const { targets, missing } = await loadTargets(ctx.sampleSize);
      const companies = targets.flatMap((t) => t.companies.filter((c) => identifiers[c.slug]));
      return companies.length > 0 ? [{ companies, missing }] : [];
    },

    async fetch({ companies, missing }, ctx): Promise<FetchResult<SbtiStep>> {
      const stored = await loadStored(companies);
      const dump = await ctx.http.download(file);
      const rows = readXlsxTable(await readFile(dump.path));
      assertColumns(rows);
      const { matches, rejected, without } = matchRows(companies, rows, identifiers);
      const env: Envelope = {
        format: ENVELOPE_FORMAT,
        file: { url: file, sha256: dump.sha256, lastModified: dump.lastModified },
        matches,
      };
      const { documents, evidence } = recordsOf(env, dump.fetchedAt);
      const gone = goneFrom(stored, evidence);
      const events: SourceEvent[] = [
        {
          severity: missing.length > 0 ? 'warn' : 'info',
          eventType: 'sbti_read',
          message:
            `${rows.length} companies in the file (${dump.lastModified ?? 'undated'}). Of ${companies.length} ` +
            `looked up, ${evidence.length} joined and ${without.length} not in it. ` +
            `Not in the catalog: ${missing.length}.`,
          details: { without, missing },
        },
        ...rejected.map((r): SourceEvent => ({
          severity: 'warn',
          eventType: 'sbti_not_matched',
          message: `${r.company}: "${r.row}" isn't joined: ${r.reason}.`,
          details: r,
        })),
        ...(gone.length > 0
          ? [
              {
                severity: 'warn' as const,
                eventType: 'sbti_gone',
                message: `${gone.length} stored rows are no longer in the file.`,
                details: { gone },
              },
            ]
          : []),
      ];
      return {
        response: {
          body: JSON.stringify(env),
          fetchedAt: dump.fetchedAt,
          url: file,
          status: 200,
          contentType: 'application/json',
        },
        dump: { url: dump.url, sha256: dump.sha256, fetchedAt: dump.fetchedAt },
        skipRaw: isStored(stored, documents, evidence),
        events,
      };
    },

    parse(raw: RawPayload): ParseResult {
      if (!isEnvelope(raw.body)) return { records: [], batches: [] };
      const { documents, evidence } = recordsOf(JSON.parse(raw.body) as Envelope, raw.fetchedAt);
      return {
        records: documents,
        batches: evidence.length > 0 ? [{ kind: 'company_evidence', records: evidence }] : [],
      };
    },
  };
}
