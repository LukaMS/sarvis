// P4B.3 Scan tab, typed entry, against the real dev catalog as a guest. P4B.6: a miss asks the
// off-lookup edge function; these tests mock it, so no test calls Open Food Facts.
import { expect, test, type Page } from '@playwright/test';

import { collectConsoleErrors, tap } from './helpers';

test.use({ storageState: { cookies: [], origins: [] } });

const COOKIE_ID = 'b1e18907-afe6-4aae-8fb0-a48686726524'; // gtin 00010000005998
const UPC_A = '010000005998';
const UPC_E = '01059908'; // the same product, zero-suppressed
const NOT_IN_CATALOG = '036000291452';
const NUTELLA = '3017620422003'; // stored by the live off-lookup call in P4B.6

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

/** Answers the off-lookup edge function with each body in turn and records the codes it was asked. */
async function mockOffLookup(page: Page, bodies: unknown[], delayMs = 0) {
  const asked: string[] = [];
  await page.route('**/functions/v1/off-lookup', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS });
    }
    asked.push((route.request().postDataJSON() as { code: string }).code);
    const body = bodies[Math.min(asked.length, bodies.length) - 1];
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    await route.fulfill({
      status: 200,
      headers: CORS,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
  return asked;
}

async function lookup(page: Page, code: string) {
  // A fill before hydration is lost; wait until the typed value stuck, then press the way a user does.
  const input = page.getByTestId('scan-input');
  await input.fill(code);
  await expect(input).toHaveValue(code);
  await tap(page.getByTestId('scan-submit'));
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

test('a code neither the catalog nor OFF has says so', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/scan', { waitUntil: 'networkidle' });
  const asked = await mockOffLookup(page, [
    { status: 'not_found', reason: 'not_in_off', cached: false },
  ]);
  await lookup(page, NOT_IN_CATALOG);
  await expect(page.getByTestId('scan-not-found')).toContainText('Not in the catalog yet');
  await expect(page.getByTestId('scan-not-found')).toContainText('Open Food Facts');
  // The code is echoed as typed, leading zero and all.
  await expect(page.getByTestId('scan-not-found')).toContainText(`code ${NOT_IN_CATALOG} yet`);
  expect(asked).toEqual(['00036000291452']);
  await page.screenshot({ path: '.screenshots/p4b6-web-not-found.png' });
  expect(errors).toEqual([]);
});

test('a code OFF has opens the product the lookup stored', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/scan', { waitUntil: 'networkidle' });
  const asked = await mockOffLookup(
    page,
    [{ status: 'found', productId: COOKIE_ID, fromOff: true }],
    1000,
  );
  await lookup(page, NOT_IN_CATALOG);
  await expect(page.getByTestId('scan-loading-off')).toContainText('Checking Open Food Facts');
  await page.screenshot({ path: '.screenshots/p4b6-web-checking.png' });
  await expect(page).toHaveURL(new RegExp(`/product/${COOKIE_ID}$`));
  expect(asked).toEqual(['00036000291452']);
  expect(errors).toEqual([]);
});

test('a product a lookup stored opens from the catalog with no lookup', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/scan', { waitUntil: 'networkidle' });
  const asked = await mockOffLookup(page, [{ status: 'error', message: 'not expected' }]);
  await lookup(page, NUTELLA);
  await expect(page).toHaveURL(/\/product\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('product-name')).toContainText('Nutella');
  await expect(page.getByTestId('product-attribution')).toContainText('Open Food Facts');
  await page.screenshot({ path: '.screenshots/p4b6-web-stored-product.png', fullPage: true });
  expect(asked).toEqual([]);
  expect(errors).toEqual([]);
});

test('too many lookups says to wait', async ({ page }) => {
  await page.goto('/scan', { waitUntil: 'networkidle' });
  await mockOffLookup(page, [{ status: 'busy' }]);
  await lookup(page, NOT_IN_CATALOG);
  await expect(page.getByTestId('scan-busy')).toContainText('Too many lookups');
  await page.screenshot({ path: '.screenshots/p4b6-web-busy.png' });
});

test('a failed lookup shows an error and retry works', async ({ page }) => {
  await page.goto('/scan', { waitUntil: 'networkidle' });
  const asked = await mockOffLookup(page, [
    { status: 'error', message: 'Open Food Facts answered 503.' },
    { status: 'not_found', reason: 'cached', cached: true },
  ]);
  await lookup(page, NOT_IN_CATALOG);
  await expect(page.getByTestId('scan-error')).toBeVisible();
  await page.getByTestId('scan-error-retry').click();
  await expect(page.getByTestId('scan-not-found')).toBeVisible();
  expect(asked).toHaveLength(2);
});

test('an invalid code is refused without a lookup', async ({ page }) => {
  await page.goto('/scan', { waitUntil: 'networkidle' });
  let rpc = 0;
  page.on('request', (r) => {
    if (r.url().includes('find_product_by_gtin') || r.url().includes('off-lookup')) rpc++;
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
