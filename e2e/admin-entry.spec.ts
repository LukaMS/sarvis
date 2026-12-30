// Manual entry (P5.14) at desktop width: add a certification, a KnowTheChain rating and a company
// event to a fixture company with their citations, edit one, retract one, and check the rows, the
// stored pages and the audit rows. A form without a citation is refused before it is sent. The
// fixture company is under the `fixture` source; everything is deleted afterwards. The manual-entry
// page (P5.19) finds a second fixture company, adds a certification there and lists it.
import { createClient } from '@supabase/supabase-js';
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { localAdminEnv } from '../scripts/dev-create-test-user';
import { collectConsoleErrors, tap } from './helpers';
import { ADMIN_STORAGE_STATE } from './users';

test.use({ viewport: { width: 1280, height: 1000 } });

const { url, key } = localAdminEnv();
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const tag = randomUUID().slice(0, 8);
const company = randomUUID();
const company2 = randomUUID();
const hubUrl = `https://www.fairtrade.ca/e2e-${tag}-hub`;
const certUrl = `https://www.bcorporation.net/en-us/find-a-b-corp/company/e2e-${tag}/`;
const ktcUrl = `https://www.business-humanrights.org/e2e-${tag}-ktc`;
const bbfawUrl = `https://example.org/e2e-bbfaw-${tag}`;
const mfaUrl = `https://example.org/e2e-mfa-${tag}`;
const ownUrl = `https://example.org/e2e-own-${tag}`;
const eventUrl = `https://www.example-news.test/e2e-${tag}-recall`;

async function ok<T>(
  p: PromiseLike<{ data: T; error: { message: string } | null }>,
): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

test.beforeAll(async () => {
  const src = await ok(db.from('sources').select('id').eq('key', 'fixture').single());
  const base = {
    source_id: src.id,
    fetched_at: new Date().toISOString(),
    method: 'api',
    method_version: 'fixture@e2e',
  };
  await ok(
    db.from('companies').insert([
      { ...base, id: company, slug: `e2e-entry-${tag}`, name: `E2E Entry Co ${tag}` },
      { ...base, id: company2, slug: `e2e-hub-${tag}`, name: `E2E Hub Co ${tag}` },
    ]),
  );
});

test.afterAll(async () => {
  const ids = [company, company2];
  const certs = await db.from('certifications').select('id').in('company_id', ids);
  const rates = await db.from('external_ratings').select('id').in('company_id', ids);
  const says = await db.from('company_statements').select('id').in('company_id', ids);
  const evs = await db.from('company_events').select('id').in('company_id', ids);
  const rowIds = [certs.data, rates.data, says.data, evs.data].flatMap((r) =>
    (r ?? []).map((x) => x.id),
  );
  if (rowIds.length > 0) await db.from('audit_log').delete().in('row_id', rowIds);
  await db.from('certifications').delete().in('company_id', ids);
  await db.from('external_ratings').delete().in('company_id', ids);
  await db.from('company_statements').delete().in('company_id', ids);
  await db.from('company_events').delete().in('company_id', ids);
  await db
    .from('documents')
    .delete()
    .in('url', [certUrl, ktcUrl, bbfawUrl, mfaUrl, ownUrl, eventUrl, hubUrl]);
  await db.from('companies').delete().in('id', ids);
});

async function signInAdmin(page: Page) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('screen-impact')).toBeVisible();
}

const P = 'company-detail-entries';

