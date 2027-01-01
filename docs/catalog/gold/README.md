# Gold sets

Hand-labelled data for measuring the catalog and the matchers. The repo is public, so nothing here may identify the owner or anyone else.

| File | What it holds | Task |
|---|---|---|
| `receipt_lines.csv` | 18 item lines from 2 of the owner's receipts, with a coverage label and the true catalog product (or `none`) | P4.24 (coverage), P4.20 (true products) |
| `brand_company.csv` | 106 brand → company pairs: 45 approved chains, 35 pending candidates, 26 brands with no candidate | P4.15 (P4.16 tunes on it) |
| `category.csv` | 200 uncategorised products (a fixed random draw, 2026-12-08) with the category a person would file each under; 17 are `unknown` | P4.17 (P7 AI classifier reuses it) |
| `product_catalog.csv` | 98 labelled product pairs from the catalog (39 same, 59 different) | P4.19 (P4.21 tunes on it) |
| `article_tags.csv` | 150 pairs of a company and a news headline: how the article is about the company, and good, bad or neutral. The tagger's saved answers are in `article_tags_runs.json` | P7.26 |
| `company_scores.csv` | 31 ratings of 9 companies, per rubric category. The scorer's two saved runs are in `company_scores_runs.json` | P7.19 |
| `coverage_probe.md` | the P4.24 method, results and misses | P4.24 |

## `receipt_lines.csv`

- **Columns:** `line_id` (receipt + line number, not tied to any date or store location), `banner`, `line_text`, `coverage` (`in_catalog`, `missing`, `no_barcode`, `unidentified`, `out_of_scope`; see `coverage_probe.md`), `catalog_match` (the product's name in the catalog, for `in_catalog`), `true_external_id` (the true product's `products.external_id`: a barcode without its first zero, `generic:<slug>` for a loose item; `none` when the catalog has none), `note`.
- **Source:** the owner's own receipts, read from the legacy app's `receipt_items` with the owner's OK (D-082). The line text is the legacy app's reading of the printed line.
- **Privacy rules (P4.20):** only the line text, the banner and the labels. No store location, date, totals, prices, card or loyalty digits, names or images. Each line is checked by hand, and a scan for digit runs of 6 or more and for the owner's name and email must find nothing before a commit.
- **Labels (P4.20):** 10 lines have a true product (5 `in_catalog`, 5 `no_barcode` → a generic item), 8 are `none`. A line with several plausible products (r1-12, flavour not on the line) is labelled with the one the owner named. Branded products with the same name as a loose item are not the true product.
- **Scoring:** `npm run pipeline -- eval receipt_lines` (D-111): the matcher on each line with its banner, precision and recall by threshold, the share labelled `none`, and one row per line. No split, no tuning.
- **Adding lines:** append with the next `line_id`, run the scan, and say in PROGRESS where the lines came from.

## `brand_company.csv`

