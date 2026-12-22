# Sarvis taxonomy

Version `taxonomy@1.1.0` (P4.8, D-090; 1.1.0 is P4.32, D-094). This is the grocery category tree that products, generic items (P4.28), price bounds (P4.21) and "similar product" alternatives (Phase 9) use.

**The source of truth is `pipeline/src/taxonomy/tree.ts`.** The seed migration (`supabase/migrations/20261111223435_taxonomy_v1_1.sql`; `20261111135803_taxonomy_v1.sql` was 1.0.0) is generated from it by `npm run taxonomy:sql --workspace @sarvis/pipeline`, and a unit test keeps the two identical. `npm run check:taxonomy --workspace @sarvis/pipeline` compares dev with the tree and measures coverage.

## 1. Shape

Three levels. The slug is the path, and `categories.level` counts its `/`.

| Level | Role | Count | Example |
|---|---|---|---|
| 0 | Aisle | 17 | `dairy-eggs` |
| 1 | Group | 79 | `dairy-eggs/cheese` |
| 2 | Leaf | 325 | `dairy-eggs/cheese/cheddar` |

Total: 421 nodes. That is a little over the plan's "about 200–400", because StatCan prices some items separately (six frozen vegetables, three beef cuts, three chicken cuts) and each one needs its own leaf.

- **Every group has at least one leaf, and every leaf is at level 2.** A product can still stop at a group or an aisle when its tags say no more (§3).
- **A leaf is narrow enough for "a similar product"**: cheddar, not cheese; frozen peas, not frozen vegetables. Where OFF and StatCan can't tell items apart, a leaf groups a few (`stone-fruit`, `sardines-other`).
- **Design inputs:** the `categories_tags` counts of the 38,680 categorised OFF products in full run `7179a9c8` (7,092 distinct tags), and the 105 StatCan product labels in `reference_prices`.
- **Non-food aisles** that OFF or StatCan hold get nodes: supplements (`health`, 877 products), personal care (StatCan prices toothpaste, shampoo and deodorant), household (StatCan prices laundry detergent), baby. There is no pet node: OFF holds about 20 pet-food products, and the plan doesn't cover pet food.
- **Alcohol** sits under `beverages/alcohol`. Ontario grocers sell beer and wine, and OFF holds 546 such products.

## 2. Sold-loose leaves

`categories.sold_loose = true` marks the 84 leaves whose items are often sold without a barcode: fresh fruit and vegetables, fresh meat cuts, seafood counter items, in-store bakery, deli counter meats and salads, and bulk nuts, seeds, dried fruit, rice, grains and dried legumes. P4.28 seeds its generic items (bananas, chicken breast) from these leaves. They are marked `◦` in the listing below. Packaged leaves inside those aisles (`salad-greens` kits, `bacon`, `breaded-chicken`, `english-muffins`) are not marked.

## 3. OFF tag mappings

`category_mappings` holds 1,352 rows under the `off` source, keyed on the OFF tag (`en:cheddar-cheese`). They are `approved` / `auto` with `method = derived` and `method_version = taxonomy@1.1.0` (reference data, like `sources`). An admin decision on a mapping (`decision_method = admin`) is never overwritten by a re-seed.

- **Only tags seen in the dump are mapped.** All 1,352 occur in run `7179a9c8`. Tags guessed while designing the tree but absent from the Canadian dump were removed.
- **OFF tags carry their ancestors**, so a product holding `en:cheddar-cheese` also holds `en:cheeses` and `en:dairies`. Broad tags map to groups or aisles, and rare tags need no row of their own.
- **Confidence:** 0.90 for an ordinary tag, and 0.60 for a **weak** tag (`~` in the tree). A weak tag is one whose products often belong elsewhere: `en:cheeses` on cheese crisps, `en:hazelnut-butters` on Nutella, `en:fatty-fishes` on canned tuna, `en:sandwiches` on burgers and burritos, `en:tomatoes` on canned tomatoes. 128 tags are weak. StatCan mappings are 1.00.

