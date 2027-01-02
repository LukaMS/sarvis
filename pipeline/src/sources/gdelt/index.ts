// `run gdelt`: news links about the scoring-list companies, from the GDELT DOC 2.0 API (SOURCES S23, D-174).
// Out of use since P7.60: `gdelt-gal` reads the same news from files (D-209), and this source's row is disabled.
//
//   verify how many days of the window GDELT answers for. When it is overloaded it searches a part of its
//          index and says so nowhere, so a full or delta run stops, or its window would count as searched.
//          A sample or a dry run goes on with a warning
//   plan   the first LIST_SIZE companies of admin_scoring_targets(), or the arm that is scored for them; a
//          company with no distinctive name is skipped and counted
//   fetch  one article-list query per company, for the days since the last completed run (`delta`) or
//          the whole 3 months (`full`, a sample, or a company with no article yet). The answer is
//          stored only when it differs from the company's stored ones (DATA_MODEL §5)
//   parse  the articles whose headline names the company: up to 50 `documents` (kind `news`: address,
//          headline, date, domain, language), and the link of each to the company as an
//          `article_candidates` row for the tagging job (P7.25)
//
// An article's page is never fetched. GDELT allows one request per 5 seconds (`sources.rate_limit_per_sec`
// 0.2) and also answers 429 when it is busy, so a 429 is waited out a few times before the run stops. A run
// repeated the same day asks the same addresses, so the HTTP cache answers what the first one got.
import type { ServiceClient } from '../../db/client.ts';
import { getServiceClient } from '../../db/client.ts';
import { selectIn } from '../../db/query.ts';
import {
  DatabaseError,
  RobotsDisallowedError,
  SourceBlockedError,
  SourceResponseError,
  classifyError,
} from '../../errors.ts';
import type { HttpResponse } from '../../http/client.ts';
import { sleep } from '../../http/retry.ts';
import { type RawInput, envelopeOf, sha256Hex } from '../../raw/store.ts';
import { createSupabaseRunStore } from '../../runs/store.ts';
import type { FetchResult, ParseResult, RawPayload, Source, SourceRunContext } from '../source.ts';
import {
  type ArticleCounts,
  type Coverage,
  ENVELOPE_FORMAT,
  type Envelope,
  GDELT_JOB,
  GDELT_KEY,
  GDELT_VERSION,
  type GdeltCompany,
  WINDOW_DAYS,
  articleListUrl,
  coverageOf,
  coverageUrl,
  parseAnswer,
  parseEnvelope,
  queryFor,
  recordsOf,
  selectArticles,
  windowFor,
} from './map.ts';
import { headlineNames } from './terms.ts';

export { GDELT_JOB, GDELT_KEY, GDELT_VERSION } from './map.ts';

/** The scoring list: the first 40 top parents by products (docs/catalog/SCORING_LIST.md, P7.5). */
export const LIST_SIZE = 40;
/**
 * Groups whose rating goes on the arm that sells the products (owner, 2026-12-21; SCORING_LIST, "Score on the
 * arm"), so the arm's news is what counts. The top parent is what admin_scoring_targets() gives.
 */
export const SCORED_ON: Readonly<Record<string, string>> = {
  'wittington-investments-ca': 'loblaw-companies',
  'george-weston-limited': 'loblaw-companies',
  'jim-pattison-group': 'pattison-food-group',
  amazon: 'whole-foods-market',
  'fairfax-financial': 'recipe-unlimited',
};
/** SCORING_LIST's first batch, then the others it marked `ready` in P7.5: what a sample takes first. */
const READY = [
  'empire-company',
  'metro',
  'costco',
  'mondelez-international',
  'the-coca-cola-company',
  'lindt-and-sprungli',
  'the-hershey-company',
  'saputo',
  'agropur',
  'natures-path',
  'biscuits-leclerc',
  'grupo-bimbo',
  'conagra-brands-inc',
  'bobs-red-mill',
];
const JSON_TYPE = 'application/json';
/**
 * Waits after a 429 or a failed connection, robots.txt's included, in turn; the next one stops the run.
 * GDELT asks for 5 seconds between requests, but on a busy day (2026-12-21) it refused about 6 in 7 however
 * far apart they were.
 */
const BUSY_WAITS_MS = [10_000, 20_000, 40_000, ...Array<number>(8).fill(60_000)];
/** Companies per summary event: a run keeps 50 events. */
const SUMMARY_EVERY = 10;

export interface GdeltStep {
  company: GdeltCompany;
  query: string;
  last: boolean;
}

