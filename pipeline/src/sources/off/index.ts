// Open Food Facts bulk export (SOURCES.md S1, PLAN P3.5). Reads the nightly CSV export line by
// line, keeps Canadian products that pass the import filter, and stores them as TSV extracts of
// EXTRACT_SIZE rows each (D-044), which `parse` maps to product records.
//
// A sample streams the start of the export and stops as soon as it has enough rows, which closes
// the connection. Any other run downloads the whole file to the dump cache first (P3.3), so the
// run records its sha-256 and a re-run on an unchanged dump costs one conditional request.
//
// A delta run (P3.7) reads the delta index, skips the files a completed delta run already stored,
// and streams each new file through the same filter into the same extract format, oldest first.
// Deltas can't signal deletions, so only a full run deactivates (the driver's rule). A delta checks
// bad-code rows against the rows it read earlier and the active catalog, as a full run checks them
// against the whole export (D-086).
import { ConfigurationError } from '../../errors.ts';
import { openLines } from '../../http/lines.ts';
import type { FetchResult, ParseResult, RawPayload, Source, SourceRunContext } from '../source.ts';
import {
  type FilterCounts,
  type OffRow,
  createBadCodeGate,
  createRowFilter,
  emptyFilterCounts,
  parseExtract,
  toExtract,
} from './csv.ts';
import { type DeltaFile, OFF_DELTA_BASE, createDeltaFilter, parseDeltaIndex } from './delta.ts';
import {
  OFF_JOB,
  OFF_KEY,
  OFF_VERSION,
  type SizeTally,
  emptySizeTally,
  tallySizes,
  toProductRecord,
} from './map.ts';
import { type FindStoredProducts, storedDuplicateKeys, supabaseStoredProducts } from './stored.ts';

export { OFF_JOB, OFF_KEY, OFF_VERSION } from './map.ts';

export const OFF_CSV_URL =
  'https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz';
/** Rows per stored extract file. */
export const OFF_EXTRACT_SIZE = 10_000;
export const EXTRACT_CONTENT_TYPE = 'text/tab-separated-values; charset=utf-8';

export interface OffStep {
  part: number;
  /** Delta runs: which new file (index into the plan's list), and which extract of it. */
  delta?: { file: number; chunk: number };
}

export interface OffSourceOptions {
  /** The export to read: a URL, or a local path (tests). */
  csvUrl?: string;
  extractSize?: number;
  /** Where the delta index and files live (tests serve them locally). */
  deltaBase?: string;
  /** Delta runs: the catalog lookup behind the bad-code duplicate rule (P4.30). */
  findStoredProducts?: FindStoredProducts;
}

/** Filtered rows, taken a batch at a time. */
interface RowFeed {
  /** `peek` (default true) reads one row ahead, so the last batch says it is the last. */
  take(n: number, peek?: boolean): Promise<{ rows: OffRow[]; done: boolean }>;
  /** The held bad-code rows of a stream that is closed before its end (a sample). */
  release(): OffRow[];
  close(): Promise<void>;
}

/**
 * The filtered rows of a line stream. `lines` is read lazily and closed on `close`. Rows whose
 * code fails its check digit come last, once the stream has ended, without the duplicates.
 */
function feedOf(lines: AsyncGenerator<string>, counts: FilterCounts): RowFeed {
  let keep: ((line: string) => OffRow | null) | null = null;
  let done = false;
  let ahead: OffRow | null = null;
  let ended = false;
  let tail: OffRow[] | null = null;
  const gate = createBadCodeGate(counts);

  const next = async (): Promise<OffRow | null> => {
    while (!ended) {
      const r = await lines.next();
      if (r.done) {
        ended = true;
        break;
      }
      if (!keep) {
        keep = createRowFilter(r.value, counts);
        continue;
      }
      const row = keep(r.value);
      if (row && gate.admit(row)) return row;
    }
    tail ??= gate.release();
    return tail.shift() ?? null;
  };

  return {
    async take(n, peek = true) {
      const rows: OffRow[] = [];
      if (ahead) rows.push(ahead);
      ahead = null;
      while (!done && rows.length < n) {
        const row = await next();
        if (row) rows.push(row);
        else done = true;
      }
      if (peek && !done) {
        ahead = await next();
        done = ahead === null;
      }
      return { rows, done };
    },
    release: () => gate.release(),
    async close() {
      await lines.return(undefined);
    },
  };
}

