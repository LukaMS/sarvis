# supabase

Database migrations for the **dev** Supabase project (`smqovgawfjmxernqlxjd`).

## Rules

- Every schema change is a SQL file in `migrations/`. No changes by hand in the dashboard.
- Apply migrations **only** with the `supabase-dev` MCP (`apply_migration`). Never apply anything to the legacy project (`supabase-legacy` is read-only).
- RLS is enabled on every table. Grant only the privileges a role needs, and expose columns explicitly where clients may update them.
- Security-definer helpers go in the `private` schema, which the Data API doesn't expose. Each one sets `search_path = ''` and has its `EXECUTE` revoked from `public` and `anon`.
- Regenerate the TypeScript types after every schema change (see below).
- **Admins don't write catalog tables directly** (D-125). Catalog writes go through the audited `admin_*` RPCs or the service role. Bookkeeping tables (`audit_log`, `sources`, `ingestion_runs`, `ingestion_run_events`, `raw_objects`, `validation_failures`, `ai_calls`, `price_sanity_bounds`) are read-only to `authenticated` too (P5B.6).
- **Nothing is open by default** (P5B.6, `20261213173005_close_default_grants`). Default privileges for `postgres` grant `anon` and `authenticated` nothing on new tables, sequences or functions in `public`, and new functions in any schema no longer get `EXECUTE` for `PUBLIC`. So a migration grants every table privilege and every RPC `EXECUTE` a role needs, explicitly; a forgotten grant fails closed (permission denied), not open.
- The dev MCP (`execute_sql`, `apply_migration`) asks for an interactive confirmation before any SQL containing `DROP` or `DELETE`, so run those from an interactive session (an unattended session's request is cancelled). `on delete cascade` in a new table counts too.

## Naming

`<version>_<snake_case_name>.sql`. The version is the timestamp that `apply_migration` records, so the file name matches `list_migrations`:

1. Apply with `apply_migration(name: "<snake_case_name>", query: <file contents>)`.
2. Run `list_migrations` and rename the local file to `<version>_<snake_case_name>.sql`.

## Local stack and CI

`config.toml` describes a local stack (`supabase start`; project `sarvis-rebuild` on API :56321 and DB :56322, so other local stacks on the default ports keep theirs; realtime, studio, mail, analytics and edge runtime are off). `supabase db reset --local` replays every file in `migrations/` on an empty database. The `db` job in `.github/workflows/ci.yml` does the same on every push (`supabase db start`, Postgres only, on dev's image), then runs the SQL tests and the types check (P5B.3, D-146).

- **One stack, several work folders** (P7.32, D-183). Every folder uses the same stack, because the containers are named after `project_id`. The scripts take turns through one lock (`scripts/stack-lock.mjs`). Run a task's checks with `node scripts/local-stack.mjs --fresh <command>`: it resets the database to this folder's migrations, loads the seed and runs the command in one turn, and starts the stack if it isn't running. It copies the pinned image versions (`supabase/.temp/*-version`, gitignored) from the main folder, without which a reset in a new work folder would use the CLI's default Postgres. The stack stays up between tasks: don't run `supabase stop` while another task is going. A change to `config.toml` needs a restart: `node scripts/local-stack.mjs supabase stop`, then `--fresh`.
- **The seed** (P6.13, D-166). `supabase/seed/` holds a slice of the dev catalog with dev's ids (companies and their chains, products, the review queue's head, a few runs, stores). After `supabase db reset --local`, `npm run seed:local` loads it (a second or two; same step in CI's `db` job). The SQL tests pass on the empty database and on the seeded one; the `[dev-data]` checks (timings, counts of dev rows) are skipped on both. Rebuild with `npm run pipeline -- export seed` (reads dev).
- **The pipeline on the local stack** (P6.12, D-165). `supabase start` runs Postgres, PostgREST, auth and storage (kong in front), which is what the pipeline needs; `supabase db start` is Postgres only. The buckets (`raw`, `public-exports`, `backups`), the `sources` rows (with `fixture`) and the taxonomy all come from the migrations, so `run fixture` and the write checks work on an empty catalog. Run anything against it with `node scripts/local-stack.mjs <command>` (sets `PIPELINE_TARGET=local` and the stack's demo keys from `supabase status`). The `local-stack` job in `ci.yml` runs the write checks this way on every push.
- A migration must replay on an empty database: no dependence on objects made by hand on dev, no data that only dev has. Data a migration needs (sources, taxonomy, labels) is seeded by the migration itself.
- The stack starts from the platform's current default privileges, which grant the API roles almost nothing; dev's defaults were closed to match in P5B.6. So every grant a role needs is written in a migration (`service_role` has its own, `20261213162120_service_role_grants`), and a new table's `anon` / `authenticated` grants are explicit.
- File versions match `list_migrations` on dev. Dev's history has three more rows (`brand_link_candidates_index`, `_lateral`, `brand_fold_grants`) that `20261211021938_brand_link_candidates.sql` holds as one end state.

## Tests

`tests/<domain>.sql` holds the RLS and constraint checks for each catalog domain. `npm run test:sql` runs them all on the local stack (or name files: `npm run test:sql -- search.sql`). Each runs in one transaction that ends in `rollback`, so it leaves nothing behind. The last `select` lists every check as `(n, check_name, ok, detail)`, and each row must have `ok = true`. The scripts create two throwaway `auth.users` rows (an admin and a plain user) inside the transaction, and switch role with `set local role` and `request.jwt.claims`.

A check that needs dev's data (a timing on the real catalog, a count of real rows) has `[dev-data]` in its name: the runner skips it locally. The tests run on the local stack only (P6.15, D-168): the hosted project holds real data, and its read-only checks (`check:gtin`, `check:taxonomy`, `check:units`, `check:takeover`) run after the daily OFF run in the `Hosted DB checks` workflow. Test users are made on the local stack (`npm run dev:test-user`); a real admin on the hosted project with `npm run admin:set-role`.

## The `+review` columns

Every reviewable fact table (DATA_MODEL §1.5) copies this block exactly. Replace `<table>` with the table name. It's decided if and only if it isn't `pending`. `decision_method` is `admin`, `auto` (passed a rule written in PLAN or DECISIONS) or `legacy` (a bulk decision on legacy-imported facts). Legacy imports arrive `pending` with no decision.

```sql
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'superseded')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  decision_method text check (decision_method in ('admin', 'auto', 'legacy')),
  constraint <table>_review_decided check (
    (review_status = 'pending') = (reviewed_at is null)
    and (review_status = 'pending') = (decision_method is null)
    and (review_status <> 'pending' or reviewed_by is null)
    and (decision_method is distinct from 'auto' or reviewed_by is null)
  ),
```

Alongside it:

```sql
create index <table>_reviewed_by_idx on public.<table> (reviewed_by);

-- Public tables: everyone reads approved rows, admins read everything.
-- Two policies, because anon can't execute private.is_admin().
create policy <table>_select_anon on public.<table> for select to anon
  using (review_status = 'approved');
create policy <table>_select_authenticated on public.<table> for select to authenticated
  using (review_status = 'approved' or (select private.is_admin()));
```

When the decision comes from the review queue, also set the `review_queue` row to `done` (or `dismissed`) with `resolved_at`.

## The `+prov` columns

Every fact table (DATA_MODEL §1.2) copies this block exactly, followed by `created_at` / `updated_at` and a `private.set_updated_at()` trigger. `source_url` may be null only when `sources.url_template` plus the row's `external_id` rebuilds it. AI-produced facts also get `ai_call_id bigint references public.ai_calls (id) on delete set null` (P2.7 onward), and an `ai` row on a table with `confidence` must set it (`<table>_ai_confidence` check).

```sql
  source_id uuid not null references public.sources (id) on delete restrict,
  source_url text check (source_url ~ '^https?://'),
  fetched_at timestamptz not null,
  method text not null check (method in ('import', 'api', 'ai', 'manual', 'legacy-import', 'receipt', 'derived')),
  method_version text not null check (char_length(method_version) between 1 and 200),
  ingestion_run_id uuid references public.ingestion_runs (id) on delete set null,
  raw_object_id uuid references public.raw_objects (id) on delete set null,
```

Alongside it, one index per foreign key (the performance advisor flags unindexed ones):

```sql
create index <table>_source_idx on public.<table> (source_id);
create index <table>_ingestion_run_idx on public.<table> (ingestion_run_id);
create index <table>_raw_object_idx on public.<table> (raw_object_id);
```

Catalog tables have select policies only (D-125, P5.16): the API roles have no write privileges on them, so a write policy would be dead. Bookkeeping tables that admins still write use one policy per command (`insert`, `update`, `delete`), never `for all`, so each role keeps a single permissive `select` policy.

## Types

`node scripts/local-stack.mjs --fresh npm run db:types`: postgres-meta (pinned in `scripts/db-types.mjs` to the version whose output matches the dev MCP's `generate_typescript_types`) reads the local database and writes `packages/core/src/db/database.types.ts`. Never edit the file by hand: CI regenerates it and fails on any difference. A SQL argument that may be null is typed as non-null by the generator; cast at the call site (`app/src/lib/admin/entry.ts`).

## Migrations

| Version | Name | What |
|---|---|---|
| 20261027180523 | profiles_and_roles | `profiles`, `private.is_admin()`, `private.handle_new_user()` trigger, `updated_at` trigger, RLS (P1.5) |
| 20261027205021 | delete_own_account | `private.delete_own_account()` (security definer) + `public.delete_own_account()` invoker wrapper for `rpc()` (P1.11) |
| 20261028174807 | admin_ping | `public.admin_ping()`: `true` for admins, raises `42501` otherwise. The web `/admin` gate (P1.12) |
| 20261028200133 | catalog_pipeline_bookkeeping | `pg_trgm`, `unaccent`, `normalize_match_text()`, the `slug` domain; `sources` (public read), `ingestion_runs`, `ingestion_run_events`, `raw_objects`, `validation_failures` (admin); `source_attributions` view; private `raw` bucket with admin read (P2.1) |
| 20261028221731 | seed_sources | Data: `sources` rows for S1–S30 (avoided ones disabled; S24 as one disabled umbrella row) plus internal `manual`, `legacy-import`, `receipts`, `derived`, `fixture`. Re-runnable upsert on `key` that changes 0 rows on a second run (P2.2, D-032) |
| 20261028223450 | catalog_matching_review | `match_candidates` (unique on kind, subject, candidate, method version; kind pins the subject and candidate tables) and `review_queue` (one open row per item), both admin only (P2.3, D-033) |
| 20261028225008 | catalog_ownership | `companies`, `brands` (trigram name indexes, merge columns), `company_ownership` (cycle-rejecting trigger, one current approved controlling parent per company), `brand_ownership` (one current approved owner per brand), `banners`; `+prov` block; views `brand_current_owner` and `company_ultimate_parent`. Public read, admin write (P2.4, D-034) |
| 20261028230610 | catalog_products | GTIN helpers `gtin_is_valid()`, `gtin_normalize()`, `gtin_is_restricted()`; `categories` (path slugs, parent-path trigger), `category_mappings` (`+review`), `labels` (10 fixed rows), `products` (GTIN-14 check, `(source_id, external_id)` key, trigram name index), `product_identifiers` (unique nulls not distinct on scheme, value, banner), `product_sources` (admin only); views `products_with_source_url` and `product_ownership_chain`. Public read, admin write (P2.5, D-035) |
| 20261028232852 | catalog_stores_prices | `stores` (OSM and banner keys), `store_listings` (generated `listing_key`, partial SKU / name keys, unmatched rows admin only), `price_observations` (price > 0 and ≤ 10,000), `price_points_weekly` (public where `n_receipts ≥ 2`), `price_points_monthly`, `reference_prices`, `price_sanity_bounds` (admin only); views `current_prices` (effective-price rule) and `price_observations_with_source_url` (P2.6, D-036) |
| 20261028234727 | catalog_ai_audit | `ai_calls` (purpose and status checks; mock and budget-blocked calls cost 0; `user_id` for receipt parses only) and `audit_log` (append-only, admins insert as themselves), both admin only; `ai_call_id` (indexed, `on delete set null`) added to `company_ownership`, `brand_ownership`, `category_mappings` (P2.7, D-037) |
| 20261028235724 | catalog_scoring_evidence | `rubrics` (published ones public), `documents` (visible only through a visible link), `company_scores` (one approved row per company and category, deferred "approved needs a citation" trigger, legacy rows pending-only), `score_citations` (follow their score), `document_entities`, `certifications`, `external_ratings`, `company_events`; view `published_company_scores`. Public read of approved rows, admin write (P2.8, D-038) |
| 20261029002156 | catalog_editorial | `product_features` (24-icon allow-list, key `(product_id, sort_order)`), `transparency_steps` (four fixed steps, one each per product, generated `step_number`), `stories` (slug key, Storage-path covers only, public once `published_at <= now()`). Features and steps are public when approved, admin write (P2.9, D-039) |
| 20261029194905 | catalog_entity_review | `+review` block (`review_status`, `reviewed_by`, `reviewed_at`, `decision_method`) on `companies`, `brands` and `products`; existing rows become `pending`. Public read now needs `review_status = 'approved'` plus the status filter; admins see all (P2.22, D-050, D-052) |
| 20261030132907 | catalog_phase3_additions | `review_queue.item_type` gains `company` and `brand`; `company_sources` (per-source company provenance, unique on company and source, admin only); `documents.summary` (Wikipedia only, ≤ 2,000 characters); `companies.wikipedia_document_id`, with the `documents` read policies extended so a Wikipedia page is public exactly when its company is (P3.2, D-053) |
| 20261111224629 | edge_sources | `edge_sources`: evidence for a `brand_ownership` or `company_ownership` edge from a source other than its creator, one row per (edge, source), exactly one edge per row, cascading with the edge, admin only. Checks in `tests/edge_sources.sql` (P4.10, D-095) |
| 20261111234232 | corporate_top_parent | `company_ultimate_parent` stops below an `individual` or `nonprofit` parent, and individuals get no row (`product_ownership_chain` follows). Five families and Hershey Trust Company get the right `kind`, locked, with one cited `audit_log` row each. Checks in `tests/ownership.sql` (P4.27, D-097) |
| 20261211211307 | admin_review_rpcs | Audited admin decision RPCs (`private` definers behind `public` invoker wrappers) and the read RPCs `admin_brand_review` / `admin_company_review`; `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE` on 32 catalog tables revoked from `anon` and `authenticated`. Checks in `tests/admin_review.sql` (P5.2, D-125) |
| 20261212005239 | drop_admin_write_policies | Drops the dead `*_insert_admin` / `*_update_admin` / `*_delete_admin` policies on 27 catalog tables and turns the `for all` admin policies on `edge_sources`, `company_sources`, `product_sources`, `match_candidates` and `review_queue` into `*_select_admin`. Every file in `tests/` passes (P5.16, D-125) |
| 20261212014811 | admin_review_queue | `admin_review_queue()`: the open review queue grouped by brand, company or product, filtered by type and name, paged. Admin only (P5.3, D-127) |
| 20261212025817 | admin_quality_stats | `admin_quality_stats(p_stale_days)`: the quality dashboard's numbers in one admin-only call (private definer, public invoker wrapper). Checks in `tests/admin_quality_stats.sql` (P5.5, D-129) |
| 20261212030025 | admin_quality_stats_price_age | Price age counts from `coalesce(last_confirmed_on, observed_on)` (P5.5) |
| 20261212033001 | admin_legacy_facts | `admin_review_legacy_fact` (approve or dismiss a legacy company score, certification or event), `admin_dismiss_legacy_scores`, read RPC `admin_company_facts`. Checks in `tests/admin_legacy_facts.sql` (P5.6, D-130) |
| 20261212145541 | admin_product_review | `admin_review_legacy_fact` also decides product features and transparency steps; `admin_product_review(id)` reads one product for the review screen. Checks in `tests/admin_product_review.sql` (P5.7, D-131) |
| 20261212150213 | admin_product_review_no_twin | Drops the same-GTIN list from `admin_product_review` (`products.gtin` is unique) |
| 20261212174610 | admin_catalog_edit | `admin_edit_company` / `admin_edit_brand` / `admin_edit_product` (one allow-listed field per call, static SQL, the field locked, one audit row with `source`/`method` `manual` and the citation; a company's country, Wikipedia title and Corporations Canada number need a citation, kept on its `manual` `company_sources` row) and `admin_unlock_field`. Checks in `tests/admin_edit.sql` (P5.11, D-135) |
| 20261212182953 | admin_brand_merge | `admin_brand_merge_preview(from, into)` and `admin_merge_brand(from, into, source_url, note)`, one private function: products, certifications and article links move to the survivor, the duplicate's names become locked aliases, its edges move or close as `superseded`, its candidates and queue rows are superseded and dismissed, `status = merged`; audited. Checks in `tests/admin_brand_merge.sql` (P5.12, D-136) |
| 20261213164858 | review_decisions_keep_owner | Close-as-wrong requeues an ownerless brand; merge compares the survivor's edge by status; accept/add-owner refuse an ended same-key edge; `admin_edit_company` null-to-null is a no-op; `admin_normalize_url` drops every tracking parameter. Checks in `tests/admin_owner_loss.sql` (P5B.4) |

## Edge functions

`supabase/functions/off-lookup` (P4B.6, D-121) is the on-scan Open Food Facts lookup. Its logic is
`pipeline/src/sources/off/api.ts`; the function imports it (and `@sarvis/core`) through
`supabase/functions/off-lookup/deno.json`, and the CLI uploads every file it reaches.

- **Deploy (dev only):** `npm run fn:deploy`. Needs the Supabase CLI signed in and linked to the dev
  project (`supabase link --project-ref <dev ref>`). `--no-verify-jwt` because the app sends a
  publishable key, not a JWT; the function is a public lookup capped by `off_lookup_claim` (per caller and overall, D-148).
- **Secret:** `PIPELINE_CONTACT_EMAIL` (sent in OFF's User-Agent), set once with
  `supabase secrets set PIPELINE_CONTACT_EMAIL=...`. `SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` are provided by the platform.
- **Redeploy** after changing `api.ts`, the OFF mapping, the product writer or `@sarvis/core`: the
  function runs the copy it was deployed with.
