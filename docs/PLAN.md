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
| M4 Taxonomy | the Sarvis taxonomy, OFF tag mappings, then categories from names for products with no tags | P4.8, P4.9, P4.32 (done); P4.17 |
| M5 Brands | brand keys, the private-label seed, brand rows from OFF strings, product → brand links | P4.11, P4.12 (done); P4.13 |
| M6 Brand → company | evidence from several sources per edge, resolver candidates, the brand gold set, calibration | P4.10 (done); P4.14, P4.15, P4.16 |
| M7 Product matcher | candidate RPC plus scoring, the product gold set, calibration of the legacy tiers | P4.18, P4.19, P4.20, P4.21 |
| M8 Price sanity | `price_sanity_bounds` from StatCan and observed prices, wired into validation | P4.22 |
| M9 Coverage and data fixes (review) | the coverage probe, the audit of approved Wikidata matches, the lone-foreign-candidate rule, corporate top parents, Wikidata families, generic items, the banner seed | P4.24, P4.27, P4.29 (done); P4.34 to P4.39, P4.25, P4.26, P4.33, P4.28 |
| M10 Operations pulled forward (review) | pipeline hardening, the scheduled OFF refresh and keep-alive, dev-database checks in CI, raw retention | P2.24, P6.1, P6.2, P6.3 (all done) |
| Exit criteria | | P4.23 |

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

