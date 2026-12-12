// The review queue list (P5.3) at desktop width. Read only: it decides nothing, so the open rows of
// the dev project are untouched.
import { expect, test } from '@playwright/test';

import { collectConsoleErrors, signIn, tap } from './helpers';
import { ADMIN_USER, passwordFor } from './users';

test.use({ viewport: { width: 1280, height: 800 } });

test.describe('admin', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the queue groups open rows by subject, filters, searches and opens a subject', async ({
    page,
  }) => {
    test.setTimeout(90_000); // cold lazy chunks under 4 workers
    const consoleErrors = collectConsoleErrors(page);
    await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto('/admin/review', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-queue')).toHaveText('Queue', { timeout: 15_000 });

    const table = page.getByTestId('queue-table');
    await expect(table).toBeVisible({ timeout: 20_000 });
    const rows = table.locator('[data-testid^="queue-table-row-"]');
    await expect(rows.first()).toBeVisible({ timeout: 20_000 });
    const firstCount = await rows.count();
    expect(firstCount).toBeGreaterThan(0);
    const range = page.getByTestId('queue-table-range');
    const allRange = (await range.textContent()) ?? '';
    const allTotal = Number(allRange.split(' of ')[1]);
    expect(allTotal).toBeGreaterThan(25);
    await page.screenshot({ path: '.screenshots/p53-queue.png' });

    // A type filter narrows the list.
    await tap(page.getByTestId('queue-filter-chip-match_candidate'));
    await expect(async () => {
      const t = (await page.getByTestId('queue-table').textContent()) ?? '';
      expect(t).toContain('candidate');
      const n = await rows.count();
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(25);
    }).toPass({ timeout: 20_000 });
    await page.screenshot({ path: '.screenshots/p53-queue-candidates.png' });

    // Legacy facts offer a second row of table chips.
    await tap(page.getByTestId('queue-filter-chip-legacy_fact'));
    await expect(page.getByTestId('queue-legacy-tables')).toBeVisible({ timeout: 20_000 });
    await tap(page.getByTestId('queue-filter-chip-all'));
    await expect(page.getByTestId('queue-legacy-tables')).toHaveCount(0);

    // Search narrows to the subject searched for; the row opens its review screen.
    const firstName = ((await rows.first().innerText()).split('\n')[0] ?? '').trim();
    expect(firstName.length).toBeGreaterThan(0);
    await page.getByTestId('queue-filter-search').fill(firstName.slice(0, 6));
    await expect(async () => {
      const n = await rows.count();
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThan(firstCount + 1);
    }).toPass({ timeout: 20_000 });
    await page.getByTestId('queue-filter-search').fill('zzzz-no-such-subject');
    await expect(page.getByTestId('queue-table-empty')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('queue-filter-search').fill('');
    await expect(rows.first()).toBeVisible({ timeout: 20_000 });

    await tap(rows.first());
    await expect(page).toHaveURL(/\/admin\/review\/(brand|company|product|story|other)\//);
    await expect(
      page.getByTestId('admin-review-subject').or(page.getByTestId('brand-review-title')),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('admin-nav-queue')).toHaveAttribute('aria-current', 'page');
    await page.screenshot({ path: '.screenshots/p53-subject.png' });
    await tap(page.getByTestId('review-subject-back').or(page.getByTestId('brand-review-back')));
    await expect(page.getByTestId('queue-table')).toBeVisible({ timeout: 20_000 });

    expect(consoleErrors).toEqual([]);
  });
});

test('a normal user gets no queue page', async ({ page }) => {
  await page.goto('/admin/review', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('admin-denied')).toBeVisible();
  await expect(page.getByTestId('queue-table')).toHaveCount(0);
});
