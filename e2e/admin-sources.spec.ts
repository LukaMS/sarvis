// The sources page (P5.9) at desktop width: every `sources` row is listed (count checked against
// the table), shares come from the data, and a source's last run opens its detail page.
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { localAdminEnv } from '../scripts/dev-create-test-user';
import { collectConsoleErrors, tap } from './helpers';
import { ADMIN_STORAGE_STATE } from './users';

test.use({ viewport: { width: 1280, height: 800 } });

const { url, key } = localAdminEnv();
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const runId = randomUUID();
const tag = randomUUID().slice(0, 8);

test.beforeAll(async () => {
  const src = await db.from('sources').select('id').eq('key', 'fixture').single();
  if (src.error) throw new Error(src.error.message);
  const ins = await db.from('ingestion_runs').insert({
    id: runId,
    source_id: src.data.id,
    job: `e2e-${tag}`,
    job_version: '1',
    mode: 'sample',
    sample_size: 1,
    status: 'completed',
    started_at: new Date().toISOString(),
    finished_at: new Date().toISOString(),
    triggered_by: 'cli',
  });
  if (ins.error) throw new Error(ins.error.message);
});

test.afterAll(async () => {
  await db.from('ingestion_runs').delete().eq('id', runId);
});

test.describe('admin sources', () => {
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test('lists every source and opens a last run', async ({ page }) => {
    test.setTimeout(90_000);
    const consoleErrors = collectConsoleErrors(page);
    const count = await db.from('sources').select('id', { count: 'exact', head: true });
    expect(count.error).toBeNull();
    // The products and OFF's share of them, read before and after the page loads: specs running beside
    // this one add and remove fixture products, which moves the share on the small seed catalog (P6.14).
    const productCounts = async () => {
      const total = await db.from('products').select('id', { count: 'exact', head: true });
      const off = await db
        .from('products')
        .select('id, sources!inner(key)', { count: 'exact', head: true })
        .eq('sources.key', 'off');
      expect(total.error ?? off.error).toBeNull();
      return { total: total.count ?? 0, off: off.count ?? 0 };
    };
    const before = await productCounts();

    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto('/admin/sources', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-sources')).toHaveText('Sources', { timeout: 20_000 });
    await expect(page.getByTestId('sources-count')).toHaveText(`${count.count} sources`, {
      timeout: 20_000,
    });
    await expect(page.getByTestId('sources-key-off')).toBeVisible();
    await expect(page.getByTestId('sources-verdict-off')).toContainText('approved');
    await expect(page.getByTestId('sources-verdict-walmart-ca')).toContainText('rejected');
    const shown = page.getByTestId('sources-share-off');
    await expect(shown).toContainText(/^\d+ \(\d+%\)$/);
    const after = await productCounts();
    const [n, pct] = ((await shown.textContent()) ?? '').match(/\d+/g)!.map(Number);
    // The OFF count shown is one the table held during the load, and the share is that count over a
    // total the table held during the load.
    expect(n).toBeGreaterThanOrEqual(Math.min(before.off, after.off));
    expect(n).toBeLessThanOrEqual(Math.max(before.off, after.off));
    const totals: number[] = [];
    for (
      let t = Math.min(before.total, after.total);
      t <= Math.max(before.total, after.total);
      t++
    ) {
      totals.push(t);
    }
    expect(totals.map((t) => Math.round((n! / t) * 100))).toContain(pct);
    await page.screenshot({ path: '.screenshots/p59-sources.png', fullPage: true });

    await tap(page.getByTestId('sources-run-fixture-sample'));
    await expect(page).toHaveURL(new RegExp(`/admin/runs/${runId}`), { timeout: 15_000 });
    await expect(page.getByTestId('run-status')).toContainText('completed', { timeout: 20_000 });
    expect(consoleErrors).toEqual([]);
  });
});