**The pick rule** (`pipeline/src/taxonomy/assign.ts`, `pickCategory`; P4.9 applies it):
1. Among the product's tags that have a mapping, the one with the **deepest** category wins (leaf > group > aisle).
2. On a tie, the **higher confidence** wins, so a weak tag loses.
3. On a further tie, the tag **listed later** wins. OFF lists a product's tags from general to specific.

Examples (unit tests): Old Dutch Cheese Pleesers → `snacks/chips` (crisps beat cheese); Nutella & GO! → `breakfast/spreads/chocolate-spreads`; maple syrup → `maple-syrup`, not `other-syrups`; smoked salmon → `smoked-fish`, not `salmon`.

**Known limits:**
- `en:tomatoes` alone means canned tomatoes in 8 of 12 sampled products, so it maps (weak) to `pantry/canned/canned-tomatoes`. A fresh tomato tagged only `en:tomatoes` lands there too. Fresh tomatoes are usually also tagged `en:fresh-vegetables` or `en:cherry-tomatoes`.
- **Supplements vs. cooking helpers (P4.32):** `en:psyllium` maps to `health/vitamins/other-supplements` and `en:flavoured-dietary-supplements` to `health/vitamins`, so a psyllium laxative no longer lands in `pantry/baking` through the weak `en:cooking-helpers`. Psyllium husk sold for baking files there too: in Canadian stores it sits with the fibre supplements. Supplement bars and electrolyte powders keep their snack and sports-drink leaves, because those leaves are deeper than `health`.
- `en:fruits` and `en:vegetables` alone are mixed (fresh, canned and juice), so they map weak to the fresh groups.
- **Unmapped on purpose:** tags that say nothing about the aisle, such as `en:plant-based-foods-and-beverages`, `en:plant-based-foods`, `en:cereals-and-potatoes`, `en:cereals-and-their-products` (breads, pastas and cereals), `en:fats`, `en:desserts`, `en:sweeteners`, and pet food. A product with only these tags gets no category from tags. P4.17 (name rules) can still classify it.

## 4. `products.category_rule`

One `smallint` per product records which rule set `category_id`, in place of a `match_candidates` row per product (D-077). `null` when there is no category. A check keeps a rule from existing without a category.

| Code | Rule | Task |
|---|---|---|
| 1 | OFF tags, by the pick rule above | P4.9 |
| 10–26 | Name rules, one code per aisle family (10 meat and seafood, 11 sausages and deli, 12 dairy, 13 bakery, 14 pasta and rice, 15 canned, 16 baking, oils and spices, 17 condiments, 18 breakfast, 19 snacks, 20 candy, 21 frozen, 22 prepared meals, 23 beverages, 24 health, 25 produce, 26 household and personal care); 27–49 spare | P4.17 |
| 30 | Brand majority (built, off: 91% agreement, D-108) | P4.17 |
| 50 | AI: two passes of a model name the same leaf (applied 2026-12-22, §9); 51–59 spare | P7.27, P7.28 |
| 90 | Manual (admin) | Phase 5 |

The `categorize-names` job (P4.17, D-108) sets a name-rule category on active products with none, and replaces only its own codes. On 2026-12-08 it set 8,060 products, so 45,295 of 95,723 active products (47.3%) have a category (was 38.9%). Rules are in `packages/core/src/category-rules.ts` and calibrated against OFF's tags (`eval category-calibrate`); `eval category` prints precision on the gold set and agreement with the tags.

The `categorize-tags` job (rule 1, D-093) replaces a name or AI rule when tags map, never a manual one, and clears its own rule when the tags stop mapping. On 2026-11-11 it set 37,235 OFF products (run `1e373c9d`, after sample `e132ebe3`).

## 5. StatCan mappings

