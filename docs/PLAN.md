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

### [ ] P5.1 Admin shell: theme, layout and navigation
- **Slice:** admin-shell.
- **Goal:** `/admin` has the legacy admin's layout with a sidebar to every Phase 5 page, and shared table, badge and form pieces the later pages reuse.
- **Deps:** P5.0.
- **In:**
  - Admin theme tokens from THEME.md "Admin portal look" as their own module, with the accent `#173809` and strong, soft and border shades derived from it. Check text and badge contrast (WCAG AA) and record the shades in D-124.
  - Layout: the 232 px sidebar with sections (Overview: Quality; Review: Queue; Catalog: Companies, Brands, Products, Stores and prices, Manual entry; Pipeline: Runs, Sources), the signed-in admin and a link back to the app. Each page a placeholder until its task, loaded lazily under the existing gate.
  - Shared web-only pieces in `app/src/components/admin/`: data table with paging and sorting, filter bar, badge, status pill, banner, modal, toast, empty and error states, and a key/value panel (the later provenance panel).
- **Out:** any page's data.
- **Files:** `app/src/app/(admin)/**`, `app/src/components/admin/**`, `app/src/theme/admin.ts`, `e2e/admin-gate.spec.ts`, `e2e/admin-shell.spec.ts`, `docs/DECISIONS.md`.
- **Verification:** screenshots of the shell next to `docs/baseline/admin/01-dashboard.png`; e2e: every sidebar link opens its page; a non-admin is refused; the production web export keeps the admin pages out of the main chunk (as P1.12 checked).

