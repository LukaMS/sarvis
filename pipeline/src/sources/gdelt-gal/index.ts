// `run gdelt-gal`: news links about the scoring-list companies, from GDELT's Article List files (SOURCES S61,
// D-208). In the place of `run gdelt`, which asks GDELT's search: the files refuse nothing and miss no day.
//
//   verify  GDELT's list of outlets by country, without which no line can be judged
//   plan    the days of the window, newest first, then the companies. Full: 3 months. Delta: every day since
//           the last completed run began. `--sample N`: the newest N days
//   fetch   a day: its 192 files, one a second, and every headline against every company. What doesn't name
//           one is dropped. A finished day is kept on disk (files.ts), so a run that stopped goes on there
//           a company: its stories over the whole window, as one raw file when that file is new
//   parse   as `run gdelt`: up to 50 `documents` of kind `news`, and the link of each to the company as an
//           `article_candidates` row for the tagging job
//
// A day that fails is left out, the run ends with errors, and the next one reads that day again. A company that
// joins the scoring list gets its older news only from a full run.
import { type ServiceClient, getServiceClient } from '../../db/client.ts';
import { NotFoundError } from '../../errors.ts';
import { type RawInput, envelopeOf, sha256Hex } from '../../raw/store.ts';
import { createSupabaseRunStore } from '../../runs/store.ts';
import { type GdeltReads, gdeltReads } from '../gdelt/index.ts';
import { WINDOW_DAYS } from '../gdelt/map.ts';
import type { FetchResult, ParseResult, RawPayload, Source } from '../source.ts';
import {
  DEFAULT_DAY_DIR,
  FILES_PER_DAY,
  GAL_URL,
  type GalLine,
  dropDaysBefore,
  readDay,
} from './files.ts';
import {
  type FileCompany,
  type HeadlineName,
  loadBanners,
  nameIn,
  namesFor,
  wordsOf,
} from './names.ts';
import { OUTLETS_URL, type Outlets, parseOutlets } from './outlets.ts';
import {
  ENVELOPE_FORMAT,
  type Envelope,
  GAL_JOB,
  GAL_KEY,
  GAL_VERSION,
  type GalCounts,
  MAX_STORIES,
  articlesOf,
  cleanTitle,
  parseEnvelope,
  recordsOf,
  storiesOf,
} from './select.ts';

export { GAL_JOB, GAL_KEY, GAL_VERSION } from './select.ts';

const DAY_MS = 86_400_000;
const JSON_TYPE = 'application/json';
/** Companies per summary event: a run keeps 50 events. */
const SUMMARY_EVERY = 10;

export type GalStep =
  { kind: 'day'; day: string } | { kind: 'company'; company: FileCompany; last: boolean };

/** The database reads, so tests can run without one. */
export type GalReads = Pick<GdeltReads, 'lastRunAt' | 'knownDocuments' | 'storedRaw'> & {
  /** The scoring list with the banners each company runs, by rank. */
  companies(): Promise<FileCompany[]>;
};

export function galReads(db: ServiceClient): GalReads {
  const { companies, knownDocuments, storedRaw } = gdeltReads(db);
  return {
    knownDocuments,
    storedRaw,
    async companies() {
      const list = await companies();
      const banners = await loadBanners(
        db,
        list.map((c) => c.id),
      );
      return list.map((c) => ({ ...c, banners: banners.get(c.id) ?? [] }));
    },
    lastRunAt: (sourceId) => createSupabaseRunStore(db).lastCaughtUpAt(sourceId, GAL_JOB),
  };
}

/** Whole UTC days, newest first: up to yesterday, and back to `since`'s day or 3 months. */
export function daysOf(now: Date, since: Date | null, max = WINDOW_DAYS): string[] {
  const end = Math.floor(now.getTime() / DAY_MS);
  const start = Math.max(end - max, since ? Math.floor(since.getTime() / DAY_MS) : -Infinity);
  return Array.from({ length: Math.max(0, end - start) }, (_, i) =>
    new Date((end - 1 - i) * DAY_MS).toISOString().slice(0, 10),
  );
}

export interface GalSourceOptions {
  /** Defaults to the service client's, made when the run starts. */
  reads?: GalReads;
  now?: () => Date;
  /** Where finished days are kept; null keeps none. */
  dayDir?: string | null;
  /** Tests give their own. */
  outlets?: Outlets;
  retryDelayMs?: number;
}

