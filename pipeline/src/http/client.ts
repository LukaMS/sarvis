// The one fetch path for every source. It enforces CLAUDE.md's scraper rules:
// - the Sarvis User-Agent (D-015);
// - at most 1 request per second per host, slower if the source row or Crawl-delay asks;
// - robots.txt, checked before any request to a path;
// - backoff with jitter on 5xx and network errors;
// - 403 and 429 stop the source (SourceBlockedError); a 429 honours Retry-After once first;
// - an on-disk cache with a TTL, revalidated with ETag / Last-Modified. A POST 200 is cached too,
//   keyed on its body (P2.24): the POST sources (Wikidata SPARQL, StatCan WDS) only read.
// Large files go through `stream` and `download` (P3.3): the same rules, but the body is never
// held in memory.
import { Readable } from 'node:stream';

import { Agent } from 'undici';

import {
  CancelledError,
  ConfigurationError,
  NetworkError,
  RobotsDisallowedError,
  SourceResponseError,
  classifyError,
  errorFromStatus,
} from '../errors.ts';
import { userAgent as buildUserAgent } from '../index.ts';
import { createLogger, type Logger } from '../log.ts';
import {
  KEPT_HEADERS,
  cacheKey,
  createDiskCache,
  type CachedResponse,
  type HttpCache,
} from './cache.ts';
import { type DownloadOptions, type DownloadResult, downloadToCache } from './download.ts';
import { type RetryOptions, sleep, withRetry } from './retry.ts';
import { ALLOW_ALL, DISALLOW_ALL, policyFromText, type RobotsPolicy } from './robots.ts';

/** The ceiling for every host, whatever a source row says (CLAUDE.md "Scrapers"). */
export const MAX_RATE_PER_SEC = 1;
/** The robots.txt product token: the User-Agent's name, lower case. */
export const ROBOTS_TOKEN = 'sarvis';

const REDIRECTS: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

export interface HttpClientOptions {
  /** Requests per second per host. Defaults to 1 and is capped at 1 and at `sourceRateLimitPerSec`. */
  ratePerSec?: number;
  /** `sources.rate_limit_per_sec`; never exceeded. */
  sourceRateLimitPerSec?: number | null;
  userAgent?: string;
  /** The response cache; `null` turns it off. Defaults to the disk cache in .cache/http/. */
  cache?: HttpCache | null;
  /** How long a cached response is served without a request. Defaults to 12 hours. */
  cacheTtlMs?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** A 429's Retry-After longer than this isn't waited for: the source stops at once. */
  maxRetryAfterMs?: number;
  /**
   * How long a 429 without a Retry-After header waits (once per request) before the retry.
   * Unset: such a 429 stops the source at once.
   */
  missingRetryAfterMs?: number;
  /**
   * Absolute URL prefixes whose robots.txt check is skipped: documented API endpoints the host
   * disallows for crawlers (D-065). Everything else about a request is unchanged.
   */
  robotsExempt?: readonly string[];
  /** Per request. For `stream` and `download`: the longest wait for the headers or the next chunk. */
  timeoutMs?: number;
  /**
   * How long a connection may take to open, TLS included. Unset: Node's own limit of 10 seconds, which
   * `timeoutMs` doesn't change. The time counts towards `timeoutMs`, so keep it lower.
   */
  connectTimeoutMs?: number;
  /** Where `download` keeps files. Defaults to the repo-root .cache/dumps/. */
  dumpDir?: string;
  signal?: AbortSignal;
  log?: Logger;
}

export interface HttpRequest {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  /** Overrides the client's TTL for this request; 0 always revalidates. */
  cacheTtlMs?: number;
  /**
   * Ask again for a robots.txt that was unreachable earlier in this run. Without it the host stays
   * disallowed for the whole run (D-043). For a source that waits before it tries again.
   */
  recheckRobots?: boolean;
}

