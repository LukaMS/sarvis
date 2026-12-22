// The seed for the local stack (PLAN P6.13): a small slice of the dev catalog, with the same ids,
// as NDJSON under supabase/seed/. The e2e specs and the app screens read it instead of dev.
//
//   npm run pipeline -- export seed [--out <dir>]   (PIPELINE_TARGET=dev; reads dev, writes files)
//   npm run seed:local                               (after `supabase db reset --local`)
//
// What goes in: the rows the specs name (SEED_COMPANY_SLUGS, SEED_PRODUCT_IDS, SEED_GTINS), the
// products that rank for the search specs' terms, a filler of products, every company with a legacy
// or editorial fact, and everything those rows point at: brands, the owner chain up to the top
// (edges and their edge_sources), documents, scores and citations, the open review queue's head and
// the match candidates behind it, a few runs with their events and raw_objects rows (not the files),
// a few stores. `sources`, `categories` and `price_sanity_bounds` go in whole: the migrations create
// them with ids of their own, so the loader replaces them by the dev ids the rows point at.
//
// Links to rows the seed leaves out (runs, raw objects, AI calls, people) are set to null, and no
// `profiles`, `auth` or admin ids are exported. `company_evidence` and `company_statements` stay out too: they
// hold other people's text, and this repository is public (D-186). Rows are in id order, one JSON object per line, so
// two exports of the same data are the same bytes.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ServiceClient } from '../db/client.ts';
import { type AnyRow, type LooseQuery, type TableName, fail, from, selectIn } from '../db/query.ts';
import type { Logger } from '../log.ts';
import { byId, toNdjson } from './backup.ts';

export const SEED_VERSION = '1.0.0';
export const SEED_MANIFEST = 'manifest.json';

/** Companies the specs open by slug (e2e/company, search, product, admin pages). */
export const SEED_COMPANY_SLUGS = [
  'kellanova',
  'chocolats-favoris',
  'h-j-heinz-company',
  'dr-pepper-snapple-group',
  'loblaw-companies',
  'nestle-ch',
  'kashi',
  'wk-kellogg-co',
  'ferrero-spa',
];

/** Products the specs open by id (product.spec, scan.spec). */
export const SEED_PRODUCT_IDS = [
  '53a91862-d3ed-4162-ac36-719e606ddc41', // Kashi, full chain, labels
  '747ce42b-4399-4281-8099-e47754b60bb0', // brand with no approved owner
  '0f2e4c93-e04e-44e4-a533-d8f6b2db1cbd', // no brand
  'b1e18907-afe6-4aae-8fb0-a48686726524', // Ultimate Cookie, UPC-A 010000005998
  '4f0750fe-ade4-455c-946a-7dafab399f45', // Nutella
];

/** GTINs the specs type into the scan tab (stored as GTIN-14). */
export const SEED_GTINS = ['00010000005998', '03017620422003', '00018627114970'];

/** The search specs' terms: products whose name has the term go in, up to PER_TERM each. */
export const SEED_SEARCH_TERMS = [
  'coca cola',
  'nestle',
  'yogurt',
  'nutella',
  'cereal',
  'chocolate',
];
const PER_TERM = 14;
/** Products by id order, for search to rank among. */
const FILLER_PRODUCTS = 10;
/** Subsidiaries kept per root company. */
const SUBSIDIARIES_PER_COMPANY = 25;
/** Brands kept per root company. */
const BRANDS_PER_COMPANY = 20;
const QUEUE_OPEN = 200;
/**
 * Open queue rows kept of each kind (`item_type:item_table`), with their subjects, so the queue specs
 * find every filter, legacy table chip and review screen, and more than one page of subjects (P6.14).
 * Only the kinds the rest of the seed doesn't reach, and few of each: every head drags in its
 * subject's chain, scores and sources, and the seed stays under 1 MB (D-166). Rows about companies,
 * edges and match candidates come in through the open rows about the seed's own rows (step 8).
 * New brands to review are cheap (most have no owner yet), so they fill the second page.
 */
