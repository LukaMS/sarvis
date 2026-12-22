# Animal welfare ratings to enter by hand (P7.41)

Prepared on 2026-12-22 from the two reports RUBRIC §3.2 uses. Both are manual only (SOURCES S39, S40; D-173): read once, no script fetches them. The values were read from the rendered pages, not from the PDFs' text, which mixes the columns up.

**Status:** all 40 are on the hosted project as **pending** (loaded 2026-12-22, the owner's choice). A pending rating is hidden and isn't evidence.

**How to approve one:** open `/admin/manual-entry` (it lists them), find the company by name, and press **Cite and approve** next to the rating. Compare the form with the report and save. **Dismiss** a wrong one. Afterwards: `npm run pipeline -- job catalog-evidence`.

**A new one:** **Add rating** on the same page. Picking the benchmark fills in the edition and the report's link.

**How each is stored:** D-200. The signal (G, M, P) is what the job makes of it.

## BBFAW 2025: 23 entries

Page: figure 1.1, page 21 of <https://www.bbfaw.com/media/2209/bbfaw-benchmark-2025.pdf>. Tier 1 is the best. Tier 6 is cited as "not disclosed", never as "poor".

| # | Company | Slug | In the report | Tier | Signal |
|---|---|---|---|---|---|
| 1 | Empire Company **(gold)** | `empire-company` | Empire Company/Sobey's | **6** | P |
| 3 | Metro **(gold)** | `metro` | Metro Inc (not METRO AG) | **5** | P |
| 6 | Costco **(gold)** | `costco` | Costco Wholesale Corporation | **6** | P |
| 10 | Mondelez International **(gold)** | `mondelez-international` | Mondelēz International | **6** | P |
| 22 | Saputo **(gold)** | `saputo` | Saputo Inc | **5** | P |
| 23 | The Hershey Company **(gold)** | `the-hershey-company` | Hershey Co | **4** | M |
| 2 | Loblaw Companies (rated arm of Wittington) | `loblaw-companies` | Loblaw Companies Limited | **6** | P |
| 4 | Walmart | `walmart` | Walmart Inc | **6** | P |
| 8 | Nestlé | `nestle-ch` | Nestlé SA | **5** | P |
| 9 | Kraft Heinz | `kraft-heinz-2` | Kraft Heinz Company | **5** | P |
| 11 | Mars, Incorporated | `mars-incorporated` | Mars Inc | **6** | P |
| 12 | Ferrero SpA | `ferrero-spa` | Ferrero Group | **5** | P |
| 13 | General Mills | `general-mills-us` | General Mills Inc | **6** | P |
| 16 | Whole Foods Market (rated arm of Amazon) | `whole-foods-market` | Amazon/Whole Foods Market | **5** | P |
| 17 | Maple Leaf Foods | `maple-leaf-foods` | Maple Leaf Foods | **4** | M |
| 19 | Campbell's | `campbells` | Campbell Soup Company | **6** | P |
| 24 | Lactalis | `lactalis` | Groupe Lactalis | **4** | M |
| 26 | Unilever | `unilever-2` | Unilever NV | **5** | P |
| 27 | Grupo Bimbo | `grupo-bimbo` | Bimbo | **5** | P |
| 28 | Danone | `danone-es` | Groupe Danone SA | **3** | M |
| 31 | Conagra Brands | `conagra-brands-inc` | ConAgra | **5** | P |
| 32 | Starbucks | `starbucks` | Starbucks Corporation | **6** | P |
| 36 | Restaurant Brands International | `restaurant-brands-international` | Restaurant Brands International | **5** | P |

Not assessed: PepsiCo, Coca-Cola, Lindt, McCormick, Agropur, Nature's Path, Magnum, Keurig Dr Pepper (its shareholder JAB Holding is, Tier 6), George Weston and the smaller companies. "E.Leclerc" is the French grocer, not Biscuits Leclerc.

## Mercy For Animals, Canada Animal Welfare Scorecard 2026: 17 entries

Page: Appendix 1, printed pages 24 to 26 (26 to 28 of the PDF), <https://file-cdn.mercyforanimals.org/mercy4animals.wpengine.com/sites/450/2026/06/CAWS-2026-Canada-Scorecard-PDF-Report-3.pdf>. Published 2026-06-24. We take the facts, not its points or its ranking.

| # | Company | Slug | Row and page | Cage-free policy | Deadline | Cage-free % | Better Chicken | What the page says | Signal |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Empire Company **(gold)** | `empire-company` | Sobeys (Empire Company), p. 26 | **partial** | 2025 | 17.5 | **none** | "2025 (partial, not time-bound)", 17.5%, "No policy" | P |
| 3 | Metro **(gold)** | `metro` | Metro, p. 25 | **partial** | 2026 | 14 | **none** | "2026 (partial, not time-bound)", "33% of our total product offering and 14% sales" (the share of sales is used), "No policy" | M |
| 6 | Costco **(gold)** | `costco` | Costco Wholesale, p. 24 | **none** | empty | 22.6 | **none** | "No policy", 22.6%, "No policy" | P |
| 2 | Loblaw Companies (rated arm of Wittington) | `loblaw-companies` | Loblaws, p. 25 | **partial** | 2025 | 18 | **none** | "2025 (partial, not time-bound)", 18%, "No policy" | P |
| 4 | Walmart | `walmart` | Walmart Canada, p. 26 | **partial** | 2025 | 9 | **none** | "2025 (partial, not time-bound)", 9%, "No policy" | P |
| 5 | Save-On-Foods (in Pattison Food Group) | `save-on-foods` | Save-On-Foods, p. 25 | **partial** | 2025 | 38 | **none** | "2025 (partial, not time-bound)", "38% in 2024", "No policy" | M |
| 8 | Nestlé | `nestle-ch` | Nestlé, p. 25 | **policy** | 2025 | 81.7 | **policy** | "2025", 81.7% (worldwide), "2024" | G |
| 9 | Kraft Heinz | `kraft-heinz-2` | Kraft Heinz, p. 25 | **policy** | 2025 | 67 | **none** | "2025", 67%, "No policy" | M |
| 11 | Kellanova (owned by Mars) | `kellanova-2` | Kellogg's (Kellanova), p. 25 | **policy** | 2025 | 74 | **partial** | "2025", 74%, "CAS by 2024" (one component) | M |
| 13 | General Mills | `general-mills-us` | General Mills, p. 25 | **policy** | 2026 | 84 | **partial** | "2026", 84% (worldwide), "Partial policy" | M |
| 14 | Federated Co-operatives | `federated-co-operatives` | Federated Co-operatives, p. 25 | **none** | empty | empty | **none** | "No policy", "No reporting", "No policy" | P |
| 16 | Whole Foods Market (rated arm of Amazon) | `whole-foods-market` | Whole Foods Market, p. 26 | **policy** | empty | 100 | **policy** | "Fulfilled", 100%, "Higher-welfare breeds and CAS by 2026; all other components by 2024" | G |
| 19 | Campbell's | `campbells` | Campbell's, p. 24 | **policy** | empty | 100 | **partial** | "Fulfilled", 100% (worldwide), "Improved environment by 2024; GAP 2 standards for Pacific Foods brand by 2023" | M |
| 26 | Unilever | `unilever-2` | Unilever, p. 26 | **policy** | empty | 100 | **policy** | "Fulfilled", 100% (North America; it dropped its worldwide cage-free goal in 2025, p. 22), "2024" | G |
| 29 | Recipe Unlimited (rated arm of Fairfax) | `recipe-unlimited` | Recipe Unlimited, p. 25 | **policy** | empty | 100 | **none** | "Fulfilled", 100%, "No policy" | M |
| 32 | Starbucks | `starbucks` | Starbucks Canada, p. 26 | **policy** | empty | 100 | **none** | "Fulfilled", "100% (company-owned stores)", "2024 - Removed from latest CSR report" (so: no policy today) | M |
| 36 | Restaurant Brands International | `restaurant-brands-international` | Restaurant Brands International, p. 25 | **policy** | 2028 | 39 | **partial** | "2028 (all brands)", 39%, "2024 (partial)" | M |

- **Longo's (48%) isn't entered.** It belongs to Empire, whose own row is Sobeys; one source gives one signal per company.
- **Maple Leaf Foods** is in the report only as a producer, not as a scored company, so it has no entry.

## What it gives

- **Both sources, so animal welfare can be rated (14):** Empire, Metro, Costco (gold), Loblaw, Walmart, Nestlé, Kraft Heinz, Mars, General Mills, Whole Foods Market, Campbell's, Unilever, Starbucks, Restaurant Brands.
- **One source, so it stays "not enough evidence" (12)** until a second document exists (RUBRIC §2): Mondelez, Saputo, Hershey (gold), Ferrero, Maple Leaf, Lactalis, Grupo Bimbo, Danone, Conagra on BBFAW; Pattison Food Group, Federated Co-operatives, Recipe Unlimited on the scorecard. The company's own welfare policy page would do.
- **No source (14):** the other companies of the 40, among them the gold companies Coca-Cola, Lindt, Agropur and Nature's Path.