### [ ] P5.2 Review decisions: RPCs and audit
- **Slice:** admin-api.
- **Goal:** an admin's review decision changes the row, resolves its queue rows and records who did it, in one transaction, and no one else can call it.
- **Deps:** P5.0.
- **In:**
  - Read `docs/legacy/SPEC.md` "Backend and admin: issues", D-046, D-052, D-054, D-067, D-105 and how `brand-fix` and `apply-brand-links` write edges and their `edge_sources`, so a portal decision produces the same rows a job would.
  - Functions (names may change; record them in DECISIONS): approve or reject a company, brand or product; approve or reject a brand or parent ownership edge; accept a `brand_company` candidate (creates or approves the edge with its evidence, supersedes the brand's other pending candidates) or reject it; add an owner or parent edge by hand with a citation URL; close a current edge (rejected, never deleted); resolve or dismiss a queue row with a note (for "no owner findable").
  - Each one: `is_admin()` first, the D-052 review block, every open queue row for the item resolved, one `audit_log` row with `actor_id`. Refuses a `merged` or `rejected` row.
  - Decide whether the direct admin write policies on catalog tables stay (Supabase Studio uses the service role and doesn't need them). Recommended: drop them so the portal can't write without an audit row. Record it in DECISIONS.
  - A read RPC for the review screens: one brand or company with its products count, current and pending edges with sources, candidates with reasons and features, and open queue rows.
- **Out:** field edits (P5.11), merges (P5.12), manual entry (P5.14), UI.
- **Files:** a new migration, `supabase/tests/admin_review.sql`, `packages/core/src/db/database.types.ts`, `app/src/lib/admin/**`, `docs/DECISIONS.md`.
- **Verification:** SQL tests on fixture rows: each function as admin changes the row, resolves the queue rows and writes one audit row; as `anon` and as a signed-in user, each is refused and changes nothing; a second identical call changes nothing; a rejected row is refused. `get_advisors` shows no new security warning.

### [ ] P5.3 Review queue
- **Slice:** review.
- **Goal:** an admin sees the open work grouped by the brand, company or product it's about, biggest first.
- **Deps:** P5.1, P5.2.
- **In:**
  - One row per subject (a brand, company or product), with its open queue rows counted by type and reason, the number of products it covers, and the oldest row's age. The subject of an edge, candidate or legacy fact is the brand, company or product it belongs to.
  - Filters by type (`brand`, `match_candidate`, ownership edges, `legacy_fact` by table) and a search by name. Sorted by products covered.
  - A read RPC that groups in SQL and pages, so the 613 rows don't load at once.
  - A row opens the subject's review screen (P5.4, P5.6, P5.7; a placeholder until each exists).
- **Out:** the decisions (P5.4 on).
- **Files:** a new migration, `supabase/tests/`, `app/src/app/(admin)/admin/review/**`, `app/src/components/admin/review/**`, `e2e/admin-review.spec.ts`.
- **Verification:** the grouped counts add up to the open rows in `review_queue` (SQL); a screenshot of the queue; e2e: the filters and search narrow the list, a row opens its subject.

### [ ] P5.4 Review one brand
- **Slice:** review.
- **Goal:** on one screen an admin decides a brand's owner and approval, and sees what users will see afterwards.
- **Deps:** P5.3.
- **In:**
  - The brand: names and aliases, private label, review status, products count with a few sample products and images, its open queue rows and their reasons.
  - Owner: current and pending edges with their sources (`edge_sources`), the candidates with score, tier and reason, and the chain to the top parent that users would see.
  - Actions through the P5.2 RPCs: accept a candidate, reject it, pick another company by search, add an owner with a citation, close the current edge, approve or reject the brand, mark "no owner findable" with a note. Each action confirms what it will change and shows the result.
  - Next and previous subject, so the 279 brand rows can be worked through without going back to the list.
- **Out:** merging a duplicate brand (P5.12). Editing brand fields (P5.11).
- **Files:** `app/src/app/(admin)/admin/review/brand/**`, `app/src/components/admin/review/**`, `e2e/admin-review-brand.spec.ts`.
- **Verification:** e2e on a fixture brand with two fixture candidates: accept one, the edge is approved, the other candidate superseded, the queue row resolved, an audit row names the admin, and `anon` sees the new chain through `get_product`. Screenshot of a real brand from the queue (read only, no decision).

### [ ] P5.5 Quality dashboard
- **Slice:** quality.
- **Goal:** the admin home shows how complete and how fresh the catalog is, and how close it is to the free-tier limits.
- **Deps:** P5.1.
- **In:**
  - An admin-only stats RPC (cheap: counts from indexes and `pg_class` estimates where exact counts are slow; under 2 s).
  - Rows per source; products with a brand, an owner chain, a category (leaf and any) and a size, as counts and shares, the same definitions as P4.23; brands on 20+ products with no owner; unscored companies weighted by products covered; prices by age (the stale threshold a named constant until Phase 6 sets the freshness policy); open queue rows by type; the last run per source with its status.
  - Budget: `pg_database_size`, the largest tables, Storage bytes per bucket, each against BUDGET §3, §5 and the alarm lines in §6 (BUDGET's decimal MB).
  - Each number links to the filtered list behind it where one exists (the queue, runs, the browser once P5.10 lands).
- **Out:** alerts and the budget monitor (Phase 6). Charts beyond simple bars.
- **Files:** a new migration, `supabase/tests/`, `app/src/components/admin/quality/**`, `app/src/app/(admin)/admin/index.tsx`, `e2e/admin-quality.spec.ts`.
- **Verification:** every number checked against a direct SQL query in PROGRESS; the RPC's time from `explain analyze`; screenshot next to `docs/baseline/admin/01-dashboard.png` and `15-catalog-overview.png`.

### [ ] P5.6 🟡 Review one company, with its legacy facts
- **Slice:** review.
- **Goal:** on one screen an admin decides a company's approval, its parent and the legacy facts attached to it.
- **Deps:** P5.4.
- **In:**
  - The company: names, kind, country, identifiers, review status, brands it owns and products covered, its open queue rows.
  - Parent: current and pending parent edges with sources, the chain to the top parent, add or close a parent edge with a citation (P5.2 RPCs).
  - Legacy facts on the company (11 companies, 20 certifications, 7 events, 66 scores): each shown with the legacy value and note, approve or dismiss with a note.
  - 🟡 **Legacy scores:** approving one publishes a legacy rating that Phase 7 will replace with a cited, rubric-based score. Ask the owner whether to review the 66 one by one or dismiss them all as "re-scored in Phase 7". Recommended: dismiss them all. Build the screen either way; the bulk dismiss runs only if the owner chooses it.
- **Out:** editing company fields (P5.11). Company merges.
- **Files:** a new migration if the P5.2 RPCs don't cover legacy facts, `app/src/app/(admin)/admin/review/company/**`, `app/src/components/admin/review/**`, `e2e/admin-review-company.spec.ts`.
- **Verification:** e2e on a fixture company with a fixture parent edge and a fixture legacy certification: approve the edge, dismiss the certification, the queue rows resolve with audit rows, `anon` sees the parent through `get_company` and not the dismissed certification. Screenshot of a real company (read only).

### [ ] P5.7 Review one product, with its legacy facts
- **Slice:** review.
- **Goal:** an admin decides the 10 pending legacy products and their legacy features and transparency steps.
- **Deps:** P5.6.
- **In:**
  - The product: name, GTIN, brand, category, size, image, sources, and any OFF product with the same GTIN or a high matcher score (`match_product_candidates`), so a legacy duplicate is visible.
  - Legacy features (30) and transparency steps (20) attached to it, each approve or dismiss with a note; approve or reject the product.
- **Out:** product merges (no product merge exists; P4.0 left near-duplicates unmerged). Editing product fields (P5.11).
- **Files:** `app/src/app/(admin)/admin/review/product/**`, `app/src/components/admin/review/**`, `e2e/admin-review-product.spec.ts`.
- **Verification:** e2e on a fixture product with a fixture feature: dismiss the feature, approve the product, audit rows written, `anon` reads the product through `get_product` without the feature. Screenshot of a real legacy product (read only).

### [ ] P5.8 Ingestion runs list and detail
- **Slice:** runs.
- **Goal:** an admin can see every pipeline run, what it wrote, what failed, and open its raw files.
- **Deps:** P5.1.
- **In:**
  - List: source, job, mode, status, start, duration, counts, trigger and the Actions run link; filters by source and status; paged.
  - Detail: counts, error summary, events (`ingestion_run_events`), validation failures by rule with a sample of payloads, raw objects with a download through a short-lived signed URL (the `raw_bucket_admin_read` policy), and a deleted raw file shown as deleted.
- **Out:** starting or cancelling a run (deferred, D-080).
- **Files:** `app/src/app/(admin)/admin/runs/**`, `app/src/components/admin/runs/**`, `e2e/admin-runs.spec.ts`.
- **Verification:** screenshots next to `docs/baseline/admin/19-catalog-jobs.png` and `20-catalog-job-details.png`; e2e opens a completed and a failed run and downloads one raw file; a non-admin gets no signed URL.

### [ ] P5.9 Sources page
- **Slice:** sources.
- **Goal:** an admin sees each source's verdict, licence, terms and last run in one place.
- **Deps:** P5.8.
- **In:** one row per `sources` row: kind, verdict, licence, terms URL, access method, rate limit, auto-approve rule, the last run of each mode with its status (linking to P5.8), and the share of the catalog it provides. Values from the table, with SOURCES.md linked; nothing hard-coded.
- **Out:** editing sources (SOURCES.md and a migration stay the way to change one).
- **Files:** `app/src/app/(admin)/admin/sources/**`, `app/src/components/admin/sources/**`, `e2e/admin-sources.spec.ts`.
- **Verification:** the page lists every `sources` row (count checked in SQL); screenshot; e2e opens a source's last run.

### [ ] P5.10 Catalog browser with provenance
- **Slice:** catalog-editor.
- **Goal:** an admin can find any company, brand or product and see where every fact on it came from.
- **Deps:** P5.1.
- **In:**
  - Lists for companies, brands and products: search, filters (review status, status, source, has owner, has category, private label), sorting, paging. Products use the existing search path, not a full scan.
  - Detail pages: every field, the review block, `locked_fields`, links between product, brand, owner and parent, and a provenance panel per fact (source, URL, `fetched_at`, method and version, run link) plus the edge evidence (`edge_sources`) and the item's `audit_log` history.
  - Links from P5.4, P5.6, P5.7 and the dashboard land here.
- **Out:** edits (P5.11). Stores and prices (P5.13).
- **Files:** `app/src/app/(admin)/admin/catalog/**`, `app/src/components/admin/catalog/**`, a new migration if a read RPC is needed, `e2e/admin-catalog.spec.ts`.
- **Verification:** screenshots next to `docs/baseline/admin/02-products.png`, `05-brands.png`, `06-companies.png`; e2e finds a known product, brand and company and opens the chain from one to the next; the provenance panel shows a source URL that matches SQL.

### [ ] P5.11 Catalog editor: field edits with locks and manual provenance
- **Slice:** catalog-editor.
- **Goal:** an admin can correct a company, brand or product field, and the next import doesn't undo it.
- **Deps:** P5.2, P5.10.
- **In:**
  - Edit RPCs per table with an allow-list of editable fields (no dynamic column names from the client). Each edit: `is_admin()`, the value, the field added to `locked_fields`, `method = manual` and `source = manual` with a citation URL where the field is a fact (owner, country, identifiers), and one `audit_log` row with `[old, new]`. Unlocking a field is an edit too.
  - Editable: company name, kind, country, website, Wikipedia title, Corporations Canada number (D-077 left this to the editor); brand name, aliases, private label; product name, brand, category (taxonomy picker), size text (re-parsed by `parseSize`), active.
  - Forms in the detail pages from P5.10, with validation through the `@sarvis/core` record schemas.
- **Out:** merges (P5.12). Creating companies or brands from nothing (P5.4's "add an owner" covers the case the review needs; add a task if browsing shows a need).
- **Files:** a new migration, `supabase/tests/admin_edit.sql`, `packages/core/src/db/database.types.ts`, `app/src/components/admin/catalog/**`, `e2e/admin-edit.spec.ts`, `docs/DECISIONS.md`.
- **Verification:** SQL tests: an edit as admin writes the value, the lock and the audit row; `anon` and a user are refused; a field outside the allow-list is refused. Then a pipeline proof: edit a `fixture` product's name in the portal, run `npm run pipeline -- run fixture`, the name stays. e2e edits a fixture brand. Screenshots next to `docs/baseline/admin/04-product-editor-existing.png` and `08-company-editor-existing.png`.

### [ ] P5.12 Merge two brands
- **Slice:** catalog-editor.
- **Goal:** an admin can merge a duplicate brand into another from the portal, with the same result as a `brand-fix` merge.
- **Deps:** P5.11.
- **In:**
  - Read how `brand-fix` merges (P4.25, `pipeline/src/jobs/brand-fix-list.ts`): products move, the duplicate's names become aliases, its edges close, `status = merged` and `merged_into_id` set, and `link-brands` keeps sending the strings to the survivor.
  - One admin RPC doing the same in one transaction with an audit row, and a preview of what moves (products, aliases, edges, open queue rows) before the admin confirms.
  - Entry points from the brand review screen and the brand detail page.
- **Out:** company merges (add a task if review shows a need). Undoing a merge.
- **Files:** a new migration, `supabase/tests/`, `app/src/components/admin/**`, `e2e/admin-merge.spec.ts`, `docs/DECISIONS.md`.
- **Verification:** SQL test on two fixture brands: the products move, the aliases and edges match what `brand-fix` produces for the same input, a second merge is refused; then `npm run pipeline -- job link-brands` on a fixture string of the merged brand links it to the survivor.

### [ ] P5.13 Stores and prices
- **Slice:** catalog-editor.
- **Goal:** an admin can browse stores and prices with their sources, and fix a store's banner.
- **Deps:** P5.10.
- **In:**
  - Stores: list and detail with banner, operator, address and source; prices at the store. Edit the banner link and name through an audited RPC (the P5.11 pattern), locking the field so `banner-seed` doesn't undo it.
  - Prices: list by product, store or source, with unit price, the sanity bound it was checked against, date and source; reference prices (StatCan) by category.
- **Out:** hiding or editing a price observation (see "Not in Phase 5").
- **Files:** a new migration, `supabase/tests/`, `app/src/app/(admin)/admin/catalog/stores/**`, `app/src/components/admin/catalog/**`, `e2e/admin-stores.spec.ts`.
- **Verification:** screenshots next to `docs/baseline/admin/16-catalog-retailers.png` and `17-catalog-stores.png`; e2e changes a fixture store's banner and checks the audit row; a re-run of `banner-seed` leaves it.

### [ ] P5.14 Manual entry: certifications, external ratings and company events
- **Slice:** manual-entry.
- **Goal:** an admin can record a B Corp, Fairtrade or KnowTheChain fact, or a company event, with the page it came from.
- **Deps:** P5.2, P5.10.
- **In:**
  - Forms for `certifications`, `external_ratings` and `company_events` on a company (and a brand or product for certifications), with a required citation URL, the date seen, and the scheme's own fields. B Corp, Fairtrade and KnowTheChain are manual-only (D-013 D6).
  - An admin RPC per table: `source = manual`, `method = manual`, `source_url` the citation, `fetched_at` the date given, approved with `decision_method = admin` and `reviewed_by` the admin, plus an audit row. Edit and retract (rejected, never deleted) the same way.
  - The entries show on the company detail page (P5.10) with their citation.
- **Out:** showing certifications or ratings in the user app (Phase 8). Scraping any of these schemes.
- **Files:** a new migration, `supabase/tests/`, `app/src/components/admin/entry/**`, `e2e/admin-entry.spec.ts`.
- **Verification:** SQL tests: an entry without a citation URL is refused; `anon` and a user are refused. e2e adds a certification to a fixture company and retracts it. Screenshot of each form.

### [ ] P5.15 Phase 5 exit check
- **Slice:** release-check.
- **Goal:** prove the exit line.
- **Deps:** every Phase 5 task.
- **In:**
  - A Playwright walk through every admin page at 1280 × 800, with screenshots in `.screenshots/` and a comparison with `docs/baseline/admin/` per page.
  - Review: one decision of each kind on fixture rows, each with its audit row naming the admin.
  - Browse and edit: one edit per entity type on fixture rows, each surviving a pipeline re-run.
  - Security: every admin RPC refused as `anon` and as a user (SQL); `get_advisors` clean; no service-role key in the web bundle (search the export).
  - The quality dashboard's numbers against SQL, and the open queue count compared with the start of the phase.
  - `npm run e2e` and the latest CI and Dev DB checks runs.
- **Out:** fixing what it finds. Each gap becomes a task.
- **Files:** `docs/PLAN.md`, `docs/PROGRESS.md`.
- **Verification:** every item above is in PROGRESS with its result. Failures are reported as they are, and the phase closes only when the exit line passes or the owner accepts the gap.

## Phase 6 — Scheduling and operations (outline)

**Exit:** scheduled runs work on GitHub Actions for a full week with no manual steps. Failures open an issue, and budget alarms work.

### [ ] P6.0 Refine Phase 6 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Models:** give every task you create a model (`opus`, `sonnet` or `haiku`) under the rule in **How this file works**, set it on the dashboard with the PATCH call there, and list the models in PROGRESS. This refinement task is `opus`.
- **Deps:** P5.15.
- **Already done early (review, D-080):** P6.1 (scheduled OFF refresh and keep-alive), P6.2 (dev-database checks in CI) and P6.3 (raw-retention cleanup) ran inside Phase 4 and are under **Done**. P2.24 added the run lock and database retries. P6.0 numbers its tasks from P6.4.
- **Inputs from the review (D-080):**
  - **Production:** the dev project becomes production at launch (owner decision). Plan the cut-over: remove test users and fixture rows, rotate keys, rename the env variables, and give the pipeline an explicit target that can't be set by accident. The dev-only checks (`check:*`, the e2e users) need somewhere to run afterwards.
  - **Backups:** the free plan has none. A weekly export of what can't be rebuilt from sources (review decisions, `manual` rows, `audit_log`) to private Storage, and a decision on user data.
  - **Schedules for the other sources,** each with the P6.1 concurrency group.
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

### Phase 6 — Scheduling and operations

- [x] P6.1 Scheduled keep-alive and OFF refresh
- [x] P6.2 CI runs the dev-database checks
- [x] P6.3 Raw-retention cleanup
