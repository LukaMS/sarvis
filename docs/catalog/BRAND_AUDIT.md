# Brand audit (P4.34)

One row per OFF brand string on 20+ products that matches an approved brand by name or alias. Most products first.
Generated from the dev database on 2026-12-07 by `pipeline/src/jobs/brand-audit-list.ts` (read-only). P4.35 to P4.38 fill in the **Verdict** and **Source URL** columns. Nothing here is a verdict.

- **String:** the OFF brand string, as it appears on the product.
- **Products:** active OFF products carrying that string (the brand-key cluster, so spelling variants are summed).
- **Brand / slug / Owner / Owner country / Top parent:** the approved brand(s) the string matches and their current owner(s) from `brand_current_owner`. `-` means no owner is recorded. Two brands on one string are joined with ` / `.
- **Flag:** `H-1` marks the 11 brands flagged in `docs/REVIEW.md` H-1. Those rows get audited first.
- **Verdict:** `ok`, `wrong owner`, `no owner`, or `split` (P4.35 decides the rules).
- **Source URL:** the page that supports the verdict.

**Counts:** 255 rows, 32822 product mentions. 11 of the flagged brands are listed (expected 11). 30 rows include a `manual` (grocer-seeded) brand. 27 rows include a brand with no current owner.

| # | String | Products | Brand | Brand slug | Owner | Owner country | Top parent | Flag | Verdict | Source URL |
|---|---|---:|---|---|---|---|---|---|---|---|
| 1 | President's Choice | 2130 | President's Choice | presidents-choice | Loblaw Companies | CA | george-weston-limited |  | ok: Loblaw's private label. | https://en.wikipedia.org/wiki/President%27s_Choice |
| 2 | Compliments | 2117 | Compliments | compliments | Sobeys | CA | empire-company |  | ok: Sobeys' private label. | https://en.wikipedia.org/wiki/Sobeys |
| 3 | Great Value | 1700 | Great Value | great-value | Walmart | US | walmart |  | ok: Walmart's private label. | https://en.wikipedia.org/wiki/Great_Value |
| 4 | Farm Boy | 1381 | Farm Boy | farm-boy | Farm Boy | CA | empire-company |  | ok: Farm Boy is owned by Empire Company (Sobeys' parent). | https://en.wikipedia.org/wiki/Farm_Boy |
| 5 | Western Family | 1256 | Western Family | western-family | Pattison Food Group | CA | jim-pattison-group |  | ok: the Canadian Western Family label is Save-On-Foods (Pattison Food Group). The US Western Family (Topco) is a different brand. | https://en.wikipedia.org/wiki/Western_Family |
| 6 | Selection | 1109 | Selection | selection-metro | Metro | CA | metro |  | ok: Metro's private label. | https://en.wikipedia.org/wiki/Metro_Inc. |
| 7 | No Name | 903 | No Name | no-name | Loblaw Companies | CA | george-weston-limited |  | ok: Loblaw's private label. | https://en.wikipedia.org/wiki/No_Name_(brand) |
| 8 | Kirkland | 773 | Kirkland Signature | kirkland-signature | Costco | US | costco |  | ok: Costco's private label. | https://en.wikipedia.org/wiki/Kirkland_Signature |
| 9 | Irrésistibles | 696 | Irresistibles | irresistibles | Metro | CA | metro |  | ok: Metro's private label (Irresistibles). | https://en.wikipedia.org/wiki/Metro_Inc. |
| 10 | Sobeys | 670 | Sobeys | sobeys | Sobeys | CA | empire-company |  | ok: Sobeys, owned by Empire Company. | https://en.wikipedia.org/wiki/Sobeys |
| 11 | Safeway | 539 | Safeway | safeway | Safeway | CA | empire-company |  | ok: Safeway Canada was acquired by Sobeys (Empire). | https://en.wikipedia.org/wiki/Safeway_Canada |
| 12 | Longos | 538 | Longo's | longos | Longo's | CA | empire-company |  | ok: Longo's is controlled by Empire (Sobeys parent) with the Longo family. | https://en.wikipedia.org/wiki/Longo%27s |
| 13 | Kirkland Signature | 451 | Kirkland Signature | kirkland-signature | Costco | US | costco |  | ok: Costco's label. | https://en.wikipedia.org/wiki/Kirkland_Signature |
| 14 | Nestlé | 435 | Nestlé | nestle | Nestlé | CH | nestle-ch |  | ok: Nestlé SA (CH); Nestlé Canada is its subsidiary. | https://en.wikipedia.org/wiki/Nestl%C3%A9 |
| 15 | Metro | 423 | Metro | metro | Metro | CA | metro |  | ok: Metro Inc. | https://en.wikipedia.org/wiki/Metro_Inc. |
| 16 | Sans nom | 289 | No Name | no-name | Loblaw Companies | CA | george-weston-limited |  | ok: French spelling of No Name (Loblaw). | https://en.wikipedia.org/wiki/No_Name_(brand) |
| 17 | Kraft | 288 | Kraft Foods Group | kraft-foods-group | Kraft Foods Group | US | kraft-heinz-2 |  | ok: top parent Kraft Heinz is right. The owner row is the pre-2015 Kraft Foods Group; P4.13 can use the top parent. | https://en.wikipedia.org/wiki/Kraft_Heinz |
| 18 | Le Choix du Président | 287 | President's Choice | presidents-choice | Loblaw Companies | CA | george-weston-limited |  | ok: French name of President's Choice (Loblaw). | https://en.wikipedia.org/wiki/President%27s_Choice |
| 19 | Kellogg's | 276 | Kellanova / Kellogg's | kellanova / kelloggs | Kellanova | - | mars-incorporated | H-1 | split: Cereal in Canada is WK Kellogg Co (Ferrero since 2025-09-26); snacks are Kellanova. Rule: the string gets no owner; P4.13 sets the owner by product category (cereal to WK Kellogg Co, snacks to Kellanova). Until then no owner. | https://www.ferrero.com/us/en/news-stories/news/ferrero-completes-acquisition-of-wk-kellogg-co |
| 20 | T&T | 264 | T&T Supermarket | t-and-t-supermarket | T&T Supermarket | CA | george-weston-limited |  | ok: T&T Supermarket is owned by Loblaw (bought 2018). | https://en.wikipedia.org/wiki/T%26T_Supermarket |
| 21 | Irresistible | 255 | Irresistibles | irresistibles | Metro | CA | metro |  | ok: English spelling of Irresistibles (Metro). | https://en.wikipedia.org/wiki/Metro_Inc. |
| 22 | Dare | 249 | Dare | dare | Dare Foods | - | dare-foods |  | no owner: Dare Foods is an independent family company (Kitchener, ON); no parent. | https://en.wikipedia.org/wiki/Dare_Foods |
| 23 | Lay's | 243 | Lay’s / Lay’s | lays-3 / lays-2 | Lay’s | US | lays |  | wrong owner: the chain stops at Lay's. Lay's is a Frito-Lay brand, owned by PepsiCo. Correction: merge `lays-2` and `lays-3` and link the brand to PepsiCo (`pepsico-2`). | https://en.wikipedia.org/wiki/Lay%27s |
| 24 | Save On Foods | 242 | Save-On-Foods | save-on-foods | Save-On-Foods | - | jim-pattison-group |  | ok: Save-On-Foods is Pattison Food Group (Jim Pattison Group). | https://en.wikipedia.org/wiki/Save-On-Foods |
| 25 | Co-op Gold | 241 | Co-op Gold | co-op-gold | Federated Co-operatives | CA | federated-co-operatives |  | ok: Co-op Gold is Federated Co-operatives' label. | https://en.wikipedia.org/wiki/Federated_Co-operatives |
| 26 | Leclerc | 239 | E.Leclerc | e-leclerc | E.Leclerc | - | e-leclerc | H-1 | wrong owner: Biscuits Leclerc is a Quebec family company (Groupe Biscuits Leclerc Inc.), not the French chain E.Leclerc. Correction: new company `groupe-biscuits-leclerc`, brand `leclerc` owned by it; drop the E.Leclerc match. | https://chaireentreprisefamiliale.hec.ca/en/?p=1708 |
| 27 | Lindt | 230 | Lindt & Sprüngli | lindt-and-sprungli | Lindt & Sprüngli | CH | lindt-and-sprungli |  | ok: Lindt & Sprüngli (CH). | https://en.wikipedia.org/wiki/Lindt_%26_Spr%C3%BCngli |
| 28 | Your Fresh Market | 226 | Your Fresh Market | your-fresh-market | Walmart Canada | CA | walmart |  | ok: Walmart Canada private label. | https://en.wikipedia.org/wiki/Walmart_Canada |
| 29 | PC | 219 | President's Choice | presidents-choice | Loblaw Companies | CA | george-weston-limited |  | ok: short form of President's Choice (Loblaw). | https://en.wikipedia.org/wiki/President%27s_Choice |
| 30 | Heinz | 201 | H. J. Heinz Company | h-j-heinz-company | H. J. Heinz Company | US | h-j-heinz-company |  | wrong owner: the chain stops at H. J. Heinz Company (pre-2015). Heinz has been part of Kraft Heinz since the 2015 merger. Correction: add a parent edge to `kraft-heinz-2`. | https://en.wikipedia.org/wiki/Kraft_Heinz |
| 31 | Quaker | 197 | Quaker Oats Company | quaker-oats-company | Quaker Oats Company | US | pepsico-2 |  | ok: Quaker Oats Company, owned by PepsiCo. | https://en.wikipedia.org/wiki/Quaker_Oats_Company |
| 32 | IGA | 194 | IGA / IGA | iga-2 / iga | IGA | AU / US | metcash-limited / iga | H-1 | wrong owner: In Canada IGA is a Sobeys trademark (Oshawa Group purchase; BC stores are independents). Correction: drop `iga-2` (Metcash, AU) and link the string to a Canadian IGA brand owned by Sobeys; the US `iga` brand (IGA, Inc.) does not apply. | https://en.wikipedia.org/wiki/IGA_(Canada) |
| 33 | Club house | 192 | Clubhouse | clubhouse | Clubhouse | GB | clubhouse |  | wrong owner: Club House is a Canadian spice brand owned by McCormick (via McCormick Canada), not the GB `Clubhouse` company. Correction: drop the match; link the string to a Club House brand owned by McCormick. | https://en.wikipedia.org/wiki/McCormick_%26_Company |
| 34 | Christie | 188 | Mondelez International | mondelez-international | Mondelez International | US | mondelez-international |  | ok: Christie biscuits are made by Mondelez Canada. | https://en.wikipedia.org/wiki/Mondelez_International |
| 35 | Whole Foods | 184 | Whole Foods Market | whole-foods-market | Whole Foods Market | US | amazon |  | ok: Whole Foods Market, owned by Amazon. | https://en.wikipedia.org/wiki/Whole_Foods_Market |
| 36 | Co-op | 174 | Co-op | co-op | Federated Co-operatives | CA | federated-co-operatives |  | ok: the Co-op label of Federated Co-operatives (western Canada). | https://en.wikipedia.org/wiki/Federated_Co-operatives |
| 37 | Campbell's | 165 | Campbell's | campbells | Campbell's | US | campbells |  | ok: Campbell's. | https://en.wikipedia.org/wiki/Campbell_Soup_Company |
| 38 | Cadbury | 164 | Mondelez International / Cadbury | mondelez-international / cadbury | Mondelez International | US | mondelez-international |  | ok: Cadbury is owned by Mondelez. | https://en.wikipedia.org/wiki/Cadbury |
| 39 | Loblaws | 163 | Loblaws | loblaws | Loblaws | - | george-weston-limited |  | ok: Loblaws is a Loblaw Companies banner. | https://en.wikipedia.org/wiki/Loblaws |
| 40 | Knorr | 156 | Knorr | knorr | Knorr | DE | unilever-2 |  | ok: Knorr, owned by Unilever. | https://en.wikipedia.org/wiki/Unilever |
| 41 | Hershey's | 155 | The Hershey Company | the-hershey-company | The Hershey Company | US | the-hershey-company |  | ok: The Hershey Company. | https://en.wikipedia.org/wiki/The_Hershey_Company |
| 42 | Maple Leaf | 155 | Maple Leaf | maple-leaf | Maple Leaf Foods | CA | maple-leaf-foods |  | ok: Maple Leaf Foods. | https://en.wikipedia.org/wiki/Maple_Leaf_Foods |
| 43 | General Mills | 149 | General Mills | general-mills | General Mills | US | general-mills-us |  | ok: General Mills. | https://en.wikipedia.org/wiki/General_Mills |
| 44 | Life Smart | 148 | LifeSmart Taiwan / Life Smart | lifesmart-taiwan / life-smart | LifeSmart Taiwan / Metro | TW / CA | lifesmart-taiwan / metro |  | wrong owner: Life Smart is Metro's private label (Ontario); `lifesmart-taiwan` is a different firm. Correction: drop the Taiwan match; keep the Metro brand. | https://corpo.metro.ca/en/corporate-social-responsibility/products-services.html |
| 45 | Starbucks | 148 | Starbucks | starbucks | Starbucks | US | starbucks |  | ok: Starbucks (grocery coffee is made under licence by Nestlé). | https://en.wikipedia.org/wiki/Starbucks |
| 46 | Saputo | 145 | Saputo | saputo | Saputo | CA | saputo |  | ok: Saputo. | https://en.wikipedia.org/wiki/Saputo |
| 47 | Schneiders | 137 | Schneiders | schneiders | Maple Leaf Foods | CA | maple-leaf-foods |  | ok: Schneiders is a Maple Leaf Foods brand. | https://en.wikipedia.org/wiki/Maple_Leaf_Foods |
| 48 | Panache | 136 | Panache | panache | Sobeys | CA | empire-company |  | ok: Sobeys private label. | https://en.wikipedia.org/wiki/Sobeys |
| 49 | Bob's Red Mill | 135 | Bob's Red Mill | bobs-red-mill | Bob's Red Mill | US | bobs-red-mill |  | ok: Bob's Red Mill, employee-owned (US). | https://en.wikipedia.org/wiki/Bob%27s_Red_Mill |
| 50 | Tim Hortons | 132 | Tim Hortons | tim-hortons | Tim Hortons | CA | restaurant-brands-international |  | ok: Tim Hortons, owned by Restaurant Brands International. | https://en.wikipedia.org/wiki/Tim_Hortons |
| 51 | Farmer's Market | 128 | Farmer's Market | farmers-market | Loblaw Companies | CA | george-weston-limited |  | ok: Loblaw label. | https://en.wikipedia.org/wiki/Loblaw_Companies |
| 52 | Costco | 126 | Costco | costco | Costco | US | costco |  | ok: Costco. | https://en.wikipedia.org/wiki/Costco |
| 53 | Foodland | 126 | Foodland | foodland | Foodland | CA | empire-company |  | ok: Foodland is a Sobeys banner. | https://en.wikipedia.org/wiki/Sobeys |
| 54 | Whole Foods Market | 126 | Whole Foods Market | whole-foods-market | Whole Foods Market | US | amazon |  | ok: Whole Foods Market, owned by Amazon. | https://en.wikipedia.org/wiki/Whole_Foods_Market |
| 55 | St-Hubert | 125 | St Hubert / St-Hubert | st-hubert-2 / st-hubert | St Hubert / St-Hubert | - / CA | st-hubert-2 / fairfax-financial |  | wrong owner: two St-Hubert brands, one with no owner and one under Fairfax. St-Hubert (BBQ, Quebec) was bought by Cara/Recipe Unlimited in 2016 and the retail products are made by a St-Hubert subsidiary. Correction: merge the two brands and set the owner from the St-Hubert page. | https://en.wikipedia.org/wiki/St-Hubert_(restaurant) |
| 56 | Del Monte | 124 | Del Monte Foods | del-monte-foods | Del Monte Foods | US | del-monte-foods |  | ok: Del Monte Foods (US) in the data; Canadian cans are a different licensee, so P4.13 should check the product's country. | https://en.wikipedia.org/wiki/Del_Monte_Foods |
| 57 | M&M | 123 | M&M's | m-and-ms-2 | Mars, Incorporated | US | mars-incorporated |  | ok: M&M's is a Mars brand. | https://en.wikipedia.org/wiki/M%26M%27s |
| 58 | Old Dutch | 123 | Old Dutch | old-dutch | Old Dutch | - | old-dutch |  | no owner: Old Dutch is a private family company; no parent. | https://en.wikipedia.org/wiki/Old_Dutch_Foods |
| 59 | Naturalia | 119 | Naturalia | naturalia | Naturalia | FR | plesio |  | wrong owner: the match is the French chain Naturalia (Monoprix/Casino). The products are Quebec items (tourtière, gruau), so a Canadian brand is meant. Correction: drop the match; no owner until a source names one. | https://en.wikipedia.org/wiki/Monoprix |
| 60 | Lactantia | 117 | Lactantia | lactantia | Lactalis | FR | lactalis |  | ok: Lactantia is a Parmalat Canada brand, owned by Lactalis. | https://en.wikipedia.org/wiki/Lactalis |
| 61 | Doritos | 114 | Doritos | doritos-2 | Frito-Lay | US | pepsico-2 |  | ok: Doritos is a Frito-Lay brand, owned by PepsiCo. | https://en.wikipedia.org/wiki/Doritos |
| 62 | Dempster's | 112 | Dempsters | dempsters | Dempsters | - | dempsters |  | no owner: Dempster's is a Canada Bread (Bimbo Canada) brand, owned by Grupo Bimbo. Correction: set the owner to Bimbo Canada (same company as the POM correction). | https://en.wikipedia.org/wiki/Dempster%27s |
| 63 | PC Organics | 112 | PC Organics | pc-organics | Loblaw Companies | CA | george-weston-limited |  | ok: Loblaw label. | https://en.wikipedia.org/wiki/Loblaw_Companies |
| 64 | Nature Valley | 110 | Nature Valley | nature-valley-2 | Nature Valley | US | general-mills-us |  | ok: Nature Valley, owned by General Mills. | https://en.wikipedia.org/wiki/Nature_Valley |
| 65 | Cracker Barrel | 108 | Cracker Barrel | cracker-barrel | Cracker Barrel | US | cracker-barrel |  | wrong owner: the match is the US restaurant chain. Cracker Barrel cheese in Canada is made by Lactalis (it bought Kraft's Canadian natural cheese business in 2021). Correction: drop the restaurant match; link to a cheese brand owned by Lactalis. | https://www.lactalis.ca/en/brands |
| 66 | PC Biologique | 108 | PC Organics | pc-organics | Loblaw Companies | CA | george-weston-limited |  | ok: French name of PC Organics (Loblaw). | https://en.wikipedia.org/wiki/Loblaw_Companies |
| 67 | Superstore | 108 | Real Canadian Superstore | real-canadian-superstore | Real Canadian Superstore | CA | george-weston-limited |  | ok: Real Canadian Superstore, a Loblaw banner. | https://en.wikipedia.org/wiki/Real_Canadian_Superstore |
| 68 | Natrel | 106 | Natrel | natrel | Agropur | CA | agropur |  | ok: Natrel is an Agropur brand. | https://en.wikipedia.org/wiki/Natrel |
| 69 | Coca-Cola | 104 | The Coca-Cola Company / Coca-Cola | the-coca-cola-company / coca-cola-2 | The Coca-Cola Company | US | the-coca-cola-company |  | ok: The Coca-Cola Company. | https://en.wikipedia.org/wiki/Coca-Cola |
| 70 | McCain | 103 | McCain | mccain | McCain Foods | CA | mccain-foods |  | ok: McCain Foods. | https://en.wikipedia.org/wiki/McCain_Foods |
| 71 | Thrifty Foods | 101 | Thrifty Foods | thrifty-foods | Thrifty Foods | CA | empire-company |  | ok: Thrifty Foods is a Sobeys banner (Empire) since 2007. | https://en.wikipedia.org/wiki/Thrifty_Foods |
| 72 | Häagen-Dazs | 100 | Häagen-Dazs | haagen-dazs-2 | Häagen-Dazs | US | haagen-dazs |  | wrong owner: the chain stops at Häagen-Dazs. General Mills owns the brand; in the US and Canada it is licensed to Froneri (Nestlé / PAI Partners), which makes it. Correction: add a parent edge to General Mills, and let P4.13 note the Froneri licence. | https://en.wikipedia.org/wiki/H%C3%A4agen-Dazs |
| 73 | Planters | 100 | Planters | planters | Planters | US | hormel |  | ok: Planters is Hormel's (bought from Kraft Heinz in 2021). In Canada it is made under licence by Johnvince Foods. | https://en.wikipedia.org/wiki/Planters |
| 74 | Nature's Path | 99 | Nature's Path | natures-path | Nature's Path | CA | natures-path |  | ok: Canadian, family-owned. | https://en.wikipedia.org/wiki/Nature%27s_Path |
| 75 | Only Goodness | 99 | Only Goodness | only-goodness | Pattison Food Group | CA | jim-pattison-group |  | ok: Save-On-Foods private label (Pattison Food Group). | https://en.wikipedia.org/wiki/Save-On-Foods |
| 76 | Pillsbury | 99 | Pillsbury Company | pillsbury-company | Pillsbury Company | US | general-mills-us |  | ok: General Mills (refrigerated dough); baking mixes are marketed by Hometown Food Company, so the owner can differ by product. | https://en.wikipedia.org/wiki/Pillsbury_Company |
| 77 | Gatorade | 98 | Gatorade | gatorade-2 | Gatorade | US | pepsico-2 |  | ok: PepsiCo. | https://en.wikipedia.org/wiki/Gatorade |
| 78 | Sunrype | 98 | Sun-Rype | sun-rype | Sun-Rype | CA | sun-rype |  | wrong owner: Sun-Rype was sold to Lassonde Industries (Quebec) in 2019. Correction: owner Lassonde Industries. | https://en.wikipedia.org/wiki/Sun-Rype |
| 79 | Dairyland | 97 | Dairyland | dairyland | Dairyland | NZ | dairyland | H-1 | wrong owner: Dairyland (Canada) is a Saputo brand since the 2001 Dairyworld purchase. Correction: brand `dairyland` owned by Saputo; the NZ match is wrong. | https://en.wikipedia.org/wiki/Dairyland_Canada |
| 80 | Betty Crocker | 96 | Betty Crocker | betty-crocker | General Mills | US | general-mills-us |  | ok: General Mills. | https://en.wikipedia.org/wiki/Betty_Crocker |
| 81 | Laura Secord | 91 | Laura Secord Chocolates | laura-secord-chocolates | Laura Secord Chocolates | CA | laura-secord-chocolates |  | wrong owner: Laura Secord is owned by Jean Leclerc of Quebec City through Nutriart (a former Biscuits Leclerc division). Correction: owner Nutriart / Leclerc family. | https://en.wikipedia.org/wiki/Laura_Secord_Chocolates |
| 82 | Summerhill Market | 91 | Summerhill Market | summerhill-market | Summerhill Market | CA | summerhill-market |  | ok: independent Toronto grocer; no parent. | https://www.summerhillmarket.com/ |
| 83 | Our Finest | 90 | Our Finest | our-finest | Walmart Canada | CA | walmart |  | ok: Walmart Canada's premium private label. | https://www.just-food.com/news/canada-wal-mart-launches-our-finest-private-label-line |
| 84 | Giant Value | 89 | Giant Value | giant-value | Giant Tiger | CA | giant-tiger |  | ok: Giant Tiger's private label. | https://canadiangrocer.com/rexall-and-giant-tiger-add-new-private-label-brands |
| 85 | Walmart | 87 | Walmart Canada / Walmart | walmart-canada / walmart | Walmart Canada / Walmart | CA / US | walmart |  | ok: Walmart Canada, owned by Walmart. | https://en.wikipedia.org/wiki/Walmart_Canada |
| 86 | Nespresso | 85 | Nespresso | nespresso | Nespresso | CH | nestle-ch |  | ok: Nestlé's coffee brand. | https://en.wikipedia.org/wiki/Nespresso |
| 87 | Cheetos | 83 | Cheetos | cheetos | Frito-Lay | US | pepsico-2 |  | ok: Frito-Lay, a PepsiCo company. | https://en.wikipedia.org/wiki/Cheetos |
| 88 | Kind | 83 | Dobry | dobry | - | - | - |  | wrong owner: the string KIND is the snack-bar company Kind LLC (Mars since 2020), not `dobry`. Correction: drop the Dobry match; link the string to a KIND brand owned by Mars. | https://en.wikipedia.org/wiki/Kind_(company) |
| 89 | Ruffles | 83 | Ruffles | ruffles | - | - | - |  | no owner: Ruffles is a Frito-Lay (PepsiCo) brand. Correction: owner Frito-Lay. | https://en.wikipedia.org/wiki/Ruffles |
| 90 | Founders & Farmers | 82 | Founders & Farmers | founders-and-farmers | Calgary Co-op | - | calgary-co-op |  | ok: Calgary Co-op private label. | https://en.wikipedia.org/wiki/Calgary_Co-op |
| 91 | M&M Food Market | 82 | M&M Food Market | m-and-m-food-market | M&M Food Market | CA | parkland-corporation |  | ok: M&M Food Market was bought by Parkland in 2022. | https://en.wikipedia.org/wiki/M%26M_Food_Market |
| 92 | Canada Dry | 81 | Canada Dry | canada-dry | Dr Pepper Snapple Group | US | dr-pepper-snapple-group |  | ok: Keurig Dr Pepper (the Dr Pepper Snapple parent edge is out of date: it merged into KDP in 2018). Correction: add a parent edge to Keurig Dr Pepper. | https://en.wikipedia.org/wiki/Canada_Dry |
| 93 | Pringles | 81 | Pringles | pringles | Kellanova | - | mars-incorporated |  | ok: Pringles belongs to Kellanova, bought by Mars in 2025. | https://en.wikipedia.org/wiki/Pringles |
| 94 | Oreo | 78 | Oreo | oreo | Mondelez International | US | mondelez-international |  | ok: Mondelez International. | https://en.wikipedia.org/wiki/Oreo |
| 95 | Butcher's Choice | 75 | Butcher's Choice | butchers-choice | Loblaw Companies | CA | george-weston-limited |  | ok: Loblaw label; a CFIA recall names Loblaw Companies Limited as the recalling firm. | https://recalls-rappels.canada.ca/en/alert-recall/butchers-choice-brand-medium-ground-beef-butcher-pack-recalled-due-pieces-plastic |
| 96 | Première Moisson | 75 | Première Moisson | premiere-moisson | Première Moisson | CA | metro |  | ok: Première Moisson is a Metro subsidiary. | https://en.wikipedia.org/wiki/Premi%C3%A8re_Moisson |
| 97 | Activia | 73 | Activia | activia-2 | Danone | ES | danone-es |  | ok: Danone. | https://en.wikipedia.org/wiki/Activia |
| 98 | Myprotein | 72 | Myprotein | myprotein | Myprotein | GB | thg |  | ok: Myprotein, owned by THG. | https://en.wikipedia.org/wiki/Myprotein |
| 99 | Vega | 72 | Vega | vega | - | - | - |  | wrong owner: Vega is a Canadian brand sold by Danone in 2021 and now owned by WM Partners (US). Correction: owner WM Partners. | https://en.wikipedia.org/wiki/Vega_(company) |
| 100 | Yoplait | 72 | Yoplait | yoplait | Yoplait | - | sodiaal |  | ok: Yoplait is fully owned by Sodiaal, and its Canadian arm was taken over by Sodiaal in 2025 (the US arm went to Lactalis). | https://en.wikipedia.org/wiki/Yoplait |
| 101 | Oikos | 71 | Oykos | oykos | - | - | - |  | wrong owner: Oikos is a Danone (Dannon) yogurt brand, not `oykos`. Correction: drop the Oykos match; link the string to an Oikos brand owned by Danone. | https://en.wikipedia.org/wiki/Danone |
| 102 | Daiya | 70 | Daiya | daiya | Daiya | - | otsuka-holdings |  | ok: Otsuka Holdings. | https://en.wikipedia.org/wiki/Daiya |
| 103 | Jack Link's | 69 | Jack Link's | jack-links | Jack Link's | US | jack-links |  | ok: privately held. | https://en.wikipedia.org/wiki/Jack_Link%27s |
| 104 | Mott's | 69 | Mott's | motts | Mott's | - | motts |  | wrong owner: the chain stops at Mott's. Mott's is a Keurig Dr Pepper unit. Correction: add a parent edge to Keurig Dr Pepper. | https://en.wikipedia.org/wiki/Mott%27s |
| 105 | Green Giant | 66 | Green Giant | green-giant | - | - | - |  | no owner: Green Giant was sold by General Mills to B&G Foods in 2015 and later to Seneca Foods in 2025. Correction: owner Seneca Foods; Canadian rights may differ, so P4.13 should check. | https://en.wikipedia.org/wiki/Green_Giant |
| 106 | IKEA | 66 | IKEA | ikea | IKEA | - | ikea |  | ok: Inter IKEA / IKEA. | https://en.wikipedia.org/wiki/IKEA |
| 107 | Kashi | 66 | Kashi | kashi | Kashi | US | kashi |  | wrong owner: the chain stops at Kashi. Kashi has belonged to WK Kellogg Co since 2023. Correction: add a parent edge to WK Kellogg Co (now Ferrero). | https://en.wikipedia.org/wiki/Kashi_(company) |
| 108 | Miss Vickie's | 66 | Miss Vickie's | miss-vickies | - | - | - |  | no owner: Miss Vickie's is made by Frito-Lay (PepsiCo). Correction: owner Frito-Lay. | https://en.wikipedia.org/wiki/Miss_Vickie%27s |
| 109 | Old El Paso | 66 | Old El Paso | old-el-paso | General Mills | US | general-mills-us |  | ok: General Mills. | https://en.wikipedia.org/wiki/Old_El_Paso |
| 110 | Olymel | 66 | Olymel | olymel | Olymel | - | olymel |  | wrong owner: the chain stops at Olymel. Its majority shareholder is Sollio Cooperative Group. Correction: add a parent edge to Sollio. | https://en.wikipedia.org/wiki/Olymel |
| 111 | Tropicana | 66 | Tropicana Products | tropicana-products | Tropicana Products | US | pepsico-2 |  | wrong owner: PepsiCo sold 61% of Tropicana to PAI Partners in 2021 and kept 39%. Correction: owner Tropicana Brands Group (PAI Partners; PepsiCo minority). | https://en.wikipedia.org/wiki/Tropicana_Products |
| 112 | Dr. Oetker | 65 | Dr. Oetker / Dr. Oetker | dr-oetker-2 / dr-oetker | Dr. Oetker | DE | dr-oetker |  | ok: Dr. Oetker (both brands share the owner). | https://en.wikipedia.org/wiki/Dr._Oetker |
| 113 | Ocean Spray | 65 | Ocean Spray | ocean-spray | Ocean Spray | US | ocean-spray |  | ok: grower cooperative. | https://en.wikipedia.org/wiki/Ocean_Spray |
| 114 | Tostitos | 65 | Tostitos | tostitos | PepsiCo | - | pepsico-2 |  | ok: Frito-Lay (PepsiCo). | https://en.wikipedia.org/wiki/Tostitos |
| 115 | Kinder | 64 | Kinder | kinder | Ferrero SpA | - | ferrero-spa |  | ok: Ferrero. | https://en.wikipedia.org/wiki/Kinder_Chocolate |
| 116 | Real Canadian Superstore | 63 | Real Canadian Superstore | real-canadian-superstore | Real Canadian Superstore | CA | george-weston-limited |  | ok: Loblaw banner. | https://en.wikipedia.org/wiki/Real_Canadian_Superstore |
| 117 | Minute Maid | 62 | Minute Maid | minute-maid-2 | Minute Maid | - | the-coca-cola-company |  | ok: Coca-Cola. | https://en.wikipedia.org/wiki/Minute_Maid |
| 118 | Welch's | 62 | Welch's | welchs | Welch's | US | welchs |  | wrong owner: the chain stops at Welch's. It has been owned by the National Grape Cooperative Association since 1956. Correction: add a parent edge to National Grape Cooperative. | https://en.wikipedia.org/wiki/Welch%27s |
| 119 | Ace Bakery | 61 | Ace Bakery | ace-bakery | Ace Bakery | JP | ace-bakery | H-1 | wrong owner: ACE Bakery is Toronto-based; Weston bought it in 2011 and sold the bakery business to FGF Brands in 2022 (mark held by FGF Brands). Correction: owner FGF Brands; the Japan-country match is wrong. | https://newswire.ca/news-releases/george-weston-limited-announces-the-purchase-of-ace-bakery-546099962.html |
| 120 | Food Basics | 61 | Food Basics | food-basics | Food Basics | CA | metro |  | ok: Metro discount banner. | https://en.wikipedia.org/wiki/Food_Basics |
| 121 | Taylor Farms | 61 | Taylor Farms | taylor-farms | Taylor Farms | US | taylor-farms |  | ok: privately held US producer. | https://en.wikipedia.org/wiki/Taylor_Farms |
| 122 | Ziggy's | 61 | Alhambra Bar | alhambra-bar | Alhambra Bar | AU | alhambra-bar | H-1 | wrong owner: Alhambra Bar (AU) is wrong: Ziggy's is a Canadian deli-meat line sold at Loblaw banners (Real Canadian Superstore, Loblaws). I found no page naming its owner. Correction: remove the link; no owner until a source is found. | https://www.realcanadiansuperstore.ca/en/cooked-ham-slices/p/21589295_EA |
| 123 | Breyers | 60 | Breyers | breyers | Unilever | - | unilever-2 |  | wrong owner: Unilever folded Breyers into the Magnum Ice Cream Company in 2025. Correction: owner The Magnum Ice Cream Company. | https://en.wikipedia.org/wiki/Breyers |
| 124 | Super C | 59 | Super C | super-c | Super C | CA | metro |  | ok: Metro banner. | https://en.wikipedia.org/wiki/Super_C |
| 125 | Gerber | 58 | Gerber Products Company | gerber-products-company | Gerber Products Company | US | nestle-ch |  | ok: Nestlé. | https://en.wikipedia.org/wiki/Gerber_Products_Company |
| 126 | Pepsi | 57 | PepsiCo / Pepsi | pepsico / pepsi-2 | PepsiCo | - | pepsico-2 |  | ok: PepsiCo. | https://en.wikipedia.org/wiki/Pepsi |
| 127 | PVL | 56 | PVL | pvl | PVL | CZ | pvl | H-1 | wrong owner: PVL is Pure Vita Labs, a Canadian (BC) sports-nutrition maker, not a Czech company. Correction: owner Pure Vita Labs (country CA); some sources say Fit Foods Inc, so use the maker's own name unless a filing says otherwise. | https://ca.pvl.com/ |
| 128 | Blue Menu | 55 | PC Blue Menu | pc-blue-menu | Loblaw Companies | CA | george-weston-limited |  | ok: Loblaw's PC Blue Menu. | https://en.wikipedia.org/wiki/President%27s_Choice |
| 129 | Nongshim | 55 | Nong Shim Ltd. | nong-shim-ltd | Nong Shim Ltd. | KR | nongshim-holdings |  | ok: Nongshim. | https://en.wikipedia.org/wiki/Nongshim |
| 130 | Philadelphia | 55 | Philadelphia Cream Cheese | philadelphia-cream-cheese | Kraft Heinz | - | kraft-heinz-2 |  | split: Kraft Heinz owns Philadelphia in the US; Mondelez owns it elsewhere. Canada is unconfirmed, so P4.13 should check the product's country. | https://en.wikipedia.org/wiki/Philadelphia_Cream_Cheese |
| 131 | Tetley | 55 | Tetley | tetley | Tetley | GB | tata-consumer-products |  | ok: Tata Consumer Products (Tetley is a Tata subsidiary). | https://en.wikipedia.org/wiki/Tetley |
| 132 | Becel | 54 | Becel | becel | Flora Food Group | - | kohlberg-kravis-roberts |  | ok: Flora Food Group (formerly Upfield, KKR) makes Becel. | https://en.wikipedia.org/wiki/Becel |
| 133 | Ben & Jerry's | 54 | Ben & Jerry's | ben-and-jerrys-2 | Ben & Jerry's | US | the-magnum-ice-cream-company |  | ok: Ben & Jerry's is in the Magnum Ice Cream Company (split from Unilever in 2025). | https://en.wikipedia.org/wiki/Ben_%26_Jerry%27s |
| 134 | M&M's | 53 | M&M's | m-and-ms-2 | Mars, Incorporated | US | mars-incorporated |  | ok: Mars. | https://en.wikipedia.org/wiki/M%26M%27s |
| 135 | Mars | 53 | Mars / Mars, Incorporated | mars / mars-incorporated | Mars, Incorporated | US | mars-incorporated |  | ok: Mars. | https://en.wikipedia.org/wiki/Mars,_Incorporated |
| 136 | Ben's Original | 51 | Ben's Original | bens-original | Mars, Incorporated | US | mars-incorporated |  | ok: Mars (Uncle Ben's renamed Ben's Original). | https://en.wikipedia.org/wiki/Uncle_Ben%27s |
| 137 | Circle K | 51 | Circle K | circle-k | Circle K | - | alimentation-couche-tard |  | ok: Alimentation Couche-Tard. | https://en.wikipedia.org/wiki/Circle_K |
| 138 | Barilla | 50 | Barilla Group | barilla-group | Barilla Group | IT | barilla-group |  | ok: Barilla Group, family-owned. | https://en.wikipedia.org/wiki/Barilla_Group |
| 139 | Classico | 47 | Classico | classico | - | - | - |  | no owner: Classico is a Heinz pasta-sauce brand; Kraft Heinz is the owner. Correction: link to Kraft Heinz (`kraft-heinz-2`). | https://en.wikipedia.org/wiki/Classico |
| 140 | Allmax | 46 | Allmax International Corp. | allmax-international-corp | Allmax International Corp. | TW | allmax-international-corp | H-1 | wrong owner: Allmax Nutrition Inc. is Canadian-owned (est. 1998, North York, Ontario), not Taiwanese. Correction: company country CA. | https://ca.allmaxnutrition.com/pages/about-us |
| 141 | Fresh Market | 45 | The Fresh Market | the-fresh-market | The Fresh Market | US | the-fresh-market |  | wrong owner: The Fresh Market is a US supermarket chain with no Canadian stores, but these products (cake, shrimp skewers) are Canadian. No source names the real owner. Correction: no owner. | https://en.wikipedia.org/wiki/The_Fresh_Market |
| 142 | PC Blue Menu | 45 | PC Blue Menu | pc-blue-menu | Loblaw Companies | CA | george-weston-limited |  | ok: Loblaw's PC Blue Menu. | https://en.wikipedia.org/wiki/President%27s_Choice |
| 143 | Smirnoff | 45 | Smirnoff | smirnoff | Smirnoff | RU | diageo |  | ok: top parent Diageo is right. The owner node is labelled RU (the brand's origin); harmless, P4.13 uses the top parent. | https://en.wikipedia.org/wiki/Smirnoff |
| 144 | Haribo | 44 | Haribo | haribo | Haribo | DE | haribo |  | ok: Haribo, family-owned. | https://en.wikipedia.org/wiki/Haribo |
| 145 | Summerhill | 44 | Summerhill Market | summerhill-market | Summerhill Market | CA | summerhill-market |  | ok: Summerhill Market (Toronto grocer, independent). | https://www.summerhillmarket.com/ |
| 146 | Pepperidge Farm | 43 | Pepperidge Farm | pepperidge-farm | Pepperidge Farm | - | campbells |  | ok: Campbell's owns Pepperidge Farm. | https://en.wikipedia.org/wiki/Pepperidge_Farm |
| 147 | POM | 43 | POM | pom | POM | CZ | pom | H-1 | wrong owner: POM (Quebec bread) came with Multi-Marques, bought by Canada Bread in 2001; Canada Bread has belonged to Grupo Bimbo (Mexico) since 2014. Correction: owner Canada Bread (Bimbo Canada), parent Grupo Bimbo; the Czech match is wrong. | https://en.wikipedia.org/wiki/Canada_Bread |
| 148 | Gardein | 42 | Gardein | gardein | Gardein | - | gardein |  | wrong owner: Gardein is owned by Conagra Brands; the chain stops at Gardein. Correction: link to Conagra. | https://en.wikipedia.org/wiki/Gardein |
| 149 | Healthy Choice | 42 | Healthy Choice | healthy-choice | - | - | - |  | no owner: Healthy Choice is a Conagra brand (also in Canada). Correction: link to Conagra. | https://en.wikipedia.org/wiki/Healthy_Choice |
| 150 | Zevia | 42 | Zevia | zevia | Zevia | US | zevia |  | ok: Zevia PBC, independent. | https://en.wikipedia.org/wiki/Zevia |
| 151 | Jell-O | 41 | Jell-O | jell-o | Kraft Heinz | - | kraft-heinz-2 |  | ok: Kraft Heinz. | https://en.wikipedia.org/wiki/Jell-O |
| 152 | Lipton | 41 | Lipton | lipton-2 | Lipton | GB | lipton |  | split: Lipton tea is Lipton Teas and Infusions (ekaterra, CVC); ready-to-drink is PepsiCo; soups are Unilever. The chain stops at Lipton. Rule: no owner until P4.13 sets it by category. | https://en.wikipedia.org/wiki/Lipton |
| 153 | Fairlife | 40 | Fairlife | fairlife | Fairlife | - | the-coca-cola-company |  | ok: Coca-Cola owns fairlife. | https://en.wikipedia.org/wiki/Fairlife |
| 154 | Bonne Maman | 39 | Bonne Maman | bonne-maman | - | - | - |  | no owner: Bonne Maman is owned by Andros (France). Correction: add Andros as owner. | https://en.wikipedia.org/wiki/Bonne_Maman |
| 155 | Kikkoman | 39 | Kikkoman | kikkoman | Kikkoman | JP | kikkoman |  | ok: Kikkoman Corporation. | https://en.wikipedia.org/wiki/Kikkoman |
| 156 | Barebells | 38 | Barebells | barebells | Vitamin Well Group | - | vitamin-well-group |  | ok: Vitamin Well Group. | https://www.barebells.com/about-us |
| 157 | Ferrero | 38 | Ferrero SpA | ferrero-spa | Ferrero SpA | - | ferrero-spa |  | ok: Ferrero. | https://en.wikipedia.org/wiki/Ferrero_SpA |
| 158 | Hostess | 38 | Hostess | hostess | Hostess | US | the-j-m-smucker-company |  | split: snack cakes (mini donuts) are Hostess Brands, now Smucker; Hostess chips in Canada (Hickory Sticks) are PepsiCo / Frito-Lay Canada. Rule: no owner until P4.13 sets it by category. | https://en.wikipedia.org/wiki/Hostess_Potato_Chips |
| 159 | KitKat | 38 | Kit Kat | kit-kat | Nestlé | CH | nestle-ch |  | ok: Nestlé outside the US (Hershey only in the US). | https://en.wikipedia.org/wiki/Kit_Kat |
| 160 | Quaker Oats | 38 | Quaker Oats Company / Quaker Oats | quaker-oats-company / quaker-oats | Quaker Oats Company | US | pepsico-2 |  | ok: PepsiCo. | https://en.wikipedia.org/wiki/Quaker_Oats_Company |
| 161 | De Cecco | 37 | De Cecco | de-cecco | De Cecco | IT | de-cecco |  | ok: De Cecco, family-owned. | https://en.wikipedia.org/wiki/De_Cecco |
| 162 | Vachon | 37 | Vachon Inc. | vachon-inc | Vachon Inc. | CA | grupo-bimbo |  | ok: Vachon Bakery, owned by Grupo Bimbo through Canada Bread. | https://en.wikipedia.org/wiki/Vachon_Bakery |
| 163 | Maynards | 36 | Maynards | maynards | Maynards | - | maynards |  | wrong owner: Maynards in Canada is Mondelez's (Cadbury line); the chain stops at Maynards. Correction: link to Mondelez International. | https://en.wikipedia.org/wiki/Maynards |
| 164 | Mondelez | 36 | Mondelez International | mondelez-international | Mondelez International | US | mondelez-international |  | ok: Mondelez International. | https://en.wikipedia.org/wiki/Mondelez_International |
| 165 | Yves Veggie Cuisine | 36 | Yves Veggie Cuisine | yves-veggie-cuisine | Hain Celestial Group | US | hain-celestial-group |  | ok: Hain Celestial. | https://en.wikipedia.org/wiki/Yves_Veggie_Cuisine |
| 166 | 7-Eleven | 35 | 7-Eleven / 7-Eleven, Inc. | 7-eleven / 7-eleven-inc | 7-Eleven / 7-Eleven, Inc. | - / US | 7-eleven / seven-and-i-holdings-co |  | ok: top parent Seven & i is right, but the string has two brands (`7-eleven`, `7-eleven-inc`). Correction: merge them. | https://en.wikipedia.org/wiki/7-Eleven |
| 167 | Lindt & Sprüngli | 35 | Lindt & Sprüngli | lindt-and-sprungli | Lindt & Sprüngli | CH | lindt-and-sprungli |  | ok: Lindt & Sprüngli. | https://en.wikipedia.org/wiki/Lindt_%26_Spr%C3%BCngli |
| 168 | Trident | 35 | Trident | trident | Mondelez International | US | mondelez-international |  | ok: Mondelez. | https://en.wikipedia.org/wiki/Trident_(gum) |
| 169 | Zehrs | 35 | Zehrs Markets | zehrs-markets | Zehrs Markets | CA | george-weston-limited |  | ok: Loblaw. | https://en.wikipedia.org/wiki/Zehrs_Markets |
| 170 | Amy's | 34 | Amy's Kitchen | amys-kitchen | Amy's Kitchen | US | amys-kitchen |  | ok: Amy's Kitchen, family-owned. | https://en.wikipedia.org/wiki/Amy%27s_Kitchen |
| 171 | Cheerios | 34 | Cheerios | cheerios-2 | General Mills | US | general-mills-us |  | ok: General Mills makes Cheerios in the US and Canada. | https://en.wikipedia.org/wiki/Cheerios |
| 172 | Powerade | 34 | Powerade | powerade | - | - | - |  | no owner: Powerade is made by The Coca-Cola Company. Correction: link to Coca-Cola. | https://en.wikipedia.org/wiki/Powerade |
| 173 | Thriftys | 34 | Thrifty’s / Thrifty Foods | thriftys / thrifty-foods | Thrifty’s / Thrifty Foods | CA | ym-inc / empire-company |  | wrong owner: `thrifty-foods` is right (Sobeys, Empire); the `thriftys` brand points at `ym-inc`, which is wrong. Correction: drop the `ym-inc` edge and merge `thriftys` into `thrifty-foods`. | https://en.wikipedia.org/wiki/Thrifty_Foods |
| 174 | Haldiram's | 33 | Haldiram's | haldirams | Haldiram's | IN | haldirams |  | ok: Haldiram's, family-owned. | https://en.wikipedia.org/wiki/Haldiram%27s |
| 175 | Lundberg Family Farms | 33 | Lundberg Family Farms | lundberg-family-farms | Lundberg Family Farms | US | lundberg-family-farms |  | ok: Lundberg Family Farms. | https://en.wikipedia.org/wiki/Lundberg_Family_Farms |
| 176 | No Frills | 33 | No Frills | no-frills | No Frills | CA | george-weston-limited |  | ok: Loblaw. | https://en.wikipedia.org/wiki/No_Frills |
| 177 | David's Tea | 32 | DavidsTea | davidstea | DavidsTea | CA | davidstea |  | ok: DavidsTea. | https://en.wikipedia.org/wiki/DAVIDsTEA |
| 178 | Frito Lay | 32 | Frito-Lay | frito-lay | Frito-Lay | US | pepsico-2 |  | ok: PepsiCo. | https://en.wikipedia.org/wiki/Frito-Lay |
| 179 | Jelly Belly | 32 | Jelly Belly | jelly-belly | Jelly Belly | US | jelly-belly |  | ok: Jelly Belly Candy Company, family-owned. | https://en.wikipedia.org/wiki/Jelly_Belly |
| 180 | Nestea | 32 | Nestea | nestea | Nestlé | CH | nestle-ch |  | ok: Nestlé owns the brand; in Canada Keurig Dr Pepper distributes it. | https://en.wikipedia.org/wiki/Nestea |
| 181 | Picard's | 32 | Picards | picards | Picards | CZ | picards |  | wrong owner: the products are Picard's Peanuts (Ontario chip nuts), not Picard Surgelés and not a Czech firm. Correction: owner Picard Peanuts Ltd, country CA (the family firm split in 2012, so the name is ambiguous). | https://en.everybodywiki.com/Picard%27s_Peanuts |
| 182 | Sensations | 32 | Panache | panache | Sobeys | CA | empire-company |  | ok: Sensations was Sobeys' premium Compliments tier, now Panache; the Sobeys owner is right. | https://corporate.sobeys.com/our-brands |
| 183 | Adonis | 31 | Adonis (ship, 2004) | adonis-ship-2004 | Adonis (ship, 2004) | - | adonis-ship-2004 |  | wrong owner: the match is a 2004 ship. Adonis is the Quebec and Ontario grocer Marché Adonis, owned by Metro Inc. Correction: drop the ship brand; Adonis owned by Metro. | https://en.wikipedia.org/wiki/March%C3%A9_Adonis |
| 184 | Godiva | 31 | Godiva Chocolatier | godiva-chocolatier | Godiva Chocolatier | - | godiva-chocolatier |  | no owner: Godiva Chocolatier is owned by Yıldız Holding (Turkey) outside Asia. Correction: add Yıldız Holding. | https://en.wikipedia.org/wiki/Godiva_Chocolatier |
| 185 | Mikes | 31 | Mikes | mikes | Mikes | CA | mty-food-group |  | ok: Mikes is a Quebec restaurant chain of MTY Food Group. | https://en.wikipedia.org/wiki/Mikes_(restaurant) |
| 186 | Monster Energy | 31 | Monster Energy | monster-energy | - | - | - |  | no owner: Monster Energy is Monster Beverage Corporation (Coca-Cola holds about 19%). Correction: link to Monster Beverage. | https://en.wikipedia.org/wiki/Monster_Beverage |
| 187 | Nosh & Co | 31 | Nosh | nosh | Nosh | - | nosh |  | wrong owner: `Nosh & Co` is a Canadian candy and snack label sold on Well.ca; the matched `nosh` brand is unrelated and no page names the maker. Correction: no owner. | https://well.ca/brand/nosh-co.html |
| 188 | La Molisana | 30 | La Molisana | la-molisana | La Molisana | IT | la-molisana |  | ok: La Molisana, family-owned. | https://en.wikipedia.org/wiki/La_Molisana |
| 189 | Monster | 30 | Monster Energy | monster-energy | - | - | - |  | no owner: same brand as row 186. Correction: link to Monster Beverage. | https://en.wikipedia.org/wiki/Monster_Beverage |
| 190 | Clif Bar | 29 | Clif Bar | clif-bar | Clif Bar | US | clif-bar |  | wrong owner: Mondelez bought Clif Bar in 2022; the chain stops at Clif Bar. Correction: link to Mondelez International. | https://en.wikipedia.org/wiki/Clif_Bar_%26_Company |
| 191 | Rockstar | 29 | Rockstar | rockstar | - | - | - |  | no owner: Rockstar Energy is a PepsiCo drink (bought 2020). Correction: link to PepsiCo. | https://en.wikipedia.org/wiki/Rockstar_Energy |
| 192 | Arla | 28 | Arla / Arla Foods | arla / arla-foods | Arla Foods | - | arla-foods |  | ok: Arla Foods is a farmer-owned cooperative; no parent. | https://en.wikipedia.org/wiki/Arla_Foods |
| 193 | Fanta | 28 | Fanta | fanta-2 | The Coca-Cola Company | US | the-coca-cola-company |  | ok: Coca-Cola's brand. | https://en.wikipedia.org/wiki/Fanta |
| 194 | Gay Lea | 28 | Gay Lea | gay-lea | Gay Lea | CA | gay-lea |  | ok: Gay Lea Foods is an Ontario farmer cooperative; no parent. | https://en.wikipedia.org/wiki/Gay_Lea |
| 195 | Ghirardelli | 28 | Ghirardelli Chocolate Company | ghirardelli-chocolate-company | Ghirardelli Chocolate Company | US | lindt-and-sprungli |  | ok: Lindt & Sprüngli has owned Ghirardelli since 1998. | https://en.wikipedia.org/wiki/Ghirardelli_Chocolate_Company |
| 196 | Que Pasa | 28 | Que Pasa | que-pasa | Que Pasa | GB | que-pasa | H-1 | wrong owner: Que Pasa is part of Nature's Path Foods (Delta, BC), not a British company. Correction: owner Nature's Path Foods. | https://naturespath.com/en-ca/que-pasa |
| 197 | Ritter Sport | 28 | Ritter Sport | ritter-sport | - | - | - |  | no owner: Ritter Sport is made by Alfred Ritter GmbH & Co. KG (Germany, family-owned). Correction: new company, country DE, no parent. | https://en.wikipedia.org/wiki/Ritter_Sport |
| 198 | Sabra | 28 | Sabra | sabra | Sabra | - | sabra |  | wrong owner: the chain stops at Sabra. PepsiCo took full ownership in 2024 after buying Strauss Group's 50% (announced Nov 2024; the search did not confirm closing). Correction: add a parent edge to PepsiCo. | https://www.pepsico.com/newsroom/press-releases/2024/PepsiCo-to-acquire-full-ownership-of-Sabra-and-Obela |
| 199 | Sanpellegrino | 28 | San Pellegrino | san-pellegrino | Sanpellegrino S.p.A. | IT | nestle-ch |  | ok: Sanpellegrino S.p.A. is a Nestlé Waters company. | https://en.wikipedia.org/wiki/San_Pellegrino |
| 200 | Verka | 28 | Verka | verka | Verka | - | verka |  | wrong owner: Verka is the brand of the Punjab State Cooperative Milk Producers' Federation (Milkfed), India; the chain stops at Verka. Correction: owner Milkfed (country IN). | https://en.wikipedia.org/wiki/Verka |
| 201 | Hunt's | 27 | Hunt's | hunts | Hunt's | US | conagra-brands-inc |  | ok: Hunt's is a Conagra brand. | https://en.wikipedia.org/wiki/Hunt%27s |
| 202 | International Delight | 27 | International Delight | international-delight | Danone | ES | danone-es |  | ok: Danone owns International Delight (via WhiteWave, 2017). Company record `danone-es` says Spain; Danone S.A. is French. A company data fix, not a brand fix. | https://en.wikipedia.org/wiki/International_Delight |
| 203 | LOOP Mission | 27 | LOOP Mission | loop-mission | - | - | - |  | no owner: LOOP Mission is a Quebec upcycled-food company (Boisbriand) run by its co-founders; no parent. Correction: none needed beyond a company row, country CA. | https://canadiangrocer.com/montreals-loop-mission-end-food-waste-canada |
| 204 | Nescafé | 27 | Nescafé | nescafe-2 | Nestlé | CH | nestle-ch |  | ok: Nestlé's brand. | https://en.wikipedia.org/wiki/Nescaf%C3%A9 |
| 205 | Schär | 27 | Schär | schar | Dr. Schär | IT | dr-schar |  | ok: Dr. Schär is a family company (Italy). | https://www.schaer.com/en-ca |
| 206 | Sealtest | 27 | Agropur | agropur | Agropur | CA | agropur |  | ok: Sealtest is a licensed dairy name; in Canada the Agropur match fits (Agropur holds the Canadian licence). Rests on short Wikipedia text. | https://en.wikipedia.org/wiki/Sealtest |
| 207 | Skittles | 27 | Skittles | skittles-2 | - | - | - |  | no owner: Skittles is a Mars brand (Wrigley). Correction: link to Mars, Incorporated. | https://en.wikipedia.org/wiki/Skittles_(confectionery) |
| 208 | Tic Tac | 27 | Tic Tac | tic-tac | Ferrero SpA | - | ferrero-spa |  | ok: Ferrero's brand. | https://en.wikipedia.org/wiki/Tic_Tac |
| 209 | Burnbrae Farms | 26 | Burnbrae Farms | burnbrae-farms | Burnbrae Farms | CA | burnbrae-farms |  | ok: Burnbrae Farms is a Canadian family company. | https://en.wikipedia.org/wiki/Burnbrae_Farms |
| 210 | Ferrero Rocher | 26 | Ferrero Rocher | ferrero-rocher | - | - | - |  | no owner: Ferrero Rocher is Ferrero's. Correction: link to Ferrero SpA. | https://en.wikipedia.org/wiki/Ferrero_Rocher |
| 211 | Kettle Brand | 26 | Kettle Foods | kettle-foods | Kettle Foods | US | diamond-foods |  | wrong owner: the chain stops at Diamond Foods. Kettle Brand passed to Snyder's-Lance (2016) and then Campbell's (2018). Correction: owner The Campbell's Company (check the current legal name). | https://en.wikipedia.org/wiki/Kettle_Foods |
| 212 | Maille | 26 | Maille | maille | Unilever | - | unilever-2 |  | ok: Maille is a Unilever brand (Amora Maille). Unilever's brand page names it for France, UK, Ireland, Greece; the Canadian owner is unconfirmed. | https://www.unilever.co.uk/brands/foods/maille/ |
| 213 | Simply Organic | 26 | Simply Organic | simply-organic | Frontier Natural Products Co-op | US | frontier-natural-products-co-op |  | ok: Simply Organic is a Frontier Co-op brand. | https://en.wikipedia.org/wiki/Frontier_Co-op |
| 214 | Twizzlers | 26 | Twizzlers | twizzlers | Twizzlers | - | the-hershey-company |  | ok: Twizzlers are made by Y&S Candies, a Hershey division. | https://en.wikipedia.org/wiki/Twizzlers |
| 215 | Built | 25 | Built | built | Built | US | built |  | wrong owner: Built Bar is Built Brands, American Fork, Utah, private; Hershey announced a $2.8B purchase on 2026-12-03, closing in Q1 2027. Correction: leave as is until the deal closes, then add Hershey as parent. | https://www.fooddive.com/news/hershey-buy-protein-bar-maker-built-for-28b-snacking/876247/ |
| 216 | Choices Market | 25 | Choices Market | choices-market | Choices Market | CA | choices-market |  | ok: Choices Markets is an independent BC grocer. | https://en.wikipedia.org/wiki/Choices_Markets |
| 217 | Slimfast | 25 | Slim Fast | slim-fast | Slim Fast | US | glanbia |  | wrong owner: SlimFast went Unilever, Kainos (2014), Glanbia (2018). Wikipedia now lists Heartland Food Products Group as owner (2025 sale; one search result, unconfirmed). Correction: owner Heartland Food Products Group. | https://en.wikipedia.org/wiki/SlimFast |
| 218 | Smartfood | 25 | Smartfood | smartfood | PepsiCo | - | pepsico-2 |  | ok: Frito-Lay (PepsiCo) bought Smartfood in 1989. | https://en.wikipedia.org/wiki/Smartfood |
| 219 | T&T Bakery | 25 | T&T Supermarket | t-and-t-supermarket | T&T Supermarket | CA | george-weston-limited |  | ok: T&T Supermarket is owned by Loblaw (since 2009). | https://en.wikipedia.org/wiki/T%26T_Supermarket |
| 220 | Takis | 25 | Takis | takis | - | - | - |  | no owner: Takis is made by Barcel, a Grupo Bimbo subsidiary. Correction: link to Barcel, parent Grupo Bimbo. | https://en.wikipedia.org/wiki/Takis |
| 221 | Bertolli | 24 | Bertolli | bertolli | Mizkan | JP | mizkan-holdings |  | split: Bertolli sauces in North America are Mizkan (2014 deal); olive oil is Deoleo (Spain). Rule: owner by product category in P4.13; the current Mizkan link is right for sauces only. | https://en.wikipedia.org/wiki/Bertolli |
| 222 | Cavendish Farms | 24 | Cavendish Farms | cavendish-farms | Cavendish Farms | - | cavendish-farms |  | wrong owner: the chain stops at Cavendish Farms. It is a J.D. Irving, Limited company. Correction: add a parent edge to J.D. Irving. | https://en.wikipedia.org/wiki/Cavendish_Farms |
| 223 | Haiku | 24 | Haiku | haiku | - | - | - |  | no owner: Haiku is an Asian-foods line sold at Well.ca; no source names its maker. Correction: no owner until a source is found. | https://well.ca/brand/haiku.html |
| 224 | Life Smart / Mieux-Être | 24 | Life Smart | life-smart | Metro | CA | metro |  | ok: Life Smart (Mieux-Être) is Metro's private label. Same brand as row 44; merge the string variants. | https://en.wikipedia.org/wiki/Metro_Inc. |
| 225 | Nutella | 24 | Nutella | nutella | Ferrero SpA | - | ferrero-spa |  | ok: Ferrero's brand. | https://en.wikipedia.org/wiki/Nutella |
| 226 | PopCorners | 24 | PopCorners | popcorners | Frito-Lay | US | pepsico-2 |  | ok: PepsiCo bought BFY Brands (PopCorners) in 2019 and folded it into Frito-Lay. | https://www.foodnavigator.com/Article/2019/12/02/PepsiCo-acquires-BFY-Brands-the-maker-of-PopCorners-snacks-for-undisclosed-sum/ |
| 227 | Save On | 24 | Save On / Save-On-Foods | save-on / save-on-foods | Save On / Save-On-Foods | JP / - | save-on / jim-pattison-group |  | wrong owner: `save-on` (Japan) is a different firm. In Canada this is Save-On-Foods, owned by the Jim Pattison Group. Correction: drop the `save-on` match and keep `save-on-foods`. | https://en.wikipedia.org/wiki/Save-On-Foods |
| 228 | Uncle Ben's | 24 | Ben's Original | bens-original | Mars, Incorporated | US | mars-incorporated |  | ok: Uncle Ben's was renamed Ben's Original in 2020; Mars owns it. | https://en.wikipedia.org/wiki/Uncle_Ben%27s |
| 229 | Fortinos | 23 | Fortinos | fortinos | Fortinos | CA | george-weston-limited |  | ok: Fortinos is a Loblaw banner. | https://en.wikipedia.org/wiki/Fortinos |
| 230 | Fresh Express | 23 | Fresh Express Incorporated | fresh-express-incorporated | Fresh Express Incorporated | - | chiquita-brands-international |  | ok: Fresh Express is a Chiquita subsidiary. | https://en.wikipedia.org/wiki/Fresh_Express |
| 231 | Great Value • Walmart | 23 | Great Value | great-value | Walmart | US | walmart |  | ok: same brand as row 3 (Great Value, Walmart); merge the string variants. | https://en.wikipedia.org/wiki/Great_Value |
| 232 | Lee Kum Kee | 23 | Lee Kum Kee | lee-kum-kee | Lee Kum Kee | HK | lee-kum-kee |  | ok: Lee Kum Kee is a family company (Hong Kong). | https://en.wikipedia.org/wiki/Lee_Kum_Kee |
| 233 | Skinny Pop | 23 | SkinnyPop | skinnypop | The Hershey Company | US | the-hershey-company |  | ok: Hershey bought SkinnyPop (Amplify Snack Brands) in 2018. | https://en.wikipedia.org/wiki/SkinnyPop |
| 234 | Special K | 23 | Special K | special-k | Kellanova | - | mars-incorporated |  | split: Special K cereal in Canada is WK Kellogg Co; Special K bars and crackers are Kellanova. Rule: owner by product category in P4.13 (same rule as row 19). Until then no owner. | https://en.wikipedia.org/wiki/Special_K |
| 235 | Wonderful | 23 | Wonderful systems | wonderful-systems | Wonderful systems | IL | wonderful-systems | H-1 | wrong owner: Wonderful is the Wonderful Company (Stewart and Lynda Resnick, US), not an Israeli `Wonderful systems`. Correction: owner The Wonderful Company. | https://www.wonderful.com/who-we-are/ |
| 236 | Agropur | 22 | Agropur | agropur | Agropur | CA | agropur |  | ok: Agropur is a Quebec cooperative; no parent. | https://en.wikipedia.org/wiki/Agropur |
| 237 | Alter Eco | 22 | Alter Eco | alter-eco | Alter Eco | FR | alter-eco |  | wrong owner: Alter Eco Foods (organic chocolate) is owned by Trek One Capital since 2023, US-based (Houston); the FR country is wrong. Correction: owner Trek One Capital. | https://en.wikipedia.org/wiki/Alter_Eco |
| 238 | Chocolats Favoris | 22 | Chocolats Favoris | chocolats-favoris | Chocolats Favoris | CA | chocolats-favoris |  | ok: Chocolats Favoris is a Quebec company. | https://www.chocolatsfavoris.com |
| 239 | Dr Pepper | 22 | Dr Pepper | dr-pepper | - | - | - |  | no owner: Dr Pepper is made by Keurig Dr Pepper. Correction: link to Keurig Dr Pepper. | https://en.wikipedia.org/wiki/Dr_Pepper |
| 240 | Folgers | 22 | Folgers | folgers | Folgers | US | the-j-m-smucker-company |  | ok: Folgers is a Smucker brand. | https://en.wikipedia.org/wiki/Folgers |
| 241 | IGA extra | 22 | IGA | iga | IGA | US | iga |  | wrong owner: same as row 32. The match is the US `iga` (IGA, Inc.); in Canada IGA is Sobeys'. Correction: link to the Canadian IGA brand owned by Sobeys. | https://en.wikipedia.org/wiki/IGA_(supermarkets) |
| 242 | Kellogs | 22 | Kellanova | kellanova | Kellanova | - | mars-incorporated |  | split: misspelling of Kellogg's (row 19). Cereal is WK Kellogg Co in Canada, snacks Kellanova. Rule: owner by product category in P4.13. | https://en.wikipedia.org/wiki/Kellanova |
| 243 | MiO | 22 | MiO | mio | - | - | - |  | no owner: MiO is a Kraft Heinz brand. Correction: link to Kraft Heinz (`kraft-heinz-2`). | https://en.wikipedia.org/wiki/MiO |
| 244 | Nakd | 22 | nākd | nakd | - | - | - |  | no owner: nākd is made by Natural Balance Foods, majority-owned by Lotus Bakeries (97.9%). Correction: owner Natural Balance Foods, parent Lotus Bakeries. | https://www.thegrocer.co.uk/mergers-and-acquisitions/lotus-bakeries-extends-ownership-of-natural-balance-foods-to-98/605282.article |
| 245 | Splenda | 22 | Splenda | splenda | Tate & Lyle | GB | tate-and-lyle |  | wrong owner: Splenda is owned by Heartland Food Products Group (bought from J&J in 2015); Tate & Lyle only supplies the sucralose. Correction: owner Heartland Food Products Group. | https://www.fooddive.com/news/heartland-to-acquire-splenda-from-jj-subsidiary/404617 |
| 246 | Sun Chips | 22 | Sun Chips | sun-chips | PepsiCo | - | pepsico-2 |  | ok: Frito-Lay (PepsiCo) brand. | https://en.wikipedia.org/wiki/Sun_Chips |
| 247 | Twigz | 22 | Twigz Labs | twigz-labs | Twigz Labs | US | twigz-labs |  | wrong owner: Twigz is a Canadian family-run craft pretzel brand made in Alberta; `twigz-labs` (US) is not shown to be the same firm and no source names the owner. Correction: drop the match; no owner. | https://madeinca.ca/?p=64337 |
| 248 | Carnation | 21 | Carnation | carnation | Carnation | US | nestle-ch |  | ok: Carnation is a Nestlé brand (US evaporated milk may differ; Canada is Nestlé). | https://en.wikipedia.org/wiki/Carnation_(brand) |
| 249 | Fever-tree | 21 | Fever-Tree | fever-tree | Fever-Tree | GB | fever-tree |  | ok: Fever-Tree is an independent listed company. | https://en.wikipedia.org/wiki/Fever-Tree |
| 250 | Purdys | 21 | Purdys Chocolatier | purdys-chocolatier | Purdys Chocolatier | - | purdys-chocolatier |  | ok: Purdys is family-controlled (Flavelle family, 1963). Owner row stands as the company itself. | https://www.snackandbakery.com/articles/113579-purdys-chocolatier-announces-ownership-transition |
| 251 | Aldi | 20 | Aldi | aldi | Aldi | - | aldi |  | ok: Aldi is its own owner (Aldi Nord / Süd, Albrecht family). Aldi has no Canadian stores, so the string may be imported goods. | https://en.wikipedia.org/wiki/Aldi |
| 252 | Calbee | 20 | Calbee | calbee | Calbee | JP | calbee |  | ok: Calbee is a Japanese listed company. | https://en.wikipedia.org/wiki/Calbee |
| 253 | Nerds | 20 | Nerds | nerds | - | - | - |  | no owner: Nerds are a Ferrara (Ferrero) brand since 2018. Correction: link to Ferrara Candy Company, parent Ferrero. | https://en.wikipedia.org/wiki/Nerds_(candy) |
| 254 | Taco Bell | 20 | Taco Bell | taco-bell | Taco Bell | US | yum-brands |  | split: Taco Bell is Yum! Brands' restaurant brand; the grocery kits and sauces are made by Kraft Heinz under licence (Canadian pages exist). Rule: P4.13 should read the product as Kraft Heinz-made, Taco Bell-licensed; the Yum link is the licensor. | https://www.kraftheinz.com/en-CA/taco-bell/products/00068100906172-soft-taco-cravings-kit |
| 255 | The Laughing Cow | 20 | The Laughing Cow | the-laughing-cow | - | - | - |  | no owner: The Laughing Cow (La vache qui rit) is a Bel Group brand (France). Correction: owner Bel Group. | https://en.wikipedia.org/wiki/The_Laughing_Cow |

---

# Long-tail Wikidata matches (P4.41), proposed, not approved

Generated 2026-12-07 from the dev database with `pipeline/src/jobs/brand-audit-list.ts 1` (read-only). Scope: OFF brand strings on 1 to 19 products that match an approved brand from the `wikidata` source with a current owner: **1,310 strings, 4,535 products**.

**What was read.** Every string on 5 to 19 products (296) and every string whose matched brand has a different name from the string, at any size (155, mostly matches through an alias): about 450 rows. **Not read:** 894 strings on 1 to 4 products whose brand name equals the string (1,516 products); a name match is rarely wrong. If you want those read too, say so and I'll add a task.

**What I propose.** Rows marked **clear**: the matched Wikidata item is not a food, drink or consumer-goods brand (a hotel, bank, ship, consultancy…), or the string is a legal suffix. Fix: add the string's key to `IGNORED_KEYS` for that brand slug, so `link-brands` gives the key its own brand with no owner. Nothing is deleted, and the Wikidata brand stays for other strings. Rows marked **doubt**: the item is a plausible company but probably not the maker of these products; I'd keep these unchanged unless you say otherwise (default: no change).

**Evidence.** Each row's source is the matched brand's own Wikidata page, which shows what the item is. The "why" text is my reading of that item, and I didn't open all the pages, so spot-check any row you doubt.

**Counts:** 74 rows, 397 products (64 clear, 10 doubt). Products with the wrong owner today: about 360 of 95,747 (0.4%), which fits P4.15's note that most of the problem was in the 20+ strings fixed by P4.25.

| # | String | Products | Key | Matched brand | Owner slug | Tier | Why | Source URL |
|---|---|---:|---|---|---|---|---|---|
| 1 | Ho-Ya | 18 | `hoya` | Hoya Corporation (`hoya-corporation`) | hoya-corporation | clear | Hoya is a Japanese optics maker. | https://www.wikidata.org/wiki/Q368777 |
| 2 | Samyang | 17 | `samyang` | Samyang Optics (`samyang-optics`) | samyang-optics | clear | Samyang Optics makes camera lenses; the products are Samyang Foods ramen. | https://www.wikidata.org/wiki/Q1149165 |
| 3 | Stash | 17 | `stash` | Stash Financial Inc. (`stash-financial-inc`) | stash-financial-inc | clear | A US investing app; the products are Stash Tea. | https://www.wikidata.org/wiki/Q30609598 |
| 4 | Celsius | 16 | `celsius` | Celsius Network (`celsius-network`) | celsius-network | clear | A crypto lender; the products are Celsius energy drinks. | https://www.wikidata.org/wiki/Q112486680 |
| 5 | Kettle | 15 | `kettle` | Kettle Consulting (`kettle-consulting`) | kettle-consulting | clear | A South African consultancy; the products are Kettle Brand chips. | https://www.wikidata.org/wiki/Q139902585 |
| 6 | Tyson | 9 | `tyson` | Tyson Hotel (`tyson-hotel`) | tyson-hotel | clear | A hotel; the products are Tyson Foods. | https://www.wikidata.org/wiki/Q108142590 |
| 7 | Walkers | 9 | `walkers` | Walker Scott (`walker-scott`) | walker-scott | clear | A US firm; the products are Walkers crisps (UK). | https://www.wikidata.org/wiki/Q60792597 |
| 8 | Blue water | 8 | `bluewater` | Blue Water Shipping (`blue-water-shipping`) | blue-water-shipping | clear | A Danish shipping firm. | https://www.wikidata.org/wiki/Q12303853 |
| 9 | Rubicon | 7 | `rubicon` | Rubicon Technologies (`rubicon-technologies`) | rubicon-technologies | clear | A waste-software firm; Rubicon is a drinks brand. | https://www.wikidata.org/wiki/Q25230496 |
| 10 | Celebrity | 6 | `celebrity` | Celebrity Cruises (`celebrity-cruises`) | celebrity-cruises | clear | A cruise line. | https://www.wikidata.org/wiki/Q1052823 |
| 11 | Venetian | 5 | `venetian` | The Venetian (`the-venetian`) | the-venetian | clear | A Las Vegas hotel. | https://www.wikidata.org/wiki/Q1049209 |
| 12 | MacKay's | 5 | `mackays` | M&Co. (`m-and-co`) | m-and-co | clear | M&Co. is a UK clothing retailer; MacKay's is a Scottish preserves maker. | https://www.wikidata.org/wiki/Q6711808 |
| 13 | Be Fresh | 6 | `befresh` | Be Fresh Limited (`be-fresh-limited`) | be-fresh-limited | clear | A Bangladeshi firm with no link to the string. | https://www.wikidata.org/wiki/Q55339807 |
| 14 | Just | 4 | `just` | Just Biotherapeutics (United States) (`just-biotherapeutics-united-states`) | just-biotherapeutics-united-states | clear | A biotech; JUST is a food brand. | https://www.wikidata.org/wiki/Q30271800 |
| 15 | Roar | 4 | `roar` | Roarbank (`roarbank`) | roarbank | clear | An Indian bank. | https://www.wikidata.org/wiki/Q140289734 |
| 16 | Tutti | 4 | `tutti` | Tutti.ch (`tutti-ch`) | tutti-ch | clear | A Swiss online marketplace. | https://www.wikidata.org/wiki/Q42298270 |
| 17 | Mox | 3 | `mox` | Mox Bank (`mox-bank`) | mox-bank | clear | A Hong Kong bank. | https://www.wikidata.org/wiki/Q99126863 |
| 18 | Paradise Island | 3 | `paradiseisland` | Paradise Island Adventure Golf (`paradise-island-adventure-golf`) | paradise-island-adventure-golf | clear | A mini-golf course. | https://www.wikidata.org/wiki/Q140695979 |
| 19 | Revive | 3 | `revive` | Revive Beauty Salon & Institute (`revive-beauty-salon-and-institute`) | revive-beauty-salon-and-institute | clear | A Pakistani beauty salon. | https://www.wikidata.org/wiki/Q139445880 |
| 20 | Sartori | 3 | `sartori` | Sartori & Partners (`sartori-and-partners`) | sartori-and-partners | clear | An Italian firm; Sartori cheese is a US maker. | https://www.wikidata.org/wiki/Q140170419 |
| 21 | Amora | 2 | `amora` | Amora Media Group (`amora-media-group`) | amora-media-group | clear | A media group; Amora is a mustard and sauce brand. | https://www.wikidata.org/wiki/Q139689492 |
| 22 | Folia | 2 | `folia` | FOLIA Fribourg Open Library and Archive (`folia-fribourg-open-library-and-archive`) | folia-fribourg-open-library-and-archive | clear | A library archive. | https://www.wikidata.org/wiki/Q131742235 |
| 23 | Omni | 2 | `omni` | Omnitronics (`omnitronics`) | omnitronics | clear | An Australian electronics firm. | https://www.wikidata.org/wiki/Q135236400 |
| 24 | Vibe | 2 | `vibe` | Vibe Petroleum (`vibe-petroleum`) | vibe-petroleum | clear | An Australian fuel retailer. | https://www.wikidata.org/wiki/Q119615944 |
| 25 | Erawan | 1 | `erawan` | Erawan Hotel (`erawan-hotel`) | erawan-hotel | clear | A Thai hotel. | https://www.wikidata.org/wiki/Q108399554 |
| 26 | Alter | 1 | `alter` | Alter Motor Car Company (`alter-motor-car-company`) | alter-motor-car-company | clear | A car maker. | https://www.wikidata.org/wiki/Q4736261 |
| 27 | Aruna | 1 | `aruna` | Aruna Talent (`aruna-talent`) | aruna-talent | clear | A talent agency. | https://www.wikidata.org/wiki/Q139793975 |
| 28 | basso | 1 | `basso` | Basso Bikes (`basso-bikes`) | basso-bikes | clear | A bicycle maker. | https://www.wikidata.org/wiki/Q48797311 |
| 29 | Flavor | 1 | `flavor` | Flavor Studio (`flavor-studio`) | flavor-studio | clear | A Brazilian studio. | https://www.wikidata.org/wiki/Q140735828 |
| 30 | Johnstone's | 1 | `johnstones` | Johnstone's Decorating Centre (`johnstones-decorating-centre`) | johnstones-decorating-centre | clear | A paint and decorating shop. | https://www.wikidata.org/wiki/Q121742106 |
| 31 | Kaman | 1 | `kaman` | Kaman Corporation (`kaman-corporation`) | kaman-corporation | clear | An aerospace firm. | https://www.wikidata.org/wiki/Q1722848 |
| 32 | Mavis | 1 | `mavis` | Mavis Tire (`mavis-tire`) | mavis-tire | clear | A tire retailer. | https://www.wikidata.org/wiki/Q65058420 |
| 33 | McKesson | 1 | `mckesson` | McKesson Corporation (`mckesson-corporation`) | mckesson-corporation | clear | A drug distributor. | https://www.wikidata.org/wiki/Q570473 |
| 34 | Mindset | 1 | `mindset` | Mindset Consulting (`mindset-consulting`) | mindset-consulting | clear | A consultancy. | https://www.wikidata.org/wiki/Q140355709 |
| 35 | Monastery | 1 | `monastery` | The Monastery (`the-monastery`) | the-monastery | clear | A venue. | https://www.wikidata.org/wiki/Q135565153 |
| 36 | Prism | 1 | `prism` | Prism Reports (`prism-reports`) | prism-reports | clear | A reporting firm. | https://www.wikidata.org/wiki/Q110768951 |
| 37 | Sikorsky | 1 | `sikorsky` | Sikorsky Aircraft Corporation (`sikorsky-aircraft-corporation`) | sikorsky-aircraft-corporation | clear | A helicopter maker. | https://www.wikidata.org/wiki/Q549189 |
| 38 | Staples | 1 | `staples` | Staples Canada (`staples-canada`) | staples-canada | clear | An office-supply retailer. | https://www.wikidata.org/wiki/Q17149420 |
| 39 | Tafe | 1 | `tafe` | TAFE Tractors (`tafe-tractors`) | tafe-tractors | clear | A tractor maker. | https://www.wikidata.org/wiki/Q7669254 |
| 40 | Taj | 1 | `taj` | Taj Hotels Resorts and Palaces (`taj-hotels-resorts-and-palaces`) | taj-hotels-resorts-and-palaces | clear | A hotel chain. | https://www.wikidata.org/wiki/Q1521893 |
| 41 | Wiha | 1 | `wiha` | Wiha Tools (`wiha-tools`) | wiha-tools | clear | A tool maker. | https://www.wikidata.org/wiki/Q970353 |
| 42 | Worthy | 1 | `worthy` | Worthy.com (`worthy-com`) | worthy-com | clear | A bond-investing site. | https://www.wikidata.org/wiki/Q18395464 |
| 43 | Martello | 1 | `martello` | The Martello Public House (`the-martello-public-house`) | the-martello-public-house | clear | A UK pub. | https://www.wikidata.org/wiki/Q26314333 |
| 44 | Poppies | 1 | `poppies` | Poppies Martinborough (`poppies-martinborough`) | poppies-martinborough | clear | A New Zealand winery shop. | https://www.wikidata.org/wiki/Q110770711 |
| 45 | Dill pickle | 1 | `dillpickle` | Dill Pickle Food Co-op (`dill-pickle-food-co-op`) | dill-pickle-food-co-op | clear | A Chicago food co-op; the string is a flavour. | https://www.wikidata.org/wiki/Q140722515 |
| 46 | Pump House | 2 | `pumphouse` | The Pumphouse, Liverpool (`the-pumphouse-liverpool`) | the-pumphouse-liverpool | clear | A Liverpool pub. | https://www.wikidata.org/wiki/Q26569939 |
| 47 | Brew house | 2 | `brewhouse` | The Brewhouse (`the-brewhouse`) | the-brewhouse | clear | A UK pub. | https://www.wikidata.org/wiki/Q29498969 |
| 48 | Doyon | 3 | `doyon` | Doyon, Limited (`doyon-limited`) | doyon-limited | clear | An Alaska native corporation. | https://www.wikidata.org/wiki/Q5303808 |
| 49 | Dream | 12 | `dream` | IMO 7915096 (`imo-7915096`) | imo-7915096 | clear | A ship (IMO number). | https://www.wikidata.org/wiki/Q1466277 |
| 50 | Lily's | 10 | `lilys` | Le supermarché de Lily (`le-supermarche-de-lily`) | le-supermarche-de-lily | clear | A supermarket in Chad; Lily's is a US chocolate brand. | https://www.wikidata.org/wiki/Q134385451 |
| 51 | Big Daddy | 6 | `bigdaddy` | OYO Flagship 10424 Hotel Bigg Daddy (`oyo-flagship-10424-hotel-bigg-daddy`) | oyo-flagship-10424-hotel-bigg-daddy | clear | An Indian hotel. | https://www.wikidata.org/wiki/Q111052277 |
| 52 | Eat Well | 5 | `eatwell` | SPOT ON 67767 Eat Well (`spot-on-67767-eat-well`) | spot-on-67767-eat-well | clear | An Indian hotel. | https://www.wikidata.org/wiki/Q111064567 |
| 53 | Inc. | 5 | `inc` | Feno (`feno`) | feno | clear | The string is a legal suffix, not a brand. | https://www.wikidata.org/wiki/Q140033301 |
| 54 | Zerto | 5 | `zerto` | Zerto (`zerto`) | zerto | clear | A backup-software firm. | https://www.wikidata.org/wiki/Q8069662 |
| 55 | Bechtle | 6 | `bechtle` | Bechtle (`bechtle`) | bechtle | clear | A German IT firm. | https://www.wikidata.org/wiki/Q724419 |
| 56 | PA | 8 | `pa` | PA (`pa`) | pa | clear | A Japanese firm, matched on a two-letter string. | https://www.wikidata.org/wiki/Q18339065 |
| 57 | PG | 8 | `pg` | Procter & Gamble (`procter-and-gamble`) | procter-and-gamble | clear | `PG` is an alias of P&G; on a grocery product it is PG Tips (Unilever) or a rating. | https://www.wikidata.org/wiki/Q212405 |
| 58 | ANS | 9 | `ans` | Applied Nano Surfaces (Sweden) (`applied-nano-surfaces-sweden`) | applied-nano-surfaces-sweden | clear | A Swedish coatings firm. | https://www.wikidata.org/wiki/Q30295644 |
| 59 | KFI | 18 | `kfi` | Kompetisi Futsal Indonesia (`kompetisi-futsal-indonesia`) | kompetisi-futsal-indonesia | clear | A futsal league. | https://www.wikidata.org/wiki/Q138101541 |
| 60 | Nanak | 7 | `nanak` | Nanak (`nanak`) | nanak | clear | A Japanese firm; Nanak is an Indian-food label. | https://www.wikidata.org/wiki/Q11236340 |
| 61 | Nabisco | 4 | `nabisco` | Nutter Butter (`nutter-butter`) | mondelez-international | clear | `nabisco` matches the Nutter Butter brand; Nabisco's own brand (Mondelez) exists. | https://www.wikidata.org/wiki/Q7070573 |
| 62 | Bis | 1 | `bis` | Nutter Butter (`nutter-butter`) | mondelez-international | clear | Bis is an LU (Mondelez) biscuit, not Nutter Butter. | https://www.wikidata.org/wiki/Q7070573 |
| 63 | Fry's | 4 | `frys` | Fry's Food and Drug (`frys-food-and-drug`) | frys-food-and-drug | doubt | A US grocery chain; in Canada Fry's is Cadbury cocoa. | https://www.wikidata.org/wiki/Q5506547 |
| 64 | Dave's | 1 | `daves` | Dave's Markets (`daves-markets`) | daves-markets | doubt | A US grocery chain; Dave's may be Dave's Killer Bread. | https://www.wikidata.org/wiki/Q5228182 |
| 65 | Goldy's | 17 | `goldys` | Courtenay's (`courtenays`) | courtenays | doubt | A UK firm with no visible link. | https://www.wikidata.org/wiki/Q79684702 |
| 66 | Dutch Crunch | 12 | `dutchcrunch` | Old Dutch Foods (`old-dutch-foods`) | old-dutch-foods | doubt | Old Dutch Foods is a chip maker; no source says Dutch Crunch is its brand. | https://www.wikidata.org/wiki/Q1743896 |
| 67 | Alfa | 10 | `alfa` | Tropical (`tropical`) | tropical | doubt | `Alfa` matched `tropical`, a different name. | https://www.wikidata.org/wiki/Q749725 |
| 68 | Simply | 16 | `simply` | Simply (`simply`) | simply | doubt | An Israeli firm; Simply is also Coca-Cola's juice brand. | https://www.wikidata.org/wiki/Q6296982 |
| 69 | Sofina | 8 | `sofina` | Sofina (`sofina`) | sofina | doubt | Sofina SA is a Belgian holding; the Canadian products are Sofina Foods. | https://www.wikidata.org/wiki/Q1142890 |
| 70 | Cook's | 8 | `cooks` | Cooks Venture (`cooks-venture`) | cooks-venture | doubt | A US poultry firm; Cook's may be Cook's sparkling wine. | https://www.wikidata.org/wiki/Q135483847 |
| 71 | Baker's | 5 | `bakers` | Bakers (`bakers`) | bakers | doubt | A South African firm; Baker's is a Kraft Heinz chocolate in the US. | https://www.wikidata.org/wiki/Q4849253 |
| 72 | Camp | 5 | `camp` | The Camp (`the-camp`) | the-camp | doubt | A UK firm; Camp coffee is Paxton & Whitfield. | https://www.wikidata.org/wiki/Q83558925 |
| 73 | Taj Mahal | 7 | `tajmahal` | Taj Mahal (`taj-mahal`) | taj-mahal | doubt | A Spanish firm; Taj Mahal is also an Indian tea or rice. | https://www.wikidata.org/wiki/Q110820773 |
| 74 | Giant | 2 | `giant` | Giant Food (`giant-food`) | giant-food | doubt | A US grocery chain; not sold in Canada. | https://www.wikidata.org/wiki/Q5558336 |

# Owners that are the brand itself (P4.42), proposed, not approved

Generated 2026-12-08 from the dev database (read-only queries). **Scope:** approved current brand → company edges whose company has the brand's own name (same key after dropping "the" and legal forms): **1,232 edges**. 317 of them already have an approved parent edge to the real owner, so the chain users see ends at the owner (Knorr → Knorr → Unilever). That includes all five P4.15 gold rows: `minute-maid` → The Coca-Cola Company, `stouffers` → Nestlé, `knorr` → Unilever, `pillsbury-company` → General Mills, `paqui` → Hershey. Those are right in the data; the eval read only the first hop.

**What was read.** (a) The 19 brand-level companies whose only parent edges are pending (Wikidata or SEC EDGAR). (b) The legacy list (`docs/legacy/data/brands.json`, 49 brands): Oscar Mayer and Lipton are the only brand-level owners whose top parent disagrees with it. (c) Every other brand-level owner with no parent on 8+ products (about 130), read by name; owners I knew of were checked on the page in the Source column. **Not read:** about 770 brand-level owners on fewer than 8 products with no parent signal.

**What I propose.**
- **Fix kinds.** *Parent:* add an approved edge from the brand-level company to its owner (`FIX_PARENTS`, as P4.25 did for Lay's and Häagen-Dazs). *Re-point:* the company row is a different business (a restaurant), so the brand's edge is closed (`rejected`) and a new one added to the grocery brand's owner. *New company:* `asr-group` (ASR Group, US, private, West Palm Beach, Florida).
- **The eval (D-106).** `npm run pipeline -- eval brand_company` counts a proposal as right when its company is the brand under another name and a company above it on the approved chain is the truth, because that's the chain users see. Gold row bc-037's truth gains `general-mills-us` (the approved General Mills row; `general-mills` is a pending legacy duplicate).
- Rows marked **doubt** stay unchanged unless you say otherwise.

**Counts:** 18 clear rows (232 products), 11 doubt rows. Products whose chain ends at the brand itself (or a restaurant) today, among the clear rows: 223 (Pearl Milling's 9 have no approved owner yet; the fix makes its pending candidate right).

| # | Brand (slug) | Products | Owner now | Fix | Tier | Why | Source URL |
|---|---|---:|---|---|---|---|---|
| P42-1 | Dr. Oetker (`dr-oetker-2`) | 65 | `dr-oetker` | parent → `dr-august-oetker-kg` | clear | Dr. Oetker is a wholly owned part of the Oetker Group. | https://en.wikipedia.org/wiki/Dr._Oetker |
| P42-2 | Jelly Belly (`jelly-belly`) | 32 | `jelly-belly` | parent → `ferrara-candy-company` | clear | Ferrara (Ferrero) bought Jelly Belly in 2023. | https://en.wikipedia.org/wiki/Jelly_Belly_Candy_Company |
| P42-3 | Primal Kitchen (`primal-kitchen`) | 18 | `primal-kitchen` | parent → `kraft-heinz-2` | clear | Kraft Heinz bought it in 2018. | https://en.wikipedia.org/wiki/Primal_Kitchen |
| P42-4 | Ryvita (`ryvita`) | 16 | `ryvita` | parent → `associated-british-foods` | clear | ABF, through Jordans Dorset Ryvita. | https://en.wikipedia.org/wiki/Ryvita |
| P42-5 | The Keg (`the-keg`) | 15 | `the-keg` | parent → `fairfax-financial` | clear | Spun off from Recipe Unlimited in Sept 2025, still part of Fairfax. The pending Wikidata edge to Recipe is out of date. | https://en.wikipedia.org/wiki/The_Keg |
| P42-6 | Terry's (`terrys`) | 13 | `terrys` | parent → `carambar-and-co` | clear | Carambar & Co since 2016 (not Mondelez). Carambar's own parent in the catalog (Eurazeo) is out of date; Ferrero since 2025 (P4.43). | https://en.wikipedia.org/wiki/Terry%27s |
| P42-7 | Rao's (`raos`) | 13 | `raos` (the restaurant) | re-point → `campbells` | clear | Rao's Homemade sauces came with Campbell's purchase of Sovos Brands (2023–24); the `raos` row is the New York restaurant. | https://en.wikipedia.org/wiki/Sovos_Brands |
| P42-8 | Marie Callender's (`marie-callenders`) | 12 | `marie-callenders` (the restaurants) | re-point → `conagra-brands-inc` | clear | ConAgra owns the grocery brand (licences 1994, brand 2011); the restaurants are Elite Restaurant Group. | https://en.wikipedia.org/wiki/Marie_Callender%27s |
| P42-9 | Redpath (`redpath`) | 11 | `redpath` | new company `asr-group`; parent → `asr-group` | clear | American Sugar Refining (ASR Group) since 2007. | https://en.wikipedia.org/wiki/Redpath_Sugar |
| P42-10 | Pearl Milling Company (`pearl-milling-company`) | 9 | none (pending candidate `pearl-milling-company`) | parent `pearl-milling-company` → `pepsico-2` | clear | Owner PepsiCo since 2001 (Quaker's renamed Aunt Jemima). | https://en.wikipedia.org/wiki/Pearl_Milling_Company |
| P42-11 | Dorset Cereals (`dorset-cereals`) | 9 | `dorset-cereals` | parent → `associated-british-foods` | clear | ABF (ABF Grain Products). | https://en.wikipedia.org/wiki/Dorset_Cereals |
| P42-12 | Tasty Bite (`tasty-bite`) | 8 | `tasty-bite` | parent → `mars-incorporated` | clear | Mars took a majority stake in 2017. | https://en.wikipedia.org/wiki/Tasty_Bite |
| P42-13 | Lea & Perrins (`lea-and-perrins`) | 3 | `lea-and-perrins` | parent → `h-j-heinz-company` | clear | Heinz since 2005 (now Kraft Heinz; `h-j-heinz-company` already leads there). | https://en.wikipedia.org/wiki/Lea_%26_Perrins |
| P42-14 | Celestial Seasonings (`celestial-seasonings`) | 3 | `celestial-seasonings` | parent → `hain-celestial-group` | clear | Hain Celestial since 2000. | https://en.wikipedia.org/wiki/Celestial_Seasonings |
| P42-15 | Peroni Brewery (`peroni-brewery`) | 2 | `peroni-brewery` | parent → `asahi-breweries` | clear | Asahi since 2016. | https://en.wikipedia.org/wiki/Birra_Peroni |
| P42-16 | Arby's (`arbys`) | 1 | `arbys` | parent → `inspire-brands` | clear | Inspire Brands (Roark Capital). | https://en.wikipedia.org/wiki/Arby%27s |
| P42-17 | Keebler Company (`keebler-company`) | 1 | `keebler-company` | parent → `ferrero-spa` | clear | Ferrero since 2019; the pending SEC edge to Kellanova is out of date. | https://en.wikipedia.org/wiki/Keebler_Company |
| P42-18 | Oscar Mayer (`oscar-mayer-2`) | 1 | `oscar-mayer` | parent → `kraft-heinz-2` | clear | Kraft Heinz (legacy list agrees). | https://en.wikipedia.org/wiki/Oscar_Mayer |
| P42-19 | Kellogg's (`kelloggs`) | 271 | `kelloggs` | none | doubt | Split between WK Kellogg Co (Ferrero) and Kellanova (Mars); audit row #19 leaves it to a category rule. | https://www.ferrero.com/us/en/news-stories/news/ferrero-completes-acquisition-of-wk-kellogg-co |
| P42-20 | Lipton (`lipton-2`) | 40 | `lipton` | none | doubt | Split: tea bags are Lipton Teas and Infusions (CVC, 2022), iced tea is the PepsiCo–Unilever joint venture, and North American soup mixes stayed with Unilever. Needs a per-category rule like Kellogg's. | https://en.wikipedia.org/wiki/Lipton |
| P42-21 | 7-Eleven (`7-eleven`) | 35 | `7-eleven` | none | doubt | Seven & i owns it, but announced a spin-off of the US stores by the end of 2026; I couldn't confirm the current state. | https://en.wikipedia.org/wiki/7-Eleven |
| P42-22 | Tilda (`tilda`) | 19 | `tilda` | none | doubt | Ebro Foods from memory; no page found. | - |
| P42-23 | Halo Top Creamery (`halo-top-creamery`) | 10 | `halo-top-creamery` | none | doubt | Wells Enterprises (2019), which Ferrero bought; no `wells-enterprises` row, and the Ferrero link is only in a navbox. | https://en.wikipedia.org/wiki/Halo_Top_Creamery |
| P42-24 | Mars Canada (`mars-canada`) | 10 | `mars-canada` | none | doubt | Surely Mars, Incorporated's Canadian arm, but the Mars page doesn't name it. | https://en.wikipedia.org/wiki/Mars_Inc. |
| P42-25 | Justin's (`justins`) | 5 | `justins` | none | doubt | Hormel sold 51% to Forward Consumer Partners in 2025 (no company row); the pending SEC edge to Hormel is the minority holder now. | https://en.wikipedia.org/wiki/Justin%27s |
| P42-26 | Kraft Heinz (`kraft-heinz`) | 5 | `kraft-heinz-2` | none | doubt | The pending Wikidata parents (Berkshire Hathaway) are a shareholder, not an owner. | - |
| P42-27 | Findus (`findus`) | 1 | `findus` | none | doubt | Owner differs by country (Nomad Foods, Nestlé in Switzerland). | - |
| P42-28 | Too Faced (`too-faced`) | 1 | `too-faced` | none | doubt | Cosmetics, not food; page not found. | - |
| P42-29 | Casa Bonita, Milk Bar, Epik, Nefis, Inwi, Siemens Enterprise Communications | 9 | themselves | none | doubt | Restaurants, people, a registrar, a telecom: pending parents are people or wrong (Nefis → Soviet Union). | - |

**Found on the way (P4.43):** three brands whose same-name owner is a different business, not the brand itself: Simply (14 products, `simply`, an Israeli firm; the juices are Coca-Cola's), POM (43, `pom`, a defunct Czech firm; POM Wonderful is The Wonderful Company), Ocean Prime (12, a steakhouse chain). Plus Carambar & Co's out-of-date parent.