/** The database reads, so tests can run without one. */
export interface GdeltReads {
  /** The scoring list, by rank. */
  companies(): Promise<GdeltCompany[]>;
  /** When the last completed full or delta run started. */
  lastRunAt(sourceId: string): Promise<Date | null>;
  /** Whether the company has any article candidate. */
  hasArticles(companyId: string): Promise<boolean>;
  /** Which of these normalized addresses are in `documents`. */
  knownDocuments(urls: string[]): Promise<Set<string>>;
  /** The stored, undeleted raw file with this content, if any. */
  storedRaw(sourceId: string, sha256: string): Promise<string | null>;
}

export function gdeltReads(db: ServiceClient): GdeltReads {
  return {
    async companies() {
      const targets = await db.rpc('admin_scoring_targets', { p_limit: LIST_SIZE });
      if (targets.error) {
        throw new DatabaseError(
          `Reading the scoring list failed: ${targets.error.message}`,
          targets.error,
        );
      }
      const wanted = targets.data.flatMap((t) => [t.slug, SCORED_ON[t.slug] ?? []].flat());
      const rows = await selectIn(
        db,
        'companies',
        'id, slug, name, legal_name, aliases',
        'slug',
        wanted,
        (q) => q.eq('status', 'active').eq('review_status', 'approved'),
      );
      const bySlug = new Map(rows.map((r) => [r.slug as string, r]));
      const scored = targets.data.map(
        (t) => bySlug.get(SCORED_ON[t.slug] ?? '') ?? bySlug.get(t.slug),
      );
      return [...new Set(scored)].flatMap((r) =>
        r
          ? {
              id: r.id as string,
              slug: r.slug as string,
              name: r.name as string,
              legalName: r.legal_name as string | null,
              aliases: r.aliases as string[],
            }
          : [],
      );
    },
    lastRunAt: (sourceId) => createSupabaseRunStore(db).lastCaughtUpAt(sourceId, GDELT_JOB),
    async hasArticles(companyId) {
      const { data, error } = await db
        .from('article_candidates')
        .select('id')
        .eq('company_id', companyId)
        .limit(1);
      if (error) throw new DatabaseError(`Reading candidates failed: ${error.message}`, error);
      return data.length > 0;
    },
    async knownDocuments(urls) {
      const rows = await selectIn(db, 'documents', 'id, url_normalized', 'url_normalized', urls);
      return new Set(rows.map((r) => r.url_normalized as string));
    },
    async storedRaw(sourceId, sha256) {
      const { data, error } = await db
        .from('raw_objects')
        .select('id')
        .eq('source_id', sourceId)
        .eq('content_sha256', sha256)
        .is('deleted_at', null)
        .order('fetched_at', { ascending: false })
        .limit(1);
      if (error) throw new DatabaseError(`Reading raw objects failed: ${error.message}`, error);
      return data[0]?.id ?? null;
    },
  };
}

export interface GdeltSourceOptions {
  api?: string;
  /** Defaults to the service client's, made when the run starts. */
  reads?: GdeltReads;
  now?: () => Date;
  busyWaitsMs?: readonly number[];
}

