# Private-label and high-impact brand seed (P4.12)

The grocers' own labels among the most common Open Food Facts brand strings, and a few national brands with no brand row yet, each with its owner and a citation. `pipeline job brand-seed` writes this list through the `manual` source once the owner approves it (D-050, D-099). The same list, as data, will be `pipeline/src/jobs/brand-list.ts`: change both together.

**Status:** approved by the owner on 2026-12-07 and written to dev the same day by `pipeline job brand-seed` (run `60945655`): 2 companies, 2 parent edges, 24 new brands with their edges, 19 existing brands patched and locked. A second run changes nothing.

## Rules (D-099, Accepted)

- **Scope:** every grocer's or retailer's own label among the top 500 OFF brand clusters (`off_brand_strings()` grouped by `brandKey`, dev, 2026-12-06: 18,165 clusters, 85,577 brand mentions) whose owner a source confirms; plus the national brands in the top 100 that have no brand row and whose owner company already exists. Other national brands are left to the resolver (P4.14–P4.16). Wrong *approved* matches on national brands (Leclerc, IGA, Dairyland, Kellogg's…) are P4.25's audit, not this list.
- **Owner of a grocer's label** = the company that sells it under its name. A group-wide label goes to the group (Compliments → Sobeys, Selection → Metro). A store-name brand keeps its store company (`farm-boy`, `loblaws`), which climbs to the group through `company_ownership`.
- **New brand** → a new `brands` row (approved, `decision_method = admin`) with a `private_label_of` edge for a grocer's label or an `owner` edge for a national brand.
- **Existing brand** whose approved owner is right → keep the brand and its edge. Set `is_private_label` and add the listed spellings, and put both fields in `locked_fields` so a Wikidata re-run can't reset them.
- **Spellings** are compared by `brandKey` (D-096), so case, accents, apostrophes and spaces don't matter (`Farm Boy` = `Farmboy`). Only spellings with a different key are listed. Other-language names are spellings (`Sans nom`, `Le Choix du Président`).
- **Seeded keys win** (D-099): when a seeded spelling is also the name or a true alias of an unrelated brand (`PC` = The Canadian Press), P4.13 links the key to the seeded brand. Nothing is deleted or rejected.
- **Provenance:** `manual` source, `method = manual`, method version `brand-seed@1.0.0`, the citation as `source_url`, and the date the citations were read (2026-12-06) as `fetched_at`.

## The list (43 brands, 2 parent edges, 2 new companies)

✔ = the citation was opened and read on 2026-12-06 and supports the owner. **Products** = OFF products whose brand string has one of the row's keys (first comma part counted, dev, 2026-12-06). **New** = a new brand row; otherwise the existing slug is kept. **Spellings to add** lists only spellings with a new key.

The 43 rows cover about 20,300 of 85,577 brand mentions (24%).

### Loblaw Companies (`loblaw-companies`)

| Brand | Slug | Owner | Products | Spellings to add | Citation |
|---|---|---|---|---|---|
| President's Choice | `presidents-choice` | `loblaw-companies` (edge kept) | 2,636 | Le Choix du Président, PC | ✔ https://en.wikipedia.org/wiki/President's_Choice ("offered by the Canada-based Loblaw Companies Ltd."; French name in the lead) |
| No Name | `no-name` | `loblaw-companies` (edge kept) | 1,192 | — (Sans nom is already an alias) | ✔ https://en.wikipedia.org/wiki/No_Name_(brand) ("sold by Loblaw Companies Limited"; infobox owner) |
| PC Organics | **new** `pc-organics` | `loblaw-companies` | 220 | PC Biologique | ✔ https://loblaw.ca/about (timeline, 2001: "PC® Organics debuts") |
| PC Blue Menu | **new** `pc-blue-menu` | `loblaw-companies` | ≈115 | Blue Menu, Menu Bleu, PC Menu Bleu, Blue Menu Bleu | ✔ https://loblaw.ca/about (2005: "PC® Blue Menu® line debuts"); French name: ✔ Loblaw recall notice on newswire.ca, 2017 ("Mélange à crêpes protéiné PC Menu bleu") |
| Farmer's Market | **new** `farmers-market` | `loblaw-companies` | 128 | — | ✔ Loblaw Annual Information Form 2026, §2.2.2 ("control brand products … under … no name, Farmer's Market, …"), https://dis-prod.assetful.loblaw.ca/content/dam/loblaw-companies-limited/creative-assets/loblaw-ca/investor-relations-reports/annual/2026/Loblaw%20AIF%202026%20Final%20Tagged%20for%20AODA%20purposes.pdf |
| Butcher's Choice | **new** `butchers-choice` | `loblaw-companies` | 75 | — | ✔ https://recalls-rappels.canada.ca/en/alert-recall/butcher-s-choice-brand-ground-beef-products-sold-miramichi-area-may-be-unsafe-due ("Loblaw Companies Limited is recalling Butcher's Choice brand ground beef"). **Weaker:** a recall names the seller, not the brand's owner. |
| T&T | `t-and-t-supermarket` | `t-and-t-supermarket` (edge kept; → Loblaw) | ≈300 | T&T, T&T Bakery, T&T Foods | ✔ https://www.supermarketnews.com/marketing/loblaw-promotes-tt-brands-chinese-new-year ("Loblaw Cos. … is promoting its T&T private label goods", 2013); still Loblaw's: ✔ https://www.cp24.com/local/toronto/2025/10/14/north-york-loblaws-store-closing-to-be-replaced-by-tt-in-2026/ |
| Loblaws | `loblaws` | `loblaws` (edge kept; → Loblaw) | 163 | — | ✔ https://en.wikipedia.org/wiki/Loblaw_Companies (BANNERS.md) |
| Real Canadian Superstore | `real-canadian-superstore` | itself (edge kept; → Loblaw) | 171 | — (Superstore is already an alias) | ✔ https://en.wikipedia.org/wiki/Real_Canadian_Superstore (BANNERS.md) |
| Zehrs | `zehrs-markets` | itself (edge kept; → Loblaw) | 35 | — | ✔ https://en.wikipedia.org/wiki/Loblaw_Companies (BANNERS.md) |
| Fortinos | `fortinos` | itself (edge kept; → Loblaw) | 23 | — | ✔ https://en.wikipedia.org/wiki/Loblaw_Companies (BANNERS.md) |

### Metro (`metro`, Metro Inc.)

| Brand | Slug | Owner | Products | Spellings to add | Citation |
|---|---|---|---|---|---|
| Selection | **new** `selection-metro` | `metro` | 1,109 | — (Sélection has the same key) | ✔ https://canadiangrocer.com/inside-metros-private-label-success (Metro's VP of Private Brands, 2025: "We have the Selection brand") |
| Irresistibles | **new** `irresistibles` | `metro` | 951 | Irresistible | ✔ https://corpo.metro.ca/en/media/newsroom/2014/metro-winner-canadian-grand-prix.html ("Metro and its Irresistibles private label") |
| Life Smart | **new** `life-smart` | `metro` | 172 | Mieux-Être, Life Smart / Mieux-Être | ✔ https://corpo.metro.ca/en/corporate-social-responsibility/products-services.html ("our private brand Life Smart") |
| Metro | `metro` | itself (edge kept) | 423 | — | ✔ https://en.wikipedia.org/wiki/Metro_Inc. (BANNERS.md) |

Nearly every coded product of the three Metro labels has a GTIN starting `0005974` or `0005907` (14-digit form), which agrees with the citations.

### Sobeys (`sobeys`, wholly owned by Empire Company)

| Brand | Slug | Owner | Products | Spellings to add | Citation |
|---|---|---|---|---|---|
| Compliments | **new** `compliments` | `sobeys` | 2,123 | Our Compliments | ✔ https://www.empireco.ca/about/product-brands ("Since the launch of the Compliments brand in 2005, Sobeys Inc. …") |
| Panache | **new** `panache` | `sobeys` | 168 | Sensations, Sensations by Compliments | ✔ https://www.empireco.ca/about/product-brands ("Formerly known as Sensations by Compliments, the Panache Brand …") |
| Sobeys | `sobeys` | itself (edge kept; → Empire) | 670 | — | ✔ https://en.wikipedia.org/wiki/Sobeys (BANNERS.md) |
| Safeway | `safeway` | `safeway` (edge kept; → Empire) | 539 | — | ✔ https://en.wikipedia.org/wiki/Canada_Safeway (parent "Sobeys Inc. (2013–present)") |
| Thrifty Foods | `thrifty-foods` | itself (edge kept; → Empire) | 135 | Thriftys | ✔ https://en.wikipedia.org/wiki/Thrifty_Foods (BANNERS.md). `Thriftys` products are mac and cheese and sausage rolls, not the clothing chain that has the alias today. |
| Foodland | `foodland` | itself (edge kept; → Empire) | 126 | — | ✔ https://en.wikipedia.org/wiki/Sobeys (BANNERS.md) |

### Empire Company (`empire-company`): own brands of majority-owned grocers

| Brand | Slug | Owner | Products | Spellings to add | Citation |
|---|---|---|---|---|---|
| Farm Boy | `farm-boy` | `farm-boy` (edge kept) | 1,381 | — | see the parent edge below |
| Longo's | `longos` | `longos` (edge kept) | 538 | — | see the parent edge below |

**New parent edges** (`company_ownership`, `majority_stake`, so the two brands reach Empire):

| Child | Parent | Share | From | Citation |
|---|---|---|---|---|
| `farm-boy` | `empire-company` | ≈88% (management kept 12%) | 2018-12-10 | ✔ https://www.newswire.ca/news-releases/empire-company-completes-purchase-of-farm-boy---ontarios-best-in-class-food-retailer-702338191.html ("Empire, through a subsidiary, has acquired Farm Boy") |
| `longos` | `empire-company` | 51% | 2021-05-10 | ✔ https://ycharts.com/news/story/PRN-C3436-20210510 (Empire release: "Empire has acquired 51% of Longo's.") |

`share_pct` for Farm Boy stays null: the 88% is worked out from the release, which doesn't state it. Longo's family can sell Empire up to 12.25% a year from May 2026; no source shows that happening yet.

### Pattison Food Group (`pattison-food-group`)

| Brand | Slug | Owner | Products | Spellings to add | Citation |
|---|---|---|---|---|---|
| Western Family | **new** `western-family` | `pattison-food-group` | 1,256 | — | ✔ https://pattisonfoodgroup.com/corporate-brands/ (listed under Corporate Brands: "our proudly Canadian brand"). Not the US Western Family Foods (`western-family-foods`, Oregon), a different company. |
| Only Goodness | **new** `only-goodness` | `pattison-food-group` | 99 | — | ✔ https://pattisonfoodgroup.com/corporate-brands/ ("That's why we created Only Goodness.") |
| Save-On-Foods | `save-on-foods` | itself (edge kept; → Pattison) | 266 | Save On | ✔ https://en.wikipedia.org/wiki/Save-On-Foods (BANNERS.md) |

Western Family and Only Goodness products share GTINs starting `0006263`.

### Walmart

| Brand | Slug | Owner | Products | Spellings to add | Citation |
|---|---|---|---|---|---|
| Great Value | `great-value` | `walmart` (edge kept) | 1,723 | Great Value • Walmart | ✔ https://corporate.walmart.com/news/2026/04/15/walmart-unveils-modern-redesign-of-great-value-its-flagship-private-brand ("Walmart's largest private brand") |
| Your Fresh Market | **new** `your-fresh-market` | `walmart-canada` | 226 | — | ✔ https://canadiangrocer.com/walmart-looks-beyond-great-value ("Walmart is also expanding its fresh line, Your Fresh Market.") |
| Our Finest | **new** `our-finest` | `walmart-canada` | 90 | — | ✔ https://www.just-food.com/news/canada-wal-mart-launches-our-finest-private-label-line ("Wal-Mart has launched a 'premium' private label line across its stores in Canada") |

Your Fresh Market and Our Finest share Great Value's GTIN starts (`0062773`, `0062891`). They are Canada-only labels, so their owner is Walmart Canada, which climbs to Walmart.

### Costco, Giant Tiger, Amazon, Calgary Co-op

| Brand | Slug | Owner | Products | Spellings to add | Citation |
|---|---|---|---|---|---|
| Kirkland Signature | `kirkland-signature` | `costco` (edge kept) | 1,224 | Kirkland | ✔ https://en.wikipedia.org/wiki/Kirkland_Signature ("Costco's private label brand") |
| Costco | `costco` | itself (edge kept) | 126 | — | ✔ https://en.wikipedia.org/wiki/Costco (BANNERS.md) |
| Giant Value | **new** `giant-value` | `giant-tiger` | 89 | — | ✔ https://canadiangrocer.com/rexall-and-giant-tiger-add-new-private-label-brands ("The Giant Value lineup covers …") |
| Whole Foods Market | `whole-foods-market` | itself (edge kept; → Amazon) | 310 | — (Whole Foods is already an alias) | ✔ https://en.wikipedia.org/wiki/Whole_Foods_Market ("sold the company to Amazon … August 28, 2017") |
| Founders & Farmers | **new** `founders-and-farmers` | `calgary-co-op` | 82 | — | ✔ https://www.calgarycoop.com/?p=116 ("… Founders & Farmers and Cal & Gary's Organic, three exclusive Calgary Co-op brands") |

### Federated Co-operatives Limited (**new company** `federated-co-operatives`)

| Brand | Slug | Owner | Products | Spellings to add | Citation |
|---|---|---|---|---|---|
| Co-op Gold | **new** `co-op-gold` | `federated-co-operatives` | 241 | — (Coop Gold has the same key) | ✔ https://en.wikipedia.org/wiki/Federated_Co-operatives ("markets several store brands at its affiliated retailers, including Co-op Gold") |
| Co-op | **new** `co-op` | `federated-co-operatives` | 174 | — (Coop, Co Op have the same key) | ✔ https://en.wikipedia.org/wiki/Federated_Co-operatives; ✔ https://www.fcl.crs/about-us/our-story ("100% CO-OP products") |

New company: **Federated Co-operatives Limited**, `kind = cooperative`, CA, Saskatoon, owned by about 160 member co-ops (so it is its own top parent). Every coded `Co-op` and `Co-op Gold` product in the catalog has a GTIN starting `0005731` (FCL's, shared with Co-op Gold), so none of them is the UK Co-op.

### Summerhill Market (**new company** `summerhill-market`)

| Brand | Slug | Owner | Products | Spellings to add | Citation |
|---|---|---|---|---|---|
| Summerhill Market | **new** `summerhill-market` | `summerhill-market` | 135 | Summerhill | ✔ https://canadiangrocer.com/why-summerhill-market-still-thriving-after-70-years-grocery-business (a Toronto family grocer: "Summerhill Market co-owner and president Brad McMullen") |

New company: **Summerhill Market**, CA, Toronto, privately owned by the McMullen family. The products are its own prepared foods.

### National brands with no brand row (owner company exists)

| Brand | Slug | Owner | Products | Citation |
|---|---|---|---|---|
| Dare | **new** `dare` | `dare-foods` | 249 | ✔ https://www.darefoods.com/our-story/ ("a proudly Canadian, family-owned company since 1889") |
| Maple Leaf | **new** `maple-leaf` | `maple-leaf-foods` | 155 | ✔ https://www.mapleleaffoods.com/our-commitments/integrated-report/ ("Maple Leaf® is #2 brand in packaged meats in Canada") |
| Schneiders | **new** `schneiders` | `maple-leaf-foods` | 137 | ✔ same page ("Schneiders® is the #1 brand in packaged meats in Canada") |
| Natrel | **new** `natrel` | `agropur` | 106 | ✔ https://en.wikipedia.org/wiki/Natrel ("the dairy subsidiary of the Agropur agricultural cooperative") |
| Lactantia | **new** `lactantia` | `lactalis` | 117 | ✔ https://lactalis.ca/about-us/our-history ("Parmalat Canada becomes Lactalis Canada to reflect its full ownership by Lactalis Group"); brand listed on lactalis.ca consumer brands. No `lactalis-canada` row exists, so the edge goes to the group. |
| McCain | **new** `mccain` | `mccain-foods` | 103 | ✔ https://www.mccain.com/about-us/ (© McCain Foods Limited) |

Dare and Maple Leaf already have brand rows named after the company (`dare-foods`, `maple-leaf-foods`), as review H-2 describes. The seed adds the product brand next to them; it doesn't change those rows.

## Seeded keys that another brand also has

P4.13 links these keys to the seeded brand (D-099). The other brand is left as it is: its name or alias is true for that brand.

| Key (spelling) | Seeded brand | Other brand today | Its state |
|---|---|---|---|
| `pc` | President's Choice | `the-canadian-press` (alias PC, "Presse Canadienne") | pending |
| `coop` | Co-op | `the-co-operative-group` (UK; alias Co-op) | pending |
| `selection` | Selection (`selection-metro`) | `selection` (a Japanese company, Q11314614) | pending, edge pending |
| `lifesmart` | Life Smart | `lifesmart-taiwan` (alias LifeSmart, a smart-home maker) | approved |
| `saveon` | Save-On-Foods | `save-on` (a Japanese chain, Q11314868) | approved |
| `thriftys` | Thrifty Foods | `thriftys` (Thrifty's clothing, YM Inc.) | approved |

## Checked and left out

- **Not found or too weak:** Ilios, Rooster, Front Street Bakery (sold at Metro, but Metro's own brand list doesn't include it), "Independent" (no such label found; likely the store name). Shop Santé and Macro Foods are a supplement shop and a meal-prep company, not grocers' labels: P4.14–P4.16.
- **Choices Market** (25 products): the Pattison link on Wikipedia is tagged "citation needed", so no parent edge yet.
- **Fresh St. Market** (38): owned by Georgia Main Food Group (H.Y. Louie), but no source mentions own-label products, and it would need two new companies.
- **M&M Food Market** (82): not researched this round.
- **Approved national brands that look wrong** (Leclerc, IGA, Dairyland, Kellogg's, Ziggy's, Ace Bakery, Lay's, Kraft, …): P4.25's audit.
- **Other national brands with no brand row** (Liberté, Made Good, Yupik, Aurora, Fresh Prep, Marc Angelo, Wild Fork, Catelli, …): the resolver, P4.14–P4.16.
