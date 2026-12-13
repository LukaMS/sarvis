// P5B.17: removes e2e fixture rows an interrupted run left behind. Every spec marks its rows with an `e2e-`
// slug (companies, brands) or `external_id` (products). Only rows older than the cutoff go, so a run that
// started while another is going isn't disturbed. Best effort: errors are logged, never thrown.
import type { SupabaseClient } from '@supabase/supabase-js';

export const STALE_AFTER_MS = 60 * 60 * 1000;

type Db = SupabaseClient;

async function ids(db: Db, table: string, column: string, values: string[], pick = 'id') {
  if (!values.length) return [];
  const { data } = await db.from(table).select(pick).in(column, values);
  return ((data ?? []) as unknown as Record<string, string>[]).map((r) => r[pick] as string);
}

export async function sweepStaleFixtures(
  db: Db,
  log: (msg: string) => void = console.log,
  now = Date.now(),
): Promise<{ companies: number; brands: number; products: number }> {
  const cutoff = new Date(now - STALE_AFTER_MS).toISOString();
  const pick = async (table: string, col: string) => {
    const { data, error } = await db
      .from(table)
      .select(`id, ${col}`)
      .like(col, 'e2e-%')
      .lt('created_at', cutoff);
    if (error) throw new Error(`${table}: ${error.message}`);
    return ((data ?? []) as unknown as Record<string, string>[]).map((r) => ({
      id: r.id as string,
      label: r[col] as string,
    }));
  };
  try {
    const companies = await pick('companies', 'slug');
    const brands = await pick('brands', 'slug');
    const products = await pick('products', 'external_id');
    const companyIds = companies.map((r) => r.id);
    const brandIds = brands.map((r) => r.id);
    const productIds = products.map((r) => r.id);
    if (!companyIds.length && !brandIds.length && !productIds.length) return counts(0, 0, 0);

    // Edges touching a swept company or brand (a fixture edge can point at a real row, or the reverse).
    const brandEdges = [
      ...(await ids(db, 'brand_ownership', 'brand_id', brandIds)),
      ...(await ids(db, 'brand_ownership', 'company_id', companyIds)),
    ];
    const companyEdges = [
      ...(await ids(db, 'company_ownership', 'child_company_id', companyIds)),
      ...(await ids(db, 'company_ownership', 'parent_company_id', companyIds)),
    ];
    const edgeIds = [...brandEdges, ...companyEdges];
    const rowIds = [...companyIds, ...brandIds, ...productIds, ...edgeIds];

    const step = async (label: string, run: PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await run;
      if (error) log(`e2e sweep: ${label}: ${error.message}`);
    };
    if (brandEdges.length) {
      await step(
        'edge_sources',
        db.from('edge_sources').delete().in('brand_ownership_id', brandEdges),
      );
    }
    if (companyEdges.length) {
      await step(
        'edge_sources',
        db.from('edge_sources').delete().in('company_ownership_id', companyEdges),
      );
    }
    if (edgeIds.length)
      await step('review_queue edges', db.from('review_queue').delete().in('item_id', edgeIds));
    if (rowIds.length) {
      await step('review_queue', db.from('review_queue').delete().in('item_id', rowIds));
      await step('audit_log', db.from('audit_log').delete().in('row_id', rowIds));
    }
    if (productIds.length) {
      for (const t of [
        'price_observations',
        'product_features',
        'transparency_steps',
        'certifications',
      ]) {
        await step(t, db.from(t).delete().in('product_id', productIds));
      }
      await step('products', db.from('products').delete().in('id', productIds));
    }
    if (brandEdges.length)
      await step('brand_ownership', db.from('brand_ownership').delete().in('id', brandEdges));
    if (companyEdges.length)
      await step('company_ownership', db.from('company_ownership').delete().in('id', companyEdges));
    if (brandIds.length) await step('brands', db.from('brands').delete().in('id', brandIds));
    if (companyIds.length) {
      for (const t of ['company_scores', 'company_sources', 'company_events', 'certifications']) {
        await step(t, db.from(t).delete().in('company_id', companyIds));
      }
      await step('companies', db.from('companies').delete().in('id', companyIds));
    }
    log(
      `e2e sweep: removed fixtures older than 1 h: ${[...companies, ...brands, ...products].map((r) => r.label).join(', ')}`,
    );
    return counts(companies.length, brands.length, products.length);
  } catch (e) {
    log(`e2e sweep failed: ${(e as Error).message}`);
    return counts(0, 0, 0);
  }

  function counts(companies: number, brands: number, products: number) {
    return { companies, brands, products };
  }
}