export function createGdeltSource(options: GdeltSourceOptions = {}): Source<'document', GdeltStep> {
  const now = options.now ?? (() => new Date());
  const busyWaits = options.busyWaitsMs ?? BUSY_WAITS_MS;
  let cachedReads = options.reads;
  const reads = (): GdeltReads => (cachedReads ??= gdeltReads(getServiceClient()));

  /** Null: this run covers the whole 3 months. */
  let since: Date | null = null;
  /** What the summary event reports: counts per company since the last one. */
  let summary: Record<string, ArticleCounts & { days: number }> = {};
  let coverage: Coverage | null = null;
  let skipped: { company: string; name: string }[] = [];
  /** What fetch learned from the database about the answer parse gets next. */
  let found: { sha256: string; known: Set<string>; rawObjectId?: string } | null = null;

  /** One question, waiting while GDELT is busy. */
  async function ask(
    url: string,
    ctx: SourceRunContext,
    cacheTtlMs?: number,
  ): Promise<HttpResponse> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await ctx.http.request({
          url,
          headers: { accept: JSON_TYPE },
          cacheTtlMs,
          recheckRobots: true,
        });
      } catch (err) {
        const waitMs = busyWaits[attempt];
        const refused = err instanceof SourceBlockedError && err.status === 429;
        // The question wasn't sent: it never is without an answer for robots.txt. A real disallow stops here.
        const noRobots = err instanceof RobotsDisallowedError && err.unreachable;
        // Overloaded, it also takes too long to accept a connection, which the client has retried by now.
        if (waitMs === undefined || !(refused || noRobots || classifyError(err).retryable))
          throw err;
        const why = refused ? '429' : noRobots ? 'no answer for robots.txt' : 'no answer';
        ctx.log.warn(`GDELT is busy (${why}); waiting.`, {
          attempt: attempt + 1,
          waitMs,
        });
        await sleep(Math.max(waitMs, (refused && err.retryAfterMs) || 0), ctx.signal);
      }
    }
  }

  return {
    key: GDELT_KEY,
    job: GDELT_JOB,
    version: GDELT_VERSION,
    recordKind: 'document',
    capabilities: {
      supportsDelta: true,
      deltaWindowDays: WINDOW_DAYS,
      supportsDeactivation: false,
      storeSpecificPricing: false,
      // A sample counts companies, not articles.
      samplesItself: true,
      // Articles already stored give no record, so a full run can rightly find nothing new.
      changesOnly: true,
    },
    // An answer often takes 10 to 20 seconds.
    timeoutMs: 60_000,
    // Its TLS handshake alone took 9.5 to 10.7 seconds on 2026-12-30 (P7.56).
    connectTimeoutMs: 30_000,

    async verifyContext(ctx) {
      since = ctx.mode === 'delta' ? await reads().lastRunAt(ctx.source.id) : null;
      const window = windowFor(now(), since);
      const res = await ask(coverageUrl(window, options.api), ctx, 0);
      coverage = coverageOf(parseAnswer(res.body), window);
      ctx.log.info('GDELT coverage read.', { ...coverage });
      if (coverage.ok) return;
      const message = `GDELT answers for ${coverage.days} of ${coverage.of} days: its index is only partly available.`;
      if (ctx.mode === 'full' || ctx.mode === 'delta') {
        throw new SourceResponseError(503, `${message} Nothing was imported; run it again later.`);
      }
      ctx.log.warn(message);
    },

    async plan(ctx) {
      summary = {};
      skipped = [];
      found = null;
      let companies = await reads().companies();
      if (ctx.sampleSize !== null) {
        const order = (c: GdeltCompany) => {
          const i = READY.indexOf(c.slug);
          return i === -1 ? READY.length : i;
        };
        companies = [...companies].sort((a, b) => order(a) - order(b)).slice(0, ctx.sampleSize);
      }
      const steps = companies.flatMap((company): GdeltStep[] => {
        const query = queryFor(company);
        if (query) return [{ company, query, last: false }];
        skipped.push({ company: company.slug, name: company.name });
        return [];
      });
      const last = steps.at(-1);
      if (last) last.last = true;
      ctx.log.info('Scoring list read.', {
        companies: companies.length,
        queries: steps.length,
        skipped,
        since: since?.toISOString() ?? null,
      });
      return steps;
    },

    async fetch(step, ctx): Promise<FetchResult<GdeltStep>> {
      const { company, query } = step;
      const from = since && (await reads().hasArticles(company.id)) ? since : null;
      const window = windowFor(now(), from);
      const url = articleListUrl(query, window, options.api);
      // The mark is never sent. It keeps a partial answer apart in the HTTP cache, so that a full run later the
      // same day doesn't take it for a whole one, and it shows on the stored request.
      const res = await ask(coverage?.ok === false ? `${url}#partial` : url, ctx);
      const envelope: Envelope = {
        format: ENVELOPE_FORMAT,
        company: company.slug,
        query,
        names: headlineNames(company),
        result: parseAnswer(res.body),
      };
      const response: RawInput = {
        body: JSON.stringify(envelope),
        fetchedAt: res.fetchedAt,
        url: res.url,
        status: res.status,
        contentType: JSON_TYPE,
      };

      const { articles, counts } = selectArticles(envelope.result, envelope.names);
      const sha256 = sha256Hex(envelopeOf(response).body);
      const stored = await reads().storedRaw(ctx.source.id, sha256);
      found = {
        sha256,
        known: await reads().knownDocuments(articles.map((a) => a.urlNormalized)),
        ...(stored ? { rawObjectId: stored } : {}),
      };
      const days = Math.round((window.end.getTime() - window.start.getTime()) / 86_400_000);
      summary[company.slug] = { ...counts, days };
      ctx.log.info('Articles found.', { company: company.slug, days, ...counts });

      const report = step.last || Object.keys(summary).length >= SUMMARY_EVERY;
      const details = { companies: summary, skipped, coverage };
      if (report) summary = {};
      return {
        response,
        skipRaw: stored !== null,
        events: report
          ? [
              {
                severity: 'info',
                eventType: 'gdelt_articles',
                message:
                  `Articles kept for ${Object.keys(details.companies).length} companies; ` +
                  `${skipped.length} skipped for a common name.`,
                details,
              },
            ]
          : undefined,
      };
    },

    parse(raw: RawPayload): ParseResult {
      // Re-parsed from Storage, there is nothing to add: the file is its own provenance.
      const mine = found?.sha256 === sha256Hex(raw.body) ? found : null;
      return recordsOf(parseEnvelope(raw.body), {
        fetchedAt: raw.fetchedAt,
        requestUrl: raw.requestUrl,
        rawObjectId: raw.rawObjectId ?? mine?.rawObjectId,
        known: mine?.known,
      });
    },
  };
}
