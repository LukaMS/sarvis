// P4B.1 Search tab against the real dev catalog, as a guest (no account needed).
import { expect, test } from '@playwright/test';

import { collectConsoleErrors, tap } from './helpers';

test.use({ storageState: { cookies: [], origins: [] } });

test('search opens empty, with the hint and filter chips', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/search', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('screen-search-title')).toHaveText('Search');
  await expect(page.getByTestId('search-empty')).toContainText('Type a product name');
  for (const scope of ['All', 'Products', 'Companies']) {
    await expect(page.getByTestId(`search-scope-${scope}`)).toBeVisible();
  }
  await page.screenshot({ path: '.screenshots/p4b1-web-empty.png' });
  expect(errors).toEqual([]);
});

test('two letters ask for more; a known product is found, with attribution', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/search', { waitUntil: 'networkidle' });
  const input = page.getByTestId('search-input');
  await input.fill('co');
  await expect(page.getByTestId('search-empty')).toContainText('at least 3 letters');

  await input.fill('coca cola');
  const first = page.locator('[data-testid^="search-result-product-"]').first();
  await expect(first).toBeVisible({ timeout: 15_000 });
  await expect(first).toContainText(/coca[- ]?cola/i);
  await expect(page.getByTestId('search-attribution')).toContainText('Open Food Facts');
  await page.screenshot({ path: '.screenshots/p4b1-web-results.png' });

  // Clear returns to the empty state.
  await tap(page.getByTestId('search-input-clear'));
  await expect(page.getByTestId('search-empty')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a brand search finds its products; Companies finds a company; a result opens its page', async ({
  page,
}) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/search', { waitUntil: 'networkidle' });
  await page.getByTestId('search-input').fill('nestle');
  await tap(page.getByTestId('search-scope-Companies'));
  const company = page.getByTestId('search-result-company-nestle-ch');
  await expect(company).toBeVisible({ timeout: 15_000 });
  await expect(company).toContainText('Nestlé');
  await expect(page.locator('[data-testid^="search-result-product-"]')).toHaveCount(0);

  await tap(page.getByTestId('search-scope-Products'));
  await expect(page.locator('[data-testid^="search-result-product-"]').first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('[data-testid^="search-result-company-"]')).toHaveCount(0);

  await tap(page.getByTestId('search-scope-Companies'));
  await tap(page.getByTestId('search-result-company-nestle-ch'));
  await expect(page).toHaveURL(/\/company\/nestle-ch$/);
  expect(errors).toEqual([]);
});

test('no match shows the no-results state', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/search', { waitUntil: 'networkidle' });
  await page.getByTestId('search-input').fill('zzqxjvk');
  await expect(page.getByTestId('search-no-results')).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: '.screenshots/p4b1-web-no-results.png' });
  expect(errors).toEqual([]);
});

test('a failed request shows the error state and Try again recovers', async ({ page }) => {
  await page.goto('/search', { waitUntil: 'networkidle' });
  let fail = true;
  await page.route('**/rest/v1/rpc/search_products', (route) =>
    fail ? route.abort('connectionfailed') : route.continue(),
  );
  await page.getByTestId('search-input').fill('yogurt');
  await expect(page.getByTestId('search-error')).toBeVisible({ timeout: 15_000 });
  fail = false;
  await tap(page.getByTestId('search-error-retry'));
  await expect(page.locator('[data-testid^="search-result-product-"]').first()).toBeVisible({
    timeout: 15_000,
  });
});

test('rows on screen stay while the next request fails, with the error and a retry', async ({
  page,
}) => {
  await page.goto('/search', { waitUntil: 'networkidle' });
  const input = page.getByTestId('search-input');
  await input.fill('coca cola');
  const first = page.locator('[data-testid^="search-result-product-"]').first();
  await expect(first).toBeVisible({ timeout: 15_000 });

  let fail = true;
  await page.route('**/rest/v1/rpc/search_products', (route) =>
    fail ? route.abort('connectionfailed') : route.continue(),
  );
  await input.fill('coca cola zero');
  await expect(page.getByTestId('search-error')).toBeVisible({ timeout: 15_000 });
  await expect(first).toBeVisible();
  await expect(page.getByTestId('search-attribution')).toBeVisible();
  await page.screenshot({ path: '.screenshots/p5b8-web-error-with-rows.png' });
  fail = false;
  await tap(page.getByTestId('search-error-retry'));
  await expect(page.getByTestId('search-error')).toBeHidden({ timeout: 15_000 });
  await expect(page.getByTestId('search-attribution')).toBeVisible();
});
