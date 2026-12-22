# Sarvis rebuild plan

The single source of truth for what comes next. One task per session: `/next` starts one, and `/handoff` saves state if a session ends mid-task. Finished tasks keep a one-line entry under **Done** at the end of this file. Their full text, and the rules of the finished phases, are in `docs/PLAN_ARCHIVE.md`.

**Legacy reference:** `C:/Users/lukam/Coding Projects/MobileDev/Ethical-App` (D-001), called `LEGACY/` below.

**Ground rules for every task** (from `CLAUDE.md`): never edit the legacy folder or write to the legacy Supabase project; migrations go only to `supabase-dev`; RLS on every table; provenance on every fact; free tiers only; a `testID` on every interactive element; screenshots go to `.screenshots/`.

## How this file works

`/next`, `/auto-next` and the Claude Control Center dashboard all read this file, so keep to this format. `CONTROL_CENTER.md` explains the dashboard's fields.

- **Order:** tasks run in the order they appear. Take the first `[ ]` task whose **Deps** are all done and that has no ⏸ line. A task ID that isn't open in this file is done (see **Done**).
- **A task** is a heading `### [ ] <ID> <title>` followed by the fields **Slice**, **Goal**, **Deps**, **In**, **Out**, **Files**, **Model** and **Verification**. Optional fields: **Load**, **Parallel**, **Origin** (where the task came from), **Owner action** and **Timebox**. Keep a task under 3,000 characters: the dashboard cuts the rest from its prompt.
- **Deps** holds task IDs only: `P4.2, P4.7`, a range such as `P4B.1 to P4B.4`, `none`, or `every Phase 4 task`. Every ID on that line counts as a dependency, so any explanation goes in **In**.
- **Markers:**
  - `[ ]` open, `[x]` done. A task is done only when its verification passed.
  - 🟡 in the title: one step needs the owner's answer or approval. The task can start, and it stops at that step.
  - A line starting with ⏸ in the body: the task is paused, waiting on the owner, and is skipped until the line is removed. Give the date, what's waiting, and what's left to do. Once the owner answers, record the answer (PROGRESS, and DECISIONS if it settles a choice), delete the ⏸ line, and the task becomes next. A ⏸ line that waits on a date, not on the owner, says so: on or after that date, delete the line and the task is next.
  - `(skipped, D-xxx)` in the title: parked on purpose, and skipped.
- **Task IDs** never change, because commits, PROGRESS and DECISIONS refer to them. When a task runs is set by where it sits in this file, not by its ID (P1.18 to P1.20 run in Phase 4B). A new task takes the next free number in its phase, goes where it should run, and gets an **Origin** line (for example "found in P4.27").
- **Ticking a task:** change `[ ]` to `[x]`. Then move the task's full text to the end of its phase in `docs/PLAN_ARCHIVE.md` (drop the checkbox from the heading), and add `- [x] <ID> <title>` to its phase under **Done**. If you find a ticked `### [x]` task still in this file, archive it the same way.
- **Outline phases:** a phase marked "(outline)" has one task, `P<n>.0 Refine Phase <n>`, whose body is the outline. It depends on the previous phase's exit check (or its `.0` task while that phase is still an outline). Two exceptions: P7.0 ran before P6.16 (D-169), and P8.0 runs before P7.31 (D-180). Refining replaces the outline with tasks.
- **Models:** every task names its model in a **Model** field: `opus` for anything that decides what users see or that writes code for data, security, matching, scoring or operations, for refinement (`Px.0`), merge tasks and exit checks; `sonnet` for running finished code and reporting on it, and for plain UI; `haiku` for small mechanical runs. The owner's plan has room for the stronger model (2026-12-21, D-180), so take `opus` when unsure. The field in this file wins over the dashboard's own setting.
- **Running at the same time** (D-180). The dashboard can run several tasks at once, each in its own work folder and branch. It decides from the fields, so they have to be right:
  - **Files** lists every path the task changes, as full paths, folders or patterns in backticks. Words such as "a new migration" are ignored: write `supabase/migrations/`. Two patterns with `*` in the same folder always count as overlapping, so name the files there. Tasks whose Files overlap wait for each other, but the later one still starts from `main` without the earlier one's code, so real overlap also needs a merge task between them.
  - **Parallel: no** (the task runs alone, in the project folder) for a task that applies a migration to the hosted project, changes or dispatches a workflow, edits this file, or pauses itself with a ⏸ line between owner reviews.
  - **Load:** `high memory` for the emulator or an e2e run, `high CPU` as well for the full e2e suite. This machine has 15 GB. Using the local stack for a few minutes through its lock (P7.32) isn't marked: it's one stack, however many tasks share it.
  - **Shared documents stay out of work folders.** A task in a work folder doesn't edit this file, `PLAN_ARCHIVE`, `PROGRESS`, `DECISIONS`, `COMMANDS`, `SOURCES`, `DATA_MODEL`, `BUDGET`, `RUNBOOK` or the gold README. It writes what belongs there in `docs/notes/<ID>.md`, under one heading per document, and the merge task moves it. Where a task's text says "in PROGRESS" or "SOURCES updated", that means the note. A task that runs alone edits the documents directly.
  - **Finishing.** In a work folder: commit to the task's branch, then `complete_task`; don't merge, push or apply a migration to the hosted project. Alone in the project folder: do everything `/next` step 6 says, merge the task's branch into `main` if it has one, push, watch `CI`, and only then `complete_task`, because the next task starts from `main`.
  - **Check the start.** A task that runs alone, merge tasks included, does `/next` step 1 first: an open `pipeline-failure` issue or a red `E2E` is fixed before the task. A task in a work folder leaves that to them. The dashboard can start a queued task whose dependency was blocked. If a task in **Deps** isn't ticked here, or its code isn't on `main`, call `block_task` and stop.
  - **🟡 steps in a work folder** use `ask_user`. If no answer comes, never assume one: commit, call `block_task` with the question and what's left, and stop. The branch keeps the work for the next run.