const QUEUE_HEADS: Readonly<Record<string, number>> = {
  'brand:brands': 12,
  'legacy_fact:products': 1,
  'legacy_fact:product_features': 1,
  'legacy_fact:transparency_steps': 1,
  'legacy_fact:certifications': 1,
  'legacy_fact:company_events': 1,
  'legacy_fact:stories': 1,
};
const QUEUE_CLOSED = 10;
const CANDIDATES = 40;
const EXTRA_RUNS = 3;
const EVENTS_PER_RUN = 1;
const RAW_PER_RUN = 1;
const STORES = 12;
const REFERENCE_PRICES = 10;

/** Tables the loader replaces whole (their dev ids differ from the migrations'). */
export const REPLACE_ALL: readonly string[] = ['price_sanity_bounds', 'categories', 'sources'];

/** Table order of the files: parents first. */
export const SEED_TABLES: readonly TableName[] = [
  'sources',
  'categories',
  'price_sanity_bounds',
  'documents',
  'ingestion_runs',
  'raw_objects',
  'ingestion_run_events',
  'companies',
  'brands',
  'products',
  'banners',
  'stores',
  'company_ownership',
  'brand_ownership',
  'edge_sources',
  'product_sources',
  'product_identifiers',
  'product_features',
  'transparency_steps',
  'category_mappings',
  'company_sources',
  'certifications',
  'external_ratings',
  'company_events',
  'company_scores',
  'score_citations',
  'document_entities',
  'stories',
  'match_candidates',
  'review_queue',
  'reference_prices',
];

/** Columns that point at a table; a value with no row in the seed becomes null. */
const REFS: Record<string, string> = {
  ai_call_id: 'ai_calls',
  reviewed_by: 'profiles',
  decided_by: 'profiles',
  resolved_by: 'profiles',
  assigned_to: 'profiles',
  actor_id: 'profiles',
  raw_object_id: 'raw_objects',
  ingestion_run_id: 'ingestion_runs',
  match_candidate_id: 'match_candidates',
  wikipedia_document_id: 'documents',
  superseded_by_id: 'company_scores',
  merged_into_id: 'SELF',
};
/** Tables whose own `run_id` is part of what they are, not a loose link. */
const RUN_OWNED = new Set<string>(['raw_objects', 'ingestion_run_events']);

type Rows = Map<string, AnyRow[]>;

const ids = (rows: readonly AnyRow[] | undefined, col = 'id'): string[] => [
  ...new Set((rows ?? []).map((r) => r[col]).filter((v): v is string => typeof v === 'string')),
];

function mergeInto(map: Rows, table: string, more: readonly AnyRow[]): void {
  const m = new Map((map.get(table) ?? []).map((r) => [String(r.id), r]));
  for (const r of more) m.set(String(r.id), r);
  map.set(table, [...m.values()].sort(byId));
}

/** A query with the filters `firstRows` callers use beyond LooseQuery's. */
type SeedQuery = LooseQuery & { ilike(column: string, pattern: string): SeedQuery };

/** The first `n` rows of `table` in id order, after `filter`. */
async function firstRows(
  db: ServiceClient,
  table: TableName,
  n: number,
  filter: (q: SeedQuery) => LooseQuery = (q) => q,
): Promise<AnyRow[]> {
  const q = filter(from(db, table).select('*') as SeedQuery);
  const { data, error } = await q.order('id').limit(n);
  if (error) fail(`Reading ${table}`, error);
  return data ?? [];
}

/** The products `search_products` ranks first for `term` (what the search spec reads). */
async function productsByTerm(db: ServiceClient, term: string): Promise<AnyRow[]> {
  const { data, error } = await db.rpc('search_products', { q: term, max_rows: PER_TERM });
  if (error) fail(`Searching products for ${term}`, error);
  return selectIn(
    db,
    'products',
    '*',
    'id',
    (data ?? []).map((r) => r.product_id),
  );
}

/** The first open queue rows of each kind in QUEUE_HEADS, in id order. */
async function queueHeads(db: ServiceClient): Promise<AnyRow[]> {
  const open = await firstRows(db, 'review_queue', 5000, (q) => q.eq('status', 'open'));
  const per = new Map<string, number>();
  return open.filter((r) => {
    const kind = `${String(r.item_type)}:${String(r.item_table)}`;
    const n = per.get(kind) ?? 0;
    per.set(kind, n + 1);
    return n < (QUEUE_HEADS[kind] ?? 0);
  });
}

