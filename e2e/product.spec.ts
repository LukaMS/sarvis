// P4B.2 Product page against the real dev catalog, as a guest.
import { expect, test } from '@playwright/test';

import { collectConsoleErrors, tap } from './helpers';
import { createRatingFixture, type RatingFixture } from './rating-fixture';

test.use({ storageState: { cookies: [], origins: [] } });

// Dev catalog products picked for their shape (queried 2026-12-09 with get_product):
const FULL_CHAIN = '53a91862-d3ed-4162-ac36-719e606ddc41'; // Kashi → WK Kellogg Co → Ferrero SpA, labels
const NO_OWNER = '747ce42b-4399-4281-8099-e47754b60bb0'; // brand with no approved owner
const NO_BRAND = '0f2e4c93-e04e-44e4-a533-d8f6b2db1cbd'; // no brand at all

test('a product with a full chain shows brand, owners, labels and the source', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto(`/product/${FULL_CHAIN}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('product-name')).toHaveText('Organic Autumn Wheat');
  await expect(page.getByTestId('product-unrated')).toBeVisible();
  // The brand is the first company here, so it is one step, not a "Brand" row plus an "Owned by" row.
  await expect(page.getByTestId('product-chain-company-kashi')).toContainText('Brand');
  await expect(page.getByTestId('product-chain-brand')).toHaveCount(0);
  await expect(page.getByTestId('product-image')).toBeVisible();
  await expect
    .poll(
      () =>
        page
          .getByTestId('product-image')
          .locator('img')
          .evaluate((el) => (el as HTMLImageElement).naturalWidth),
      { timeout: 20_000 }, // the image comes from OFF's server
    )
    .toBeGreaterThan(0);
  await expect(page.getByTestId('product-chain-company-wk-kellogg-co')).toContainText('Parent');
  await expect(page.getByTestId('product-chain-company-ferrero-spa')).toContainText(
    'Ultimate parent',
  );
  await expect(page.getByTestId('product-labels')).toContainText('Organic');
  await expect(page.getByTestId('product-source-link')).toBeVisible();
  await expect(page.getByTestId('product-attribution')).toContainText('Open Food Facts');
  await page.screenshot({ path: '.screenshots/p4b2-web-full.png' });
  expect(errors).toEqual([]);
});

test('a product whose brand has no owner says so', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto(`/product/${NO_OWNER}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('product-name')).toHaveText('Super Grains');
  await expect(page.getByTestId('product-ownership-note')).toContainText(
    "haven't confirmed who owns",
  );
  await page.screenshot({ path: '.screenshots/p4b2-web-no-owner.png' });
  expect(errors).toEqual([]);
});

test('a product with no brand says so', async ({ page }) => {
  await page.goto(`/product/${NO_BRAND}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('product-ownership-note')).toContainText("haven't identified");
});

test('an unknown id and a malformed id show not-found', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/product/00000000-0000-4000-8000-000000000000', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('product-not-found')).toBeVisible();
  await page.goto('/product/not-a-uuid', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('product-not-found')).toBeVisible();
  await page.screenshot({ path: '.screenshots/p4b2-web-not-found.png' });
  expect(errors).toEqual([]);
});

test('a failed request shows an error with retry', async ({ page }) => {
  await page.route('**/rest/v1/rpc/get_product', (r) => r.abort());
  await page.goto(`/product/${FULL_CHAIN}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('product-error')).toBeVisible();
  await page.unroute('**/rest/v1/rpc/get_product');
  await page.getByTestId('product-error-retry').click();
  await expect(page.getByTestId('product-name')).toBeVisible();
});

// P7.9: the compact rating on a product whose owner company is rated (fixture rows, local stack).
test.describe('rating block', () => {
  let fx: RatingFixture;
  test.beforeAll(async () => {
    fx = await createRatingFixture();
  });
  test.afterAll(async () => {
    await fx?.remove();
  });

  test('a product shows its owner company’s rating and links to the company', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.goto(`/product/${fx.productId}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('product-name')).toHaveText(fx.productName);
    await expect(page.getByTestId('product-rating-grade')).toHaveText('C+');
    await expect(page.getByTestId('product-rating-company')).toHaveText(
      `${fx.parent.name}'s rating`,
    );
    await expect(page.getByTestId('product-unrated')).toHaveCount(0);
    await page.screenshot({ path: '.screenshots/p79-web-product-rated.png', fullPage: true });
    await tap(page.getByTestId('product-rating'));
    await expect(page).toHaveURL(new RegExp(`/company/${fx.parent.slug}$`));
    expect(errors).toEqual([]);
  });

  test('a product with no rated owner keeps "Not yet rated"', async ({ page }) => {
    await page.goto(`/product/${FULL_CHAIN}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('product-unrated')).toBeVisible();
    await expect(page.getByTestId('product-rating')).toHaveCount(0);
  });
});
