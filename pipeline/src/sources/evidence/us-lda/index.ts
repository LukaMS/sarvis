// US lobbying filings as evidence (SOURCES.md S57, P7.40): politics and tax, as context.
//
//   plan     the filers (filers.ts) whose company is on the scoring list or under it
//   filings  one request per company for its reports of the last full year, so the evidence changes once a
//            year (and when a report is amended), not every quarter
//
// LDA.gov allows 15 anonymous requests a minute and asks for 4 seconds between them; the sources row has
// that rate. Its terms ask for a statement next to the data (SOURCES.md S57).
import { getServiceClient } from '../../../db/client.ts';
import { SchemaValidationError } from '../../../errors.ts';
import type { FetchResult, ParseResult, RawPayload, Source } from '../../source.ts';
import { type EvidenceCompany, type EvidenceTarget, loadEvidenceTargets } from '../companies.ts';
import { type StoredEvidence, goneFrom, isStored, loadStoredEvidence } from '../stored.ts';
import { LDA_FILERS, type LdaFiler } from './filers.ts';
import {
  ENVELOPE_FORMAT,
  type Envelope,
  type Filing,
  LDA_API,
  LDA_JOB,
  LDA_KEY,
  LDA_VERSION,
  filingsOf,
  filingsUrl,
  isEnvelope,
  parsePage,
  recordsOf,
  reportYear,
} from './map.ts';

export { LDA_JOB, LDA_KEY, LDA_VERSION } from './map.ts';

/** 25 filings a page; a company has 4 to 30 a year. */
const MAX_PAGES = 5;

export interface LdaStep {
  filer: LdaFiler;
  year: number;
}

export interface LdaSourceOptions {
  api?: string;
  filers?: readonly LdaFiler[];
  now?: () => Date;
  loadTargets?: (limit: number | null) => Promise<{ targets: EvidenceTarget[]; missing: string[] }>;
  loadStored?: (companies: readonly EvidenceCompany[]) => Promise<StoredEvidence>;
}

export function createLdaSource(options: LdaSourceOptions = {}): Source<'document', LdaStep> {
  const api = options.api ?? LDA_API;
  const loadTargets =
    options.loadTargets ?? ((limit) => loadEvidenceTargets(getServiceClient(), limit));
  const loadStored =
    options.loadStored ??
    ((companies) => loadStoredEvidence(getServiceClient(), LDA_KEY, companies));
  let stored: StoredEvidence = new Map();

  return {
    key: LDA_KEY,
    job: LDA_JOB,
    version: LDA_VERSION,
    recordKind: 'document',
    capabilities: {
      supportsDelta: false,
      supportsDeactivation: false,
      storeSpecificPricing: false,
      // A sample counts top parents, not records.
      samplesItself: true,
      changesOnly: true,
    },
    // The minute's allowance is back within a minute.
    throttle: { maxRetryAfterMs: 120_000, missingRetryAfterMs: 60_000 },

    async plan(ctx) {
      const { targets } = await loadTargets(ctx.sampleSize);
      const companies = targets.flatMap((t) => t.companies);
      const slugs = new Set(companies.map((c) => c.slug));
      const year = reportYear((options.now ?? (() => new Date()))());
      stored = await loadStored(companies);
      return (options.filers ?? LDA_FILERS)
        .filter((f) => slugs.has(f.company) && year >= (f.since ?? 0))
        .map((filer) => ({ filer, year }));
    },

    async fetch({ filer, year }, ctx): Promise<FetchResult<LdaStep>> {
      const url = filingsUrl(filer, year, api);
      const found: Filing[] = [];
      let fetchedAt = '';
      let next: string | null = url;
      for (let page = 0; next !== null; page++) {
        if (page === MAX_PAGES) {
          throw new SchemaValidationError(
            `${filer.company}: more than ${MAX_PAGES} pages of filings.`,
          );
        }
        const res = await ctx.http.request({ url: next });
        fetchedAt ||= res.fetchedAt;
        const read = parsePage(res.body);
        found.push(...read.filings);
        next = read.next;
      }
      const env: Envelope = {
        format: ENVELOPE_FORMAT,
        company: filer.company,
        year,
        url,
        query: filer.query,
        filings: filingsOf(filer, found),
      };
      const { documents, evidence } = recordsOf(env, fetchedAt);
      const older = goneFrom(stored, evidence).filter((k) => k.startsWith(`${filer.company}:`));
      return {
        response: {
          body: JSON.stringify(env),
          fetchedAt,
          url,
          status: 200,
          contentType: 'application/json',
        },
        skipRaw: isStored(stored, documents, evidence),
        events: [
          {
            severity: env.filings.length === 0 ? 'warn' : 'info',
            eventType: 'us_lda_read',
            message:
              `${filer.company}: ${env.filings.length} quarterly reports of ${year} kept of ${found.length}.` +
              (older.length > 0 ? ' An older year stays stored.' : ''),
            details: { company: filer.company, url, older },
          },
        ],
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
