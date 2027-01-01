# Scoring list (P7.5, corrected in P7.15)

The first 40 top parents by active products, from `admin_scoring_targets()` on the hosted project. Checked by hand on 2026-12-15 (P7.5); corrected and read again on 2026-12-21 (P7.15, `brand-fix` 1.4.0). What was changed, row by row: `BRAND_AUDIT.md`, "Scoring-list corrections (P7.15)".

- **All 40 are `ready`:** the top parent, its name and its country are right, and the products lead to the right owner. What is still unverified is in the notes, and none of it changes which of these companies is rated.
- **Read again on 2027-01-01 (P7.36):** the same 40 companies with the same countries, on 36,015 products; 36 still reach 80%. The order changed in three places (Saputo before Leclerc; Magnum before Bob's Red Mill and Restaurant Brands; Nortera before Nature's Path), and no count moved by more than 51. The table keeps the numbers of 2026-12-21.
- **Order and shares:** products with a shown owner chain, cut at the first hidden company (D-144). The base is about 35,855 products under active, approved top parents. **6 parents reach 50%** (51.6%) and **36 reach 80%** (80.2%); the 40 reach 81.6%.
- **Method:** two research passes on 2026-12-15 (mostly search summaries and one page per claim), then each correction checked against its own source on 2026-12-21. Amazon has no source read.
- **Out of the 40 since the first check:** George Weston Limited (now under Wittington), Kellogg's (now under Ferrero), Del Monte Foods (US) and Old Dutch the restaurant (their brands moved). **In:** The Magnum Ice Cream Company. Wittington, Nortera and Old Dutch Foods took the places of the companies they correct.
- **Private label:** under the owner's rule a private-label product inherits its grocer's score.

## The 40

