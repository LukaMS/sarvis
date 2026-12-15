// The runs list and detail (P5.8) at desktop width. Runs, events, failures and raw files are
// fixture rows created here under the `fixture` source (one raw file really uploaded) and deleted
// afterwards. Real runs are only read. A non-admin gets no signed URL for a raw file. A run older
// than 30 days with no events or failure examples left says they were purged (P6.9).
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

import { localAdminEnv } from '../scripts/dev-create-test-user';
import { collectConsoleErrors, tap } from './helpers';
import { ADMIN_STORAGE_STATE, SHELL_USER, passwordFor } from './users';

test.use({ viewport: { width: 1280, height: 800 } });

const { url, key } = localAdminEnv();
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const tag = randomUUID().slice(0, 8);
const ids = {
  ok: randomUUID(),
  bad: randomUUID(),
  old: randomUUID(),
  file: randomUUID(),
  gone: randomUUID(),
};
const path = `raw/fixture/${ids.ok}/1.json.gz`;
const body = JSON.stringify({ hello: tag });

async function ok<T>(
  p: PromiseLike<{ data: T; error: { message: string } | null }>,
): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

test.beforeAll(async () => {
  const src = await ok(db.from('sources').select('id').eq('key', 'fixture').single());
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const run = {
    source_id: src.id,
    job: `e2e-${tag}`,
    job_version: '1',
    mode: 'full',
    triggered_by: 'cli',
  };
  await ok(
    db.from('ingestion_runs').insert([
      {
        ...run,
        id: ids.ok,
        status: 'completed_with_errors',
        started_at: iso(now - 125_000),
        finished_at: iso(now),
        counts: { fetched: 10, valid: 7, invalid: 3, inserted: 7 },
      },
      {
        ...run,
        id: ids.bad,
        status: 'failed',
        started_at: iso(now - 60_000),
        finished_at: iso(now - 50_000),
        counts: { fetched: 1 },
        error_summary: `E2E boom ${tag}`,
      },
      {
        ...run,
        id: ids.old,
        status: 'completed_with_errors',
        started_at: iso(now - 40 * 86_400_000),
        finished_at: iso(now - 40 * 86_400_000 + 60_000),
        counts: { fetched: 9, valid: 4, invalid: 5, inserted: 4 },
      },
    ]),
  );
  await ok(
    db.from('ingestion_run_events').insert([
      { run_id: ids.ok, severity: 'info', event_type: 'start', message: `E2E started ${tag}` },
      { run_id: ids.bad, severity: 'error', event_type: 'crash', message: `E2E crashed ${tag}` },
    ]),
  );
  await ok(
    db.from('validation_failures').insert([
      {
        run_id: ids.ok,
        rule: 'price_sanity',
        record_key: 'a',
        message: 'too high',
        payload: { p: 1 },
      },
      {
        run_id: ids.ok,
        rule: 'price_sanity',
        record_key: 'b',
        message: 'too high',
        payload: { p: 2 },
      },
      { run_id: ids.ok, rule: 'schema', record_key: 'c', message: 'bad shape' },
    ]),
  );
  const bytes = gzipSync(Buffer.from(body));
  const up = await db.storage.from('raw').upload(path, bytes, { contentType: 'application/gzip' });
  if (up.error) throw new Error(up.error.message);
  const raw = {
    source_id: src.id,
    run_id: ids.ok,
    content_sha256: 'a'.repeat(64),
    content_type: 'application/gzip',
    fetched_at: iso(now),
  };
  await ok(
    db.from('raw_objects').insert([
      { ...raw, id: ids.file, storage_path: path, byte_size: bytes.length, http_status: 200 },
      {
        ...raw,
        id: ids.gone,
        storage_path: `raw/fixture/${ids.ok}/2.json.gz`,
        byte_size: 10,
        deleted_at: iso(now),
      },
    ]),
  );
});

