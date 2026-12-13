// The on-scan Open Food Facts API lookup (S2, P4B.6, D-121). A barcode the catalog doesn't show is
// asked of OFF's product API once; a product OFF has is mapped exactly as the bulk import maps it
// (toProductRecord, `off@` version), validated, and written by the product writer under the
// `off-api` source, so the next scan reads it from the catalog. Every outcome is kept in
// `off_lookups` with the API's answer (the raw copy), and a miss isn't asked again for a week.
// A stored product whose brand string already names a known brand is linked to it at once
// (linkLookupBrand, P4B.7), so the first scan shows the owner; link-brands does the rest later.
// Since P5B.10 (D-148) a code with a UPC-E form is asked in that form too, and each caller (a
// signed-in user, or a guest's address) has an hourly and daily budget under the global caps.
//
// Platform-neutral: the `off-lookup` edge function (Deno) and the dev-database test (Node) both
// call lookupOffProduct with their own client and fetch.
import { type RecordInputOf, normalizeGtin, upcEToUpcA, validateBatch } from '@sarvis/core';

import type { ServiceClient } from '../../db/client.ts';
import { productWriter } from '../../db/writers/products.ts';
import { linkLookupBrand } from '../../jobs/link-brands.ts';
import type { SourceRow } from '../source.ts';
import type { OffRow } from './csv.ts';
import { deltaRow } from './delta.ts';
import { toProductRecord } from './map.ts';

export const OFF_API_KEY = 'off-api';
export const OFF_API_BASE = 'https://world.openfoodfacts.org/api/v2/product/';
/** The fields the mapping reads (the CSV extract's columns, D-048). */
export const OFF_API_FIELDS = [
  'code',
  'product_name',
  'product_name_en',
  'brands',
  'categories_tags',
  'labels_tags',
  'countries_tags',
  'quantity',
  'product_quantity',
  'last_modified_t',
  'image_url',
] as const;
export const OFF_API_TIMEOUT_MS = 8000;
/** OFF allows 15 product reads a minute per IP (SOURCES S2); we stay under it across all callers. */
export const OFF_API_PER_MINUTE = 10;
/** Requests to OFF a day, across all callers (P5B.10, D-148). */
export const OFF_API_PER_DAY = 1500;
/** Lookups that reach OFF per caller (a signed-in user, or a guest's address) per hour and day. */
export const OFF_API_CALLER_PER_HOUR = 10;
export const OFF_API_CALLER_PER_DAY = 30;
/** How long a miss (or a stored product that's hidden) is answered from `off_lookups`. */
export const OFF_API_MISS_TTL = '7 days';

export type LookupOutcome =
  | { status: 'found'; productId: string; fromOff: boolean }
  | { status: 'not_found'; reason: string; cached: boolean }
  /**
   * The per-minute cap is reached, or the same code is being looked up right now. `caller_limit`:
   * this caller's hourly or daily budget is used up; `daily_limit`: everyone's is (P5B.10).
   */
  | { status: 'busy'; reason?: 'caller_limit' | 'daily_limit' }
  | { status: 'invalid' }
  | { status: 'error'; message: string };

export interface LookupDeps {
  db: ServiceClient;
  fetch: typeof fetch;
  /** `Sarvis/<version> (<contact email>)`, as OFF asks. */
  userAgent: string;
  /** The caller's budget key (caller.ts callerKey), asked for only when OFF would be called. */
  caller: () => Promise<string>;
  now?: () => Date;
  perMinute?: number;
  perDay?: number;
  callerPerHour?: number;
  callerPerDay?: number;
  missTtl?: string;
}

/** The code to ask OFF for: a GTIN-14 without its padding, as EAN-8 or EAN-13. */
export function offApiCode(gtin: string): string {
  const bare = gtin.replace(/^0+/, '');
  return bare.length <= 8 ? bare.padStart(8, '0') : bare.padStart(13, '0');
}

/**
 * The UPC-E a GTIN-14 compresses to (number system 0), or null. The inverse of core's upcEToUpcA,
 * checked by expanding it again.
 */
export function upcECode(gtin: string): string | null {
  if (!/^000[0-9]{11}$/.test(gtin)) return null;
  const a = gtin.slice(2);
  const m = a.slice(1, 6);
  const p = a.slice(6, 11);
  let d: string | null = null;
  if ('012'.includes(m[2] as string) && m.slice(3) === '00' && p.startsWith('00')) {
    d = `${m.slice(0, 2)}${p.slice(2)}${m[2]}`;
  } else if (m.slice(3) === '00' && p.startsWith('000')) {
    d = `${m.slice(0, 3)}${p.slice(3)}3`;
  } else if (m[4] === '0' && p.startsWith('0000')) {
    d = `${m.slice(0, 4)}${p[4]}4`;
  } else if (p.startsWith('0000') && (p[4] as string) >= '5') {
    d = `${m}${p[4]}`;
  }
  if (d === null) return null;
  const upcE = `0${d}${a[11]}`;
  return upcEToUpcA(upcE) === a ? upcE : null;
}