function filterEvent(counts: FilterCounts) {
  const d = counts.dropped;
  return {
    severity: 'info' as const,
    eventType: 'off_filter',
    message:
      `Scanned ${counts.scanned} rows, kept ${counts.kept}. Dropped: ${d.malformed} malformed, ` +
      `${d.not_canada} not sold in Canada, ${d.no_name} without a name, ` +
      `${d.no_brand_or_category} without a brand or category, ${d.bad_code_duplicate} with a bad ` +
      `check digit that duplicate a kept product.`,
    details: { scanned: counts.scanned, kept: counts.kept, dropped: { ...d } },
  };
}

/** Where the run's sizes came from, and examples where OFF's number disagrees with ours (P4.6). */
function sizeEvent(t: SizeTally) {
  const o = t.byOrigin;
  return {
    severity: 'info' as const,
    eventType: 'off_size',
    message:
      `Sizes of ${t.rows} kept rows: ${t.byStatus.ok} ok, ${t.byStatus.ambiguous} ambiguous, ` +
      `${t.byStatus.unparsed} unparsed. Of the ok: ${o.off_number} OFF's number (agrees), ` +
      `${o.text} from the text only, ${o.disagrees} from the text where OFF's number disagrees, ` +
      `${o.name} from the name.`,
    details: {
      rows: t.rows,
      by_status: { ...t.byStatus },
      by_origin: { ...o },
      by_reason: { ...t.byReason },
      disagreements: t.disagreements,
    },
  };
}

interface DeltaIndexSummary {
  listed: number;
  alreadyImported: number;
  new: number;
}

function deltaEvent(
  file: DeltaFile,
  counts: FilterCounts,
  ofStored: number,
  index: DeltaIndexSummary | null,
) {
  const d = counts.dropped;
  return {
    severity: 'info' as const,
    eventType: 'off_delta_file',
    message:
      `${file.name}: scanned ${counts.scanned}, kept ${counts.kept}. Dropped: ${d.malformed} ` +
      `malformed, ${d.not_canada} not sold in Canada, ${d.no_name} without a name, ` +
      `${d.no_brand_or_category} without a brand or category, ${d.bad_code_duplicate} with a ` +
      `bad check digit that duplicate a kept or stored product (${ofStored} stored).`,
    details: {
      file: file.name,
      window: [new Date(file.from * 1000).toISOString(), new Date(file.to * 1000).toISOString()],
      scanned: counts.scanned,
      kept: counts.kept,
      dropped: { ...d },
      bad_code_duplicate_of_stored: ofStored,
      ...(index ? { index } : {}),
    },
  };
}