const FACT_TABLES = [
  'product_features',
  'transparency_steps',
  'certifications',
  'company_events',
  'stories',
] as const;
type FactTable = (typeof FACT_TABLES)[number];

/** The products, brands and companies the queue heads are about, and the fact rows they name. */
async function queueSubjects(db: ServiceClient, queue: readonly AnyRow[]) {
  const itemIds = (table: string) =>
    queue.filter((r) => r.item_table === table).map((r) => String(r.item_id));
  const sel = (table: TableName, values: readonly string[]) =>
    selectIn(db, table, '*', 'id', values);
  const products = itemIds('products');
  const brands = itemIds('brands');
  const companies = itemIds('companies');
  const brandEdges = await sel('brand_ownership', itemIds('brand_ownership'));
  brands.push(...ids(brandEdges, 'brand_id'));
  companies.push(...ids(brandEdges, 'company_id'));
  const companyEdges = await sel('company_ownership', itemIds('company_ownership'));
  companies.push(
    ...ids(companyEdges, 'child_company_id'),
    ...ids(companyEdges, 'parent_company_id'),
  );
  const facts = {} as Record<FactTable, AnyRow[]>;
  for (const table of FACT_TABLES) {
    facts[table] = await sel(table, itemIds(table));
    products.push(...ids(facts[table], 'product_id'));
    companies.push(...ids(facts[table], 'company_id'));
  }
  const candidates = await sel('match_candidates', itemIds('match_candidates'));
  for (const c of candidates) {
    for (const [type, id] of [
      [c.subject_type, c.subject_id],
      [c.candidate_type, c.candidate_id],
    ]) {
      // subject_type and candidate_type name the table (`brands`, `companies`, `products`).
      if (type === 'products') products.push(String(id));
      else if (type === 'brands') brands.push(String(id));
      else if (type === 'companies') companies.push(String(id));
    }
  }
  const uniq = (v: string[]) => [...new Set(v)].sort();
  return {
    products: uniq(products),
    brands: uniq(brands),
    companies: uniq(companies),
    candidates,
    facts,
  };
}

