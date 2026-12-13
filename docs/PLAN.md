# Sarvis rebuild plan

The single source of truth for what comes next. One task per session: `/next` starts one, and `/handoff` saves state if a session ends mid-task. Finished tasks keep a one-line entry under **Done** at the end of this file. Their full text, and the rules of the finished phases, are in `docs/PLAN_ARCHIVE.md`.

**Legacy reference:** `C:/Users/lukam/Coding Projects/MobileDev/Ethical-App` (D-001), called `LEGACY/` below.

**Ground rules for every task** (from `CLAUDE.md`): never edit the legacy folder or write to the legacy Supabase project; migrations go only to `supabase-dev`; RLS on every table; provenance on every fact; free tiers only; a `testID` on every interactive element; screenshots go to `.screenshots/`.

## How this file works

`/next`, `/auto-next` and the Claude Control Center dashboard all read this file, so keep to this format.

- **Order:** tasks run in the order they appear. Take the first `[ ]` task whose **Deps** are all done and that has no ⏸ line. A task ID that isn't open in this file is done (see **Done**).
- **A task** is a heading `### [ ] <ID> <title>` followed by the fields **Slice**, **Goal**, **Deps**, **In**, **Out**, **Files** and **Verification**. Optional fields: **Origin** (where the task came from), **Owner action** and **Timebox**.
- **Deps** holds task IDs only: `P4.2, P4.7`, a range such as `P4B.1 to P4B.4`, `none`, or `every Phase 4 task`. Every ID on that line counts as a dependency, so any explanation goes in **In**.
- **Markers:**
  - `[ ]` open, `[x]` done. A task is done only when its verification passed.
  - 🟡 in the title: one step needs the owner's answer or approval. The task can start, and it stops at that step.
  - A line starting with ⏸ in the body: the task is paused, waiting on the owner, and is skipped until the line is removed. Give the date, what's waiting, and what's left to do. Once the owner answers, record the answer (PROGRESS, and DECISIONS if it settles a choice), delete the ⏸ line, and the task becomes next.
  - `(skipped, D-xxx)` in the title: parked on purpose, and skipped.
- **Task IDs** never change, because commits, PROGRESS and DECISIONS refer to them. When a task runs is set by where it sits in this file, not by its ID (P1.18 to P1.20 run in Phase 4B). A new task takes the next free number in its phase, goes where it should run, and gets an **Origin** line (for example "found in P4.27").
- **Ticking a task:** change `[ ]` to `[x]`. Then move the task's full text to the end of its phase in `docs/PLAN_ARCHIVE.md` (drop the checkbox from the heading), and add `- [x] <ID> <title>` to its phase under **Done**. If you find a ticked `### [x]` task still in this file, archive it the same way.
- **Outline phases:** a phase marked "(outline)" has one task, `P<n>.0 Refine Phase <n>`, whose body is the outline. It depends on the previous phase's exit check (or its `.0` task while that phase is still an outline). Refining replaces the outline with tasks.
- **Models:** every task needs a model for the Control Center dashboard: `opus` for refinement (`Px.0`), core matching and linking design, calibration, exit checks, security and auth, and new architecture; `sonnet` for well-specified builds, UI screens, research and labelling; `haiku` for small mechanical runs. The dashboard keeps it, not this file (the full policy is in the project memory `task-model-policy`). A refinement that adds tasks sets each one's model, using `PATCH http://127.0.0.1:4317/api/tasks/<id>` with `{"model": "<name>"}`, and records that in PROGRESS.
- **Verification budget** (2026-12-12 review, D-143): a task's checks should cost minutes, not tens of minutes.
  - Locally: `typecheck`, `lint`, `test`, the SQL test files the task touched, and only the e2e specs it touched or could break (`npm run e2e -- <spec files>`; add `admin-gate.spec.ts` when an admin RPC is added). Screenshots as the task says.
  - The full e2e suite runs once per task, in the `Dev DB checks` workflow after the push. Nobody waits for it: a red run opens a `pipeline-failure` issue, and the next session fixes it before starting its task.
  - Run the full suite locally only for an exit check, or when the task changes auth, navigation, the e2e setup or a shared component.
  - When a refinement writes a task's **Verification**, it names the specs and SQL files to run. "`npm run e2e` passes" belongs only in exit checks.
- **Headings:** `##` is for phases and the closing sections, and `###` only for tasks and the phase lists under **Done**. Inside a phase, use bold text rather than more headings. The dashboard takes a task's phase from the `##` heading above it.

---

## Phase 4 — Normalization and matching

**Exit:**
- A labelled gold set (~200 product pairs, ~100 brand→company pairs) measures precision and recall on data the thresholds weren't tuned on.
- Auto-accept precision is ≥ 95%.
- Anything below the threshold stays hidden from users. Brands on 20+ products go to the review queue, and the long tail doesn't (D-077).
- Added by the review (D-080): the brand strings on 20+ products that were already matched are audited, ownership chains end at an organisation, banners and generic items exist, and the exit report says how much of a real basket the catalog covers.

Planned in P4.0 (D-077) and amended after the 2026-11-10 review (`docs/REVIEW.md`, D-080). The finished tasks are in `docs/PLAN_ARCHIVE.md`.

**Measured when the phase was planned** (dev project and the 2026-10-30 OFF dump; D-077 has what each number decided):
- 90,672 products, 11 with a `brand_id`, 0 with a category. 0 `store_listings`, 0 `match_candidates`.
- 19,375 OFF brand strings, 18,816 after normalizing. 1,851 already match a brand name or alias, covering 28,084 of 81,779 brand mentions. The 525 strings on 20+ products cover 41,814 mentions. 12,720 strings appear on one product.
- The top strings are grocers' own brands, and many are missing from `brands` (Compliments, Irresistibles) or split across spellings (PC, President's Choice, Presidents Choice, Le Choix du Président).
- 37,783 of 90,662 OFF rows have categories (6,970 distinct tags). 52,879 (58%) have none.
- 1,110 of the 2,516 bad-check-digit codes are 8 digits long, and 633 of those are valid **UPC-E** (number system 0; P4.1 corrected the 707 first measured, D-078).

**Milestones:**

| Milestone | What it covers | Tasks |
|---|---|---|
| M1 Product identity | UPC-E and EAN-8 rules, the writer fix that protects resolved columns, the OFF re-import of affected codes, the legacy takeover | P4.1, P4.2, P4.3, P4.4, P4.30, P4.31 (all done) |
| M2 Sizes | the size/unit parser and unit price, applied to OFF | P4.5, P4.6 (done) |
| M3 Derived jobs | a runner for work that reads our own tables instead of fetching | P4.7 (done) |
| M4 Taxonomy | the Sarvis taxonomy, OFF tag mappings, then categories from names for products with no tags | P4.8, P4.9, P4.32, P4.17 (done) |
| M5 Brands | brand keys, the private-label seed, brand rows from OFF strings, product → brand links | P4.11, P4.12, P4.13, P4.40 (done) |
| M6 Brand → company | evidence from several sources per edge, resolver candidates, the brand gold set, calibration | P4.10, P4.14, P4.15, P4.16, P4.42, P4.43 (done) |
| M7 Product matcher | candidate RPC plus scoring, the product gold set, calibration of the legacy tiers | P4.18, P4.19, P4.20, P4.21, P4.44 (all done) |
| M8 Price sanity | `price_sanity_bounds` from StatCan and observed prices, wired into validation | P4.22 (done) |
| M9 Coverage and data fixes (review) | the coverage probe, the audit of approved Wikidata matches, the lone-foreign-candidate rule, corporate top parents, Wikidata families, generic items, the banner seed | P4.24, P4.27, P4.29 (done); P4.34 to P4.39, P4.25, P4.26, P4.33, P4.28 (done) |
| M10 Operations pulled forward (review) | pipeline hardening, the scheduled OFF refresh and keep-alive, dev-database checks in CI, raw retention | P2.24, P6.1, P6.2, P6.3 (all done) |
| Exit criteria | the exit check (done; the owner accepted the gold-set gaps, D-115), then the fix it found | P4.23 (done), P4.47 (done) |

**Not in Phase 4:**
- Admin UI for the review queue and match decisions: Phase 5. Phase 4 writes the queue rows and `match_candidates`.
- Scheduling the derived jobs after OFF deltas: Phase 6. Phase 4 runs them from the CLI.
- Receipt parsing and the user confirmation step: Phase 8. The matcher ships as a function and an RPC, because no listings exist to match yet.
- Merging OFF near-duplicates into one product. The matcher can find them, but nothing merges them. Add a task if the gold set shows search needs it.
- AI classification or matching: the OpenRouter module arrives in Phase 7, and categories from names use free rules. If the rules leave too many products without a category, P4.17 raises it with the owner as a cost decision.
- Filling Corporations Canada numbers through aliases (D-077). The P5 DB editor is where an admin can set one.
- A new source for missing sizes (D-077).

**Feature slices** (each task touches exactly one): `core-gtin`, `core-units`, `pipeline-db`, `pipeline-jobs`, `source-off`, `schema`, `taxonomy`, `brand-resolver`, `gold-set`, `product-matcher`, `price-sanity`, `release-check`. Added by the review: `source-wikidata`, `pipeline-runs`, `ops`, `ci`.

**Rules for every task in this phase:**
- **Provenance:** a derived fact keeps the `source_id` it came from, with `method = derived` and the rule in `method_version` (`brand-resolver@1.0.0`). Match decisions record `match_method`, `match_method_version` and `reason` in `match_candidates`.
- **Idempotent:** a second run of any job inserts 0 rows and updates 0 rows.
- **Decisions don't get overwritten:** a job never changes a row an admin reviewed, a locked field, or a merged or rejected row (D-046, D-052).
- **Legacy stays hidden:** no job approves a legacy row, apart from the takeover in P4.4 (D-077).
- **Gold sets are real data.** Pairs are sampled from the catalog, not invented. Each label has an evidence URL or a stated reason. Thresholds are tuned on one half and precision is reported on the other, with a confidence interval, because a sample this size is noisy.
- **Bulk updates:** use batches small enough not to time out. Report dead tuples and table size afterwards, and vacuum if needed.
- **Verification (all tasks):** `npm run typecheck`, `lint` and `test` pass. Data tasks run on a sample first, then report row counts, 5 example records and validation failures in PROGRESS. Bulk-write tasks add the budget check: `pg_total_relation_size` for the tables written, `pg_database_size` and `raw` bucket bytes, compared with BUDGET §3 and §5, in PROGRESS and in a BUDGET "Actuals" line. Anything over its estimate by more than 20% becomes a PLAN task.

---

## Phase 4B — First user slice