export function createOffSource(options: OffSourceOptions = {}): Source<'product', OffStep> {
  const csvUrl = options.csvUrl ?? OFF_CSV_URL;
  const extractSize = options.extractSize ?? OFF_EXTRACT_SIZE;
  const deltaBase = options.deltaBase ?? OFF_DELTA_BASE;
  const findStored = options.findStoredProducts ?? supabaseStoredProducts();
  const isUrl = /^https?:\/\//i.test(csvUrl);
  let feed: RowFeed | null = null;
  let counts = emptyFilterCounts();
  let dump: { url: string; sha256: string | null; fetchedAt: string } | null = null;
  // Delta runs: the new files, the index summary, and the kept rows of the file being read.
  let deltaFiles: DeltaFile[] = [];
  let deltaIndex: DeltaIndexSummary | null = null;
  let held: { rows: OffRow[]; fetchedAt: string; counts: FilterCounts; ofStored: number } | null =
    null;
  // Delta runs: the keys of every row kept so far and the codes of every row read, across files.
  let runSeen = new Set<string>();
  let runCodes = new Set<string>();
  let sizes = emptySizeTally();
  // Full runs: the newest `last_modified_t` among the kept rows (the dump's snapshot, P5B.14).
  let newestChange = 0;

  /**
   * A sample reads only as far as it needs; the stream is closed before anything is written. The
   * bad-code rows read on the way come last, in place of the last good rows, so it stays N rows.
   */
  async function openSample(ctx: SourceRunContext, size: number): Promise<RowFeed> {
    dump = { url: csvUrl, sha256: null, fetchedAt: new Date().toISOString() };
    const lines = openLines(csvUrl, isUrl ? { http: ctx.http } : {});
    const streamed = feedOf(lines, counts);
    try {
      const { rows: good } = await streamed.take(size, false);
      const bad = streamed.release().slice(0, size);
      const rows = [...good.slice(0, size - bad.length), ...bad];
      return {
        take: async (n) => {
          const part = rows.splice(0, n);
          return { rows: part, done: rows.length === 0 };
        },
        release: () => [],
        close: async () => {},
      };
    } finally {
      await streamed.close();
    }
  }

  async function openFull(ctx: SourceRunContext): Promise<RowFeed> {
    if (!isUrl) {
      dump = { url: csvUrl, sha256: null, fetchedAt: new Date().toISOString() };
      return feedOf(openLines(csvUrl), counts);
    }
    const file = await ctx.http.download(csvUrl);
    ctx.log.info('OFF export ready.', { bytes: file.bytes, cache: file.cache });
    dump = { url: file.url, sha256: file.sha256, fetchedAt: file.fetchedAt };
    return feedOf(openLines(file.path, { gzip: true }), counts);
  }

  async function planDelta(ctx: SourceRunContext): Promise<OffStep[]> {
    // Always revalidated: a cached index would hide the file published since.
    const index = await ctx.http.request({
      url: new URL('index.txt', deltaBase).href,
      cacheTtlMs: 0,
    });
    const listed = parseDeltaIndex(index.body, deltaBase);
    const stored = await ctx.storedRequestUrls(listed.map((f) => f.url));
    deltaFiles = listed.filter((f) => !stored.has(f.url));
    deltaIndex = { listed: listed.length, alreadyImported: stored.size, new: deltaFiles.length };
    ctx.log.info('OFF delta index read.', { ...deltaIndex });
    // One file at a time, in order: each file's last extract names the next file as its step.
    return deltaFiles.length > 0 ? [{ part: 1, delta: { file: 0, chunk: 0 } }] : [];
  }

  async function fetchDelta(
    step: OffStep & { delta: { file: number; chunk: number } },
    ctx: SourceRunContext,
  ): Promise<FetchResult<OffStep>> {
    const { file: at, chunk } = step.delta;
    const file = deltaFiles[at];
    if (!file) throw new Error(`off: no delta file ${at}`);
    if (chunk === 0) {
      const counts = emptyFilterCounts();
      const keep = createDeltaFilter(counts);
      // A bad-code row is a duplicate of a row kept earlier in this run, or of an active stored
      // product, as a full run would find it among the export's kept rows (D-081, D-086).
      const gate = createBadCodeGate(counts, runSeen);
      const fetchedAt = new Date().toISOString();
      const rows: OffRow[] = [];
      for await (const line of openLines(file.url, { http: ctx.http, gzip: true })) {
        const row = keep(line);
        if (!row) continue;
        runCodes.add(row.code.trim());
        if (gate.admit(row)) rows.push(row);
      }
      const stored = await storedDuplicateKeys(gate.held(), ctx.source.id, runCodes, findStored);
      let ofStored = 0;
      rows.push(
        ...gate.release((row, key) => {
          const codes = stored.get(key);
          const code = row.code.trim();
          const dup = codes !== undefined && [...codes].some((c) => c !== code);
          if (dup) ofStored++;
          return dup;
        }),
      );
      held = { rows, fetchedAt, counts, ofStored };
    }
    if (!held) throw new Error('off: delta extract read out of order');
    const rows = held.rows.slice(chunk * extractSize, (chunk + 1) * extractSize);
    tallySizes(sizes, rows);
    const more = (chunk + 1) * extractSize < held.rows.length;
    const next: OffStep[] = more
      ? [{ part: step.part + 1, delta: { file: at, chunk: chunk + 1 } }]
      : at + 1 < deltaFiles.length
        ? [{ part: step.part + 1, delta: { file: at + 1, chunk: 0 } }]
        : [];
    return {
      response: {
        body: toExtract(rows),
        fetchedAt: held.fetchedAt,
        url: file.url,
        status: 200,
        contentType: EXTRACT_CONTENT_TYPE,
      },
      next,
      events: [
        ...(chunk === 0
          ? [deltaEvent(file, held.counts, held.ofStored, step.part === 1 ? deltaIndex : null)]
          : []),
        ...(next.length === 0 ? [sizeEvent(sizes)] : []),
      ],
    };
  }

  return {
    key: OFF_KEY,
    job: OFF_JOB,
    version: OFF_VERSION,
    recordKind: 'product',
    capabilities: {
      supportsDelta: true,
      // /data/delta/index.txt lists the last 14 days of files.
      deltaWindowDays: 14,
      // Deltas can't signal deletions, so a full run at least every 14 days (D-155).
      fullEveryDays: 14,
      // The export holds every product, so one missing from a clean full run left the Canadian set.
      supportsDeactivation: true,
      storeSpecificPricing: false,
      contact: 'email',
    },
    // Parts come from one open file or stream; no request goes out between them.
    politenessDelayMs: 0,

    validateConfiguration() {
      if (!Number.isInteger(extractSize) || extractSize < 1) {
        throw new ConfigurationError(`OFF extract size must be a positive integer.`);
      }
    },

    async plan(ctx) {
      counts = emptyFilterCounts();
      runSeen = new Set();
      runCodes = new Set();
      sizes = emptySizeTally();
      newestChange = 0;
      if (ctx.mode === 'delta') return planDelta(ctx);
      feed = ctx.sampleSize !== null ? await openSample(ctx, ctx.sampleSize) : await openFull(ctx);
      return [{ part: 1 }];
    },

    async fetch(step, ctx): Promise<FetchResult<OffStep>> {
      if (step.delta) return fetchDelta({ ...step, delta: step.delta }, ctx);
      if (!feed || !dump) throw new Error('off: fetch before plan');
      const { rows, done } = await feed.take(extractSize);
      tallySizes(sizes, rows);
      for (const r of rows) {
        const t = Number(r.last_modified_t);
        if (Number.isFinite(t) && t > newestChange) newestChange = t;
      }
      // The last part repeats the dump with its snapshot, which only the whole file can give.
      const snapshotAt = newestChange > 0 ? new Date(newestChange * 1000).toISOString() : null;
      return {
        response: {
          body: toExtract(rows),
          fetchedAt: dump.fetchedAt,
          url: dump.url,
          status: 200,
          contentType: EXTRACT_CONTENT_TYPE,
        },
        next: done ? [] : [{ part: step.part + 1 }],
        dump: done ? { ...dump, snapshotAt } : step.part === 1 ? dump : undefined,
        events: [filterEvent(counts), ...(done ? [sizeEvent(sizes)] : [])],
      };
    },

    parse(raw: RawPayload): ParseResult {
      return { records: parseExtract(raw.body).map((r) => toProductRecord(r, raw.fetchedAt)) };
    },

    async dispose() {
      await feed?.close();
      feed = null;
      held = null;
    },
  };
}
