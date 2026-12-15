# Sarvis rebuild plan

The single source of truth for what comes next. One task per session: `/next` starts one, and `/handoff` saves state if a session ends mid-task. Finished tasks keep a one-line entry under **Done** at the end of this file. Their full text, and the rules of the finished phases, are in `docs/PLAN_ARCHIVE.md`.

**Legacy reference:** `C:/Users/lukam/Coding Projects/MobileDev/Ethical-App` (D-001), called `LEGACY/` below.

**Ground rules for every task** (from `CLAUDE.md`): never edit the legacy folder or write to the legacy Supabase project; migrations go only to `supabase-dev`; RLS on every table; provenance on every fact; free tiers only; a `testID` on every interactive element; screenshots go to `.screenshots/`.

**Frozen until P6.16 is done** (owner, 2026-12-15, D-169): P6.16 needs 7 days of scheduled runs with no dispatch, re-run or fix, and Phase 7 work goes on meanwhile. Until P6.16 is ticked, no task may: change, add or remove a file in `.github/workflows/`; change code a scheduled job runs (the sources, the derived jobs, `rows cleanup`, raw cleanup, the backup, the budget monitor, and the shared modules they load; a new file that no scheduled command loads is fine); apply a migration that alters or drops a table, column or function a scheduled job uses (new tables, columns and functions are fine); or dispatch or re-run a scheduled workflow. A task that needs any of these takes `P6.16` in its **Deps**. If a scheduled run fails, its fix comes first, and the date in P6.16's ⏸ line moves to 7 days after the fix. P6.16 deletes this paragraph when it is ticked.

## How this file works

`/next`, `/auto-next` and the Claude Control Center dashboard all read this file, so keep to this format.

- **Order:** tasks run in the order they appear. Take the first `[ ]` task whose **Deps** are all done and that has no ⏸ line. A task ID that isn't open in this file is done (see **Done**).
- **A task** is a heading `### [ ] <ID> <title>` followed by the fields **Slice**, **Goal**, **Deps**, **In**, **Out**, **Files** and **Verification**. Optional fields: **Origin** (where the task came from), **Owner action** and **Timebox**.
- **Deps** holds task IDs only: `P4.2, P4.7`, a range such as `P4B.1 to P4B.4`, `none`, or `every Phase 4 task`. Every ID on that line counts as a dependency, so any explanation goes in **In**.
- **Markers:**
  - `[ ]` open, `[x]` done. A task is done only when its verification passed.
  - 🟡 in the title: one step needs the owner's answer or approval. The task can start, and it stops at that step.
  - A line starting with ⏸ in the body: the task is paused, waiting on the owner, and is skipped until the line is removed. Give the date, what's waiting, and what's left to do. Once the owner answers, record the answer (PROGRESS, and DECISIONS if it settles a choice), delete the ⏸ line, and the task becomes next. A ⏸ line that waits on a date, not on the owner, says so: on or after that date, delete the line and the task is next.
  - `(skipped, D-xxx)` in the title: parked on purpose, and skipped.
- **Task IDs** never change, because commits, PROGRESS and DECISIONS refer to them. When a task runs is set by where it sits in this file, not by its ID (P1.18 to P1.20 run in Phase 4B). A new task takes the next free number in its phase, goes where it should run, and gets an **Origin** line (for example "found in P4.27").
- **Ticking a task:** change `[ ]` to `[x]`. Then move the task's full text to the end of its phase in `docs/PLAN_ARCHIVE.md` (drop the checkbox from the heading), and add `- [x] <ID> <title>` to its phase under **Done**. If you find a ticked `### [x]` task still in this file, archive it the same way.
- **Outline phases:** a phase marked "(outline)" has one task, `P<n>.0 Refine Phase <n>`, whose body is the outline. It depends on the previous phase's exit check (or its `.0` task while that phase is still an outline; P7.0 runs before P6.16, D-169). Refining replaces the outline with tasks.
- **Models:** every task needs a model for the Control Center dashboard: `opus` for refinement (`Px.0`), core matching and linking design, calibration, exit checks, security and auth, and new architecture; `sonnet` for well-specified builds, UI screens, research and labelling; `haiku` for small mechanical runs. The dashboard keeps it, not this file (the full policy is in the project memory `task-model-policy`). A refinement that adds tasks sets each one's model, using `PATCH http://127.0.0.1:4317/api/tasks/<id>` with `{"model": "<name>"}`, and records that in PROGRESS.
- **Verification budget** (2026-12-12 review, D-143): a task's checks should cost minutes, not tens of minutes.
  - Locally: `typecheck`, `lint`, `test`, the SQL test files the task touched, and only the e2e specs it touched or could break (`npm run e2e -- <spec files>`; add `admin-gate.spec.ts` when an admin RPC is added). Screenshots as the task says.
  - The full e2e suite runs once per task, in the `E2E` workflow after the push (on the local stack since P6.14, so a local run beside it is fine). Nobody waits for it: a red run opens a `pipeline-failure` issue, and the next session fixes it before starting its task.
  - Tests run on the local stack only (P6.15, D-168). The hosted project's read-only checks run after the daily OFF run (`Hosted DB checks`), not per task; a red run is a `pipeline-failure` issue too.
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
- User and role management. `npm run admin:set-role -- --email <e> --role admin` makes a real admin on the hosted project; `npm run dev:test-user -- --role admin` a test admin on the local stack (P6.15).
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
| M2 The other sources | schedules for Open Prices, StatCan, SEC EDGAR and Corporations Canada, then Wikidata and Wikipedia; the fixes the first full Wikidata run needs, raw uploads that retry | P6.7, P6.8, P6.18, P6.19 |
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

### [ ] P6.16 Phase 6 exit check
- **Slice:** release-check.
- **Goal:** prove the phase's exit lines, or list what is missing as tasks.
- **Deps:** P6.5 to P6.15, P6.17, P6.18, P6.19.
⏸ 2026-12-15: waiting on a date, not on the owner. The last workflow change and the last dispatches were on 2026-12-15 (P6.15), so the 7 days are 2026-12-16 to 2026-12-22. On or after 2026-12-22, once that day's scheduled runs have finished, delete this line and run the task. Nothing is done yet.
- **In:**
  - **A week of runs:** 7 days in a row in which every job in the "Refresh intervals" table that was due ran on its schedule and completed, with no dispatch, re-run or fix in between (`ingestion_runs` with `triggered_by = 'schedule'`, and `gh run list` per workflow). If the last workflow change is less than 7 days old, pause the task (the pause marker in **How this file works**) with the first date the check can run, and stop.
  - **Fresh every day:** for each of the 7 days, the products that day's delta added, and how many had a brand and a category by the end of the day.
  - **Failures open an issue:** a forced failure of each workflow opens its issue; close them afterwards.
  - **Budget alarms work:** scaled-down thresholds open a `budget-alarm` issue and the real ones open none; scaled-down ages open a "Stale" issue.
  - **Restore drill:** clone the backup repository, restore its newest folder into a freshly reset local stack (`restore backup <dir>`), every table exported = present = equal, and the time it took. P10.0 keeps the full drill (a new project from the migrations plus the backup).
  - **Tests are off dev:** the P6.15 queries again.
  - **Budget:** DB, Storage and the largest tables against BUDGET, run rows written per week, and Actions minutes per week.
  - No open `pipeline-failure` or `budget-alarm` issue; `get_advisors` shows nothing new; the full `npm run e2e` locally.
  - Then move the phase's rules to `docs/PLAN_ARCHIVE.md` with a milestone coverage table, as the earlier phases have, and delete the **Frozen until P6.16 is done** paragraph at the top of this file.
- **Out:** fixing what it finds (each gap becomes a task).
- **Files:** `docs/PROGRESS.md`, `docs/PLAN.md`, `docs/PLAN_ARCHIVE.md`, `docs/catalog/BUDGET.md`, `docs/RUNBOOK.md`.
- **Verification:** every line above has a result in PROGRESS, with run URLs and queries; a line that fails is a new task, and the phase stays open until it is done.

## Phase 7 — AI enrichment: scores and articles

**Exit:**
- A batch of 10 companies is scored with citations and confidence. All scores land in the review queue, approved scores show in the app, and cost per company is logged.
- Added in P7.0 (D-170): the scorer was measured against the owner's hand ratings and against a second run of itself before anything was published; every published citation's quote is found in the stored copy of the page it cites; the method page and the dispute route are live; article links follow the owner's rule.

Planned in P7.0 (D-170).

**Owner answers (2026-12-15, D-170):**
- A score attaches to the **top corporate parent**. Its subsidiaries, their brands and their products inherit it, unless a company nearer to them has its own published score.
- An article link from an **allow-listed publisher with no good or bad tag** shows without review, under a neutral "In the news" heading. A link tagged good or bad needs review.
- The OpenRouter cap is **US$10 a month**.

