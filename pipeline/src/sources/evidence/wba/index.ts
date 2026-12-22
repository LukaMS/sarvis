// WBA benchmark scores as evidence (SOURCES.md S35, P7.16): environment, labour and human rights.
//
//   plan     the scoring list's companies and their subsidiaries; WBA's sitemap (every company page);
//            a step per page whose slug reads like one of a company's names
//   company  the page. When its website and name are the company's, its benchmark tabs too (rank and
//            measurement areas), all stored as one envelope. A page that isn't the company's is
//            reported and dropped.
//
// A run stores and writes nothing for a company whose evidence hasn't changed (`changesOnly`). The site's
// terms put its work under CC BY 4.0; robots.txt allows the pages and the tabs.
import { getServiceClient } from '../../../db/client.ts';
import type { FetchResult, ParseResult, RawPayload, Source, SourceEvent } from '../../source.ts';
import { type EvidenceCompany, type EvidenceTarget, loadEvidenceTargets } from '../companies.ts';
import { type StoredEvidence, isStored, loadStoredEvidence } from '../stored.ts';
import {
  BENCHMARKS,
  ENVELOPE_FORMAT,
  type Envelope,
  WBA_JOB,
  WBA_KEY,
  WBA_SITE,
  WBA_VERSION,
  candidatesFor,
  companySlugsOf,
  companyUrl,
  isEnvelope,
  matchPage,
  parseEnvelope,
  readPage,
  recordsOf,
  sitemapUrl,
  tabHtml,
  tabUrl,
} from './map.ts';

export { WBA_JOB, WBA_KEY, WBA_VERSION } from './map.ts';

export interface WbaStep {
  company: EvidenceCompany;
  /** The page's slug at WBA. */
  page: string;
}

export interface WbaSourceOptions {
  site?: string;
  /** The companies to look up. Defaults to the scoring list (loadEvidenceTargets). */
  loadTargets?: (limit: number | null) => Promise<{ targets: EvidenceTarget[]; missing: string[] }>;
  loadStored?: (companies: readonly EvidenceCompany[]) => Promise<StoredEvidence>;
}

export function createWbaSource(options: WbaSourceOptions = {}): Source<'document', WbaStep> {
  const site = options.site ?? WBA_SITE;
  const loadTargets =
    options.loadTargets ?? ((limit) => loadEvidenceTargets(getServiceClient(), limit));
  const loadStored =
    options.loadStored ??
    ((companies) => loadStoredEvidence(getServiceClient(), WBA_KEY, companies));
  let stored: StoredEvidence = new Map();
  /** What plan() found, reported with the first fetch: only a fetch can write to the run's log. */
  let planned: SourceEvent | null = null;

  return {
    key: WBA_KEY,
    job: WBA_JOB,
    version: WBA_VERSION,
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
      stored = await loadStored(companies);
      const slugs = companySlugsOf((await ctx.http.request({ url: sitemapUrl(site) })).body);
      const steps = companies.flatMap((company) =>
        candidatesFor(company, slugs).map((page) => ({ company, page })),
      );
      const found = new Set(steps.map((s) => s.company.slug));
      const without = targets
        .filter((t) => !t.companies.some((c) => found.has(c.slug)))
        .map((t) => t.top);
      planned = {
        severity: missing.length > 0 ? 'warn' : 'info',
        eventType: 'wba_plan',
        message:
          `${targets.length} top parents with ${companies.length - targets.length} subsidiaries; ` +
          `${steps.length} pages to read. No page for ${without.length}. Not in the catalog: ${missing.length}.`,
        details: { without_page: without, missing },
      };
      ctx.log.info(planned.message, planned.details);
      return steps;
    },

    async fetch(step, ctx): Promise<FetchResult<WbaStep>> {
      const { company } = step;
      const events: SourceEvent[] = planned ? [planned] : [];
      planned = null;
      const url = companyUrl(step.page, site);
      const res = await ctx.http.request({ url });
      const page = readPage(res.body);
      const match = matchPage(company, page);
      const response = { fetchedAt: res.fetchedAt, url, status: res.status };
      if ('mismatch' in match) {
        events.push({
          severity: 'warn',
          eventType: 'wba_not_matched',
          message: `${company.slug}: /company/${step.page} looks like it but isn't joined (${match.mismatch}).`,
          details: { company: company.slug, page: step.page, reason: match.mismatch },
        });
        return {
          response: { ...response, body: '{}', contentType: 'application/json' },
          skipRaw: true,
          events,
        };
      }

      const tabs: Envelope['tabs'] = [];
      for (const b of BENCHMARKS) {
        const tid = page.tabs.get(b.name);
        if (!tid || !page.nid) continue;
        const tab = tabUrl(page.nid, tid, site);
        const got = await ctx.http.request({ url: tab });
        tabs.push({ benchmark: b.name, url: tab, html: tabHtml(got.body) });
      }
      const env: Envelope = {
        format: ENVELOPE_FORMAT,
        company: { slug: company.slug },
        matchedOn: match.matchedOn,
        page: { url, html: res.body },
        tabs,
      };
      const { documents, evidence } = recordsOf(env, res.fetchedAt);
      if (evidence.length === 0) {
        events.push({
          severity: 'info',
          eventType: 'wba_no_score',
          message: `${company.slug}: its page has no score in a benchmark the rubric uses.`,
        });
      }
      return {
        response: { ...response, body: JSON.stringify(env), contentType: 'application/json' },
        skipRaw: isStored(stored, documents, evidence),
        events,
      };
    },

    parse(raw: RawPayload): ParseResult {
      if (!isEnvelope(raw.body)) return { records: [], batches: [] };
      const { documents, evidence } = recordsOf(parseEnvelope(raw.body), raw.fetchedAt);
      // Documents first: the evidence names its document by URL.
      return {
        records: documents,
        batches: evidence.length > 0 ? [{ kind: 'company_evidence', records: evidence }] : [],
      };
    },
  };
}