**Waiting on the owner in this phase:**
- **P4.25:** starts with a short list for the owner to approve (built by P4.34 to P4.39) (corrections to matched brands). P4.13, and the brand and matcher work after it, wait on it. (P4.12's list was approved and written on 2026-12-07.)

### [~] P4.25 🟡 Apply the approved brand corrections
- **Slice:** brand-resolver.
- **Origin:** the 2026-11-10 review (`docs/REVIEW.md`, D-080). The audit itself is P4.34 to P4.39.
- **Goal:** the brand strings on the most products point at the right brand and owner before P4.13 links products to them (review H-1; amends D-054 for these brands only, D-080).
- **Deps:** P4.34, P4.35, P4.36, P4.37, P4.38, P4.39.
- ✅ 2026-12-07: the owner approved the whole list as written in the Control Center ("Approve"). Built row 215 stays as is until the Hershey deal closes (nothing to write). Split rows (19, 221, 234, 242, 254) get no write; P4.13 sets them by category.
- **Split (2026-12-07, too big for one session):** the corrections need new write kinds (close a wrong edge, re-point an owner, drop and lock an alias, merge brands) that `brand-seed` doesn't have.
  - **P4.25a:** a `brand-fix` job (new write kinds, unit tests on memory deps) plus `brand-fix-list.ts` holding the approved rows 1 to 255 as data (wrong, no-owner and split-excluded rows; correction tables are in the PROGRESS entries for P4.36 to P4.39, rows 1 to 190 in P4.36 to P4.38). No dev writes yet beyond a `--dry-run`.
  - **P4.25a split again (2026-12-07, still too big: ~70 rows each need brand and company slugs looked up on dev):**
    - ✅ **P4.25a-1 (done 2026-12-07; the list ships empty, P4.25a-2 and -3 fill it):** the `brand-fix` job and its unit tests (memory deps), with write kinds: `addOwner` (new current owner edge, approved as admin), `closeOwner` (wrong edge set to `rejected`, never deleted, audit row), `addParent` (reuse brand-seed's company edge writer), `dropAlias` (remove a spelling and lock `aliases`), `setCountry` (company country, locked), `mergeBrand` (`status = merged`, `merged_into_id`), `newCompany`/`newBrand` (reuse brand-seed). Plus an `IGNORED_KEYS` export (key → brand slugs P4.13 must not link it to, for wrong matches made through the brand *name*, e.g. `clubhouse`→GB Clubhouse) which P4.13 must read like the seeded keys of D-099. Register in `jobs/index.ts`. List file starts with 3 sample rows (Lay's, Heinz, Dairyland).
    - ✅ **P4.25a-2 (done 2026-12-07):** list rows 1 to 130 of BRAND_AUDIT (slugs looked up on dev, `brand-fix-list.ts` filled, `--dry-run` finds 60 items). Rows left without a write: 22 Dare and 58 Old Dutch (independent, nothing wrong), 130 Philadelphia (split, P4.13). P4.25a-3 must not repeat the `bimbo-canada` → `grupo-bimbo` parent edge (added here for Dempster's) or the `oikos-danone`/`kind-snacks`/`iga-canada`/`club-house`/`cracker-barrel-cheese`/`leclerc` brands.
    - ✅ **P4.25a-3 (done 2026-12-07):** list rows 131 to 255; `--dry-run` finds 114 items in all. No write: 147 POM (brand `defunct`, job only edits active brands), 152, 158, 221, 234, 242, 254 (split), 203 LOOP Mission, 215 Built, 223 Haiku. Row 244 Nakd links straight to `lotus-bakeries` (a new child company can't take a parent edge in the same run).
  - Dev slugs already seen: owners `pepsico-2`, `frito-lay`, `keurig-dr-pepper`, `kraft-heinz-2`, `mars-incorporated`, `ferrero-spa`, `ferrara-candy-company`, `mondelez-international`, `conagra-brands-inc`, `saputo`, `lassonde-industries`, `mccormick-and-company`, `lactalis`, `bimbo-canada`, `grupo-bimbo`, `monster-beverage`, `the-coca-cola-company`, `andros`, `barcel`, `bel`, `godiva-chocolatier`, `wk-kellogg-co`, `welchs`, `the-magnum-ice-cream-company`, `lotus-bakeries`, `natures-path`, `jim-pattison-group`, `metro`, `sobeys`. Duplicates with `pending` status (`pepsico`, `kraft-heinz`, `mars`, `general-mills`, `coca-cola`, `danone`) must not be used; the `-2` / `-us` / approved ones are right. Missing (new companies): Groupe Biscuits Leclerc, Sollio, J.D. Irving, Seneca Foods, Heartland Food Products Group, Trek One Capital, Yıldız Holding, FGF Brands, Pure Vita Labs, Picard Peanuts, WM Partners, Milkfed, Alfred Ritter, Natural Balance Foods, National Grape Cooperative, Nutriart, Tropicana Brands Group (check each first).
  - **P4.25b:** run it on dev, then the verification below.
- **In:**
  - Write the corrections with the `manual` source. A wrong approved edge is rejected or closed, never deleted, and the misleading alias is removed and locked so the string stops matching.
- **Out:** brands on fewer than 20 products.
- **Files:** `pipeline/src/jobs/brand-fix.ts` (new, built on `admin-writes.ts` and `brand-seed.ts`), `brand-fix-list.ts`, tests.
- **Verification:**
  - As `anon`, each corrected string resolves to the right owner through `brand_current_owner`, or to none.
  - A second run changes nothing. A Wikidata sample re-run doesn't undo a correction.

### [ ] P4.26 Wikidata: hold a lone foreign candidate
- **Slice:** source-wikidata.
- **Origin:** the 2026-11-10 review (`docs/REVIEW.md`, D-080).
- **Goal:** the class of error behind H-1 isn't approved again.
- **Deps:** P4.25.
- **In:**
  - In the `single` tier, a candidate whose country is set and is neither CA nor US is written with `auto_hold` (pending, hidden) when its string is on 20+ products, and gets one `review_queue` row. Below 20 products the current rule stays.
  - Bump the `wikidata` `method_version`, and record the rule under D-066.
- **Out:** re-matching the whole catalog. The P4.25 corrections stand.
- **Files:** `pipeline/src/sources/wikidata/`, tests, `docs/DECISIONS.md`.
- **Verification:**
  - Unit tests with the real cases: Leclerc, Dairyland and Ziggy's are held; Nestlé (CH) is held and queued; a lone CA or US candidate is approved as before.
  - A `--dry-run --sample` reports how many picks the rule holds.

### [ ] P4.33 Wikidata: a family is an individual
- **Slice:** source-wikidata.
- **Origin:** found in P4.27.
- **Goal:** new family rows from Wikidata get `kind = individual`, so the corporate top-parent walk (D-097) stops below them without a manual fix.
- **Deps:** P4.27.
- **In:** add Wikidata family (Q8436) and royal family (Q2006518) to `KIND_BY_CLASS` in `pipeline/src/sources/wikidata/map.ts` as `individual`, with a test, and bump the `wikidata` `method_version`. Add foundations (Q157031) as `nonprofit` if a sample shows they come in as `company` (Olvi Foundation does).
- **Out:** re-typing the rows P4.27 already locked.
- **Files:** `pipeline/src/sources/wikidata/map.ts`, tests, `docs/DECISIONS.md` (D-066, D-097).
- **Verification:** unit tests with Sobey family and Cargill family. A `--dry-run --sample` reports the kinds it would change.

### [ ] P4.13 Brand rows and product links
- **Slice:** brand-resolver.
- **Goal:** OFF strings become brands, and products get `brand_id`.
- **Deps:** P4.2, P4.7, P4.12, P4.25.
- **In:**
  - A `link-brands` job: match keys against brand names and aliases, add new spellings as aliases, create a brand for each remaining key, and set `products.brand_id`.
  - **Exception to "add new spellings as aliases" (review H-2):** 1,247 of the 1,759 approved brands share a Wikidata item with a company and carry the company's name ("Mondelez International", "Kraft Foods Group"). A key that reaches such a brand only through an alias becomes its own brand, named from the commonest OFF spelling, with a derived `owner` edge to that company (`brand-resolver` method version, approved because the Wikidata match already is). So Cadbury and Christie are two brands owned by Mondelez, not two aliases of a brand called "Mondelez International".
  - New brands are auto-approved (D-054): add `off` to `AUTO_APPROVE.brands`. `source_id` is OFF, `method = derived`, and `brand_text` stays on the product.
  - No per-product `match_candidates` rows. They would blow the budget, and an exact key match has no score to review.
  - Slugs from the key, with collisions handled.
  - **Seeded keys win (D-099, from P4.12):** a key in the P4.12 seed list (`pipeline/src/jobs/brand-list.ts`) links to the seeded brand even when another brand has the same name or alias key (`pc` → President's Choice, not The Canadian Press).
- **Out:** owners for the new brands (P4.14–P4.16).
- **Files:** `pipeline/src/jobs/link-brands.ts`, `pipeline/src/db/writers/review.ts`, tests, `docs/catalog/BUDGET.md`.
- **Verification:**
  - Sample, then full, then a second run with 0 changes.
  - Counts: brands created, aliases added, products linked, and products with `brand_text` left unlinked (expected: only stoplisted strings).
  - As `anon`, a sample product returns its brand, and a legacy brand stays hidden.
  - As `anon`, a Cadbury product and a Christie product show their own brand names and the same owner.
  - Budget check (20,000 brands estimated).

### [ ] P4.14 Brand → company candidates
- **Slice:** brand-resolver.
- **Goal:** every brand without an owner gets scored candidates, with each rule's reason stored.
- **Deps:** P4.10, P4.13.
- **In:**
  - A `brand-candidates` job, writing `match_candidates` with `kind = brand_company`. Tiers: exact company name or alias; the legacy BulkBrandLink rules (text equals brand; name starts with brand, longest wins; company owns exactly one brand); trigram fuzzy through the expression index with `%`, not a full scan.
  - `features` holds the inputs. Common-word brands (Selection, Aurora, Cedar) need a guard, since a one-word exact match to an unrelated company is the likeliest false positive.
  - A score floor and at most 2 candidates per brand, to fit the 40,000-row budget.
  - Scores stay uncalibrated, and nothing is accepted yet.
- **Out:** accepting links (P4.16).
- **Files:** `pipeline/src/jobs/brand-candidates.ts`, `packages/core/src/match/brand.ts`, a new migration if an RPC is needed, tests, `docs/catalog/BUDGET.md`.
- **Verification:**
  - Counts per tier, brands with no candidate, and run time at full size.
  - 5 examples per tier. A second run changes nothing. Budget check.

### [ ] P4.15 Gold-set harness and the brand gold set
- **Slice:** gold-set.
- **Goal:** ~100 labelled brand → company pairs and a script that scores any matcher against them.
- **Deps:** P4.14.
- **In:**
  - `docs/catalog/gold/brand_company.csv`: stratified across tiers and product counts, with extra pairs near likely thresholds, and including brands with no real owner in the catalog so recall has a true denominator. A fixed 50/50 tune and test split by hash.
  - **Chains that are already approved are sampled too (review H-1).** At least 40 of the 100 rows are OFF string → brand → owner chains that Wikidata or the seed approved, drawn in proportion to product count. Without them the set measures only the new resolver, and the links users will see most go unmeasured.
  - Labels come from evidence (the company's site, Wikipedia, a filing), with the URL per row. **Claude does the labelling, so PROGRESS lists 15 rows for the owner to spot-check.**
  - `npm run pipeline -- eval <set>`: precision and recall per tier and threshold, Wilson intervals, and the wrong pairs by name.
- **Out:** choosing thresholds (P4.16).
- **Files:** `docs/catalog/gold/`, `pipeline/src/eval/`, tests, `CLAUDE.md`.
- **Verification:**
  - Unit tests on a small synthetic set with known precision and recall.
  - The script runs on the real set, and the per-tier table goes in PROGRESS.
  - Precision on the already-approved chains is reported on its own, per string and weighted by product count.
  - Every row has a label and evidence.

### [ ] P4.16 Calibrate and apply brand links
- **Slice:** brand-resolver.
- **Goal:** apply the links the evidence supports, and route the rest as the owner decided.
- **Deps:** P4.15.
- **In:**
  - Pick per-tier thresholds on the tune half, and report precision on the test half.
  - **Above the threshold:** the candidate is `accepted` / `auto`, and a `brand_ownership` edge with `match_candidate_id` is approved and visible. Respect the one-current-owner index; a conflict stays pending.
  - **Below it (D-077):** the candidate stays `pending`, and users see the brand with no owner. Brands on 20+ products get one `review_queue` row (`match_candidate`). A big brand with no candidate gets a `brand` row. The long tail gets no queue row.
  - If no tier reaches 95%, nothing is auto-accepted, and PROGRESS says so.
- **Out:** the review UI (Phase 5).
- **Files:** `pipeline/src/jobs/apply-brand-links.ts`, tests, `docs/catalog/BUDGET.md`, `docs/DECISIONS.md`.
- **Verification:**
  - `eval` on the test half: precision ≥ 95%, reported with its interval.
  - Coverage: the share of products whose brand has an owner, before and after.
  - Queue rows added (expected: at most ~525). As `anon`, a sample chain reads through `product_ownership_chain`, and a pending link doesn't.
  - A second run changes nothing.

### [ ] P4.28 Generic items for products with no barcode
- **Slice:** taxonomy.
- **Origin:** the 2026-11-10 review (`docs/REVIEW.md`, D-080).
- **Goal:** a receipt line for bananas or chicken breast matches something and counts in spending (review H-5). OFF holds almost none of these, and nothing else in the plan models them.
- **Deps:** P4.8, P4.24.
- **In:**
  - `products.is_generic` boolean, default false. A generic item has no GTIN and no brand, an `external_id` under the `sarvis-derived` source, and a leaf category.
  - A seed of about 150 to 300 items, built from the taxonomy leaves P4.8 marked for produce, meat, seafood, bakery, deli and bulk, and from the StatCan product list.
  - Each has an English and a French name, plus common receipt spellings as aliases for the matcher (P4.18).
  - Generic items never show an owner or a grade. The app labels them "fresh item, no brand" (Phase 8).
  - Provenance: `method = derived` and the seed file's version. Approved automatically, as reference data like the taxonomy.
- **Out:** PLU code lists (check the IFPS terms first; a separate task if wanted). Prices.
- **Files:** a new migration, `docs/catalog/GENERIC_ITEMS.md`, `pipeline/src/jobs/generic-items.ts`, tests, `packages/core/src/db/database.types.ts`, `docs/catalog/DATA_MODEL.md`.
- **Verification:**
  - Count by top-level category, and 10 examples.
  - If P4.24 has run: the share of its no-barcode lines that now have a generic item.
  - As `anon`, a generic item reads with no brand and no owner. A second run changes nothing. Advisors are clean.

### [ ] P4.17 Categories from product names
- **Slice:** taxonomy.
- **Goal:** cover the 58% of products OFF gives no category, without guessing.
- **Deps:** P4.9, P4.13, P4.15.
- **Timebox (review M-10, D-080):** one session. Apply the rules that reach 95%, report the coverage, and stop. The owner has approved a one-off AI classification for what's left (hard cap US$5), which runs in Phase 7 once the OpenRouter module exists and is measured on this task's gold sample.
- **In:**
  - A `categorize-names` job with free rules only: keyword rules on the name in English and French, then brand majority (a brand with ≥ 80% of its categorised products in one node).
  - Each rule has its own `category_rule` code.
  - A gold sample of ~200 uncategorised products, labelled and split as in P4.15. Rules that don't reach 95% aren't applied, so those products stay uncategorised.
  - **If coverage stays low**, report the gap. The AI classifier is approved (D-080) and is a Phase 7 task.
- **Out:** AI classification (Phase 7).
- **Files:** `pipeline/src/jobs/categorize-names.ts`, `packages/core/src/category-rules.ts`, `docs/catalog/gold/category.csv`, tests.
- **Verification:**
  - `eval`: precision per rule on the test half.
  - Share of all products with a category, before and after.
  - A second run changes nothing. Budget check.

### [ ] P4.18 Product matcher
- **Slice:** product-matcher.
- **Goal:** text in, ranked products out, with a score and a reason.
- **Deps:** P4.5, P4.13.
- **In:**
  - A SQL candidate RPC using `normalize_match_text` with the `%` operator on the existing trigram index. This fixes the legacy problem where no index applied (CATALOG_REVIEW §5).
  - `scoreProductMatch()` in `packages/core/src/match/`, in order: GTIN exact, listing exact (banner + normalized text, which replaces legacy `product_aliases`), name exact, brand + name, fuzzy name/brand/size. Size agreement counts through `parseSize`. The legacy tier values are the starting scores.
  - An abbreviation expander for receipt text (`BTRMLK`), table-driven and tested.
  - Generic items (P4.28) are candidates too, through their aliases, so a no-barcode line can match at category level. A branded product outranks a generic item at the same score.
  - A helper that writes a decision to `match_candidates` (`listing_product`), for Phase 8 to call.
  - Latency target: under 200 ms per line at 95k products, because a receipt has ~30 lines.
- **Out:** edge functions and the app. Choosing thresholds (P4.21).
- **Files:** `packages/core/src/match/product.ts`, tests, a new migration, `packages/core/src/db/database.types.ts`.
- **Verification:**
  - Unit tests per tier. `explain analyze` shows the trigram index in use, and the timings go in PROGRESS.
  - 10 example queries with results.
  - RLS check: the RPC returns only what the caller may see.

### [ ] P4.19 Product gold set: catalog pairs
- **Slice:** gold-set.
- **Goal:** ~100 labelled pairs from real catalog text.
- **Deps:** P4.15, P4.18.
- **In:**
  - `docs/catalog/gold/product_catalog.csv`: OFF near-duplicates and hard negatives (same brand and line, different size or flavour), sampled from trigram neighbours and stratified by score. Includes products with `gtin` null. Pairs sharing a GTIN through `product_sources` are easy positives, so they're capped at 10%.
  - Labels from OFF's pages and photos, with the URL per row. 15 rows for the owner to spot-check.
- **Out:** calibration (P4.21).
- **Files:** `docs/catalog/gold/product_catalog.csv`, `docs/catalog/gold/README.md`.
- **Verification:**
  - `eval` runs with the starting tiers, and the table goes in PROGRESS.
  - Every row has a label and evidence, and the balance of positives and negatives is reported.

### [ ] P4.20 Product gold set: receipt lines
- **Slice:** gold-set.
- **Goal:** the owner's real receipt lines labelled with their true product (18 lines; there were meant to be ~100, D-082).
- **Deps:** P4.18, P4.24.
- **In:**
  - **The lines are in** `docs/catalog/gold/receipt_lines.csv` from P4.24: 18 lines from 2 receipts, 15 identified. The owner has no more receipts (D-082), so the task runs on these and doesn't wait. Lines added later (Phase 8 receipt scans by the owner) are appended under the same rules. This task adds the true product for each line and runs the matcher on them.
  - `docs/catalog/gold/receipt_lines.csv` holds **only the line text**, the banner name and the label. The repo is public, so each line is checked by hand for card digits, loyalty numbers, names and addresses. No store location, date, totals or images are committed.
  - A line with no true match in the catalog is labelled `none`. That's useful in itself: it measures how much of what people buy the catalog covers.
- **Out:** receipt OCR (Phase 8). Lines are matched as typed.
- **Files:** `docs/catalog/gold/receipt_lines.csv`, `docs/catalog/gold/README.md`.
- **Verification:**
  - A scan for long digit runs and the owner's name and email finds nothing.
  - `eval` runs with the starting tiers, and the table goes in PROGRESS.
  - The share of lines labelled `none` is reported.

### [ ] P4.21 Calibrate the product matcher
- **Slice:** product-matcher.
- **Goal:** tier scores and thresholds that come from data, replacing the legacy hand-picked values.
- **Deps:** P4.19, P4.20.
- **In:**
  - Tune tier scores and the auto-accept threshold on the tune half of the catalog set. Report catalog pairs and receipt lines separately, because receipts will be worse and need their own threshold.
  - **The receipt set is too small to split** (15 identified lines, D-082). Report the matcher's result on all of it, with no tuning on it. Receipt matches need user confirmation until the set holds about 100 lines.
  - Record the thresholds in core and in DECISIONS, with a `match_method_version` bump.
  - If receipt lines can't reach 95% at a useful recall, say so. Every receipt match then needs user confirmation, which is an input to Phase 8's UX.
- **Out:** Phase 8 wiring.
- **Files:** `packages/core/src/match/product.ts`, tests, `docs/DECISIONS.md`.
- **Verification:**
  - `eval` on the catalog test half: auto-accept precision ≥ 95%, or the shortfall reported plainly. `eval` on all the receipt lines, reported as a small sample.
  - Recall at that threshold, and the wrong pairs by name.

### [ ] P4.22 Price sanity bounds
- **Slice:** price-sanity.
- **Goal:** a bad price fails validation before it's written.
- **Deps:** P4.5, P4.9.
- **In:**
  - Map each StatCan product to a category (`reference_prices.category_id`), and convert its units through `parseSize` (`200 grams`, `per kilogram`, `unit`).
  - **The `reference_price` writer has the P4.2 bug** (found there): it sends `category_id: … ?? null` and StatCan sends `category_slug: null`, so a re-run would erase the mapping. Fix it the same way, or have the source name the slug, and re-run StatCan to prove it (D-079).
  - A `price-bounds` job builds `price_sanity_bounds` per category × unit basis from StatCan history and observed `price_observations`, with wide margins (a sale isn't an error). A category with no data takes its parent's bounds, and a price with no bound passes unchecked. `basis` records how each bound was made.
  - Wire the bounds into `evaluateBatch` for Open Prices, through the existing `PriceBounds` hook.
- **Out:** receipt prices (Phase 8 uses the same bounds).
- **Files:** `pipeline/src/jobs/price-bounds.ts`, `pipeline/src/sources/open-prices/`, tests.
- **Verification:**
  - An Open Prices re-run: report `price_sanity` failures and examine each one. A good price that fails means the margin changes.
  - A unit test with a planted 100× price and a planted 1/100 price, both caught.
  - Coverage: the share of categories and of priced products with a bound.

### [ ] P4.23 Phase 4 exit check
- **Slice:** release-check.
- **Goal:** prove the exit criteria.
- **Deps:** every Phase 4 task.
- **In:**
  - `eval` on every gold set, and each exit line with its number.
  - Catalog coverage: the share of products with a brand, an owner chain, a category and a size, compared with the start of the phase. Add how many have both a leaf category and a size, since Phase 9 needs both.
  - **Basket coverage (review C-1, C-2):** the P4.24 numbers; the share of receipt gold lines the matcher gets right; the share of products with a leaf category and an owner (the pool alternatives can draw from); the count of products with any price, and of store × product pairs with one. State plainly what Phase 9 can and can't offer on this data.
  - Every job run twice, with no changes on the second run.
  - A visibility check as `anon` (nothing pending or legacy), advisors, BUDGET §1 re-added against the measured DB size, and the latest CI run.
- **Out:** fixing what it finds. Each gap becomes a task.
- **Files:** `docs/PLAN.md`, `docs/PROGRESS.md`, `docs/catalog/BUDGET.md`.
- **Verification:** every item above is in PROGRESS with its number. Failures are reported as they are, and the phase closes only when the exit lines pass or the owner accepts the gap.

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

### [ ] P1.18 Auth hardening before user data exists
- **Slice:** auth.
- **Origin:** the 2026-11-10 review (`docs/REVIEW.md`, D-080).
- **Goal:** a link can't swap the signed-in account, and an offline start doesn't sign the user out (review M-1, M-2).
- **Deps:** P1.15.
- **In:**
  - Move email links to the PKCE flow (`exchangeCodeForSession`). Tokens in a URL's query or fragment are no longer accepted.
  - A link for a different user while someone is signed in is refused with a message.
  - Start-up: after a short timeout with no network, keep the stored session and show an offline state with retry, instead of `/auth`.
  - On a warm start, set the recovery state before the session, so the tabs don't flash before "Set a new password".
  - Amend D-028.
- **Out:** encrypted session storage on Android (Phase 10).
- **Files:** `app/src/lib/auth/**`, `app/src/lib/supabase.ts`, `app/src/app/_layout.tsx`, `e2e/auth.spec.ts`, `scripts/dev-recovery-link.ts`, `docs/DECISIONS.md`.
- **Verification:**
  - e2e: the reset and confirmation flows still pass; a URL carrying another user's tokens doesn't change the session.
  - A test with the network blocked shows the offline state, not `/auth`.
  - Android: a recovery link opens "Set a new password" (mobile MCP screenshot).

### [ ] P1.19 Small app fixes from the review
- **Slice:** navigation.
- **Origin:** the 2026-11-10 review (`docs/REVIEW.md`, D-080).
- **Goal:** clear the low-severity items in one pass (review L-1, L-2, L-5, L-6, L-7).
- **Deps:** P1.13.
- **In:** a `+not-found` screen in the app's look; no public sitemap; dev routes left out of production builds; a root error boundary; `accessible` and a role on GradeBadge, RatingPill and ScoreRing; `aria-pressed` on filter chips; the duplicate `eslint-config-expo` entry removed.
- **Owner action:** turn on leaked-password protection in the Supabase Auth settings (review L-3).
- **Out:** new features.
- **Files:** `app/src/app/**`, `app/src/components/ui/**`, `app/package.json`, `e2e/`.
- **Verification:** a production export served locally: `/no-such-route` shows the new screen, and `/_sitemap` and `/dev/gallery` are not found. e2e passes.

### [ ] P1.20 Guest access to the catalog screens
- **Slice:** auth.
- **Origin:** the 2026-11-10 review (`docs/REVIEW.md`, D-080).
- **Goal:** search, scan, product and company pages work without an account (owner decision, D-080). RLS already lets `anon` read the approved catalog.
- **Deps:** P1.18.
- **In:**
  - The root guards open the tabs, `product/[id]`, `company/[id]`, about, help and privacy to signed-out users. History, receipts, profile and settings still need a session, and show a "Sign in to keep your history" state with a button to `/auth`.
  - The profile button becomes "Sign in" when signed out. After sign-in the user returns to where they were.
  - No write happens for a guest: nothing is logged to a user table.
- **Out:** anonymous Supabase sign-ins (D-015: none). Saving a guest's scans on the device.
- **Files:** `app/src/app/_layout.tsx`, `app/src/app/(tabs)/**`, `app/src/components/navigation/**`, `e2e/auth.spec.ts`, `e2e/navigation.spec.ts`, `docs/DECISIONS.md`.
- **Verification:**
  - e2e: signed out, `/` and `/product/<id>` open; `/settings` and `/admin` still land on `/auth`; the History tab shows the sign-in state.
  - Web and Android screenshots of the signed-out home and History tab.

### [ ] P4B.1 Search
- **Slice:** search.
- **Goal:** find a product, brand or company in the real catalog by typing.
- **Deps:** P4.16, P4.27, P1.20.
- **In:**
  - A `search_products` RPC (security invoker, the trigram index, limit and offset) returning name, brand, size, image key and owner. Generic items are left out.
  - The Search screen to baseline `07` to `09`: input, filter chips, results, empty and no-results states, loading and error states.
- **Out:** search history. Barcode entry (P4B.3).
- **Files:** a new migration, `supabase/tests/`, `packages/core/src/db/database.types.ts`, `app/src/app/(tabs)/search.tsx`, `app/src/components/search/**`, `app/src/lib/catalog/**`, `e2e/search.spec.ts`.
- **Verification:**
  - RLS check: the RPC returns only approved, active products as `anon`.
  - `explain analyze` shows the index and under 200 ms. e2e finds a known product.
  - Web and Android screenshots against the baseline.

### [ ] P4B.2 Product page
- **Slice:** product.
- **Goal:** a product shows who makes it and who owns them.
- **Deps:** P4B.1.
- **In:**
  - Baseline `13`: name, size, labels, the OFF image with its attribution, brand → owner → top parent from `product_ownership_chain`, and a link to the source page.
  - "Not yet rated" where there's no published score. A product with no brand or no owner says so plainly.
  - Loading, error and not-found states.
- **Out:** prices, alternatives, features and transparency steps (Phase 8, 9).
- **Files:** `app/src/app/product/[id].tsx`, `app/src/components/product/**`, `app/src/lib/catalog/**`, `e2e/product.spec.ts`.
- **Verification:** e2e opens a product with a full chain, one with no owner and an unknown id. Web and Android screenshots against the baseline.

### [ ] P4B.3 Barcode scan
- **Slice:** scan.
- **Goal:** scanning a barcode opens its product.
- **Deps:** P4B.2.
- **In:**
  - Camera scanning on Android with `expo-camera` (a new dependency, recorded in DECISIONS), and typed entry on web and as a fallback.
  - The code goes through `normalizeGtin` (UPC-E arrives as 8 digits, P4.1), then a lookup by GTIN.
  - A clear "not in the catalog yet" state for a miss, and a permission-denied state.
- **Out:** an OFF API lookup on a miss (P4B.6, added after P4.24). Receipt scanning (Phase 8). Saving the scan to history (Phase 8).
- **Files:** `app/src/app/(tabs)/scan.tsx`, `app/src/components/scan/**`, `app/app.json`, `app/package.json`, `e2e/scan.spec.ts`, `docs/DECISIONS.md`.
- **Verification:**
  - Emulator: a UPC-A and its UPC-E reach the same product (mobile MCP).
  - e2e for typed entry: a hit, a miss and an invalid code.

### [ ] P4B.4 Company page
- **Slice:** company.
- **Goal:** a company shows what it is, what it owns and who owns it.
- **Deps:** P4B.2.
- **In:** baseline `16`: the Wikipedia summary with its CC BY-SA link, the brands it owns, its parent chain (ending at an organisation, P4.27), and "Not yet rated". Loading, error and not-found states.
- **Out:** scores, articles and events (Phase 7, 8).
- **Files:** `app/src/app/company/[id].tsx`, `app/src/components/company/**`, `app/src/lib/catalog/**`, `e2e/company.spec.ts`.
- **Verification:** e2e opens a company with a parent and one without. Web and Android screenshots against the baseline.

### [ ] P4B.6 OFF API lookup on a scan miss
- **Slice:** scan.
- **Origin:** added by P4.24.
- **Goal:** a scanned barcode that isn't in the catalog still finds its product when OFF has it outside the Canadian set. P4.24 found 5 of 8 barcoded food lines (D-082).
- **Deps:** P4B.3.
- **In:**
  - On a miss, one server-side call to the OFF product API (S2, approved as a lookup fallback only), within its rate limits and with the pipeline's User-Agent.
  - A hit is shown with its source and stored through the OFF mapping (`off@` version, provenance, `review_status` as for OFF rows), so a second scan reads it from the catalog. A miss is cached so it isn't asked again soon.
  - The app never calls OFF directly.
- **Out:** name search against OFF. Non-food products (food only for now, D-082).
- **Files:** to be set when the task starts (an Edge Function or the API layer chosen in P4B.1), `docs/catalog/SOURCES.md`, `docs/DECISIONS.md`.
- **Verification:**
  - A code that's in OFF but not in the catalog is found and stored. A second scan makes no OFF call. A code OFF doesn't have shows "not in the catalog yet".
  - e2e with the OFF call mocked. One live call on a real code, reported in PROGRESS.

### [ ] P4B.5 🟡 Owner walkthrough and exit check
- **Slice:** release-check.
- **Goal:** a person who knows the products judges the data, before more is built on it.
- **Deps:** P4B.1 to P4B.4, P4B.6.
- **In:**
  - **🟡 The owner looks up 30 products they know,** by search and by scan, and notes anything wrong, missing or odd.
  - Each note becomes a correction through the `manual` source, a PLAN task, or a stated "won't fix".
  - The exit lines above are checked, with the full e2e run and the latest CI run.
- **Out:** fixing what it finds. Each gap becomes a task.
- **Files:** `docs/PLAN.md`, `docs/PROGRESS.md`.
- **Verification:** the 30 results are in PROGRESS, each with a verdict. The phase closes when the owner accepts the list.

---

## Phase 5 — Admin portal: catalog tools (outline)

**Exit:** an admin can review matches and ownership, see the quality dashboard, and browse and edit every catalog entity with its provenance. Verified with Playwright screenshots. (Bulk CSV import left the exit when the owner deferred it, D-080.)

### [ ] P5.0 Refine Phase 5 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Deps:** P4.23, P4B.5.
- **Inputs from the review (D-080):**
  - **Build the review queue and the quality dashboard first.** Phase 4 leaves several hundred open queue rows and nothing can clear them. Review one company or brand per screen, not one row at a time.
  - **Deferred by the owner:** CSV bulk import, and triggering pipeline runs from the portal. Runs start from GitHub Actions (`workflow_dispatch`). Bring either back only if the owner asks.
  - Supabase Studio already browses and edits every table, so the DB editor comes after the queue.
- **Milestones:**
  - Admin layout and navigation inside the Expo app's web-only `/admin` group (D-005, P1.12), with the legacy admin look (THEME.md).
  - DB browser/editor for companies, brands, ownership, products, stores and prices: provenance panel, and edits recorded as `manual` provenance.
  - Bulk import: CSV/JSON upload → preview → validation report → dry run → idempotent commit. **Deferred by the owner (D-080).**
  - Ingestion runs list and detail (rows, errors, raw object links).
  - Match and ownership review queue.
  - Manual entry forms for certifications, external ratings and company events with a required citation URL (B Corp, Fairtrade and KnowTheChain are manual-only, D-013 D6).
  - Sources page: verdict, licence, terms and the last run per source.
  - Quality dashboard: rows per source, match rate, stale prices, unscored companies, unresolved brands, DB/storage usage against budget.
  - 🟡 Triggering pipeline runs from the admin portal needs a GitHub token held server-side (an edge function secret). The owner approves the token's scope. **Deferred by the owner (D-080).**

## Phase 6 — Scheduling and operations (outline)

**Exit:** scheduled runs work on GitHub Actions for a full week with no manual steps. Failures open an issue, and budget alarms work.

### [ ] P6.0 Refine Phase 6 into session-sized tasks
- **Goal:** turn this outline into session-sized tasks in the Phase 4 format, ending with an exit-check task, and point the next phase's `.0` Deps at that exit check.
- **Deps:** P5.0.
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
- **Deps:** P6.0.
- **Inputs from the review (D-080, review H-4):**
  - **Evidence first.** Before any prompt is written, research evidence sources for each of the five rubric categories, with terms checked as in SOURCES.md. Include Canadian public registers (for example the federal supply-chain reports and the lobbying registry). A score built on a Wikipedia summary alone isn't publishable.
  - **Score in order of products covered, with a target.** On 2026-11-10, 10 top parent companies covered 50% of products with a known owner, and 69 covered 80%. The first target is those 69.
  - **Decide which company a score attaches to.** Recommended: the top corporate parent (P4.27), inherited by its subsidiaries and brands unless one has its own score.
  - **Review one company per screen:** five categories with their citations side by side.
  - **Trust and legal:** a public method page, the date and sources on every rating, wording that separates cited fact from Sarvis's rating, and a contact route for a company to dispute one.
  - **Article links:** decide whether a link from an allow-listed publisher may appear without review when it carries no good or bad tag. One reviewer can't read every article.
  - **AI category classification (owner-approved, D-080):** a one-off job over products that P4.17 left without a category. Hard cap US$5. Measured on P4.17's gold sample, and applied only if precision is at least 95%. It gets its own `category_rule` code.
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
- **Deps:** P7.0.
- **Moved to Phase 4B (review, D-080):** search, the product page, barcode scan, the company page and guest access. Phase 8 adds prices, scores, articles and history to them, so the Search, Product detail, Company detail and Barcode scan milestones below extend the Phase 4B screens.
- **Inputs from the review (D-080, review M-12, M-13, H-7):**
  - **Receipt design questions to settle first:** how a receipt gets its store and banner (read from the header, picked by the user, or both); what a user can do with an unmatched line; whether one user's confirmed match becomes a listing other receipts match against, and how a wrong confirmation is kept from spreading; generic items shown as "fresh item, no brand" (P4.28).
  - **Receipt edge function:** it checks the caller's own JWT (the legacy function accepted any holder of the public key), enforces a per-user daily limit, and logs the cost of every scan against the cap.
  - **Receipt prices are shared per banner and month, not per store and week** (D-080, amending D-014). The user always sees their own prices. The floor of 2 receipts and the consent wording are still approved here.
  - **Sign-up email:** Supabase's built-in email only reaches team addresses. Pick a mail provider with a free tier (owner decision) before real users can register.
  - **A `client_errors` table** fed by the error boundary, so crashes are visible with no new service.
  - **A data export** for the user's own history and receipts (PIPEDA access).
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
- **Deps:** P9.0.
- **Inputs from the review (D-080, review H-7, M-13):**
  - **Capacity:** the free database passes its warning line at about 110 to 125 active users (BUDGET §8). The owner has accepted a paid tier of about US$25 a month at that point. Flag it again before switching, as CLAUDE.md requires.
  - **Play Store:** check the current requirements before choosing it, including the fee, the closed-test rule for new personal developer accounts, and a web page where a user can ask for deletion.
  - **Privacy policy:** names OpenRouter as a processor of receipt images, and covers consent, access and deletion.
  - **Encrypted session storage on Android** (D-025 stores it in plain AsyncStorage).
  - **`npm audit`** rechecked after the next Expo SDK upgrade.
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

### Phase 6 — Scheduling and operations

- [x] P6.1 Scheduled keep-alive and OFF refresh
- [x] P6.2 CI runs the dev-database checks
- [x] P6.3 Raw-retention cleanup