All 105 StatCan product labels in `reference_prices` map to a node (105 rows under `statcan-18100245`, keyed on the label). Most map to a leaf. These map to a group because the label spans several leaves: Block cheese → `dairy-eggs/cheese`, Yogurt → `dairy-eggs/yogurt`, Flatbread and pita → `bakery/flatbreads`, Dry or fresh pasta → `pantry/pasta`, Pasta sauce → `condiments/pasta-sauces`, Salad dressing → `condiments/dressings`, Cereal → `breakfast/cereal`, Crackers and crisp breads → `snacks/crackers`, Cookies and sweet biscuits → `snacks/cookies`, Frozen pizza → `prepared-meals/pizza`, Tea → `beverages/tea`, Baby food → `baby/food`, Infant formula → `baby/formula`. Setting `reference_prices.category_id` from these is P4.21's job.

## 6. Coverage (2026-11-11, run `7179a9c8`)

`check:taxonomy` on 93,411 OFF rows, 38,680 of them with tags:

| Deepest node reached | Products | Share of categorised |
|---|---|---|
| Leaf | 26,203 | 67.74% |
| Group | 8,750 | 22.62% |
| Aisle | 2,299 | 5.94% |
| **Mapped** | **37,252** | **96.31%** |
| Unmapped | 1,428 | 3.69% |

By aisle: snacks 5,961, pantry 5,751, beverages 4,092, dairy-eggs 3,472, breakfast 2,858, candy-chocolate 2,718, bakery 2,386, condiments 2,359, meat-seafood 2,143, deli 1,363, prepared-meals 1,147, produce 1,027, frozen 911, health 877, personal-care 101, baby 70, household 16.

After 1.1.0 (P4.32): leaf 26,208, group 8,748, aisle 2,296, still 37,252 mapped (96.31%); pantry 5,746, health 882.

**Hand check while designing:** 70 random categorised products were read against their picked node. The conflicts between same-level mappings were listed, and the wrong ones were fixed with weak tags. After the fixes, 4 of the 70 are wrong: a muffin mix under cakes (OFF tags it `en:chocolate-cakes`), tzatziki under yogurt, a yogurt starter under creamers, and dried basil under the condiments aisle. About 10 more stop at a vague but correct node (a multigrain bread at `bakery`). P4.9's 50-product hand check measures the final rate.

## 7. Changing the taxonomy

1. Edit `tree.ts` and bump `TAXONOMY_VERSION`.
2. Generate a new migration with `npm run taxonomy:sql`, apply it on dev, save it under its version, and point `TAXONOMY_MIGRATION` at it.
3. Run `npm test` (the migration must equal the generator) and `npm run check:taxonomy`.
4. Renaming or removing a slug that products use needs a data migration first. The seed only upserts and never deletes.

## 8. The tree

`◦` = sold loose. Leaf slugs are `<aisle>/<group>/<leaf>`.

**Fruits & vegetables** (`produce`)

- Fresh fruit (`fruits`): apples ◦, bananas ◦, berries ◦, citrus ◦, grapes ◦, pears ◦, melons ◦, stone-fruit ◦, avocados ◦, tropical-fruit ◦
- Fresh vegetables (`vegetables`): potatoes ◦, sweet-potatoes ◦, onions-garlic ◦, carrots-root-vegetables ◦, tomatoes ◦, peppers ◦, cucumbers ◦, lettuce ◦, salad-greens, leafy-greens ◦, broccoli-cauliflower ◦, cabbage ◦, celery ◦, squash ◦, mushrooms ◦, beans-peas-corn ◦, fresh-herbs ◦

**Dairy & eggs** (`dairy-eggs`)