/**
 * The codes to ask OFF for, in order. OFF keys a product by the code its contributor scanned and
 * doesn't map one form to the other, so a code with a UPC-E form is asked as that first (dev's OFF
 * rows: 1,000 such codes keyed by the 8 digits, 577 by the 13), then as the EAN-13.
 */
export function offApiCodes(gtin: string): string[] {
  const upcE = upcECode(gtin);
  return upcE ? [upcE, offApiCode(gtin)] : [offApiCode(gtin)];
}

export function offApiUrl(gtin: string): string {
  return offApiCodeUrl(offApiCode(gtin));
}

export function offApiCodeUrl(code: string): string {
  return `${OFF_API_BASE}${code}.json?fields=${OFF_API_FIELDS.join(',')}`;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const blank = (s: string) => s.trim() === '';

export type ApiAnswer = { kind: 'product'; row: OffRow } | { kind: 'missing'; reason: string };

/**
 * OFF's answer as the row the CSV export would give, or why there's nothing to keep. The import's
 * filter applies, except the Canada rule: a scan finds products OFF lists for other countries.
 */
export function parseApiAnswer(httpStatus: number, body: unknown): ApiAnswer {
  if (httpStatus === 404 || (isObject(body) && body.status === 0)) {
    return { kind: 'missing', reason: 'not_in_off' };
  }
  const product = isObject(body) && isObject(body.product) ? body.product : null;
  if (!product) return { kind: 'missing', reason: 'no_product' };
  const base = deltaRow({ code: (body as Json).code, ...product });
  if (!base) return { kind: 'missing', reason: 'no_code' };
  const image = typeof product.image_url === 'string' ? product.image_url.trim() : '';
  const row: OffRow = { ...base, image_url: image };
  if (blank(row.product_name)) return { kind: 'missing', reason: 'no_name' };
  if (blank(row.brands) && blank(row.categories_tags)) {
    return { kind: 'missing', reason: 'no_brand_or_category' };
  }
  return { kind: 'product', row };
}

/** The bulk import's record, under the API source and method. */
export function lookupRecord(row: OffRow, fetchedAt: string): RecordInputOf<'product'> {
  return { ...toProductRecord(row, fetchedAt), source_key: OFF_API_KEY, method: 'api' };
}

/**
 * Removes call rows older than a day, the longest window off_lookup_claim counts, so a caller key
 * isn't kept longer than it is needed (D-148). Best effort: the claim ignores old rows anyway.
 */
async function forgetOldCalls(db: ServiceClient, now: Date): Promise<void> {
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  await db.from('off_lookup_calls').delete().lt('called_at', dayAgo);
}

async function visibleProduct(db: ServiceClient, gtin: string): Promise<string | null> {
  const { data, error } = await db.rpc('find_product_by_gtin', { p_gtin: gtin });
  if (error) throw new Error(`find_product_by_gtin: ${error.message}`);
  return data ?? null;
}

async function loadSource(db: ServiceClient): Promise<SourceRow | null> {
  const { data, error } = await db
    .from('sources')
    .select('id, key, verdict, enabled, rate_limit_per_sec')
    .eq('key', OFF_API_KEY)
    .maybeSingle();
  if (error) throw new Error(`sources: ${error.message}`);
  return data
    ? {
        ...data,
        verdict: data.verdict as SourceRow['verdict'],
        rate_limit_per_sec: Number(data.rate_limit_per_sec),
      }
    : null;
}

interface Finish {
  outcome: 'found' | 'not_found' | 'error';
  reason?: string | null;
  product_id?: string | null;
  http_status?: number | null;
  response?: unknown;
  method_version?: string | null;
  /** The code forms sent to OFF, in order. */
  asked?: string[];
}

async function finish(db: ServiceClient, gtin: string, f: Finish): Promise<void> {
  const { error } = await db
    .from('off_lookups')
    .update({
      outcome: f.outcome,
      reason: f.reason?.slice(0, 300) ?? null,
      product_id: f.product_id ?? null,
      http_status: f.http_status ?? null,
      response: (f.response ?? null) as never,
      method_version: f.method_version ?? null,
      asked: f.asked && f.asked.length > 0 ? f.asked : null,
    })
    .eq('gtin', gtin);
  if (error) throw new Error(`off_lookups: ${error.message}`);
}

/**
 * Finds a scanned code: in the catalog first, then (once, within the cap) in OFF. A product OFF
 * has is stored and returned; the app then opens it like any other.
 */
export async function lookupOffProduct(code: string, deps: LookupDeps): Promise<LookupOutcome> {
  const { db } = deps;
  const n = normalizeGtin(code);
  if (n.kind !== 'gtin') return { status: 'invalid' };
  const gtin = n.value;

  const inCatalog = await visibleProduct(db, gtin);
  if (inCatalog) return { status: 'found', productId: inCatalog, fromOff: false };

  const source = await loadSource(db);
  if (!source || !source.enabled || source.verdict !== 'use') {
    return { status: 'not_found', reason: 'source_disabled', cached: false };
  }

  const codes = offApiCodes(gtin);
  const { data: claim, error: claimError } = await db.rpc('off_lookup_claim', {
    p_gtin: gtin,
    p_caller: await deps.caller(),
    p_requests: codes.length,
    p_miss_ttl: deps.missTtl ?? OFF_API_MISS_TTL,
    p_per_minute: deps.perMinute ?? OFF_API_PER_MINUTE,
    p_per_day: deps.perDay ?? OFF_API_PER_DAY,
    p_caller_per_hour: deps.callerPerHour ?? OFF_API_CALLER_PER_HOUR,
    p_caller_per_day: deps.callerPerDay ?? OFF_API_CALLER_PER_DAY,
  });
  if (claimError) throw new Error(`off_lookup_claim: ${claimError.message}`);
  await forgetOldCalls(db, deps.now?.() ?? new Date());
  if (claim === 'cached') return { status: 'not_found', reason: 'cached', cached: true };
  if (claim === 'caller_limit' || claim === 'daily_limit') return { status: 'busy', reason: claim };
  if (claim !== 'go') return { status: 'busy' };

  const fetchedAt = (deps.now?.() ?? new Date()).toISOString();
  // Each form in turn; the next is asked only when OFF has no product under this one.
  const asked: string[] = [];
  let httpStatus = 0;
  let body: unknown = null;
  let answer: ApiAnswer = { kind: 'missing', reason: 'not_in_off' };
  for (const offCode of codes) {
    asked.push(offCode);
    body = null;
    try {
      const res = await deps.fetch(offApiCodeUrl(offCode), {
        headers: { 'User-Agent': deps.userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(OFF_API_TIMEOUT_MS),
      });
      httpStatus = res.status;
      const text = await res.text();
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await finish(db, gtin, { outcome: 'error', reason: `fetch: ${message}`, asked });
      return { status: 'error', message: 'Open Food Facts did not answer.' };
    }

    if (httpStatus !== 200 && httpStatus !== 404) {
      await finish(db, gtin, { outcome: 'error', reason: 'http', http_status: httpStatus, asked });
      return { status: 'error', message: `Open Food Facts answered ${httpStatus}.` };
    }
    answer = parseApiAnswer(httpStatus, body);
    if (answer.kind === 'product' || answer.reason !== 'not_in_off') break;
  }

  if (answer.kind === 'missing') {
    await finish(db, gtin, {
      outcome: 'not_found',
      reason: answer.reason,
      http_status: httpStatus,
      response: body,
      asked,
    });
    return { status: 'not_found', reason: answer.reason, cached: false };
  }

  const record = lookupRecord(answer.row, fetchedAt);
  const batch = validateBatch('product', [record]);
  const valid = batch.valid[0];
  if (!valid) {
    const failure = batch.failures[0];
    const reason = `invalid: ${failure?.rule ?? 'unknown'} ${failure?.message ?? ''}`.trim();
    await finish(db, gtin, {
      outcome: 'not_found',
      reason,
      http_status: httpStatus,
      response: body,
      method_version: record.method_version,
      asked,
    });
    return { status: 'not_found', reason: 'invalid', cached: false };
  }

  try {
    const written = await productWriter(db).upsert([valid], {
      runId: null,
      source,
      rawObjectId: null,
    });
    if (written.rejected.length > 0) {
      throw new Error(written.rejected.map((r) => `${r.key}: ${r.message}`).join('; '));
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await finish(db, gtin, {
      outcome: 'error',
      reason: `write: ${message}`,
      http_status: httpStatus,
      response: body,
      method_version: valid.method_version,
      asked,
    });
    return { status: 'error', message: 'The product could not be saved.' };
  }

  const shown = await visibleProduct(db, gtin);
  let productId = shown;
  if (!productId && valid.gtin) {
    const { data } = await db.from('products').select('id').eq('gtin', valid.gtin).maybeSingle();
    productId = data?.id ?? null;
  }
  // The brand link is a convenience: a failure leaves the product unlinked for the job to link.
  let brandNote: string | null = null;
  if (productId) {
    try {
      await linkLookupBrand(db, productId);
    } catch (e) {
      brandNote = `brand_link: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  await finish(db, gtin, {
    outcome: 'found',
    reason: shown ? brandNote : 'hidden',
    product_id: productId,
    http_status: httpStatus,
    response: body,
    method_version: valid.method_version,
    asked,
  });
  return shown
    ? { status: 'found', productId: shown, fromOff: true }
    : { status: 'not_found', reason: 'hidden', cached: false };
}
