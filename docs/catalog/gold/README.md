# Gold sets

Hand-labelled data for measuring the catalog and the matchers. The repo is public, so nothing here may identify the owner or anyone else.

| File | What it holds | Task |
|---|---|---|
| `receipt_lines.csv` | 18 item lines from 2 of the owner's receipts, with a coverage label and the catalog product when there is one | P4.24 (coverage), P4.20 (true products) |
| `brand_company.csv` | 106 brand → company pairs: 45 approved chains, 35 pending candidates, 26 brands with no candidate | P4.15 (P4.16 tunes on it) |
| `coverage_probe.md` | the P4.24 method, results and misses | P4.24 |

## `receipt_lines.csv`

- **Columns:** `line_id` (receipt + line number, not tied to any date or store location), `banner`, `line_text`, `coverage` (`in_catalog`, `missing`, `no_barcode`, `unidentified`, `out_of_scope`; see `coverage_probe.md`), `catalog_match` (the product's name in the catalog, for `in_catalog`), `note`.
- **Source:** the owner's own receipts, read from the legacy app's `receipt_items` with the owner's OK (D-082). The line text is the legacy app's reading of the printed line.
- **Privacy rules (P4.20):** only the line text, the banner and the labels. No store location, date, totals, prices, card or loyalty digits, names or images. Each line is checked by hand, and a scan for digit runs of 6 or more and for the owner's name and email must find nothing before a commit.
- **Adding lines:** append with the next `line_id`, run the scan, and say in PROGRESS where the lines came from.

## `brand_company.csv`

- **Columns:** `pair_id`, `stratum` (`approved`: the brand has an approved current owner, drawn in proportion to product count; `candidate`: no owner, the best pending candidate, 7 per tier; `no_candidate`: no owner and no candidate, 14 on 20+ products and 12 in the long tail), `brand_slug`, `brand_name`, `products`, `truth`, `truth_name`, `evidence_url`, `note`.
- **`truth`:** the catalog slug of a correct owner, or several joined by `|` when the catalog has twins or the chain has more than one right answer (the brand's own company or its parent). `none`: no company in the catalog is right. `unknown`: not labelled, so it is left out of every metric.
- **Split:** `sha1(pair_id)`, first byte even = `tune`, odd = `test` (`splitOf` in `pipeline/src/eval/gold.ts`). It isn't stored in the file.
- **Evidence:** Claude labelled the rows from memory and wrote the URL from memory; **no page was fetched**. A blank URL has a reason in `note`. The owner spot-checks 15 rows (PROGRESS).
- **Scoring:** `npm run pipeline -- eval brand_company` reads the matcher's current output (the approved owner edge, else the best pending candidate) and prints precision per tier and threshold, recall, Wilson intervals, and the wrong pairs for the tune half, the test half and all rows.
- **Adding rows:** append with the next `pair_id`. The sample was drawn on 2026-12-07 with `order by -ln(random())/products` for `approved` and `row_number() over (partition by tier order by random())` for the rest.
