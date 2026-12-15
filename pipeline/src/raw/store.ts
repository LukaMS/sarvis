// Raw store (CLAUDE.md "Raw data", D-010, D-044). Every response is redacted, wrapped in a small
// JSON envelope, gzipped and uploaded to the private `raw` bucket before it is parsed, and gets a
// `raw_objects` row. Parsers read it back with readRaw(), so they can re-run without fetching again.
import { createHash, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { constants, gunzip, gzip } from 'node:zlib';

import { z } from 'zod';

import type { ServiceClient } from '../db/client.ts';
import { DatabaseError, NotFoundError, SchemaValidationError } from '../errors.ts';
import { withRetry } from '../http/retry.ts';
import { redactBody, redactHeaders, redactUrl } from './redact.ts';
import { expiresAt, retentionFor } from './retention.ts';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

export const RAW_BUCKET = 'raw';
export const RAW_FORMAT = 'sarvis-raw/1';
const GZIP_CONTENT_TYPE = 'application/gzip';
const DEFAULT_BODY_TYPE = 'application/json';

/** What gets stored. An HttpResponse from the polite client fits as it is. */
export interface RawInput {
  body: string;
  fetchedAt: string | Date;
  /** The request URL. Credential query parameters are redacted before storing. */
  url?: string | null;
  status?: number | null;
  headers?: Record<string, string>;
  /** Defaults to the `content-type` header, then application/json. */
  contentType?: string;
}

const envelopeSchema = z.object({
  format: z.literal(RAW_FORMAT),
  request_url: z.string().nullable(),
  http_status: z.number().int().nullable(),
  content_type: z.string(),
  fetched_at: z.string(),
  headers: z.record(z.string(), z.string()),
  body: z.string(),
});

export type RawEnvelope = z.infer<typeof envelopeSchema>;

export interface EncodedRaw {
  envelope: RawEnvelope;
  gz: Buffer;
  /** sha-256 of the redacted body, so the same response always has the same hash. */
  sha256: string;
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** The redacted envelope a response is stored as. A dry run parses this without storing it. */
export function envelopeOf(input: RawInput): RawEnvelope {
  const headers = redactHeaders(input.headers ?? {});
  const contentType = input.contentType ?? headers['content-type'] ?? DEFAULT_BODY_TYPE;
  return {
    format: RAW_FORMAT,
    request_url: input.url == null ? null : redactUrl(input.url),
    http_status: input.status ?? null,
    content_type: contentType,
    fetched_at: input.fetchedAt instanceof Date ? input.fetchedAt.toISOString() : input.fetchedAt,
    headers,
    body: redactBody(input.body, contentType),
  };
}

/** Redacts and gzips a response. Pure apart from the CPU work. */
export async function encodeRaw(input: RawInput): Promise<EncodedRaw> {
  const envelope = envelopeOf(input);
  const gz = await gzipAsync(Buffer.from(JSON.stringify(envelope), 'utf8'), {
    level: constants.Z_BEST_COMPRESSION,
  });
  return { envelope, gz, sha256: sha256Hex(envelope.body) };
}

export async function decodeRaw(gz: Uint8Array): Promise<RawEnvelope> {
  let json: unknown;
  try {
    json = JSON.parse((await gunzipAsync(gz)).toString('utf8'));
  } catch (err) {
    throw new SchemaValidationError('Raw file is not gzipped JSON.', err);
  }
  const parsed = envelopeSchema.safeParse(json);
  if (!parsed.success) {
    throw new SchemaValidationError(`Raw file envelope is invalid: ${parsed.error.message}`);
  }
  return parsed.data;
}

/** Object key inside the bucket. `storage_path` on the row is this with `raw/` in front. */
export function rawObjectKey(
  sourceKey: string,
  runId: string | null,
  seq: number | string,
): string {
  const name = typeof seq === 'number' ? String(seq).padStart(6, '0') : seq;
  return `${sourceKey}/${runId ?? 'adhoc'}/${name}.json.gz`;
}

export interface RawStoreContext {
  db: ServiceClient;
  sourceId: string;
  sourceKey: string;
  /** Null for files written outside a run; they go under `{source}/adhoc/`. */
  runId: string | null;
  /** OFF daily delta files keep a different retention from full extracts. */
  delta?: boolean;
  /** Called before each retry (the driver records a warn event). */
  onRetry?: (info: { path: string; attempt: number; delayMs: number; error: string }) => void;
  /** Attempts per upload and per insert (default 4). Tests set the delay to 0. */
  retry?: { maxAttempts?: number; baseDelayMs?: number };
}

/** A Storage or PostgREST error worth another try: no HTTP status (a dropped connection), 5xx or 429. */
export function isTransientStorageError(err: unknown): boolean {
  const e = err as { status?: unknown; statusCode?: unknown; code?: unknown } | null;
  const raw = e?.status ?? e?.statusCode;
  const status = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof status === 'number' && Number.isFinite(status)) return status >= 500 || status === 429;
  // PostgREST errors from a database constraint carry a SQLSTATE `code`; a network failure has none.
  return !(typeof e?.code === 'string' && e.code !== '');
}

class RetryableFailure extends Error {
  readonly original: unknown;
  constructor(original: unknown) {
    super('retryable');
    this.original = original;
  }
}

export interface StoredRaw {
  id: string;
  storagePath: string;
  sha256: string;
  /** Gzipped size: what the file costs in Storage. */
  byteSize: number;
  expiresAt: string | null;
}

/**
 * Uploads one response and records it. `seq` numbers the files of a run (the driver assigns it);
 * a file outside a run is named by its row id. Upload comes first so a row never points at nothing;
 * if the insert fails, the upload is removed again.
 */
export async function storeRaw(
  ctx: RawStoreContext,
  seq: number | null,
  input: RawInput,
): Promise<StoredRaw> {
  if (seq !== null && (!Number.isInteger(seq) || seq < 0)) {
    throw new SchemaValidationError(`Raw seq must be a non-negative integer, got ${seq}.`);
  }
  if (ctx.runId !== null && seq === null) {
    throw new SchemaValidationError('Raw files written in a run need a seq.');
  }
  const id = randomUUID();
  const encoded = await encodeRaw(input);
  const key = rawObjectKey(ctx.sourceKey, ctx.runId, seq ?? id);
  const storagePath = `${RAW_BUCKET}/${key}`;
  const expires = expiresAt(
    new Date(encoded.envelope.fetched_at),
    retentionFor(ctx.sourceKey, { delta: ctx.delta }),
  );

  const bucket = ctx.db.storage.from(RAW_BUCKET);
  const retry = {
    maxAttempts: ctx.retry?.maxAttempts ?? 4,
    baseDelayMs: ctx.retry?.baseDelayMs ?? 500,
    isRetryable: (e: unknown) => e instanceof RetryableFailure,
    onRetry: (attempt: number, e: unknown, delayMs: number) =>
      ctx.onRetry?.({
        path: storagePath,
        attempt,
        delayMs,
        error: (e instanceof RetryableFailure ? (e.original as Error)?.message : String(e)) ?? '',
      }),
  };

  // A retried upload may have landed the first time (D-164): from the second attempt on it
  // overwrites, which is safe because the key is this run's seq and the bytes are the same.
  await withRetry(async (attempt) => {
    const upload = await bucket.upload(key, encoded.gz, {
      contentType: GZIP_CONTENT_TYPE,
      upsert: attempt > 1,
    });
    if (upload.error) {
      if (isTransientStorageError(upload.error)) throw new RetryableFailure(upload.error);
      throw new DatabaseError(
        `Uploading ${storagePath} failed: ${upload.error.message}`,
        upload.error,
      );
    }
  }, retry).catch((err: unknown) => {
    if (err instanceof RetryableFailure) {
      const original = err.original as Error;
      throw new DatabaseError(`Uploading ${storagePath} failed: ${original.message}`, original);
    }
    throw err;
  });

  const row = {
    id,
    source_id: ctx.sourceId,
    run_id: ctx.runId,
    storage_path: storagePath,
    content_sha256: encoded.sha256,
    byte_size: encoded.gz.byteLength,
    content_type: encoded.envelope.content_type,
    request_url: encoded.envelope.request_url,
    http_status: encoded.envelope.http_status,
    fetched_at: encoded.envelope.fetched_at,
    expires_at: expires?.toISOString() ?? null,
  };
  try {
    await withRetry(async (attempt) => {
      const { error } = await ctx.db.from('raw_objects').insert(row);
      // A retried insert that landed the first time hits the primary key: the row is there.
      if (error && attempt > 1 && error.code === '23505') return;
      if (error) {
        if (isTransientStorageError(error)) throw new RetryableFailure(error);
        throw new DatabaseError(`Recording ${storagePath} failed: ${error.message}`, error);
      }
    }, retry);
  } catch (err) {
    await bucket.remove([key]).catch(() => undefined);
    if (err instanceof RetryableFailure) {
      const original = err.original as Error;
      throw new DatabaseError(`Recording ${storagePath} failed: ${original.message}`, original);
    }
    throw err;
  }
  return {
    id,
    storagePath,
    sha256: encoded.sha256,
    byteSize: row.byte_size,
    expiresAt: row.expires_at,
  };
}

export interface ReadRaw {
  id: string;
  sourceId: string;
  runId: string | null;
  storagePath: string;
  body: string;
  contentType: string;
  requestUrl: string | null;
  httpStatus: number | null;
  headers: Record<string, string>;
  fetchedAt: string;
}

function objectKeyOf(storagePath: string): string {
  return storagePath.slice(RAW_BUCKET.length + 1);
}

/**
 * Downloads and decompresses a stored response, checking it against the row's sha-256. Throws
 * NotFoundError when the row is gone, its file was deleted by retention, or the file is missing.
 */
export async function readRaw(db: ServiceClient, id: string): Promise<ReadRaw> {
  const { data: row, error } = await db
    .from('raw_objects')
    .select('id, source_id, run_id, storage_path, content_sha256, deleted_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new DatabaseError(`Reading raw object ${id} failed: ${error.message}`, error);
  if (!row) throw new NotFoundError(`Raw object ${id} does not exist.`);
  if (row.deleted_at) {
    throw new NotFoundError(`Raw object ${id} was deleted at ${row.deleted_at} (retention).`);
  }

  const download = await db.storage.from(RAW_BUCKET).download(objectKeyOf(row.storage_path));
  if (download.error) {
    throw new NotFoundError(
      `Raw file ${row.storage_path} could not be downloaded.`,
      download.error,
    );
  }
  const envelope = await decodeRaw(new Uint8Array(await download.data.arrayBuffer()));
  if (sha256Hex(envelope.body) !== row.content_sha256) {
    throw new SchemaValidationError(`Raw file ${row.storage_path} does not match its sha-256.`);
  }
  return {
    id: row.id,
    sourceId: row.source_id,
    runId: row.run_id,
    storagePath: row.storage_path,
    body: envelope.body,
    contentType: envelope.content_type,
    requestUrl: envelope.request_url,
    httpStatus: envelope.http_status,
    headers: envelope.headers,
    fetchedAt: envelope.fetched_at,
  };
}

/** Deletes the file and marks the row (`deleted_at`). The row stays as provenance (D-010). */
export async function deleteRawFile(db: ServiceClient, id: string): Promise<void> {
  const { data: row, error } = await db
    .from('raw_objects')
    .select('storage_path')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new DatabaseError(`Reading raw object ${id} failed: ${error.message}`, error);
  if (!row) throw new NotFoundError(`Raw object ${id} does not exist.`);
  await deleteRawFiles(db, [{ id, storagePath: row.storage_path }]);
}

const DELETE_CHUNK = 100;

/**
 * deleteRawFile for many files (the retention cleanup, P6.3): removes the files 100 at a time,
 * then marks those rows. Removing a file that is already gone succeeds, so a cleanup interrupted
 * between the two steps is finished by the next one. Returns the number of rows marked.
 */
export async function deleteRawFiles(
  db: ServiceClient,
  files: readonly { id: string; storagePath: string }[],
): Promise<number> {
  let marked = 0;
  for (let i = 0; i < files.length; i += DELETE_CHUNK) {
    const chunk = files.slice(i, i + DELETE_CHUNK);
    const removed = await db.storage
      .from(RAW_BUCKET)
      .remove(chunk.map((f) => objectKeyOf(f.storagePath)));
    if (removed.error) {
      throw new DatabaseError(
        `Deleting ${chunk.length} raw files from ${chunk[0]?.storagePath} failed: ${removed.error.message}`,
        removed.error,
      );
    }
    const update = await db
      .from('raw_objects')
      .update({ deleted_at: new Date().toISOString() })
      .in(
        'id',
        chunk.map((f) => f.id),
      )
      .select('id');
    if (update.error) {
      throw new DatabaseError(
        `Marking ${chunk.length} raw objects deleted failed: ${update.error.message}`,
        update.error,
      );
    }
    marked += update.data.length;
  }
  return marked;
}