| # | Company (slug) | Products | Run % | Top parent, entity, country | Verdict | Changed in P7.15, and notes | Source |
|---|---|---|---|---|---|---|---|
| 1 | Empire Company (`empire-company`) | 5,934 | 16.5 | Yes. Empire Company Limited, CA. Sobey families control it through Class B Holdings (~92.7% of votes); no operating parent. Private labels Compliments (2,124) inherit. | ready | None. The family's control is a note for the rating text. Longo's and Rachelle Béry stakes unverified. | [Class B consolidation](https://www.bnnbloomberg.ca/sobey-families-consolidate-empire-voting-shares-into-single-holding-company-1.953924), [AIF 2024](https://www.empireco.ca/uploads/2024/07/Empire-AIF-2024-SEDAR.pdf) |
| 2 | Wittington Investments, Limited (`wittington-investments-ca`) | 4,570 | 29.3 | Yes. Wittington Investments, Limited, CA (Toronto; private, Weston family). It holds 59.2% of George Weston, which holds Loblaw. Not the British company of the same name. | ready | **Added** above George Weston. Loblaw already held its private labels. **Score on Loblaw Companies.** | [59.2%](https://www.newswire.ca/news-releases/george-weston-limited-announces-amendment-to-normal-course-issuer-bid-865129520.html), [Loblaw AIF 2024](https://dis-prod.assetful.loblaw.ca/content/dam/loblaw-companies-limited/creative-assets/loblaw-ca/investor-relations-reports/annual/2024/Loblaw%20AIF%202024_EN.pdf) |
| 3 | Metro (`metro`) | 2,868 | 37.3 | Yes. Metro Inc., CA (Montréal); widely held. Selection, Irresistibles, Life Smart are its own. | ready | None. Première Moisson share unverified. | [Metro](https://www.corpo.metro.ca/en/media/about-metro.html) |
| 4 | Walmart (`walmart`) | 2,149 | 43.3 | Yes. Walmart Inc., US. Great Value, Our Finest, Your Fresh Market are Walmart Canada's own. | ready | **Asda's edge ended** (Walmart keeps 10%). | [Asda sale](https://www.supermarketnews.com/retailers/walmart-reaches-new-deal-sell-uks-asda-chain), [Massmart](https://africa.com/headlines/walmart-concludes-100-buyout-of-african-consumer-goods-giant-massmart), [Great Value](https://canadiangrocer.com/walmart-looks-beyond-great-value) |
| 5 | Jim Pattison Group (`jim-pattison-group`) | 1,651 | 47.9 | Yes, but a holding company with unrelated businesses. Grocery arm: Pattison Food Group (formerly Overwaitea), Surrey BC. | ready | **Urban Fare moved** under Pattison Food Group; Save-On-Foods, Western Family and Only Goodness were there already. **Score on Pattison Food Group.** Western Family's legal owner in Canada unverified. | [Pattison Food Group](https://en.wikipedia.org/wiki/Pattison_Food_Group), [structure](https://canadiangrocer.com/jim-pattison-group-unites-food-businesses-under-new-structure) |
| 6 | Costco (`costco`) | 1,346 | 51.6 | Yes. Costco Wholesale Corporation, US. Kirkland Signature is its own brand. | ready | **Legal name set.** Only Wikipedia was read. | [Costco](https://en.wikipedia.org/wiki/Costco) |
| 7 | PepsiCo (`pepsico-2`) | 1,245 | 55.1 | Yes. PepsiCo, Inc., US (Purchase, NY). | ready | **Country set (US). 7 Up moved here** from Keurig Dr Pepper. Tropicana Products' edge and Sabra's two old half-stakes ended; Sabra is PepsiCo's alone. | [Sabra](https://www.pepsico.com/newsroom/press-releases/2024/pepsico-to-acquire-full-ownership-of-sabra-and-obela), [Tropicana](https://fortune.com/2021/08/03/pepsico-tropicana-fruit-juice-brands-3-3-billion-deal/) |
| 8 | Nestlé (`nestle-ch`) | 764 | 57.3 | Yes. Nestlé S.A., CH (Vevey). | ready | Nothing to change yet: the Nestlé Waters joint venture (close ~H1 2027) and the sale of the remaining ice cream to Froneri are not closed. Osem, Stouffer's, Gerber, Winiary, Hsu Fu Chi unverified. | [Waters JV](https://www.swissinfo.ch/eng/agribusiness/nestl%c3%a9-spins-off-its-water-business-into-a-joint-venture/91787865), [ice cream](https://www.fooddive.com/news/nestle-ice-cream-sale-food/812706/) |
| 9 | Kraft Heinz (`kraft-heinz-2`) | 726 | 59.3 | Yes. The Kraft Heinz Company, US. Berkshire (~27.5%) does not control it. | ready | **Country set (US).** One company while the split is paused. Lea & Perrins and Primal Kitchen in Canada unverified. | [Pause](https://www.foodprocessing.com/business-of-food-beverage/business-strategies/news/55356824/kraft-heinz-will-not-split-at-least-not-this-year) |
| 10 | Mondelez International (`mondelez-international`) | 669 | 61.1 | Yes. Mondelez International, Inc., US. Maynards is Mondelez's (Cadbury). | ready | None. Green & Black's status and the Canadian legal entity unverified. | [Maynards](https://en.wikipedia.org/wiki/Maynards_Bassetts), [plant](https://www.just-food.com/news/mondelez-completes-maynards-expansion-at-plant-in-canada) |
| 11 | Mars, Incorporated (`mars-incorporated`) | 612 | 62.8 | Yes. Mars, Incorporated, US; private, family-owned. | ready | Kellanova → Mars was right already. Kellogg's went to WK Kellogg Co (see Ferrero). | [Mars–Kellanova](https://www.businesswire.com/news/home/20251210437167/en) |
| 12 | Ferrero SpA (`ferrero-spa`) | 598 | 64.5 | Yes. Ferrero SpA, IT (Alba, the operating head office). The holding is Ferrero International S.A., LU. | ready | **Country set (IT). Kellogg's (271 products) now leads here** through WK Kellogg Co, the owner's choice: about 35 of them are Kellanova snacks (Mars), to be split by category. Jelly Belly, Terry's, Carambar & Co unverified. | [WK Kellogg](https://www.ferrero.com/us/en/news-stories/news/ferrero-completes-acquisition-of-wk-kellogg-co), [holding](https://en.paperjam.lu/guide/organisation/01235909938/ferrero-international) |
| 13 | General Mills (`general-mills-us`) | 551 | 66.1 | Yes. General Mills, Inc., US. | ready | Häagen-Dazs was right already. Who operates it in Canada is unconfirmed (licence, a note only). | [Häagen-Dazs](https://en.wikipedia.com/wiki/Haagen_Dazs), [options](https://www.just-food.com/news/general-mills-haagen-dazs-options) |
| 14 | Federated Co-operatives (`federated-co-operatives`) | 419 | 67.2 | Yes: no parent; owned by its member retail co-ops. Federated Co-operatives Limited, CA (Saskatoon). Co-op Gold is its own brand. | ready | **Website set.** The stored Wikipedia title is right. Local co-ops are separate entities. | [Wikipedia](https://en.wikipedia.org/wiki/Federated_Co-operatives) |
| 15 | The Coca-Cola Company (`the-coca-cola-company`) | 344 | 68.2 | Yes. The Coca-Cola Company, US. | ready | None. Odwalla may be discontinued (unconfirmed). | [Brands](https://www.tastingtable.com/2222992/brands-owned-by-coca-cola-you-didnt-realize/) |
| 16 | Amazon (`amazon`) | 316 | 69.1 | Yes. Amazon.com, Inc., US. Grocery arm: Whole Foods Market, which holds 315 of the 316 products. | ready | Already linked. **Score on Whole Foods Market.** No source was read for either. | (none read) |
| 17 | Maple Leaf Foods (`maple-leaf-foods`) | 294 | 69.9 | Yes. Maple Leaf Foods Inc., CA. McCain Capital and the McCain family control it. | ready | Nothing to change: only Maple Leaf and Schneiders sit under it. Pork was spun off as Canada Packers on 2025-10-01. Schneiders' ownership after that is unverified. | [Torys](https://www.torys.com/fr-CA/work/2024/07/9e363fb8-3af7-442c-bec4-ec4a077fd6e4), [McCain](https://www.newswire.ca/news-releases/early-warning-news-release-for-michael-harrison-mccain-886527506.html) |
| 18 | Lindt & Sprüngli (`lindt-and-sprungli`) | 283 | 70.7 | Yes. Chocoladefabriken Lindt & Sprüngli AG, CH. | ready | None. | [Lindt](https://en.wikipedia.com/wiki/Lindt) |
| 19 | Campbell's (`campbells`) | 252 | 71.4 | Yes. The Campbell's Company, US. | ready | **Arnott's edge ended** (KKR, 2019). | [Arnott's sale](https://www.thecampbellscompany.com/newsroom/press-releases/campbell-completes-sale-of-arnotts-and-certain-of-campbells-international-operations-to-kkr-for-approximately-2-2-billion) |
| 20 | Dare Foods (`dare-foods`) | 252 | 72.1 | Yes. Dare Foods Limited, CA; private, family-owned. | ready | **Country set (CA).** | [Dare](https://en.wikipedia.org/wiki/Dare_Foods) |
| 21 | Biscuits Leclerc (`biscuits-leclerc`) | 242 | 72.8 | Yes. Biscuits Leclerc Ltée, CA (Saint-Augustin-de-Desmaures QC); private, Leclerc family. | ready | None (no Wikipedia page exists). | [Leclerc](https://www.leclerc.ca) |
| 22 | Saputo (`saputo`) | 242 | 73.4 | Yes. Saputo Inc., CA; public, the Saputo family's Jolina Capital holds ~39%. | ready | None. Vachon went to Bimbo in 2015: no Vachon under Saputo. Dairyland unverified. | [Saputo](https://en.wikipedia.org/wiki/Saputo_Inc) |
| 23 | The Hershey Company (`the-hershey-company`) | 233 | 74.1 | Yes. The Hershey Company, US. The Hershey Trust holds ~79% of votes; the chain correctly stops at the trust (D-097). | ready | None. The trust's voting control is a note for the rating text. | [10-K](https://www.sec.gov/Archives/edgar/data/47111/000004711125000014/hsy-20241231.htm) |
| 24 | Lactalis (`lactalis`) | 231 | 74.7 | Yes. Groupe Lactalis, FR; Canadian arm Lactalis Canada Inc. (Parmalat Canada renamed 2021). | ready | Nothing to change: Agropur's fine-cheese sale (announced July 2026) is not closed. | [History](https://lactalis.ca/about-us/our-history), [2026 deal](https://www.bnnbloomberg.ca/press-releases/2026/07/15/lactalis-canada-advances-canadian-dairy-leadership-position-with-strategic-acquisition-of-agropurs-fine-cheese-division/) |
| 25 | McCormick & Company (`mccormick-and-company`) | 205 | 75.3 | Yes. McCormick & Company, Incorporated, US; Canadian arm La Cie McCormick Canada Co. | ready | **Country set (US).** | [Club House](https://www.clubhouse.ca/en-ca/about), [brands](https://mccormickcorporation.com/brands) |
| 26 | Unilever (`unilever-2`) | 204 | 75.9 | Yes. Unilever PLC, GB. | ready | **Country set (GB).** Popsicle, Cornetto, Kibon and Algida moved to The Magnum Ice Cream Company; Tazo and PG Tips to Lipton Teas and Infusions; I Can't Believe It's Not Butter! to Flora Food Group. | [Demerger](https://www.unilever.com/investors/the-magnum-ice-cream-company-demerger/) |
| 27 | Grupo Bimbo (`grupo-bimbo`) | 198 | 76.4 | Yes. Grupo Bimbo, S.A.B. de C.V., MX; Canadian arm Canada Bread Company, Limited. | ready | None (the Servitje family's control not checked). | [Saputo Bakery](https://perishablenews.com/bakery/grupo-bimbo-completes-acquisition-of-saputo-bakery-in-canada/), [Canada Bread](https://canadabread.com/node/9) |
| 28 | Danone (`danone-es`) | 172 | 76.9 | Yes. Danone S.A., Paris, FR. | ready | **Country set (FR, was ES).** The slug stays `danone-es`: slugs never change, and `/company/danone` now opens this page. | [Danone Canada](https://danone.ca/about-us/), [International Delight](https://www.danone.com/brands/essential-dairy-and-plant-based-products/international-delight.html) |
| 29 | Fairfax Financial (`fairfax-financial`) | 167 | 77.4 | Yes, but an insurance holding company. Restaurants sit under Recipe Unlimited Corporation, CA (private since 2022). | ready | Recipe Unlimited and The Keg were linked right already. **Score on Recipe Unlimited**; The Keg takes Fairfax's rating or its own. Whether St-Hubert's grocery line is Recipe's is unverified. | [Recipe](https://en.wikipedia.org/wiki/Recipe_Unlimited), [The Keg](https://www.torys.com/fr-ca/work/2025/06/0f7fa72a-c2e9-4f6f-a4bf-5a5161e6a70e) |
| 30 | Agropur (`agropur`) | 155 | 77.8 | Yes. Agropur Coopérative, CA; a cooperative with no corporate parent. | ready | None. Natrel is Agropur's; Sealtest looks licensed, not owned (one weak source). Fine cheese pending sale. | [Agropur](https://en.wikipedia.org/wiki/Agropur), [yogurt sale](https://www.newswire.ca/news-releases/lactalis-canada-to-acquire-agropur-s-canadian-yogourt-business-803829064.html) |
| 31 | Conagra Brands (`conagra-brands-inc`) | 154 | 78.2 | Yes. Conagra Brands, Inc., US. | ready | None. Canadian rights per brand unchecked. | [ConAgra](https://en.wikipedia.org/wiki/ConAgra) |
| 32 | Starbucks (`starbucks`) | 150 | 78.6 | Yes. Starbucks Corporation, US. Packaged coffee and tea are licensed in perpetuity to Nestlé (2018). | ready | Nothing to change: Nestlé is the licensee of the packaged coffee, not the owner. The rating is Starbucks's. | [Deal](https://investor.starbucks.com/news/financial-releases/news-details/2018/Nestl-and-Starbucks-Close-Deal-for-the-Perpetual-Global-License-of-Starbucks-Consumer-Packaged-Goods-and-Foodservice-Products/default.aspx) |
| 33 | Old Dutch Foods (`old-dutch-foods`) | 137 | 79.0 | Yes. Old Dutch Foods, US (Roseville, Minnesota, with a Winnipeg arm); private, Aanenson family. | ready | **The Old Dutch brand moved here** from a Dutch restaurant of that name; **country set (US)**. Two small spellings (`old-dutch-canada`, 3 products; `old-dutch-restaurante`, 1) still have no owner. | [Wikipedia](https://en.wikipedia.org/wiki/Old_Dutch_Foods) |
| 34 | Summerhill Market (`summerhill-market`) | 137 | 79.4 | Yes. Private, owned by the McMullen family (Toronto, since 1954). | ready | **Website set.** The products are its own prepared food, so the grocer rule holds. Legal entity name unverified. | [History](https://summerhillmarket.squarespace.com/our-history), [profile](https://canadiangrocer.com/why-summerhill-market-still-thriving-after-70-years-grocery-business) |
| 35 | Bob's Red Mill (`bobs-red-mill`) | 135 | 79.8 | Yes. Bob's Red Mill Natural Foods, Inc., US; 100% employee-owned (ESOP) since April 2020. | ready | None. The employee ownership is a note for the rating text. | [Employee owned](https://www.bobsredmill.com/employee-owned) |
| 36 | Restaurant Brands International (`restaurant-brands-international`) | 134 | 80.2 | Yes. Restaurant Brands International Inc., CA; 3G holds ~32%, not control. | ready | Nothing to change: RBI owns the Tim Hortons brand. Who makes the grocery products is unknown (licence). | [RBI](https://en.wikipedia.org/wiki/Restaurant_Brands_International), [KDP](https://keurigdrpepper.ca/brands) |
| 37 | The Magnum Ice Cream Company (`the-magnum-ice-cream-company`) | 134 | 80.5 | Yes. The Magnum Ice Cream Company N.V., NL; listed since the demerger of December 2025 (Unilever kept ~19.9%). | ready | **New in the 40** (was 42): it got Popsicle, Cornetto, Kibon and Algida, and holds Breyers. The Magnum brand itself (45 products) still has no owner. | [Wikipedia](https://en.wikipedia.org/wiki/The_Magnum_Ice_Cream_Company), [demerger](https://www.unilever.com/investors/the-magnum-ice-cream-company-demerger/) |
| 38 | Nature's Path (`natures-path`) | 125 | 80.9 | Yes. Nature's Path Foods Inc., CA (Richmond BC); private, Stephens family. | ready | None. Que Pasa bought 2012. | [Que Pasa](https://naturespath.com/blogs/press-releases/introducing-que-pasa-rounds), [president](https://www.cascadiadaily.com/news/2023/aug/04/new-natures-path-president-keeps-eye-on-organic-vision/) |
| 39 | Nortera (`nortera`) | 125 | 81.2 | Yes. Nortera, CA (Brossard, Quebec); private: FTQ 32.5%, CDPQ 32.5%, Bonduelle 35%. | ready | **Added**, and the Canadian Del Monte brand moved here from the bankrupt US company. Not Bonduelle's, as the first check said. A few of the 125 (fresh fruit, some juices) are other Del Monte companies'. | [Nortera](https://www.newswire.ca/news-releases/bonduelle-americas-long-life-becomes-nortera-a-new-era-and-a-new-brand-image-for-the-company-819957054.html) |
| 40 | Keurig Dr Pepper (`keurig-dr-pepper`) | 120 | 81.6 | Yes. Keurig Dr Pepper Inc., US. JAB's current stake not verified. | ready | **7 Up moved to PepsiCo.** The split into two companies is expected in early 2027: review then. | [KDP Canada](https://keurigdrpepper.ca/brands), [7 Up](https://en.wikipedia.org/wiki/7_Up), [JDE Peet's](https://www.clearygottlieb.com/news-and-insights/news-listing/keurig-dr-pepper-completes-18-billion-acquisition-of-jde-peets) |

Next in line: Hormel (114), Giant Tiger (110), McCain Foods (104), Lassonde Industries (99), Calgary Co-op (92).

## Score on the arm (owner's decision, 2026-12-21)

For four groups the rating goes on the grocery or restaurant arm, not on the top parent. A product shows the rating of the **nearest rated company** on its chain, so rating the arm needs no data change. **The scoring job (P7.18) and the first batches must take the arm's slug for these rows**, since `admin_scoring_targets()` lists the top parent.

| Top parent in the list | Rate this company | Why |
|---|---|---|
| Wittington Investments (2) | `loblaw-companies` | Wittington and George Weston are holding companies over Loblaw and Choice Properties. |
| Jim Pattison Group (5) | `pattison-food-group` | The group also owns signs, media, automotive and more. |
| Amazon (16) | `whole-foods-market` | Amazon's rating would cover cloud, retail and media. |
| Fairfax Financial (29) | `recipe-unlimited` | An insurer; the products are restaurant brands. The Keg (15 products) sits directly under Fairfax: it needs its own rating or Fairfax's. |

Checked on 2026-12-21: apart from The Keg and one Amazon Books product, every product of these four groups leads through the arm.

## Private-label check (the grocers)

The rule reads right for all of them: Empire (Compliments, Farm Boy), Loblaw (President's Choice, No Name, PC Blue Menu, T&T), Metro (Selection, Irresistibles, Life Smart), Walmart (Great Value, Our Finest, Your Fresh Market), Pattison Food Group (Western Family, Only Goodness), Costco (Kirkland Signature), Federated Co-operatives (Co-op Gold), Whole Foods Market and Summerhill Market. Western Family is also a US trademark owned by a separate company; its Canadian owner is unverified.

## Evidence per company and category (P7.40, P7.41 and P7.52, 2026-12-22)

How to read a cell: the number of **independent documents with a signal**, then their signals (G, M, P; **F** is a Competition Bureau finding, read by hand as lesser or serious, so P). `+1f` is a 10-K (the company's own claim), `+Nc` are context documents (Wikipedia, Exhibit 21, a tax rate without profit, a Supply Chains Act report, US lobbying reports, in animal welfare a sentence from the company's own page). "–" means nothing. The count covers the company and what it owns or controls; minority stakes are left out. Animal welfare was entered by hand (P7.41, P7.52), BBFAW first, then the Mercy For Animals scorecard; the other columns are automated. For the four groups in D-188 it is the rated arm.

| # | Company | Environment | Animal welfare | Labour | Human rights | Politics and tax |
|---|---|---|---|---|---|---|
| 1 | Empire | 2 P,P +6c | 2 P,P | 1 M +1c | 0 +1c | 2 F,F +4c |
| 2 | Wittington: Loblaw | 2 P,M +12c | 2 P,P | 1 M +1c | 0 +1c | 1 F +2c |
| 3 | Metro | 1 P +4c | 2 P,M | 0 +1c | 0 +1c | 0 +2c |
| 4 | Walmart | 2 P,P +1f +5c | 2 P,P | 1 M +1f +1c | 0 +1c | 1 G +1f +3c |
| 5 | Jim Pattison: Pattison Food Group | 0 +3c | 1 M +1c | 0 +1c | 0 +1c | – |
| 6 | Costco | 1 P +1c | 2 P,P | 1 P +1f +1c | 0 +1c | 1 G |
| 7 | PepsiCo | 2 M,M +1f +9c | – | 1 M +1c | 1 M +1c | 1 G +2c |
| 8 | Nestlé | 2 G,M +13c | 2 P,G | 1 G +1c | 1 G +1c | 0 +1c |
| 9 | Kraft Heinz | 2 M,M +1f +6c | 2 P,M | 1 M +1c | 0 +1c | 0 +3c |
| 10 | Mondelez | 2 M,M +6c | 1 P +1c | 1 G +1c | 1 G +1c | 1 G +1f +2c |
| 11 | Mars | 2 M,M +5c | 2 P,M | 1 M +1c | 0 +1c | 0 +2c |
| 12 | Ferrero | 3 M,M,P +9c | 1 P +1c | 2 M,M +4c | 0 +3c | 0 +1c |
| 13 | General Mills | 2 M,M +5c | 2 P,M | 1 M +1c | 0 +1c | 1 G +2c |
| 14 | Federated Co-operatives | – | 1 P +1c | 0 +1c | 0 +1c | 1 F +3c |
| 15 | Coca-Cola | 1 P +1f +5c | – | 1 M +1c | 1 P +1c | 1 G +1f +2c |
| 16 | Amazon: Whole Foods Market | 0 +1c | 2 P,G | 0 +1c | 0 +1c | – |
| 17 | Maple Leaf Foods | 1 M +1c | 1 M +1c | 0 +1c | 0 +1c | 1 F |
| 18 | Lindt & Sprüngli | 2 M,M +2c | – | 1 M +1c | 1 G +1c | – |
| 19 | Campbell's | 2 M,M +1f +4c | 2 P,M | 1 P +1c | 0 +1c | 1 G +1c |
| 20 | Dare Foods | 0 +1c | – | – | – | – |
| 21 | Biscuits Leclerc | – | – | 0 +1c | – | – |
| 22 | Saputo | 2 P,M +2c | 1 P +1c | 1 P +1c | – | – |
| 23 | Hershey | 2 M,M +3c | 1 M +1c | 1 G +1c | 1 G +1c | 1 G +2c |
| 24 | Lactalis | 1 P +2c | 1 M +1c | 1 P +1c | 0 +1c | 0 +1c |
| 25 | McCormick | 2 P,M +2c | – | 1 M +1c | 0 +1c | 1 G +2c |
| 26 | Unilever | 2 G,P +6c | 2 P,G | 1 G +1c | 1 G +1c | 1 G +1c |
| 27 | Grupo Bimbo | 2 M,P +3c | 1 P +1c | 1 P +1c | 0 +1c | – |
| 28 | Danone | 2 G,M +1c | 1 M +1c | 1 G +1c | 1 G +1c | 0 +1c |
| 29 | Fairfax: Recipe Unlimited | 0 +5c | 1 M | 0 +1c | – | – |
| 30 | Agropur | 2 P,P +1c | – | 1 P +1c | 0 +1c | – |
| 31 | Conagra | 2 P,M +1f +4c | 1 P | 1 M +1f +1c | 0 +1c | 0 +2c |
| 32 | Starbucks | 2 P,M +1c | 2 P,M | 1 M +1f +1c | 0 +1c | 1 G +2c |
| 33 | Old Dutch Foods | 0 +1c | – | – | – | – |
| 34 | Summerhill Market | – | – | – | – | – |
| 35 | Bob's Red Mill | 0 +1c | – | – | – | – |
| 36 | Restaurant Brands Intl | 2 P,P +3c | 2 P,M | 1 P +1f +1c | 0 +1c | 1 M +1f +1c |
| 37 | Magnum Ice Cream | 0 +3c | – | – | – | 1 G |
| 38 | Nature's Path | 0 +1c | – | 0 +1c | 0 +1c | – |
| 39 | Nortera | – | – | 0 +1c | 0 +1c | 0 +3c |
| 40 | Keurig Dr Pepper | 2 M,M +1f +4c | – | 1 P +1c | 0 +1c | 2 G,F +1f +1c |

Ferrero's two documents in a category are two pages of one source (its own and WK Kellogg Co's), so they count as one source, and the 6 in the labour row below includes Ferrero on that footing. Amazon itself, above the arm that is rated, has labour M, human rights G and tax G, each with a second document. The owner decided on 2026-12-22 that a rated arm doesn't use them (D-201). Where Ferrero's two pages differ (environment: M and P), its own counts: M. Keurig's 10-K (`+1f`) adds no second source beside the Bureau's finding.

**Against RUBRIC §2** (two documents, at least one independent with a signal):

| Category | Companies with a signal | With a second document too | Nothing at all |
|---|---|---|---|
| Environment | 28 | 28 | 4 |
| Labour | 26 | 26 (was 6) | 5 (was 14) |
| Politics and tax | 18 | 15 (was 13) | 13 (was 17) |
| Human rights | 8 | 8 (was 0) | 8 (was 32) |
| Animal welfare | 26 (was 0) | 24 (was 14) | 14 (was 40) |

In environment 23 of the 28 have two independent sources (WBA and SBTi); for the rest the second document is a Wikipedia summary. In labour and human rights the second document is the company's own Supply Chains Act report. In politics and tax it is the company's own 10-K, its Exhibit 21, its US lobbying reports, or another release of the Bureau. In animal welfare it is the other benchmark for 14 companies and one sentence from the company's own page for 10 (P7.52).

**What that means for scoring**
- **An overall score is now possible for 24 of the 40** (three rated categories, RUBRIC §4; it was 20 before P7.52, 17 before animal welfare, and 3 before P7.40): Empire, Loblaw, Walmart, Costco, PepsiCo, Nestlé, Kraft Heinz, Mondelez, Mars, Ferrero, General Mills, Coca-Cola, Lindt, Campbell's, Saputo, Hershey, Lactalis, McCormick, Unilever, Grupo Bimbo, Danone, Starbucks, Restaurant Brands and Keurig Dr Pepper. Of the 10 gold companies: Empire, Costco, Mondelez, Coca-Cola, Lindt, Saputo and Hershey.
- **Labour and human rights still rest on one independent voice, WBA.** The report is the second document the rubric asks for, but it is the company's own word: it can make a rating possible, not better or worse.
- **Dare and Old Dutch file scans without text,** in both years, so they have no labour or human rights evidence. Reading them needs OCR or a person.
- **Animal welfare: manual evidence for everyone.** No automated source is allowed (§8.2). The 40 ratings from BBFAW 2025 and the Mercy For Animals scorecard 2026 were approved on 2026-12-22 (P7.41, `ANIMAL_WELFARE_ENTRIES.md`). 24 companies can be rated here, of the gold set Empire, Metro, Costco, Mondelez, Saputo and Hershey. 14 have both benchmarks; 10 have one, and their second document is their own page (P7.52), so those ratings rest on one independent voice. Conagra and Recipe Unlimited have one source and stay unrated until the owner reads their page.
- **No signal in any category (7):** Dare, Leclerc, Old Dutch, Summerhill, Bob's Red Mill, Nature's Path, Nortera. (It was 10: Pattison Food Group, Whole Foods Market and Recipe Unlimited now have one, in animal welfare only.) They stay unrated without manual evidence; the reports and filings of P7.40 are context, so they change nothing here. SBTi and the Competition Bureau gave the first signal to Metro (environment), Maple Leaf Foods (environment, politics) and Federated Co-operatives (politics).
- **Metro's environment would be Poor on one signal:** its SBTi commitment was removed as expired, and the second document is only context. The rubric allows that; the reviewer should know it.
- **Politics and tax for the Canadian grocers** rests on the Competition Bureau alone: bread price-fixing (Loblaw, Maple Leaf Foods), property controls (Empire), fuel stations (Federated Co-operatives). Metro and Walmart Canada have only context there: the Bureau reported no finding against them.
- **Maple Leaf Foods has one document in politics and tax**, so that category stays unrated until it has a second.

## First batch and gold set (P7.19, P7.20)

Ten companies, spread over three grocers, four multinationals and three Canadian manufacturers:

| Group | Companies |
|---|---|
| Grocers | Empire Company (1), Metro (3), Costco (6) |
| Multinationals | Mondelez International (10), The Coca-Cola Company (15), Lindt & Sprüngli (18), The Hershey Company (23) |
| Canadian manufacturers | Saputo (22), Agropur (30), Nature's Path (38) |

Together they cover 12,199 products (34% of the base). Caveats: Agropur's Sealtest is unverified; Hershey's chain stops at the trust (D-097), which the rating text should say.

## Notes for the rating texts (no data change)

- **Voting control:** Empire (Sobey families), Hershey (the Hershey Trust), Maple Leaf (McCain family), Saputo (Jolina Capital). Bob's Red Mill is owned by its employees.
- **Licences:** Starbucks's packaged coffee (Nestlé), Häagen-Dazs in Canada, Tim Hortons' grocery products.
- **Pending deals to look at again:** Nestlé Waters (~H1 2027), Agropur's fine cheese to Lactalis, the Keurig Dr Pepper split (early 2027).

## Open questions

Who operates Häagen-Dazs in Canada; Tim Hortons' packaged-goods licensee; Summerhill's legal entity; whether Sealtest is owned; St-Hubert's grocery line; Schneiders after the Canada Packers spin-off.