- **Columns:** `pair_id`, `stratum` (`approved`: the brand has an approved current owner, drawn in proportion to product count; `candidate`: no owner, the best pending candidate, 7 per tier; `no_candidate`: no owner and no candidate, 14 on 20+ products and 12 in the long tail), `brand_slug`, `brand_name`, `products`, `truth`, `truth_name`, `evidence_url`, `note`.
- **`truth`:** the catalog slug of a correct owner, or several joined by `|` when the catalog has twins or the chain has more than one right answer (the brand's own company or its parent). `none`: no company in the catalog is right. `unknown`: not labelled, so it is left out of every metric.
- **Split:** `sha1(pair_id)`, first byte even = `tune`, odd = `test` (`splitOf` in `pipeline/src/eval/gold.ts`). It isn't stored in the file.
- **Evidence:** Claude labelled the rows from memory and wrote the URL from memory; **no page was fetched**. A blank URL has a reason in `note`. The owner spot-checks 15 rows (PROGRESS).
- **Scoring:** `npm run pipeline -- eval brand_company` reads the matcher's current output (the approved owner edge, else the best pending candidate) and prints precision per tier and threshold, recall, Wilson intervals, and the wrong pairs for the tune half, the test half and all rows.
- **Adding rows:** append with the next `pair_id`. The sample was drawn on 2026-12-07 with `order by -ln(random())/products` for `approved` and `row_number() over (partition by tier order by random())` for the rest.

## `category.csv`

- **Columns:** `pair_id`, `external_id` (the product's barcode), `name`, `truth` (a category slug at the depth the labeller was sure of, or `unknown`, left out of every metric), `note`.
- **Sample:** `order by md5(id::text) limit 200` over active, non-generic products with no category on 2026-12-08, before any name rule ran. Public product names and barcodes only.
- **Labels:** Claude's reading of each name (and brand), no page fetched. A rule is right when its slug and the truth lie on one path (equal, or one an ancestor of the other).
- **Split:** `sha1(pair_id)`, as `brand_company.csv`.
- **Scoring:** `npm run pipeline -- eval category` prints precision per rule code for the tune half, the test half and all rows, the wrong rows, and agreement with the 37k tag-categorised products. `eval category-calibrate` prints the calibration file. `eval category_ai` scores the AI categoriser on the rows still uncategorised (P7.27: 153 of the 200).

## `product_catalog.csv`

- **Columns:** `pair_id`, `stratum`, `brand`, `a_external_id`, `a_name`, `a_quantity`, `b_external_id`, `b_name`, `b_quantity`, `label` (`same`: one product; `different`: two products, including the same item in another size or flavour), `evidence_url`, `note`. `external_id` is the key in `products` (the barcode without its first zero, a shorter code for EAN-8, an in-store code for no-GTIN rows).
- **Strata:** `size_differs` (26: same brand and name, sizes that disagree by more than 3%), `variant_differs` (33: same brand, a different flavour or variant), `gtin_prefix_variant` (32: two rows whose barcodes share the last 9 digits, which is how OFF stores the same item under a mistyped prefix), `no_gtin_twin` (6: a no-GTIN row and its barcoded twin, the P3 duplicate rule), `spelling_variant` (1). Rows with a no-GTIN product: 7.
- **Source and labels:** pairs were drawn from active OFF products of one brand, by trigram similarity of the stored name key (`order by md5(id)`, 2026-12-08). Claude labelled each from the two rows' names, sizes and codes. **No OFF page or photo was fetched**; `evidence_url` is the product's OFF page address, not a page that was read. Pairs the text could not settle (the same name and no size on both sides, with different barcodes) were left out, not guessed. Pairs sharing a GTIN were not sampled: the writers hold one row per GTIN, so none exist.
- **Limits:** a `gtin_prefix_variant` label rests on the matching code body and a compatible name; a `no_gtin_twin` label on the same brand and name with no size on either side. The owner spot-checks 15 rows (PROGRESS).
- **Split:** `sha1(pair_id)`, as the other sets.
- **Scoring:** `npm run pipeline -- eval product_catalog` runs the matcher on A's line (brand, name, size) and reads the score it gives B (0 when B isn't a candidate). B is accepted at a threshold when its score reaches it: precision, recall and Wilson intervals for the tune half, the test half and all rows, the mean score per stratum, and the pairs wrong at 0.90.

## `article_tags.csv`

- **Columns:** `pair_id`, `company` (slug), `headline`, `url`, `domain`, `stratum`, `weight` (how many of the 402 candidates the pair stands for), `about` (the tagger's five answers, D-195, or `unknown`, left out of the metrics on "about"), `stance` (`good`, `bad`, `neutral`), `note`.
- **Source:** the links come from the [GDELT Project](https://www.gdeltproject.org/) (SOURCES S23). No article page was opened. In `a013` a student's name was taken out of the headline and the link; the saved answers were made with it.
- **Sample (2026-12-30):** from the 402 decided `article_candidates` of 27 companies, the ones under the floor and the ones the cap removed included, in the order of a hash of their id. `conflict` (32, all there were) is a link tagged good or bad, or a headline with a word such as strike, lawsuit or recycling. The others are named after the tagger's answer and the company's name: `common` when the GDELT query needs more than the name (Metro), else `distinct`.
- **Labels: Claude's, not a person's.** They were made from the company, the headline and the domain alone, in shuffled order, and saved before any tag was looked at. The tagger is also a Claude model and the labels follow its written definitions, so a mistake both make doesn't show.
- **Rules the labels follow:** a plant closing is `neutral` unless the headline says workers are hurt; a lawsuit or a penalty over the company's conduct is `bad`; opening hours are `market`; a page that lists articles under a tag is `other`; the founder's life is `other`.
- **Limits:** several headlines are the same story (7 say that Taco Bell stays with PepsiCo), so the intervals are narrower than they should be. 13 pairs are bad and 6 good.
- **Split:** `sha1(pair_id)`, as the other sets (67 tune, 83 test).
- **The test half's wrong rows haven't been read.** `--split tune` prints the tune half alone. Whoever changes the prompt looks only at that.
- **Scoring:** `npm run --silent pipeline -- eval article_tags` rebuilds the tables from the saved answers, with no model call (D-205).

## `company_scores.csv`

- **Columns:** `company` (slug), `category`, `rating` (`Good`, `Mixed`, `Poor`), `note`, `date`, `rater` (`owner`, or the model's name).
- **Companies:** the 10 of SCORING_LIST's first batch. Nature's Path has nothing to rate, so 9 have rows, and only the categories with enough evidence on 2026-12-22.
- **Labels: Claude's, not a person's** (the owner's choice, D-206). `claude-opus-5-6` rated all 31 from the evidence of that day and saved them before it opened the scorer's answers. The scorer is also a Claude model and both read the same rubric, so a mistake both make doesn't show. A rating by the owner can replace a row at any time.
- **`company_scores_runs.json`:** the two runs with prompt `score-category-v4`: ratings, counts and flag codes, no third-party text.
- **Limits:** no split. The prompt was changed after one wrong row (Metro, environment) and measured on the same ten companies. Human rights and politics and tax rest on 4 companies each.
- **Scoring:** `npm run --silent pipeline -- eval company_scores` rebuilds the table from the saved runs, with no model call.
