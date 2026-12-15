// The quality dashboard (P5.5) at desktop width. Read only. The numbers are checked against direct
// SQL in supabase/tests/admin_quality_stats.sql; here the page shows them and links to the queue.
import { expect, test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

import { localAdminEnv } from '../scripts/dev-create-test-user';
import { collectConsoleErrors, tap } from './helpers';
import { ADMIN_STORAGE_STATE } from './users';

test.use({ viewport: { width: 1280, height: 800 } });

const toNumber = (t: string | null) => Number((t ?? '').replace(/[^0-9.]/g, ''));

const { url, key } = localAdminEnv();
const service = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

test.describe('admin', () => {
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test('the dashboard shows coverage, data health, prices, budget and sources', async ({
    page,
  }) => {
    test.setTimeout(90_000); // cold lazy chunks under 4 workers
    const consoleErrors = collectConsoleErrors(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-impact')).toBeVisible();

    // The catalog's active approved products (as in supabase/tests/admin_quality_stats.sql), read before
    // and after the page loads: specs running beside this one add and remove fixture products (P6.14).
    const approved = async () => {
      const { count, error } = await service
        .from('products')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'active')
        .eq('review_status', 'approved');
      expect(error).toBeNull();
      return count ?? 0;
    };
    const before = await approved();
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-quality')).toHaveText('Quality', { timeout: 15_000 });

    const products = page.getByTestId('quality-tile-products-value');
    await expect(products).toBeVisible({ timeout: 20_000 });
    const total = toNumber(await products.textContent());
    const after = await approved();
    // On the seed that is about a hundred, where dev had thousands.
    expect(Math.min(before, after)).toBeGreaterThan(50);
    expect(total).toBeGreaterThanOrEqual(Math.min(before, after));
    expect(total).toBeLessThanOrEqual(Math.max(before, after));
    for (const id of ['brand', 'owner', 'category', 'leaf', 'size', 'leaf-size', 'leaf-owner']) {
      const n = toNumber(await page.getByTestId(`quality-tile-${id}-value`).textContent());
      expect(n).toBeLessThanOrEqual(total);
      await expect(page.getByTestId(`quality-tile-${id}-share`)).toHaveText(/^\d+(\.\d)?%$/);
    }

    await expect(page.getByTestId('quality-health-brands-unowned')).toBeVisible();
    await expect(page.getByTestId('quality-health-unscored')).toBeVisible();
    await expect(page.getByTestId('quality-health-stale-prices')).toBeVisible();
    await expect(page.getByTestId('quality-bar-older')).toBeVisible();

    // Budget: the database is under the free-tier limit and the three lines are there.
    const db = (await page.getByTestId('quality-budget-database-value').textContent()) ?? '';
    expect(toNumber(db.split(' MB')[0] ?? '')).toBeLessThan(500);
    await expect(page.getByTestId('quality-budget-catalog')).toBeVisible();
    await expect(page.getByTestId('quality-budget-storage')).toBeVisible();
    await expect(page.getByTestId('quality-table-products')).toBeVisible();
    await expect(page.getByTestId('quality-bucket-raw')).toBeVisible();

    await expect(page.getByTestId('quality-source-off')).toContainText('completed');
    await page.screenshot({ path: '.screenshots/p55-quality.png', fullPage: true });

    // Refresh reloads without an error; the queue link opens the queue.
    await tap(page.getByTestId('quality-refresh'));
    await expect(products).toBeVisible();
    await tap(page.getByTestId('quality-health-queue-link'));
    await expect(page.getByTestId('admin-page-queue')).toBeVisible({ timeout: 15_000 });

    expect(consoleErrors).toEqual([]);
  });

  // The age of the newest scheduled run, from a mocked response so the state doesn't depend on
  // when the real schedule last ran (P6.11).
  for (const [name, hoursAgo, banner] of [
    ['fresh', 5, false],
    ['stale', 80, true],
  ] as const) {
    test(`the schedule age is ${name}`, async ({ page }) => {
      test.setTimeout(90_000);
      const consoleErrors = collectConsoleErrors(page);
      await page.route('**/rest/v1/ingestion_runs*', (route) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify([
            { finished_at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString() },
          ]),
        }),
      );
      await page.goto('/', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('screen-impact')).toBeVisible();
      await page.goto('/admin', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('quality-tile-products-value')).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId('quality-schedule-stale')).toHaveCount(banner ? 1 : 0);
      await expect(page.getByTestId('quality-schedule-age')).toHaveCount(banner ? 0 : 1);
      await page.screenshot({ path: `.screenshots/p611-quality-${name}.png` });
      expect(consoleErrors).toEqual([]);
    });
  }
});