test.afterAll(async () => {
  await db.storage.from('raw').remove([path]);
  await db.from('ingestion_runs').delete().in('id', [ids.ok, ids.bad, ids.old]); // children cascade
});

test.describe('admin runs', () => {
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test('lists, filters, opens a completed and a failed run, and downloads a raw file', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors = collectConsoleErrors(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto('/admin/runs', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-runs')).toHaveText('Runs', { timeout: 20_000 });

    // Filter to the fixture source and failed runs.
    await tap(page.getByTestId('runs-source-filter-chip-fixture'));
    await expect(page.getByTestId(`runs-table-row-${ids.ok}`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId(`runs-table-row-${ids.ok}`)).toContainText('2 min 5 s');
    await expect(page.getByTestId(`runs-table-row-${ids.ok}`)).toContainText('3 invalid');
    await page.screenshot({ path: '.screenshots/p58-runs-list.png', fullPage: true });
    await tap(page.getByTestId('runs-status-filter-chip-failed'));
    await expect(page.getByTestId(`runs-table-row-${ids.bad}`)).toBeVisible();
    await expect(page.getByTestId(`runs-table-row-${ids.ok}`)).toHaveCount(0);

    // The failed run: error summary and events.
    await tap(page.getByTestId(`runs-open-${ids.bad}`));
    await expect(page.getByTestId('run-error-summary')).toContainText(`E2E boom ${tag}`, {
      timeout: 15_000,
    });
    await expect(page.getByTestId('run-status')).toContainText('failed');
    await expect(page.getByTestId('run-events')).toContainText(`E2E crashed ${tag}`);
    await page.screenshot({ path: '.screenshots/p58-run-failed.png', fullPage: true });

    // The completed run with errors: counts, failures by rule, raw files.
    await page.goto(`/admin/runs/${ids.ok}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('run-count-invalid')).toContainText('3', { timeout: 20_000 });
    await expect(page.getByTestId('run-failure-count-price_sanity')).toHaveText('2');
    await expect(page.getByTestId('run-failure-count-schema')).toHaveText('1');
    await expect(page.getByTestId('run-failures')).toContainText('too high');
    await expect(page.getByTestId(`run-raw-deleted-${ids.gone}`)).toBeVisible();
    await expect(page.getByTestId(`run-raw-download-${ids.gone}`)).toHaveCount(0);
    await page.screenshot({ path: '.screenshots/p58-run-detail.png', fullPage: true });

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      tap(page.getByTestId(`run-raw-download-${ids.file}`)),
    ]);
    expect(download.suggestedFilename()).toBe('1.json.gz');
    const saved = await download.path();
    expect(readFileSync(saved).length).toBeGreaterThan(10);

    // A run past the 30 days: its events and failure examples were purged; the counts stay.
    await page.goto(`/admin/runs/${ids.old}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('run-count-invalid')).toContainText('5', { timeout: 20_000 });
    await expect(page.getByTestId('run-events-purged')).toBeVisible();
    await expect(page.getByTestId('run-failures-purged')).toBeVisible();
    await page.screenshot({ path: '.screenshots/p69-run-purged.png', fullPage: true });

    expect(consoleErrors).toEqual([]);
  });

  test('a non-admin gets no signed URL and no run rows', async ({ page }) => {
    const anon = createClient(url, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signed = await anon.auth.signInWithPassword({
      email: SHELL_USER.email,
      password: passwordFor(SHELL_USER),
    });
    expect(signed.error).toBeNull();
    const sign = await anon.storage.from('raw').createSignedUrl(path, 60);
    expect(sign.data).toBeNull();
    expect(sign.error).not.toBeNull();
    const rows = await anon.from('ingestion_runs').select('id').eq('id', ids.ok);
    expect(rows.data ?? []).toEqual([]);
    await anon.auth.signOut();
    // And with no session at all.
    const nobody = createClient(url, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    expect((await nobody.storage.from('raw').createSignedUrl(path, 60)).data).toBeNull();
    void page;
  });
});