export function createGalSource(options: GalSourceOptions = {}): Source<'document', GalStep> {
  const now = options.now ?? (() => new Date());
  const dayDir = options.dayDir === undefined ? DEFAULT_DAY_DIR : options.dayDir;
  let cachedReads = options.reads;
  const reads = (): GalReads => (cachedReads ??= galReads(getServiceClient()));

  let outlets = options.outlets;
  /** The days read so far, and the lines of each company in them. */
  let daysRead: string[] = [];
  let found = new Map<string, { names: HeadlineName[]; lines: GalLine[]; weak: number }>();
  let totals = { files: 0, missing: 0, lines: 0, broken: 0 };
  /** When the newest of the files read came in: what was found is as old as that, not as this run. */
  let readAt = '';
  let planned = 0;
  let summary: Record<string, GalCounts & { weak: number }> = {};
  /** What fetch learned from the database about the stories parse gets next. */
  let known: { sha256: string; urls: Set<string>; rawObjectId?: string } | null = null;

  return {
    key: GAL_KEY,
    job: GAL_JOB,
    version: GAL_VERSION,
    recordKind: 'document',
    capabilities: {
      supportsDelta: true,
      deltaWindowDays: WINDOW_DAYS,
      supportsDeactivation: false,
      storeSpecificPricing: false,
      // A sample counts days, not articles.
      samplesItself: true,
      // Articles already stored give no record, so a full run can rightly find nothing new.
      changesOnly: true,
    },
    // The client already spaces the files, one a second.
    politenessDelayMs: 0,

    async verifyContext(ctx) {
      outlets ??= parseOutlets((await ctx.http.request({ url: OUTLETS_URL })).body);
    },

    async plan(ctx) {
      daysRead = [];
      totals = { files: 0, missing: 0, lines: 0, broken: 0 };
      summary = {};
      readAt = '';
      known = null;
      const companies = await reads().companies();
      found = new Map(companies.map((c) => [c.slug, { names: namesFor(c), lines: [], weak: 0 }]));
      const since = ctx.mode === 'delta' ? await reads().lastRunAt(ctx.source.id) : null;
      const days = daysOf(now(), since, ctx.sampleSize ?? undefined);
      planned = days.length;
      // No run asks for a day outside the window again.
      const oldest = daysOf(now(), null).at(-1);
      if (oldest) await dropDaysBefore(oldest, dayDir);
      ctx.log.info('Scoring list read.', {
        companies: companies.length,
        banners: companies.reduce((n, c) => n + c.banners.length, 0),
        days: days.length,
        from: days.at(-1) ?? null,
        to: days[0] ?? null,
      });
      if (days.length === 0) return [];
      return [
        ...days.map((day): GalStep => ({ kind: 'day', day })),
        ...companies.map((company, i): GalStep => ({
          kind: 'company',
          company,
          last: i === companies.length - 1,
        })),
      ];
    },

    async fetch(step, ctx): Promise<FetchResult<GalStep>> {
      if (step.kind === 'day') {
        const day = await readDay(step.day, {
          http: ctx.http,
          outlets: async () => {
            if (!outlets) throw new NotFoundError("GDELT's list of outlets wasn't read.");
            return outlets;
          },
          signal: ctx.signal,
          dir: dayDir,
          retryDelayMs: options.retryDelayMs,
        });
        let named = 0;
        for (const line of day.articles) {
          const headline = wordsOf(cleanTitle(line.title, line.outlet, line.domain));
          const description = wordsOf(line.desc);
          for (const mine of found.values()) {
            const hit = nameIn(headline, description, line.country, mine.names);
            if (!hit) continue;
            if (hit.weak) mine.weak++;
            else {
              mine.lines.push(line);
              named++;
            }
          }
        }
        daysRead.push(day.day);
        if (day.fetchedAt > readAt) readAt = day.fetchedAt;
        totals.files += day.files;
        totals.missing += day.missing.length;
        totals.lines += day.lines;
        totals.broken += day.broken;
        ctx.log.info('Article List day read.', {
          day: day.day,
          files: day.files,
          missing: day.missing.length,
          lines: day.lines,
          ours: day.articles.length,
          named,
          daysLeft: planned - daysRead.length,
        });
        // Nothing of it is stored: the company steps store what was found.
        return {
          response: { body: '{}', fetchedAt: day.fetchedAt, url: GAL_URL, contentType: JSON_TYPE },
          skipRaw: true,
        };
      }

      const { slug } = step.company;
      const mine = found.get(slug) ?? { names: [], lines: [], weak: 0 };
      const { stories, counts } = storiesOf(mine.lines);
      const days = [...daysRead].sort();
      const envelope: Envelope = {
        format: ENVELOPE_FORMAT,
        company: slug,
        names: mine.names,
        from: days[0] ?? '',
        to: days.at(-1) ?? '',
        stories: stories.slice(0, MAX_STORIES),
      };
      const response: RawInput = {
        body: JSON.stringify(envelope),
        fetchedAt: readAt || now(),
        url: `${GAL_URL}#${slug}`,
        status: 200,
        contentType: JSON_TYPE,
      };
      const sha256 = sha256Hex(envelopeOf(response).body);
      const stored = stories.length > 0 ? await reads().storedRaw(ctx.source.id, sha256) : null;
      known = {
        sha256,
        urls: await reads().knownDocuments(articlesOf(stories).map((a) => a.urlNormalized)),
        ...(stored ? { rawObjectId: stored } : {}),
      };
      summary[slug] = { ...counts, weak: mine.weak };
      ctx.log.info('Articles found.', { company: slug, ...summary[slug] });

      const report = step.last || Object.keys(summary).length >= SUMMARY_EVERY;
      const details = {
        companies: summary,
        days: daysRead.length,
        daysPlanned: planned,
        filesExpected: daysRead.length * FILES_PER_DAY,
        ...totals,
      };
      if (report) summary = {};
      return {
        response,
        skipRaw: stories.length === 0 || stored !== null,
        events: report
          ? [
              {
                severity: daysRead.length < planned ? 'warn' : 'info',
                eventType: 'gdelt_gal_articles',
                message:
                  `Articles kept for ${Object.values(details.companies).filter((c) => c.kept > 0).length} of ` +
                  `${Object.keys(details.companies).length} companies, from ${daysRead.length} of ${planned} days.`,
                details,
              },
            ]
          : undefined,
      };
    },

    parse(raw: RawPayload): ParseResult {
      if (raw.body === '{}') return { records: [], batches: [] };
      // Re-parsed from Storage, there is nothing to add: the file is its own provenance.
      const mine = known?.sha256 === sha256Hex(raw.body) ? known : null;
      return recordsOf(parseEnvelope(raw.body), {
        fetchedAt: raw.fetchedAt,
        rawObjectId: raw.rawObjectId ?? mine?.rawObjectId,
        known: mine?.urls,
      });
    },
  };
}
