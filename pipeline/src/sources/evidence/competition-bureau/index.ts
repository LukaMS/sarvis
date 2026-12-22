// Competition Bureau findings as evidence (SOURCES.md S54, P7.39): politics and tax.
//
//   plan  the scoring list's companies and their subsidiaries
//   feed  one request: every release since 2016, as headline, date, link and teaser. The releases read by
//         hand (matters.ts) that are about those companies become evidence. Newer ones are only named in
//         the run's log, for a person to read and add.
//
// Canada.ca's terms allow non-commercial reproduction (D-173), so this source has to go if Sarvis becomes
// commercial. The API's host has no robots.txt.
import { getServiceClient } from '../../../db/client.ts';
import type { FetchResult, ParseResult, RawPayload, Source, SourceEvent } from '../../source.ts';
import { type EvidenceCompany, type EvidenceTarget, loadEvidenceTargets } from '../companies.ts';
import { type StoredEvidence, goneFrom, isStored, loadStoredEvidence } from '../stored.ts';
import {
  CB_FEED,
  CB_JOB,
  CB_KEY,
  CB_VERSION,
  ENVELOPE_FORMAT,
  type Envelope,
  isEnvelope,
  parseFeed,
  recordsOf,
  selectReleases,
  unreadReleases,
} from './map.ts';
import { READ_ON } from './matters.ts';

export { CB_JOB, CB_KEY, CB_VERSION } from './map.ts';

export interface BureauStep {
  companies: EvidenceCompany[];
  /** Slugs of the scoring list the catalog doesn't show. */
  missing: string[];
}

export interface BureauSourceOptions {
  feed?: string;
  loadTargets?: (limit: number | null) => Promise<{ targets: EvidenceTarget[]; missing: string[] }>;
  loadStored?: (companies: readonly EvidenceCompany[]) => Promise<StoredEvidence>;
}

export function createCompetitionBureauSource(
  options: BureauSourceOptions = {},
): Source<'document', BureauStep> {
  const feed = options.feed ?? CB_FEED;
  const loadTargets =
    options.loadTargets ?? ((limit) => loadEvidenceTargets(getServiceClient(), limit));
  const loadStored =
    options.loadStored ??
    ((companies) => loadStoredEvidence(getServiceClient(), CB_KEY, companies));

  return {
    key: CB_KEY,
    job: CB_JOB,
    version: CB_VERSION,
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
      return companies.length > 0 ? [{ companies, missing }] : [];
    },

    async fetch({ companies, missing }, ctx): Promise<FetchResult<BureauStep>> {
      const stored = await loadStored(companies);
      const res = await ctx.http.request({ url: feed });
      const entries = parseFeed(res.body);
      const { releases, notInFeed } = selectReleases(
        entries,
        new Set(companies.map((c) => c.slug)),
      );
      const env: Envelope = {
        format: ENVELOPE_FORMAT,
        feed: { url: feed, entries: entries.length },
        releases,
      };
      const { documents, evidence } = recordsOf(env, res.fetchedAt);
      const { unread, likely } = unreadReleases(
        entries,
        companies.flatMap((c) => c.names),
      );
      const gone = goneFrom(stored, evidence);
      const events: SourceEvent[] = [
        {
          severity: missing.length > 0 ? 'warn' : 'info',
          eventType: 'competition_bureau_read',
          message:
            `${entries.length} releases in the feed; ${releases.length} about ${new Set(evidence.map((e) => e.company_slug)).size} ` +
            `of ${companies.length} companies. Not in the catalog: ${missing.length}.`,
          details: { missing },
        },
        {
          severity: likely.length > 0 ? 'warn' : 'info',
          eventType: 'competition_bureau_unread',
          message:
            `${unread.length} releases since ${READ_ON} haven't been read; ${likely.length} name a listed ` +
            `company or the food trade. Read them and add what they say to matters.ts.`,
          details: {
            likely: likely.slice(0, 20).map((e) => ({ title: e.title, link: e.link })),
            others: unread
              .filter((e) => !likely.includes(e))
              .slice(0, 50)
              .map((e) => e.link),
          },
        },
        ...(notInFeed.length + gone.length > 0
          ? [
              {
                severity: 'warn' as const,
                eventType: 'competition_bureau_gone',
                message:
                  `${notInFeed.length} releases of matters.ts are not in the feed; ` +
                  `${gone.length} stored rows are no longer given.`,
                details: { not_in_feed: notInFeed, gone },
              },
            ]
          : []),
      ];
      return {
        response: {
          body: JSON.stringify(env),
          fetchedAt: res.fetchedAt,
          url: feed,
          status: res.status,
          contentType: 'application/json',
        },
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