export interface HttpResponse {
  url: string;
  status: number;
  /** Header names in lower case. */
  headers: Record<string, string>;
  body: string;
  /** When the body was fetched, or last confirmed by a 304 (ISO). Provenance `fetched_at`. */
  fetchedAt: string;
  /** `ttl`: served without a request; `revalidated`: a 304 confirmed it; `null`: fetched now. */
  cache: 'ttl' | 'revalidated' | null;
}

export interface StreamRequest {
  url: string;
  headers?: Record<string, string>;
}

export interface HttpStream {
  /** The final URL, after redirects. */
  url: string;
  /** 2xx, or 304 when the request sent validators. */
  status: number;
  /** Header names in lower case. */
  headers: Record<string, string>;
  /** When the headers arrived (ISO). */
  fetchedAt: string;
  /** The body as it arrives (empty for a 304). Destroying it closes the connection. */
  body: Readable;
}

export interface HttpClient {
  request(req: HttpRequest): Promise<HttpResponse>;
  get(url: string, headers?: Record<string, string>): Promise<HttpResponse>;
  /**
   * A GET whose body is read as a stream, never held whole. Robots, the limiter and the UA work as
   * for `request`; retries cover the request up to the headers. Not cached.
   */
  stream(req: StreamRequest): Promise<HttpStream>;
  /** Downloads a large file to the dump cache, revalidating a copy it already has (download.ts). */
  download(url: string, opts?: DownloadOptions): Promise<DownloadResult>;
}

/**
 * Per-host spacing: a token bucket of capacity 1, so there are no bursts. Each call joins the
 * host's queue synchronously, so concurrent callers queue up and different hosts don't wait on
 * each other. A caller waits `intervalMs` from when the previous one actually went out, not
 * from a booked slot, so a late wake-up never makes the next request early (P2.21).
 */
export class HostLimiter {
  /** Per host: resolves with the time the last queued caller's request went out. */
  private readonly last = new Map<string, Promise<number>>();

  /**
   * Waits for the host's turn, then calls `start` (which issues the request) and returns its
   * result. The turn is stamped after `start` returns, so any setup before the send never makes
   * the next request early (P2.23).
   */
  async run<T>(
    host: string,
    intervalMs: number,
    start: () => T,
    signal?: AbortSignal,
  ): Promise<Awaited<T>> {
    const previous = this.last.get(host);
    let done!: (at: number) => void;
    this.last.set(
      host,
      new Promise((resolve) => {
        done = resolve;
      }),
    );
    let sent: T;
    try {
      const after = (previous ? await previous : -Infinity) + intervalMs;
      // Re-check after waking: a timer can fire a millisecond early.
      for (let wait = after - Date.now(); wait > 0; wait = after - Date.now()) {
        await sleep(wait, signal);
      }
      sent = start();
    } finally {
      // A cancelled or failed caller still holds its turn, so the next one keeps the spacing.
      done(Date.now());
    }
    return await sent;
  }
}

export function effectiveRate(ratePerSec?: number, sourceLimit?: number | null): number {
  const rate = Math.min(ratePerSec ?? MAX_RATE_PER_SEC, sourceLimit ?? Infinity, MAX_RATE_PER_SEC);
  if (!(rate > 0)) throw new ConfigurationError(`The request rate must be above 0 (got ${rate}).`);
  return rate;
}