- Milk (`milk`): white-milk, lactose-free-milk, flavoured-milk, goat-other-milk, canned-powdered-milk
- Cream & creamers (`cream`): cream, sour-cream, creamers, whipped-topping
- Butter & margarine (`butter-margarine`): butter, margarine
- Cheese (`cheese`): cheddar, mozzarella, parmesan-hard, semi-soft, swiss-alpine, soft-ripened, blue, feta-greek, cream-cheese, cottage-ricotta, processed
- Yogurt & kefir (`yogurt`): plain-yogurt, flavoured-yogurt, greek-yogurt, drinkable
- Eggs (`eggs`): chicken-eggs, liquid-egg
- Puddings & dairy desserts (`desserts`): puddings
- Plant-based alternatives (`plant-based`): soy-milk, almond-milk, oat-milk, other-plant-milk, plant-based-yogurt, plant-based-cheese, plant-based-cream

**Meat & seafood** (`meat-seafood`)

- Beef (`beef`): ground-beef ◦, steaks ◦, roasts ◦, stewing ◦, burgers
- Pork (`pork`): chops-loin ◦, ribs ◦, shoulder-roasts ◦, ground-pork ◦, bacon
- Chicken & turkey (`poultry`): whole-chicken ◦, chicken-breasts ◦, chicken-thighs ◦, chicken-drumsticks ◦, chicken-wings ◦, ground-poultry ◦, turkey ◦, duck-other ◦, breaded-chicken
- Sausages & hot dogs (`sausages`): hot-dogs, fresh-sausages ◦, smoked-sausages
- Lamb, veal & other meat (`lamb-other`): lamb ◦, veal ◦, game ◦
- Fish & seafood (`seafood`): salmon ◦, white-fish ◦, breaded-fish, shrimp, shellfish ◦, smoked-fish, other-fish ◦
- Tofu & meat alternatives (`plant-protein`): tofu-tempeh, meatless-burgers, meatless-other

**Deli & ready to eat** (`deli`)

- Deli meats (`cold-cuts`): ham ◦, cured-ham ◦, poultry-slices ◦, salami-pepperoni ◦, roast-beef-other ◦, pate
- Dips & spreads (`dips`): hummus, guacamole, tzatziki-other
- Salads & sandwiches (`prepared`): salads ◦, sandwiches-wraps, sushi, rotisserie ◦

**Bakery** (`bakery`)

- Bread (`bread`): white-bread ◦, whole-grain-bread ◦, rye-sourdough ◦, artisan-bread ◦, gluten-free-bread
- Buns, rolls & bagels (`buns-bagels`): hamburger-hot-dog-buns ◦, dinner-rolls ◦, bagels ◦, english-muffins
- Tortillas, pitas & naan (`flatbreads`): tortillas-wraps, pitas, naan
- Pastries & sweet baked goods (`pastries`): croissants ◦, muffins ◦, donuts ◦, sweet-buns-brioche ◦
- Cakes & pies (`cakes-pies`): cakes ◦, pies-tarts ◦, cheesecakes ◦, brownies-squares ◦

**Pantry** (`pantry`)

- Pasta & noodles (`pasta`): long-pasta, short-pasta, egg-noodles-lasagna, stuffed-pasta, gnocchi, asian-noodles, instant-noodles, gluten-free-pasta, pasta-kits
- Rice & grains (`rice-grains`): white-rice ◦, aromatic-rice, brown-wild-rice ◦, rice-mixes, quinoa ◦, other-grains ◦
- Beans & lentils (`beans-legumes`): canned-beans, baked-beans, dried-lentils ◦, dried-beans ◦
- Canned vegetables & fruit (`canned`): canned-tomatoes, canned-corn, canned-vegetables-other, canned-fruit, dried-vegetables
- Canned fish & meat (`canned-fish-meat`): canned-tuna, canned-salmon, sardines-other, canned-meat
- Soups & broths (`soups-broths`): canned-soup, broth-stock, soup-mixes
- Baking (`baking`): flour, sugar, sugar-substitutes, baking-mixes, chocolate-chips-cocoa, baking-ingredients, dough-crusts, breadcrumbs-coatings
- Oils & vinegars (`oils-vinegars`): olive-oil, canola-oil, vegetable-oil, specialty-oils, cooking-fats, vinegar
- Spices & seasonings (`spices-seasonings`): spices, dried-herbs, salt, seasoning-mixes
- World foods (`world-foods`): asian-ingredients, coconut-milk, latin-ingredients

