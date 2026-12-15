// The pure half of the raw store: envelope, gzip and hashing. Upload and download are checked
// against the dev project by raw/check.ts.
import { gunzipSync, gzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { SchemaValidationError } from '../errors.ts';
import { REDACTED } from '../log.ts';
import type { ServiceClient } from '../db/client.ts';
import {
  RAW_FORMAT,
  decodeRaw,
  encodeRaw,
  isTransientStorageError,
  rawObjectKey,
  sha256Hex,
  storeRaw,
} from './store.ts';

const body = JSON.stringify({ products: [{ code: '1' }, { code: '2' }, { code: '3' }] });

describe('encodeRaw / decodeRaw', () => {
  it('round-trips the body exactly', async () => {
    const encoded = await encodeRaw({
      body,
      url: 'https://example.com/p?page=1',
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'sid=1' },
      fetchedAt: '2026-10-29T12:00:00.000Z',
    });
    const decoded = await decodeRaw(encoded.gz);
    expect(decoded.body).toBe(body);
    expect(decoded).toEqual(encoded.envelope);
    expect(decoded).toMatchObject({
      format: RAW_FORMAT,
      request_url: 'https://example.com/p?page=1',
      http_status: 200,
      content_type: 'application/json',
      headers: { 'content-type': 'application/json' },
    });
  });

  it('hashes the redacted body, so the same response always hashes the same', async () => {
    const a = await encodeRaw({ body, fetchedAt: '2026-10-29T12:00:00.000Z' });
    const b = await encodeRaw({ body, fetchedAt: new Date('2026-10-30T00:00:00.000Z') });
    expect(a.sha256).toBe(sha256Hex(body));
    expect(b.sha256).toBe(a.sha256);
    expect(b.envelope.fetched_at).toBe('2026-10-30T00:00:00.000Z');
  });

  it('redacts the body and the URL before anything is gzipped', async () => {
    const encoded = await encodeRaw({
      body: '{"code":"1","sessionId":"s-123"}',
      url: 'https://example.com/p?apikey=SECRET',
      fetchedAt: '2026-10-29T12:00:00.000Z',
    });
    const text = gunzipSync(encoded.gz).toString('utf8');
    expect(text).not.toContain('s-123');
    expect(text).not.toContain('SECRET');
    expect(JSON.parse(encoded.envelope.body)).toEqual({ code: '1', sessionId: REDACTED });
  });

  it('defaults the content type to the header, then application/json', async () => {
    const fromHeader = await encodeRaw({
      body: '<rss/>',
      headers: { 'content-type': 'application/rss+xml' },
      fetchedAt: '2026-10-29T12:00:00.000Z',
    });
    expect(fromHeader.envelope.content_type).toBe('application/rss+xml');
    const fallback = await encodeRaw({ body, fetchedAt: '2026-10-29T12:00:00.000Z' });
    expect(fallback.envelope).toMatchObject({
      content_type: 'application/json',
      request_url: null,
      http_status: null,
    });
  });

  it('compresses a repetitive body', async () => {
    const big = JSON.stringify(
      Array.from({ length: 500 }, (_, i) => ({ code: String(i), x: 'y' })),
    );
    const encoded = await encodeRaw({ body: big, fetchedAt: '2026-10-29T12:00:00.000Z' });
    expect(encoded.gz.byteLength).toBeLessThan(big.length / 4);
  });

  it('rejects a file that is not gzip, or not an envelope', async () => {
    await expect(decodeRaw(Buffer.from('plain'))).rejects.toBeInstanceOf(SchemaValidationError);
    await expect(decodeRaw(gzipSync('{"body":"x"}'))).rejects.toBeInstanceOf(SchemaValidationError);
  });
});

describe('rawObjectKey', () => {
  it('builds {source}/{run}/{seq}.json.gz with a zero-padded seq', () => {
    expect(rawObjectKey('off-api', 'run-1', 7)).toBe('off-api/run-1/000007.json.gz');
  });

  it('puts files outside a run under adhoc/', () => {
    expect(rawObjectKey('openrouter', null, 'abc')).toBe('openrouter/adhoc/abc.json.gz');
  });
});

describe('storeRaw retries (P6.19)', () => {
  const input = { body: '{"a":1}', fetchedAt: '2026-10-29T12:00:00.000Z' };

  function fakeDb(opts: {
    uploads: ({ message: string; status?: number } | null)[];
    inserts?: ({ message: string; code?: string } | null)[];
  }) {
    const calls = { upload: [] as boolean[], insert: 0, remove: 0 };
    const db = {
      storage: {
        from: () => ({
          upload: async (_k: string, _b: unknown, o: { upsert: boolean }) => {
            calls.upload.push(o.upsert);
            return { error: opts.uploads[calls.upload.length - 1] ?? null };
          },
          remove: async () => {
            calls.remove++;
            return { error: null };
          },
        }),
      },
      from: () => ({
        insert: async () => ({ error: (opts.inserts ?? [])[calls.insert++] ?? null }),
      }),
    };
    return { db: db as unknown as ServiceClient, calls };
  }
  const ctx = (db: ServiceClient, onRetry?: () => void) => ({
    db,
    sourceId: 's',
    sourceKey: 'fixture',
    runId: 'r',
    onRetry,
    retry: { baseDelayMs: 0 },
  });

  it('retries a dropped connection and stores one file and one row', async () => {
    const { db, calls } = fakeDb({ uploads: [{ message: 'fetch failed' }, null] });
    const seen: number[] = [];
    const out = await storeRaw(ctx(db, () => seen.push(1)) as never, 1, input);
    expect(out.storagePath).toBe('raw/fixture/r/000001.json.gz');
    expect(calls.upload).toEqual([false, true]);
    expect(calls.insert).toBe(1);
    expect(seen).toHaveLength(1);
  });

  it('retries a 5xx on the insert, and treats a duplicate key on a retry as stored', async () => {
    const { db, calls } = fakeDb({
      uploads: [null],
      inserts: [
        { message: 'bad gateway', code: '' },
        { message: 'dup', code: '23505' },
      ],
    });
    await storeRaw(ctx(db) as never, 1, input);
    expect(calls.insert).toBe(2);
    expect(calls.remove).toBe(0);
  });

  it('does not retry a 4xx', async () => {
    const { db, calls } = fakeDb({ uploads: [{ message: 'Duplicate', status: 409 }] });
    await expect(storeRaw(ctx(db) as never, 1, input)).rejects.toThrow(/Uploading/);
    expect(calls.upload).toHaveLength(1);
  });

  it('still throws after the last attempt', async () => {
    const { db, calls } = fakeDb({ uploads: Array(4).fill({ message: 'fetch failed' }) });
    await expect(storeRaw(ctx(db) as never, 1, input)).rejects.toThrow(/fetch failed/);
    expect(calls.upload).toHaveLength(4);
  });

  it('classifies errors', () => {
    expect(isTransientStorageError({ message: 'x' })).toBe(true);
    expect(isTransientStorageError({ status: 503 })).toBe(true);
    expect(isTransientStorageError({ statusCode: '429' })).toBe(true);
    expect(isTransientStorageError({ status: 400 })).toBe(false);
    expect(isTransientStorageError({ code: '23505' })).toBe(false);
  });
});
