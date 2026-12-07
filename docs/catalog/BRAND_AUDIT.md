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
| 191 | Rockstar | 29 | Rockstar | rockstar | - | - | - |  |  |  |
| 192 | Arla | 28 | Arla / Arla Foods | arla / arla-foods | Arla Foods | - | arla-foods |  |  |  |
| 193 | Fanta | 28 | Fanta | fanta-2 | The Coca-Cola Company | US | the-coca-cola-company |  |  |  |
| 194 | Gay Lea | 28 | Gay Lea | gay-lea | Gay Lea | CA | gay-lea |  |  |  |
| 195 | Ghirardelli | 28 | Ghirardelli Chocolate Company | ghirardelli-chocolate-company | Ghirardelli Chocolate Company | US | lindt-and-sprungli |  |  |  |
| 196 | Que Pasa | 28 | Que Pasa | que-pasa | Que Pasa | GB | que-pasa | H-1 | wrong owner: Que Pasa is part of Nature's Path Foods (Delta, BC), not a British company. Correction: owner Nature's Path Foods. | https://naturespath.com/en-ca/que-pasa |
| 197 | Ritter Sport | 28 | Ritter Sport | ritter-sport | - | - | - |  |  |  |
| 198 | Sabra | 28 | Sabra | sabra | Sabra | - | sabra |  |  |  |
| 199 | Sanpellegrino | 28 | San Pellegrino | san-pellegrino | Sanpellegrino S.p.A. | IT | nestle-ch |  |  |  |
| 200 | Verka | 28 | Verka | verka | Verka | - | verka |  |  |  |
| 201 | Hunt's | 27 | Hunt's | hunts | Hunt's | US | conagra-brands-inc |  |  |  |
| 202 | International Delight | 27 | International Delight | international-delight | Danone | ES | danone-es |  |  |  |
| 203 | LOOP Mission | 27 | LOOP Mission | loop-mission | - | - | - |  |  |  |
| 204 | Nescafé | 27 | Nescafé | nescafe-2 | Nestlé | CH | nestle-ch |  |  |  |
| 205 | Schär | 27 | Schär | schar | Dr. Schär | IT | dr-schar |  |  |  |
| 206 | Sealtest | 27 | Agropur | agropur | Agropur | CA | agropur |  |  |  |
| 207 | Skittles | 27 | Skittles | skittles-2 | - | - | - |  |  |  |
| 208 | Tic Tac | 27 | Tic Tac | tic-tac | Ferrero SpA | - | ferrero-spa |  |  |  |
| 209 | Burnbrae Farms | 26 | Burnbrae Farms | burnbrae-farms | Burnbrae Farms | CA | burnbrae-farms |  |  |  |
| 210 | Ferrero Rocher | 26 | Ferrero Rocher | ferrero-rocher | - | - | - |  |  |  |
| 211 | Kettle Brand | 26 | Kettle Foods | kettle-foods | Kettle Foods | US | diamond-foods |  |  |  |
| 212 | Maille | 26 | Maille | maille | Unilever | - | unilever-2 |  |  |  |
| 213 | Simply Organic | 26 | Simply Organic | simply-organic | Frontier Natural Products Co-op | US | frontier-natural-products-co-op |  |  |  |
| 214 | Twizzlers | 26 | Twizzlers | twizzlers | Twizzlers | - | the-hershey-company |  |  |  |
| 215 | Built | 25 | Built | built | Built | US | built |  |  |  |
| 216 | Choices Market | 25 | Choices Market | choices-market | Choices Market | CA | choices-market |  |  |  |
| 217 | Slimfast | 25 | Slim Fast | slim-fast | Slim Fast | US | glanbia |  |  |  |
| 218 | Smartfood | 25 | Smartfood | smartfood | PepsiCo | - | pepsico-2 |  |  |  |
| 219 | T&T Bakery | 25 | T&T Supermarket | t-and-t-supermarket | T&T Supermarket | CA | george-weston-limited |  |  |  |
| 220 | Takis | 25 | Takis | takis | - | - | - |  |  |  |
| 221 | Bertolli | 24 | Bertolli | bertolli | Mizkan | JP | mizkan-holdings |  |  |  |
| 222 | Cavendish Farms | 24 | Cavendish Farms | cavendish-farms | Cavendish Farms | - | cavendish-farms |  |  |  |
| 223 | Haiku | 24 | Haiku | haiku | - | - | - |  |  |  |
| 224 | Life Smart / Mieux-Être | 24 | Life Smart | life-smart | Metro | CA | metro |  |  |  |
| 225 | Nutella | 24 | Nutella | nutella | Ferrero SpA | - | ferrero-spa |  |  |  |
| 226 | PopCorners | 24 | PopCorners | popcorners | Frito-Lay | US | pepsico-2 |  |  |  |
| 227 | Save On | 24 | Save On / Save-On-Foods | save-on / save-on-foods | Save On / Save-On-Foods | JP / - | save-on / jim-pattison-group |  |  |  |
| 228 | Uncle Ben's | 24 | Ben's Original | bens-original | Mars, Incorporated | US | mars-incorporated |  |  |  |
| 229 | Fortinos | 23 | Fortinos | fortinos | Fortinos | CA | george-weston-limited |  |  |  |
| 230 | Fresh Express | 23 | Fresh Express Incorporated | fresh-express-incorporated | Fresh Express Incorporated | - | chiquita-brands-international |  |  |  |
| 231 | Great Value • Walmart | 23 | Great Value | great-value | Walmart | US | walmart |  |  |  |
| 232 | Lee Kum Kee | 23 | Lee Kum Kee | lee-kum-kee | Lee Kum Kee | HK | lee-kum-kee |  |  |  |
| 233 | Skinny Pop | 23 | SkinnyPop | skinnypop | The Hershey Company | US | the-hershey-company |  |  |  |
| 234 | Special K | 23 | Special K | special-k | Kellanova | - | mars-incorporated |  |  |  |
| 235 | Wonderful | 23 | Wonderful systems | wonderful-systems | Wonderful systems | IL | wonderful-systems | H-1 | wrong owner: Wonderful is the Wonderful Company (Stewart and Lynda Resnick, US), not an Israeli `Wonderful systems`. Correction: owner The Wonderful Company. | https://www.wonderful.com/who-we-are/ |
| 236 | Agropur | 22 | Agropur | agropur | Agropur | CA | agropur |  |  |  |
| 237 | Alter Eco | 22 | Alter Eco | alter-eco | Alter Eco | FR | alter-eco |  |  |  |
| 238 | Chocolats Favoris | 22 | Chocolats Favoris | chocolats-favoris | Chocolats Favoris | CA | chocolats-favoris |  |  |  |
| 239 | Dr Pepper | 22 | Dr Pepper | dr-pepper | - | - | - |  |  |  |
| 240 | Folgers | 22 | Folgers | folgers | Folgers | US | the-j-m-smucker-company |  |  |  |
| 241 | IGA extra | 22 | IGA | iga | IGA | US | iga |  |  |  |
| 242 | Kellogs | 22 | Kellanova | kellanova | Kellanova | - | mars-incorporated |  |  |  |
| 243 | MiO | 22 | MiO | mio | - | - | - |  |  |  |
| 244 | Nakd | 22 | nākd | nakd | - | - | - |  |  |  |
| 245 | Splenda | 22 | Splenda | splenda | Tate & Lyle | GB | tate-and-lyle |  |  |  |
| 246 | Sun Chips | 22 | Sun Chips | sun-chips | PepsiCo | - | pepsico-2 |  |  |  |
| 247 | Twigz | 22 | Twigz Labs | twigz-labs | Twigz Labs | US | twigz-labs |  |  |  |
| 248 | Carnation | 21 | Carnation | carnation | Carnation | US | nestle-ch |  |  |  |
| 249 | Fever-tree | 21 | Fever-Tree | fever-tree | Fever-Tree | GB | fever-tree |  |  |  |
| 250 | Purdys | 21 | Purdys Chocolatier | purdys-chocolatier | Purdys Chocolatier | - | purdys-chocolatier |  |  |  |
| 251 | Aldi | 20 | Aldi | aldi | Aldi | - | aldi |  |  |  |
| 252 | Calbee | 20 | Calbee | calbee | Calbee | JP | calbee |  |  |  |
| 253 | Nerds | 20 | Nerds | nerds | - | - | - |  |  |  |
| 254 | Taco Bell | 20 | Taco Bell | taco-bell | Taco Bell | US | yum-brands |  |  |  |
| 255 | The Laughing Cow | 20 | The Laughing Cow | the-laughing-cow | - | - | - |  |  |  |