**Condiments & sauces** (`condiments`)

- Pasta sauces (`pasta-sauces`): tomato-pasta-sauce, pesto, cream-sauces, pizza-sauce
- Ketchup, mustard & mayo (`table-condiments`): ketchup, mustard, mayonnaise, relish
- Cooking & table sauces (`cooking-sauces`): bbq-sauce, hot-sauce, soy-asian-sauces, meal-sauces, salsa
- Salad dressings (`dressings`): creamy-dressing, vinaigrettes
- Pickles & olives (`pickles-olives`): pickles, olives, sauerkraut-kimchi

**Breakfast & spreads** (`breakfast`)

- Cereal (`cereal`): cold-cereal, granola-muesli, oatmeal
- Pancakes & waffles (`pancakes-waffles`): pancake-mixes, frozen-waffles
- Spreads, honey & syrups (`spreads`): peanut-butter, nut-seed-butters, jam, honey, maple-syrup, other-syrups, chocolate-spreads

**Snacks** (`snacks`)

- Chips & salty snacks (`chips`): potato-chips, tortilla-chips, other-chips, popcorn, pretzels, puffs
- Crackers & rice cakes (`crackers`): crackers, rice-cakes
- Cookies & sweet biscuits (`cookies`): chocolate-chip, sandwich-cookies, wafers, shortbread-tea
- Snack bars (`bars`): granola-bars, protein-bars, nut-fruit-bars
- Nuts, seeds & dried fruit (`nuts-seeds-dried-fruit`): almonds ◦, peanuts ◦, other-nuts ◦, seeds ◦, dried-fruit ◦, trail-mix ◦
- Jerky & meat snacks (`meat-snacks`): jerky
- Fruit snacks & applesauce (`fruit-snacks`): applesauce, fruit-gummies

**Candy & chocolate** (`candy-chocolate`)

- Chocolate (`chocolate`): milk-chocolate, dark-chocolate, white-chocolate, candy-bars, chocolate-bites, seasonal-chocolate
- Candy (`candy`): gummies, hard-candy-mints, marshmallows
- Gum (`gum`): chewing-gum

**Frozen** (`frozen`)

- Frozen vegetables (`vegetables`): broccoli, corn, peas, green-beans, mixed-vegetables, spinach, other-vegetables
- Frozen fruit (`fruit`): strawberries, berries, other-fruit
- Frozen potatoes (`potatoes`): fries, other-potatoes
- Ice cream & frozen desserts (`desserts`): ice-cream, novelties, sorbet-frozen-yogurt, plant-based-frozen

**Prepared meals** (`prepared-meals`)

- Pizza (`pizza`): frozen-pizza, pizza-snacks
- Pasta dishes (`pasta-dishes`): lasagna, other-pasta-dishes
- Entrées & bowls (`entrees`): meat-entrees, fish-entrees, vegetarian-entrees, rice-dishes
- Burritos, pies & hand-held (`hand-held`): burritos-wraps, savoury-pies, appetizers

**Beverages** (`beverages`)

- Water (`water`): still-water, sparkling-water, flavoured-water
- Soft drinks (`soft-drinks`): cola, other-soft-drinks
- Juice (`juice`): orange-juice, apple-juice, other-juice, vegetable-juice, lemonade-iced, smoothies
- Coffee (`coffee`): ground-coffee, whole-bean, pods, instant-coffee, ready-to-drink-coffee
- Tea (`tea`): black-green-tea, herbal-tea, iced-tea, kombucha
- Energy & sports drinks (`energy-sports`): energy-drinks, sports-drinks
- Hot chocolate & drink mixes (`drink-mixes`): hot-chocolate, drink-mixes
- Beer, wine & spirits (`alcohol`): beer, wine, cider-coolers, spirits, non-alcoholic