- **Merge tasks** ("Merge: …") close a group that ran at the same time. They run alone. Each one:
  1. Checks that every task in its **Deps** is ticked. Lists the unmerged `cc/*` branches; besides its Deps it also takes the branch of any other ticked task. A branch whose task isn't ticked stays.
  2. Merges them into `main` one by one with `--no-ff`. Skips what the owner or `/next` already merged. Keeps both sides of a conflict, and regenerates generated files instead of merging them.
  3. Applies new migrations to the hosted project and renames the files to the recorded versions.
  4. Moves each `docs/notes/<ID>.md` into the shared documents (one PROGRESS entry per task, the next free D-number per decision), deletes the notes, and archives the ticked tasks.
  5. Runs `typecheck`, `lint`, `test`, `test:sql`, the merged tasks' write checks and the e2e specs they name, on the merged code.
  6. Pushes, watches `CI`, and deletes the merged branches. If a check fails, it fixes the cause or reverts that one merge and says so.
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
| M2 Evidence and rubric | evidence sources researched; the scoring list and its corrections; rubric v1; evidence collected | P7.3, P7.5, P7.6, P7.15 to P7.17, P7.39 to P7.41, P7.46 to P7.48, P7.52 (P7.49 and P7.50 skipped) |
| M3 Ratings in the app | the read model with inheritance; the rating block; the method page and dispute route | P7.8, P7.9, P7.12 |
| M4 Score review | decision RPCs; one company per screen | P7.10, P7.11 |
| M5 Scoring | score logic; the job; the gold set; the first batch; re-scoring; the 80% list; the auto-publish decision | P7.7, P7.18 to P7.22, P7.30, P7.42 |
| M6 Articles | the feed list; the review screen; the app section; GDELT; feeds; tagging; the gold sample and the show rule | P7.4, P7.13, P7.14, P7.23 to P7.26, P7.43 to P7.45 |
| M7 AI categories | measure on the gold sample, apply, then keep up with new products | P7.27, P7.28, P7.37 |
| M8 Operations | schedules, the cap on GitHub, CI steps | P7.29, P7.38 |
| M9 Running together (D-180) | the local-stack lock; the shared schema and registrations; the merge tasks; the e2e without Expo's API | P7.32, P7.33, P7.34 to P7.36, P7.53 |
| Exit criteria | the exit check | P7.31 |

**Order:** P7.1 to P7.14 and P7.32 ran before the Phase 6 exit check (D-169). The rest came after it, because they register a source or a job, change a cleanup, alter a table or touch a workflow.

**What runs together** (D-180). Tasks in one group touch different files; a merge task closes each group before anything builds on it:

| Step | Tasks | How |
|---|---|---|
| 1 | P7.13, P7.14, P7.32 | one at a time (two migrations, then the lock). P8.0 can start any time after them |
| 2 | P6.16, then P7.33 | one at a time |
| 3 | **P7.15, P7.16, P7.23, P7.27** | together, then P7.34 merges |
| 4 | **P7.17, P7.18, P7.25, P7.28** | together, then P7.35 merges |
| 5 | P7.41, P7.42, P7.52 (before P7.19), P7.43 to P7.45 (before P7.26; P7.45 from 2026-12-28) | one at a time: most of them change the evidence folder or the shared documents, and each needs the last one's code |
| 6 | **P7.19, P7.26** | together, then P7.36 merges |
| 7 | P7.51, P7.53, P7.20, P7.21, P7.29, P7.37, P7.46 to P7.48, P7.22, P7.30, P7.31 | one at a time: owner reviews, workflows and the exit check. P7.46 to P7.48 can run earlier, whenever the others wait for a date or an answer |

P7.29 runs before P7.22, so its monthly schedule has had a run by the time of the exit check. The AI tasks in one group share the monthly cap: each keeps to its own per-run budget and reads the month's spend first.

**Not in Phase 7:**
- Receipt parsing on the module, and the key in the edge function secrets: Phase 8. Phase 7 proves the Deno side with a spike only (P7.1).
- Product-level scores or grades. The product page shows its owner company's rating, marked as the company's; the 🟡 product-grade decision is in P8.0.
- Ratings in search results, and the polish of the rating block and the article section: Phase 8.
- Scores for brands, and for companies beyond the 80% list (P7.22 prices the 90% list for the owner).
- Model web search (the legacy `enrichment_web_search`). Evidence is fetched by our code and stored, so a citation can be checked.
- Fetching an article's page. Tagging reads the headline and the feed's description only (S24).
- AI research of brand owners or company facts (`research_brand_owner`, `research_company`).
- A bulk import of B Corp, Fairtrade or KnowTheChain (manual, D-013 D6). The 66 legacy scores stay rejected; legacy certifications and events become evidence only after the owner approves them in the portal.
- A dispute inbox in the admin portal (an email link, P7.12). Stories (Phase 8).

**Feature slices** (each task touches exactly one): `ai-module`, `evidence`, `rubric`, `scoring`, `score-review`, `rating-ui`, `trust`, `articles`, `article-review`, `ai-categories`, `ops`, `test-infra`, `groundwork`, `merge`, `release-check`.

