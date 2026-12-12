// The quality dashboard (P5.5) at desktop width. Read only. The numbers are checked against direct
// SQL in supabase/tests/admin_quality_stats.sql; here the page shows them and links to the queue.
import { expect, test } from '@playwright/test';

import { collectConsoleErrors, signIn, tap } from './helpers';
import { ADMIN_USER, passwordFor } from './users';

test.use({ viewport: { width: 1280, height: 800 } });

const toNumber = (t: string | null) => Number((t ?? '').replace(/[^0-9.]/g, ''));

test.describe('admin', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the dashboard shows coverage, data health, prices, budget and sources', async ({
    page,
  }) => {
    test.setTimeout(90_000); // cold lazy chunks under 4 workers
    const consoleErrors = collectConsoleErrors(page);
    await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-quality')).toHaveText('Quality', { timeout: 15_000 });

    const products = page.getByTestId('quality-tile-products-value');
    await expect(products).toBeVisible({ timeout: 20_000 });
    const total = toNumber(await products.textContent());
    expect(total).toBeGreaterThan(1000);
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
});