**Baby** (`baby`)

- Baby food (`food`): purees, cereal-snacks
- Infant formula (`formula`): infant-formula, toddler-milk

**Supplements & nutrition** (`health`)

- Protein & sports nutrition (`sports-nutrition`): protein-powder, protein-shakes, pre-workout
- Vitamins & supplements (`vitamins`): vitamins-minerals, other-supplements

**Household** (`household`)

- Laundry (`laundry`): detergent, fabric-care
- Cleaning (`cleaning`): dish, cleaners
- Paper, wraps & bags (`paper-wraps`): paper, wraps-bags

**Personal care** (`personal-care`)

- Oral care (`oral`): toothpaste, other-oral
- Hair care (`hair`): shampoo, conditioner-styling
- Body & skin (`body`): deodorant, soap-body-wash, skin-care

## 9. AI categories (measured 2026-12-21, P7.27; applied 2026-12-22, P7.28)

`job categorize-ai` asks a model about the products that tags and name rules left without a category (47,763 active products on 2026-12-21). It sends 50 products a call, with brand and size, and the 325 leaves. The answer is a leaf from the list or `unknown`; anything else is refused. Each batch is asked twice, the second time with the leaves and the products in reverse order. A product gets a category only when both answers name the same leaf.

**Setup:** `openai/gpt-6-luna` twice, prompt `classify-category@1|taxonomy@1.1.0`. `eval category_ai` runs the same code on the gold products that have no category today: 80 in the tune half, 73 in the test half. "Right" means the same as for the name rules: the answer and the truth lie on one path.

| Half | Right / answered | Precision (95% interval) | Answered | `unknown` in gold, answered |
|---|---|---|---|---|
| Tune | 56 / 57 | 98.2% (91–100) | 57 of 67 (85.1%) | 2 of 13 |
| **Test** | **50 / 52** | **96.2% (87–99)** | **52 of 68 (76.5%)** | 1 of 5 |
| Both | 106 / 109 | 97.2% (92–99) | 109 of 135 (80.7%) | 3 of 18 |

The test half is over the 95% bar, but 52 rows can't prove it: the interval starts at 87%.

**By aisle** (right / answered, of the labelled rows):

| Aisle | Tune | Test |
|---|---|---|
| meat-seafood | 8/8 of 10 | 6/6 of 10 |
| bakery | 10/10 of 10 | 4/4 of 5 |
| snacks | 4/4 of 6 | 5/5 of 8 |
| dairy-eggs | 3/3 of 5 | 6/6 of 8 |
| pantry | 6/6 of 6 | 5/5 of 6 |
| beverages | 5/5 of 6 | 4/4 of 5 |
| candy-chocolate | 4/4 of 5 | 4/4 of 6 |
| breakfast | 4/4 of 4 | 4/4 of 4 |
| condiments | 2/3 of 3 | 4/4 of 5 |
| prepared-meals | 1/1 of 1 | 4/6 of 6 |
| deli | 3/3 of 4 | 1/1 of 1 |
| health | 3/3 of 4 | 0/0 of 1 |
| produce | 2/2 of 2 | 1/1 of 1 |
| frozen | none | 2/2 of 2 |
| household | 1/1 of 1 | none |

The three wrong answers: an eggplant spread filed under dips, a potato gratin under frozen potatoes, and a beefless pasta bake under vegetarian entrées.

**Other candidates, on the tune half:**

| Passes | Right / answered | Answered |
|---|---|---|
| Luna once | 58 / 59 (98.3%) | 88.1% |
| Luna once, reversed | 59 / 65 (90.8%) | 97.0% |
| Haiku 5.5 + Haiku 5.5 reversed | 46 / 46 | 68.7% |
| Haiku 5.5 + Luna | 49 / 49 | 73.1% |
| **Luna + Luna reversed** (chosen) | 56 / 57 (98.2%) | 85.1% |

