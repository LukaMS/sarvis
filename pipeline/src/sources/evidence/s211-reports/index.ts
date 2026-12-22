// Supply Chains Act (S-211) reports as evidence (SOURCES.md S42, P7.40): labour and human rights, as the
// company's own claim.
//
//   plan      the filers (filers.ts) whose company is on the scoring list or under it
//   register  the yearly collections on open.canada.ca (one CSV a year; its Crawl-delay is 20 s), and in
//             them each filer's reports
//   report    the newest report's PDF. One that is gone, or is a scan without text, gives way to the
//             next older one.
//
// Only the text of a report is stored, never the PDF. It is quoted to the scorer, not published.
import { readFile } from 'node:fs/promises';

import { getServiceClient } from '../../../db/client.ts';
import { NotFoundError } from '../../../errors.ts';
import type { FetchResult, ParseResult, RawPayload, Source, SourceEvent } from '../../source.ts';
import { type EvidenceCompany, type EvidenceTarget, loadEvidenceTargets } from '../companies.ts';
import { hasText, pdfPages } from '../pdf.ts';
import { type StoredEvidence, goneFrom, isStored, loadStoredEvidence } from '../stored.ts';
import { S211_FILERS, type S211Filer } from './filers.ts';
import {
  ENVELOPE_FORMAT,
  type Envelope,
  OPEN_CANADA,
  type Report,
  S211_JOB,
  S211_KEY,
  S211_VERSION,
  collectionsOf,
  decodeCsv,
  isEnvelope,
  recordsOf,
  reportsIn,
  reportsOf,
  searchUrl,
} from './map.ts';

export { S211_JOB, S211_KEY, S211_VERSION } from './map.ts';

export type S211Step =
  | { kind: 'register'; filers: S211Filer[]; missing: string[] }
  /** `reports`: the filer's, the one to read first. */
  | { kind: 'report'; filer: S211Filer; reports: Report[] };

export interface S211SourceOptions {
  base?: string;
  filers?: readonly S211Filer[];
  loadTargets?: (limit: number | null) => Promise<{ targets: EvidenceTarget[]; missing: string[] }>;
  loadStored?: (companies: readonly EvidenceCompany[]) => Promise<StoredEvidence>;
  readPdf?: (bytes: Uint8Array) => Promise<string[]>;
}

export function createS211Source(options: S211SourceOptions = {}): Source<'document', S211Step> {
  const base = options.base ?? OPEN_CANADA;
  const all = options.filers ?? S211_FILERS;
  const readPdf = options.readPdf ?? pdfPages;
  const loadTargets =
    options.loadTargets ?? ((limit) => loadEvidenceTargets(getServiceClient(), limit));
  const loadStored =
    options.loadStored ??
    ((companies) => loadStoredEvidence(getServiceClient(), S211_KEY, companies));
  let stored: StoredEvidence = new Map();

  /** An answer that gives no records and isn't kept. */
  const nothing = (url: string, events: SourceEvent[], next: S211Step[] = []) => ({
    response: {
      body: '{}',
      fetchedAt: new Date().toISOString(),
      url,
      status: 200,
      contentType: 'application/json',
    },
    skipRaw: true,
    events,
    next,
  });

  return {
    key: S211_KEY,
    job: S211_JOB,
    version: S211_VERSION,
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
      const companies = targets.flatMap((t) => t.companies);
      const slugs = new Set(companies.map((c) => c.slug));
      const filers = all.filter((f) => slugs.has(f.company));
      stored = await loadStored(companies);
      return filers.length > 0 ? [{ kind: 'register', filers, missing }] : [];
    },

    async fetch(step, ctx): Promise<FetchResult<S211Step>> {
      if (step.kind === 'register') {
        const search = await ctx.http.request({ url: searchUrl(base) });
        const collections = collectionsOf(search.body, base);
        const reports: Report[] = [];
        for (const { edition, csv } of collections) {
          const dump = await ctx.http.download(csv);
          reports.push(...reportsIn(edition, decodeCsv(await readFile(dump.path))));
        }
        const next = step.filers.map((filer): S211Step => ({
          kind: 'report',
          filer,
          reports: reportsOf(filer, reports),
        }));
        const without = next.flatMap((s) =>
          s.kind === 'report' && s.reports.length === 0 ? [s.filer.company] : [],
        );
        return nothing(
          search.url,
          [
            {
              severity: step.missing.length + without.length > 0 ? 'warn' : 'info',
              eventType: 's211_register',
              message:
                `${reports.length} reports in the collections of ${collections.map((c) => c.edition).join(', ')}. ` +
                `Of ${step.filers.length} filers, ${without.length} have none under the name we know. ` +
                `Not in the catalog: ${step.missing.length}.`,
              details: { without, missing: step.missing },
            },
          ],
          next.filter((s) => s.kind === 'report' && s.reports.length > 0),
        );
      }

      const { filer, reports } = step;
      const passed: string[] = [];
      for (const report of reports) {
        const label = `${report.edition} ${report.language}`;
        let file;
        try {
          file = await ctx.http.download(report.url);
        } catch (err) {
          if (!(err instanceof NotFoundError)) throw err;
          passed.push(`${label}: not found`);
          continue;
        }
        const pages = await readPdf(await readFile(file.path));
        if (!hasText(pages)) {
          passed.push(`${label}: a scan without text`);
          continue;
        }
        const env: Envelope = {
          format: ENVELOPE_FORMAT,
          company: filer.company,
          author:
            filer.authors.find((a) => report.authors.includes(a)) ?? (filer.authors[0] as string),
          is: filer.is,
          report,
          pdf: { sha256: file.sha256, bytes: file.bytes },
          pages,
        };
        const { documents, evidence } = recordsOf(env, file.fetchedAt);
        const gone = goneFrom(stored, evidence).filter((k) => k.startsWith(`${filer.company}:`));
        return {
          response: {
            body: JSON.stringify(env),
            fetchedAt: file.fetchedAt,
            url: report.url,
            status: 200,
            contentType: 'application/json',
          },
          skipRaw: isStored(stored, documents, evidence),
          events: [
            {
              severity: evidence.length === 0 ? 'warn' : 'info',
              eventType: 's211_read',
              message:
                `${filer.company}: the ${label} report, ${pages.length} pages: ` +
                `${evidence.map((e) => `${e.category} ${e.passages.length}`).join(', ') || 'nothing to quote'}.` +
                (passed.length > 0 ? ` Passed over: ${passed.join('; ')}.` : '') +
                (gone.length > 0 ? ` An older report stays stored.` : ''),
              details: { company: filer.company, url: report.url, passed, gone },
            },
          ],
        };
      }
      return nothing(reports[0]?.url ?? base, [
        {
          severity: 'warn',
          eventType: 's211_unreadable',
          message: `${filer.company}: no report can be read (${passed.join('; ')}).`,
          details: { company: filer.company, passed },
        },
      ]);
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