**Exit:**
- On web and Android, anyone can search the real catalog, scan a barcode, and see a product's brand, owner and parent company with its sources, without an account.
- The owner has looked up 30 products they know, and every wrong or missing result is logged as a task or a correction.

**Why here:** it puts the catalog in front of a person before the admin portal, scheduling and AI phases, with no AI cost and no new tables. The four screens were in Phase 8; this moves them. Phase 8 keeps home, history, receipts, stories, profile and settings, and polishes these.

**Task IDs:** P1.18 to P1.20 keep their Phase 1 IDs but run here. They don't wait on Phase 4.

**Starts when:** the screens (P4B.1 on) start once brand links are applied (P4.16) and chains end at an organisation (P4.27). They don't wait for the matcher tasks (P4.18 to P4.21).

**Feature slices** (each task touches exactly one): `auth`, `navigation`, `search`, `product`, `scan`, `company`, `release-check`.

**Rules for every task in this phase:** the CLAUDE.md "Verifying your work" rules (web with Playwright, Android on the emulator, screenshots against `docs/baseline/`, 0 console errors, a `testID` on every interactive element). Attribution appears next to OFF data and images (ODbL, CC BY-SA) and Wikipedia text (D-013 D1). A company or product with no published score shows "Not yet rated", never a placeholder grade.


---

## Phase 5 — Admin portal: catalog tools

**Exit:** an admin can review matches and ownership, see the quality dashboard, and browse and edit every catalog entity with its provenance. Verified with Playwright screenshots. (Bulk CSV import left the exit when the owner deferred it, D-080.)

Planned in P5.0 (D-124).

**Measured when the phase was planned** (dev project, 2026-12-11):
- 613 open `review_queue` rows: 279 `brand` (brands on 20+ products with no owner, P4.16), 46 `match_candidate`, 14 `brand_ownership`, 6 `company_ownership`, and 268 `legacy_fact` (66 company scores, 49 brands, 49 brand owner edges, 30 product features, 20 certifications, 20 transparency steps, 11 companies, 10 products, 7 company events, 6 stories).
- 1,298 pending `brand_company` candidates in `match_candidates`.
- Pending rows: 69 brands, 31 companies, 86 brand owner edges, 105 parent edges, 20 certifications, 7 company events, 10 products.
- `audit_log` has 312 rows, all written by pipeline jobs with no `actor_id`. Admins can write the catalog tables directly through RLS (`is_admin()` policies), and nothing records who did.
- `/admin` is the P1.12 placeholder behind the role gate, in its own lazy chunk.

**Milestones:**

| Milestone | What it covers | Tasks |
|---|---|---|
| M1 Shell and write path | admin theme and navigation; decision RPCs that record the admin and the audit row | P5.1, P5.2 |
| M2 Review | the queue grouped by subject; one brand, one company, one product per screen | P5.3, P5.4, P5.6, P5.7 |
| M3 Quality | the quality dashboard | P5.5 |
| M4 Pipeline views | ingestion runs list and detail; the sources page | P5.8, P5.9 |
| M5 Catalog browser and editor | browse with provenance; edit with locks and `manual` provenance; brand merges; stores and prices; manual entry with a citation | P5.10 to P5.14 |
| Exit criteria | the exit check | P5.15 |

**Not in Phase 5:**
- Bulk CSV/JSON import and starting pipeline runs from the portal: deferred by the owner (D-080). Runs start from GitHub Actions.
- AI score review (Phase 7 builds it on the same queue and RPCs). Stories, receipt lab, submissions and QR codes from the legacy admin (Phase 8 decides them). The 6 legacy `stories` queue rows wait for Phase 8.
- User and role management. `npm run dev:test-user -- --role admin` stays the way to make an admin.
- Hiding a single bad price observation (no status column). If the price browser (P5.13) shows bad prices that pass the sanity bounds, add a task.
- Row-retention purges of resolved queue rows and candidates (Phase 6).

**Feature slices** (each task touches exactly one): `admin-shell`, `admin-api`, `review`, `quality`, `runs`, `sources`, `catalog-editor`, `manual-entry`, `release-check`.

**Rules for every task in this phase:**
- **Writes go through RPCs.** Every admin write is a `security definer` function that checks `is_admin()` first, sets `reviewed_by` / `decided_by` / `resolved_by` to `auth.uid()`, and writes an `audit_log` row with `actor_id`, the changed fields as `[old, new]` and a note. No service-role key in the client (D-005).
- **Decisions don't get overwritten, and the pipeline keeps its rules:** an admin edit locks the field (`locked_fields`); an edit records `method = manual`, `source = manual` and a citation URL where the field is a fact. `merged` and `rejected` rows stay frozen (D-046, D-052).
- **Tests never decide real rows.** e2e and SQL tests create their own rows under the `fixture` source and delete them afterwards. The dev project becomes production at launch (D-080), so a test that approves a real queue row is a data change.
- **Look:** the legacy admin layout and palette in THEME.md "Admin portal look", with the app's green `#173809` as the accent (owner, 2026-12-11, D-124). Compare with `docs/baseline/admin/`. Admin pages are web-only, stay in the lazy admin chunk, and are tested at 1280 × 800 (the e2e default is a phone).
- **Verification (all tasks):** `npm run typecheck`, `lint` and `test` pass; Playwright screenshots of every changed page with 0 console errors; a `testID` on every interactive element; `npm run e2e` passes, including `admin-gate.spec.ts` (a non-admin still sees "Not authorised" and gets no data from the new RPCs).

## Phase 5B — Fixes from the 2026-12-12 review

**Exit:** every task below is ticked, the `Dev DB checks` run on the last push is green, and no `pipeline-failure` issue is open.

**Why here:** a second full review (four independent code reviews plus a review of the build process, D-143) found no critical bug and nothing that leaks today, but it found bugs that start to bite as soon as the owner reviews the queue, the next Wikidata run happens, or a delta file passes its retention. They are fixed before Phase 6 schedules more runs. Two tasks (P5B.2, P5B.3) shorten every later session, so they run early.

**Order:** P5B.1 first: it must land before any legacy ownership edge is approved in the portal. Then the two process tasks, then admin, app and pipeline fixes.

**Feature slices** (each task touches exactly one): `visibility`, `ci`, `review`, `admin-api`, `company`, `search`, `scan`, `source-off`, `product-matcher`, `source-wikidata`, `pipeline-runs`, `pipeline-db`, `brand-resolver`, `core-units`.