**Rules for every task in this phase:**
- **One module** (D-009). Every OpenRouter call goes through `supabase/functions/_shared/ai/`, server-side. The key is never in the client bundle, a log line, an `ai_calls` row or a raw file. Each call writes an `ai_calls` row (purpose, model, prompt version, tokens, cost, status), and the full response is stored through `raw_objects`.
- **Money.** The cap is US$10 a month and the guard blocks at 95%. Unit tests, e2e and CI use the mock and make no real call. A task that makes real calls states its expected cost before it starts, runs under a per-run budget, and reports its spend from `ai_calls` in PROGRESS.
- **Fetched text is data, not instructions.** Third-party text reaches the model only as delimited, quoted material. The output is checked with zod. Every citation's quote must be found, in code, in the stored text of the document it names; a citation that fails is dropped before a person sees the score.
- **Nothing the AI made is shown unreviewed.** Scores are written `pending` with a queue row, and only an admin's decision publishes one (D-006, until P7.30). The one exception is the owner's article rule (P7.26). A session never approves a real score or article. Legacy rows stay hidden.
- **Provenance.** `method = ai`, the model, the prompt version in `method_version`, the rubric version, `ai_call_id`, the cited documents and a confidence value on every AI-made fact.
- **Sources' terms.** An evidence or article source gets its SOURCES.md entry, with terms and robots.txt quoted and dated, before its first fetch. The polite client applies (about 1 request a second per host, cache, backoff). Ask the owner before using a source whose terms prohibit automated access.
- **Real data only on the hosted project.** Tests, fixtures and test users run on the local stack (D-168); e2e and SQL tests make their own rows under the `fixture` source and remove them. A sample on the hosted project is a real import.
- The Phase 4 rules (idempotent, decisions don't get overwritten, gold sets are real data split into tune and test halves), the Phase 5 rules (admin writes go through audited RPCs; the admin look; tests never decide real rows) and the Phase 6 rules for workflows and purges (in `docs/PLAN_ARCHIVE.md` once Phase 6 closes) still apply. A new or changed command goes in `docs/COMMANDS.md`.
- **Verification (all tasks):** the "Verification budget" in **How this file works**, plus what the task names.

### [ ] P7.41 🟡 Let BBFAW and Mercy For Animals scores be entered as external ratings
- ⏸ Waits on the owner since 2026-12-22: approve the 40 pending ratings. Everything else is built, tested and on `main`. When they are approved, delete this line and do "Left to do".
- **Slice:** evidence.
- **Goal:** the scoring list can have animal welfare evidence. Until the ratings are approved no company has any, and no automated source is allowed (SOURCES §8.2).
- **Deps:** P7.17, P7.35.
- **Origin:** found in P7.16.
- **🟡 Owner action:**
  1. Become an admin on the hosted project: `npm run admin:set-role -- --email <your email> --role admin` (once; P7.20 needs it too).
  2. `npm run web`, then `/admin/manual-entry`. It lists the 40. Open each company, press **Cite and approve**, compare with the report, save; **Dismiss** a wrong one. The values and pages are in `docs/catalog/ANIMAL_WELFARE_ENTRIES.md`, the 9 of the gold companies first.
- **Done (2026-12-22):** the migration (also on the hosted project), the admin form, the signals in `catalog.ts` (D-200), the list, and the 40 ratings loaded as pending (owner's choice).
- **Left to do:**
  - `npm run pipeline -- job catalog-evidence` on the hosted project, twice: the second run writes nothing.
  - The animal welfare column and the counts under it in SCORING_LIST's coverage tables.
- **Files:** `docs/`.
- **Parallel:** no
- **Model:** sonnet
- **Verification:** the approved ratings are `company_evidence` rows with the signals of ANIMAL_WELFARE_ENTRIES; SCORING_LIST's animal welfare column.

### [ ] P7.42 🟡 Scoring: which record counts when one source has two, and matters named by two sources
- **Slice:** scoring.
- **Goal:** the same evidence always gives the same rating, and one matter counts once.
- **Deps:** P7.18, P7.35, P7.39.
- **Origin:** found in P7.35 (merging P7.17 and P7.18). Runs before P7.19: four of the gold companies file with the SEC, and P7.39 can give them a regulator document on the same matter.
- **In:**
  1. `rateCategory` (`packages/core/src/scoring/rule.ts`) keeps one signal per source, the newest; between equal dates "the first cited wins", so the order the model cites in decides. Ferrero has two WBA pages with one `counted_as` (`wba-food-agriculture`) and one date (2026-01-27): its own says M, WK Kellogg Co's says P. Make it a fixed rule: the rated company's own record before a subsidiary's (check RUBRIC §1), then a stable tie-break.
  2. All matters in a 10-K share `counted_as` `company:<slug>`. When a regulator's document on the same matter arrives (Competition Bureau, P7.39), it counts as a second source, although D-176 says one matter counts once. Decide how the two are recognised as one matter.
     - P7.39 gives every Bureau row a `matter:<title>` key (`competition-bureau/matters.ts`); a 10-K row has `company:<slug>`. Today no matter is in both: the only company with both is Keurig Dr Pepper, whose 10-K passages are about antitrust suits and a Superfund site, not the recycling penalty.
     - A Bureau row's second passage is Sarvis's own summary ("Sarvis's summary of the release: …"). A citation that quotes it must not read as the Bureau's words: decide whether the citation check accepts it, and how the claim is worded.
     - A finding reaches the scorer without a signal (D-198), so the model decides lesser or serious. `matters.ts` already says which: consider passing it on.
  3. 🟡 Amazon: tax G, human rights G and labour M sit on `amazon`, but the rating goes on Whole Foods Market (D-188), which has only a Wikipedia summary and its own Supply Chains Act report (P7.40), so no signal. Ask the owner whether a rated arm may use evidence about the group above it.
  - A changed rule makes a new rubric version (RUBRIC §9), which the owner approves. A new version also takes up D-200's reading of a partial policy in the text of §3.2, which the model sees.
- **Files:** `packages/core/src/scoring/`, `pipeline/src/jobs/score-companies.ts`, `pipeline/src/jobs/score-companies.test.ts`, `supabase/migrations/`, `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** unit tests for the tie in both citation orders; `npm run check:score-companies`.

### [ ] P7.52 🟡 Evidence: a company's own animal welfare policy as the second document
- **Slice:** evidence.
- **Goal:** animal welfare can be rated for the companies that only BBFAW or only the Mercy For Animals scorecard covers.
- **Deps:** P7.35.
- **Origin:** found in P7.41. RUBRIC §2 asks for two documents. 12 companies have one: Mondelez, Saputo and Hershey (gold), Ferrero, Maple Leaf Foods, Lactalis, Grupo Bimbo, Danone, Conagra, Pattison Food Group, Federated Co-operatives, Recipe Unlimited. RUBRIC §3.2 accepts the company's own policy page as context.
- **🟡 Owner action:** approve the prepared entries, as in P7.41.
- **In:**
  - The admin portal has no entry for a company's own page: a certification of the scheme "Other" would do it only by its name. Decide how it is entered (page, date, one quoted sentence) and make it context, `origin = company`.
  - Prepare the pages, one per company, the three gold ones first. Read each site's terms first.
- **Files:** `supabase/migrations/`, `supabase/tests/`, `packages/core/src/db/database.types.ts`, `app/src/lib/admin/`, `app/src/components/admin/entry/`, `pipeline/src/sources/evidence/`, `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** SQL tests; a unit test; the form on web (screenshot, 0 console errors); after the approvals, SCORING_LIST's animal welfare column.

### [ ] P7.19 🟡 Score gold set: the owner's ratings, two runs, agreement
- **Slice:** scoring.
- **Goal:** know how far the scorer agrees with a person and with itself, per category, before any score is published.
- **Deps:** P7.17, P7.18, P7.35, P7.39, P7.40, P7.41, P7.42, P6.16.
- **🟡 Owner action:** rate the 10 gold companies (P7.5) by hand, Good, Mixed, Poor or "not enough evidence" in each category, from the same evidence the job sees and before seeing its answers. About 10 minutes a company.
- **In:**
  - **What could be rated on 2026-12-22** (SCORING_LIST, "Automated evidence"): of the 10, after P7.40: environment for 9 (not Nature's Path), labour for 8 (not Metro and Nature's Path), human rights for Mondelez, Coca-Cola, Lindt and Hershey, politics and tax for Empire, Mondelez, Coca-Cola and Hershey, animal welfare for none. An overall score needs three categories: Empire, Mondelez, Coca-Cola, Lindt and Hershey can get one. P7.41 adds evidence since then: read the new coverage table, and tell the owner what can be rated before they start.
  - `--company` takes the 10 slugs with commas; give each run its own `--out` folder. A saved file has the evidence, the answer, the checked result and, where the wording was asked again, `firstAnswer`.
  - The pack and the saved answers stay in the work folder's `.cache/`: give the owner the full path.
  - An evidence pack per company for the owner: the passages per category with their sources, as a local file under `.cache/` (third-party text stays out of the public repository) or an evidence-only mode of the P7.11 screen that hides the scores. Say which.
  - The owner's labels go in `docs/catalog/gold/company_scores.csv` (company slug, category, rating, note, date), with a README entry.
  - Run the job twice on the 10 with `--dry-run --out`, so no rows and no second version are written. Report per category, as counts out of 10: agreement with the owner (exact, and one step apart), agreement between the two runs, citations the check dropped, and categories skipped for evidence. Ten companies is a small sample: give counts, not percentages.
  - The plan's rule: a category the two runs rate differently on more than 2 of the 10 isn't published in this phase. Where the job and the owner disagree, read the evidence and say why (the rubric is unclear, the evidence is thin, the model is wrong); a rubric fix goes back to the owner as `v1.1`.
  - If the cap allows, run one stronger model on the same 10, and choose by agreement for the money.
- **Out:** publishing.
- **Files:** `docs/catalog/gold/company_scores.csv`, `pipeline/src/eval/company-scores.ts`, `pipeline/src/eval/company-scores.test.ts`, `packages/core/src/scoring/`, `docs/catalog/RUBRIC.md`, `supabase/migrations/`, `docs/notes/P7.19.md`.
- **Model:** opus
- **Verification:** the agreement table per category in PROGRESS; the categories cleared for publishing; the spend from `ai_calls`; `eval company_scores` rebuilds the table from the saved answers.

### [ ] P7.43 GDELT: a dropped connection to robots.txt shouldn't end the run
- **Slice:** articles.
- **Goal:** one failed robots.txt request doesn't fail a whole GDELT run.
- **Deps:** P7.23, P7.35.
- **Origin:** found in P7.34 (2026-12-22).
- **In:**
  - `run gdelt` waits out 429s and failed connections on its own questions (`ask` in `pipeline/src/sources/gdelt/index.ts`), but the first request also fetches robots.txt. When that connection times out, the client treats the host as disallowed and the run fails at once with `robots_disallowed` ("robots.txt unreachable"). It happened twice in a row on 2026-12-22, seconds after other requests had worked.
  - When robots.txt was unreachable (not when it was read and disallows), wait and try again with the same waits, then stop as today. Never fetch without a readable robots.txt answer (a 404 counts as readable). Check that the client doesn't keep the failed answer cached for the retry.
- **Files:** `pipeline/src/sources/gdelt/`, `pipeline/src/http/`, `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** unit tests (robots.txt unreachable once, then readable: the run goes on; unreachable every time: it stops with no question sent; a real disallow: stops at once); `check:gdelt`; typecheck, lint.

### [ ] P7.44 🟡 Article cap: keep links tagged good or bad before neutral ones
- **Slice:** articles.
- **Goal:** a company with a lot of news doesn't lose its critical and positive articles to newer neutral ones.
- **Deps:** P7.25, P7.35.
- **Origin:** found in P7.25. Runs before P7.26, whose tagging run applies the cap.
- **In:**
  - The cap of 30 article links per company (D-070) keeps the most relevant, then the newest. For a company with a lot of news (Costco, Coca-Cola), 30 newer neutral articles such as shop openings (relevance 1.0) push out an older critical or positive one, also while it still waits for review. Nothing was lost this way in the first hosted run (2 of 114 links have a stance; both were kept).
  - 🟡 Which links stay when a company has more than 30: those tagged good or bad first, then neutral (default), or the most relevant and newest whatever the tag, as now.
  - Change `linksOverCap` and its tests. `CapLink` has no stance today, so its two callers' queries (the tagging job and `rows cleanup`) read it too. Amend D-070.
- **Files:** `packages/core/src/articles/`, `pipeline/src/rows/`, `pipeline/src/jobs/tag-articles.ts`, `pipeline/src/jobs/tag-articles.test.ts`, `pipeline/src/jobs/tag-articles.localdb.ts`, `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** unit tests; `check:tag-articles`; `rows cleanup --dry-run` on the hosted project, `article-links` before and after.

### [ ] P7.45 🟡 GDELT: measure its volume again before the weekly runs depend on it
- ⏸ Waits on a date, not on the owner: not before 2026-12-28, a week after P7.23 measured it. On or after that date, delete this line and the task is next. All of it is left to do.
- **Slice:** articles.
- **Goal:** we know whether GDELT, the only article source (D-174), holds enough news to fill the articles in P7.26 and to schedule in P7.29.
- **Deps:** P7.23, P7.43.
- **Origin:** found in P7.23. On 2026-12-21 its index had 1,500 to 9,000 articles a day since 5 December, against 59,000 to 175,000 on good days in September and October, and 18 of 89 days had none. It also refused most requests with a 429 and answered some from a sliver of its index (PROGRESS, P7.23; SOURCES S23).
- **In:**
  - `run gdelt --sample 10 --dry-run` on the hosted project; compare days covered, articles per day and articles per company with P7.23's table.
  - Recovered: say so in SOURCES S23. 🟡 Still thin: ask the owner whether to go on with GDELT alone or to research another free source, with a recommendation.
- **Out:** building another source.
- **Files:** `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** the numbers beside P7.23's in SOURCES S23, and the owner's answer if one was needed.

### [ ] P7.26 Article gold sample and the show rule
- **Slice:** articles.
- **Goal:** the owner's rule goes live at a relevance threshold that was measured.
- **Deps:** P7.14, P7.25, P7.35, P7.44, P7.45, P6.16.
- **In:**
  - **P7.25's sample is too thin for this:** 136 pairs, of which 2 have a stance and 1 comes from an allow-listed domain (`cbc.ca`, under the floor). Stance agreement can't be measured on it, and the show rule would show nothing. First get articles for the other 30 companies (`run gdelt`, see what P7.45 found; then `job tag-articles`), and choose some candidates for conflict. If GDELT can't supply them, measure "about this company" only, leave stance unmeasured and say so.
  - Draw the pairs from `article_candidates` joined to `documents`: that includes the ones under the floor and those the cap removed. `askArticles` and `readTagAnswers` are the functions to measure. Relevance has five values (D-195), so the threshold is a choice between them.
  - Label 150 tagged pairs (company, headline, link): is it about this company, and the stance. Stratified by relevance band and by how ambiguous the name is. `docs/catalog/gold/article_tags.csv`, split into tune and test halves like the other gold sets.
  - `eval article_tags`: precision and recall of "about this company" by threshold, with intervals, and stance agreement. Pick the threshold on the tune half for at least 95% precision and report the test half.
  - The rule (owner, 2026-12-15): a link is approved by rule (`decision_method = auto`) when its stance is `neutral`, its domain is on the allow-list (P7.4) and its relevance is at or over the threshold. A `good` or `bad` link goes to the review queue, from any domain. A `neutral` link from a domain off the list stays `pending` and isn't queued.
  - If the test half is under 95%, the rule stays off, every link stays pending, and the gap is a task.
  - The reviewer's load: tagged links a week at the measured volume. If that is more than the owner wants to read, raise the floor for queued links and say what is lost.
- **Out:** the schedule (P7.29).
- **Files:** `docs/catalog/gold/article_tags.csv`, `pipeline/src/eval/article-tags.ts`, `pipeline/src/eval/article-tags.test.ts`, `pipeline/src/jobs/tag-articles.ts`, `pipeline/src/jobs/tag-articles.test.ts`, `docs/notes/P7.26.md`.
- **Model:** opus
- **Verification:** the eval table for both halves in PROGRESS; after the rule runs on the hosted sample, the links shown by rule, queued and left pending; 20 shown links checked by hand; a company page on web with "In the news" (screenshot, 0 console errors); `get_company_articles` returns no `pending` row.

### [ ] P7.36 Merge: the corrections, the score gold set and the article rule
- **Slice:** merge.
- **Goal:** P7.15, P7.19 and P7.26 are on `main` together, with their records in the shared documents, before the first batch is scored.
- **Deps:** P7.15, P7.19, P7.26.
- **Origin:** the parallel plan (D-180).
- **In:** the steps under **Merge tasks** in "How this file works".
- **Out:** new features. A gap it finds becomes a task.
- **Load:** high memory
- **Parallel:** no
- **Model:** opus
- **Verification:** `typecheck`, `lint`, `test` and `test:sql` on the merged code; `eval company_scores` and `eval article_tags` rebuild their tables; SCORING_LIST agrees with `admin_scoring_targets()`; the rubric version on the hosted project is the one in RUBRIC. No finished `cc/*` branch is left unmerged, `docs/notes/` is empty, and the push's `CI` is green.

### [ ] P7.51 App: credit the Competition Bureau, and mark Sarvis's own summaries
- **Slice:** scoring.
- **Goal:** a rating that cites a Competition Bureau release, a Supply Chains Act report or a US lobbying filing is shown within its source's terms.
- **Deps:** P7.39, P7.40, P7.42.
- **Origin:** found in P7.39, extended in P7.40. Canada.ca's terms ask a reproduction to name the title and the author and to say it is a copy of the version at the URL; the method page credits SBTi, WBA and BBFAW, not the Bureau.
- **In:**
  - Add the Bureau to `METHOD_CREDITS`, with a link to the terms.
  - Add the two sources of P7.40 (SOURCES S42, S57). Supply Chains Act reports: "Contains information licensed under the Open Government Licence – Canada", with a link. LDA.gov: the date of access, and word for word "Senate Office of Public Records cannot vouch for the data or analyses derived from these data after the data have been retrieved from LDA.gov." No Senate seal.
  - Add the Mercy For Animals Canada Animal Welfare Scorecard (S40, P7.41), with a link to its page.
  - On the company page, check a citation of a Bureau release: the publisher, title, date and link show, and our own summary doesn't read as a quote from the Bureau (P7.42 decides the wording).
- **Files:** `app/src/components/company/`, `app/src/app/method.tsx`, `e2e/`.
- **Parallel:** no
- **Model:** sonnet
- **Verification:** unit tests; a company page with a seeded Bureau citation and the method page on web and Android, 0 console errors.

### [ ] P7.53 Local web and e2e: start Metro without Expo's API
- **Slice:** test-infra.
- **Goal:** `npm run e2e` and `local-stack.mjs --web` don't fail when Expo's version service doesn't answer.
- **Deps:** none.
- **Origin:** found in P7.41. Metro ended with "TypeError: fetch failed" in `getNativeModuleVersionsAsync` in 2 of 4 starts, so the e2e's `dev` project failed although every test passed. With `EXPO_OFFLINE=1` it started.
- **In:** set it (or Expo's switch for the dependency check alone; look it up) for the Metro of `scripts/e2e.mjs` / the Playwright config and of `scripts/local-stack.mjs --web`. Leave `npm run web` and `npm run android` as they are.
- **Files:** `scripts/`, `playwright.config.ts`.
- **Parallel:** no
- **Model:** sonnet
- **Verification:** `npm run e2e -- e2e/gallery.spec.ts` and `--web` start, with and without a network.

### [ ] P7.20 🟡 The first batch: 10 companies scored, reviewed and shown
- **Slice:** scoring.
- **Goal:** the phase's exit line: ten companies with reviewed, cited ratings in the app.
- **Deps:** P7.9, P7.11, P7.12, P7.19, P7.36, P7.51.
- **🟡 Owner action:** make yourself an admin on the hosted project (`npm run admin:set-role -- --email <your email> --role admin`), then review the 10 companies on the score review screen.
- **In:**
  - Run `job score-companies` for the 10, in the categories P7.19 cleared.
  - The owner approves, edits or rejects each one on `/admin/review/score/<company>`. A session never approves a real score.
  - After the review, on the hosted project: the company pages, and a product page per company, show the rating with its sources and date on web and Android, and a subsidiary shows "Rated as part of". Count the products that now show a rating.
  - Report: approved, edited and rejected per category; the owner's minutes per company; the cost per company (from the run's `company_scored` events: the review screen leaves out a call that was asked again); whatever the screen made hard, as tasks.
- **Out:** the rest of the list (P7.22).
- **Files:** `docs/PROGRESS.md`, `docs/catalog/SCORING_LIST.md`.
- **Load:** high memory
- **Parallel:** no
- **Model:** sonnet
- **Verification:** the `published_company_scores` rows of the approved companies, each category with its citations; the citation check run again over every published citation, 0 missing; screenshots of 3 company pages and 2 product pages on web and Android, 0 console errors; the products covered by a rating, as a count and a share.

### [ ] P7.21 Re-scoring: versions, stale ratings and the version purge
- **Slice:** scoring.
- **Goal:** a rating is renewed when its evidence or the rubric changes or it gets old, and old versions don't pile up.
- **Deps:** P7.20, P6.16.
- **In:**
  - The P7.6 rule in the job: a company is due when the evidence set of one of its categories changed, the rubric version changed, or its published score is past the age limit. `job score-companies --due` scores only those. A due company keeps its published rating until the new event is reviewed.
  - A new event that says the same thing (the same ratings on the same citations) is recorded as checked and not queued: the reviewer isn't asked to approve an unchanged rating.
  - A real run deletes events that have no queue row and no decided row (a killed run left them, D-194), so an event recorded as checked must be told apart from those. A company where no quote held writes nothing and is asked again on every run: stop that too.
  - What users see while a rating is old: the stale wording from P7.9, checked on an aged fixture.
  - The D-070 rule in `rows cleanup`: per company and category, keep the published version and the one before it, with their citations. Never delete a pending event, the current or previous published version, or the last rejected event (the job reads it to avoid queuing the same thing again). As every purge (Phase 6): a `--dry-run` count, batches, and a test that a decided row survives.
  - `ai_calls` rows and stored model responses after 13 months (DATA_MODEL §3.8, §5): add both rules if nothing purges them.
- **Out:** the schedule (P7.29).
- **Files:** `pipeline/src/jobs/score-companies.ts`, `pipeline/src/rows/cleanup.ts` with its test, `pipeline/src/raw/**`, `docs/catalog/DATA_MODEL.md`, `docs/catalog/BUDGET.md`, `docs/COMMANDS.md`, `docs/DECISIONS.md`.
- **Parallel:** no
- **Model:** opus
- **Verification:** unit tests (due by evidence, by rubric and by age; an unchanged result not queued; the purge keeps two versions, the pending event and the last rejected one); on the local stack three versions become two; `rows cleanup --dry-run` on the hosted project with counts per rule; `job score-companies --due --dry-run` lists what is due.

### [ ] P7.29 Schedules: articles, tagging and re-scoring; the cap on GitHub
- **Slice:** ops.
- **Goal:** articles stay current and due ratings are drafted again without anyone starting a run, inside the cap.
- **Deps:** P7.21, P7.26, P6.16.
- **In:**
  - The Phase 6 workflow rules (`docs/PLAN_ARCHIVE.md`): schedule and dispatch only, the `dev-db` queue, the permissions, the HTTP cache, a failure issue per job, exit code 2 fails the job, and a text-level workflow test.
  - In `Pipeline sources`, or a new workflow (say why): GDELT weekly, the feeds daily (none is approved, D-174, so none is scheduled), `tag-articles` after each, `score-companies --due` monthly. Each AI job runs under a per-run budget well inside the monthly cap.
  - The secret `OPENROUTER_API_KEY` and the repository variable `OPENROUTER_MONTHLY_CAP_USD=10`, set from `.env` with `gh` and never printed. From then the budget monitor measures the OpenRouter line (D-161). A `budget_blocked` job ends with a clear message and leaves the alarm to the monitor; it doesn't open a failure issue.
  - GDELT is slow and often refuses (P7.23: 28 minutes for 10 companies), and a runner has no saved answers to go on from: give its job a timeout, count the minutes, and expect some weekly runs to fail. First see what P7.45 found.
  - Rows in the stale-schedule table (`pipeline/src/budget/stale.ts`): GDELT 15 days, the feeds 2 days, re-scoring 62 days.
  - CI: the module's Deno check (P7.1) and the AI write checks (P7.2, P7.18, P7.25) and `check:gdelt` in the `local-stack` job, each with an npm script (`check:score-companies` and `check:tag-articles` exist since P7.35). No real call in CI: `ci.yml` has no key.
  - Proof by dispatch (Phase 6): one dispatch per new job with its run URL and rows, and a second that writes nothing.
  - RUNBOOK: what to do when the cap is reached, the key's credit runs out, or a model is retired.
- **Out:** the daily AI categoriser (P7.37). Receipts.
- **Files:** `.github/workflows/*.yml`, `pipeline/test/workflow-*.test.ts`, `pipeline/src/budget/stale.ts`, `pipeline/package.json`, `docs/RUNBOOK.md`, `docs/COMMANDS.md`, `docs/catalog/BUDGET.md`.
- **Parallel:** no
- **Model:** opus
- **Verification:** the workflow tests; the dispatches' run URLs, `ingestion_runs` rows and `ai_calls` spend; `budget check` prints the OpenRouter line against the cap; a dispatch with a tiny per-run budget ends `budget_blocked` with no failure issue; a green CI run with the new steps and their minutes.

### [ ] P7.37 AI categories for new products, daily
- **Slice:** ai-categories.
- **Goal:** a product that arrives after P7.28's run gets a category within a day, at the same 95% precision, without anyone starting a run.
- **Deps:** P7.28, P7.29, P7.35.
- **Origin:** found in P6.16; the owner asked for it (2026-12-21, D-185).
- **In:**
  - If P7.28 was not applied (P7.27's test half under 95%): tick this task as not applied, with the reason, and tell the owner that new products stay at about 20%.
  - **Measured 2026-12-21:** of 228 products added from 16 to 21 December, 182 (80%) have no category: 28 got one from OFF's tags, 18 from a name rule. `categorize-names` works; only 66 of its 221 rules are applied, because the others missed 95% ("Hot Italian Sausage" and "Russet Potatoes" match only dropped rules). Don't loosen them.
  - Run `job categorize-ai` with P7.28's model, prompt and filter, as its own job in `Pipeline OFF` after `chain derived`, not inside the chain: `runChain` stops at the first job that fails, and an AI failure must not stop `price-bounds`.
  - **Only new products.** The job reads every product with no category, so a daily run would pay again for each one it answered "unknown". Add an option that reads only products created since its last completed run (the first time, since P7.28's full run started: 2026-12-22 16:04:28 UTC). 12,891 products were left unknown then. A failed or `budget_blocked` run leaves its products to the next one.
  - **Cost:** about 900 products a month. P7.28 paid US$2.91 for 47,429, so that is about US$0.06 a month. Proposed limits: US$0.05 a run and US$0.50 a month, inside the US$10 cap. If the measured cost doesn't fit, stop and ask the owner. This spend doesn't count towards the one-off's US$5, but the job adds up every `classify_category` call ever made (US$3.06 so far) and stops at US$4.90: change that check (D-192).
  - The Phase 6 workflow rules and P7.29's `budget_blocked` handling; a row in the stale table (`pipeline/src/budget/stale.ts`), 2 days.
- **Out:** asking again about "unknown" products, a new model or prompt, changing the name rules.
- **Files:** `pipeline/src/jobs/categorize-ai.ts`, `pipeline/src/jobs/categorize-ai.test.ts`, `pipeline/src/cli.ts`, `pipeline/src/budget/stale.ts`, `pipeline/src/budget/stale.test.ts`, `.github/workflows/pipeline-off.yml`, `pipeline/test/`, `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** unit tests on the mock (an older product and an "unknown" one aren't sent again; a failed run's products are); the workflow test; a dispatch with its run URL, rows and `ai_calls` spend, and a second that sends nothing; 30 of the new categories checked by hand (fewer if fewer exist); the share of the last 7 days' products with a category, before and after; the projected monthly cost.

### [ ] P7.46 🟡 Split Kellogg's by category: cereal to WK Kellogg Co (Ferrero), snacks to Kellanova (Mars)
- **Slice:** evidence.
- **Goal:** each Kellogg's product shows the parent that makes it in Canada.
- **Deps:** P7.15, P7.35.
- **Origin:** follow-up of P7.15. The brand `kelloggs` (271 products) now leads to WK Kellogg Co → Ferrero, the owner's choice, but about 35 of its products are Kellanova snacks (Mars). `special-k` (17) and the misspelled `kellogs` (20) sit under Kellanova although they mix cereal and snacks.
- **🟡 Owner action:** approve the row-by-row proposal before the run.
- **In:** use the existing split-brand mechanism (P4.13, `link-brands`) for these three brands; cereal → WK Kellogg Co, snacks and bars → Kellanova. Products with no category stay with the owner's choice (Ferrero). First the proposal, then the run.
- **Files:** `pipeline/src/jobs/brand-list.ts`, `pipeline/src/jobs/brand-fix-list.ts`, `pipeline/src/jobs/link-brands.ts`, `pipeline/src/jobs/link-brands.test.ts`, `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** dry run, run, second run changes 0; 20 products of each side checked by name; `admin_scoring_targets()` before and after; no link a person decided is changed.

### [ ] P7.47 🟡 Give owners to the brands next to the first 40 scoring targets
- **Slice:** evidence.
- **Goal:** the products of these brands can show their owner's rating.
- **Deps:** P7.15, P7.35.
- **Origin:** follow-up of P7.15. The brands have no owner: `magnum` (45 products; probably The Magnum Ice Cream Company, but check for other goods named Magnum), `bonduelle` (36), `flora` (24; probably Flora Food Group), `arctic-gardens` (19; Nortera names it as its own), `old-dutch-canada` (3) and `old-dutch-restaurante` (1; probably Old Dutch Foods, today's suggestion points at a Dutch restaurant).
- **🟡 Owner action:** approve the proposed rows before the run.
- **In:** check each against a source and a sample of its products, propose rows for the owner in BRAND_AUDIT.md, then apply them through `brand-fix`.
- **Files:** `pipeline/src/jobs/brand-fix-list.ts`, `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** dry run, run, second run changes 0; before and after per brand.

### [ ] P7.48 Put the missing SEC CIKs on four company rows (Unilever, Restaurant Brands, Magnum, Keurig Dr Pepper)
- **Slice:** evidence.
- **Goal:** the CIKs are catalog facts with provenance, not a list in the code.
- **Deps:** P7.17, P7.35.
- **Origin:** found in P7.17.
- **In:** the catalog has no `sec_cik` for four scoring-list companies that file with the SEC, so P7.17 keeps them in `MISSING_CIKS` (`pipeline/src/sources/evidence/sec.ts`), read from SEC's company_tickers.json on 2026-12-22: `unilever-2` 0000217410, `restaurant-brands-international` 0001618756, `the-magnum-ice-cream-company` 0002071668, `keurig-dr-pepper` 0001418135. Set them on the rows through `brand-fix` (it has no action for a CIK yet), with provenance, then empty the list. The monthly Exhibit 21 import then also reads the 10-Ks of Restaurant Brands and Keurig Dr Pepper.
- **Files:** `pipeline/src/jobs/brand-fix.ts`, `pipeline/src/jobs/brand-fix.test.ts`, `pipeline/src/jobs/brand-fix-list.ts`, `pipeline/src/sources/evidence/`, `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** unit tests; dry run, run, second run changes 0; the four rows with their CIK and source; the SEC evidence sources find the same four companies with the list empty.

### [ ] P7.22 🟡 Score the rest of the 80% list
- **Slice:** scoring.
- **Goal:** the companies behind 80% of the products with a known owner have a reviewed rating, or a stated reason for having none.
- **Deps:** P7.15, P7.21, P7.46, P7.47, P7.48.
- **🟡 Owner action:** review each batch on the score review screen.
- **In:**
  - First run the evidence sources for the companies that became `ready` after P7.17.
  - Batches of about 10 from SCORING_LIST's `ready` rows, each under a per-run budget and each followed by the owner's review. If a session ends before a batch is reviewed, pause the task (the marker in **How this file works**) and name the batch.
  - After each batch: approved and rejected per category, the cost, and the running share of products that show a rating.
  - Companies with too little evidence are listed with what is missing (a source, or manual entry).
  - Then price the 90% list (97 companies today) in dollars and owner hours, for the owner to decide; a yes is a new task.
- **Out:** the long tail.
- **Files:** `docs/catalog/SCORING_LIST.md`, `docs/PROGRESS.md`.
- **Parallel:** no
- **Model:** sonnet
- **Verification:** per batch, the counts and the spend from `ai_calls`; at the end, the share of owned products with a published rating, and the state of each of the 40.

### [ ] P7.24 Publisher feeds (skipped, D-174)
- **Skipped (D-174, 2026-12-15):** no feed is approved. It comes back if the owner approves one. Nothing depends on it; P7.29 and P7.31 treat it as not applicable.
- **Slice:** articles.
- **Goal:** items from the approved feeds that name a catalog company or brand are in `documents`.
- **Deps:** P7.23, P6.16.
- **In:**
  - One `sources` row per approved feed (P7.4), each with its terms URL and check date. The umbrella `rss-publishers` row stays disabled.
  - A pipeline source that reads each feed with a conditional request (ETag or Last-Modified), no more often than P7.4 allows, and keeps only the items whose title or description names an approved company or brand (the exact name or an alias on word boundaries, with P7.23's rule for common words). Other items are counted and dropped; nothing about them is stored.
  - Stored: link, title, date, publisher. The description is read from the raw file for matching and tagging and is never in a table (S24).
  - The same candidate stage as P7.23.
- **Out:** the schedule (P7.29).
- **Files:** `supabase/migrations/`, `supabase/seed/`, `pipeline/src/sources/rss/`, `pipeline/src/sources/index.ts`, `docs/catalog/SOURCES.md`, `docs/COMMANDS.md`.
- **Parallel:** no
- **Model:** opus
- **Verification:** unit tests on recorded feeds (RSS, Atom, a 304, a malformed item); on the local stack two runs, the second writing 0; one real pass over the approved feeds: items read, matched and stored per feed, 5 example records; a second pass stores 0.

### [ ] P7.49 Evidence (d): GHGRP and NPRI facility records (skipped, D-197)
- **Skipped (D-197, 2026-12-22):** context only, and every company with an environment signal already has its second document, so it changes no rating today. Nothing depends on it; P7.31 treats it as not applicable.
- **Slice:** evidence.
- **Goal:** the scoring list's Canadian facilities in GHGRP (S32) and NPRI (S31) are stored as environment context.
- **Deps:** P7.17, P7.35.
- **Origin:** split off in P7.17.
- **In:** built as P7.17's sources were. Bulk CSVs (11 MB and 39 MB, annual; `open.canada.ca` has Crawl-delay 20). Join on the Business Number or the exact legal name; a name alone goes to review, never straight in. Both are context only in RUBRIC v1 (§3.1): they add a second document, never a signal. P7.3 found 7 of 10 companies.
- **Files:** `pipeline/src/sources/evidence/`, `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** the P7.16 checks per source; the coverage table again.

### [ ] P7.50 Evidence (f): Ontario OHS orders and UK modern slavery statements (skipped, D-197)
- **Skipped (D-197, 2026-12-22):** context only, ranked last by P7.3. Nothing depends on it; P7.31 treats it as not applicable.
- **Slice:** evidence.
- **Goal:** Ontario OHS field visits (S43) and the UK Modern Slavery Statement Registry (S48) are stored as labour context, or dropped on purpose.
- **Deps:** P7.17, P7.35.
- **Origin:** split off in P7.17.
- **In:** decide first whether they are worth building: both are context only in RUBRIC v1 (§3.3), P7.3 ranked them last, OHS counts follow store numbers and an order isn't a conviction, and the UK registry covers UK subsidiaries only. If built, as P7.17's sources were. CFIA and openFDA recalls (S37, S38) are not in any evidence task: a recall is no rubric category (RUBRIC §1), so they would only be product safety events.
- **Files:** `pipeline/src/sources/evidence/`, `docs/`.
- **Parallel:** no
- **Model:** opus
- **Verification:** the P7.16 checks per source; the coverage table again.

### [ ] P7.30 🟡 Auto-publish rule
- **Slice:** scoring.
- **Goal:** the owner decides, on numbers, whether any AI score may be published without their review (D-006).
- **Deps:** P7.22.
- **In:**
  - From every event the owner reviewed (P7.20, P7.22): how often an approval changed nothing, by category, confidence band, number of independent sources and whether two runs agreed. For each candidate rule (for example: confidence at or over a line, two independent sources, both runs agree, and no change of grade against the published version), what it would have published, and how many of those the owner had edited or rejected.
  - 🟡 The owner chooses: no rule (every score is reviewed, as now), a rule only for re-scores that don't change the grade, or a wider rule. Record it in D-006.
  - A chosen rule becomes a task: the job sets `decision_method = auto` only under the rule, and the admin screen shows which scores the rule published and lets the owner pull one back.
- **Out:** building the rule.
- **Files:** `docs/DECISIONS.md`.
- **Parallel:** no
- **Model:** opus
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
  - **Nothing left over:** no placeholder from P7.33 except for a skipped task, no unmerged `cc/*` branch, `docs/notes/` empty.
  - **Schedules:** each new scheduled job has a completed scheduled run and a row in the stale table; so do the jobs that were not due in the Phase 6 week (D-184): SEC EDGAR and Corporations Canada (2027-01-01), Wikidata with `defunct-owners` (2027-01-02) and the full OFF run (about 2026-12-28); no `pipeline-failure` or `budget-alarm` issue is open.
  - **Budget:** DB, Storage and the new tables against BUDGET, with an Actuals entry; `get_advisors` shows nothing new.
  - The full `npm run e2e` locally.
  - Then move the phase's rules to `docs/PLAN_ARCHIVE.md` with a milestone coverage table, as the earlier phases have.
- **Out:** fixing what it finds (each gap becomes a task).
- **Files:** `docs/PROGRESS.md`, `docs/PLAN_ARCHIVE.md`, `docs/catalog/BUDGET.md`.
- **Load:** high CPU, high memory
- **Parallel:** no
- **Model:** opus
- **Verification:** every line above has a result in PROGRESS, with its query or run URL; a line that fails is a new task, and the phase stays open until it is done.

## Phase 8 — User app screens (outline)

**Exit:** every baseline screen is rebuilt, matches `docs/baseline/` on web and Android, and reads the new catalog. The e2e suite covers the main flows.

### [ ] P8.0 Refine Phase 8 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Fields:** every task you create gets **Files**, **Model** and, where they apply, **Load** and **Parallel**, under the rules in **How this file works** and `CONTROL_CENTER.md`.
- **Deps:** P7.14, P7.32.
- **Parallel:** no
- **Model:** opus
- **Runs before Phase 7 ends (D-180).** Phase 8 is mostly `app/` and Phase 7 mostly `pipeline/`, and Phase 7's last tasks wait for owner reviews, so the two can overlap. A Phase 8 task that needs a Phase 7 result takes that task's ID in its Deps; the Phase 8 exit check takes `P7.31`. If the phases overlap, say in both "What runs together" tables which groups may run at once.
- **Shape it to run in parallel:** first one small groundwork task that runs alone (the migrations and types, the one read pattern, the routes and shared components, the seed rows the specs need); then one task per screen, each with its own route, component folder, data hook and spec; a merge task after each group. Do the Android checks in the merge tasks where that's enough, because there is one emulator.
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
- **Fields:** every task you create gets **Files**, **Model** and, where they apply, **Load** and **Parallel**, under the rules in **How this file works** and `CONTROL_CENTER.md`.
- **Deps:** P8.0, P7.31.
- **Parallel:** no
- **Model:** opus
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
- **Fields:** every task you create gets **Files**, **Model** and, where they apply, **Load** and **Parallel**, under the rules in **How this file works** and `CONTROL_CENTER.md`.
- **Deps:** P9.0.
- **Parallel:** no
- **Model:** opus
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
- **Files:** `app/src/lib/auth/`, `app/src/app/auth.tsx`, `e2e/auth.spec.ts`.
- **Load:** high memory
- **Model:** opus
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
- [x] P6.16 Phase 6 exit check

### Phase 7 — AI enrichment: scores and articles

- [x] P7.0 Refine Phase 7
- [x] P7.1 Spike: one AI module, two runtimes
- [x] P7.2 AI module: real calls, the cost log and the spend guard
- [x] P7.3 Research: evidence sources for the five rubric categories
- [x] P7.4 Research: the publisher feed list
- [x] P7.5 The scoring list
- [x] P7.6 🟡 Rubric v1 and the staleness rule
- [x] P7.7 Score logic: output schema, roll-up and the citation check
- [x] P7.8 Read model: published ratings, own or inherited
- [x] P7.9 App: the rating block on the company and product pages
- [x] P7.10 Score review: the decision RPCs
- [x] P7.11 Admin: review one company's scores on one screen
- [x] P7.12 Method page, rating wording and the dispute route
- [x] P7.13 Article review: RPCs and the admin screen
- [x] P7.14 App: articles on the company page
- [x] P7.32 Local stack: a lock, so two tasks can share it
- [x] P7.33 Groundwork: the shared schema and registrations for evidence, articles and AI categories
- [x] P7.15 🟡 Apply the scoring-list corrections
- [x] P7.16 Evidence (a): the evidence record and the first source
- [x] P7.27 AI categories: measure on the gold sample
- [x] P7.23 GDELT: articles for the scoring list
- [x] P7.34 Merge: first evidence source, GDELT and the AI category measurement
- [x] P7.17 Evidence (b): the other automated sources
- [x] P7.18 Scoring job: one company into the review queue
- [x] P7.25 Article tagging job
- [x] P7.28 AI categories: apply
- [x] P7.35 Merge: evidence sources, the scoring job, the tagging job and AI categories
- [x] P7.38 CI: pull the types-check image from ghcr.io, not public.ecr.aws
- [x] P7.39 Evidence (c): SBTi climate targets and Competition Bureau findings
- [x] P7.40 Evidence (e): S-211 reports and US lobbying filings