test.describe('admin manual entry', () => {
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test('adds, edits and retracts entries with citations', async ({ page }) => {
    test.setTimeout(180_000);
    const consoleErrors = collectConsoleErrors(page);
    await signInAdmin(page);
    await page.goto(`/admin/companies/${company}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId(P)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId(`${P}-certifications-empty`)).toBeVisible();

    // Certification: refused without a citation, then added.
    await tap(page.getByTestId(`${P}-add-certifications`));
    await tap(page.getByTestId(`${P}-form-scheme-b_corp`));
    await page.getByTestId(`${P}-form-score`).fill('88.5');
    await page.getByTestId(`${P}-form-certified_on`).fill('2024-03-01');
    await tap(page.getByTestId(`${P}-form-save`));
    await expect(page.getByTestId(`${P}-form-error`)).toContainText('citation URL');
    await page.screenshot({ path: '.screenshots/p514-cert-form-error.png' });
    await page.getByTestId(`${P}-form-source_url`).fill(certUrl);
    await page.getByTestId(`${P}-form-note`).fill('e2e seen in the directory');
    await page.screenshot({ path: '.screenshots/p514-cert-form.png' });
    await tap(page.getByTestId(`${P}-form-save`));
    const certList = page.getByTestId(`${P}-certifications`);
    await expect(certList).toContainText('B Corp · certified · score 88.5', { timeout: 20_000 });
    await expect(certList).toContainText(certUrl);

    const cert = await ok(
      db
        .from('certifications')
        .select('id, review_status, decision_method, reviewed_by, method, source_url, document_id')
        .eq('company_id', company)
        .single(),
    );
    expect(cert).toMatchObject({
      review_status: 'approved',
      decision_method: 'admin',
      method: 'manual',
      source_url: certUrl,
    });
    expect(cert.reviewed_by).toBeTruthy();
    const doc = await ok(
      db.from('documents').select('kind, url_normalized').eq('id', cert.document_id!).single(),
    );
    expect(doc).toMatchObject({ kind: 'certification_page', url_normalized: certUrl });

    // Edit the score.
    await tap(page.getByTestId(`${P}-certifications-${cert.id}-edit`));
    await page.getByTestId(`${P}-form-score`).fill('90');
    await tap(page.getByTestId(`${P}-form-save`));
    await expect(certList).toContainText('score 90', { timeout: 20_000 });

    // Rating and event.
    await tap(page.getByTestId(`${P}-add-external_ratings`));
    await page.getByTestId(`${P}-form-period`).fill('2024');
    await page.getByTestId(`${P}-form-published_on`).fill('2024-03-12');
    await page.getByTestId(`${P}-form-score`).fill('42.5');
    await page.getByTestId(`${P}-form-source_url`).fill(ktcUrl);
    await page.screenshot({ path: '.screenshots/p514-rating-form.png' });
    await tap(page.getByTestId(`${P}-form-save`));
    await expect(page.getByTestId(`${P}-external_ratings`)).toContainText(
      'KnowTheChain 2024 · 42.5 / 100',
      { timeout: 20_000 },
    );

    // The animal welfare benchmarks (P7.41): each has its own fields, and the known edition is filled in.
    await tap(page.getByTestId(`${P}-add-external_ratings`));
    await tap(page.getByTestId(`${P}-form-scheme-bbfaw`));
    await expect(page.getByTestId(`${P}-form-period`)).toHaveValue('2025');
    await expect(page.getByTestId(`${P}-form-published_on`)).toHaveValue('2026-05-05');
    await tap(page.getByTestId(`${P}-form-save`));
    await expect(page.getByTestId(`${P}-form-error`)).toContainText('tier');
    await tap(page.getByTestId(`${P}-form-score-6`));
    await page.getByTestId(`${P}-form-source_url`).fill(bbfawUrl);
    await page.screenshot({ path: '.screenshots/p754-bbfaw-form.png' });
    await tap(page.getByTestId(`${P}-form-save`));
    await expect(page.getByTestId(`${P}-external_ratings`)).toContainText(
      'BBFAW 2025 · Tier 6 (not disclosed)',
      { timeout: 20_000 },
    );
    // The report's date is on its document, where the scorer reads it (P7.54).
    await expect(page.getByTestId(`${P}-external_ratings`)).toContainText(
      'report dated 2026-05-05',
    );
    const reports = await ok(
      db.from('documents').select('url, published_at').in('url', [ktcUrl, bbfawUrl]).order('url'),
    );
    expect(reports.map((d) => d.published_at?.slice(0, 10))).toEqual(['2026-05-05', '2024-03-12']);
    await tap(page.getByTestId(`${P}-add-external_ratings`));
    await tap(page.getByTestId(`${P}-form-scheme-mfa_canada`));
    await tap(page.getByTestId(`${P}-form-cage_free_policy-partial`));
    await page.getByTestId(`${P}-form-cage_free_deadline`).fill('2025');
    await page.getByTestId(`${P}-form-score`).fill('17.5');
    await tap(page.getByTestId(`${P}-form-better_chicken_policy-none`));
    await page.getByTestId(`${P}-form-source_url`).fill(mfaUrl);
    await tap(page.getByTestId(`${P}-form-save`));
    await expect(page.getByTestId(`${P}-external_ratings`)).toContainText(
      'Mercy For Animals Canada 2026 · 17.5% cage-free',
      { timeout: 20_000 },
    );
    await page
      .getByTestId(`${P}-external_ratings`)
      .screenshot({ path: '.screenshots/p754-ratings.png' });

    // The company's own words (P7.52): one sentence, its page and the page's title.
    await tap(page.getByTestId(`${P}-add-company_statements`));
    await page.getByTestId(`${P}-form-quote`).fill('We source all our eggs from cage-free farms.');
    await page.getByTestId(`${P}-form-source_url`).fill(ownUrl);
    await tap(page.getByTestId(`${P}-form-save`));
    await expect(page.getByTestId(`${P}-form-error`)).toContainText('title');
    await page.getByTestId(`${P}-form-page_title`).fill('Animal welfare policy');
    await page.getByTestId(`${P}-form-published_on`).fill('2025-05-21');
    await page.screenshot({ path: '.screenshots/p752-statement-form.png' });
    await tap(page.getByTestId(`${P}-form-save`));
    const statements = page.getByTestId(`${P}-company_statements`);
    await expect(statements).toContainText(
      'Animal welfare · “We source all our eggs from cage-free farms.”',
      { timeout: 20_000 },
    );
    await expect(statements).toContainText('Animal welfare policy · dated 2025-05-21');
    await statements.screenshot({ path: '.screenshots/p752-statements.png' });

    await tap(page.getByTestId(`${P}-add-company_events`));
    await tap(page.getByTestId(`${P}-form-kind-recall`));
    await page.getByTestId(`${P}-form-title`).fill(`E2E recall ${tag}`);
    await page.getByTestId(`${P}-form-event_date`).fill('2025-05-02');
    await tap(page.getByTestId(`${P}-form-severity-high`));
    await page.getByTestId(`${P}-form-source_url`).fill(eventUrl);
    await page.screenshot({ path: '.screenshots/p514-event-form.png' });
    await tap(page.getByTestId(`${P}-form-save`));
    await expect(page.getByTestId(`${P}-company_events`)).toContainText(
      `recall · high · E2E recall ${tag}`,
      { timeout: 20_000 },
    );
    await page.screenshot({ path: '.screenshots/p514-entries.png' });

    // Retract the certification: a note is required, and the row stays as rejected.
    await tap(page.getByTestId(`${P}-certifications-${cert.id}-retract`));
    await tap(page.getByTestId(`${P}-retract-confirm`));
    await expect(page.getByTestId(`${P}-retract-error`)).toContainText('why');
    await page.getByTestId(`${P}-retract-note`).fill('e2e wrong company');
    await tap(page.getByTestId(`${P}-retract-confirm`));
    await expect(page.getByTestId(`${P}-certifications-${cert.id}-status`)).toContainText(
      /rejected/i,
      { timeout: 20_000 },
    );
    const after = await ok(
      db.from('certifications').select('review_status').eq('id', cert.id).single(),
    );
    expect(after.review_status).toBe('rejected');

    // Audit rows name the admin.
    const audit = await ok(
      db
        .from('audit_log')
        .select('actor_id, action, note')
        .eq('table_name', 'certifications')
        .eq('row_id', cert.id)
        .order('id'),
    );
    expect(audit.map((a) => a.action)).toEqual(['insert', 'update', 'review']);
    expect(audit.every((a) => a.actor_id)).toBe(true);
    expect(audit[2]?.note).toBe('e2e wrong company');
    await page.screenshot({ path: '.screenshots/p514-retracted.png' });

    expect(consoleErrors).toEqual([]);
  });

  test('a brand page offers certifications only', async ({ page }) => {
    const brand = await ok(db.from('brands').select('id').limit(1).single());
    await signInAdmin(page);
    await page.goto(`/admin/brands/${brand.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('brand-detail-entries-certifications')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('brand-detail-entries-company_events')).toHaveCount(0);
  });

  test('the manual-entry page finds a company, adds an entry and lists it', async ({ page }) => {
    test.setTimeout(120_000);
    const consoleErrors = collectConsoleErrors(page);
    await signInAdmin(page);
    await page.goto('/admin/manual-entry', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-page-manual-entry')).toHaveText('Manual entry', {
      timeout: 20_000,
    });
    await expect(page.getByTestId('manual-entry-recent-table')).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: '.screenshots/p519-page.png' });

    // Find the fixture company by part of its name; a product search for it finds nothing.
    await tap(page.getByTestId('manual-entry-kind-products'));
    await page.getByTestId('manual-entry-search').fill(`hub co ${tag}`);
    await expect(page.getByTestId('manual-entry-search-empty')).toBeVisible({ timeout: 20_000 });
    await tap(page.getByTestId('manual-entry-kind-companies'));
    const hit = page.getByTestId(`manual-entry-hit-${company2}`);
    await expect(hit).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: '.screenshots/p519-search.png' });
    await tap(hit);
    await expect(page.getByTestId('manual-entry-subject-name')).toHaveText(`E2E Hub Co ${tag}`);
    const P2 = 'manual-entry-entries';
    await expect(page.getByTestId(`${P2}-company_events`)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId(`${P2}-certifications-empty`)).toBeVisible();

    // Add a certification here; it shows in the panel and at the top of the latest entries.
    await tap(page.getByTestId(`${P2}-add-certifications`));
    await tap(page.getByTestId(`${P2}-form-scheme-fairtrade`));
    await page.getByTestId(`${P2}-form-source_url`).fill(hubUrl);
    await tap(page.getByTestId(`${P2}-form-save`));
    await expect(page.getByTestId(`${P2}-certifications`)).toContainText(hubUrl, {
      timeout: 20_000,
    });
    const cert = await ok(
      db
        .from('certifications')
        .select('id, review_status, method')
        .eq('company_id', company2)
        .single(),
    );
    expect(cert).toMatchObject({ review_status: 'approved', method: 'manual' });
    const row = page.getByTestId(`manual-entry-recent-table-row-${cert.id}`);
    await expect(row).toContainText(`E2E Hub Co ${tag}`, { timeout: 20_000 });
    await expect(row).toContainText(hubUrl);
    await page.screenshot({ path: '.screenshots/p519-added.png', fullPage: true });

    // Back to the finder, then the row opens its subject again.
    await tap(page.getByTestId('manual-entry-subject-clear'));
    await expect(page.getByTestId('manual-entry-finder')).toBeVisible();
    await tap(row);
    await expect(page.getByTestId('manual-entry-subject-name')).toHaveText(`E2E Hub Co ${tag}`);

    // The legacy filter lists only legacy-import rows.
    await tap(page.getByTestId('filter-manual-entry-origin-chip-legacy'));
    await expect(page.getByTestId(`manual-entry-recent-table-row-${cert.id}`)).toHaveCount(0, {
      timeout: 20_000,
    });
    await page.screenshot({ path: '.screenshots/p519-legacy.png' });

    expect(consoleErrors).toEqual([]);
  });
});
