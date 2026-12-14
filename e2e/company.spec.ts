// P4B.4 Company page against the real dev catalog, as a guest.
import { expect, test } from '@playwright/test';

import { collectConsoleErrors, tap } from './helpers';

test.use({ storageState: { cookies: [], origins: [] } });

// Dev catalog companies picked for their shape (queried 2026-12-10 with get_company):
const WITH_PARENT = 'kellanova'; // Wikipedia summary, 2 parents, 7 brands
const NO_PARENT = 'chocolats-favoris'; // no Wikipedia page, no parent, 1 brand

test('a company with a parent shows the summary, attribution, parents and brands', async ({
  page,
}) => {
  const errors = collectConsoleErrors(page);
  await page.goto(`/company/${WITH_PARENT}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('company-name')).toHaveText("Kellogg's");
  await expect(page.getByTestId('company-unrated')).toBeVisible();
  // The Wikipedia summary changes with the article (P6.8 replaced the Kellanova text).
  await expect(page.getByTestId('company-about')).toContainText('Kellogg');
  await expect(page.getByTestId('company-wiki-attribution')).toContainText('CC BY-SA');
  await expect(page.getByTestId('company-wiki-link')).toBeVisible();
  await expect(page.getByTestId('company-parents').getByRole('button')).toHaveCount(2);
  await expect(page.getByTestId('company-brands')).toBeVisible();
  await page.screenshot({ path: '.screenshots/p4b4-web-parent.png', fullPage: true });
  // A parent opens its own page.
  const first = page.getByTestId('company-parents').getByRole('button').first();
  await tap(first);
  await expect(page).not.toHaveURL(new RegExp(`/company/${WITH_PARENT}$`));
  await expect(page.getByTestId('company-name').last()).not.toHaveText("Kellogg's");
  expect(errors).toEqual([]);
});

test('a company with no parent and no Wikipedia page says so', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto(`/company/${NO_PARENT}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('company-name')).toHaveText('Chocolats Favoris');
  await expect(page.getByTestId('company-no-parent')).toBeVisible();
  await expect(page.getByTestId('company-wiki-attribution')).toHaveCount(0);
  await expect(page.getByTestId('company-brands')).toBeVisible();
  await page.screenshot({ path: '.screenshots/p4b4-web-sparse.png', fullPage: true });
  expect(errors).toEqual([]);
});

// P5B.7: defunct companies are served and labelled (queried 2026-12-13 with get_company as anon).
test('a defunct company is served and says it no longer operates', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  // H. J. Heinz Company: defunct, 1 parent (Kraft Heinz), reached from Heinz products' ownership chain.
  await page.goto('/company/h-j-heinz-company', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('company-name')).toHaveText('H. J. Heinz Company');
  await expect(page.getByTestId('company-defunct')).toHaveText('No longer operating');
  await expect(page.getByTestId('company-parents').getByRole('button')).toHaveCount(1);
  await page.screenshot({ path: '.screenshots/p5b7-web-defunct.png', fullPage: true });
  // Dr Pepper Snapple Group: defunct, no parent in the catalog.
  await page.goto('/company/dr-pepper-snapple-group', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('company-defunct')).toBeVisible();
  await expect(page.getByTestId('company-no-parent')).toContainText('no longer operates');
  await page.goto(`/company/${WITH_PARENT}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('company-name')).toHaveText("Kellogg's");
  await expect(page.getByTestId('company-defunct')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a company with subsidiaries lists them', async ({ page }) => {
  await page.goto('/company/loblaw-companies', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('company-subsidiaries')).toBeVisible();
});

test('an unknown or malformed slug shows not-found', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/company/no-such-company-zq', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('company-not-found')).toBeVisible();
  await page.goto('/company/Not%20A%20Slug', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('company-not-found')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a failed request shows an error with retry', async ({ page }) => {
  await page.route('**/rest/v1/rpc/get_company', (r) => r.abort());
  await page.goto(`/company/${WITH_PARENT}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('company-error')).toBeVisible();
  await page.unroute('**/rest/v1/rpc/get_company');
  await tap(page.getByTestId('company-error-retry'));
  await expect(page.getByTestId('company-name')).toBeVisible();
});
