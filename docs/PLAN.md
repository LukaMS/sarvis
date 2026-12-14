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

---

## Phase 6 — Scheduling and operations

**Exit:**
- Scheduled runs work on GitHub Actions for a full week with no manual steps. Failures open an issue, and budget alarms work.
- Added in P6.0 (D-155): no test signs in to or writes to the dev project, and a restore from the backup repository has been run and timed.

Planned in P6.0 (D-155). P6.1 to P6.4 ran early and are under **Done**.

**Measured when the phase was planned** (dev project, 2026-12-14; MB are decimal):
- Whole DB 149.6 MB (first warning at 330 MB). Storage 29.1 MB (warning at 700 MB).
- Scheduled today: OFF daily (31 scheduled delta runs in 45 days, 15 s on average), raw cleanup and the backup weekly. Every other source has only run from this machine. A full run takes: Open Prices 9 s, Corporations Canada 42 s, StatCan 92 s, Wikipedia 100 s, SEC EDGAR 199 s, OFF 5.5 min (8.8 at most), Wikidata 66 min (99 at most).
- **The scheduled OFF run has never been a full run.** `--mode auto` picks `full` only when no completed run started in the last 13 days, so daily deltas keep it on `delta` for good. The last full run was 2026-12-08, from the CLI. Deltas can't signal deletions, and D-152 keeps every delta file after the newest full run, so deleted products and delta files both pile up until one happens (P6.6).
- Derived jobs with little to do: `link-brands` 53 s, `categorize-tags` 27 s, `brand-candidates` 25 s, `categorize-names` 9 s, `apply-brand-links` 5 s, `price-bounds` 3 s. About 2 minutes together.
- Rows past their planned retention: 1,038 of 1,431 `ingestion_run_events` and 421 of 508 `validation_failures` are older than 30 days. `off_lookups` 6 rows, `match_candidates` 1,301 (1,298 pending, 3 superseded), `review_queue` 667 (598 open, 69 dismissed), `raw_objects` 4,354 (2,935 marked deleted).
- **BUDGET §4 plans to purge rejected candidates after 30 days, but `brand-candidates` reads them** to know which pairs an admin turned down (`pipeline/src/jobs/brand-candidates.ts:464-470`). Purging them would bring the proposals back (P6.9).
- `company_scores` 66 rows (legacy, no later versions), `document_entities` 0, `price_points_monthly` 0, `ai_calls` 0: the D-070 budget purges have no rows to work on yet.
- 7 auth users: 6 `e2e-*@example.com` and the owner. No `fixture` product or brand rows between test runs. `pg_cron` isn't installed.
- The pipeline refuses any URL but the dev project's (`pipeline/src/env.ts`), so nothing can run against the local stack yet. The app specs open real rows by slug and id (`/company/kellanova`, `/company/loblaw-companies`, product `53a91862-…`, GTIN `010000005998`).
- GitHub's rule, checked 2026-12-14 (docs.github.com, "Disabling and enabling a workflow"): in a public repository, scheduled workflows are disabled after 60 days with no repository activity.

**Milestones:**

| Milestone | What it covers | Tasks |
|---|---|---|
| Done early | OFF daily and keep-alive, dev-database checks in CI, raw retention, the weekly backup | P6.1 to P6.4 (done) |
| M1 A fresh catalog every day | the derived jobs after the daily OFF run; a full OFF run every 14 days | P6.5, P6.6 |
| M2 The other sources | schedules for Open Prices, StatCan, SEC EDGAR and Corporations Canada, then Wikidata and Wikipedia | P6.7, P6.8 |
| M3 Retention and alarms | row purges; the budget monitor; stale schedules, self re-enable and the runbook | P6.9, P6.10, P6.11 |
| M4 Tests leave the dev project | an explicit pipeline target and the pipeline tests on the local stack; a seeded catalog; the Playwright e2e on the local stack; test users and fixtures removed, neutral names | P6.12 to P6.15 |
| Exit criteria | the exit check, with the week of runs and the restore drill | P6.16 |

**Refresh intervals** (decided in P6.0, D-155; times are UTC; P6.11 alarms on the last column):

| Source or job | Schedule | Stale when the newest completed scheduled run is older than |
|---|---|---|
| OFF (`--mode auto`: delta, or full every 14 days) | daily 09:17 (P6.1) | 2 days |
| Derived jobs (`link-brands`, `categorize-tags`, `categorize-names`, `brand-candidates`, `apply-brand-links`, `price-bounds`) | after every source run | 2 days |
| Open Prices, StatCan | Mondays | 15 days |
| Wikipedia | Mondays | 15 days |
| Wikidata, then `defunct-owners` | the 2nd of each month | 62 days |
| SEC EDGAR, Corporations Canada | the 1st of each month | 62 days |
| Raw cleanup, row cleanup, backup, budget check | Sundays | 15 days |