/** Reads the seed rows from the project `db` points at (dev). */
export async function readSeedTables(db: ServiceClient, log?: Logger): Promise<Rows> {
  const t: Rows = new Map();
  const get = async (table: TableName, col: string, values: readonly unknown[]) =>
    selectIn(db, table, '*', col, values);

  // Whole tables.
  for (const table of REPLACE_ALL) {
    t.set(table, (await firstRows(db, table as TableName, 5000)).sort(byId));
  }

  // 0. The head of each kind of open queue row, and the rows it is about (P6.14).
  const queueRoots = await queueHeads(db);
  const rootIds = await queueSubjects(db, queueRoots);

  // 1. Roots: products.
  const productRows: AnyRow[] = [
    ...(await get('products', 'id', [...SEED_PRODUCT_IDS, ...rootIds.products])),
    ...(await get('products', 'gtin', SEED_GTINS)),
  ];
  for (const term of SEED_SEARCH_TERMS) productRows.push(...(await productsByTerm(db, term)));
  productRows.push(...(await firstRows(db, 'products', FILLER_PRODUCTS)));
  mergeInto(t, 'products', productRows);

  // 2. Companies: the roots, then everyone with an editorial or legacy fact.
  const companies: AnyRow[] = [
    ...(await get('companies', 'slug', SEED_COMPANY_SLUGS)),
    ...(await get('companies', 'id', rootIds.companies)),
  ];
  const factCompanies = new Set<string>();
  for (const table of [
    'certifications',
    'external_ratings',
    'company_events',
    'company_scores',
  ] as TableName[]) {
    for (const id of ids(await firstRows(db, table, 3), 'company_id')) factCompanies.add(id);
  }
  companies.push(...(await get('companies', 'id', [...factCompanies])));
  mergeInto(t, 'companies', companies);

  // 3. Brands: those of the products, and up to BRANDS_PER_COMPANY of each root company.
  const rootCompanyIds = ids(await get('companies', 'slug', SEED_COMPANY_SLUGS));
  const rootEdges = await get('brand_ownership', 'company_id', rootCompanyIds);
  const perCompany = new Map<string, number>();
  const rootBrandIds: string[] = [];
  for (const e of rootEdges.sort(byId)) {
    const n = perCompany.get(String(e.company_id)) ?? 0;
    if (n < BRANDS_PER_COMPANY) rootBrandIds.push(String(e.brand_id));
    perCompany.set(String(e.company_id), n + 1);
  }
  const brandIds = [
    ...new Set([...ids(t.get('products'), 'brand_id'), ...rootBrandIds, ...rootIds.brands]),
  ];
  mergeInto(t, 'brands', await get('brands', 'id', brandIds));
  // A brand's merge target must be there too.
  mergeInto(t, 'brands', await get('brands', 'id', ids(t.get('brands'), 'merged_into_id')));

  // 4. Brand edges, the companies they name, and the chain up.
  const edgeRows = await get('brand_ownership', 'brand_id', ids(t.get('brands')));
  mergeInto(t, 'brand_ownership', edgeRows);
  mergeInto(t, 'companies', await get('companies', 'id', ids(edgeRows, 'company_id')));
  // The root companies' subsidiaries (company pages list them), up to SUBSIDIARIES_PER_COMPANY.
  const kids = new Map<string, number>();
  const subs = (await get('company_ownership', 'parent_company_id', rootCompanyIds))
    .sort(byId)
    .filter((e) => {
      const n = kids.get(String(e.parent_company_id)) ?? 0;
      kids.set(String(e.parent_company_id), n + 1);
      return n < SUBSIDIARIES_PER_COMPANY;
    });
  mergeInto(t, 'companies', await get('companies', 'id', ids(subs, 'child_company_id')));
  const chain = new Map<string, AnyRow>(subs.map((e) => [String(e.id), e]));
  let frontier = ids(t.get('companies'));
  while (frontier.length > 0) {
    const up = (await get('company_ownership', 'child_company_id', frontier)).filter(
      (e) => !chain.has(String(e.id)),
    );
    for (const e of up) chain.set(String(e.id), e);
    const known = new Set(ids(t.get('companies')));
    const parents = ids(up, 'parent_company_id').filter((id) => !known.has(id));
    mergeInto(t, 'companies', await get('companies', 'id', parents));
    frontier = parents;
  }
  mergeInto(
    t,
    'companies',
    await get('companies', 'id', ids(t.get('companies'), 'merged_into_id')),
  );
  // Edges between companies in the seed (a parent's other children included).
  const companyIds = new Set(ids(t.get('companies')));
  const chainRows = [...chain.values()].filter(
    (e) =>
      companyIds.has(String(e.child_company_id)) && companyIds.has(String(e.parent_company_id)),
  );
  mergeInto(t, 'company_ownership', chainRows);
  t.set(
    'brand_ownership',
    (t.get('brand_ownership') ?? []).filter((e) => companyIds.has(String(e.company_id))),
  );

  // 5. What hangs off the rows.
  const edgeSources = [
    ...(await get('edge_sources', 'brand_ownership_id', ids(t.get('brand_ownership')))),
    ...(await get('edge_sources', 'company_ownership_id', ids(t.get('company_ownership')))),
  ];
  mergeInto(t, 'edge_sources', edgeSources);
  const productIds = ids(t.get('products'));
  for (const table of [
    'product_sources',
    'product_identifiers',
    'product_features',
    'transparency_steps',
  ] as TableName[]) {
    mergeInto(t, table, await get(table, 'product_id', productIds));
  }
  for (const table of [
    'company_sources',
    'certifications',
    'external_ratings',
    'company_events',
    'company_scores',
    'stories',
  ] as TableName[]) {
    mergeInto(t, table, await get(table, 'company_id', [...companyIds]));
  }
  mergeInto(t, 'document_entities', await get('document_entities', 'company_id', [...companyIds]));
  mergeInto(
    t,
    'score_citations',
    await get('score_citations', 'score_id', ids(t.get('company_scores'))),
  );
  mergeInto(
    t,
    'category_mappings',
    await get('category_mappings', 'category_id', ids(t.get('products'), 'category_id')),
  );
  // The category mappings are many per category; keep those whose products are in.
  t.set('category_mappings', (t.get('category_mappings') ?? []).slice(0, 5));

  // 6. Documents: everything a kept row cites, and the companies' Wikipedia pages.
  const docIds = new Set<string>();
  for (const [table, rows] of t) {
    if (table === 'documents') continue;
    for (const col of ['document_id', 'wikipedia_document_id'])
      for (const id of ids(rows, col)) docIds.add(id);
  }
  mergeInto(t, 'documents', await get('documents', 'id', [...docIds]));

  // 7. Banners and stores, reference prices.
  const stores = await firstRows(db, 'stores', STORES);
  mergeInto(t, 'stores', stores);
  mergeInto(t, 'banners', await get('banners', 'id', ids(stores, 'banner_id')));
  mergeInto(
    t,
    'companies',
    await get('companies', 'id', ids(t.get('banners'), 'operator_company_id')),
  );
  mergeInto(t, 'reference_prices', await firstRows(db, 'reference_prices', REFERENCE_PRICES));

  // 8. The review queue and the match candidates.
  // The match candidates about the seed's rows, and the heads' own (P6.14).
  const known = new Set(ids(t.get('products')).concat(ids(t.get('brands')), [...companyIds]));
  const cands = [
    ...(await get('match_candidates', 'subject_id', [...known])),
    ...(await get('match_candidates', 'candidate_id', [...known])),
  ]
    .sort(byId)
    .slice(0, CANDIDATES);
  mergeInto(t, 'match_candidates', cands);
  mergeInto(
    t,
    'match_candidates',
    rootIds.candidates.filter(
      (c) => known.has(String(c.subject_id)) && known.has(String(c.candidate_id)),
    ),
  );
  mergeInto(t, 'product_features', rootIds.facts.product_features);
  mergeInto(t, 'transparency_steps', rootIds.facts.transparency_steps);
  for (const table of ['certifications', 'company_events', 'stories'] as const) {
    mergeInto(
      t,
      table,
      rootIds.facts[table].filter((r) => companyIds.has(String(r.company_id))),
    );
  }
  // Open rows about a row in the seed (any table: a candidate, an edge, a fact; P6.14), up to
  // QUEUE_OPEN, and the kinds' heads. An open row whose subject isn't in the seed never goes in: it
  // would point at nothing, and its review screen would fail.
  const open = await firstRows(db, 'review_queue', 5000, (q) => q.eq('status', 'open'));
  const closed = await firstRows(db, 'review_queue', QUEUE_CLOSED, (q) => q.neq('status', 'open'));
  const present = (r: AnyRow) =>
    (t.get(String(r.item_table)) ?? []).some((row) => String(row.id) === String(r.item_id));
  mergeInto(t, 'review_queue', open.filter(present).slice(0, QUEUE_OPEN));
  mergeInto(t, 'review_queue', queueRoots.filter(present));
  mergeInto(t, 'review_queue', closed);

  // 9. Runs: the latest few of each kind, with events and raw_objects rows, and the sources' runs
  // that kept rows name are dropped (links are nulled below).
  const runs = (await firstRows(db, 'ingestion_runs', 2000)).sort(
    (a, b) => String(b.started_at).localeCompare(String(a.started_at)) || byId(a, b),
  );
  const bySource = new Map<string, AnyRow[]>();
  for (const r of runs)
    bySource.set(String(r.source_id), [...(bySource.get(String(r.source_id)) ?? []), r]);
  const picked: AnyRow[] = [];
  for (const list of [...bySource.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    picked.push(...list[1].slice(0, 1));
  }
  const failed = runs.filter((r) => r.status !== 'completed').slice(0, 3);
  mergeInto(t, 'ingestion_runs', [...picked, ...failed, ...runs.slice(0, EXTRA_RUNS)]);
  for (const run of t.get('ingestion_runs') ?? []) {
    const ev = await firstRows(db, 'ingestion_run_events', EVENTS_PER_RUN, (q) =>
      q.eq('run_id', run.id),
    );
    mergeInto(t, 'ingestion_run_events', ev);
    const raw = await firstRows(db, 'raw_objects', RAW_PER_RUN, (q) => q.eq('run_id', run.id));
    mergeInto(t, 'raw_objects', raw);
  }

  log?.info('Seed tables read.', {
    rows: Object.fromEntries([...t].map(([k, v]) => [k, v.length])),
  });
  return nullDanglingLinks(t);
}

/** Sets every link to a row the seed leaves out to null (pure; mutates a copy). */
export function nullDanglingLinks(tables: Rows): Rows {
  const present = new Map<string, Set<string>>();
  for (const [table, rows] of tables) present.set(table, new Set(rows.map((r) => String(r.id))));
  const out: Rows = new Map();
  for (const [table, rows] of tables) {
    out.set(
      table,
      rows.map((row) => {
        const r = { ...row };
        for (const [col, target] of Object.entries(REFS)) {
          if (!(col in r) || r[col] === null) continue;
          const set = target === 'SELF' ? present.get(table) : present.get(target);
          if (!set?.has(String(r[col]))) r[col] = null;
        }
        if (!RUN_OWNED.has(table) && 'run_id' in r && r.run_id !== null) {
          if (!present.get('ingestion_runs')?.has(String(r.run_id))) r.run_id = null;
        }
        return r;
      }),
    );
  }
  return out;
}

// ---- Files -----------------------------------------------------------------------------------

export interface SeedManifest {
  format: 'sarvis-seed';
  version: string;
  /** Tables the loader empties before loading (their ids differ from the migrations'). */
  replaceAll: string[];
  files: { name: string; table: string; rows: number; bytes: number; sha256: string }[];
}

export interface SeedFile {
  name: string;
  body: string;
}

/** The seed's files, manifest last (pure). Empty tables get no file. */
export function buildSeedFiles(tables: Rows): { files: SeedFile[]; manifest: SeedManifest } {
  const files: SeedFile[] = [];
  const entries: SeedManifest['files'] = [];
  for (const table of SEED_TABLES) {
    const rows = tables.get(table) ?? [];
    if (rows.length === 0) continue;
    const body = toNdjson(rows);
    const name = `${table}.ndjson`;
    files.push({ name, body });
    entries.push({
      name,
      table,
      rows: rows.length,
      bytes: Buffer.byteLength(body),
      sha256: createHash('sha256').update(body).digest('hex'),
    });
  }
  const manifest: SeedManifest = {
    format: 'sarvis-seed',
    version: SEED_VERSION,
    replaceAll: [...REPLACE_ALL],
    files: entries,
  };
  files.push({ name: SEED_MANIFEST, body: JSON.stringify(manifest, null, 2) + '\n' });
  return { files, manifest };
}

/** Writes the files to `dir`, removing `.ndjson` files of tables that are now empty. */
export function writeSeedDir(dir: string, files: SeedFile[]): void {
  mkdirSync(dir, { recursive: true });
  const keep = new Set(files.map((f) => f.name));
  for (const f of readdirSync(dir)) if (f.endsWith('.ndjson') && !keep.has(f)) rmSync(join(dir, f));
  for (const f of files) writeFileSync(join(dir, f.name), f.body);
}

/** The seed folder as the loader reads it: table → NDJSON lines, checked against the manifest. */
export function readSeedDir(dir: string): {
  manifest: SeedManifest;
  tables: Map<string, string[]>;
} {
  const manifest = JSON.parse(readFileSync(join(dir, SEED_MANIFEST), 'utf8')) as SeedManifest;
  const tables = new Map<string, string[]>();
  for (const f of manifest.files) {
    const body = readFileSync(join(dir, f.name), 'utf8');
    const sha = createHash('sha256').update(body).digest('hex');
    if (sha !== f.sha256) throw new Error(`${f.name}: sha256 differs from the manifest.`);
    const lines = body.split('\n').filter((l) => l !== '');
    if (lines.length !== f.rows)
      throw new Error(`${f.name}: ${lines.length} rows, manifest ${f.rows}.`);
    tables.set(f.table, lines);
  }
  return { manifest, tables };
}

/** `npm run pipeline -- export seed [--out <dir>]`. */
export async function exportSeed(
  db: ServiceClient,
  opts: { outDir: string; log?: Logger },
): Promise<SeedManifest> {
  const tables = await readSeedTables(db, opts.log);
  const { files, manifest } = buildSeedFiles(tables);
  writeSeedDir(opts.outDir, files);
  return manifest;
}
