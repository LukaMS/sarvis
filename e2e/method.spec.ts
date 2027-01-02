// P7.12 The method page: open to guests, reached from About and Help, with the correction address
// and the source credits.
import { expect, test, type Page } from '@playwright/test';

import { collectConsoleErrors, tap } from './helpers';

test.use({ storageState: { cookies: [], origins: [] } });

const CONTACT = 'sarvishelp@gmail.com';

/** Records what Linking.openURL opens (react-native-web calls window.open) instead of opening it. */
async function recordOpenedUrls(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const w = window as unknown as { __opened: string[] };
    w.__opened = [];
    window.open = ((url?: string | URL) => {
      w.__opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  return () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
}

test('the method page opens signed out, with every section, the address and the credits', async ({
  page,
}) => {
  const errors = collectConsoleErrors(page);
  const opened = await recordOpenedUrls(page);
  await page.goto('/method', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('screen-method')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How we rate', exact: true })).toBeVisible();
  await expect(page.getByTestId('method-intro')).toContainText('our opinion of a company');
  for (const id of [
    'what',
    'ratings',
    'evidence',
    'how',
    'parent',
    'when',
    'limits',
    'opinion',
    'corrections',
    'credits',
  ]) {
    await expect(page.getByTestId(`method-section-${id}`), id).toBeVisible();
  }
  await expect(page.getByTestId('method-categories')).toContainText('Politics and tax');
  await expect(page.getByTestId('method-ratings')).toContainText('Mixed');
  await expect(page.getByTestId('method-section-how')).toContainText('A person at Sarvis reviews');
  await expect(page.getByTestId('method-credit-gdelt')).toHaveText('News links: GDELT Project.');
  await expect(page.getByTestId('method-credit-lobbying')).toContainText(
    'Office of the Commissioner of Lobbying',
  );
  // P7.51: the wording these sources ask for.
  await expect(page.getByTestId('method-credit-competition-bureau')).toContainText(
    'Each title is a copy of the version at its link',
  );
  await expect(page.getByTestId('method-credit-ogl-canada')).toContainText(
    'collection of Supply Chains Act reports',
  );
  await expect(page.getByTestId('method-credit-us-lda')).toContainText(
    'Senate Office of Public Records cannot vouch for the data',
  );
  await expect(page.getByTestId('method-credit-mfa')).toContainText('Mercy For Animals');

  const email = page.getByTestId('method-contact-email');
  await expect(email).toContainText(CONTACT);
  await tap(email);
  await tap(page.getByTestId('method-credit-gdelt'));
  await tap(page.getByTestId('method-credit-competition-bureau'));
  expect(await opened()).toEqual([
    `mailto:${CONTACT}?subject=Sarvis%20rating%20correction`,
    'https://www.gdeltproject.org/',
    'https://www.canada.ca/en/transparency/terms.html',
  ]);
  await page.screenshot({ path: '.screenshots/p712-web-method.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('About and Help link to the method page; Help shows the address', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/about', { waitUntil: 'networkidle' });
  await tap(page.getByTestId('about-method'));
  await expect(page.getByTestId('screen-method')).toBeVisible();

  await page.goto('/help', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('help-contact-email')).toHaveText(CONTACT);
  await tap(page.getByTestId('help-method'));
  await expect(page.getByTestId('screen-method')).toBeVisible();
  expect(errors).toEqual([]);
});