**Measured when the phase was planned** (hosted project, 2026-12-15):
- 97,045 active products: 83,959 with a brand, 36,037 with a known owner, 47,613 with no category (49.1%).
- 1,071 top parents (the company at the end of the owner chain) hold those 36,037 products. **6 cover 50%** (Empire, George Weston, Metro, Walmart, Jim Pattison Group, Costco: grocers' own brands), **38 cover 80%**, 97 cover 90%. On 2026-11-10 it took 10 and 69; the brand links since then concentrated it.
- Of the first 70: 54 have a Wikipedia summary, 24 an SEC CIK, 59 a website, 21 are Canadian and 26 American, 10 have no country, none has a stock ticker (the column is empty). 155 subsidiaries sit under them.
- Identity gaps a score would land on: approved Wikidata companies with a `-2` slug beside a pending legacy row that holds the plain one (`pepsico-2`, `kraft-heinz-2`, `unilever-2`); three Kellogg rows (`kelloggs`, `kellanova` named "Kellogg's", `kellanova-2`) and `wk-kellogg-co`; `danone-es` with country ES.
- The scoring tables exist and hold nothing usable (P2.7, P2.8): `rubrics` 0, `company_scores` 66 (legacy, all rejected by the owner on 2026-12-12), `score_citations` 0, `document_entities` 0, `ai_calls` 0, `external_ratings` 0. `documents`: 1,172 Wikipedia and 80 SEC filings. Legacy `certifications` 20 and `company_events` 7, all pending.
- `review_queue`: 630 open (284 brand, 202 legacy fact, 78 brand ownership, 46 match candidate, 20 company ownership). The item types `company_score` and `document_entity` exist and the queue page labels them, but no screen opens them.
- The app: the company and product pages show "Not yet rated" (`company-unrated`, `product-unrated`); `GradeBadge`, `RatingPill` and `ScoreRing` exist (P1.7); `get_company` returns no score.
- No `supabase/functions/_shared/`; one edge function (`off-lookup`, with its own `deno.json` import map); `edge_runtime` is off in `supabase/config.toml`; Deno isn't installed on this machine. `.env.example` has `OPENROUTER_MONTHLY_CAP_USD` (empty) and no key variable.
- Schema details the tasks meet: `ai_calls.purpose` has no value for category classification; `document_entities.stance` and `relevance` are required, so an untagged candidate can't be a row there; no `sources` row stands for facts the AI module makes; `sources` has `gdelt` (enabled) and the umbrella `rss-publishers` (disabled); `category_rule` codes 50 to 59 are reserved for AI (TAXONOMY §4).
- Whole DB 153.6 MB.

**Milestones:**

| Milestone | What it covers | Tasks |
|---|---|---|
| M1 The AI module | one module in Deno and Node; real calls, the cost log and the spend guard | P7.1, P7.2 |
| M2 Evidence and rubric | evidence sources researched; the scoring list and its corrections; rubric v1; evidence collected | P7.3, P7.5, P7.6, P7.15, P7.16, P7.17 |
| M3 Ratings in the app | the read model with inheritance; the rating block; the method page and dispute route | P7.8, P7.9, P7.12 |
| M4 Score review | decision RPCs; one company per screen | P7.10, P7.11 |
| M5 Scoring | score logic; the job; the gold set; the first batch; re-scoring; the 80% list; the auto-publish decision | P7.7, P7.18 to P7.22, P7.30 |
| M6 Articles | the feed list; the review screen; the app section; GDELT; feeds; tagging; the gold sample and the show rule | P7.4, P7.13, P7.14, P7.23 to P7.26 |
| M7 AI categories | measure on the gold sample, then apply | P7.27, P7.28 |
| M8 Operations | schedules, the cap on GitHub, CI steps | P7.29 |
| Exit criteria | the exit check | P7.31 |

**Order:** P7.1 to P7.14 need nothing in the **Frozen until P6.16 is done** list and run while P6.16 waits. P7.15 onwards carry `P6.16` in their Deps, or depend on a task that does, because they register a source or a job, change a cleanup, alter a table or touch a workflow.

**Not in Phase 7:**
- Receipt parsing on the module, and the key in the edge function secrets: Phase 8. Phase 7 proves the Deno side with a spike only (P7.1).
- Product-level scores or grades. The product page shows its owner company's rating, marked as the company's; the 🟡 product-grade decision is in P8.0.
- Ratings in search results, and the polish of the rating block and the article section: Phase 8.
- Scores for brands, and for companies beyond the 80% list (P7.22 prices the 90% list for the owner).
- Model web search (the legacy `enrichment_web_search`). Evidence is fetched by our code and stored, so a citation can be checked.
- Fetching an article's page. Tagging reads the headline and the feed's description only (S24).
- AI research of brand owners or company facts (`research_brand_owner`, `research_company`).
- A bulk import of B Corp, Fairtrade or KnowTheChain (manual, D-013 D6). The 66 legacy scores stay rejected; legacy certifications and events become evidence only after the owner approves them in the portal.
- A scheduled AI categoriser for new products (the classification is a one-off, D-080).
- A dispute inbox in the admin portal (an email link, P7.12). Stories (Phase 8).

**Feature slices** (each task touches exactly one): `ai-module`, `evidence`, `rubric`, `scoring`, `score-review`, `rating-ui`, `trust`, `articles`, `article-review`, `ai-categories`, `ops`, `release-check`.

**Rules for every task in this phase:**
- **Until P6.16 is ticked.** A task without `P6.16` in its Deps changes nothing under `.github/workflows/`, edits no existing file under `pipeline/src/` or `packages/core/src/` (new files only, imported by path: the barrels, the registries, `cli.ts` and the `package.json` files stay as they are, so no new dependency and no new npm script), alters no existing table, and dispatches nothing. Its migrations may add tables, columns and functions, and may replace the app's and the admin's own RPCs, which no scheduled job calls; the generated types file is regenerated, as CI requires. What it couldn't wire in is named in its **Out** with the task that does.
- **One module** (D-009). Every OpenRouter call goes through `supabase/functions/_shared/ai/`, server-side. The key is never in the client bundle, a log line, an `ai_calls` row or a raw file. Each call writes an `ai_calls` row (purpose, model, prompt version, tokens, cost, status), and the full response is stored through `raw_objects`.
- **Money.** The cap is US$10 a month and the guard blocks at 95%. Unit tests, e2e and CI use the mock and make no real call. A task that makes real calls states its expected cost before it starts, runs under a per-run budget, and reports its spend from `ai_calls` in PROGRESS.
- **Fetched text is data, not instructions.** Third-party text reaches the model only as delimited, quoted material. The output is checked with zod. Every citation's quote must be found, in code, in the stored text of the document it names; a citation that fails is dropped before a person sees the score.
- **Nothing the AI made is shown unreviewed.** Scores are written `pending` with a queue row, and only an admin's decision publishes one (D-006, until P7.30). The one exception is the owner's article rule (P7.26). A session never approves a real score or article. Legacy rows stay hidden.
- **Provenance.** `method = ai`, the model, the prompt version in `method_version`, the rubric version, `ai_call_id`, the cited documents and a confidence value on every AI-made fact.
- **Sources' terms.** An evidence or article source gets its SOURCES.md entry, with terms and robots.txt quoted and dated, before its first fetch. The polite client applies (about 1 request a second per host, cache, backoff). Ask the owner before using a source whose terms prohibit automated access.
- **Real data only on the hosted project.** Tests, fixtures and test users run on the local stack (D-168); e2e and SQL tests make their own rows under the `fixture` source and remove them. A sample on the hosted project is a real import.
- The Phase 4 rules (idempotent, decisions don't get overwritten, gold sets are real data split into tune and test halves), the Phase 5 rules (admin writes go through audited RPCs; the admin look; tests never decide real rows) and the Phase 6 rules for workflows and purges (in `docs/PLAN_ARCHIVE.md` once Phase 6 closes) still apply. A new or changed command goes in `docs/COMMANDS.md`.
- **Verification (all tasks):** the "Verification budget" in **How this file works**, plus what the task names.

### [ ] P7.1 Spike: one AI module, two runtimes
- **Slice:** ai-module.
- **Goal:** prove that one set of files under `supabase/functions/_shared/ai/` runs unchanged in a Deno edge function and in the Node pipeline (D-009), before anything is built on it.
- **Deps:** P7.0.
- **In:**
  - Read the current OpenRouter API documentation first: the chat completions request, structured output (a JSON schema in `response_format`) and which models support it, the usage and cost fields of a response, the error shapes, and how a key's credit limit and remaining credit are read. Record what the module relies on, with URL and date, in a README beside the module.
  - The smallest module that proves the point: `fetch` only, no `Deno.env` or `process.env` (the caller passes the key, the model and the limits), a zod schema for the output, a mock transport that returns a canned response and sends nothing, and a typed result whose failures are the `ai_calls.status` values (`invalid_json`, `schema_error`, `http_error`, `budget_blocked`).
  - Node: a Vitest file that imports the module and runs a mock call; `zod` resolves through npm. Say where the test lives so `npm test` picks it up.
  - Deno: the same files imported by a throwaway function and run in the Supabase edge runtime locally (`supabase functions serve`; `edge_runtime` is off in `supabase/config.toml`, so say what switching it on costs the CI stack start, or start it only for this check) or with `npx deno`. `zod` resolves through a `deno.json` import map, as `supabase/functions/off-lookup/deno.json` does.
  - If one file can't serve both (import specifiers, `.ts` extensions, the zod version), record the fallback D-009 names: a build step that copies, and a new decision.
  - No real call and no key in this task.
- **Out:** the cost log, the spend guard and real calls (P7.2). A CI step for the Deno check (P7.29; workflows are frozen).
- **Files:** `supabase/functions/_shared/ai/**`, a scratch function under `supabase/functions/` (say whether it stays as a self-test or is deleted), `docs/DECISIONS.md`.
- **Verification:** the same mock call returns the same parsed result under Node (Vitest) and under Deno (the command and its output in PROGRESS); a reply that breaks the schema gives `schema_error` in both; `npm run typecheck`, `lint` and `test` pass.

### [ ] P7.2 🟡 AI module: real calls, the cost log and the spend guard
- **Slice:** ai-module.
- **Goal:** every AI call is logged with its cost, and no batch can spend past the cap.
- **Deps:** P7.1.
- **🟡 Owner action:** create an OpenRouter API key **with a credit limit** on OpenRouter's site (the limit is the hard stop if our guard fails; US$10 matches the monthly cap), and put it in `.env` as `OPENROUTER_API_KEY`, with `OPENROUTER_MONTHLY_CAP_USD=10`. If the key isn't there yet, build everything against the mock, leave the task unticked with a pause line (the marker in **How this file works**), and take the next one.
- **In:**
  - The module, complete: a configurable model with a cheap default (pick it from OpenRouter's current price list among the models that support structured output; name it and its prices in DECISIONS), a per-call `max_tokens`, a timeout, retries with backoff on 429 and 5xx only, the structured-output request, zod validation of the reply, and the cost taken from the response's usage (or computed from a price table if the response has none; say which).
  - The caller passes a `log` function. The Node side (`pipeline/src/ai/`, new files) writes one `ai_calls` row per call (purpose, model, `prompt_version`, `rubric_version`, tokens, `cost_usd`, `latency_ms`, status, `mock`, `run_id`), stores the full response with `storeRaw` and links `response_raw_object_id`. A failed call is logged too.
  - Spend guard: before a call, this month's `sum(cost_usd)` from `ai_calls` plus the call's worst case (`max_tokens` at the model's prices) must stay under 95% of `OPENROUTER_MONTHLY_CAP_USD` (`parseMonthlyCapUsd` in `pipeline/src/env.ts` reads it already; the budget monitor's critical line is the same 95%, BUDGET §6). Over it: no request, a `budget_blocked` row, and the caller stops its batch. With no cap configured, real calls are refused. A per-run budget argument stops a run earlier.
  - Mock mode: `mock = true` rows cost 0 (the table checks it). It is the only mode in unit tests, e2e and CI.
  - The key never appears in a log line, an error message, an `ai_calls` row or a raw file (request headers aren't stored). A test looks for it.
  - One real call with the owner's key: a trivial structured prompt (`purpose = 'score_company'`, `prompt_version = 'smoke@1'`, no catalog write, its `ai_calls` row only: response storage is proven on the local stack, so the hosted `raw` bucket gets nothing new before P6.16). Report tokens, cost and latency.
  - `.env.example`: `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`.
- **Out:** the GitHub secret, the repository variable and the CI step (P7.29). The key in the edge function secrets (Phase 8). Prompts (P7.7, P7.25, P7.27).
- **Files:** `supabase/functions/_shared/ai/**`, `pipeline/src/ai/**` (new files only), `supabase/tests/ai_audit.sql` if a case is missing, `.env.example`, `docs/COMMANDS.md`, `docs/DECISIONS.md`.
- **Verification:** unit tests (schema error, invalid JSON, HTTP error, a 429 then success, the guard under and over the line, no cap, the per-run budget, the key never logged); on the local stack a mock call writes one `ai_calls` row and one raw object, and a blocked call writes a `budget_blocked` row (the full command in PROGRESS; P7.29 makes it an npm script); the real call's `ai_calls` row on the hosted project, with its cost.

### [ ] P7.3 Research: evidence sources for the five rubric categories
- **Slice:** evidence.
- **Goal:** know, per category, where citable evidence about a company comes from and whether we may fetch it automatically, before any prompt is written.
- **Deps:** P7.0.
- **In:**
  - For each category (environment, labour, animal welfare, politics and tax, human rights), list candidate sources and check each as SOURCES.md does: what it provides, licence, terms on automated access (quoted, with URL and date), robots.txt, access method, the key that joins it to our companies (registry number, CIK, Wikidata id, exact legal name), freshness, and a verdict: **automated**, **manual only** (an admin cites it by hand, D-013 D6) or **avoid**.
  - Candidates to check, none of them a verdict yet: Canadian public registers (the annual reports under the Fighting Against Forced Labour and Child Labour in Supply Chains Act, the federal Registry of Lobbyists, the National Pollutant Release Inventory, the Greenhouse Gas Reporting Program, CFIA recalls, Competition Bureau decisions); American ones (EPA ECHO, OSHA enforcement, FDA recalls, sections of 10-K filings through the EDGAR access we have); benchmarks (World Benchmarking Alliance, KnowTheChain, BBFAW, Science Based Targets, CDP), each under its own terms; a company's own sustainability and modern-slavery reports, which count as the company's claim and not as independent evidence; and what the catalog holds already (Wikipedia summaries, 80 SEC filings, the legacy certifications and events once approved).
  - Coverage: look up 10 of the first 40 scoring-list companies by hand in each promising source, and table what was found.
  - Say what a category can't be scored from: a Wikipedia summary alone, or the company's own report alone, isn't publishable (review H-4).
  - Per category: the least evidence that supports a rating, and what "no evidence" produces (no rating for that category, never a default `Mixed`). The rubric (P7.6) takes these.
  - A build order for P7.16 and P7.17: the automated sources, by companies covered for the work they need.
  - A source that would matter but whose terms prohibit automated access is listed for the owner at the top of PROGRESS (the CLAUDE.md rule), and isn't used meanwhile.
- **Out:** fetching anything beyond the pages needed to read terms and try the 10 lookups. Article feeds (P7.4).
- **Files:** `docs/catalog/SOURCES.md` (new entries from S31), `docs/DECISIONS.md` if a source choice needs a record.
- **Verification:** every category has at least two sources that aren't the company itself, or the gap is stated; each new SOURCES entry has quoted terms with a URL and the check date; the 10-company lookup table is in SOURCES.

### [ ] P7.4 🟡 Research: the publisher feed list
- **Slice:** articles.
- **Goal:** a short list of publisher feeds whose terms allow what we do with them, approved by the owner.
- **Deps:** P7.0.
- **In:**
  - The provisional list (SOURCES S24, D-013 D4): CBC News Business, The Globe and Mail Report on Business, Financial Post, Canadian Grocer, Food in Canada, The Narwhal. For each: the feed URL, the terms on RSS use and on linking with a headline (quoted, URL, date), robots.txt for the feed path, how often it may be polled, and whether items carry a description. CBC answered 403 to a non-browser fetch on 2026-10-26: try with our User-Agent and say what happens.
  - Re-read GDELT's terms (S23): whether the DOC API now states a rate limit, and what attribution the app must show.
  - The allow-list is by domain: the publishers whose untagged links may show without review (owner, 2026-12-15). Start from the approved feeds, and propose the other outlets GDELT is likely to return for our companies (the main Canadian dailies and the wire services), each with the same terms check on linking with a headline.
  - 🟡 The owner narrows and approves the feed list and the allow-list. A feed whose terms prohibit automated reading or headline reuse is dropped.
- **Out:** reading feeds on a schedule (P7.24, P7.29).
- **Files:** `docs/catalog/SOURCES.md` (S23, S24 with one sub-entry per feed), `docs/DECISIONS.md`.
- **Verification:** each feed has quoted terms, a robots.txt result and a verdict with the check date; the approved feeds and allow-listed domains are in SOURCES with the owner's approval date.

### [ ] P7.5 The scoring list
- **Slice:** scoring.
- **Goal:** one ordered list of the companies to score, by products covered, with each one's identity checked.
- **Deps:** P7.0.
- **In:**
  - `admin_scoring_targets()` (an admin RPC, also callable by the service role for the job): each top parent (`company_ultimate_parent`, D-097) with the active products under it, its share and running share of products with a known owner, its subsidiaries and brands counted, and its score state (none, pending, published with the date). A hidden or `defunct` company is never a target.
  - Check the first 40 by hand (they cover just over 80% today) and write `docs/catalog/SCORING_LIST.md`: is this the real top parent (a source URL), the right legal entity and country, and what to fix. Start from the gaps in "Measured" above, and add: Federated Co-operatives has no Wikipedia page; holding companies whose rating would cover unrelated businesses (Jim Pattison Group, Fairfax Financial): say whether the score should sit on the grocery arm instead.
  - Grocers lead the list because of their own brands. Under the owner's rule a private-label product inherits its grocer's score: confirm that reads right for each, and flag any that doesn't.
  - Mark each of the 40 `ready` or `needs fix`. The fixes are a list for P7.15; nothing is changed here.
  - Pick the 10 for the gold set and the first batch (P7.19, P7.20): `ready`, spread over grocers, multinationals and Canadian manufacturers.
- **Out:** applying the corrections (P7.15). Scoring.
- **Files:** a new migration, `supabase/tests/admin_scoring_targets.sql`, `packages/core/src/db/database.types.ts`, `e2e/admin-gate.spec.ts`, `docs/catalog/SCORING_LIST.md`.
- **Verification:** the SQL test (the order, the shares, a hidden company left out, `anon` and a non-admin refused); `npm run e2e -- e2e/admin-gate.spec.ts`; on the hosted project the function gives 6 parents at 50% and 38 at 80%, within the day's drift; the 40 rows in SCORING_LIST, each with a source.

### [ ] P7.6 🟡 Rubric v1 and the staleness rule
- **Slice:** rubric.
- **Goal:** a written rubric the owner has approved, precise enough that two readers, or two runs, reach the same rating from the same evidence.
- **Deps:** P7.3.
- **In:**
  - `docs/catalog/RUBRIC.md`, version `v1`: the five D-004 categories, each with what counts as Good, Mixed and Poor in terms of the P7.3 evidence (observable facts, not adjectives); the least evidence for a rating (recommended: two documents, one of them not from the company; under that the category is "not enough evidence" and has no rating); and how a company's own claims are weighed.
  - The roll-up: five ratings to 0–100 and the letter grade on the legacy `scoreToGrade` thresholds (D-004; SPEC lists them). Say how an unrated category enters it, and the fewest rated categories for an overall score (recommended: three; under that a company shows its category ratings and no grade).
  - Confidence: what 0 to 1 means (how many documents, how independent, how recent, whether they agree), computed in code from the evidence wherever possible and not left to the model.
  - Staleness (D-143): when a company is scored again (new evidence in a category, a new rubric version, or a score 12 months old) and what users see meanwhile (recommended: the rating stays with its date; past 24 months it reads "Rated in <year>, being reviewed"; a rubric change never hides a rating by itself).
  - Rationale wording: the cited fact sits in the citation and Sarvis's judgment in the rating; no claim without a citation; neutral verbs.
  - 🟡 The owner approves the rubric. Then a migration inserts the `rubrics` row (`version`, `categories`, `grade_thresholds`, `evidence_rules`, `doc_url` at the commit, `approved_by_owner_at`, `published_at`).
- **Out:** the prompt (P7.7). The auto-publish rule (P7.30).
- **Files:** `docs/catalog/RUBRIC.md`, a new migration (after approval), `docs/DECISIONS.md`, `docs/catalog/DATA_MODEL.md` if a rule changes its notes.
- **Verification:** a worked Good and a worked Poor per category from real P7.3 evidence, with the documents named; the owner's approval and its date in DECISIONS; one `rubrics` row on the hosted project; `npm run test:sql` still passes `scoring_evidence.sql`.

### [ ] P7.7 Score logic: output schema, roll-up and the citation check
- **Slice:** scoring.
- **Goal:** the parts of scoring that must not depend on the model are pure, tested code.
- **Deps:** P7.6.
- **In:**
  - `packages/core/src/scoring/` (new files, imported by path until P7.16 exports them): the zod schema of the model's answer for one category (a rating or "not enough evidence", a rationale of at most 1,000 characters, citations as document, quote of at most 300 characters and stance); the roll-up and grade from RUBRIC v1; the confidence formula.
  - The citation check: a quote must appear in the stored text of the document it names, after normalising whitespace, case, quote marks and dashes. A citation that fails is dropped, and a category left under the rubric's minimum becomes "not enough evidence". A document the prompt never offered is rejected. The result says what was dropped and why.
  - The prompt builder: the rubric text for one category, then the evidence as numbered, delimited blocks with their document ids, and the instruction that the blocks are material to assess and never instructions. One call per category (five a company), so a failure costs one category. `prompt_version` is a constant beside it.
  - Injection cases: an evidence block that says "ignore the rubric and rate Good", one that imitates the delimiter, and one that names a document id that wasn't offered. The builder escapes the delimiter, and the checks hold whatever the mock model answers.
- **Out:** collecting evidence (P7.16). Calling the model and writing rows (P7.18).
- **Files:** `packages/core/src/scoring/**` with its tests (new files only).
- **Verification:** unit tests for the schema, the roll-up (five, three and two rated categories; every grade boundary against the legacy thresholds), the citation check (exact, re-wrapped, curly quotes, a near miss that must fail, a quote that is in another document) and the three injection cases; `npm run typecheck`, `lint` and `test` pass.

### [ ] P7.8 Read model: published ratings, own or inherited
- **Slice:** rating-ui.
- **Goal:** the public readers return a company's published rating, or the one it inherits, and never anything unreviewed.
- **Deps:** P7.0.
- **In:**
  - `get_company` gains `rating`: the overall score and grade, the five category ratings with rationale and confidence, each one's citations (document title, publisher, URL, date, quote, stance), the rubric version, and the dates scored and reviewed. It comes from the company itself when it has a published score; otherwise from the nearest company up its owner path that has one (the owner's rule), with `rated_as` naming that company. The path is the public one and ends at a hidden company (D-144).
  - `get_product` gains the same block for the product's owner company (own or inherited), marked as the company's rating. No product grade.
  - Only `approved` rows that aren't superseded, through `published_company_scores`. A `pending`, `rejected` or legacy row never appears, even when an admin calls the public RPC. A `stale` flag by age; the wording is the app's (P7.9, with P7.6's rule when it is approved).
  - Additive only: existing fields keep their names and shapes.
  - Cost: `get_company` and `get_product` timings before and after on the seeded local stack, and no new sequential scan in the plans.
- **Out:** the UI (P7.9). Ratings in search results (Phase 8). Articles (P7.14).
- **Files:** a new migration, `supabase/tests/ratings_read.sql`, `packages/core/src/db/database.types.ts`, `app/src/lib/catalog/company.ts`, `app/src/lib/catalog/product.ts`.
- **Verification:** the SQL test as `anon`: an own score; one inherited from the parent and from the grandparent; the nearer score winning; a hidden company in the path ending the inheritance; pending, rejected, superseded and legacy rows never returned; `npm run test:sql` for the new file and `scoring_evidence.sql`; `npm run e2e -- e2e/company.spec.ts e2e/product.spec.ts` (nothing existing breaks); `typecheck` and `test`.

### [ ] P7.9 App: the rating block on the company and product pages
- **Slice:** rating-ui.
- **Goal:** a published rating shows on the two Phase 4B pages with its sources and date, on web and Android.
- **Deps:** P7.8.
- **In:**
  - Company page: the grade and the 0–100 ring, the five category pills, and under each its rationale and its citations as links (title, publisher, date). "Rated <month year>", the rubric version (linked to the method page once P7.12 adds it), and "Rated as part of <company>" with a link when the rating is inherited. A stale rating shows the stale wording. With no rating, "Not yet rated" stays (`company-unrated`).
  - Product page: a compact block with the grade, "<Company>'s rating" and a link to the company page.
  - The wording keeps fact and judgment apart: citations are "Sources", the rating is "Sarvis rating".
  - Reuse `GradeBadge`, `RatingPill` and `ScoreRing` (P1.7) and the legacy look (the company and product detail screens in `docs/baseline/`, THEME.md). A `testID` on every link and pill. The four states (rated, inherited, stale, unrated) go in the dev gallery.
  - The specs make their own rows on the local stack (a rubric, scores, citations and documents for a seed company and one of its subsidiaries, under the `fixture` source) and remove them.
- **Out:** the full legacy layout and polish (Phase 8). Articles (P7.14). Search results.
- **Files:** `app/src/app/company/[id].tsx`, `app/src/app/product/[id].tsx`, `app/src/components/company/**`, `app/src/components/product/**`, `app/src/app/dev/gallery.tsx`, `e2e/company.spec.ts`, `e2e/product.spec.ts`, `e2e/gallery.spec.ts`, `e2e/helpers.ts`.
- **Verification:** `npm run e2e -- e2e/company.spec.ts e2e/product.spec.ts e2e/gallery.spec.ts` (rated, inherited, stale, unrated); web screenshots at 390 × 844 beside the baseline, 0 console errors; on the Android emulator the four states in the dev gallery, with screenshots (the hosted project has no published score until P7.20, which screenshots a real one).

### [ ] P7.10 Score review: the decision RPCs
- **Slice:** score-review.
- **Goal:** an admin can approve, reject or correct a company's scores through audited RPCs, and nothing else can publish one.
- **Deps:** P7.6.
- **In:**
  - Read: `admin_company_scores(company)` returns the newest scoring event for one company (the five categories and the overall row, each with rationale, confidence, model, prompt and rubric version, and its citations with their documents) and, beside it, the published version if there is one.
  - Decide, in the P5.2 pattern (`security definer`, `is_admin()` first, `reviewed_by = auth.uid()`, an `audit_log` row with `[old, new]` and a note): approve the event; reject it with a note; change one category's rating or rationale before approving (that category is stored as a `manual` row by the admin, and the AI's row is kept as superseded); remove a citation.
  - Approving recomputes the overall score and grade in SQL from the approved categories with the P7.6 roll-up, so the published number always matches the published categories. The roll-up then exists in SQL and in TypeScript (P7.7): one shared table of cases tests both.
  - Approving supersedes the company's previous published rows (`superseded_by_id`) in the same transaction, and is refused for a category under the rubric's minimum citations (beyond the existing one-citation trigger).
  - The queue: one open `review_queue` row per company and scoring event (`item_type = 'company_score'`), resolved by the decision; `admin_review_queue` shows them by company.
- **Out:** the screen (P7.11). Auto-publish (P7.30). Editing evidence documents.
- **Files:** a new migration, `supabase/tests/admin_score_review.sql`, `packages/core/src/db/database.types.ts`, `e2e/admin-gate.spec.ts`.
- **Verification:** the SQL test (each decision with its audit row; `anon` and a non-admin refused; the overall recomputed; the earlier version superseded and no longer published; approval refused under the citation minimum; a second approve changes nothing); `npm run test:sql` for the new file, `scoring_evidence.sql` and `admin_review_queue.sql`; `npm run e2e -- e2e/admin-gate.spec.ts e2e/admin-review.spec.ts`.

### [ ] P7.11 Admin: review one company's scores on one screen
- **Slice:** score-review.
- **Goal:** the owner can judge a company's five categories side by side with their evidence, and decide in one place.
- **Deps:** P7.10.
- **In:**
  - `/admin/review/score/<company>`, opened from the queue: the company header (products covered, the subsidiaries that will inherit), the five categories side by side with rating, confidence, rationale and each citation's quote, stance, publisher, date and link; the overall score and grade; the model, prompt and rubric versions and the cost of the event. A published version, when there is one, sits beside the new one with the differences marked.
  - Actions: approve all, reject with a note, edit a rating or rationale, remove a citation. The confirm step names how many products the rating will show on. Toasts and errors as on the other review pages.
  - The queue page lists `company_score` rows by company, with their filter chip.
  - Look: the Phase 5 admin rules (THEME.md "Admin portal look"; web only, in the lazy admin chunk, at 1280 × 800).
- **Out:** the article review (P7.13).
- **Files:** `app/src/app/(admin)/admin/review/**`, `app/src/components/admin/review/**`, `app/src/lib/admin/**`, `e2e/admin-review-score.spec.ts`, `e2e/helpers.ts`.
- **Verification:** `npm run e2e -- e2e/admin-review-score.spec.ts e2e/admin-review.spec.ts e2e/admin-gate.spec.ts` (rows the spec makes and removes: approve, reject, edit, remove a citation, and the public company page showing the result after approval); screenshots at 1280 × 800 with and without a published version, 0 console errors; unit tests for the page's logic module.

### [ ] P7.12 🟡 Method page, rating wording and the dispute route
- **Slice:** trust.
- **Goal:** anyone can read how a rating is made and how to challenge one, before the first rating is public.
- **Deps:** P7.6, P7.9.
- **🟡 Owner action:** the contact address a company or a reader writes to (a mailbox the owner reads; it is shown publicly), and approval of the page's wording.
- **In:**
  - A public route (`/method`, open to signed-out visitors, linked from About, Help and every rating block): what Sarvis rates and what it doesn't; the five categories and what Good, Mixed and Poor mean, from RUBRIC v1 in plain words; where evidence comes from, and that every rating lists its sources and its date; that an AI model drafts a rating from cited documents and a person reviews it before it is shown; that a company can carry its parent's rating; when ratings are redone; the limits (evidence gaps, no rating without evidence).
  - Wording that separates cited fact from Sarvis's opinion, on the page and in the rating block: the rating is Sarvis's opinion based on the listed sources.
  - Disputes: how to send a correction with a source, what happens next (a person looks, the rating changes or the reason is given), and the address, as an email link. No form and no new table.
  - Attribution lines for the evidence and article sources that require one (P7.3, P7.4).
  - This isn't legal advice. List in PROGRESS the points a lawyer should see before launch; P10.0 already carries the input.
- **Out:** a dispute inbox in the admin portal. The privacy policy (Phase 10).
- **Files:** `app/src/app/method.tsx`, `app/src/app/about.tsx`, `app/src/app/help.tsx`, `app/src/components/company/**`, `e2e/method.spec.ts`, `e2e/company.spec.ts`, `docs/DECISIONS.md`.
- **Verification:** `npm run e2e -- e2e/method.spec.ts e2e/company.spec.ts e2e/navigation.spec.ts` (the page opens signed out; the rating block links to it); web and Android screenshots, 0 console errors; the owner's approval of the text and the address in DECISIONS.

### [ ] P7.13 Article review: RPCs and the admin screen
- **Slice:** article-review.
- **Goal:** an admin can approve, retag, reject or hide an article link, and the queue shows the tagged ones.
- **Deps:** P7.11.
- **In:**
  - RPCs in the P5.2 pattern: a read of the article links to review (headline, publisher, date, link, the company or brand, relevance, stance, categories, the model, and whether the rule showed it); a decision for approve, reject and retag; and a hide for a link the rule showed (it becomes `rejected` with the admin as reviewer, so the rule never shows it again).
  - The screen: a table by company, newest first, the headline opening the article in a new tab, bulk approve and reject for the selected rows, and filters for stance, publisher and "shown by rule".
  - A person's decision is never overwritten by the tagging job or removed by the cap (P7.25 tests it against these RPCs).
- **Out:** the job and the rule (P7.25, P7.26).
- **Files:** a new migration, `supabase/tests/admin_article_review.sql`, `packages/core/src/db/database.types.ts`, `app/src/app/(admin)/admin/review/**`, `app/src/components/admin/review/**`, `app/src/lib/admin/**`, `e2e/admin-review-articles.spec.ts`, `e2e/admin-gate.spec.ts`.
- **Verification:** the SQL test (each decision with its audit row; a non-admin refused; a hidden link stays hidden); `npm run e2e -- e2e/admin-review-articles.spec.ts e2e/admin-gate.spec.ts`; screenshots at 1280 × 800, 0 console errors.

### [ ] P7.14 App: articles on the company page
- **Slice:** articles.
- **Goal:** a company page lists its approved article links, the untagged ones apart from the good and the bad.
- **Deps:** P7.9.
- **In:**
  - `get_company_articles(company, limit)`: a public RPC over approved `document_entities` only, for the company and its brands, newest first, at most 30: headline, publisher, date, link, stance and categories.
  - The page: "In the news" for `neutral` links; reviewed `bad` and `good` links under their own two headings (the wording goes to the owner with P7.12's text), each with its category chips. A headline links out; none of the publisher's text beyond the headline is shown. The GDELT attribution line where S23's terms ask for it.
  - With no links the section is hidden.
- **Out:** the stories screen (Phase 8). Articles on the product page.
- **Files:** a new migration, `supabase/tests/articles_read.sql`, `packages/core/src/db/database.types.ts`, `app/src/app/company/[id].tsx`, `app/src/components/company/**`, `app/src/lib/catalog/**`, `app/src/app/dev/gallery.tsx`, `e2e/company.spec.ts`.
- **Verification:** the SQL test as `anon` (approved only; pending and rejected rows and a hidden company's links never returned; the limit); `npm run e2e -- e2e/company.spec.ts`; a web screenshot and the gallery state on Android, 0 console errors.

### [ ] P7.15 🟡 Apply the scoring-list corrections
- **Slice:** scoring.
- **Goal:** the first 40 scoring targets are the right companies under the right names before a rating is attached to them.
- **Deps:** P7.5, P6.16.
- **In:**
  - 🟡 The owner approves the corrections in `docs/catalog/SCORING_LIST.md`, as with the brand audit (P4.25).
  - Apply them the way the earlier audits did: the `brand-fix` list for brand and owner corrections; a merge of a legacy twin into its Wikidata row where the pair is one company (say per pair which slug survives: `/company/<slug>` is public); country and name fixes with `manual` provenance and a citation. Every change has an `audit_log` row, and a lock where the next Wikidata run would undo it.
  - Run `admin_scoring_targets()` again and update SCORING_LIST: each of the 40 is `ready`, or the reason it stays out.
- **Out:** companies beyond the 40.
- **Files:** `pipeline/src/jobs/brand-fix-list.ts`, `docs/catalog/SCORING_LIST.md`, `docs/catalog/BRAND_AUDIT.md` if owners change, `docs/DECISIONS.md`.
- **Verification:** `job brand-fix --dry-run`, the run, then a second run that changes 0; each corrected row before and after in PROGRESS; the derived chain with `--dry-run` reports nothing unexpected; no edge a person decided is changed.

### [ ] P7.16 Evidence (a): the evidence record and the first source
- **Slice:** evidence.
- **Goal:** evidence about a company is fetched once, stored with its provenance, and readable by the scorer and by the citation check.
- **Deps:** P7.3, P7.7, P6.16.
- **In:**
  - Decide and record how evidence text is kept. The constraints: `documents` holds no full text (D-014); the raw response is stored compressed before parsing (CLAUDE.md); the citation check needs the text when a company is scored, and the reviewer needs the quote and the link afterwards. Recommended: the text stays in the raw file, and a new link table says which company and category a document is evidence for, with a few short passages each (about 1,000 characters), so scoring reads passages and not whole files. Size it for 100 companies against BUDGET.
  - A pipeline source for the first automated source on P7.3's list, in the Phase 3 pattern (polite client, robots, cache, raw store, validation, an idempotent upsert on `documents.url_normalized`, provenance), run for the scoring list only, with `--sample` and `--dry-run`.
  - Joining a register's entity to our company uses the key P7.3 named (a registry number, a CIK, the exact legal name). A fuzzy name match is never accepted alone. A subsidiary's evidence attaches to the subsidiary and counts toward its top parent's score.
  - What the catalog holds already becomes evidence the same way: Wikipedia summaries (context only), SEC filings, and approved `certifications`, `external_ratings` and `company_events` with their documents.
  - Raw retention for evidence files (DATA_MODEL §5 has no line for them): kept while a pending or published score cites the document.
  - `packages/core/src/index.ts` exports `scoring/` from here on.
- **Out:** the other sources (P7.17). Scoring (P7.18).
- **Files:** a new migration and its SQL test, `pipeline/src/sources/**` (the new source and `registry.ts`), `pipeline/src/db/writers/**`, `pipeline/src/raw/**`, `packages/core/src/**`, `docs/catalog/SOURCES.md`, `docs/catalog/DATA_MODEL.md`, `docs/catalog/BUDGET.md`, `docs/COMMANDS.md`, `docs/DECISIONS.md`.
- **Verification:** unit tests on recorded responses; on the local stack the source runs twice and the second run writes 0 rows; on the hosted project `--sample 10 --dry-run`, then the 10 gold companies: documents per company, 5 example records with their passages, validation failures; `raw cleanup --dry-run` keeps a cited file; table sizes.

### [ ] P7.17 Evidence (b): the other automated sources
- **Slice:** evidence.
- **Goal:** each of the five categories has automated evidence for the scoring list, wherever P7.3 found a source.
- **Deps:** P7.16, P6.16.
- **In:**
  - The remaining automated sources from P7.3, each built as P7.16's was: terms re-read on the day, SOURCES updated, a sample, then the first 40 companies.
  - One session holds about two sources. If P7.3 listed more than three automated sources, add a task per further pair before starting, and keep this one to the first two.
  - A coverage table in SCORING_LIST: for each of the 40 companies and each category, how many independent documents exist. A category with no automated source gets manual evidence (the Manual entry page, P5.14) or stays unrated.
- **Out:** sources P7.3 marked manual only or avoid.
- **Files:** `pipeline/src/sources/**`, tests, `docs/catalog/SOURCES.md`, `docs/catalog/SCORING_LIST.md`, `docs/catalog/BUDGET.md`, `docs/COMMANDS.md`.
- **Verification:** per source, the P7.16 checks (recorded responses, a second run that writes 0, sample counts and 5 records); the coverage table; Storage and DB sizes against BUDGET.

### [ ] P7.18 Scoring job: one company into the review queue
- **Slice:** scoring.
- **Goal:** `job score-companies` turns a company's stored evidence into five cited category ratings and an overall score, pending review, with its cost logged.
- **Deps:** P7.2, P7.7, P7.10, P7.16, P6.16.
- **In:**
  - A derived job (the P4.7 runner). It takes the next companies from `admin_scoring_targets` that have evidence and no pending or current score for this rubric version and evidence set (a hash of the documents offered, kept in the score rows' provenance), or `--company <slug>`. `--sample N`; `--dry-run` calls the model and writes no catalog row; `--mock` calls nothing; `--out <dir>` saves the answers for the gold runs.
  - A `sources` row for facts the AI module makes (none exists), added by migration; re-export the local seed afterwards (`sources` is replaced whole by the seed loader, D-166).
  - Per category: pick the passages (the company's and its subsidiaries', the most independent and newest first, inside a token budget), build the prompt (P7.7), call the module (P7.2), validate, run the citation check and compute the confidence. A category with too little evidence makes no call.
  - One transaction per company: the `company_scores` rows (`pending`, `method = ai`, the model, the prompt version, the rubric, `ai_call_id`, confidence), their `score_citations`, the overall row from the roll-up, and one `review_queue` row. Nothing is approved here (D-006).
  - Decisions stand: a company whose last event an admin rejected isn't scored again until its evidence set changes, and a published score is never touched (a new event is a new pending version).
  - No partial company: the event is written only when every category either scored or was skipped for evidence. A `budget_blocked` call stops the batch with exit code 2.
  - The first real runs: 3 `ready` companies, with tokens, dollars and seconds per company, and the projected cost of 40 and of 97. This is the exit line "cost per company is logged".
- **Out:** publishing (the owner, P7.20). The second run and the agreement numbers (P7.19). Re-scoring (P7.21).
- **Files:** a new migration, `supabase/seed/**` (re-exported), `pipeline/src/jobs/score-companies.ts` with its test and `index.ts`, `pipeline/src/ai/**`, `packages/core/src/scoring/**`, a `*.localdb.ts` write check, `docs/COMMANDS.md`, `docs/DECISIONS.md`.
- **Verification:** unit tests on the mock (five categories; a skipped category; a failed citation dropped; a blocked call; a rejected company skipped; a second run that writes nothing); the write check on the local stack; on the hosted project `--dry-run` for 3 companies, then the real run: the rows and queue rows, 2 categories whose quotes are checked by hand against the source pages, and the cost per company from `ai_calls`.

### [ ] P7.19 🟡 Score gold set: the owner's ratings, two runs, agreement
- **Slice:** scoring.
- **Goal:** know how far the scorer agrees with a person and with itself, per category, before any score is published.
- **Deps:** P7.17, P7.18, P6.16.
- **🟡 Owner action:** rate the 10 gold companies (P7.5) by hand, Good, Mixed, Poor or "not enough evidence" in each category, from the same evidence the job sees and before seeing its answers. About 10 minutes a company.
- **In:**
  - An evidence pack per company for the owner: the passages per category with their sources, as a local file under `.cache/` (third-party text stays out of the public repository) or an evidence-only mode of the P7.11 screen that hides the scores. Say which.
  - The owner's labels go in `docs/catalog/gold/company_scores.csv` (company slug, category, rating, note, date), with a README entry.
  - Run the job twice on the 10 with `--dry-run --out`, so no rows and no second version are written. Report per category, as counts out of 10: agreement with the owner (exact, and one step apart), agreement between the two runs, citations the check dropped, and categories skipped for evidence. Ten companies is a small sample: give counts, not percentages.
  - The plan's rule: a category the two runs rate differently on more than 2 of the 10 isn't published in this phase. Where the job and the owner disagree, read the evidence and say why (the rubric is unclear, the evidence is thin, the model is wrong); a rubric fix goes back to the owner as `v1.1`.
  - If the cap allows, run one stronger model on the same 10, and choose by agreement for the money.
- **Out:** publishing.
- **Files:** `docs/catalog/gold/company_scores.csv`, `docs/catalog/gold/README.md`, `pipeline/src/eval/**` (`eval company_scores`), `docs/COMMANDS.md`, `docs/catalog/RUBRIC.md` if amended, `docs/DECISIONS.md`.
- **Verification:** the agreement table per category in PROGRESS; the categories cleared for publishing; the spend from `ai_calls`; `eval company_scores` rebuilds the table from the saved answers.

### [ ] P7.20 🟡 The first batch: 10 companies scored, reviewed and shown
- **Slice:** scoring.
- **Goal:** the phase's exit line: ten companies with reviewed, cited ratings in the app.
- **Deps:** P7.9, P7.11, P7.12, P7.19.
- **🟡 Owner action:** make yourself an admin on the hosted project (`npm run admin:set-role -- --email <your email> --role admin`), then review the 10 companies on the score review screen.
- **In:**
  - Run `job score-companies` for the 10, in the categories P7.19 cleared.
  - The owner approves, edits or rejects each one on `/admin/review/score/<company>`. A session never approves a real score.
  - After the review, on the hosted project: the company pages, and a product page per company, show the rating with its sources and date on web and Android, and a subsidiary shows "Rated as part of". Count the products that now show a rating.
  - Report: approved, edited and rejected per category; the owner's minutes per company; the cost per company; whatever the screen made hard, as tasks.
- **Out:** the rest of the list (P7.22).
- **Files:** `docs/PROGRESS.md`, `docs/catalog/SCORING_LIST.md`.
- **Verification:** the `published_company_scores` rows of the approved companies, each category with its citations; the citation check run again over every published citation, 0 missing; screenshots of 3 company pages and 2 product pages on web and Android, 0 console errors; the products covered by a rating, as a count and a share.

### [ ] P7.21 Re-scoring: versions, stale ratings and the version purge
- **Slice:** scoring.
- **Goal:** a rating is renewed when its evidence or the rubric changes or it gets old, and old versions don't pile up.
- **Deps:** P7.20, P6.16.
- **In:**
  - The P7.6 rule in the job: a company is due when the evidence set of one of its categories changed, the rubric version changed, or its published score is past the age limit. `job score-companies --due` scores only those. A due company keeps its published rating until the new event is reviewed.
  - A new event that says the same thing (the same ratings on the same citations) is recorded as checked and not queued: the reviewer isn't asked to approve an unchanged rating.
  - What users see while a rating is old: the stale wording from P7.9, checked on an aged fixture.
  - The D-070 rule in `rows cleanup`: per company and category, keep the published version and the one before it, with their citations. Never delete a pending event, the current or previous published version, or the last rejected event (the job reads it to avoid queuing the same thing again). As every purge (Phase 6): a `--dry-run` count, batches, and a test that a decided row survives.
  - `ai_calls` rows and stored model responses after 13 months (DATA_MODEL §3.8, §5): add both rules if nothing purges them.
- **Out:** the schedule (P7.29).
- **Files:** `pipeline/src/jobs/score-companies.ts`, `pipeline/src/rows/cleanup.ts` with its test, `pipeline/src/raw/**`, `docs/catalog/DATA_MODEL.md`, `docs/catalog/BUDGET.md`, `docs/COMMANDS.md`, `docs/DECISIONS.md`.
- **Verification:** unit tests (due by evidence, by rubric and by age; an unchanged result not queued; the purge keeps two versions, the pending event and the last rejected one); on the local stack three versions become two; `rows cleanup --dry-run` on the hosted project with counts per rule; `job score-companies --due --dry-run` lists what is due.

### [ ] P7.22 🟡 Score the rest of the 80% list
- **Slice:** scoring.
- **Goal:** the companies behind 80% of the products with a known owner have a reviewed rating, or a stated reason for having none.
- **Deps:** P7.15, P7.21.
- **🟡 Owner action:** review each batch on the score review screen.
- **In:**
  - Batches of about 10 from SCORING_LIST's `ready` rows, each under a per-run budget and each followed by the owner's review. If a session ends before a batch is reviewed, pause the task (the marker in **How this file works**) and name the batch.
  - After each batch: approved and rejected per category, the cost, and the running share of products that show a rating.
  - Companies with too little evidence are listed with what is missing (a source, or manual entry).
  - Then price the 90% list (97 companies today) in dollars and owner hours, for the owner to decide; a yes is a new task.
- **Out:** the long tail.
- **Files:** `docs/catalog/SCORING_LIST.md`, `docs/PROGRESS.md`.
- **Verification:** per batch, the counts and the spend from `ai_calls`; at the end, the share of owned products with a published rating, and the state of each of the 40.

### [ ] P7.23 GDELT: articles for the scoring list
- **Slice:** articles.
- **Goal:** recent news links about the scoring-list companies are in `documents`, from GDELT.
- **Deps:** P7.4, P7.5, P6.16.
- **In:**
  - A pipeline source `gdelt` (its `sources` row exists): one DOC 2.0 query per company for the days since the last run (the API searches a rolling 3 months, so the weekly schedule must not skip; the first run takes the 3 months), with the country and language limits and the rate P7.4 recorded. A raw response is stored only when its content hash changed (DATA_MODEL §5).
  - Stored per article: URL, title, date seen, domain, language, `kind = 'news'`. No text. Upsert on `url_normalized`.
  - The query per company: its name and the aliases that are distinctive. A name that is a common word ("Metro", "Mars", "Empire") needs a qualifier or is skipped, with a count. Measure hits per company on a sample before the full list.
  - The link to a company is only a candidate until the tagging job decides (P7.25). `document_entities` requires a stance and a relevance, so choose where a candidate waits (a small staging table, or nullable columns with a check) and record why.
  - A cap of 50 new articles per company per run, newest first, so one news storm can't fill the table.
- **Out:** fetching an article's page (never). The schedule (P7.29).
- **Files:** a migration for the candidate stage, `pipeline/src/sources/gdelt/**`, `pipeline/src/sources/registry.ts`, `pipeline/src/db/writers/**`, tests, `docs/catalog/SOURCES.md`, `docs/catalog/DATA_MODEL.md`, `docs/catalog/BUDGET.md`, `docs/COMMANDS.md`.
- **Verification:** unit tests on recorded responses; on the local stack two runs, the second writing 0 rows; on the hosted project `run gdelt --sample 10 --dry-run`, then the sample: articles per company, 5 example records, the domains seen with counts (for the allow-list), validation failures; table bytes.

### [ ] P7.24 Publisher feeds
- **Slice:** articles.
- **Goal:** items from the approved feeds that name a catalog company or brand are in `documents`.
- **Deps:** P7.23, P6.16.
- **In:**
  - One `sources` row per approved feed (P7.4), each with its terms URL and check date. The umbrella `rss-publishers` row stays disabled.
  - A pipeline source that reads each feed with a conditional request (ETag or Last-Modified), no more often than P7.4 allows, and keeps only the items whose title or description names an approved company or brand (the exact name or an alias on word boundaries, with P7.23's rule for common words). Other items are counted and dropped; nothing about them is stored.
  - Stored: link, title, date, publisher. The description is read from the raw file for matching and tagging and is never in a table (S24).
  - The same candidate stage as P7.23.
- **Out:** the schedule (P7.29).
- **Files:** a new migration (the `sources` rows), `supabase/seed/**` (re-exported), `pipeline/src/sources/rss/**`, `pipeline/src/sources/registry.ts`, tests, `docs/catalog/SOURCES.md`, `docs/COMMANDS.md`.
- **Verification:** unit tests on recorded feeds (RSS, Atom, a 304, a malformed item); on the local stack two runs, the second writing 0; one real pass over the approved feeds: items read, matched and stored per feed, 5 example records; a second pass stores 0.

### [ ] P7.25 Article tagging job
- **Slice:** articles.
- **Goal:** each candidate article gets a relevance and a stance for its company, pending review, at a known cost.
- **Deps:** P7.2, P7.13, P7.24, P6.16.
- **In:**
  - `job tag-articles`: for each untagged candidate, a call (or a small batch per call, if a test shows that costs no accuracy) with the headline, the feed's description when the raw file has one, the publisher, and the company's name and brands, all as quoted material. The answer: whether the article is about this company (relevance 0 to 1), the stance toward it (`good`, `bad`, `neutral`), the rubric categories it touches. No model-written text is shown to users. `purpose = 'tag_document'`.
  - Everything is written `pending` in this task: `document_entities` rows with `method = ai`, the model, the prompt version and `ai_call_id`. A candidate under a relevance floor isn't written at all (it is counted), so the table holds only plausible links.
  - The D-070 cap, at write time and as a `rows cleanup` rule: at most 30 links per company or brand, the most relevant and then the newest kept; a link a person approved, rejected or hid is never removed by it. And the rule for `documents` nothing links to (no entity, citation, certification, rating, event or company) after 30 days.
  - A headline is third-party text: delimited and schema-checked, and a headline that addresses the model changes nothing (tested).
  - Cost: tokens and dollars per 100 articles on a sample of 200, and the monthly cost at the measured weekly volume.
- **Out:** showing anything (P7.26). The schedule (P7.29).
- **Files:** `pipeline/src/jobs/tag-articles.ts` with its test and `index.ts`, `packages/core/src/**` (schema and prompt), `pipeline/src/rows/cleanup.ts` with its test, a `*.localdb.ts` write check, `docs/COMMANDS.md`, `docs/catalog/BUDGET.md`, `docs/DECISIONS.md`.
- **Verification:** unit tests on the mock (relevant, irrelevant, under the floor, the cap with a decided row kept, an injection headline, a second run that tags nothing); the write check on the local stack; the 200 on the hosted project: rows by stance, candidates dropped under the floor, the cost; `rows cleanup --dry-run` counts.

### [ ] P7.26 Article gold sample and the show rule
- **Slice:** articles.
- **Goal:** the owner's rule goes live at a relevance threshold that was measured.
- **Deps:** P7.14, P7.25, P6.16.
- **In:**
  - Label 150 tagged pairs from P7.25's sample (company, headline, link): is it about this company, and the stance. Stratified by relevance band and by how ambiguous the name is. `docs/catalog/gold/article_tags.csv`, split into tune and test halves like the other gold sets.
  - `eval article_tags`: precision and recall of "about this company" by threshold, with intervals, and stance agreement. Pick the threshold on the tune half for at least 95% precision and report the test half.
  - The rule (owner, 2026-12-15): a link is approved by rule (`decision_method = auto`) when its stance is `neutral`, its domain is on the allow-list (P7.4) and its relevance is at or over the threshold. A `good` or `bad` link goes to the review queue, from any domain. A `neutral` link from a domain off the list stays `pending` and isn't queued.
  - If the test half is under 95%, the rule stays off, every link stays pending, and the gap is a task.
  - The reviewer's load: tagged links a week at the measured volume. If that is more than the owner wants to read, raise the floor for queued links and say what is lost.
- **Out:** the schedule (P7.29).
- **Files:** `docs/catalog/gold/article_tags.csv`, `docs/catalog/gold/README.md`, `pipeline/src/eval/**`, `pipeline/src/jobs/tag-articles.ts`, `docs/COMMANDS.md`, `docs/DECISIONS.md`.
- **Verification:** the eval table for both halves in PROGRESS; after the rule runs on the hosted sample, the links shown by rule, queued and left pending; 20 shown links checked by hand; a company page on web with "In the news" (screenshot, 0 console errors); `get_company_articles` returns no `pending` row.

### [ ] P7.27 AI categories: measure on the gold sample
- **Slice:** ai-categories.
- **Goal:** know whether a model can categorise the products the rules left out at 95% precision, and what the full run would cost, before anything is applied.
- **Deps:** P7.2, P6.16.
- **In:**
  - 47,613 active products have no category (2026-12-15). The owner approved a one-off run with a hard cap of US$5 (D-080), applied only at 95% precision on `docs/catalog/gold/category.csv` (200 rows), the bar the name rules met.
  - A migration adds `classify_category` to `ai_calls.purpose`. `category_rule` 50 is the AI's code (TAXONOMY §4).
  - `job categorize-ai`: batches of product names (with brand and quantity text) and the taxonomy's leaf list, as quoted material; the answer per product is a leaf slug from the list or "unknown", checked against the list. A shorter leaf list per aisle, or prompt caching, if the documentation shows it cuts the cost.
  - Measure on the gold rows the rules leave without a category, tune half then test half: precision of the answered rows, the share answered, and both by aisle. "Unknown" isn't an error. Try an agreement filter (two cheap runs must agree) if it lifts precision over the bar.
  - The cost of the full run from the measured tokens per product, against the US$5 and the monthly US$10.
- **Out:** writing categories (P7.28).
- **Files:** a new migration, `supabase/tests/ai_audit.sql`, `packages/core/src/db/database.types.ts`, `pipeline/src/jobs/categorize-ai.ts` with its test and `index.ts`, `pipeline/src/eval/**`, `docs/catalog/TAXONOMY.md`, `docs/COMMANDS.md`.
- **Verification:** the precision table for both halves with intervals; the spend so far and the projected cost of the full run; unit tests on the mock (a slug off the list is rejected; "unknown" writes nothing).

### [ ] P7.28 AI categories: apply
- **Slice:** ai-categories.
- **Goal:** the products the rules left out get a category from the model, where P7.27 proved it safe.
- **Deps:** P7.27.
- **In:**
  - If P7.27's test half was under 95%: tick this task as not applied, with the numbers, and stop.
  - Run `job categorize-ai` in batches under a per-run budget, at most US$5 in total across P7.27 and this task (the job refuses past it). `category_rule = 50`. `categorize-tags` already replaces an AI category when OFF tags map and never a manual one; `categorize-names` leaves it alone; a locked field is never written.
  - Resumable: the job reads only products with no category, so a stopped run continues.
  - The bulk-write rules (Phase 4): batches that don't time out, dead tuples and table size afterwards, a vacuum if needed, the budget check.
  - New products from the daily OFF delta are not classified (a one-off, D-080). Say how many uncategorised products a month the deltas add, for the owner to decide later.
- **Out:** a scheduled AI categoriser.
- **Files:** `docs/catalog/TAXONOMY.md`, `docs/catalog/BUDGET.md`, `docs/PROGRESS.md`.
- **Verification:** a sample of 500 first, 30 of them checked by hand; then the run: products categorised and left unknown, the share of active products with a category before and after, the spend from `ai_calls` (under US$5); `npm run --silent pipeline -- eval category`; `check:taxonomy`; a second run writes 0.

### [ ] P7.29 Schedules: articles, tagging and re-scoring; the cap on GitHub
- **Slice:** ops.
- **Goal:** articles stay current and due ratings are drafted again without anyone starting a run, inside the cap.
- **Deps:** P7.21, P7.26, P6.16.
- **In:**
  - The Phase 6 workflow rules (`docs/PLAN_ARCHIVE.md`): schedule and dispatch only, the `dev-db` queue, the permissions, the HTTP cache, a failure issue per job, exit code 2 fails the job, and a text-level workflow test.
  - In `Pipeline sources`, or a new workflow (say why): GDELT weekly, the feeds daily, `tag-articles` after each, `score-companies --due` monthly. Each AI job runs under a per-run budget well inside the monthly cap.
  - The secret `OPENROUTER_API_KEY` and the repository variable `OPENROUTER_MONTHLY_CAP_USD=10`, set from `.env` with `gh` and never printed. From then the budget monitor measures the OpenRouter line (D-161). A `budget_blocked` job ends with a clear message and leaves the alarm to the monitor; it doesn't open a failure issue.
  - Rows in the stale-schedule table (`pipeline/src/budget/stale.ts`): GDELT 15 days, the feeds 2 days, re-scoring 62 days.
  - CI: the module's Deno check (P7.1) and the AI write checks (P7.2, P7.18, P7.25) in the `local-stack` job, each with an npm script. No real call in CI: `ci.yml` has no key.
  - Proof by dispatch (Phase 6): one dispatch per new job with its run URL and rows, and a second that writes nothing.
  - RUNBOOK: what to do when the cap is reached, the key's credit runs out, or a model is retired.
- **Out:** a scheduled AI categoriser. Receipts.
- **Files:** `.github/workflows/*.yml`, `pipeline/test/workflow-*.test.ts`, `pipeline/src/budget/stale.ts`, `pipeline/package.json`, `docs/RUNBOOK.md`, `docs/COMMANDS.md`, `docs/catalog/BUDGET.md`.
- **Verification:** the workflow tests; the dispatches' run URLs, `ingestion_runs` rows and `ai_calls` spend; `budget check` prints the OpenRouter line against the cap; a dispatch with a tiny per-run budget ends `budget_blocked` with no failure issue; a green CI run with the new steps and their minutes.

### [ ] P7.30 🟡 Auto-publish rule
- **Slice:** scoring.
- **Goal:** the owner decides, on numbers, whether any AI score may be published without their review (D-006).
- **Deps:** P7.22.
- **In:**
  - From every event the owner reviewed (P7.20, P7.22): how often an approval changed nothing, by category, confidence band, number of independent sources and whether two runs agreed. For each candidate rule (for example: confidence at or over a line, two independent sources, both runs agree, and no change of grade against the published version), what it would have published, and how many of those the owner had edited or rejected.
  - 🟡 The owner chooses: no rule (every score is reviewed, as now), a rule only for re-scores that don't change the grade, or a wider rule. Record it in D-006.
  - A chosen rule becomes a task: the job sets `decision_method = auto` only under the rule, and the admin screen shows which scores the rule published and lets the owner pull one back.
- **Out:** building the rule.
- **Files:** `docs/DECISIONS.md`, `docs/PLAN.md`.
- **Verification:** the table of candidate rules with counts in PROGRESS; the owner's answer and its date in D-006.

### [ ] P7.31 Phase 7 exit check
- **Slice:** release-check.
- **Goal:** prove the phase's exit lines, or list what is missing as tasks.
- **Deps:** every Phase 7 task, P6.16.
- **In:**
  - **Ten companies:** at least 10 companies have a published rating, each published category with its citations, confidence, model, prompt version and rubric version.
  - **Everything went through review:** every approved `company_scores` row with `method = ai` has a reviewer and `decision_method = admin` (or falls under the rule the owner set in P7.30); 0 exceptions; the legacy scores are still rejected.
  - **Citations hold:** the citation check over every published citation; 0 quotes missing from their stored document.
  - **Shown in the app:** on web and Android, the company and product pages of 3 rated companies and of a subsidiary that inherits; the method page; "Not yet rated" everywhere else.
  - **Cost:** dollars per company scored and per 100 articles tagged, from `ai_calls`; the month's spend against the cap; the budget monitor's OpenRouter line. The key appears in no log, raw file or `ai_calls` row.
  - **Measured:** `eval company_scores` and `eval article_tags` reproduce the P7.19 and P7.26 tables.
  - **Articles:** every link shown by rule is neutral, allow-listed and over the threshold (a query, 0 exceptions); every tagged link shown was approved by a person; no company or brand has more than 30.
  - **Schedules:** each new scheduled job has a completed scheduled run and a row in the stale table; no `pipeline-failure` or `budget-alarm` issue is open.
  - **Budget:** DB, Storage and the new tables against BUDGET, with an Actuals entry; `get_advisors` shows nothing new.
  - The full `npm run e2e` locally.
  - Then move the phase's rules to `docs/PLAN_ARCHIVE.md` with a milestone coverage table, as the earlier phases have.
- **Out:** fixing what it finds (each gap becomes a task).
- **Files:** `docs/PROGRESS.md`, `docs/PLAN.md`, `docs/PLAN_ARCHIVE.md`, `docs/catalog/BUDGET.md`.
- **Verification:** every line above has a result in PROGRESS, with its query or run URL; a line that fails is a new task, and the phase stays open until it is done.

## Phase 8 — User app screens (outline)

**Exit:** every baseline screen is rebuilt, matches `docs/baseline/` on web and Android, and reads the new catalog. The e2e suite covers the main flows.

### [ ] P8.0 Refine Phase 8 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Models:** give every task you create a model (`opus`, `sonnet` or `haiku`) under the rule in **How this file works**, set it on the dashboard with the PATCH call there, and list the models in PROGRESS. This refinement task is `opus`.
- **Deps:** P7.31.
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
- **Inputs from P7.0 (D-170):**
  - **Phase 7 builds the rating block and the article section plain,** on the Phase 4B company and product pages (P7.9, P7.14). Left for this phase: ratings in search results, the full legacy layout, and the stories screen.
  - **The receipt function is the AI module's second caller** (`supabase/functions/_shared/ai/`, P7.1, P7.2). The key goes into the edge function secrets here, `ai_calls.user_id` carries the per-user limit, and receipts need their own share of the monthly cap: US$10 covers scoring and article tagging only, so ask the owner before the first receipt is parsed.
  - **A product shows its owner company's rating** (own or inherited from the top parent, D-170), marked as the company's. Nothing is rated at product level until the 🟡 product-grade decision below.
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
- **Inputs from P7.0 (D-170):**
  - **Ratings name real companies.** Before launch, the owner has a lawyer look at the method page, the rating wording and the dispute route (P7.12), and at what a published "Poor" rating of a named company exposes Sarvis to. The points to raise are listed in PROGRESS by P7.12.
  - **The dispute mailbox must be read.** Put it on the launch checklist with who answers and how fast.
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
- [x] P6.5 Derived jobs run after the daily OFF run
- [x] P6.6 OFF: a full run every 14 days
- [x] P6.7 Schedules: Open Prices, StatCan, SEC EDGAR and Corporations Canada
- [x] P6.8 Schedules: Wikidata and Wikipedia (Wikipedia scheduled; Wikidata by dispatch until P6.18)
- [x] P6.18 Wikidata: fix what the first full run got wrong, then switch its schedule on
- [x] P6.19 Raw uploads retry a dropped connection
- [x] P6.17 Wikidata queries on WDQS v2
- [x] P6.12 The pipeline names its target, and its tests run on the local stack
- [x] P6.13 A seeded catalog for the local stack
- [x] P6.14 Playwright e2e on the local stack
- [x] P6.9 Row-retention purges
- [x] P6.10 Budget monitor
- [x] P6.11 A schedule that can't stop silently
- [x] P6.15 Tests leave the dev project: users and fixtures removed, neutral names

### Phase 7 — AI enrichment: scores and articles

- [x] P7.0 Refine Phase 7
