// P4B.4 Company page against the real dev catalog, as a guest.
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { localAdminEnv } from '../scripts/dev-create-test-user';
import { collectConsoleErrors, tap } from './helpers';
import { createRatingFixture, type RatingFixture } from './rating-fixture';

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

// P7.9: the rating block, on fixture companies made on the local stack (rated, inherited, stale).
test.describe('rating block', () => {
  let fx: RatingFixture;
  test.beforeAll(async () => {
    fx = await createRatingFixture();
  });
  test.afterAll(async () => {
    await fx?.remove();
  });

  test('a rated company shows grade, ring, five categories and their sources', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.goto(`/company/${fx.parent.slug}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('company-rating')).toBeVisible();
    await expect(page.getByTestId('company-rating-grade')).toHaveText('C+');
    await expect(page.getByTestId('company-rating-ring')).toHaveText('63');
    await expect(page.getByTestId('company-rating-date')).toContainText('Rated ');
    await expect(page.getByTestId('company-rating-rubric')).toContainText('Rubric v9');
    await expect(page.getByTestId('company-rating-inherited')).toHaveCount(0);
    await expect(page.getByTestId('company-unrated')).toHaveCount(0);
    for (const c of ['environment', 'animal_welfare', 'labour', 'human_rights', 'politics_tax']) {
      await expect(page.getByTestId(`company-rating-${c}-pill`)).toBeVisible();
    }
    await expect(page.getByTestId('company-rating-environment-pill')).toHaveText('Good');
    await expect(page.getByTestId('company-rating-labour-pill')).toHaveText('Poor');
    const source = page.getByTestId('company-rating-environment-sources-0');
    await expect(source).toContainText(fx.environmentSourceTitle);
    await expect(source).toContainText('Example Org');
    await expect(source).toContainText('January 2026');
    await page.screenshot({ path: '.screenshots/p79-web-company-rated.png', fullPage: true });
    expect(errors).toEqual([]);
  });

  // P7.51: what Canada.ca and LDA.gov ask of a page that cites them (SOURCES S54, S57).
  test('a Bureau release shows its whole title, and lobbying data the day it was read', async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    await page.addInitScript(() => {
      const w = window as unknown as { __opened: string[] };
      w.__opened = [];
      window.open = ((url?: string | URL) => {
        w.__opened.push(String(url));
        return null;
      }) as typeof window.open;
    });
    await page.goto(`/company/${fx.parent.slug}`, { waitUntil: 'networkidle' });
    const sources = page.getByTestId('company-rating-politics_tax-sources');
    await expect(sources.getByRole('link')).toHaveCount(2);

    const release = sources.getByRole('link').filter({ hasText: 'Competition Bureau Canada' });
    await expect(release).toContainText('August 2022');
    await expect(release).not.toContainText('Read ');
    const title = release.getByText(fx.release.title, { exact: true });
    await expect(title).toBeVisible();
    // The text is in the page even when the line clamp cuts it, so compare the heights.
    expect(await title.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await tap(release);
    expect(
      await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened),
    ).toEqual([fx.release.url]);

    await expect(sources.getByRole('link').filter({ hasText: 'LDA.gov' }).first()).toContainText(
      'January 2026 · Read December 22, 2026',
    );
    // Sarvis's own summary of a release isn't shown as the Bureau's words.
    await expect(page.getByTestId('company-rating')).not.toContainText(fx.release.summary);
    await sources.scrollIntoViewIfNeeded();
    await page.screenshot({ path: '.screenshots/p751-web-company-sources.png', fullPage: true });
    expect(errors).toEqual([]);
  });

  test('a subsidiary shows the parent’s rating and links to it', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.goto(`/company/${fx.child.slug}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('company-rating-grade')).toHaveText('C+');
    const link = page.getByTestId('company-rating-inherited');
    await expect(link).toContainText(`Rated as part of ${fx.parent.name}`);
    await page.screenshot({ path: '.screenshots/p79-web-company-inherited.png', fullPage: true });
    await tap(link);
    await expect(page).toHaveURL(new RegExp(`/company/${fx.parent.slug}$`));
    await expect(page.getByTestId('company-name').last()).toHaveText(fx.parent.name);
    expect(errors).toEqual([]);
  });

  test('a rating reviewed 25 months ago says it is being reviewed', async ({ page }) => {
    await page.goto(`/company/${fx.stale.slug}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('company-rating-grade')).toHaveText('D+');
    await expect(page.getByTestId('company-rating-stale')).toContainText(
      /^Rated in \d{4}, being reviewed$/,
    );
    await page.screenshot({ path: '.screenshots/p79-web-company-stale.png', fullPage: true });
  });

  // P7.12: the rating is labelled as Sarvis's opinion, links to the method page and to a correction email.
  test('the rating block says it is an opinion and links to the method and a correction', async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    await page.addInitScript(() => {
      const w = window as unknown as { __opened: string[] };
      w.__opened = [];
      window.open = ((url?: string | URL) => {
        w.__opened.push(String(url));
        return null;
      }) as typeof window.open;
    });
    await page.goto(`/company/${fx.parent.slug}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('company-rating-opinion')).toHaveText(
      'This rating is Sarvis’s opinion, based on the sources listed above.',
    );
    await tap(page.getByTestId('company-rating-correction'));
    const opened = await page.evaluate(
      () => (window as unknown as { __opened: string[] }).__opened,
    );
    expect(opened).toEqual([
      `mailto:sarvishelp@gmail.com?subject=${encodeURIComponent(`Rating correction: ${fx.parent.name}`)}`,
    ]);
    await tap(page.getByTestId('company-rating-method'));
    await expect(page).toHaveURL(/\/method$/);
    await expect(page.getByTestId('screen-method')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('a company with no rating keeps "Not yet rated"', async ({ page }) => {
    await page.goto(`/company/${WITH_PARENT}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('company-unrated')).toBeVisible();
    await expect(page.getByTestId('company-rating')).toHaveCount(0);
  });
});

// P7.14: article links, on a fixture company and its brand made on the local stack.
test.describe('articles', () => {
  const { url, key } = localAdminEnv();
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const tag = randomUUID().slice(0, 8);
  const company = { id: randomUUID(), slug: `e2e-ar-${tag}`, name: `E2E Articles ${tag}` };
  const brand = { id: randomUUID(), slug: `e2e-ar-${tag}-b`, name: `E2E Article Snacks ${tag}` };
  const LINKS = [
    { k: 'strike', at: '2026-12-10', stance: 'bad', categories: ['labour', 'human_rights'] },
    { k: 'fine', at: '2026-11-02', stance: 'bad', categories: ['politics_tax'] },
    { k: 'bags', at: '2026-12-08', stance: 'good', categories: ['environment'], brand: true },
    { k: 'plant', at: '2026-12-09', stance: 'neutral', categories: [], auto: true, gdelt: true },
    { k: 'results', at: '2026-11-15', stance: 'neutral', categories: [], auto: true },
    { k: 'pending', at: '2026-12-11', stance: 'bad', categories: ['labour'], status: 'pending' },
    { k: 'rejected', at: '2026-12-11', stance: 'good', categories: [], status: 'rejected' },
  ];
  const docUrl = (k: string) => `https://example.org/e2e-ar-${tag}/${k}`;
  const headline = (k: string) => `E2E ${k} headline ${tag}`;

  function check(error: { message: string } | null, what: string) {
    if (error) throw new Error(`${what}: ${error.message}`);
  }

  async function clean() {
    // The links go with their documents.
    const docs = LINKS.map((l) => docUrl(l.k));
    await db.from('documents').delete().in('url_normalized', docs);
    await db.from('brand_ownership').delete().eq('brand_id', brand.id);
    await db.from('brands').delete().eq('id', brand.id);
    await db.from('companies').delete().eq('id', company.id);
  }

  test.beforeAll(async () => {
    const sources = await db.from('sources').select('id, key').in('key', ['fixture', 'gdelt']);
    check(sources.error, 'sources');
    const sourceId = (k: string) => sources.data?.find((s) => s.key === k)?.id as string;
    const now = new Date().toISOString();
    const base = {
      source_id: sourceId('fixture'),
      fetched_at: now,
      method: 'api',
      method_version: 'fixture@e2e',
    };
    const decided = (by: string) => ({ reviewed_at: now, decision_method: by });
    const approved = { review_status: 'approved', ...decided('auto') };
    try {
      check(
        (await db.from('companies').insert({ ...company, ...approved, ...base })).error,
        'company',
      );
      check((await db.from('brands').insert({ ...brand, ...approved, ...base })).error, 'brand');
      const owner = { brand_id: brand.id, company_id: company.id, relation: 'owner' };
      check(
        (await db.from('brand_ownership').insert({ ...owner, ...approved, ...base })).error,
        'brand owner',
      );
      const docs = await db
        .from('documents')
        .insert(
          LINKS.map((l) => ({
            ...base,
            url: docUrl(l.k),
            url_normalized: docUrl(l.k),
            kind: 'news',
            title: headline(l.k),
            publisher: 'E2E Times',
            domain: 'example.org',
            published_at: `${l.at}T00:00:00Z`,
            source_id: sourceId(l.gdelt ? 'gdelt' : 'fixture'),
          })),
        )
        .select('id, url');
      check(docs.error, 'documents');
      const links = LINKS.map((l) => ({
        document_id: docs.data?.find((d) => d.url === docUrl(l.k))?.id as string,
        company_id: l.brand ? null : company.id,
        brand_id: l.brand ? brand.id : null,
        relevance: 0.9,
        stance: l.stance,
        categories: l.categories,
        summary: 'Not for the page.',
        review_status: l.status ?? 'approved',
        reviewed_at: l.status === 'pending' ? null : now,
        decision_method: l.status === 'pending' ? null : l.auto ? 'auto' : 'admin',
        ...base,
      }));
      check((await db.from('document_entities').insert(links)).error, 'links');
    } catch (e) {
      await clean();
      throw e;
    }
  });
  test.afterAll(clean);

  test('approved links show under their headings and open the article', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.addInitScript(() => {
      const w = window as unknown as { __opened: string[] };
      w.__opened = [];
      window.open = ((to?: string | URL) => {
        w.__opened.push(String(to));
        return null;
      }) as typeof window.open;
    });
    await page.goto(`/company/${company.slug}`, { waitUntil: 'networkidle' });

    const critical = page.getByTestId('company-articles-critical');
    await expect(critical).toContainText('Critical coverage');
    await expect(critical.getByRole('link')).toHaveCount(2);
    const strike = page.getByTestId('company-articles-critical-0');
    await expect(strike).toContainText(headline('strike'));
    await expect(strike).toContainText('E2E Times · Dec 10, 2026');
    await expect(page.getByTestId('company-articles-critical-0-labour')).toHaveText('Labour');
    await expect(page.getByTestId('company-articles-critical-0-human_rights')).toBeVisible();
    await expect(page.getByTestId('company-articles-critical-1')).toContainText(headline('fine'));

    // The brand's link counts as the company's.
    const positive = page.getByTestId('company-articles-positive');
    await expect(positive).toContainText('Positive coverage');
    await expect(positive.getByRole('link')).toHaveCount(1);
    await expect(positive).toContainText(headline('bags'));
    await expect(page.getByTestId('company-articles-positive-0-environment')).toBeVisible();

    const news = page.getByTestId('company-articles-news');
    await expect(news).toContainText('In the news');
    await expect(news.getByRole('link')).toHaveCount(2);
    await expect(page.getByTestId('company-articles-news-0')).toContainText(headline('plant'));
    await expect(page.getByTestId('company-articles-news-1')).toContainText(headline('results'));

    // Nothing undecided or rejected, and no text beyond the headline.
    const all = page.getByTestId('company-articles');
    await expect(all).not.toContainText(headline('pending'));
    await expect(all).not.toContainText(headline('rejected'));
    await expect(all).not.toContainText('Not for the page');

    await page.screenshot({ path: '.screenshots/p714-web-articles.png', fullPage: true });
    // The end of the section: the first shot stops before "In the news".
    await page.getByTestId('company-articles-gdelt').scrollIntoViewIfNeeded();
    await page.screenshot({ path: '.screenshots/p714-web-articles-view.png' });
    await tap(strike);
    await tap(page.getByTestId('company-articles-gdelt'));
    const opened = await page.evaluate(
      () => (window as unknown as { __opened: string[] }).__opened,
    );
    expect(opened).toEqual([docUrl('strike'), 'https://www.gdeltproject.org/']);
    expect(errors).toEqual([]);
  });

  test('a company with no links has no article section', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    const answered = page.waitForResponse('**/rest/v1/rpc/get_company_articles');
    await page.goto(`/company/${NO_PARENT}`, { waitUntil: 'networkidle' });
    expect(await (await answered).json()).toEqual([]);
    await expect(page.getByTestId('company-brands')).toBeVisible();
    await expect(page.getByTestId('company-articles')).toHaveCount(0);
    await expect(page.getByTestId('company-articles-error')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a failed article request says so and can be retried', async ({ page }) => {
    await page.route('**/rest/v1/rpc/get_company_articles', (r) => r.abort());
    await page.goto(`/company/${company.slug}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('company-name')).toHaveText(company.name);
    await expect(page.getByTestId('company-articles-error')).toBeVisible();
    await page.unroute('**/rest/v1/rpc/get_company_articles');
    await tap(page.getByTestId('company-articles-error-retry'));
    await expect(page.getByTestId('company-articles-critical')).toBeVisible();
  });
});