- **Why this pair:** it answers the most products of the pairs over the bar, and it is the cheapest. Haiku + Luna made no error on the tune half, but it answers 12 points fewer and costs about 1.7 times as much. On 300 products that OFF's tags had categorised, the two pairs agreed with the tags about equally: 85.9% and 88.0%, with intervals that overlap.
- **One pass isn't enough:** on the test half, Luna alone was right on 54 of 57 (94.7%) and, reversed, on 56 of 61 (91.8%).
- **The OFF-tag check ranks passes; it doesn't measure precision.** 35 of the chosen pair's 249 answers there disagreed with the tag. Read by hand, most of the tags were wrong (hot chocolate as tea, garlic powder as fresh garlic); about 6 were the model's errors or arguable.

**A second check:** a dry run on 400 uncategorised products answered 300 (75%). Read by hand, 293 are right if all 7 doubtful ones count as wrong: 97.7% (95–99).

**Limits of these numbers:**
- Claude wrote the gold labels from the product names (P4.17), and Claude read the 300 answers, with the model's answer in view. No product page or photo was opened.
- The whole gold file, test labels included, was on screen in the session before the prompt was written. The prompt was not changed after its first run, and the passes were committed (`a34a875`) before the test half ran, once.

**Off-list answers:** in 2 of 52 Luna calls the model answered the whole batch with category names ("Cakes") instead of slugs. They are refused, and such a call is now asked once more. That cost the first dry run a quarter of its answers (225 of 400). Neither gold half had an off-list answer, so the retry doesn't change the table. It has run only in unit tests: the second dry run didn't need it.

**Cost of the full run:** about US$2.50 for 47,763 products (US$0.048 to 0.055 per 1,000, over 800 products, both passes). Luna's provider caches the leaf list by itself: 5,294 of about 6,300 input tokens a call were read from the cache, at a tenth of the price. With no caching at all it would be about US$3.90. Both fit the US$5 cap and the US$10 month.

### Applied to the catalog (P7.28, 2026-12-22)

| Run (dev project) | Asked | Categorised | US$ |
|---|---|---|---|
| Sample `5aeae8f0` | 500 | 345 (69%) | 0.033 |
| Full `d1210d4a` (16:04 to 17:57 UTC) | 47,429 | 34,522 (73%) | 2.906 |
| Second sample `e395d9bc` | 100 of the unknowns | 34 | 0.007 |

- **Coverage:** active products with a category went from 49,510 of 97,273 (50.9%) to 84,417 of 97,308 (86.8%). 34,900 products have rule 50. 12,891 active, non-generic products still have none.
- **Why some have none:** in the two main runs the passes named different leaves for 2,621 products. 2,771 of the answers (two per product asked) weren't on the list, and the rest of the unknowns were `unknown`. No batch failed.
- **Spend:** US$3.06 in `ai_calls` for every `classify_category` call, P7.27 included, of the US$5 cap.
- **Time:** about 29 products a second, so 113 minutes, not the 80 estimated.
- **Hand check** (Claude, names and brands only, answers in view): 28 of 30 from the sample clearly right and 2 arguable; 29 of 30 from the full run right (a crostino filed under breadcrumbs); 49 of 50 `prepared-meals` answers from the full run right or reasonable (McCain beef taco Pockets under pizza snacks is arguable). This is a spot check, not a new precision measurement.
- **A second run over categorised products changes nothing:** the job reads only products with no category. The 84,390 categorised rows outside the second sample's 34 answers had the same checksum before and after it.
- **Replies weren't stored** in any of these runs, and the job no longer stores them: `ai_calls` keeps the model, tokens and cost, but not the answer text.
- **Products that arrived during or after the full run** (it started 2026-12-22 16:04:28 UTC) may not have been asked about. They are P7.37's.
