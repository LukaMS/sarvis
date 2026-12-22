// Legal proceedings of a 10-K as evidence (SOURCES.md S58, P7.17), in any category they touch.
//
//   plan     the scoring list's top parents with a CIK (sec.ts)
//   company  the submissions JSON (which 10-K is the newest), then the 10-K itself, stored whole. A
//            company that files no 10-K (20-F filers, companies with only an ADR) is reported.
//
// SEC asks for a declared User-Agent with an email and refuses one with a URL (`email_only`, D-074).
import { getServiceClient } from '../../../db/client.ts';
import { SchemaValidationError } from '../../../errors.ts';
import { SEC_DATA, SEC_WWW, latestFiling, submissionsUrl } from '../../sec-edgar/map.ts';
import type { FetchResult, ParseResult, RawPayload, Source, SourceEvent } from '../../source.ts';
import { loadEvidenceTargets } from '../companies.ts';
import type { SecSourceOptions } from '../sec-xbrl/index.ts';
import { type Filer, filersOf, filingFolder, matchedOnCik } from '../sec.ts';
import { type StoredEvidence, isStored, loadStoredEvidence } from '../stored.ts';
import {
  ENVELOPE_FORMAT,
  type Envelope,
  SEC_10K_JOB,
  SEC_10K_KEY,
  SEC_10K_VERSION,
  isEnvelope,
  recordsOf,
} from './map.ts';

export { SEC_10K_JOB, SEC_10K_KEY, SEC_10K_VERSION } from './map.ts';

export function createSec10kSource(options: SecSourceOptions = {}): Source<'document', Filer> {
  const www = options.www ?? SEC_WWW;
  const data = options.data ?? SEC_DATA;
  const now = options.now ?? (() => new Date());
  const loadTargets =
    options.loadTargets ?? ((limit) => loadEvidenceTargets(getServiceClient(), limit));
  const loadStored =
    options.loadStored ??
    ((companies) => loadStoredEvidence(getServiceClient(), SEC_10K_KEY, companies));
  let stored: StoredEvidence = new Map();
  /** What plan() found, reported with the first fetch: only a fetch can write to the run's log. */
  let planned: SourceEvent | null = null;

  return {
    key: SEC_10K_KEY,
    job: SEC_10K_JOB,
    version: SEC_10K_VERSION,
    recordKind: 'document',
    capabilities: {
      supportsDelta: false,
      supportsDeactivation: false,
      storeSpecificPricing: false,
      contact: 'email_only',
      // A sample counts top parents, not records.
      samplesItself: true,
      changesOnly: true,
    },

    async plan(ctx) {
      const { targets, missing } = await loadTargets(ctx.sampleSize);
      const { filers, without } = filersOf(targets);
      stored = await loadStored(filers.map((f) => f.company));
      planned = {
        severity: missing.length > 0 ? 'warn' : 'info',
        eventType: 'sec_10k_plan',
        message:
          `${targets.length} top parents: ${filers.length} with a CIK, ${without.length} without. ` +
          `Not in the catalog: ${missing.length}.`,
        details: { without_cik: without, missing },
      };
      ctx.log.info(planned.message, planned.details);
      return filers;
    },

    async fetch({ company, cik }, ctx): Promise<FetchResult<Filer>> {
      const events: SourceEvent[] = planned ? [planned] : [];
      planned = null;
      const submissions = await ctx.http.request({ url: submissionsUrl(cik, data) });
      const outcome = latestFiling(submissions.body, now());
      if (outcome.status !== 'ok') {
        events.push({
          severity: 'info',
          eventType: 'sec_10k_none',
          message: `${company.slug}: no 10-K to read (${outcome.status}).`,
          details: { company: company.slug, cik, ...outcome },
        });
        return {
          response: {
            body: '{}',
            fetchedAt: submissions.fetchedAt,
            url: submissions.url,
            status: submissions.status,
            contentType: 'application/json',
          },
          skipRaw: true,
          events,
        };
      }
      const { filing } = outcome;
      if (!filing.primaryDocument) {
        throw new SchemaValidationError(`${company.slug}: ${filing.accession} names no document.`);
      }
      const url = `${filingFolder(cik, filing.accession, www)}${filing.primaryDocument}`;
      const res = await ctx.http.request({ url });
      const env: Envelope = {
        format: ENVELOPE_FORMAT,
        company: { slug: company.slug },
        matchedOn: matchedOnCik(cik, filing.filerName),
        filing,
        page: { url, html: res.body },
      };
      const { documents, evidence, notes } = recordsOf(env, res.fetchedAt);
      events.push({
        severity: 'info',
        eventType: 'sec_10k_read',
        message:
          `${company.slug}: ${filing.form} filed ${filing.filedOn}, Item 3` +
          `${notes.length > 0 ? ` and Note ${notes.join(', ')}` : ''}: ` +
          `${evidence.map((e) => `${e.category} ${e.passages.length}`).join(', ') || 'no matter in a rubric category'}.`,
        details: { company: company.slug, accession: filing.accession },
      });
      return {
        response: {
          body: JSON.stringify(env),
          fetchedAt: res.fetchedAt,
          url,
          status: res.status,
          contentType: 'application/json',
        },
        // Nothing to keep when the filing gives no evidence, or gives what is stored already.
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
