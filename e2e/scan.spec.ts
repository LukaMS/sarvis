// P4B.3 Scan tab, typed entry, against the real dev catalog as a guest.
import { expect, test, type Page } from '@playwright/test';

import { collectConsoleErrors } from './helpers';

test.use({ storageState: { cookies: [], origins: [] } });

const COOKIE_ID = 'b1e18907-afe6-4aae-8fb0-a48686726524'; // gtin 00010000005998
const UPC_A = '010000005998';
const UPC_E = '01059908'; // the same product, zero-suppressed

async function lookup(page: Page, code: string) {
  await page.getByTestId('scan-input').fill(code);
  await page.getByTestId('scan-submit').click();
}

test('a UPC-A and its UPC-E open the same product', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  for (const code of [UPC_A, UPC_E]) {
    await page.goto('/scan', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('screen-scan')).toBeVisible();
    await lookup(page, code);
    await expect(page).toHaveURL(new RegExp(`/product/${COOKIE_ID}$`));
    await expect(page.getByTestId('product-name')).toContainText('Ultimate Cookie');
  }
  expect(errors).toEqual([]);
});

test('a valid code that is not in the catalog says so', async ({ page }) => {
  await page.goto('/scan', { waitUntil: 'networkidle' });
  await lookup(page, '036000291452');
  await expect(page.getByTestId('scan-not-found')).toContainText('Not in the catalog yet');
  await page.screenshot({ path: '.screenshots/p4b3-web-not-found.png' });
});

test('an invalid code is refused without a lookup', async ({ page }) => {
  await page.goto('/scan', { waitUntil: 'networkidle' });
  let rpc = 0;
  page.on('request', (r) => {
    if (r.url().includes('find_product_by_gtin')) rpc++;
  });
  await lookup(page, '036000291453');
  await expect(page.getByTestId('scan-invalid')).toContainText('does not check out');
  await lookup(page, '12ab');
  await expect(page.getByTestId('scan-invalid')).toContainText('digits only');
  expect(rpc).toBe(0);
});

test('a failed request shows an error and retry works', async ({ page }) => {
  await page.goto('/scan', { waitUntil: 'networkidle' });
  let fail = true;
  await page.route('**/rpc/find_product_by_gtin', (route) =>
    fail ? route.abort() : route.continue(),
  );
  await lookup(page, UPC_A);
  await expect(page.getByTestId('scan-error')).toBeVisible();
  fail = false;
  await page.getByTestId('scan-error-retry').click();
  await expect(page).toHaveURL(new RegExp(`/product/${COOKIE_ID}$`));
});