/** Retry-After as seconds or an HTTP date, in ms; undefined when missing or unreadable. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

export function createHttpClient(options: HttpClientOptions = {}): HttpClient {
  const intervalMs = 1000 / effectiveRate(options.ratePerSec, options.sourceRateLimitPerSec);
  const ua = options.userAgent ?? buildUserAgent();
  const cache = options.cache === undefined ? createDiskCache() : options.cache;
  const defaultTtl = options.cacheTtlMs ?? 12 * 60 * 60 * 1000;
  const timeoutMs = options.timeoutMs ?? 30_000;
  // Its own connections, only for a source that asks; every other one keeps Node's.
  const dispatcher =
    options.connectTimeoutMs === undefined
      ? undefined
      : new Agent({ connect: { timeout: options.connectTimeoutMs } });
  const maxRetryAfterMs = options.maxRetryAfterMs ?? 60_000;
  const missingRetryAfterMs = options.missingRetryAfterMs;
  const outer = options.signal;
  const log = options.log ?? createLogger();
  const limiter = new HostLimiter();
  const robots = new Map<string, Promise<RobotsPolicy>>();
  const exempt = (options.robotsExempt ?? []).map((p) => parseUrl(p).href);
  const exemptNoted = new Set<string>();

  /** Whether `url` is under an exempt prefix (same origin, path at a segment boundary). */
  function isExempt(url: URL): boolean {
    return exempt.some((p) => {
      if (!url.href.startsWith(p)) return false;
      const rest = url.href.slice(p.length);
      return rest === '' || p.endsWith('/') || /^[/?#]/.test(rest);
    });
  }

  function noteExemption(url: URL): void {
    const prefix = exempt.find((p) => url.href.startsWith(p)) as string;
    if (exemptNoted.has(prefix)) return;
    exemptNoted.add(prefix);
    log.info('robots.txt check skipped for a documented API endpoint (D-065)', { prefix });
  }

  /**
   * One HTTP request, after waiting for the host's slot. Network failures become NetworkError.
   * With `idle`, its timer starts when the request goes out and keeps running while the body
   * streams; without, the whole request gets `timeoutMs`.
   */
  async function send(
    url: URL,
    init: RequestInit,
    crawlDelayMs: number,
    idle?: IdleTimer,
  ): Promise<Response> {
    const start = () => {
      let limit: AbortSignal;
      if (idle) {
        idle.touch();
        limit = idle.signal;
      } else {
        limit = AbortSignal.timeout(timeoutMs);
      }
      const signal = outer ? AbortSignal.any([outer, limit]) : limit;
      return fetch(url, dispatcher ? { ...init, signal, dispatcher } : { ...init, signal });
    };
    try {
      return await limiter.run(url.hostname, Math.max(intervalMs, crawlDelayMs), start, outer);
    } catch (err) {
      if (outer?.aborted) throw new CancelledError();
      if (classifyError(err).type === 'network_error') {
        throw new NetworkError(`Request failed: ${url.href}`, err);
      }
      throw err;
    }
  }

  async function robotsFor(url: URL, recheck: boolean): Promise<RobotsPolicy> {
    let policy = robots.get(url.origin);
    if (policy && recheck && (await policy).unreachable) {
      // A concurrent caller may have asked again already; then this one shares its answer.
      if (robots.get(url.origin) === policy) robots.delete(url.origin);
      policy = robots.get(url.origin);
    }
    if (!policy) {
      policy = fetchRobots(new URL('/robots.txt', url.origin));
      robots.set(url.origin, policy);
    }
    return policy;
  }

  async function fetchRobots(robotsUrl: URL): Promise<RobotsPolicy> {
    try {
      const res = await send(robotsUrl, { headers: { 'user-agent': ua } }, 0);
      if (res.ok) return policyFromText(await res.text(), ROBOTS_TOKEN);
      await res.body?.cancel();
      if (res.status >= 400 && res.status < 500) return ALLOW_ALL;
      log.warn('robots.txt unavailable; treating the host as disallowed', {
        url: robotsUrl.href,
        status: res.status,
      });
      return DISALLOW_ALL;
    } catch (err) {
      if (err instanceof CancelledError) throw err;
      log.warn('robots.txt unreachable; treating the host as disallowed', {
        url: robotsUrl.href,
        err,
      });
      return DISALLOW_ALL;
    }
  }

  /**
   * Robots, redirects, the host limiter and one Retry-After wait. Resolves with a 2xx or 304
   * response whose body is unread; any other status throws. Redirects are followed by hand, so
   * each target is robots-checked and rate-limited too.
   */
  async function open(
    target: URL,
    init: RequestInit,
    state: { retryAfterUsed: boolean; recheckRobots?: boolean },
    idle?: IdleTimer,
    hops = 0,
  ): Promise<{ target: URL; res: Response; fields: Record<string, unknown> }> {
    let crawlDelayMs = 0;
    if (isExempt(target)) {
      noteExemption(target);
    } else {
      const policy = await robotsFor(target, state.recheckRobots ?? false);
      if (!policy.isAllowed(target.pathname + target.search)) {
        throw new RobotsDisallowedError(target.href, { unreachable: policy.unreachable });
      }
      crawlDelayMs = policy.crawlDelayMs;
    }
    const started = Date.now();
    const res = await send(target, { ...init, redirect: 'manual' }, crawlDelayMs, idle);
    const fields = { url: target.href, status: res.status, durationMs: Date.now() - started };

    if (REDIRECTS.has(res.status)) {
      await res.body?.cancel();
      const location = res.headers.get('location');
      if (!location || hops >= MAX_REDIRECTS) {
        throw new SourceResponseError(
          res.status,
          `${location ? 'Too many redirects' : 'Redirect without a Location'}: ${target.href}`,
        );
      }
      // 301/302/303 turn a POST into a GET, as browsers and fetch do.
      const next =
        res.status <= 303 && init.method === 'POST'
          ? { ...init, method: 'GET', body: undefined }
          : init;
      log.debug('http redirect', fields);
      return open(new URL(location, target), next, state, idle, hops + 1);
    }
    if (res.ok || res.status === 304) return { target, res, fields };

    await res.body?.cancel();
    const retryAfterMs = parseRetryAfter(res.headers.get('retry-after'));
    const waitMs = retryAfterMs ?? missingRetryAfterMs;
    if (
      res.status === 429 &&
      !state.retryAfterUsed &&
      waitMs !== undefined &&
      waitMs <= maxRetryAfterMs
    ) {
      state.retryAfterUsed = true;
      log.warn('http 429; waiting for Retry-After once', {
        ...fields,
        retryAfterMs: waitMs,
        header: retryAfterMs !== undefined,
      });
      await sleep(waitMs, outer);
      return open(target, init, state, idle, hops);
    }
    throw errorFromStatus(res.status, target.href, { retryAfterMs });
  }

  const retryOptions = (url: URL): RetryOptions => ({
    maxAttempts: options.maxAttempts ?? 4,
    baseDelayMs: options.baseDelayMs ?? 1000,
    maxDelayMs: options.maxDelayMs ?? 30_000,
    signal: outer,
    onRetry: (retryAttempt, err, delayMs) =>
      log.warn('http retry', { url: url.href, retryAttempt, delayMs, err }),
  });

  async function request(req: HttpRequest): Promise<HttpResponse> {
    const url = parseUrl(req.url);
    const method = req.method ?? 'GET';
    const ttl = req.cacheTtlMs ?? defaultTtl;
    const key = cacheKey(method, url.href, req.body);
    const cached = await cache?.get(key);
    if (cached && Date.now() - Date.parse(cached.fetchedAt) < ttl) {
      return fromCache(cached, 'ttl');
    }

    const headers: Record<string, string> = { ...req.headers, 'user-agent': ua };
    // Validators only on a GET: a matching If-None-Match on a POST means 412, not 304 (RFC 9110
    // §13.1.2), so an expired POST entry is simply fetched again.
    if (method === 'GET' && cached?.headers.etag) headers['if-none-match'] = cached.headers.etag;
    if (method === 'GET' && cached?.headers['last-modified']) {
      headers['if-modified-since'] = cached.headers['last-modified'];
    }
    const state = { retryAfterUsed: false, recheckRobots: req.recheckRobots };

    return withRetry(async () => {
      const { target, res, fields } = await open(url, { method, headers, body: req.body }, state);
      if (res.status === 304) {
        await res.body?.cancel();
        if (!cached) throw errorFromStatus(304, target.href);
        const refreshed = { ...cached, fetchedAt: new Date().toISOString() };
        await cache?.set(refreshed);
        log.debug('http 304', fields);
        return fromCache(refreshed, 'revalidated');
      }
      const out: HttpResponse = {
        url: target.href,
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: await res.text(),
        fetchedAt: new Date().toISOString(),
        cache: null,
      };
      if (cache && res.status === 200) await cache.set(toEntry(key, out));
      log.debug('http ok', fields);
      return out;
    }, retryOptions(url));
  }

  async function stream(req: StreamRequest): Promise<HttpStream> {
    const url = parseUrl(req.url);
    const headers: Record<string, string> = { ...req.headers, 'user-agent': ua };
    const state = { retryAfterUsed: false };

    return withRetry(async () => {
      const idle = idleTimer(timeoutMs);
      try {
        const { target, res, fields } = await open(url, { headers }, state, idle);
        log.debug('http stream', fields);
        return {
          url: target.href,
          status: res.status,
          headers: Object.fromEntries(res.headers),
          fetchedAt: new Date().toISOString(),
          body: nodeBody(res, idle, target.href, outer),
        };
      } catch (err) {
        idle.stop();
        throw err;
      }
    }, retryOptions(url));
  }

  const client: HttpClient = {
    request,
    get: (url, headers) => request({ url, headers }),
    stream,
    download: (url, opts) =>
      downloadToCache({ http: client, retry: retryOptions(parseUrl(url)), log }, url, {
        dir: options.dumpDir,
        ...opts,
      }),
  };
  return client;
}

function parseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigurationError(`Not a valid URL: ${raw}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ConfigurationError(`Only http(s) URLs can be fetched: ${url.href}`);
  }
  return url;
}

/** A timeout that restarts on every `touch`: the longest wait for the headers or the next chunk. */
interface IdleTimer {
  signal: AbortSignal;
  touch(): void;
  stop(): void;
  /** Aborts the request now, which closes its connection. */
  abort(): void;
}

function idleTimer(ms: number): IdleTimer {
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => clearTimeout(timer);
  return {
    signal: ctl.signal,
    touch() {
      stop();
      timer = setTimeout(
        () => ctl.abort(new DOMException(`No data for ${ms} ms`, 'TimeoutError')),
        ms,
      );
      timer.unref();
    },
    stop,
    abort() {
      stop();
      ctl.abort();
    },
  };
}

/**
 * The fetch body as a Node stream. Each chunk restarts the idle timer. Destroying the stream
 * before the end aborts the request, so stopping early closes the connection.
 */
function nodeBody(res: Response, idle: IdleTimer, href: string, outer?: AbortSignal): Readable {
  if (!res.body) {
    idle.stop();
    return Readable.from([]);
  }
  const reader = res.body.getReader();
  let finished = false;
  return new Readable({
    read() {
      reader.read().then(
        ({ done, value }) => {
          if (done) {
            finished = true;
            idle.stop();
            this.push(null);
          } else {
            idle.touch();
            this.push(value);
          }
        },
        (err: unknown) =>
          this.destroy(
            outer?.aborted
              ? new CancelledError()
              : new NetworkError(`Body interrupted: ${href}`, err),
          ),
      );
    },
    destroy(err, callback) {
      idle.stop();
      if (!finished) idle.abort();
      callback(err);
    },
  });
}

function toEntry(key: string, res: HttpResponse): CachedResponse {
  const headers: Record<string, string> = {};
  for (const name of KEPT_HEADERS) {
    const value = res.headers[name];
    if (value !== undefined) headers[name] = value;
  }
  return {
    key,
    url: res.url,
    status: res.status,
    headers,
    body: res.body,
    fetchedAt: res.fetchedAt,
  };
}

function fromCache(entry: CachedResponse, how: 'ttl' | 'revalidated'): HttpResponse {
  return {
    url: entry.url,
    status: entry.status,
    headers: entry.headers,
    body: entry.body,
    fetchedAt: entry.fetchedAt,
    cache: how,
  };
}