**Rules for every task in this phase:**
- **Reproduce first.** Every finding came from reading code, some with a read-only query. Write the failing test (SQL, unit or e2e) before the fix, and say in PROGRESS if a finding turns out not to be real.
- The Phase 4 rules (provenance, idempotent, decisions don't get overwritten) and the Phase 5 rules (writes go through audited RPCs; tests never decide real rows) still apply.
- **Verification (all tasks):** the "Verification budget" in **How this file works**, plus what the task names.

### [ ] P5B.1 Hidden companies stay hidden in the ownership chain
- **Slice:** visibility.
- **Origin:** 2026-12-12 review, found by two reviewers independently. `get_product` and `search_products` run as their owner and join `brand_current_owner`, `company_ultimate_parent` and `companies` with only the edge's `review_status` checked, never the company's `review_status` or `status` (`20261209190000_get_product.sql:31-51`, `20261209170536_search_products_definer.sql`). `admin_review_edge` checks neither end (`20261211211307_admin_review_rpcs.sql:242-327`); `admin_add_brand_owner` and `admin_add_company_parent` accept a pending company (`:560-563`, `:680-683`); `admin_review_entity` rejects a company and leaves its approved edges (`:193-198`). Nothing leaks today (0 approved current edges point at an unapproved company), but 61 of the 86 pending brand edges name a pending company, 49 of them legacy.
- **Goal:** a company that RLS hides is never returned by a public RPC, whatever an admin approves.
- **Deps:** none.
- **In:**
  - `get_product` and `search_products` (or the two views) return a company only when it is approved and not rejected or merged-away, at every step of the chain. A chain stops at the last visible company.
  - A SQL check that every company slug `get_product` can return resolves in `get_company` (see P5B.7 for the `defunct` case; here the check may exclude `defunct`).
  - The review screens say what will happen: approving an edge whose company is still pending shows "the owner stays hidden until the company is approved" with a link to it; rejecting a company lists how many brands lose their visible owner (`BrandReviewPage.tsx:163-165`, `CompanyReviewPage.tsx:167, 353-356`, where the copy now says "Users will not see this company" although the chain still showed it).
  - `admin_review_edge` refuses an edge whose brand or company is merged or rejected, as accept and add already do. Report the 3 approved current edges on merged brands found on dev and close them through the RPCs or list them for the owner.
- **Out:** the `defunct` dead links (P5B.7). Policies on `product_identifiers`, `price_observations` and `store_listings` (P5B.6).
- **Files:** a new migration, `supabase/tests/search.sql`, `supabase/tests/admin_review.sql`, `app/src/components/admin/review/**`, `e2e/admin-review-brand.spec.ts`, `e2e/admin-review-company.spec.ts`.
- **Verification:** SQL tests on fixture rows: approve an edge to a pending company, then `get_product` and `search_products` as `anon` return no company; reject an approved company that owns a brand, same result; approve the company, it appears. The two e2e specs and `admin-gate`. `get_advisors` shows nothing new.

### [ ] P5B.2 E2E runs against the exported web build
- **Slice:** ci.
- **Origin:** 2026-12-12 review. Measured that day: the full e2e takes 10.6 min locally (app 4.0 + admin 6.6) and 7 min on GitHub, for 90 tests, and it grew from 3 min in a month. Every test opens a fresh browser context and downloads Metro's 7.1 MB unminified dev bundle; a signed-out page load takes 3 to 12 s; every admin test signs in through the form. `expo export -p web` took 23 s and its entry bundle is 2.6 MB.
- **Goal:** `npm run e2e` takes under 4 minutes locally, and a new test adds about a second, not 13.
- **Deps:** none.
- **In:**
  - `scripts/e2e.mjs` exports the web app once, and Playwright's `webServer` serves the export on its own port (not 8081, so a running Metro is left alone). Dynamic routes must resolve (`/product/[id]`, `/company/[slug]`, `/admin/review/[kind]/[id]`). In the review, `expo serve` on a copy of the export answered 404 for every path: find out why, or use a small static server with a route fallback. An environment switch keeps the Metro mode for debugging one spec.
  - Global setup saves a second storage state for the admin user. Admin specs start from it; one spec keeps the sign-in through the form.
  - Specs that need dev-only behaviour (`/dev/gallery`, the P1.16 dev warning, the dev error boundary): decide per spec whether the export includes the route behind an env flag or a small `dev` project keeps running on Metro.
  - With fast page loads, measure again how many workers each project can use. D-137 set the admin project to 1 because of the database; P5.20 cut the heavy reads since.
  - `dev-db-checks.yml` uses the same path, and caches the Playwright browser.
- **Out:** moving the e2e off the dev database (P5B.3 prepares it, P6.0 plans it). New coverage.
- **Files:** `scripts/e2e.mjs`, `playwright.config.ts`, `e2e/global-setup.ts`, `e2e/users.ts`, `e2e/admin-*.spec.ts`, `.github/workflows/dev-db-checks.yml`, `docs/COMMANDS.md`, `CLAUDE.md`.
- **Verification:** `npm run e2e` passes twice in a row locally, both projects (this task changes the e2e setup, so the full suite runs locally), with the times before and after in PROGRESS; the `Dev DB checks` run on the push is green, with its Playwright step time; the export holds no service-role key (search it).

### [ ] P5B.3 The migrations rebuild the schema from zero, and the SQL tests run in CI
- **Slice:** ci.
- **Origin:** 2026-12-12 review. The 66 migrations have only been applied one at a time to dev: some through the MCP, some with `supabase db query --linked` and then recorded by hand (P5.20), and the types file was edited by hand at least once (P5.19). Nothing has ever replayed them on an empty database, so nobody knows that the files rebuild dev's schema, and the free plan has no backups: the files are the only way back. The 21 files in `supabase/tests/` are pasted in by hand, when a task remembers to.
- **Goal:** every push proves that the migration files build the schema, that the SQL tests pass on it, and that the types file matches.
- **Deps:** none.
- **In:**
  - A local stack: `supabase start` and `supabase db reset` (Docker 29.5 and CLI 2.106 are installed here; GitHub's runners have Docker). Fix what fails on replay (a missing extension, ordering, an object made by hand on dev). Correct a migration file only when dev already has the result; otherwise add a migration. List every fix.
  - Drift: compare the replayed schema with dev (`supabase db diff --linked`, or a schema dump of `public`, `private` and the storage policies). Each difference is fixed by a migration or listed in PROGRESS with the reason it stays.
  - `npm run test:sql` runs every `supabase/tests/*.sql` on the local stack and fails if any row has `ok = false`. Checks that need dev's data volume (the "under 2 s" timings) are marked and skipped there.
  - Types: `supabase gen types --local` must equal `packages/core/src/db/database.types.ts`.
  - A job in `ci.yml` (it needs no secrets): start the stack, reset, run the SQL tests, compare the types.
- **Out:** moving the Playwright e2e and the pipeline checks to the local stack, and seeding catalog data into it (P6.0 plans both from this task's result).
- **Files:** `supabase/config.toml`, `supabase/migrations/**`, `supabase/tests/**`, `scripts/test-sql.mjs`, `package.json`, `.github/workflows/ci.yml`, `supabase/README.md`, `docs/COMMANDS.md`.
- **Verification:** the new job is green on the push. PROGRESS lists the replay failures and their fixes, the drift list, how many SQL files and checks pass locally, and the job's duration. Any change that would alter dev's schema is applied to dev with the MCP and recorded as usual.

### [ ] P5B.4 Review decisions that lose a brand's owner
- **Slice:** admin-api.
- **Origin:** 2026-12-12 review of the Phase 5 RPCs (line numbers in `20261211211307_admin_review_rpcs.sql` unless named).
- **Goal:** no review action leaves a brand without an owner and out of the queue, or reports a success that changed nothing.
- **Deps:** P5B.1.
- **In:**
  - **Close as wrong** (`admin_close_edge`, 758-836) rejects the only owner edge and resolves its queue rows but opens no "no owner" row, though `admin_reject_candidate` does (481-495). `apply-brand-links` queues a brand once and `brand-candidates` never re-proposes a decided row, so the brand never comes back. Open the row.
  - **Merge** (`20261212182953_admin_brand_merge.sql:139-143`): "the survivor already has this edge" ignores review status, so the duplicate's approved owner is superseded when the survivor holds a pending or rejected edge with the same key. The survivor then has no approved owner and every moved product loses its chain. Compare by status; the preview warns.
  - **Accept a candidate / add an owner** (389-393, 413-414; 565-569, 585-598) look the edge up by key without `valid_to`. With an ended approved edge for the pair (4 on dev), nothing is written, the candidates are settled, the "no owner" row is resolved and the toast says accepted. Write a new current edge, or refuse with a message.
  - `admin_edit_company`: clearing a field that is already null writes a `[null, null]` audit row and returns `changed: true` (`20261212174610_admin_catalog_edit.sql:189-200`, jsonb null against SQL NULL). The store RPC does it right.
  - `admin_normalize_url` keeps every second consecutive tracking parameter (`20261212220000_admin_manual_entry.sql:24-27`): `?utm_source=a&utm_medium=b&id=3` becomes `?utm_medium=b&id=3`, so one page can become two documents. Report whether any stored document is affected.
- **Out:** screen changes (P5B.5).
- **Files:** a new migration, `supabase/tests/admin_review.sql`, `admin_brand_merge.sql`, `admin_edit.sql`, `admin_manual_entry.sql`.
- **Verification:** a new SQL check per item, failing before the migration and passing after; every `admin_*.sql` file passes; `e2e/admin-review-brand.spec.ts` and `admin-merge.spec.ts`.

### [ ] P5B.5 Review screens: certifications, ended ownership and one meaning of "owner"
- **Slice:** review.
- **Origin:** 2026-12-12 review of the admin client.
- **Goal:** every open queue row can be decided from the screen it opens, and the screens agree on what an owner is.
- **Deps:** P5B.4.
- **In:**
  - 14 open queue rows for certifications on products open a product review page that neither lists nor decides them (`20261212232425_admin_reads_cold_start.sql:189-204`, `20261212150213_admin_product_review_no_twin.sql:32-60`, `ProductReviewPage.tsx`). `admin_brand_review` has the same gap for brand certifications. Show them with cite-and-approve and dismiss, as the entries panel does.
  - No screen passes `validTo` to `admin_close_edge`, so a brand that was sold can only be "closed as wrong", which blocks that brand and company pair from `brand-candidates` for good. Add "Ownership ended" with a date and a citation.
  - "Owner" is counted three ways: `BrandReviewPage.tsx:153` counts any relation (a `licensee` edge would disable "Add an owner"); `owned_brands` and the Brands "has owner" filter count licensees, and the filter counts superseded edges (`lib/admin/catalog.ts:151-153`); `get_product` counts `owner` and `private_label_of`. Use `get_product`'s meaning everywhere.
  - "No owner findable" shows for any `brands` queue row; on the 49 legacy brands it dismisses the legacy-review row instead (`lib/admin/brandReviewLogic.ts:85-88`).
  - Queue load errors always read "Could not load the queue." because the thrown `AdminError` is a plain object (`QueuePage.tsx:117`).
  - `fetchGeographies` reads the first 1,000 of 25,960 rows with no order (`lib/admin/stores.ts:397-401`); the two it needs are in that slice by luck.
  - The company detail product count includes brands on rejected or ended edges and every product status (`lib/admin/catalog.ts:415-455`), so it disagrees with the review screen.
- **Out:** company merges, undoing a merge, a global search.
- **Files:** `app/src/components/admin/review/**`, `app/src/lib/admin/**`, a migration for the two read RPCs, `supabase/tests/admin_product_review.sql`, `e2e/admin-review-product.spec.ts`, `e2e/admin-review-brand.spec.ts`.
- **Verification:** screenshots at 1280 × 800 with 0 console errors; e2e decides a fixture certification from the product review page and ends a fixture ownership with a date; the unit tests for the logic files; `admin-gate`.

### [ ] P5B.6 Grants and policies: close what is open by default
- **Slice:** visibility.
- **Origin:** 2026-12-12 database security review, checked against the live grants on dev. All low or latent; nothing is exploitable for hidden catalog rows today.
- **Goal:** what `anon` and a signed-in user can reach is what a migration says, not what a default left open.
- **Deps:** P5B.3.
- **In:**
  - `anon` reads the whole `sources` table (`sources_select_all using (true)`), so the 16 sources marked `avoid` are listed with access method, terms URL and rate limits, around the `source_attributions` view. Limit it to what the app's attribution needs.
  - Admins still write some tables directly: `authenticated` has INSERT on `audit_log` and full write on `sources`, `ingestion_runs`, `ingestion_run_events`, `raw_objects`, `validation_failures`, `ai_calls` and `price_sanity_bounds`. Revoke them; every RPC writes the audit row through `private.admin_audit`. Check first which the admin client uses.
  - `delete_own_account` has no role check, and `audit_log.actor_id` and every `reviewed_by` are `on delete set null`, so an admin can erase their name from their own decisions. Refuse for admins.
  - `product_identifiers_select_all` and `price_observations_select_all` use `true`, and `store_listings_select_anon` uses `product_id is not null`: a hidden product's codes, listings and prices would be readable. Tie them to the product's visibility before store data arrives.
  - Default privileges in `public` still grant ALL on new tables and EXECUTE on new functions to `anon` and `authenticated`: `alter default privileges ... revoke`, so a migration that forgets its revoke fails closed.
  - `record_listing_match` is granted to `authenticated` but can't work for them (invoker, no INSERT on `match_candidates`): drop the grant.
- **Out:** the matcher's grants (P5B.11). Per-caller limits (P5B.10).
- **Files:** a new migration, `supabase/tests/pipeline_bookkeeping.sql`, `stores_prices.sql`, `products.sql`, `ai_audit.sql`, `supabase/README.md`.
- **Verification:** a SQL check per item as `anon`, a user and an admin; `npm run test:sql` (P5B.3) passes; `get_advisors`; the pipeline e2e and `check:writers` still pass (the service role is untouched); `e2e/admin-runs.spec.ts`, `admin-sources.spec.ts` and `account-deletion.spec.ts`.

### [ ] P5B.7 Owners that no longer exist
- **Slice:** company.
- **Origin:** 2026-12-12 review, confirmed on dev by two reviewers. `get_product` returns `defunct` companies in the chain; `get_company` serves only `active` and `merged` (`20261210150000_get_company.sql:37`); `OwnershipChain.tsx:50` links every step. Example: a Heinz product says "Owned by H. J. Heinz Company", and the link opens "Company not found". 45 approved owner edges and 5 parent edges point at `defunct` companies; 429 visible products are affected (Canada Dry 80, Heinz 197). `search_companies` can't find them either.
- **Goal:** no ownership link is dead, and a brand's chain ends at a company that exists today.
- **Deps:** P5B.1.
- **Decided in the review (D-143):** both halves. The page exists for a `defunct` company, labelled "No longer operating", with its successor or parent when the catalog knows one. And a `defunct` current owner is a data error to fix, not a state to keep: Heinz belongs to Kraft Heinz.
- **In:**
  - `get_company` and `search_companies` serve `defunct` companies with the label; the company page shows it.
  - A derived check, run after Wikidata imports: every approved current owner or parent edge that ends at a `defunct` company gets one review-queue row ("owner no longer exists"), with the successor as a candidate where an approved parent or `merged_into` gives one. The 50 edges on dev are queued, not changed.
  - `brand-fix` `activateBrand` doesn't lock `status`, so the next Wikidata run sets the brand `defunct` again (`brand-fix.ts:535-554`, `wikidata/map.ts:653`): lock it.
  - The SQL check from P5B.1 loses its `defunct` exclusion: every slug `get_product` returns resolves in `get_company`.
- **Out:** deciding the 50 edges (the owner, in the portal).
- **Files:** a new migration, `supabase/tests/search.sql`, `app/src/app/company/**`, `app/src/components/company/**`, `pipeline/src/jobs/**`, `e2e/company.spec.ts`.
- **Verification:** `get_company('h-j-heinz-company')` as `anon` returns the row; web and Android screenshots of that page with the label; the queue gained the rows (count in PROGRESS) and a second run adds 0; `e2e/company.spec.ts` and `product.spec.ts`.

### [ ] P5B.8 Scan and search: small fixes
- **Slice:** search.
- **Origin:** 2026-12-12 review of the user app. Each item is a few lines.
- **Goal:** the scan and search screens never show a stale or wrong state.
- **Deps:** none.
- **In:**
  - A scan lookup isn't cancelled when the tab loses focus (`(tabs)/scan.tsx:41-63`): a slow lookup that finishes after the user moved to Search pushes the product page over it, and two lookups can overlap. A generation counter checked after each await.
  - Search hides errors and loading once rows are on screen (`useCatalogSearch.ts:71-94`, `search.tsx:124-149`): the old rows stay with no spinner, error or retry, and "Show more" and the OFF attribution line disappear.
  - "Try again" after a camera-scan error retries the text field, not the scanned code (`scan.tsx:85`).
  - The not-found message strips a real leading zero and shows a UPC-E in its expanded form (`scan.tsx:94`): show what the user typed or scanned.
  - Any URL with `error=` is treated as a failed auth link (`lib/auth/redirect.ts:34-35`, `_layout.tsx:94-97`): require `error_code` or `error_description`.
  - `lib/errors.ts:35` shows a Postgres statement timeout as "You appear to be offline", and doesn't match a real network failure of the edge call ("Failed to send a request to the Edge Function").
  - The Companies scope stops at 20 results with no "Show more".
- **Out:** the Android camera (P5B.9). A caching layer (Phase 8).
- **Files:** `app/src/app/(tabs)/scan.tsx`, `app/src/app/(tabs)/search.tsx`, `app/src/lib/catalog/**`, `app/src/lib/auth/redirect.ts`, `app/src/lib/errors.ts`, `e2e/search.spec.ts`, `e2e/scan.spec.ts`, `e2e/auth.spec.ts`.
- **Verification:** a unit test for the redirect and error mapping; e2e: results on screen, the next request fails, the error and a retry show; a typed code with a leading zero is echoed whole; web screenshots with 0 console errors, and the scan and search screens once on Android.

### [ ] P5B.9 Android scanner: one scan, one lookup
- **Slice:** scan.
- **Origin:** 2026-12-12 review, from the code and the expo-camera source; not yet seen on a device. No test touches the native camera path.
- **Goal:** on Android a barcode in view is looked up once, and the camera runs only on the Scan tab.
- **Deps:** P5B.8.
- **In:**
  - The handler re-arms while the barcode is still in view (`scan.tsx:49-66, 148-149`, `CameraScanner.native.tsx:36`): after not-found, busy or an error the lookup repeats about once a second (an RPC and an edge call each time, against the shared OFF cap), and pressing Back from a product reopens it at once. Remember the last code with a cool-down or a "Scan again" tap, and keep the handler prop stable (each toggle rebinds the camera).
  - `CameraView` is always mounted and tab screens stay mounted, so the camera probably stays open on other tabs (`CameraScanner.native.tsx:31-38`). Render it only while the tab has focus. Confirm on the emulator first (the camera indicator).
  - Permission: after "don't ask again" there is no way to Settings, and granting it there still shows "Camera access is off" until restart (`CameraScanner.native.tsx:14-28`).
  - Unconfirmed, check it: reopening from recents after the process died may deliver the old auth link again through `getInitialURL` (`AuthProvider.tsx:91-94`).
- **Out:** a development build (Phase 8 input).
- **Files:** `app/src/app/(tabs)/scan.tsx`, `app/src/components/scan/**`, `app/src/lib/catalog/scan.ts`.
- **Verification:** on the emulator with the mobile MCP: a barcode held in view gives one lookup (count the `find_product_by_gtin` calls in the dev logs), Back from the product stays on Scan, the camera indicator goes off on another tab, and the permission paths. Screenshots. Unit tests for the cool-down logic.

### [ ] P5B.10 OFF lookup: the UPC-E form and a limit per caller
- **Slice:** source-off.
- **Origin:** 2026-12-12 review. (1) Confirmed against OFF: a scanned UPC-E such as 05505908 is expanded to 00055000000598 and OFF is asked for 0055000000598, which is a 404; OFF holds the product as 05505908 (`pipeline/src/sources/off/api.ts:62-65`, `app/src/lib/catalog/scan.ts:65`). The user sees "Open Food Facts doesn't have it either" and the miss is cached for 7 days. Dev holds 999 OFF rows keyed by an 8-digit UPC-E. (2) The 10-a-minute cap is global (`20261210170000_off_lookups.sql:67-70`) and the function needs no key, so one caller can keep every real user on "busy", send 14,400 requests a day to OFF under our contact email, and turn every code OFF has into an auto-approved product.
- **Goal:** a UPC-E scan finds what OFF has, and one caller can't use up the lookup for everyone.
- **Deps:** none.
- **In:**
  - Ask OFF for the compressed form as well when the code has one (a second call, counted against the cap), store under the same normalized GTIN, and clear the cached misses that could have been hits.
  - A budget per caller under the global cap: per signed-in user and per client address for guests (hashed, kept only as long as the window), plus a daily ceiling. Decide where it lives (the edge function reading a forwarded address, or the database) and record it in DECISIONS with what an attacker can still do.
  - `api.test.ts` gets UPC-E cases; `check:off-lookup` checks the code form sent.
- **Out:** requiring sign-in to scan (guests keep it, D-080). Retention of `off_lookups` (P6.0 input).
- **Files:** `pipeline/src/sources/off/api.ts`, `supabase/functions/off-lookup/**`, a new migration, `pipeline/src/sources/off/*.test.ts`, `docs/COMMANDS.md`.
- **Verification:** unit tests; `npm run check:off-lookup --workspace @sarvis/pipeline`; after `npm run fn:deploy`, one real lookup of a UPC-E code OFF holds only in 8-digit form (one or two requests to OFF, said in PROGRESS); an eleventh call from one caller is refused while a second caller still gets through (SQL or a mocked function test).

### [ ] P5B.11 Matcher: fast enough for a receipt, and closed to anonymous callers
- **Slice:** product-matcher.
- **Origin:** 2026-12-12 database security review, measured as `anon` on dev: `match_product_candidates` takes 1.36 s for one line, and 4 lines hit `anon`'s 3 s statement timeout; it accepts 100 lines. `max_per_channel` has no upper bound and `min_similarity` goes straight into `set_config`, so 0 would compare against all 97k products. It is granted to `anon` (`20261208153311_product_matcher.sql:209-211`; latest body in `20261208154811`). A receipt is 20 to 40 lines, so Phase 8 can't use it as it is.
- **Goal:** a 30-line receipt matches inside one call's time limit, and the function can't be used to stall the database.
- **Deps:** P5B.3.
- **In:**
  - `explain (analyze, buffers)` per channel, as in P5.20: find what a line costs (the trigram scan, RLS filters on an invoker function, the generic channel). Fix with indexes, a definer body that spells out visibility as `search_products` does (D-117), or a set-based query over all lines.
  - Clamp `max_per_channel`, `min_similarity` and the line count. Remove the `anon` grant unless a screen needs it; say which caller Phase 8 will use.
  - Re-run `eval product_catalog` and `eval receipt_lines`: scores and ranks must not change.
- **Out:** changing the scoring or the thresholds. Growing the gold sets (P8.0).
- **Files:** a new migration, `supabase/tests/matching_review.sql`, `pipeline/src/eval/**` only if the call shape changes, `docs/COMMANDS.md`.
- **Verification:** timings before and after for 1, 10 and 30 lines as a signed-in user, with buffer counts, in PROGRESS; both `eval` outputs identical to before; a SQL check that `anon` is refused or clamped; the budget line for any new index (BUDGET §3).

### [ ] P5B.12 Wikidata: duplicate brands, dropped holds and owners that came back
- **Slice:** source-wikidata.
- **Origin:** 2026-12-12 pipeline review. None has hit dev yet; the next full Wikidata run is the first exercise, so this lands before P6.0 schedules one.
- **Goal:** a Wikidata run attaches owners to the brands products use, holds what it is unsure of, and doesn't undo an admin's rejection.
- **Deps:** none.
- **In:**
  - `reuseOffBrands` gives the record the OFF brand's slug, then `assignEntitySlugs` sees an unstored QID with a taken slug and renames it `freybe-2` (`pipeline/src/db/writers/ownership.ts:105-136, 276`). A second auto-approved brand gets the owner edge and the products stay on the ownerless OFF brand: P4.40 is undone. Reproduced with the two real functions; no test composes them.
  - The lone-foreign-candidate hold (P4.26) never reaches the owner edges of brand-class matches: `wikidata/map.ts:762` builds children without `item.hold`, and `recordsOf` (693-699) holds only on `child.hold`. "IGA" → the lone Australian item → the Metcash edge comes out auto-approved. The tests hand-build `ChildSpec.hold`. Check every edge approved since wikidata 1.5.0 for this shape and queue what it finds.
  - An ownership end date of "unknown value" reads as no end, so a former owner is approved as current (`wikidata/sparql.ts:232-234`, `map.ts:558`). Confirm what WDQS returns for it first.
  - An edge an admin rejected comes back as a new auto-approved row when Wikidata adds a start date or changes the relation, because the key includes both (`writers/ownership.ts:447-449, 531-533`). A rejection covers the brand and company pair.
- **Out:** scheduling Wikidata (P6.0).
- **Files:** `pipeline/src/db/writers/ownership.ts`, `pipeline/src/sources/wikidata/**`, their tests, `docs/DECISIONS.md`.
- **Verification:** a failing test for each item first; `npm run pipeline -- run wikidata --sample 100 --dry-run` then a real sample: 0 new `-2` slugs, held edges counted, a re-run writes nothing; the one-off check's row count and 5 examples in PROGRESS.

### [ ] P5B.13 Runs that skip work or never go green
- **Slice:** pipeline-runs.
- **Origin:** 2026-12-12 pipeline review.
- **Goal:** one bad record or one failed request costs that record, not the rest of the run or every run after it.
- **Deps:** none.
- **In:**
  - A failed fetch on a chained step drops every later step: `runs/driver.ts:316-321` continues, and `next` is only returned on success (`sources/wikidata/index.ts:224-228`, `sources/sec-edgar/index.ts:222-224`). SEC: one company's CIK 404 skips every company after it by slug, on every run. Wikidata: one failed 50-label query drops the remaining strings.
  - If `event()` or the final `updateRun` throws in the catch path, the run stays `running` and holds the lock until the 6-hour sweep (`driver.ts:500-533`, `jobs/runner.ts:175-195`).
  - One record that is rejected every day makes every OFF run `completed_with_errors`: a failure issue daily, deltas fetched again, and after 13 days `auto` picks a full run every day (`runs/store.ts:183-196` counts only `completed`). Decide what counts as a clean enough run and say it in DECISIONS.
  - Wikipedia: the last extract flush is skipped if any check step failed (`sources/wikipedia/index.ts:177-179`).
  - Workflows: the `dev-db` concurrency group keeps one pending run, so two pushes while the daily OFF run waits cancel it with no issue (`pipeline-off.yml:43-45`, `dev-db-checks.yml`). GitHub added larger queues in May 2026; read the current docs before changing it. A job that hits `timeout-minutes` probably ends `cancelled`, so the `if: failure()` issue step doesn't run: confirm and cover it.
  - The `check:*` scripts exit 0 when the key is missing locally: exit non-zero, as CI already guards.
- **Out:** new schedules (P6.0).
- **Files:** `pipeline/src/runs/**`, `pipeline/src/jobs/runner.ts`, `pipeline/src/sources/wikidata/index.ts`, `sec-edgar/index.ts`, `wikipedia/index.ts`, `.github/workflows/*.yml`, their tests.
- **Verification:** unit tests with a failing step in the middle of a chain (the later steps run); the pipeline e2e; `gh workflow run pipeline-off.yml -f force_failure=true` still opens the issue; a dry SEC sample with a made-up bad CIK in the middle.

### [ ] P5B.14 Products that vanish or lose their category
- **Slice:** pipeline-db.
- **Origin:** 2026-12-12 pipeline review. The second item has a date: delta raw files pass their 30-day retention from about 2027-01-07.
- **Goal:** a full OFF run and the tag job never take away something that is still true.
- **Deps:** none.
- **In:**
  - `categorize-tags` skips a delta part whose raw file was deleted (warning only, `jobs/categorize-tags.ts:498-510`), falls back to the older tags of the full extract and rewrites or clears rule-1 categories (116-135). Retention is `raw/retention.ts:80`. Fix it at the root: keep what the job needs (the tags, stored per product or in a small table within budget), or keep deltas newer than the newest full run. D-093 knew about the skip, not this effect. Also page the read of completed delta runs (488-496).
  - A full OFF run discontinues a live product for good when its first-stored code leaves OFF but a second code with the same GTIN stays: `seen` holds the second code, the row's `external_id` is the first, and `product_sources` isn't consulted (`db/writers/products.ts:195-238`). 41 active OFF products on dev have a same-source secondary. Count a row as seen through its same-source secondaries.
  - A manual `--mode full` after that day's delta can discontinue products the delta added after the dump's snapshot (`products.ts:195`). Don't deactivate rows first seen after the dump's date.
- **Out:** changing retention periods for other sources.
- **Files:** `pipeline/src/jobs/categorize-tags.ts`, `pipeline/src/db/writers/products.ts`, `pipeline/src/raw/retention.ts`, a migration if tags are stored, their tests, `docs/catalog/BUDGET.md`.
- **Verification:** unit tests for each case; `npm run pipeline -- job categorize-tags --dry-run` with one delta part marked deleted in a fixture changes 0 categories; `check:off-delta`; the budget line if a table or column is added; a re-run of the job updates 0.

### [ ] P5B.15 Seed jobs and rejections respect what an admin decided
- **Slice:** brand-resolver.
- **Origin:** 2026-12-12 pipeline review. Phase 5 gave admins edits and rejections; the seed jobs and `link-brands` were written before that.
- **Goal:** re-running a job never undoes an admin's edit, and a rejected row doesn't come back under a new slug.
- **Deps:** P5B.4.
- **Decided in the review (D-143):** a rejected brand means "this string is not a brand". It stays the answer for its key: products with that string get no brand, and no replacement brand is made. A rejected legacy product releases its GTIN, so OFF's record takes over as in P4.4.
- **In:**
  - `brand-seed` and `brand-fix` re-runs write their list values over later admin edits with a direct update and no lock check, and `closeEdge` rejects an edge an admin approved (`jobs/brand-seed.ts:166-192, 645-655`; `brand-fix.ts:104-118, 330, 485-497, 556-599`). Every list change causes a re-run. Honour `locked_fields` and `decision_method = admin`; report the disagreement instead of writing.
  - An admin reject sets only `review_status`; the writers freeze on `status`. So `link-brands` treats a rejected OFF brand as unusable, creates `slug-2`, auto-approves it and relinks the products (`jobs/link-brands.ts:201-203, 304, 512-516`); and a rejected legacy product keeps its GTIN, so OFF's record is filed under `product_sources` and the scan lookup answers "hidden" (`db/writers/products.ts:301-314, 461-470`). Apply the decision above.
  - `brand-candidates` never revives same-version superseded rows and leaves their queue rows open (`jobs/brand-candidates.ts:136-153`, `apply-brand-links.ts:211-218`).
  - The seed jobs approve a pending same-slug company of any source (`brand-seed.ts:264-283`, `banner-seed.ts:214-235`): only their own rows.
  - `brand-fix --sample` can stop between the closes and the adds: make the pair one step.
- **Out:** new seed entries.
- **Files:** `pipeline/src/jobs/brand-seed.ts`, `brand-fix.ts`, `link-brands.ts`, `brand-candidates.ts`, `banner-seed.ts`, `pipeline/src/db/writers/products.ts`, their tests, `docs/DECISIONS.md`.
- **Verification:** on fixture rows: edit a seeded brand in the portal RPC, re-run `brand-seed`, the edit stays and the job reports it; reject a fixture OFF brand, run `link-brands`, 0 new brands; each job's second run reads 0; the pipeline e2e.

### [ ] P5B.16 Size parser: wrong sizes marked `ok`
- **Slice:** core-units.
- **Origin:** 2026-12-12 pipeline review, each run through `parseSize` (`packages/core/src/units.ts:286-307, 359-361, 576-595, 842-844, 889-890`): "NET WT.16 OZ" → 4.536 g; "Net Wt.340g" → 0.34 g; "1½ kg" → 2000 g, pack 11; "1-1/2 lb" → 226.8 g; "0,1250 kg" → 1,250,000 g; "1.500 g" → 1.5 g; "355 ml (12 oz) x 12" → 355 ml; "6 cans 355 ml" → 355 ml in total; "100% juice, 1 L" → pack count 100. Almost no active row on dev has these shapes (2 container counts), so this is for receipts and store data, where they are common.
- **Goal:** the parser is right or says it doesn't know; it never returns `ok` with a wrong size.
- **Deps:** none.
- **Decided in the review (D-143):** a container count is a pack: "6 cans 355 ml" is 6 × 355 ml, the same as "6 x 355 ml".
- **In:**
  - Fix each shape above with a test vector; where a string is ambiguous ("1.500 g", "4,5"), return a not-`ok` status.
  - `parsePrice("4,5")` returns 45 (no callers yet): decimal comma.
  - A unit price that rounds to 0 at 5 decimals skips the sanity check (`units.ts:889-890`, `validation/batch.ts:206-207`): $0.01 for 4000 ml passes. `observed_on` has no range check.
  - `slugify` turns œ, ø and ß into "-" and ™ into "tm": transliterate, and report how many stored slugs would differ (don't change stored slugs here).
- **Out:** redesigning the observed price bounds (P8.0 input).
- **Files:** `packages/core/src/units.ts`, `packages/core/src/validation/**`, `packages/core/src/slug*.ts`, their tests and vectors.
- **Verification:** the new vectors pass; `npm run check:units --workspace @sarvis/pipeline` before and after: the share `ok` and every string whose result changed, in PROGRESS; `npm run pipeline -- job fixture --dry-run`.

---

## Phase 6 — Scheduling and operations (outline)

**Exit:** scheduled runs work on GitHub Actions for a full week with no manual steps. Failures open an issue, and budget alarms work.

**Pulled ahead of the refinement (2026-12-12 review, D-143):** P6.4 runs before P6.0, because it protects work that is about to start (the owner's review decisions).

### [ ] P6.4 🟡 Back up what the sources can't rebuild
- **Slice:** ops.
- **Origin:** 2026-12-12 review. This is the "Backups" input of P6.0, done first: Phase 5 made admin decisions possible, 547 queue rows wait for them, and the free plan keeps no backups.
- **Goal:** a weekly export of everything a re-import can't bring back, and a restore that has been run once.
- **Deps:** P5B.3.
- **In:**
  - List what can't be rebuilt: rows with `decision_method = admin` and their review fields, `locked_fields`, every `manual`-source row (companies, brands, edges, certifications, external ratings, events, documents), decided `match_candidates`, resolved `review_queue` rows, `audit_log`, `profiles`. The seed lists are in git already.
  - `npm run pipeline -- export backup`: gzipped NDJSON per table to a private bucket, `backups/<UTC date>/`, keeping the latest 8. A weekly job in `pipeline-off.yml` with the failure issue.
  - A restore command that loads an export into the local stack (P5B.3) and compares counts.
  - 🟡 **Owner step:** a bucket in the same project disappears with the project. Options for a second copy, each free: the owner downloads the latest export monthly; the job also pushes it to a private GitHub repository; nothing (accept the risk). Recommend one and ask.
- **Out:** user data beyond `profiles` (none exists yet; Phase 8 adds receipts and decides). Paid backups.
- **Files:** `pipeline/src/export/**`, `pipeline/src/cli.ts`, a migration for the bucket, `.github/workflows/pipeline-off.yml`, `docs/COMMANDS.md`, `docs/catalog/BUDGET.md`.
- **Verification:** one export on dev with rows per table in PROGRESS; the restore into the local stack gives the same counts; the bucket's bytes against BUDGET §5; `anon` and a signed-in user can't list or read the bucket (SQL).

### [ ] P6.0 Refine Phase 6 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Models:** give every task you create a model (`opus`, `sonnet` or `haiku`) under the rule in **How this file works**, set it on the dashboard with the PATCH call there, and list the models in PROGRESS. This refinement task is `opus`.
- **Deps:** P5.15, P5B.3.
- **Already done early (review, D-080):** P6.1 (scheduled OFF refresh and keep-alive), P6.2 (dev-database checks in CI) and P6.3 (raw-retention cleanup) ran inside Phase 4 and are under **Done**. P2.24 added the run lock and database retries. P6.4 (backups) was added by the 2026-12-12 review and runs first. P6.0 numbers its tasks from P6.5.
- **Inputs from the review (D-080):**
  - **Production:** the dev project becomes production at launch (owner decision). Plan the cut-over: remove test users and fixture rows, rotate keys, rename the env variables, and give the pipeline an explicit target that can't be set by accident. The dev-only checks (`check:*`, the e2e users) need somewhere to run afterwards.
  - **Backups:** P6.4 builds the weekly export and the restore. Left for this phase: a restore drill in the exit check, and the decision on user data once Phase 8 defines it.
  - **Schedules for the other sources,** each with the P6.1 concurrency group.
- **Inputs from the 2026-12-12 review (D-143):**
  - **Derived jobs after an OFF delta.** Phase 4 left this to Phase 6 and the outline never listed it. A product that a delta adds gets no brand, owner or category until `link-brands`, `categorize-tags`, `categorize-names`, `brand-candidates`, `apply-brand-links` and `price-bounds` run. Chain them after the daily OFF run, in dependency order, each idempotent, and report what a normal day costs in minutes.
  - **Where the tests run after the cut-over (decided):** on a local Supabase stack, in CI and on this machine (P5B.3 proves the migrations and the SQL tests there). Production is never a test target. Plan the move of the Playwright e2e, the pipeline e2e and `check:writers`, with a small seeded catalog, before the cut-over removes the test users. Read-only checks (`check:gtin`, `check:taxonomy`, the `eval` commands) may keep reading production.
  - **The schedule can switch itself off.** GitHub disables scheduled workflows in a public repository after 60 days with no repository activity, and then nothing stops Supabase pausing the project a week later. Check the current rule, then decide: a keep-alive that doesn't depend on Actions, or an alert the owner sees.
  - **`off_lookups` grows with every lookup and has no retention** (up to 14,400 rows a day at the cap). Add it to the row-retention purges.
  - **Sessions no longer watch `Dev DB checks`** (PLAN "Verification budget"): a red run opens a `pipeline-failure` issue. Keep that true for every workflow this phase adds.
- **Milestones:**
  - Cron workflows per source with `workflow_dispatch`, concurrency groups, and `actions/cache` for the HTTP cache. (OFF done in P6.1, `Pipeline OFF`.)
  - Supabase keep-alive. (Done: the daily `Pipeline OFF` run, P6.1.)
  - Freshness policy: per-source refresh intervals and stale-price thresholds. OFF (P3.7): a daily `--mode delta` run plus a periodic `--mode full`. A gap of more than 14 days between delta runs loses files, so it should trigger a full run. A robots.txt 5xx fails a run (D-059), so the next scheduled run is the retry. (OFF done in P6.1: `--mode auto`.)
  - Raw-retention cleanup job (retention per DATA_MODEL §5, using `retentionFor()` and `deleteRawFile()` from P2.14; the per-subject limit for Wikipedia and EDGAR needs a subject derived from `request_url`, D-044). (Done in P6.3, weekly.) Still open: the row-retention purges (events, validation failures, candidates, queue).
  - A budget monitor (DB size, storage size, OpenRouter spend, egress) that warns at the thresholds in BUDGET §6, including the 330 MB trigger for the reserve lever 1 (D-070). Pick one unit for the thresholds: BUDGET is decimal MB, `pg_size_pretty` is 2^20 bytes (§2, found in P3.19a).
  - Budget purges adopted in P3.13c (D-070): store-level `price_points_monthly` rows older than 6 months roll up to the banner; `company_scores` versions beyond the latest 2 (with their `score_citations`); `documents` that no entity, score or company links to.
  - Failure notification by opening a GitHub issue. (Done for `Pipeline OFF` in P6.1.)

## Phase 7 — AI enrichment: scores and articles (outline)

**Exit:** a batch of 10 companies is scored with citations and confidence. All scores land in the review queue, approved scores show in the app, and cost per company is logged.

### [ ] P7.0 Refine Phase 7 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Models:** give every task you create a model (`opus`, `sonnet` or `haiku`) under the rule in **How this file works**, set it on the dashboard with the PATCH call there, and list the models in PROGRESS. This refinement task is `opus`.
- **Deps:** P6.0.
- **Inputs from the review (D-080, review H-4):**
  - **Evidence first.** Before any prompt is written, research evidence sources for each of the five rubric categories, with terms checked as in SOURCES.md. Include Canadian public registers (for example the federal supply-chain reports and the lobbying registry). A score built on a Wikipedia summary alone isn't publishable.
  - **Score in order of products covered, with a target.** On 2026-11-10, 10 top parent companies covered 50% of products with a known owner, and 69 covered 80%. The first target is those 69.
  - **Decide which company a score attaches to.** Recommended: the top corporate parent (P4.27), inherited by its subsidiaries and brands unless one has its own score.
  - **Review one company per screen:** five categories with their citations side by side.
  - **Trust and legal:** a public method page, the date and sources on every rating, wording that separates cited fact from Sarvis's rating, and a contact route for a company to dispute one.
  - **Article links:** decide whether a link from an allow-listed publisher may appear without review when it carries no good or bad tag. One reviewer can't read every article.
  - **AI category classification (owner-approved, D-080):** a one-off job over products that P4.17 left without a category. Hard cap US$5. Measured on P4.17's gold sample (`docs/catalog/gold/category.csv`), and applied only if precision is at least 95%. After P4.17, 50,428 active products (52.7%) have no category. It gets its own `category_rule` code.
  - If receipts are built before scoring, the module spike moves to the start of that work.
- **Inputs from the 2026-12-12 review (D-143):**
  - **Measure the scorer like the matchers.** The plan has gold sets for every matcher and none for scores. Before any score is published: the owner rates about 10 companies by hand from the same evidence; the job scores each company twice; report agreement with the owner and between the two runs per category. A rubric category the model can't score the same way twice isn't published.
  - **Fetched text is data, not instructions.** Evidence pages and articles are written by third parties, including the companies being scored. The prompt passes them as quoted material, the output is schema-checked, and every citation must point at a stored document that contains the quoted passage (checked in code, not by the model).
  - **Where scores appear first:** the Phase 4B company and product pages. The exit line needs them there, so one Phase 7 task adds the rating block to those two pages; Phase 8 polishes it.
  - **A score has a date and goes stale.** Decide when a company is scored again (new evidence, or an age limit) and what users see meanwhile.
- **Milestones:**
  - The single OpenRouter module (D-009): configurable model, zod-validated output, a token and cost log, a mock mode, a spend guard. **First task:** a spike proving the same module runs in a Deno edge function and in the Node pipeline.
  - 🟡 Rubric v1 (`docs/catalog/RUBRIC.md`): 5 categories × Good/Mixed/Poor, 0–100 and letter grade (D-004), evidence requirements, confidence levels. The owner approves the rubric before scoring runs.
  - Company scoring job → review queue (model, rubric version, sources, confidence).
  - Article collection: GDELT (weekly, because the API searches a rolling 3-month window) and RSS (the provisional list from SOURCES.md S24, with each feed's terms checked before it's added, D-013 D4), plus Wikipedia. Relevance and good/bad tagging → review queue.
  - Budget (D-070): at most 30 `document_entities` per company or brand, keeping the most relevant, and only the latest 2 score versions are kept (the Phase 6 purge enforces both).
  - Review queue UI in the admin portal.
  - 🟡 Auto-publish rule (D-006: none until the owner decides).

## Phase 8 — User app screens (outline)

**Exit:** every baseline screen is rebuilt, matches `docs/baseline/` on web and Android, and reads the new catalog. The e2e suite covers the main flows.

### [ ] P8.0 Refine Phase 8 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Models:** give every task you create a model (`opus`, `sonnet` or `haiku`) under the rule in **How this file works**, set it on the dashboard with the PATCH call there, and list the models in PROGRESS. This refinement task is `opus`.
- **Deps:** P7.0.
- **Moved to Phase 4B (review, D-080):** search, the product page, barcode scan, the company page and guest access. Phase 8 adds prices, scores, articles and history to them, so the Search, Product detail, Company detail and Barcode scan milestones below extend the Phase 4B screens.
- **Inputs from the review (D-080, review M-12, M-13, H-7):**
  - **Receipt design questions to settle first:** how a receipt gets its store and banner (read from the header, picked by the user, or both); what a user can do with an unmatched line; whether one user's confirmed match becomes a listing other receipts match against, and how a wrong confirmation is kept from spreading; generic items shown as "fresh item, no brand" (P4.28).
  - **Receipt edge function:** it checks the caller's own JWT (the legacy function accepted any holder of the public key), enforces a per-user daily limit, and logs the cost of every scan against the cap.
  - **Receipt prices are shared per banner and month, not per store and week** (D-080, amending D-014). The user always sees their own prices. The floor of 2 receipts and the consent wording are still approved here.
  - **Sign-up email:** Supabase's built-in email only reaches team addresses. Pick a mail provider with a free tier (owner decision) before real users can register.
  - **A `client_errors` table** fed by the error boundary, so crashes are visible with no new service.
  - **A data export** for the user's own history and receipts (PIPEDA access).
- **Inputs from the 2026-12-12 review (D-143):**
  - **A build that isn't Expo Go, early.** Everything on Android has run in Expo Go, where the `sarvis://` scheme, the camera plugin's permission text, the PKCE challenge and the app icon don't behave as in a release build. Make the first task of this phase a development build installed on the emulator (a local Gradle build or EAS's free tier; flag any cost), with sign-in, a password-reset link and a barcode scan walked through on it. Check there that the admin pages are not in the native bundle (the `(admin)` route files are not `.web.tsx`; only the web chunks were checked, D-027).
  - **A receipt is 20 to 40 lines.** P5B.11 makes the matcher fast enough; set the budget for matching a whole receipt before the receipt function is designed (the edge function's time limit and the 8 s statement timeout both apply).
  - **Receipt images are personal data.** Decide where an image lives, for how long, and who can read it before the first upload (the risk register says downscale, and delete after parsing unless the user opts in). A private bucket with owner-only policies and a SQL test, like `raw`.
  - **One pattern for reads.** Every screen fetches with its own hook over bare `supabase-js` calls. Before home, history and receipts add many more reads, pick one pattern for caching, refetching and offline (the "Offline cache" milestone below), not one per screen.
  - **Price bounds before receipt prices are checked against them.** Observed bounds count readings, not products, are as tight at an aisle as at a leaf, and prices they reject never widen them (`pipeline/src/jobs/price-bounds.ts:39-131`). One observed bound exists today. Redesign and recalibrate when receipt prices start to arrive.
  - **App tests.** The app has no hook or component tests and nothing covers the native camera or the native auth-link path (P5B.9 found bugs there by reading). Decide what each new screen must have: at least unit tests for its data hook.
- **Gold sets (P4.23, D-115):** the owner closed Phase 4 with the product gold sets under target. Before any listing or receipt match is accepted without the user, grow `product_catalog.csv` to about 200 pairs and `receipt_lines.csv` to about 100 lines (from the owner's receipts), then re-run `eval product_catalog` and `eval receipt_lines`.
- **Milestones:** one task per screen or flow.
  - Home.
  - Search: catalog-wide, by product, brand or company.
  - Product detail: ownership chain, rating, prices by store. Attribution next to OFF data and images (ODbL, CC BY-SA) and Open Prices prices (D-013 D1; moved here from Phase 3 in P3.0).
  - Company detail: scores with citations, articles, the Wikipedia summary with its CC BY-SA link (P3.14).
  - Barcode scan. Scanners report UPC-E as 8 digits, so the lookup goes through `normalizeGtin` (P4.1).
  - Receipt scan: rebuilt `process-receipt` on the shared AI module and the P4 matcher, with user confirmation of matches.
  - History and spending tracking: by month, store and company.
  - Stories/articles.
  - Story covers: a public Storage bucket for `stories.cover_image_path`, plus a licence check for each cover. Legacy Unsplash URLs aren't carried over (P2.9, D-039). Check the storage budget first.
  - Profile, settings, about, help, privacy. Offline cache.
  - Receipt prices feed the shared price catalog, and consenting users' prices may be contributed to Open Prices (D-013). 🟡 The owner approves the consent and privacy wording, and the k-anonymity rule for `price_points_weekly` (placeholder: ≥ 2 receipts; DATA_MODEL §9).
  - Receipt scan is the main source of store prices (D-013 D7), so build it early in this phase.
  - Before the first rollup row is written: `price_points_weekly` and `price_points_monthly` drop their surrogate `id` and use their unique natural keys as the primary key (D-070, ≈ 2.3 MB).
  - 🟡 Product grades: derive them from the owner company's published score (default; DATA_MODEL §9), or keep product-level scores.
  - 🟡 Community submissions (legacy F9): keep them as review-queue items, or drop them.

## Phase 9 — Ethical alternatives (outline)

**Exit (changed by D-080, which amends D-011):** for a test set of receipts, each matched product with a rated owner gets alternatives of the same kind from a better-rated company. A price is shown wherever one is known, with its source and date, and an alternative that costs more is flagged. "At this store" is a filter that appears only for stores with data. Evaluated on a labelled set.

### [ ] P9.0 Refine Phase 9 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Models:** give every task you create a model (`opus`, `sonnet` or `haiku`) under the rule in **How this file works**, set it on the dashboard with the PATCH call there, and list the models in PROGRESS. This refinement task is `opus`.
- **Deps:** P8.0.
- **Inputs from the review (D-080, review C-1):**
  - **Start with a gate.** Refresh the P4.23 coverage numbers: products with a leaf category and a rated owner, and store × product pairs with a price. Build UI only for what the data supports, and report the numbers to the owner first.
  - **The default is "same kind of product, better-rated company".** Same-store and same-or-lower price were the original default (D-011), and the catalog can't support them: 521 prices in Canada and 64 in Ontario on 2026-11-10, with every retailer source avoided (D-013).
- **Milestones:**
  - Define "similar": same taxonomy leaf and a size band compared by unit price.
  - Define "more ethical": a minimum score gap, and only published scores.
  - Same-store filter (the default until D-080). Where the store has no data, show the same chain, then other chains, clearly labelled (D-011).
  - **Size gap:** 79% of OFF products have no size (D-077), so unit-price comparison reaches only part of the catalog. P4.23 reports how many products have both a leaf category and a size. Decide here how to treat a candidate with no size.
  - **Audit note:** with no retailer sources (D-013), "available at this store" is known only from receipts and Open Prices, so expect thin same-store coverage at first. Label the source of each alternative's price ("seen on a receipt at …", with its date).
  - Precomputed alternatives table refreshed by the pipeline.
  - UI on the product, receipt-results and history screens.

## Phase 10 — Release hardening (outline)

### [ ] P10.0 Refine Phase 10 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Models:** give every task you create a model (`opus`, `sonnet` or `haiku`) under the rule in **How this file works**, set it on the dashboard with the PATCH call there, and list the models in PROGRESS. This refinement task is `opus`.
- **Deps:** P9.0.
- **Inputs from the review (D-080, review H-7, M-13):**
  - **Capacity:** the free database passes its warning line at about 110 to 125 active users (BUDGET §8). The owner has accepted a paid tier of about US$25 a month at that point. Flag it again before switching, as CLAUDE.md requires.
  - **Play Store:** check the current requirements before choosing it, including the fee, the closed-test rule for new personal developer accounts, and a web page where a user can ask for deletion.
  - **Privacy policy:** names OpenRouter as a processor of receipt images, and covers consent, access and deletion.
  - **Encrypted session storage on Android** (D-025 stores it in plain AsyncStorage).
  - **`npm audit`** rechecked after the next Expo SDK upgrade.
- **Inputs from the 2026-12-12 review (D-143):**
  - **Admin accounts need a second factor.** One email and password can rewrite the catalog through the admin RPCs, and leaked-password protection is off on the free plan. Supabase's TOTP is free: require `aal2` in `is_admin()` (or in `private.admin_actor()`), and plan how the e2e admin signs in.
  - **Released apps call RPCs by name and shape.** Once an Android build is in users' hands, changing an RPC's arguments or result breaks it. Decide the rule: additive changes only, a version suffix for a breaking one, and a minimum-version check that tells an old app to update.
  - **Anonymous callers and abuse.** Every public RPC and the `off-lookup` function are open to anyone with the public key. Re-check per-caller limits, argument clamps and statement timeouts for each one (P5B.6, P5B.10 and P5B.11 fix what the review found), and decide whether sign-up needs a CAPTCHA.
  - **A restore drill:** rebuild a project from the migration files (P5B.3) plus the latest backup (P6.4), and time it.
  - **iOS is not in any phase.** The owner develops on Windows with Android only. Say so on the store page and the website, or ask the owner whether an EAS cloud build for iOS (and Apple's US$99 a year) belongs in this phase.
- **Inputs from P1.18 (D-028):**
  - **Reset links last about 5 minutes.** With PKCE, Supabase measures the reset flow's expiry from the request (a 21-minute-old code was refused, `flow_state_expired`). Once a real mail provider exists (H-7), time a real email end to end, and check whether the hosted project lets the flow-state expiry be raised.
  - **Android sends a `plain` PKCE challenge** (Expo Go has no WebCrypto). It still stops a link being redeemed on another device. Check the release build; if it's still `plain`, a SHA-256 polyfill (`expo-crypto`) would make it `s256`.
- **Milestones:**
  - 🟡 Web hosting choice (free: EAS Hosting, Cloudflare Pages or Netlify).
  - 🟡 Android distribution (an EAS free build or a local Gradle APK; the Play Store costs $25, so flag it).
  - Privacy policy and data deletion. Open data attributions (OFF/Open Prices ODbL, Wikipedia CC BY-SA, GDELT, StatCan) on the About screen.
  - 🟡 A paid Supabase tier once the DB nears the 400 MB alarm (≈ 200–250 active users within a year, BUDGET §8), or archiving user history to Storage.
  - Accessibility pass, performance pass, full e2e run, security advisors clean (`get_advisors`).

---

## Parked

Tasks set aside on purpose. They're skipped until the owner brings one back.

### [ ] P1.14 Optional: additional sign-in providers (skipped, D-015)
- **Slice:** auth.
- **Goal:** add Google (and/or guest) sign-in only if the owner wants it. Legacy shipped email only (SPEC F1).
- **Deps:** P1.10.
- ✅ **Decided (D-015):** none for now. Email only. Skip this task in Phase 1 and revisit if the owner asks. (Google would need an OAuth client from the owner. Apple is out on Android and web.)
- **In:** the chosen providers' buttons on `/auth`, OAuth redirect handling on web and Android, and the provider enabled in the dev project.
- **Out:** Apple; account linking UI.
- **Files:** `app/src/lib/auth/**`, `app/src/app/auth.tsx`, `e2e/auth.spec.ts`.
- **Verification:** sign in with each chosen provider on web (Playwright, a manual login by the owner where needed) and Android (mobile MCP). The `profiles` row is created.

---

## Free-tier risk register

Keep these in view in every phase. The numbers are in `docs/catalog/BUDGET.md`.

| Limit | Risk | Mitigation |
|---|---|---|
| Supabase DB 500 MB | Open Food Facts has hundreds of thousands of products; price history grows without bound. | Import only the Canadian subset and only the columns we use. Write a price row only when the price changes, and roll up history older than 90 days to monthly. Budget: catalog ≤ 350 MB, alarm at 400 MB. The quality dashboard shows DB size. |
| Supabase Storage 1 GB | Raw scraper responses and receipt images. | Gzip all raw data. Keep the last 3 runs per source and 30 days at most. Never store bulk dumps (OFF, Wikidata) in Supabase: process them on the Actions runner and keep only the filtered extract's hash and URL. Downscale receipt images and delete them after parsing unless the user opts in. Budget ≤ 700 MB, alarm at 800 MB. |
| Supabase pauses after 7 idle days | Breaks the app and the jobs. | The daily `Pipeline OFF` run (P6.1) counts as activity. |
| GitHub Actions (public repo, D-003) | Minutes are unlimited, but the code and logs are public. | Secrets go only in Actions secrets. Logs never print row data that contains user information. Scraped data is never committed. |
| OpenRouter hard spend cap | Batch scoring could drain it. | Cheap default model, per-run token budget, a cost log per call, and a dry-run/mock mode. |
| Edge Functions | 150 s wall clock; free invocation quota. | Edge functions do only user-facing request/response work (receipt parse, lookup). Batch work runs in Actions. |

---

## Done

One line per finished task, by the phase of its ID. The full text is in `docs/PLAN_ARCHIVE.md`.

### Phase 0 — Legacy audit and research

- [x] P0.1 Dump the legacy schema
- [x] P0.2 Export legacy content as seed JSON
- [x] P0.3 Write SPEC.md, part 1: the user app
- [x] P0.4 Write SPEC.md, part 2: backend, AI and admin
- [x] P0.5 Write THEME.md
- [x] P0.6 Capture baseline screenshots: user app on web
- [x] P0.7 Capture baseline screenshots: user app on Android
- [x] P0.8 Capture baseline screenshots: admin portal
- [x] P0.9 Write a frank review of the legacy catalog and scraper
- [x] P0.10 Research and compare catalog sources → SOURCES.md
- [x] P0.11 Design the catalog data model and free-tier budget
- [x] P0.12 Refine Phase 1 into session-sized tasks

### Phase 1 — Foundation

- [x] P1.0 Refine Phase 1
- [x] P1.1 Scaffold the npm workspace and root tooling
- [x] P1.2 Create the Expo app (SDK 54, Expo Router, strict TS)
- [x] P1.3 Add the Playwright web e2e harness
- [x] P1.4 Set up the GitHub repo and CI workflow
- [x] P1.5 Supabase base schema: profiles, roles, `is_admin()`, RLS and type generation
- [x] P1.6 Theme tokens from THEME.md
- [x] P1.7 Rating primitives and the component gallery route
- [x] P1.8 Interaction and state primitives
- [x] P1.9 App shell: tabs, stack routes and headers as placeholders
- [x] P1.10 Email sign-up, sign-in, sign-out and AuthGate
- [x] P1.11 Account deletion RPC and the Settings action
- [x] P1.12 Web-only `/admin` route group gated by role
- [x] P1.13 Phase 1 exit check
- [x] P1.15 Password reset: handle the recovery link
- [x] P1.16 Signed-out deep link to a guarded route shows a dev warning
- [x] P1.17 Owner: allow the `sarvis://` auth redirect in the dev project

### Phase 2 — Catalog core: schema and ingestion framework

- [x] P2.0 Refine Phase 2
- [x] P2.1 Schema: pipeline bookkeeping, shared SQL helpers, `raw` bucket
- [x] P2.2 Seed `sources` from SOURCES.md
- [x] P2.3 Schema: matching and review
- [x] P2.4 Schema: ownership (companies, brands, ownership edges, banners)
- [x] P2.5 Schema: products
- [x] P2.6 Schema: stores and prices
- [x] P2.7 Schema: AI and audit
- [x] P2.8 Schema: scoring and evidence
- [x] P2.9 Schema: editorial
- [x] P2.10 Core: record schemas, slugs and GTIN
- [x] P2.11 Core: validation library and safeguards
- [x] P2.12 Pipeline runtime: env, logger, errors, retry, shutdown, DB client
- [x] P2.13 Pipeline: polite HTTP client
- [x] P2.14 Pipeline: raw store
- [x] P2.15 Pipeline: source interface and run driver
- [x] P2.16 Pipeline: idempotent upsert helpers
- [x] P2.17 Pipeline: CLI, fixture source and run-twice e2e test
- [x] P2.18 Legacy re-import
- [x] P2.19 Phase 2 exit check
- [x] P2.20 Make `@sarvis/core` loadable by Node strip-types
- [x] P2.21 Make the HTTP rate-limit test immune to timing jitter
- [x] P2.22 Hide unreviewed companies, brands and products from users
- [x] P2.23 Host limiter: stamp the turn at the send, not when `acquire` returns
- [x] P2.24 Pipeline hardening before anything is scheduled

### Phase 3 — Catalog sources

- [x] P3.0 Refine Phase 3
- [x] P3.1 Pipeline: contact email for sources that ask for one
- [x] P3.2 Schema: Phase 3 additions
- [x] P3.3 Pipeline: streaming dump downloads
- [x] P3.4 Writers: reference prices, documents and company enrichment
- [x] P3.5 OFF (a): Canadian sample
- [x] P3.6 OFF (b): full Canadian import
- [x] P3.7 OFF: daily deltas
- [x] P3.8 Publish the ODbL extract
- [x] P3.9 Open Prices (a): Canadian sample
- [x] P3.10 Open Prices (b): all Canadian prices
- [x] P3.10a Budget: store and price row widths
- [x] P3.11 StatCan reference prices
- [x] P3.11a Budget: `reference_prices` row width
- [x] P3.12 Wikidata (a): ownership sample
- [x] P3.12a Wikidata: tighten the match and clear stale sample rows
- [x] P3.12b Wikidata: brand-class tier precision
- [x] P3.12c Wikidata: non-grocery retailers in the brand-class and US tiers
- [x] P3.13 Wikidata (b): ownership scale-up
- [x] P3.13a Budget: ownership row widths
- [x] P3.13b Budget: re-project §3 index bytes for the other +prov tables
- [x] P3.13c Budget: pick the levers that bring the estimate back under the alarm
- [x] P3.14 Wikipedia (a): company summary sample
- [x] P3.15 Wikipedia (b): all companies with a page
- [x] P3.15a Budget: Wikipedia `documents` width and `company_sources`
- [x] P3.15b Wikipedia: clean pronunciation leftovers from summaries
- [x] P3.16 SEC EDGAR (a): Exhibit 21 sample
- [x] P3.17 SEC EDGAR (b): all companies with a CIK
- [x] P3.18 Corporations Canada: identity check (low priority)
- [x] P3.19 Phase 3 exit check
- [x] P3.19a Budget: run-bookkeeping row widths

### Phase 4 — Normalization and matching

- [x] P4.0 Refine Phase 4
- [x] P4.1 GTIN: UPC-E expansion and restricted EAN-8
- [x] P4.2 Product writer keeps resolved columns
- [x] P4.3 OFF: re-import UPC-E and bad-check-digit codes
- [x] P4.4 Legacy products that hold an OFF GTIN: OFF takes over
- [x] P4.5 Size and unit parser
- [x] P4.6 OFF: apply the size parser
- [x] P4.7 Pipeline: derived-job runner
- [x] P4.8 Taxonomy and OFF tag mappings
- [x] P4.9 Categories from OFF tags
- [x] P4.10 Edges keep evidence from several sources
- [x] P4.11 Brand keys
- [x] P4.12 Private-label and high-impact brand seed
- [x] P4.24 Coverage probe: is what the owner buys in the catalog?
- [x] P4.27 Ownership chains stop at an organisation
- [x] P4.29 Banner seed and store links
- [x] P4.30 OFF deltas apply the bad-code duplicate rule
- [x] P4.31 OFF delta twin lookup ignores accents
- [x] P4.32 Supplements beat cooking-helper tags
- [x] P4.34 Brand audit: list the 190 strings
- [x] P4.35 Brand audit: the 11 flagged brands
- [x] P4.36 Brand audit: rows 12 to 70
- [x] P4.37 Brand audit: rows 71 to 130
- [x] P4.38 Brand audit: rows 131 to 190 (and rows 1 to 11)
- [x] P4.39 Brand audit: rows 191 to 255
- [x] P4.25 Apply the approved brand corrections
- [x] P4.26 Wikidata: hold a lone foreign candidate
- [x] P4.33 Wikidata: a family is an individual
- [x] P4.13 Brand rows and product links
- [x] P4.40 Wikidata re-runs reuse the OFF brands
- [x] P4.14 Brand → company candidates
- [x] P4.15 Gold-set harness and the brand gold set
- [x] P4.16 Calibrate and apply brand links
- [x] P4.41 Audit the long-tail Wikidata matches that products now show
- [x] P4.42 Approved owners that are the brand itself
- [x] P4.43 Same-name owners that are a different business
- [x] P4.44 Drop the unused products name index
- [x] P4.45 Fix the stale legacy takeover test
- [x] P4.46 Fix the OFF delta replay for an active bad-code row
- [x] P4.28 Generic items for products with no barcode
- [x] P4.17 Categories from product names
- [x] P4.18 Product matcher
- [x] P4.19 Product gold set: catalog pairs
- [x] P4.20 Product gold set: receipt lines
- [x] P4.21 Calibrate the product matcher
- [x] P4.22 Price sanity bounds
- [x] P4.23 Phase 4 exit check
- [x] P4.47 Indomie's owner is its distributor

### Phase 4B — First user slice

- [x] P1.18 Auth hardening before user data exists
- [x] P1.19 Small app fixes from the review
- [x] P1.20 Guest access to the catalog screens
- [x] P4B.1 Search
- [x] P4B.2 Product page
- [x] P4B.3 Barcode scan
- [x] P4B.4 Company page
- [x] P4B.5 Owner walkthrough and exit check
- [x] P4B.6 OFF API lookup on a scan miss
- [x] P4B.7 Brand links and categories for looked-up products
- [x] P4B.8 Fix the e2e tests the catalog pages broke

### Phase 5 — Admin portal: catalog tools

- [x] P5.0 Refine Phase 5
- [x] P5.1 Admin shell: theme, layout and navigation
- [x] P5.2 Review decisions: RPCs and audit
- [x] P5.3 Review queue
- [x] P5.4 Review one brand
- [x] P5.5 Quality dashboard
- [x] P5.6 Review one company, with its legacy facts
- [x] P5.7 Review one product, with its legacy facts
- [x] P5.8 Ingestion runs list and detail
- [x] P5.9 Sources page
- [x] P5.10 Catalog browser with provenance
- [x] P5.11 Catalog editor: field edits with locks and manual provenance
- [x] P5.12 Merge two brands
- [x] P5.13 Stores and prices
- [x] P5.14 Manual entry: certifications, external ratings and company events
- [x] P5.15 Phase 5 exit check
- [x] P5.16 Drop the dead admin write policies and re-run every SQL test
- [x] P5.17 Fix the CI typecheck of the admin shell
- [x] P5.18 Steady the admin e2e under parallel load
- [x] P5.19 Manual entry page: replace the placeholder
- [x] P5.20 Cold-start speed of the review queue and quality RPCs; a full e2e run that passes
- [x] P5.21 Admin look polish from the exit check

### Phase 6 — Scheduling and operations

- [x] P6.1 Scheduled keep-alive and OFF refresh
- [x] P6.2 CI runs the dev-database checks
- [x] P6.3 Raw-retention cleanup