A price is "stale" on the Quality page after 90 days (`admin_quality_stats`, P5.5); that stays.

**Not in Phase 6:**
- The production lock-down: rotating the keys, a read-only MCP, and migrations through a reviewed path. The owner put it in Phase 10, just before launch (2026-12-14, D-155). Until then the hosted project is still called dev, and sessions still apply migrations through the `supabase-dev` MCP.
- The D-070 purges of old score versions, the `document_entities` cap, unlinked documents and store-level price rollups. None has a row to act on. Phase 7 and Phase 8 add each rule to the `rows cleanup` command (P6.9) when they create the rows (inputs added to P7.0 and P8.0).
- Schedules for GDELT and RSS (Phase 7, with the sources themselves).
- Starting pipeline runs from the admin portal (deferred, D-080).
- Reading Supabase egress from a job: it needs an account-wide token, which doesn't belong in a public repository's secrets. It goes on the owner's monthly checklist (P6.11).
- Backups of user data beyond `profiles` (Phase 8 defines it; input added to P8.0).
- An outside uptime or cron service (a new dependency; P6.11 says whether one is still needed).

**Feature slices** (each task touches exactly one): `ops`, `pipeline-runs`, `retention`, `monitor`, `test-infra`, `release-check`.

**Rules for every task in this phase:**
- **Workflows.** A workflow that writes to the hosted project runs on `schedule` and `workflow_dispatch` only (never `push` or `pull_request`), uses the concurrency group `dev-db` with `queue: max`, has `permissions: contents: read, issues: write`, restores and saves the HTTP cache as `Pipeline OFF` does, and ends every job with the `failure-issue` step on `failure() || cancelled()` under its own title. Exit code 2 (completed with errors) fails the job. A text-level test like `pipeline/test/workflow-off.test.ts` guards each of these.
- **Nobody watches a run.** A red run opens a `pipeline-failure` issue (a crossed budget line opens a `budget-alarm` issue), and the next session reads the open issues first.
- **Public logs** (D-003): counts and ids of catalog rows, never keys, the contact email or anything about a user.
- **Proof by dispatch.** A new schedule is verified by one manual dispatch: the run URL, the `ingestion_runs` row (`triggered_by`, counts, duration) and a second dispatch that writes nothing, in PROGRESS. The scheduled runs themselves are checked in the exit check.
- **Purges.** Every purge has a `--dry-run` that prints counts per rule, deletes in batches, never removes a row a person decided (D-153's definition) or a row a job reads to avoid repeating itself, and has a test that proves both.
- **Sources' terms.** Before a source is scheduled, re-read its terms and robots.txt and update `terms_checked_at` in SOURCES.md. Ask the owner if anything now prohibits automated access.
- The Phase 4 rules (provenance, idempotent, decisions don't get overwritten) and the Phase 5 rule (tests never decide real rows) still apply. A new or changed command goes in `docs/COMMANDS.md`.
- **Verification (all tasks):** the "Verification budget" in **How this file works**, plus what the task names.

### [~] P6.5 Derived jobs run after the daily OFF run
- **Slice:** ops.
- **Goal:** a product that a delta adds has its brand, owner and category the same day, with no manual step.
- **Deps:** P6.0.
- **In:**
  - One definition of the chain, in dependency order: `link-brands`, `categorize-tags`, `categorize-names`, `brand-candidates`, `apply-brand-links`, `price-bounds`. Read what each job reads and writes first and confirm the order. A composite action or one CLI command, so P6.7 and P6.8 reuse it. A failed job stops the chain.
  - The `off` job of `Pipeline OFF` runs the chain after the OFF step when that step succeeded. A dispatch can run the chain alone (`task=derived`). The chain's failure opens its own issue title.
  - The first chain after a full import is the slow one (`link-brands` took 4.5 min on its first full run): check the job's timeout.
  - The `off-lookup` edge function already links looked-up products (P4B.7). Say in PROGRESS whether the chain changes any of those rows.
- **Out:** the seed jobs (`brand-seed`, `brand-fix`, `banner-seed`, `generic-items`): they follow their lists and are run by hand. Other sources' schedules (P6.7, P6.8).
- **Files:** `.github/workflows/pipeline-off.yml`, `.github/actions/**` or `pipeline/src/cli.ts` and `pipeline/src/jobs/**`, `pipeline/test/workflow-off.test.ts`, `docs/COMMANDS.md`.
- **Verification:** unit and workflow tests; one dispatch of the daily run: each job's run row (rows read and written) and the minutes for the whole job in PROGRESS, as the cost of a normal day; a second dispatch right after reads 0 in every job; a query showing that no product created by that day's delta has a brand string that resolves and no `brand_id`; `-f force_failure=true` still opens the issue.

### [ ] P6.6 OFF: a full run every 14 days
- **Slice:** pipeline-runs.
- **Origin:** found in P6.0 (see "Measured"): `auto` never picks `full` while daily deltas succeed.
- **Goal:** products that OFF deleted leave the catalog, and the delta files kept since the last full run stop piling up.
- **Deps:** P6.5.
- **Decided in P6.0 (D-155):** `auto` also picks `full` when the newest completed full run started 14 or more days ago. That makes D-152's sentence ("`auto` runs a full import at least every 14 days") true, and the 3 full extracts the raw retention keeps then cover 6 weeks.
- **In:**
  - `pipeline/src/runs/auto-mode.ts`: the second rule, set per source (`fullEveryDays: 14` on OFF; a source without it behaves as before). The log line gives the reason.
  - A full run on the runner downloads the 1.5 GB export: check the 120-minute timeout and the runner's disk, and say how long the run took there.
  - The chain (P6.5) runs after it. The deactivation safeguards (D-058, D-152) are not changed.
- **Out:** changing what a full run deactivates.
- **Files:** `pipeline/src/runs/auto-mode.ts` and its test, `pipeline/src/sources/off/**`, `docs/COMMANDS.md`, `docs/DECISIONS.md`.
- **Verification:** unit tests (13 days since the full run: delta; 14: full; the day after a full run: delta; a failed full run doesn't count); one `mode=full` dispatch on Actions completes: duration, products deactivated with 5 examples checked against OFF (gone there), `npm run pipeline -- raw cleanup --dry-run` lists the older delta runs as deletable; `check:off-delta` and `check:taxonomy` pass; the next scheduled run chooses delta.

### [ ] P6.7 Schedules: Open Prices, StatCan, SEC EDGAR and Corporations Canada
- **Slice:** ops.
- **Goal:** the four short sources refresh on their own, each with a failure issue.
- **Deps:** P6.5.
- **In:**
  - A new workflow `Pipeline sources` (`.github/workflows/pipeline-sources.yml`) under the phase's workflow rules: a `source` choice on dispatch, one job per source, each with its own failure-issue title.
  - Schedules (the table above): Open Prices and StatCan on Mondays, then `price-bounds`; SEC EDGAR and Corporations Canada on the 1st. None has deltas, so each runs `--mode full`. Pick minutes that leave the 09:17 OFF run first in the queue.
  - Re-check each source's terms and robots.txt (the phase rule). SEC needs `PIPELINE_CONTACT_EMAIL`, which is already a secret.
  - Corporations Canada reads 113 MB of CSV through the dump cache. Say whether the runner caches it (`actions/cache`, 10 GB limit) or downloads it once a month, and why.
  - SOURCES.md: a "Refresh" line per source with its interval.
- **Out:** Wikidata and Wikipedia (P6.8). GDELT and RSS (Phase 7).
- **Files:** `.github/workflows/pipeline-sources.yml`, `pipeline/test/workflow-sources.test.ts`, `docs/catalog/SOURCES.md`, `docs/COMMANDS.md`.
- **Verification:** the workflow test; one dispatch per source with its run URL and run row; a second dispatch of each inserts and updates 0 rows; a forced failure of one job opens its issue; no key or email in a log; the budget lines for `price_observations` and `reference_prices` if their rows grew.

### [ ] P6.8 Schedules: Wikidata and Wikipedia
- **Slice:** ops.
- **Goal:** ownership and company summaries refresh unattended, and what a run is unsure of lands in the review queue, not in front of users.
- **Deps:** P6.7.
- **In:**
  - `Pipeline sources` gains Wikidata (the 2nd of each month, full; 66 to 99 minutes measured, so a 180-minute timeout) and Wikipedia (Mondays). After Wikidata: `defunct-owners`, then the P6.5 chain.
  - This is the first full Wikidata run since `wikidata@1.7.0` (P5B.12) and the first with nobody watching. Before the schedule is switched on: a dry run on a sample, then one full run by dispatch, compared before and after: approved owner and parent edges added, ended and re-pointed; edges held and queue rows opened; new brand slugs ending in `-2` (must be 0); rows a person decided that changed (must be 0, D-153). List 20 products whose visible owner changed and check 10 by hand, with sources.
  - A stop rule for an unattended run. Read which safeguards the ownership writer has today (products have the D-058 deactivation guard). If one run could end or re-point a large share of approved edges with nothing stopping it, add a limit that fails the run before it writes, and record the number in DECISIONS.
  - The run holds the `dev-db` queue for over an hour. Say how long the daily OFF run and `Dev DB checks` waited.
  - WDQS: one query at a time and the User-Agent as today; re-check the terms (the phase rule).
- **Out:** changing the match rules or the auto-approve rule (D-054, D-067).
- **Files:** `.github/workflows/pipeline-sources.yml`, `pipeline/test/workflow-sources.test.ts`, `pipeline/src/sources/wikidata/**` or `pipeline/src/db/writers/ownership.ts` only for the stop rule, `docs/catalog/SOURCES.md`, `docs/COMMANDS.md`, `docs/DECISIONS.md`.
- **Verification:** the before-and-after numbers and the 10 hand checks in PROGRESS; a wrong owner found becomes a correction or a task, and the schedule stays off until it is understood; a Wikipedia dispatch with nothing changed fetches only the checks and stores no raw file; the budget lines for the ownership tables, `documents` and the `raw` bucket (BUDGET §3, §5); the workflow test.

### [ ] P6.9 Row-retention purges
- **Slice:** retention.
- **Goal:** the bookkeeping tables stop growing without bound, and no purge removes a decision or makes a job repeat itself.
- **Deps:** P6.0.
- **In:**
  - `npm run pipeline -- rows cleanup [--dry-run]`, built like `raw cleanup` (D-092): one pure plan per rule, guarded deletes in batches. Weekly in `Pipeline OFF`, after the raw cleanup, with its own failure issue. Rules are a list, because Phases 7 and 8 add theirs.
  - `ingestion_run_events` and `validation_failures`: older than 30 days (DATA_MODEL §3.1). The admin runs page must still open an old run and say its events were purged.
  - `off_lookups`: read how the lookup uses a row first (a cached miss, a hit, `asked`, the hold after a failed call), then delete what no longer answers anything. `off_lookup_calls` is purged by the lookup code after a day: add it here as a safety net.
  - `match_candidates`: only rows the job itself superseded, after 30 days. **Never `rejected`, `accepted` or admin-superseded rows:** `brand-candidates` reads rejected rows to block the pair. BUDGET §4 assumed otherwise.
  - `review_queue`: BUDGET planned to purge resolved rows after 90 days. First check every job that "queues once" (`apply-brand-links`, `defunct-owners`, the Wikidata holds, `admin_end_edge`): if it finds its earlier row to avoid queueing again, that row stays. Purge only what nothing reads, and say what is kept.
  - `raw_objects` rows marked deleted: check which facts still point at them (`raw_object_id`) and decide keep or purge.
  - `ingestion_runs` and `audit_log` are never purged.
  - Re-baseline BUDGET §3 and §4 (the "≈ 45 MB" retention line) for everything kept longer than planned.
- **Out:** the D-070 purges (Phases 7 and 8). Raw files (P6.3).
- **Files:** `pipeline/src/rows/**`, `pipeline/src/cli.ts`, their tests, `.github/workflows/pipeline-off.yml`, `pipeline/test/workflow-off.test.ts`, `app/src/components/admin/runs/**` if the runs page needs the "purged" state, `docs/catalog/BUDGET.md`, `docs/catalog/DATA_MODEL.md`, `docs/COMMANDS.md`, `docs/DECISIONS.md`.
- **Verification:** unit tests per rule, each with a decided row inside the window that survives; `--dry-run` on dev with counts per rule in PROGRESS, then the real run, then a second run that deletes 0; `brand-candidates`, `apply-brand-links` and `defunct-owners` with `--dry-run` report the same numbers before and after; `npm run e2e -- e2e/admin-runs.spec.ts`; table sizes and dead tuples before and after.

### [ ] P6.10 Budget monitor
- **Slice:** monitor.
- **Goal:** the owner hears when a budget line is crossed, well before the limit.
- **Deps:** P6.9.
- **Decided in P6.0 (D-155):** one unit. The code compares bytes; BUDGET and every message use decimal MB (10^6 bytes), as §1, §3 and §5 already do.
- **In:**
  - `npm run pipeline -- budget check`: whole DB, catalog tables, each table, Storage per bucket, and `ai_calls.cost_usd` this month. The numbers come from one SQL function for the service role only (a migration and a SQL test; `private.admin_quality_stats` already has most of the queries).
  - The BUDGET §6 thresholds as one typed table in code, each with its action text: DB 330, 400 and 450 MB; catalog 320 and 350 MB; Storage 700 and 800 MB; a table that grew 20 MB in a week; OpenRouter 80% and 95% of the cap.
  - Weekly growth needs last week's numbers: a small `budget_snapshots` table (RLS on, admins read, one row per run and metric, kept for a year by a `rows cleanup` rule).
  - A weekly job in `Pipeline OFF`, after `rows cleanup`. A crossed line opens or updates one `budget-alarm` issue per metric with the number, the line and the §6 action. Crossing a line is not a failed job; a job that can't measure is.
  - OpenRouter: `ai_calls` is empty and the cap is set in Phase 7. Build the measure, test it on fixture rows, and skip it with a log line while no cap is configured.
  - Rewrite BUDGET §2's unit note and §6 so each line says where it is measured and who acts.
- **Out:** applying the §7 levers. Egress (the owner's checklist, P6.11). Changes to the Quality page, which already shows DB and Storage size.
- **Files:** a new migration, `supabase/tests/budget_stats.sql`, `packages/core/src/db/database.types.ts`, `pipeline/src/budget/**`, `pipeline/src/cli.ts`, their tests, `.github/workflows/pipeline-off.yml`, `pipeline/test/workflow-off.test.ts`, `docs/catalog/BUDGET.md`, `docs/COMMANDS.md`.
- **Verification:** unit tests per threshold (under, warning, critical); the SQL test (`anon` and a signed-in user are refused); `budget check` on dev with each metric and its line in PROGRESS (the DB should read about 150 MB); a dispatch with the thresholds scaled down by a test input opens the `budget-alarm` issue, with numbers and no row data; a run at the real thresholds opens none; the BUDGET line for the new table.

### [ ] P6.11 A schedule that can't stop silently
- **Slice:** monitor.
- **Goal:** if scheduled runs stop, because GitHub disabled them, a job no longer starts, or the project paused, the owner finds out within days and knows what to do.
- **Deps:** P6.8, P6.10.
- **Decided in P6.0 (D-155):** both halves. The workflows keep themselves enabled, and one alert doesn't depend on Actions, because the first half can't be proven in less than 60 days.
- **In:**
  - Read the current rules and record them with URL and date: GitHub (the 60-day rule is confirmed; what counts as activity, whether the owner is emailed first, how a workflow is re-enabled) and Supabase (the 7-day pause, what counts as activity, the warning email, how long a paused project can be restored).
  - **Keep enabled:** a weekly step calls the workflow-enable API for each scheduled workflow (`gh workflow enable`), with `actions: write` on that job only.
  - **Stale schedules:** the monitor compares each row of the phase's "Refresh intervals" table (one typed table in code) with the newest completed scheduled run, and opens or updates a `pipeline-failure` issue "Stale: <job>". This catches one job that stopped starting, not Actions being off.
  - **Without Actions:** the admin Quality page shows the age of the newest scheduled run, with a red banner past 48 hours (`testID`; the page already reads `ingestion_runs`).
  - `docs/RUNBOOK.md`: what to do when workflows were disabled, the project paused, a run failed, a budget alarm opened, or a restore is needed; and a monthly owner checklist (Supabase egress on the dashboard against the 4 GB line, the Actions tab, mail from GitHub and Supabase).
  - Say whether an outside ping is still worth a task, given what the two services email the owner.
- **Out:** an outside uptime or cron service. A keep-alive inside the database (`pg_cron` isn't installed; add a task only if Supabase's docs say database-side activity counts).
- **Files:** `.github/workflows/*.yml`, `pipeline/src/budget/**`, their tests, `app/src/app/(admin)/admin/quality/**`, `app/src/components/admin/**`, `e2e/admin-quality.spec.ts`, `docs/RUNBOOK.md`, `docs/DECISIONS.md`, `docs/COMMANDS.md`.
- **Verification:** unit tests for the stale table (fresh, stale, never run); a dispatch shows the enable call succeeding for each scheduled workflow; a dispatch with the ages scaled down opens a "Stale" issue; `npm run e2e -- e2e/admin-quality.spec.ts e2e/admin-gate.spec.ts`; screenshots of the Quality page at 1280 × 800 with and without the banner (the stale state from a mocked response, not from real rows), 0 console errors.

### [ ] P6.12 The pipeline names its target, and its tests run on the local stack
- **Slice:** test-infra.
- **Goal:** the pipeline, its e2e and the write checks run against the local stack, and nothing writes to a hosted project unless the target says so.
- **Deps:** P6.0.
- **In:**
  - A required `PIPELINE_TARGET`: `local` (the local stack from `supabase/config.toml`, API on :56321, with the stack's own service key) or `dev` (the hosted project; Phase 10 renames it `production`). The URL must match the target, a mismatch is refused by name without printing a value, and there is no default. One module decides it (`pipeline/src/env.ts`); `scripts/dev-create-test-user.ts` and the dev-db test setup use it and drop their own copies of the project ref.
  - The local stack needs PostgREST and Storage as well as Postgres (`supabase db start` is Postgres only). Check that the buckets, the `sources` rows and the taxonomy come from the migrations, so `pipeline run fixture` works on an empty catalog.
  - Checks that write accept only `local`: the pipeline e2e, `check:writers`, `check:raw`, `check:admin-decisions`, `check:off-lookup`. Read-only ones keep reading `dev`: `check:gtin`, `check:taxonomy`, `check:units`, `check:off-delta`, `check:takeover`, `eval`, `match`.
  - CI runs the write checks on the local stack on every push and pull request, with no secrets. `Dev DB checks` drops them and keeps `check:gtin` and the Playwright e2e until P6.14. The workflows set `PIPELINE_TARGET=dev`.
- **Out:** the Playwright e2e (P6.14). Renaming the `SUPABASE_DEV_*` variables (P6.15).
- **Files:** `pipeline/src/env.ts` and its test, `pipeline/src/db/devdb-setup.ts`, the pipeline vitest configs, `pipeline/test/e2e/**`, `scripts/**`, `.github/workflows/*.yml`, `pipeline/test/workflow-*.test.ts`, `.env.example`, `supabase/README.md`, `docs/COMMANDS.md`, `CLAUDE.md`, `docs/DECISIONS.md`.
- **Verification:** unit tests for every target and URL pair; on the local stack the pipeline e2e and the four write checks pass, with their times; each refuses `PIPELINE_TARGET=dev`; on dev the count of `fixture` runs is the same before and after (4 on 2026-12-14); a green CI run with the new job and its minutes; one `Pipeline OFF` dispatch still completes.

### [ ] P6.13 A seeded catalog for the local stack
- **Slice:** test-infra.
- **Goal:** the local stack holds a small real catalog that the app screens and the admin pages can be tested on.
- **Deps:** P6.12.
- **In:**
  - List what the specs read from dev: every slug, id, GTIN and search term in `e2e/*.spec.ts` (`kellanova`, `loblaw-companies`, `h-j-heinz-company`, `dr-pepper-snapple-group`, product `53a91862-…`, GTIN `010000005998` and its UPC-E, the Nutella code), and what the admin specs read without writing (a legacy product, runs with events and raw files, sources, the queue, the quality numbers).
  - `npm run pipeline -- export seed`: those rows with everything they point at (brand, the owner chain, edges and their `edge_sources`, the category path, sources, a few runs, queue rows, candidates and legacy facts), plus a few hundred products around them so search has something to rank. Same ids as dev. Reuse the backup's writer and the `restore backup` loader (P6.4).
  - Committed under `supabase/seed/` as NDJSON, under 1 MB, in a stable order so a rebuild gives a readable diff. No `profiles`, no `auth` rows, no admin ids.
  - A README in the folder with the attributions (OFF under ODbL, Wikipedia text under CC BY-SA), as the ODbL export has.
  - `npm run seed:local` loads it after `supabase db reset --local`. Say whether the SQL tests run before the seed or pass with it loaded, and which `[dev-data]` checks can now run locally.
- **Out:** moving the specs (P6.14).
- **Files:** `pipeline/src/exports/**`, `pipeline/src/cli.ts`, their tests, `supabase/seed/**`, `scripts/**`, `package.json`, `.github/workflows/ci.yml`, `supabase/README.md`, `docs/COMMANDS.md`.
- **Verification:** two exports give identical files; loaded into a freshly reset local stack, every table reports exported = present = equal; as `anon` on the local stack, `get_product`, `get_company` and `search_products` return the same JSON as dev for each listed case; the folder's bytes; `npm run test:sql` passes in the order chosen.

### [ ] P6.14 Playwright e2e on the local stack
- **Slice:** test-infra.
- **Goal:** the whole e2e suite runs against the local stack, here and in CI, and no test signs in to or writes to the dev project.
- **Deps:** P6.13.
- **In:**
  - `scripts/e2e.mjs` exports the web app with the local URL and anon key, global setup creates its users in the local auth service, and every service-role client in `e2e/**` uses the P6.12 target. The suite refuses to start against a URL that isn't local.
  - Local auth: redirect URLs for :8081 and :8082, PKCE and the recovery links the auth specs make. No mail is sent (the specs use admin-made links). `scan.spec` already mocks the `off-lookup` function; confirm nothing else needs the edge runtime.
  - Specs that read real dev rows read the seed. Where a spec needs a row the seed lacks, add it through `export seed`; don't weaken the assertion.
  - Measure the admin project with 1, 2 and 4 workers (D-145 kept 1 because of RPC time on dev) and keep the fastest that passes three times.
  - CI: a job that starts the stack, loads the seed and runs `npm run e2e` on every push and pull request, with no secrets. A red run on `main` still opens a `pipeline-failure` issue. `Dev DB checks` drops Playwright.
  - The rule against running the e2e locally while CI runs (shared dev users) no longer applies: update `CLAUDE.md`, COMMANDS, the "Verification budget" wording and the session memory note.
- **Out:** deleting the dev e2e users and renaming variables (P6.15).
- **Files:** `scripts/e2e.mjs`, `playwright.config.ts`, `e2e/**`, `scripts/dev-create-test-user.ts`, `supabase/config.toml`, `.github/workflows/*.yml`, `CLAUDE.md`, `docs/COMMANDS.md`, `docs/PLAN.md`, `docs/DECISIONS.md`.
- **Verification:** the full `npm run e2e` locally (this task changes the e2e setup): tests passed, time per project and the worker counts tried; the suite passes with the dev keys absent from the environment; on dev, `last_sign_in_at` of the `e2e-*` users and the `audit_log` count are unchanged by a run; two green CI runs in a row, with minutes.

### [ ] P6.15 Tests leave the dev project: users and fixtures removed, neutral names
- **Slice:** test-infra.
- **Goal:** the hosted project holds only real data, and nothing in the repository treats it as a place for tests.
- **Deps:** P6.8, P6.14.
- **In:**
  - Run `export backup` first. Then list, with counts in PROGRESS, and delete from dev: the 6 `e2e-*@example.com` users with their profiles (the owner agreed, 2026-12-14), rows and runs of the `fixture` source, rows the checks tag (`p5b15-check`, the `sweep-stale-fixtures` patterns) and the raw files of fixture runs. The owner's account and every real row stay.
  - Rename `SUPABASE_DEV_SERVICE_ROLE_KEY` to `SUPABASE_SERVICE_ROLE_KEY` in the code, `.env.example` and the workflows, and the Actions secrets `SUPABASE_DEV_*` to `SUPABASE_*`: set the new ones from the local `.env` with `gh secret set` (never printed), delete the old ones after a green dispatch, and rename the line in the local `.env`.
  - `Dev DB checks` becomes the read-only checks of the hosted project (`check:gtin`, `check:taxonomy`, `check:units`, `check:takeover`), run after the daily OFF run, not on every push, with a failure issue. Rename it.
  - `dev:test-user` makes test users on the local stack only. Making an admin on the hosted project is a separate, explicit command (Phase 5 names it as the way to create one).
  - Docs: `CLAUDE.md` (Commands, "Verifying your work", the Supabase conventions), COMMANDS, `supabase/README.md`, `.claude/commands/next.md` and `auto-next.md` (they name `dev-db-checks.yml`), and "Verification budget" in this file.
- **Out:** rotating the keys, a read-only MCP and the migration path (Phase 10 lock-down).
- **Files:** `pipeline/src/env.ts`, `scripts/**`, `e2e/**`, `.github/workflows/*.yml`, `pipeline/test/workflow-*.test.ts`, `.env.example`, `CLAUDE.md`, `.claude/commands/*.md`, `docs/COMMANDS.md`, `docs/PLAN.md`, `supabase/README.md`, `docs/DECISIONS.md`.
- **Verification:** dev has 1 auth user and 0 rows of the `fixture` source in every table with a `source_id` (the query and its result in PROGRESS); `SUPABASE_DEV_` appears only in the history documents; one dispatch each of `Pipeline OFF` and `Pipeline sources` is green on the new secrets, and `gh secret list` shows the old names gone; CI and the e2e job are green.

### [ ] P6.16 Phase 6 exit check
- **Slice:** release-check.
- **Goal:** prove the phase's exit lines, or list what is missing as tasks.
- **Deps:** P6.5 to P6.15.
- **In:**
  - **A week of runs:** 7 days in a row in which every job in the "Refresh intervals" table that was due ran on its schedule and completed, with no dispatch, re-run or fix in between (`ingestion_runs` with `triggered_by = 'schedule'`, and `gh run list` per workflow). If the last workflow change is less than 7 days old, pause the task (the pause marker in **How this file works**) with the first date the check can run, and stop.
  - **Fresh every day:** for each of the 7 days, the products that day's delta added, and how many had a brand and a category by the end of the day.
  - **Failures open an issue:** a forced failure of each workflow opens its issue; close them afterwards.
  - **Budget alarms work:** scaled-down thresholds open a `budget-alarm` issue and the real ones open none; scaled-down ages open a "Stale" issue.
  - **Restore drill:** clone the backup repository, restore its newest folder into a freshly reset local stack (`restore backup <dir>`), every table exported = present = equal, and the time it took. P10.0 keeps the full drill (a new project from the migrations plus the backup).
  - **Tests are off dev:** the P6.15 queries again.
  - **Budget:** DB, Storage and the largest tables against BUDGET, run rows written per week, and Actions minutes per week.
  - No open `pipeline-failure` or `budget-alarm` issue; `get_advisors` shows nothing new; the full `npm run e2e` locally.
  - Then move the phase's rules to `docs/PLAN_ARCHIVE.md` with a milestone coverage table, as the earlier phases have.
- **Out:** fixing what it finds (each gap becomes a task).
- **Files:** `docs/PROGRESS.md`, `docs/PLAN.md`, `docs/PLAN_ARCHIVE.md`, `docs/catalog/BUDGET.md`, `docs/RUNBOOK.md`.
- **Verification:** every line above has a result in PROGRESS, with run URLs and queries; a line that fails is a new task, and the phase stays open until it is done.

## Phase 7 — AI enrichment: scores and articles (outline)

**Exit:** a batch of 10 companies is scored with citations and confidence. All scores land in the review queue, approved scores show in the app, and cost per company is logged.

### [ ] P7.0 Refine Phase 7 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Models:** give every task you create a model (`opus`, `sonnet` or `haiku`) under the rule in **How this file works**, set it on the dashboard with the PATCH call there, and list the models in PROGRESS. This refinement task is `opus`.
- **Deps:** P6.16.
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
- **Inputs from P6.0 (D-155):**
  - **Every new scheduled job follows the Phase 6 workflow rules** (in `docs/PLAN_ARCHIVE.md` once Phase 6 closes): the `dev-db` queue, a failure issue, a line in the stale-schedule table (P6.11), and GDELT and RSS get their schedules here.
  - **The budget monitor measures OpenRouter spend but has no cap to compare with** (P6.10). The spend guard task sets the cap where the monitor reads it.
- **Milestones:**
  - The single OpenRouter module (D-009): configurable model, zod-validated output, a token and cost log, a mock mode, a spend guard. **First task:** a spike proving the same module runs in a Deno edge function and in the Node pipeline.
  - 🟡 Rubric v1 (`docs/catalog/RUBRIC.md`): 5 categories × Good/Mixed/Poor, 0–100 and letter grade (D-004), evidence requirements, confidence levels. The owner approves the rubric before scoring runs.
  - Company scoring job → review queue (model, rubric version, sources, confidence).
  - Article collection: GDELT (weekly, because the API searches a rolling 3-month window) and RSS (the provisional list from SOURCES.md S24, with each feed's terms checked before it's added, D-013 D4), plus Wikipedia. Relevance and good/bad tagging → review queue.
  - Budget (D-070): at most 30 `document_entities` per company or brand, keeping the most relevant, and only the latest 2 score versions are kept. Phase 6 built the `rows cleanup` command (P6.9) without these rules, because no such rows existed (D-155): the task that first writes a second score version or a `document_entities` row adds the rule for it, and one for documents nothing links to.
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
- **Inputs from P6.0 (D-155):**
  - **Backups of user data.** The weekly backup (P6.4) holds `profiles` and nothing else about a user. Decide what of receipts and history is backed up, where, and for how long, with the privacy wording.
  - **The price rollup purge.** Store-level `price_points_monthly` rows older than 6 months roll up to the banner (D-070). The task that writes the first rollup row adds that rule to `rows cleanup` (P6.9).
  - **Tests run on the local stack** (P6.12 to P6.15) and its seed (`supabase/seed/`, P6.13). A new screen's e2e needs its rows in the seed.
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
- **Inputs from P6.0 (owner, 2026-12-14, D-155):**
  - **The production lock-down is one task here, just before launch.** Phase 6 moved the tests off the hosted project and gave the pipeline an explicit target (P6.12 to P6.15). Left for this task: rotate every key this machine and the Actions secrets have held and redeploy the `off-lookup` function; rename the target `dev` to `production`; make the Supabase MCP read-only; choose how a migration reaches production once the MCP can't apply it (a reviewed workflow, or the CLI by the owner) and how the list-driven jobs (`brand-seed`, `brand-fix`, `banner-seed`, `generic-items`) are run when this machine holds no production key; and rewrite the `CLAUDE.md` rules that name the dev project.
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

### Phase 5B — Fixes from the 2026-12-12 review

- [x] P5B.1 Hidden companies stay hidden in the ownership chain
- [x] P5B.2 E2E runs against the exported web build
- [x] P5B.3 The migrations rebuild the schema from zero, and the SQL tests run in CI
- [x] P5B.4 Review decisions that lose a brand's owner
- [x] P5B.5 Review screens: one meaning of "owner", queue and geography fixes (rest in P5B.18)
- [x] P5B.6 Grants and policies: close what is open by default
- [x] P5B.7 Owners that no longer exist
- [x] P5B.18 Review screens: certifications and ended ownership
- [x] P5B.8 Scan and search: small fixes
- [x] P5B.9 Android scanner: one scan, one lookup
- [x] P5B.10 OFF lookup: the UPC-E form and a limit per caller
- [x] P5B.11 Matcher: fast enough for a receipt, and closed to anonymous callers
- [x] P5B.12 Wikidata: duplicate brands, dropped holds and owners that came back
- [x] P5B.13 Runs that skip work or never go green
- [x] P5B.14 Products that vanish or lose their category
- [x] P5B.15 Seed jobs and rejections respect what an admin decided
- [x] P5B.16 Size parser: wrong sizes marked `ok`
- [x] P5B.17 E2E fixtures left by an interrupted run are swept

### Phase 6 — Scheduling and operations

- [x] P6.0 Refine Phase 6
- [x] P6.1 Scheduled keep-alive and OFF refresh
- [x] P6.2 CI runs the dev-database checks
- [x] P6.3 Raw-retention cleanup
- [x] P6.4 Back up what the sources can't rebuild
