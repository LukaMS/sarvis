// SEC XBRL tax rates as evidence (SOURCES.md S59, P7.17): politics and tax.
//
//   plan     the scoring list's top parents with a CIK (sec.ts)
//   company  the tagged income tax and pre-tax income (data.sec.gov), then the income statement of the
//            newest annual report (its FilingSummary.xml names the page). Two to seven requests, stored
//            as one envelope. A company without annual figures is reported and gives nothing.
//
// SEC asks for a declared User-Agent with an email and refuses one with a URL (`email_only`, D-074).
import { getServiceClient } from '../../../db/client.ts';
import { NotFoundError, SchemaValidationError } from '../../../errors.ts';
import type { HttpClient, HttpResponse } from '../../../http/client.ts';
import { SEC_DATA, SEC_WWW } from '../../sec-edgar/map.ts';
import type { FetchResult, ParseResult, RawPayload, Source, SourceEvent } from '../../source.ts';
import { type EvidenceTarget, loadEvidenceTargets } from '../companies.ts';
import { type Filer, filersOf, filingFolder, matchedOnCik } from '../sec.ts';
import { type StoredEvidence, isStored, loadStoredEvidence } from '../stored.ts';
import {
  type AnnualFigures,
  ENVELOPE_FORMAT,
  type Envelope,
  MAX_AGE_YEARS,
  SEC_XBRL_JOB,
  SEC_XBRL_KEY,
  SEC_XBRL_VERSION,
  type Statement,
  type TaxYear,
  TAXONOMIES,
  annualFigures,
  conceptUrl,
  isEnvelope,
  recordsOf,
  statementPages,
  statementPassages,
  taxYears,
} from './map.ts';

export { SEC_XBRL_JOB, SEC_XBRL_KEY, SEC_XBRL_VERSION } from './map.ts';

export interface SecSourceOptions {
  www?: string;
  data?: string;
  /** The companies to look up. Defaults to the scoring list (loadEvidenceTargets). */
  loadTargets?: (limit: number | null) => Promise<{ targets: EvidenceTarget[]; missing: string[] }>;
  loadStored?: (companies: readonly { id: string; slug: string }[]) => Promise<StoredEvidence>;
  now?: () => Date;
}

/** The response, or null when SEC has no such file (a tag the company never used). */
async function found(http: HttpClient, url: string): Promise<HttpResponse | null> {
  try {
    return await http.request({ url });
  } catch (err) {
    if (err instanceof NotFoundError) return null;
    throw err;
  }
}

interface Figures {
  statement: Statement;
  tax: AnnualFigures;
  years: TaxYear[];
  bodies: Envelope['concepts'];
}

export function createSecXbrlSource(options: SecSourceOptions = {}): Source<'document', Filer> {
  const www = options.www ?? SEC_WWW;
  const data = options.data ?? SEC_DATA;
  const now = options.now ?? (() => new Date());
  const loadTargets =
    options.loadTargets ?? ((limit) => loadEvidenceTargets(getServiceClient(), limit));
  const loadStored =
    options.loadStored ??
    ((companies) => loadStoredEvidence(getServiceClient(), SEC_XBRL_KEY, companies));
  let stored: StoredEvidence = new Map();
  /** What plan() found, reported with the first fetch: only a fetch can write to the run's log. */
  let planned: SourceEvent | null = null;

  /** The company's tax and pre-tax figures, or why there are none. */
  async function figuresOf(cik: string, http: HttpClient): Promise<Figures | string> {
    for (const t of TAXONOMIES) {
      const taxBody = (await found(http, conceptUrl(cik, t.prefix, t.tax, data)))?.body;
      const tax = taxBody ? annualFigures(taxBody) : null;
      if (!taxBody || !tax) continue;
      const newest = [...tax.byYear.keys()].sort().pop() as string;
      const oldest = now();
      oldest.setUTCFullYear(oldest.getUTCFullYear() - MAX_AGE_YEARS);
      if (Date.parse(newest) < oldest.getTime()) return `the newest figures are for ${newest}`;
      for (const pretax of t.pretax) {
        const body = (await found(http, conceptUrl(cik, t.prefix, pretax, data)))?.body;
        const p = body ? annualFigures(body, tax.accession) : null;
        const years = p ? taxYears(tax, p) : [];
        if (!body || years.length < tax.byYear.size) continue;
        return {
          statement: { prefix: t.prefix, tax: t.tax, pretax },
          tax,
          years,
          bodies: { tax: taxBody, pretax: body },
        };
      }
      return 'no pre-tax income tag we know covers its tax years';
    }
    return 'SEC holds no annual income-tax figure for it';
  }

  return {
    key: SEC_XBRL_KEY,
    job: SEC_XBRL_JOB,
    version: SEC_XBRL_VERSION,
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
        eventType: 'sec_xbrl_plan',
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
      const figures = await figuresOf(cik, ctx.http);
      if (typeof figures === 'string') {
        events.push({
          severity: 'info',
          eventType: 'sec_xbrl_none',
          message: `${company.slug}: ${figures}.`,
          details: { company: company.slug, cik },
        });
        return {
          response: {
            body: '{}',
            fetchedAt: now().toISOString(),
            url: conceptUrl(cik, 'us-gaap', 'IncomeTaxExpenseBenefit', data),
            status: 200,
            contentType: 'application/json',
          },
          skipRaw: true,
          events,
        };
      }

      const folder = filingFolder(cik, figures.tax.accession, www);
      const summary = await ctx.http.request({ url: `${folder}FilingSummary.xml` });
      let page: HttpResponse | null = null;
      for (const file of statementPages(summary.body).slice(0, 3)) {
        const res = await ctx.http.request({ url: `${folder}${file}` });
        if (!statementPassages(res.body, figures.statement, figures.years)) continue;
        page = res;
        break;
      }
      if (!page) {
        throw new SchemaValidationError(
          `${company.slug}: no statement in ${figures.tax.accession} has its tax and pre-tax rows.`,
        );
      }
      const env: Envelope = {
        format: ENVELOPE_FORMAT,
        company: { slug: company.slug },
        matchedOn: matchedOnCik(cik, figures.tax.entityName),
        statement: figures.statement,
        concepts: figures.bodies,
        page: { url: page.url, html: page.body },
      };
      const { document, evidence, years, rate } = recordsOf(env, page.fetchedAt);
      events.push({
        severity: 'info',
        eventType: 'sec_xbrl_rate',
        message:
          `${company.slug}: ${rate === null ? 'no profit' : `${(100 * rate).toFixed(1)}%`} over ` +
          `${years.map((y) => y.end).join(', ')} (${evidence.signal}).`,
        details: { company: company.slug, accession: figures.tax.accession, rate, years },
      });
      return {
        response: {
          body: JSON.stringify(env),
          fetchedAt: page.fetchedAt,
          url: page.url,
          status: page.status,
          contentType: 'application/json',
        },
        skipRaw: isStored(stored, [document], [evidence]),
        events,
      };
    },

    parse(raw: RawPayload): ParseResult {
      if (!isEnvelope(raw.body)) return { records: [], batches: [] };
      const { document, evidence } = recordsOf(JSON.parse(raw.body) as Envelope, raw.fetchedAt);
      return {
        records: [document],
        batches: [{ kind: 'company_evidence', records: [evidence] }],
      };
    },
  };
}
