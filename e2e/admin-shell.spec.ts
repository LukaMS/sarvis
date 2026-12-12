// The admin shell at desktop width (P5.1): every sidebar link opens its page, a non-admin is refused.
import { expect, test } from '@playwright/test';

import { collectConsoleErrors, signIn, tap } from './helpers';
import { ADMIN_USER, passwordFor } from './users';

const SIGNED_OUT = { cookies: [], origins: [] };

const PAGES = [
  { key: 'quality', title: 'Quality', path: '/admin' },
  { key: 'queue', title: 'Queue', path: '/admin/review' },
  { key: 'companies', title: 'Companies', path: '/admin/companies' },
  { key: 'brands', title: 'Brands', path: '/admin/brands' },
  { key: 'products', title: 'Products', path: '/admin/products' },
  { key: 'stores', title: 'Stores and prices', path: '/admin/stores' },
  { key: 'manual-entry', title: 'Manual entry', path: '/admin/manual-entry' },
  { key: 'runs', title: 'Runs', path: '/admin/runs' },
  { key: 'sources', title: 'Sources', path: '/admin/sources' },
];

test.use({ viewport: { width: 1280, height: 800 } });

test('a normal user gets no shell on admin pages', async ({ page }) => {
  for (const p of [PAGES[1]!, PAGES[8]!]) {
    await page.goto(p.path, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-denied')).toBeVisible();
    await expect(page.getByTestId('admin-shell')).toHaveCount(0);
  }
});

test.describe('admin', () => {
  test.use({ storageState: SIGNED_OUT });

  test('every sidebar link opens its page', async ({ page }) => {
    test.setTimeout(90_000); // nine cold lazy chunks under 4 workers
    const consoleErrors = collectConsoleErrors(page);
    await signIn(page, ADMIN_USER.email, passwordFor(ADMIN_USER));
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-shell')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('admin-user')).toContainText(ADMIN_USER.email);

    for (const p of PAGES) {
      await tap(page.getByTestId(`admin-nav-${p.key}`));
      await expect(page.getByTestId(`admin-page-${p.key}`)).toHaveText(p.title, {
        timeout: 15_000,
      });
      await expect(page).toHaveURL(new RegExp(`${p.path}$`));
      await expect(page.getByTestId(`admin-nav-${p.key}`)).toHaveAttribute('aria-current', 'page');
    }

    await page.screenshot({ path: '.screenshots/p51-shell.png' });
    await tap(page.getByTestId('admin-nav-back-to-app'));
    await expect(page.getByTestId('screen-impact')).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });
});
