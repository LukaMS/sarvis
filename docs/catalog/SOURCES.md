# Catalog sources (P0.10)

The catalog sources we could use, what each allows, and a verdict:
- **use**: the terms allow our use. Build it in Phase 3.
- **ask owner**: needs your decision before any code is written.
- **avoid**: don't build it.
- **manual only**: an admin may cite it by hand, but there's no automated import.

The CLAUDE.md scraper rules apply to every source used: robots.txt, about 1 request per second per host, backoff, caching, provenance and raw storage.

**Method.** I read terms pages, robots.txt files and API docs only. I ran no scrapers.
- robots.txt was fetched once per host with `curl`.
- Terms pages were read with WebFetch. Where that failed, I opened the page once in a normal browser view (Playwright).
- All terms and robots checks are dated **2026-10-26** unless a row says otherwise.
- Quotes are verbatim excerpts. "Unknown" always gives a reason.

**Contents**
1. [Summary](#1-summary)
2. [Products](#2-products)
3. [Prices](#3-prices)
4. [Retailers](#4-retailers)
5. [Ownership](#5-ownership)
6. [Ratings evidence and articles](#6-ratings-evidence-and-articles)
7. [Decisions for owner](#7-decisions-for-owner)
8. [Evidence for the five rubric categories](#8-evidence-for-the-five-rubric-categories-p73)

Each source card has the same fields: **Provides · Licence · Terms on automated access · robots.txt · Access method · Auth · Rate limits · Ontario coverage · Freshness · Key fields · Est. rows / size · Verdict**.

In **Key fields**, the fields marked **(key)** are the ones the P0.11 data model must give a home to.

---

## 1. Summary

| # | Source | Area | Verdict |
|---|---|---|---|
| S1 | Open Food Facts: bulk exports | Products | **use** (ODbL accepted, D1) |
| S2 | Open Food Facts: product API | Products | **use** (lookup fallback only) |
| S3 | UPCitemdb (free tier) | Products | **avoid** (owner: skip, D5) |
| S4 | GS1 Canada (ECCnet / Verified by GS1) | Products | **avoid** (paid; note only) |
| S5 | Open Prices (Open Food Facts) | Prices | **use** (thin in Canada; ODbL accepted, D1) |
| S6 | Statistics Canada 18-10-0245-01 | Prices (sanity reference) | **use** |
| S7 | Loblaw banners (PC Express platform) | Retailer | **avoid** (owner, D2) |
| S8 | Sobeys group (Voilà, Sobeys, FreshCo, Foodland) | Retailer | **avoid** (owner, D2) |
| S9 | Metro / Food Basics | Retailer | **avoid** (owner, D2) |
| S10 | Walmart.ca | Retailer | **avoid** (owner confirmed, D2) |
| S11 | Costco.ca | Retailer | **avoid** (owner confirmed, D2) |
| S12 | Longo's | Retailer | **avoid** (owner, D2) |
| S13 | Farm Boy | Retailer | **avoid** (owner, D2) |
| S14 | Giant Tiger | Retailer | **avoid** (owner, D2) |
| S15 | Flipp | Flyer aggregator | **avoid** (no scraping; no partnership for now, D3) |
| S16 | Reebee | Flyer aggregator | **avoid** (same platform as Flipp) |
| S17 | Wikidata: SPARQL query service | Ownership | **use** |
| S18 | Wikidata: dumps | Ownership | **avoid** (too large; S17 covers it) |
| S19 | Wikipedia (REST / Action API) | Ownership, company summaries | **use** |
| S20 | SEC EDGAR (Exhibit 21 subsidiaries) | Ownership | **use** |
| S21 | Corporations Canada (federal corporations) | Ownership (identity check) | **use** (low priority) |
| S22 | OpenCorporates API | Ownership | **avoid** (licence and limits; revisit with D1) |
| S23 | GDELT DOC 2.0 API | Articles | **not in use** since 2027-01-02: S61 took its place (D-209) |
| S24 | Publisher RSS feeds | Articles | **avoid** (all six provisional feeds dropped, P7.4, D-174; allow-list of three domains for GDELT links) |
| S25 | Google News RSS | Articles | **avoid** |
| S26 | NewsAPI (free tier) | Articles | **avoid** |
| S27 | B Corp directory (B Lab) | Ratings evidence | **manual only** (cite per company, D6) |
| S28 | Fairtrade Canada brand finder | Ratings evidence | **manual only** (cite per company, D6) |
| S29 | KnowTheChain benchmarks | Ratings evidence | **manual only** (cite per company, D6) |
| S30 | Ethical Consumer | Ratings evidence | **avoid** (paid; note only) |
| S61 | GDELT Article List, files | Articles | **use** (owner, D-208; D-209) |
| S62 to S76 | 15 other article candidates: GDELT's Web NGrams, news services with a free plan, government news, press releases, Common Crawl | Articles | **avoid** (P7.57) |

This table is mirrored in the `public.sources` table (one row per S-id, joined on `sources_md_id`; seed migration `20261028221731_seed_sources`, D-032). When a verdict or terms check changes here, change the table too, in a new migration.

**Internal sources** (rows in `public.sources` with `access_method = internal` and no S-id; nothing is fetched, so no terms apply):
- `fixture`: the synthetic test source (P2.17).
- `derived`: SQL price rollups computed from other facts (P2.2).
- `sarvis-derived`: derived jobs, `npm run pipeline -- job <name>` (P4.7, D-089). Each job reads our own tables; its runs are `ingestion_runs` rows under this source, one running run per job. Seed migration `20261111131930_seed_sarvis_derived_source`.
- `openrouter`: owns the stored model responses (P7.2).
- `sarvis-ai`: the `source_id` of a fact the AI module makes, `method = ai` (scores, article links; P7.33, D-186).

**Evidence sources** (§8.8) have had rows since P7.33 (migration `20261222020841_evidence_sources`): `wba` S35, `sec-xbrl` S59, `sec-10k` S58, `ghgrp` S32, `npri` S31, `s211-reports` S42, `us-lda` S57, `competition-bureau` S54, `ontario-ohs` S43, `uk-modern-slavery` S48, `cfia-recalls` S37, `openfda-recalls` S38, `sbti` S33. A row's key is the source's `run <key>`. S44 (US DOL) has none, because its licence was never readable.

**What this means for the catalog:**
- **Products and ownership are well covered** by open sources: S1, S5, S17, S19 and S20.
- **Store prices are the gap.**
  - Open Prices holds only **697 CAD prices** in total.
  - StatCan has averages, not store prices.
  - Every Ontario grocer's terms limit their site to "personal, non-commercial use". Several also put bot protection in front of it (Akamai on Loblaw and Sobeys; a "press and hold" challenge on Walmart).
- With every grocer avoided (D2), real store prices come from **users' receipts** (D7; the consent wording is still a Phase 8 task), plus Open Prices.

---

## 2. Products

### S1 Open Food Facts: bulk exports

| Field | Value |
|---|---|
| Provides | Products by barcode: name, brands, quantity, categories, labels, ingredients, nutrition, images, countries sold. |
| Licence | Database: ODbL. Contents: DbCL. Images: CC BY-SA. "You must attribute any public use of the database, or works produced from the database". Share-alike: if you publicly use an adapted version of the database, you must offer that adapted database under the ODbL. Source: https://world.openfoodfacts.org/data (checked 2026-10-26). |
| Terms on automated access | Bulk use is encouraged: apps expecting heavy traffic should "host a local instance and use the daily exports", and large fetches should "download the data as a CSV or JSONL file directly" (https://openfoodfacts.github.io/openfoodfacts-server/api/, checked 2026-10-26). The terms of use have no anti-automation clause (https://world.openfoodfacts.org/terms-of-use, checked 2026-10-26). |
| robots.txt | `static.openfoodfacts.org/robots.txt` disallows `/api`, `/cgi` and `/facets` for `*`. It doesn't block `/data/`, where the exports live. The export URL redirects (302) to `openfoodfacts-ds.s3.eu-west-3.amazonaws.com`, which has no robots.txt (404). Re-checked 2026-10-30 (P3.5): unchanged. |
| Access method | Bulk dump. Nightly JSONL (`openfoodfacts-products.jsonl.gz`), CSV (`en.openfoodfacts.org.products.csv.gz`, "about 0.9 GB compressed, about 9 GB uncompressed"), Parquet on Hugging Face, and daily deltas covering the last 14 days (`/data/delta/index.txt`). |
| Auth | None. |
| Rate limits | None stated for static files. Download once per run on the Actions runner (D-010). Don't store the dump in Supabase. |
| Ontario coverage | Canada filter: **129,088 products** on ca.openfoodfacts.org (2026-10-26). There's no province field, so these are products "sold in Canada", not Ontario specifically. Completeness varies by product. |
| Freshness | Full export nightly; deltas daily. Deltas can't signal deletions, so a periodic full import is needed. |
| Key fields | **`code` (GTIN, key)**, **`product_name` (key)**, **`brands` / `brands_tags` (key)**, **`quantity` (key)**, **`categories_tags` (key)**, `labels_tags`, **`countries_tags` (key; filter)**, `image_url`, **`last_modified_t` (key; change detection)**, `ingredients_text`, `nutriscore_grade`. |
| Est. rows / size | About 129k Canadian products. The dump is several GB, processed on the runner only. A selected-column extract is roughly 0.5–1 KB per row, so about 65–130 MB before indexes. P0.11 must budget this, possibly importing only products with a name and a brand. |
| Verdict | **use**. ODbL share-alike **accepted** (D1): keep OFF-derived tables separable, publish an ODbL extract, and show attribution in the app UI. |
| Pipeline (P3.5) | Source `off`, email User-Agent (P3.1). Reads the CSV export; on 2026-10-30 it was **1.53 GB** compressed (the data page still says ~0.9 GB), tab-separated, 211 columns, no `product_quantity_unit` column (the unit comes from `quantity`, D-057; since P4.6 `parseSize` reads `quantity`, and OFF's number is kept only where it agrees, D-088). Terms re-checked 2026-10-30: no change, so `terms_checked_at` stays 2026-10-26. |
| ODbL extract (P3.8) | Published as `public-exports/odbl/<export id>/` (`products.csv.gz`, plus the Open Prices `stores.csv.gz` and `price_observations.csv.gz`, and a `README.md` naming the ODbL, the sources and the date). Public URL: `<SUPABASE_URL>/storage/v1/object/public/public-exports/odbl/<export id>/<file>`; the latest 2 exports are kept (D-062). |

### S2 Open Food Facts: product API

| Field | Value |
|---|---|
| Provides | Live single-product lookup by barcode. Used for barcodes missing from our S1 import (the legacy `lookup-product` fallback). |
| Licence | Same as S1 (ODbL / DbCL / CC BY-SA). https://world.openfoodfacts.org/terms-of-use (checked 2026-10-26). |
| Terms on automated access | Allowed with an identifying User-Agent: "The User-Agent should be in the form of `AppName/Version (ContactEmail)`". Reads "do not require authentication other than the custom User-Agent". https://openfoodfacts.github.io/openfoodfacts-server/api/ (checked 2026-10-26). |
| robots.txt | `world.openfoodfacts.org` disallows `/api` and `/cgi` for crawlers (`*`). The API docs explicitly invite programmatic API use, so the API is governed by its documented limits. We don't crawl it. |
| Access method | REST API: `GET /api/v2/product/{code}.json?fields=…`. |
| Auth | None for reads (custom User-Agent required). |
| Rate limits | "15 req/min/IP address for all read product queries"; search "10 req/min/IP address". |
| Ontario coverage | Same data as S1, but live. |
| Freshness | Live. |
| Key fields | Same as S1. |
| Est. rows / size | Only cache misses: a few per user scan. Negligible. |
| Verdict | **use** as a fallback in the barcode lookup edge function, with a cache, the User-Agent and the limit above. Never for bulk. |
| In use (P4B.6, D-121) | Edge function `off-lookup`, only after `find_product_by_gtin` misses. `GET /api/v2/product/{EAN-13 or EAN-8}.json?fields=` the 11 fields the mapping reads (a code with a UPC-E form is asked as its 8 digits first, then as the EAN-13; P5B.10), User-Agent `Sarvis/<version> (<contact email>)`, 8 s timeout. At most 10 requests a minute and 1,500 a day across all callers, 10 lookups an hour and 30 a day per caller (a user, or a guest's address; D-148), one call per code at a time, and a miss (or a stored product that stays hidden) isn't asked again for 7 days (`off_lookups`, `off_lookup_calls`, `off_lookup_claim`). A hit is stored by the product writer under source `off-api`, `method = api`, `off@` mapping version, auto-approved like OFF bulk rows; the API's answer is kept in `off_lookups.response` as the raw copy. |

### S3 UPCitemdb (free tier)

| Field | Value |
|---|---|
| Provides | General UPC lookup: title, brand, description, images, offer links. Better on non-food than OFF. |
| Licence | Commercial service: "a limited, non-exclusive, non-transferable and terminable license"; use "solely for Customer's operations". No clause found on caching, storing or republishing. https://www.upcitemdb.com/terms (checked 2026-10-26). |
| Terms on automated access | API use is the intended access. "UPCitemdb reserves the right to refuse connections/traffic without warning" (https://www.upcitemdb.com/terms, checked 2026-10-26). |
| robots.txt | Disallows `/barcode`, `/norob` and `/query` for `*`. Website lookup pages are off-limits; use the API only. |
| Access method | REST API (trial endpoint). |
| Auth | Unknown for the trial endpoint: the rate-limit page doesn't say whether a key is needed. Paid plans use a key. |
| Rate limits | "plan FREE allows total of 100 combined requests per day", search "up to 40 per day", and "limited up to 6 requests per minute", applied per IP. https://www.upcitemdb.com/wp/docs/main/development/api-rate-limits/ (checked 2026-10-26). |
| Ontario coverage | Unknown: global/US-centric, with no Canada filter documented. |
| Freshness | Unknown (not documented). |
| Key fields | `ean`/`upc` (key), `title`, `brand`, `images`. |
| Est. rows / size | At most 100 lookups a day. Negligible. |
| Verdict | **avoid** (owner: skip, D5). The value is low next to OFF, and whether results may be stored and shown is unclear. |

### S4 GS1 Canada (ECCnet Registry / Verified by GS1)

| Field | Value |
|---|---|
| Provides | Authoritative brand-owner product data for Canadian GTINs (ECCnet). |
| Licence | Unknown: no public data licence. Access is by subscription ("Exclusive to GS1 Canada subscribers", per https://www.gs1ca.org/, checked 2026-10-26). |
| Terms on automated access | Unknown: no public API terms. The ECCnet outbound API is subscriber-only (robots.txt disallows `/eccnet-outbound-api/`). |
| robots.txt | Allows `/`; disallows `/eccnet-outbound-api/`, `/registry-documents/`, `/internal/` and more. |
| Access method | Subscriber API / portal. |
| Auth | Subscription login. |
| Rate limits | Unknown (subscriber terms not public). |
| Ontario coverage | National (Canadian GTIN registry). |
| Freshness | Unknown (subscriber product). |
| Key fields | GTIN (key), brand owner, product attributes. |
| Est. rows / size | Unknown (not public). |
| Verdict | **avoid**: paid (CLAUDE.md "free tiers only"). Note only. |

---

## 3. Prices

### S5 Open Prices (Open Food Facts)

| Field | Value |
|---|---|
| Provides | Crowd-sourced price observations (from receipts or shelf photos) with product code, store location (OSM) and date. |
| Licence | ODbL. "Make sure you comply with the OdBL licence, mentioning the source of your data, and ensuring to avoid combining non free data you can't release legally as open data." https://openfoodfacts.github.io/open-prices/guides/data/ (checked 2026-10-26). |
| Terms on automated access | The project offers daily dumps and an API for reuse, with no anti-automation clause (https://openfoodfacts.github.io/open-prices/guides/data/, checked 2026-10-26). |
| robots.txt | `prices.openfoodfacts.org/robots.txt` is empty (200, 0 bytes), so nothing is disallowed. |
| Access method | Bulk dump (daily JSONL: `/data/prices.jsonl.gz`, `/data/locations.jsonl.gz`, `/data/proofs.jsonl.gz`; Parquet on Hugging Face `openfoodfacts/open-prices`). REST API `/api/v1/prices`. |
| Auth | None for reads. |
| Rate limits | Unknown: the guide states none. Use the daily dump, not the API. |
| Ontario coverage | **Very thin.** `GET /api/v1/prices?currency=CAD` reported a total of **697** (2026-10-26), out of 335,980 prices worldwide. Example: Dominion, Mount Pearl, NL. There's no Ontario count without the dump. |
| Freshness | Dumps regenerated daily. Observations are sporadic. |
| Key fields | **`product_code` (GTIN, key)**, **`price` (key)**, **`currency` (key)**, **`date` (key)**, **`price_is_discounted` (key)**, `price_without_discount`, `price_per`, **`location_osm_id` / `location_osm_type` (key)**, `proof_id`, `source`. |
| Est. rows / size | Hundreds of Canadian rows today. Negligible size. |
| Verdict | **use**: free, open and GTIN-keyed (ODbL accepted, D1). Too thin to rely on. Prices from consenting users' receipts may be contributed back (D7). |
| Refresh (P6.7) | Mondays 10:07 UTC, `Pipeline sources`, `--mode full` (the daily dump has no delta), then `price-bounds`. Stale after 15 days. Terms re-checked 2026-12-14: `prices.openfoodfacts.org/robots.txt` is still empty (200, 0 bytes), so nothing is disallowed. |
| Pipeline (P3.9) | Source `open-prices` (D-060). Reads both daily dumps; on 2026-11-03 prices.jsonl.gz was 22.6 MB (340,038 prices, 715 CAD) and locations.jsonl.gz 1.2 MB (7,781 locations, 100 Canadian OSM). Terms re-checked 2026-11-03: robots.txt still empty; the data guide still asks for ODbL compliance and adds "contributing back any product you add using this SDK" (we don't use their SDK). No change, so `terms_checked_at` stays 2026-10-26. Since P3.10a, price URLs are rebuilt from `url_template` `https://prices.openfoodfacts.org/prices/{external_id}` (D-061). |
| ODbL extract (P3.8) | Published as `public-exports/odbl/<export id>/` (`products.csv.gz`, plus the Open Prices `stores.csv.gz` and `price_observations.csv.gz`, and a `README.md` naming the ODbL, the sources and the date). Public URL: `<SUPABASE_URL>/storage/v1/object/public/public-exports/odbl/<export id>/<file>`; the latest 2 exports are kept (D-062). |

### S6 Statistics Canada table 18-10-0245-01 (monthly average retail prices)

| Field | Value |
|---|---|
| Provides | Monthly average retail prices for **110 products** (e.g. "Ground beef, per kilogram") across **13 geographies** (Canada plus provinces/territories, Ontario included): 1,308 series, Jan 2017 – Aug 2026. Source: WDS `getCubeMetadata`, 2026-10-26. |
| Licence | Statistics Canada Open Licence: "use, reproduce, publish, freely distribute, or sell the Information". Attribution: "Source: Statistics Canada, name of product, reference date." (or "Adapted from…"). https://www.statcan.gc.ca/en/terms-conditions/open-licence (checked 2026-10-26). |
| Terms on automated access | WDS is a documented public API, and the Open Licence grants reuse with no anti-automation clause (https://www.statcan.gc.ca/en/terms-conditions/open-licence, checked 2026-10-26). |
| robots.txt | `www150.statcan.gc.ca`: `Crawl-delay: 2` for `*`; disallows internal folders (`/stcsr/`, `/secure/`, …). The `/t1/wds/` API and `/n1/tbl/csv/` downloads aren't disallowed. |
| Access method | WDS REST API (`/t1/wds/rest/…`) or the full-table CSV ZIP. |
| Auth | None. |
| Rate limits | Respect `Crawl-delay: 2`. One request a month is enough. |
| Ontario coverage | Ontario series present (provincial level). Not store-specific. |
| Freshness | Monthly. Latest release 2026-10-07, reference month August 2026 (about 2 months of lag). |
| Key fields | **product name and unit (key)**, **geography (key)**, **reference month (key)**, **value (CAD, key)**, vector id. |
| Est. rows / size | About 220 Ontario + Canada series × monthly values, a few thousand rows. Under 1 MB. |
| Verdict | **use** as a **price-sanity reference** for validation (flag observations far from the Ontario average) and for context in the app. Not a store price. |
| Refresh (P6.7) | Mondays 10:27 UTC, `--mode full` (the cube publishes monthly; a re-run within 12 h is served from the HTTP cache), then `price-bounds`. Stale after 15 days. Terms re-checked 2026-12-14: robots.txt names only scraper bots (none of ours), no rule on `/t1/wds/`. |
| Pipeline (P3.11) | Source `statcan-18100245` (D-063). WDS `getCubeMetadata`, then `getDataFromCubePidCoordAndLatestNPeriods` for the Canada and Ontario series of all 110 products (220 series, 20 per POST, 12 requests a run at 0.5 req/s). On 2026-11-03: cube end 2026-08-01, release 2026-10-07; 25,520 values, none suppressed. Terms re-checked 2026-11-03: the Open Licence page (modified 2025-07-10) and robots.txt (`Crawl-delay: 2`, `/t1/wds/` allowed) are unchanged, so `terms_checked_at` stays 2026-10-26. Attribution: "Source: Statistics Canada, Table 18-10-0245-01, <reference month>." |

---

## 4. Retailers

Common facts:
- Every Ontario grocer below limits its site to **personal, non-commercial use** and forbids copying content without written permission.
- None publishes a product or price API or dataset.
- Several block non-browser clients outright (Akamai "Access Denied"), which per D-002 means **no workaround**.
- Store-specific prices are only shown after you pick a store.

Under CLAUDE.md ("Ask me before using a source whose terms prohibit automated access"), each grocer is listed for your decision in §7.

### S7 Loblaw banners: PC Express platform (Loblaws, No Frills, Fortinos, Zehrs, Real Canadian Superstore)

| Field | Value |
|---|---|
| Provides | Online catalogue per store: product tiles with name, brand, size, price, sale/"was" price, PC Optimum member price, unit price. The legacy worker read this (see `docs/legacy/CATALOG_REVIEW.md`). Online "prices … reflect the in-store prices of the selected store". |
| Licence | Proprietary. "Loblaws Inc. ("LINC") … are pleased to provide this mobile application or website (the "Application") for your personal, non-commercial use." Effective December 1, 2023. https://www.loblaws.ca/en/termsofuse (checked 2026-10-26; the same "Terms of use and PC Express terms and conditions" cover the PC Express banners). |
| Terms on automated access | No explicit robot clause. "you may not copy Proprietary Materials for commercial use", and "we routinely monitor the Application for suspicious activity" (same URL, checked 2026-10-26). Corporate site: "you may not copy material from this site for commercial use" (https://www.loblaw.ca/en/legal/, checked 2026-10-26). |
| robots.txt | Identical for loblaws.ca, nofrills.ca, fortinos.ca, zehrs.ca and realcanadiansuperstore.ca: `*` disallows `/cart/`, `/checkout/`, `/account/` and `/collections-id/` only. A sitemap is listed. pcexpress.ca returned 404 for robots.txt. The loblaws.ca sitemap has 1,592 URLs, all category/help pages and **0 product pages**. |
| Access method | HTML pages rendered client-side, plus an undocumented internal Next.js data route (what legacy used). No public API. |
| Auth | None to browse. Store selection by cookie. |
| Rate limits | Unknown: not published. In practice Akamai bot protection blocked the legacy worker in 7 of 12 jobs. |
| Ontario coverage | High: these banners run many Ontario stores, with per-store pricing. |
| Freshness | Live; prices change weekly or more often. |
| Key fields | store id (key), product id / article number (key), name, brand, package size, regular / sale / member price (key), unit price, promo end date. **No GTIN in listing tiles** (legacy: 0 of 96). |
| Est. rows / size | Unknown (no product sitemap). Tens of thousands of SKUs per banner, per store. |
| Verdict | **avoid** (owner decision D2, 2026-10-26): personal, non-commercial terms. No scraping and no workaround (D-002). Revisit only through written permission or a partnership. |

### S8 Sobeys group: Voilà, Sobeys, FreshCo, Foodland

| Field | Value |
|---|---|
| Provides | Voilà is the group's online grocery store in Ontario (catalogue and prices). sobeys.com, freshco.com and foodland.ca are banner sites (flyers, stores). |
| Licence | Proprietary. Voilà: "Your use of the Services is limited to personal and non-commercial use only, unless other use by you is specifically permitted by Sobeys in writing … you are not permitted to copy, modify, reuse, transmit, distribute or re-post any of the content displayed". https://voila.ca/content/terms-and-conditions--conditions-generales (checked 2026-10-26). |
| Terms on automated access | Voilà: no explicit robot clause; the copy/reuse ban above applies. sobeys.com / freshco.com / foodland.ca: **unknown**. Their terms couldn't be read because they returned Akamai "Access Denied" (403) to a plain request even for robots.txt, and the sobeys.com terms URL tried returned 404. |
| robots.txt | voila.ca: `*` disallows `/api/`, `/events/`, `/sso-login` and `/content/dp`; sitemap listed. sobeys.com, freshco.com, foodland.ca: **robots.txt itself blocked** (403 Access Denied, Akamai). |
| Access method | Voilà: HTML pages plus internal `/api/` (disallowed). Banner sites: HTML. No public API. |
| Auth | None to browse (Voilà needs a postal code / store for pricing). |
| Rate limits | Unknown: not published. Akamai blocks plain clients on three banner sites. |
| Ontario coverage | High: Voilà serves much of the GTA. FreshCo and Foodland have Ontario stores. Sobeys also owns Longo's and Farm Boy (see S12, S13). |
| Freshness | Live. |
| Key fields | product id (key), name, brand, size, price (key), promo (key), store/region (key). GTIN availability unknown (not inspected). |
| Est. rows / size | Unknown (not inspected; would need scraping). |
| Verdict | **avoid** (owner decision D2, 2026-10-26): personal, non-commercial terms. No scraping and no workaround (D-002). Revisit only through written permission or a partnership. |

### S9 Metro / Food Basics

| Field | Value |
|---|---|
| Provides | Online catalogue and flyers with prices per store (metro.ca; foodbasics.ca). |
| Licence | Proprietary. "Use of our Site is limited to personal, non-commercial use." "Any unauthorized use of the content of this Site, including any reproduction, distribution or redistribution … or downloading is prohibited without the prior written authorization of Metro." https://www.metro.ca/en/terms-of-use and https://www.foodbasics.ca/legal-notice (checked 2026-10-26; same text). |
| Terms on automated access | No explicit robot clause. The reproduction ban above applies (same URL, checked 2026-10-26). metro.ca returned 403 to a non-browser fetch of the terms page (bot protection). |
| robots.txt | Both disallow account/cart/checkout, plus `*page=*`, `*store_code=*`, `*keywords=*`, `*filter=*` and `*categories=*`. So **paginated listings and store-specific URLs are disallowed**. Sitemaps listed. |
| Access method | HTML. No public API. |
| Auth | None to browse. |
| Rate limits | Unknown: not published. Bot protection on metro.ca. |
| Ontario coverage | High (Metro and Food Basics both have many Ontario stores). |
| Freshness | Live; weekly flyers. |
| Key fields | product id (key), name, brand, size, price (key), store (key). GTIN: unknown (not inspected). |
| Est. rows / size | Unknown (not inspected). |
| Verdict | **avoid** (owner decision D2, 2026-10-26): personal, non-commercial terms. No scraping and no workaround (D-002). Revisit only through written permission or a partnership. |

### S10 Walmart.ca

| Field | Value |
|---|---|
| Provides | Online grocery and general merchandise with prices. |
| Licence | Unknown: the Canadian terms page couldn't be found. `/en/help/terms-of-use` says "This page no longer exists" and `/en/terms-of-use` returns 404 (checked 2026-10-26). Third-party summaries of walmart.com's (US) terms report an explicit ban on robots, spiders and scraping. That isn't verified for walmart.ca. |
| Terms on automated access | Unknown (as above). A non-browser fetch got a "Verify Your Identity … press and hold" bot challenge (PerimeterX-style), i.e. active bot protection. |
| robots.txt | `*` disallows `/search/*`, `/ws/*`, `/en/ip/*` (product pages; `/en/ip/*/*` allowed), cart and account. Sitemaps for categories and brands. |
| Access method | HTML behind a bot challenge. No public API for prices. |
| Auth | None to browse. |
| Rate limits | Unknown: not published. Bot challenge. |
| Ontario coverage | High (many Ontario stores). |
| Freshness | Live. |
| Key fields | product id (key), name, brand, price (key), store (key). |
| Est. rows / size | Unknown (not inspected). |
| Verdict | **avoid** (owner confirmed, D2): active bot challenge (D-002), and the terms couldn't be confirmed. |

### S11 Costco.ca

| Field | Value |
|---|---|
| Provides | Online product catalogue with prices (warehouse prices differ). |
| Licence | Proprietary. "TERMS AND CONDITIONS OF USE, JUNE 1, 2024". https://www.costco.ca/terms-and-conditions-of-use.html (checked 2026-10-26). |
| Terms on automated access | **Explicitly prohibited:** "(f) use of any data mining, bots, spiders, automated tools or similar data gathering and extraction methods … to scrape or collect any information from the Sites", and "(d) the collection, use or disclosure of any product listings, prices or descriptions". Same URL, checked 2026-10-26. |
| robots.txt | `*` disallows account, checkout and error views, plus `/*?*pageSize=*` and `/*?*sortBy=*`. |
| Access method | HTML. No public API. |
| Auth | Membership for purchases; browsing is open. |
| Rate limits | Unknown: not published. |
| Ontario coverage | Medium (a few dozen large warehouses; bulk sizes). |
| Freshness | Live. |
| Key fields | item number (key), name, price (key). |
| Est. rows / size | Unknown (not inspected). |
| Verdict | **avoid** (owner confirmed, D2): the terms explicitly ban bots and collecting prices. |

### S12 Longo's

| Field | Value |
|---|---|
| Provides | Online grocery and flyers (GTA). |
| Licence | Proprietary. "Your use of the Services is limited to personal and non-commercial use only, unless other use by you is specifically permitted by Longo's in writing … you are not permitted to copy, modify, reuse, transmit, distribute or re-post any of the content displayed". https://www.longos.com/terms-of-service/ (checked 2026-10-26). |
| Terms on automated access | No explicit robot clause. The copy/reuse ban above applies (same URL, checked 2026-10-26). |
| robots.txt | **Blocked**: robots.txt returned 403 Akamai "Access Denied" to a plain request. The site opened normally in a browser. |
| Access method | HTML. No public API. |
| Auth | None to browse. |
| Rate limits | Unknown: not published. Akamai blocks plain clients. |
| Ontario coverage | GTA only (a few dozen stores). |
| Freshness | Live. |
| Key fields | product id (key), name, price (key), store (key). |
| Est. rows / size | Unknown (not inspected). |
| Verdict | **avoid** (owner decision D2, 2026-10-26): personal, non-commercial terms. No scraping and no workaround (D-002). Revisit only through written permission or a partnership. |

### S13 Farm Boy

| Field | Value |
|---|---|
| Provides | Weekly flyer specials and store info (Ontario). No full online catalogue with prices was seen on the home page. |
| Licence | Proprietary. "Your use of the Services is limited to personal and non-commercial use only, unless other use by you is specifically permitted by Farm Boy in writing … you are not permitted to copy, modify, reuse, transmit, distribute or re-post any of the content displayed". https://www.farmboy.ca/terms-conditions/ (checked 2026-10-26). |
| Terms on automated access | No explicit robot clause. The copy/reuse ban above applies (same URL, checked 2026-10-26). |
| robots.txt | `*` allows most pages with **`Crawl-delay: 10`**; disallows `/wp-admin/` and WooCommerce paths. Sitemap listed. |
| Access method | HTML (WordPress / WooCommerce). |
| Auth | None. |
| Rate limits | `Crawl-delay: 10` (robots.txt). |
| Ontario coverage | Medium (Ontario-only chain). |
| Freshness | Weekly flyer. |
| Key fields | product name, price (key), flyer dates (key). |
| Est. rows / size | Flyer items only: about 100 a week (estimate from a typical flyer, not measured). |
| Verdict | **avoid** (owner decision D2, 2026-10-26): personal, non-commercial terms. No scraping and no workaround (D-002). Revisit only through written permission or a partnership. |

### S14 Giant Tiger

| Field | Value |
|---|---|
| Provides | Online store (Shopify) with prices, including some grocery. |
| Licence | Proprietary. "intended to be for your personal, non-commercial use only"; content "may not be copied (except for viewing of this website pursuant to these terms) … without prior express written permission from Giant Tiger". https://www.gianttiger.com/policies/terms-of-service (checked 2026-10-26; no effective date shown). |
| Terms on automated access | No explicit robot clause. The copy ban above applies (same URL, checked 2026-10-26). |
| robots.txt | Shopify default plus extras: `*` disallows admin, cart, checkout, account, sorted/filtered collection URLs and `/policies/`. |
| Access method | HTML (Shopify). No documented public API. |
| Auth | None. |
| Rate limits | Unknown: not published. |
| Ontario coverage | Medium (many Ontario stores; online prices may not match store prices; unverified). |
| Freshness | Live. |
| Key fields | product handle/id (key), title, price (key). |
| Est. rows / size | Unknown (not inspected). |
| Verdict | **avoid** (owner decision D2, 2026-10-26): personal, non-commercial terms. No scraping and no workaround (D-002). Revisit only through written permission or a partnership. |

### S15 Flipp (flyer aggregator)

| Field | Value |
|---|---|
| Provides | Digital weekly flyers for most Canadian grocers, by postal code. Item-level prices for promoted items. |
| Licence | Unknown: Flipp's terms page couldn't be found. `flipp.com/en-ca/terms-of-use` showed an error page and `/en-ca/terms` redirected to the flyer home page (checked 2026-10-26). Flyer content belongs to the retailers. |
| Terms on automated access | Unknown (as above). No public API documented. |
| robots.txt | `*` disallows `/fr-ca/browser/`, many French flyer paths and item paths `/*-*/*-*/item/45*`; Baiduspider is fully disallowed. |
| Access method | Client-rendered web app plus undocumented internal APIs. No public API. |
| Auth | None to browse. |
| Rate limits | Unknown: not published. |
| Ontario coverage | High for promoted items across most chains. Not full catalogues. |
| Freshness | Weekly (flyer cycle). |
| Key fields | merchant (key), flyer validity dates (key), item name, sale price (key), postal-code region (key). No GTIN. |
| Est. rows / size | Unknown: thousands of items a week across Ontario chains (estimate, not measured). |
| Verdict | **avoid** (owner decision D3): no scraping. A data partnership isn't being pursued for now. |

### S16 Reebee (flyer aggregator)

| Field | Value |
|---|---|
| Provides | Digital flyers (Canada). |
| Licence | Unknown: terms not found. reebee.com serves **the same robots.txt as flipp.com** (byte-identical, 987 bytes), so it appears to run on the Flipp platform. |
| Terms on automated access | Unknown (as above). |
| robots.txt | Identical to S15. |
| Access method | Web app (same platform as S15). |
| Auth | None to browse. |
| Rate limits | Unknown: not published. |
| Ontario coverage | Unknown: assumed to overlap with Flipp. |
| Freshness | Weekly. |
| Key fields | Same as S15. |
| Est. rows / size | Unknown (not inspected). |
| Verdict | **avoid**: it duplicates S15, which is avoided (D3). |

---

## 5. Ownership

### S17 Wikidata: SPARQL query service

| Field | Value |
|---|---|
| Provides | Brand → owner company → parent chains with dates: P127 owned by, P749 parent organization, P355 subsidiary, P1830 owner of, P580/P582 start/end qualifiers, P571 inception. Stable QIDs, external IDs (e.g. P1320 OpenCorporates, P5531 SEC CIK) and official websites. |
| Licence | CC0: "All structured data … is released into the public domain". https://www.wikidata.org/wiki/Wikidata:Licensing (checked 2026-10-26). |
| Terms on automated access | Allowed within limits: "One client (user agent + IP) is allowed 60 seconds of processing time each 60 seconds", "limited to 5 parallel queries per IP", and "Clients who don't comply with the User-Agent policy may be blocked completely". https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual (checked 2026-10-26). User-Agent policy: "Scripts should use an informative User-Agent string with contact information, or they may be blocked without notice" (https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy, checked 2026-10-26). |
| robots.txt | `query.wikidata.org` disallows `/sparql` and `/bigdata` for crawlers. That stops indexing; the documented query service is meant for programmatic use under the limits above. `www.wikidata.org` disallows `/w/` and `/api/` for crawlers. |
| Access method | SPARQL endpoint (`https://query.wikidata.org/sparql`, GET for small queries, POST for large); entity JSON for single items. |
| Auth | None (informative User-Agent required). |
| Rate limits | 60 s of query time per minute per client; 5 parallel per IP; 30 errors/min; 60 s timeout per query; 429 with `Retry-After`. |
| Ontario coverage | Global. Good for multinationals; patchy for small Canadian brands. |
| Freshness | Live (edits appear within minutes). |
| Key fields | **QID (key)**, **label / aliases (key)**, **P127 / P749 / P355 edges (key)**, **P580 / P582 dates (key)**, P17 country, P856 website, P1320 / P5531 cross-IDs. |
| Est. rows / size | Targeted queries for brands matched from S1 brand strings: a few thousand items and edges. Under 5 MB. |
| Verdict | **use**: the main ownership source (PLAN Phase 3). |
| robots.txt exemption (D-065) | `https://query.wikidata.org/sparql` is a documented API endpoint (https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual) that robots.txt disallows for crawlers. The owner approved skipping the robots check for this prefix only (2026-11-03). Rate limit, User-Agent and 429 handling still apply. |
| Pipeline (P3.12) | Source `wikidata` (D-065). It reads the OFF brand strings (`public.off_brand_strings()`, 19,376 on 2026-11-03), matches ≤ 50 per SPARQL POST, then walks P127/P749 owners up to 5 hops, one query at a time, with a 75 s timeout. Sample of 100 brand items: 18 requests, 147 companies, 100 brands, 93 brand edges, 110 company edges. Terms re-checked 2026-11-03: the query-service limits (60 s per 60 s per client, 5 parallel, 30 errors/min, 429 + Retry-After, User-Agent policy) and robots.txt (`/sparql` and `/bigdata` disallowed for `*`) are unchanged, so `terms_checked_at` stays 2026-10-26. |
| Pipeline (P3.12a) | `wikidata@1.1.0` (D-066). A match batch also asks for the P31/P452 classes it hasn't seen this run (≤ 200 per query, cached per run). The subclass walks were first inside the match query, which then took up to 43 s and drew HTTP 429s on 3 of 4 runs. Sample of 100: 27 requests, about 3 to 4 minutes, no 429. Expect about 2× the P3.12 requests at full scale (P3.13). |
| Pipeline (P3.13) | `wikidata@1.4.0` (D-067), `--mode full`: 19,345 strings in 387 match batches plus 710 entities requests, about 1 h 40 min per run at one query at a time. The first full run drew a 429 with no usable `Retry-After` after ~340 queries; the source now waits up to 5 min for a `Retry-After` (60 s without one), and the next three full runs drew no further 429 stop. 1,890 strings matched (1,759 items). A re-run within 12 h is mostly served from the HTTP cache. |
| Refresh (P6.8) | `Pipeline sources`, `--mode full`, then `job defunct-owners` and `chain derived`; by dispatch only until P6.18 fixed what the first full run got wrong and added the cron (the 2nd of each month, 10:07 UTC). The 2026-12-14 dispatch took 152 min on the runner (1,445 requests, 16 HTTP 429s at `Retry-After` 120 s, 25 HTTP 5xx retried), so the timeout is 300 minutes. Stale after 62 days once scheduled. The ownership stop rule (D-157) fails a run before it ends more than 25 approved edges of a table. Its HTTP cache is kept under its own key (`wikidata-http-`). Terms re-checked 2026-12-14: the query limits (60 s of query time per 60 s per client, 5 parallel per IP, 30 errors/min, 60 s timeout, 429 + `Retry-After`), the User-Agent policy and robots.txt (`/sparql`, `/bigdata` disallowed for `*`; exempt, D-065) are unchanged. New: WDQS v2 is live, and v1 is kept "through June 2027" but may degrade "starting in February 2027"; P6.17 (D-163) moved the source to v2 (`query-next.wikidata.org/sparql`, same robots rule and exemption, limits about 240 requests a minute): the queries use no Blazegraph-only features and give the same rows; v1 stays reachable through June 2027. |
| Long-tail rule (P6.18) | `wikidata@1.8.0` (D-158, D-159): no pick for a string on fewer than 3 products; under 20 products a lone (`single`) pick also needs a grocery, food or consumer-goods class or industry. OFF brands are reused only by the item's label, never renamed. **Scheduled** from P6.18: the 2nd of each month, 10:07 UTC. First run under it (dispatch 49411135912, `ingestion_runs` 8ae673d0, after the P6.8 corrections): 20,189 strings, 540 matched (494 items), 1,443 dropped by the rule; 1,935 records, 0 inserted, 0 updated; 15.9 min with the same-day HTTP cache. An earlier dispatch (49406971336) failed at its 96th raw file on one Storage upload `fetch failed` (P6.19). |

### S18 Wikidata: dumps

| Field | Value |
|---|---|
| Provides | The full Wikidata graph (JSON/RDF). |
| Licence | CC0 (as S17). |
| Terms on automated access | Bulk download is the intended use of dumps.wikimedia.org: the WDQS manual points there for loading all of Wikidata (https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual, checked 2026-10-26). |
| robots.txt | Not fetched. Not needed: dumps are plain file downloads, and this source is avoided. |
| Access method | Bulk dump. |
| Auth | None. |
| Rate limits | Download bandwidth only (not checked). |
| Ontario coverage | Global. |
| Freshness | Weekly dumps (not checked). |
| Key fields | Same as S17. |
| Est. rows / size | Over 100 GB uncompressed (estimate). Far beyond a free Actions runner's working budget and the D-010 plan. |
| Verdict | **avoid**: S17 targeted queries cover our needs. Revisit only if SPARQL limits bite. |

### S19 Wikipedia (REST / Action API)

| Field | Value |
|---|---|
| Provides | Company summaries, infobox facts (owner, parent, subsidiaries) and links for the company page. Fallback evidence for ownership. |
| Licence | Text under CC BY-SA 4.0 (and GFDL): "To re-distribute text on Wikipedia in any form, provide credit to the authors" via "a hyperlink … or URL to the page". https://en.wikipedia.org/wiki/Wikipedia:Copyrights (checked 2026-10-26). |
| Terms on automated access | Allowed with etiquette: "There is no hard speed limit on read requests, but be considerate and try not to take a site down"; send requests serially; "you should use the `maxlag` parameter" for non-interactive tasks; cache. https://www.mediawiki.org/wiki/API:Etiquette (checked 2026-10-26). User-Agent policy as S17. |
| robots.txt | Crawlers are disallowed from `/w/` and `/api/` (API use is governed by API etiquette, not crawling rules). Article pages are allowed. Re-checked 2026-11-04 (P3.14): unchanged (`User-agent: *` … `Disallow: /w/`, `Disallow: /api/`). |
| Access method | REST API (`/api/rest_v1/page/summary/{title}`) and Action API. |
| Auth | None (informative User-Agent required). |
| Rate limits | No hard read limit; serial requests, `maxlag`, cache. |
| Ontario coverage | Good for large companies; thin for small Ontario brands. |
| Freshness | Live. |
| Key fields | page title (key), summary extract, page URL (key; attribution), revision id (key; provenance). |
| Est. rows / size | One summary per company: a few thousand rows of about 1–2 KB. A few MB. |
| Verdict | **use**: attribution and a link back are shown in the app. |
| robots.txt exemption (D-065, D-071) | `https://en.wikipedia.org/w/api.php` is the documented Action API (https://www.mediawiki.org/wiki/API:Etiquette), under the `/w/` that robots.txt disallows for crawlers. The check is skipped for this prefix only, under the D-065 rule. Rate limit (1 req/s, serial), User-Agent, `maxlag` and 429 handling still apply. |
| Pipeline (P3.14) | Source `wikipedia`, `wikipedia@1.0.0`. Action API, not the REST summary endpoint: one query takes up to 50 titles (revision check) or 20 (intro extracts), which the etiquette page asks for ("`titles=PageA\|PageB\|PageC`, instead of making a new request for each title"), and only the Action API honours `maxlag`. Summary = the lead's first paragraph, ≤ 1,000 characters (D-071). Terms re-checked 2026-11-04: no change, so `terms_checked_at` stays 2026-10-26. |
| Refresh (P6.8) | Mondays 10:47 UTC, `Pipeline sources`, `--mode full`: revision checks of 50 titles, extracts only for changed pages. Stale after 15 days. Terms re-checked 2026-12-14: API:Etiquette unchanged (no hard read limit, serial requests, `maxlag`, informative User-Agent); robots.txt still disallows `/w/` and `/api/` for `*` (the Action API is exempt, D-065, D-071). New in 2026: "Wikimedia APIs/Rate limits" gives an unauthenticated client with a compliant User-Agent 200 requests a minute (10 for an IP-only client) and asks for 3 or fewer concurrent requests; at one request a second, serially, we are within it. Nothing requires a login or key. |

### S20 SEC EDGAR (Exhibit 21 subsidiary lists)

| Field | Value |
|---|---|
| Provides | Annual 10-K filings of US-listed companies. Exhibit 21 lists subsidiaries (e.g. food multinationals that own brands sold in Ontario). |
| Licence | Public filings: "Anyone can access and download this information for free." https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data (checked 2026-10-26). |
| Terms on automated access | Allowed under the Fair Access policy: "Current max request rate: 10 requests/second", and "Please declare your user agent in request headers" (same URL, checked 2026-10-26; re-checked 2026-11-04 in P3.16, unchanged). |
| robots.txt | `www.sec.gov` disallows only site-framework folders (`/core/`, `/profiles/`, READMEs). `/Archives/` and `data.sec.gov` APIs aren't disallowed. |
| Access method | REST JSON (`data.sec.gov/submissions/CIK##########.json`) plus filing archives (`/Archives/edgar/…`). |
| Auth | None (declared User-Agent required). **Measured 2026-11-04 (P3.16, D-074):** a User-Agent containing a URL gets 403 "Request Rate Threshold Exceeded" on the first request; `Sarvis/<version> (<email>)` works, so the source sends no repo URL (`contact: email_only`). |
| Rate limits | 10 requests/second maximum (we'd stay at about 1/s per CLAUDE.md). |
| Ontario coverage | Only US-listed parents (many large CPG owners). Not Canadian-only companies. |
| Freshness | Annual (10-K cycle). |
| Key fields | **CIK (key)**, company name (key), filing accession number and date (key; provenance), Exhibit 21 subsidiary names (key) and jurisdictions. |
| Est. rows / size | About 50–100 parent companies × tens to hundreds of subsidiaries each. Under 5 MB. |
| Verdict | **use**: authoritative evidence for parent → subsidiary edges. Exhibit 21 is free text, so parsing goes to the review queue. |
| Refresh (P6.7) | The 1st of each month, 10:07 UTC, `--mode full`; an exhibit already stored by a completed run isn't fetched again. Stale after 62 days. Needs `PIPELINE_CONTACT_EMAIL` (declared User-Agent, SEC Fair Access policy). Terms: not re-fetched on 2026-12-14, because `www.sec.gov` answers a request without a declared User-Agent with the rate-limit page; the Fair Access policy text of 2026-11-04 stands, and the first dispatch is the check. |

### S21 Corporations Canada: federal corporations open data

| Field | Value |
|---|---|
| Provides | Federal corporations (CBCA, not-for-profits, co-ops), active and inactive, from Innovation, Science and Economic Development Canada. Useful to confirm a Canadian company's legal name and status. |
| Licence | "Open Government Licence – Canada": "worldwide, royalty-free, perpetual, non-exclusive licence to use the Information … including for commercial purposes". Attribution: "Contains information licensed under the Open Government Licence – Canada." https://open.canada.ca/en/open-government-licence-canada (checked 2026-10-26). Dataset: https://open.canada.ca/data/en/dataset/0032ce54-c5dd-4b66-99a0-320a7b5e99f2 (checked 2026-10-26). |
| Terms on automated access | Licensed open data for download. The Open Government Licence – Canada has no anti-automation clause (https://open.canada.ca/en/open-government-licence-canada, checked 2026-10-26; re-read 2026-11-04 for P3.18, unchanged). |
| robots.txt | `open.canada.ca`: `Crawl-delay: 20`; disallows framework folders only. `ised-isde.canada.ca` sets crawl delays for named bots only. |
| Access method | Bulk CSV (four subsets, EN/FR) plus an API (documented separately). The dataset page links the files on a CloudFront host, `d4bf66bykfyaf.cloudfront.net` (checked 2026-11-04). Its robots.txt answers 403, which RFC 9309 treats as no restrictions; the pipeline keeps the 20 s delay anyway. |
| Auth | None for the CSVs. API auth unknown (not checked: low priority). |
| Rate limits | Respect `Crawl-delay: 20`; bulk files only. |
| Ontario coverage | Federal corporations only (excludes Ontario-incorporated companies and financial institutions). |
| Freshness | "Files are typically updated daily." |
| Key fields | Confirmed 2026-11-04 (all four English files share them): Corporation number, Business number (BN), Corporate name - form 1, Corporate name - form 2, Governing legislation, Status, Status Detail, Anniversary date, Year of last annual filing, Date of last annual meeting, Street, Street 2, City/town, Province/territory, Country, Postal code, Minimum number of directors, Maximum number of directors. UTF-8 with a BOM, RFC 4180 quoting, no line breaks inside fields. The number has no check-digit hyphen or leading zero: `126764` is shown as `012676-4` on the Corporations Canada page. One corporation's page: `https://ised-isde.canada.ca/cc/lgcy/fdrlCrpDtls.html?p=0&corpId=<number>`. |
| Est. rows / size | Measured 2026-11-04: active CBCA 645,496 rows (104 MB), active other 51,319 (9 MB), inactive CBCA 837,960 (159 MB), inactive other 42,890 (9 MB). P3.18 reads the two active files and stores only matches: 20 of 160 Canadian companies (D-075). |
| Verdict | **use**, low priority: an identity check, not an ownership graph. |
| Refresh (P6.7) | The 1st of each month, 10:37 UTC, `--mode full`. Stale after 62 days. The runner downloads the 113 MB once a month and does **not** `actions/cache` it: GitHub evicts caches unused for 7 days, so a monthly job would never hit it. Terms re-checked 2026-12-14: `ised-isde.canada.ca` robots.txt sets crawl delays for named bots only; the pipeline keeps its 20 s delay. |

### S22 OpenCorporates API

| Field | Value |
|---|---|
| Provides | Global company registry records, some ownership/control statements. |
| Licence | "the share-alike attribution Open Database Licence". Free accounts only "if you are going to be using the data in an open data project or product". Paid accounts "remove the OpenCorporates share-alike restrictions". https://api.opencorporates.com/documentation/API-Reference (checked 2026-10-26). |
| Terms on automated access | API use with a token: "An API key is required in order to use the OpenCorporates API." (https://api.opencorporates.com/documentation/API-Reference, checked 2026-10-26). |
| robots.txt | Disallows `/data`, `/officers`, `/search`, `/statements`, `/networks`, pagination; GPTBot fully disallowed. |
| Access method | REST API (token). |
| Auth | API token. |
| Rate limits | Default "up to 200 requests per month, and 50 requests per day". |
| Ontario coverage | Includes Ontario and federal registries. |
| Freshness | Varies by registry (not checked). |
| Key fields | jurisdiction code + company number (key), name, status. |
| Est. rows / size | Capped by 200 requests a month. Negligible. |
| Verdict | **avoid** for now: the limits are too low and the free tier needs an open licence. Revisit if D1 makes the catalog open (ODbL) anyway. |

---

## 6. Ratings evidence and articles

### S23 GDELT DOC 2.0 API

| Field | Value |
|---|---|
| Provides | Searchable index of worldwide online news: article URL, title, date, source, language and country, with theme filters (e.g. labour, environment). Gives links; we don't store full text. |
| Licence | "all datasets released by the GDELT Project are available for unlimited and unrestricted use for any academic, commercial, or governmental use of any kind without fee"; "any use or redistribution of the data must include a citation to the GDELT Project and a link to this website". https://www.gdeltproject.org/about.html (checked 2026-10-26). |
| Terms on automated access | Allowed: "unlimited and unrestricted use" (https://www.gdeltproject.org/about.html, checked 2026-10-26). |
| robots.txt | `www.gdeltproject.org` disallows `/data/` only. `api.gdeltproject.org/robots.txt` returns 404, so there are no restrictions. |
| Access method | REST API (`api.gdeltproject.org/api/v2/doc/doc?query=…&mode=ArtList&format=json`). |
| Auth | None. |
| Rate limits | Stated by the API itself in its 429 answer (read 2026-12-21): "Please limit requests to one every 5 seconds or contact [the maintainer] for larger queries. All high-traffic users should switch to our ngrams dataset". The blog says "Our APIs are rate limited to protect the underlying ElasticSearch clusters" and points heavy users to the Web NGrams 3.0 dataset (https://blog.gdeltproject.org/ukraine-api-rate-limiting-web-ngrams-3-0/, read 2026-12-15). **Sarvis uses at most 1 request per 5 seconds**, backs off on 429 and caches. |
| Ontario coverage | Global news including Canadian outlets (`sourcecountry:` filter). |
| Freshness | Updated continuously. Searches cover a rolling **3 months** (https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/), so a scheduled job must collect regularly or miss items. |
| Key fields | **article URL (key)**, **title (key)**, **seendate (key)**, domain/source (key), language, sourcecountry. |
| Confirmed live (2026-12-21) | `maxrecords` 250; FIPS codes in `sourcecountry`; `startdatetime` and `enddatetime`; `sort=HybridRel`; no match is `{}`; a refused query is a sentence with HTTP 200. `mode=TimelineVolRaw` gives the total per day in `norm`. |
| Condition (2026-12-21) | **Thin:** its index held 59,000 to 175,000 articles a day in late September and mid-October, but only 1,500 to 9,000 since 5 December, and none on 18 of the 89 days. **Overloaded:** it refused most requests with a 429 however far apart they were, and at times answered from a sliver of its index with a normal HTTP 200. The source checks its coverage first (D-191). |
| Measured again (2026-12-30, P7.45) | **Back, but not steady.** 56,000 to 168,000 articles a day since 27 December, after 1,500 to 10,300 on most days from 5 December. **Holes stay:** all 81 days that both measurements cover have the same count, and 18 of the 89 days still have none. Still overloaded: 27 answers of 429 in one run. The numbers are under this table. |
| Connections (2026-12-30, P7.56) | GDELT takes about 9 to 12 seconds to open a TLS connection (its website: 0.2), so `run gdelt` allows 30 instead of Node's 10 (D-204). The same 10 companies, twice on one day: 34 failed connections and 38 minutes with 10 seconds, 1 and 28 minutes with 30. 17.5 of those 28 were waits after a 429 (31 of them), which GDELT decides. |
| All 40 scored companies (2026-12-30, P7.26) | `run gdelt --mode full` took four starts and 2.5 hours, waited after 134 answers of 429, and reached 35 companies. GDELT ended three of the starts; our own machine ran out of memory in the other. Each start goes on only thanks to the day's HTTP cache, and always in the same order, so the last ones are never asked: Restaurant Brands, Magnum, Nature's Path, Nortera, Keurig Dr Pepper. 2,358 articles returned, 352 kept for 26 companies; 9 companies have none, 8 of them Canadian. **One article in three months is from an allow-listed domain** (`cbc.ca`, and it only mentions Costco). |
| Re-read 2026-12-15 | **Attribution:** "any use or redistribution of the data must include a citation to the GDELT Project and a link to this website (https://www.gdeltproject.org/)" (https://www.gdeltproject.org/about.html). No exact wording is set: the app shows "News links: GDELT Project" with that link on the articles section and the method page. **Limits** (https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/, dated 2017, so confirm on the first run): `maxrecords` up to 250 (default 75) in ArtList mode; `timespan` or start/end within the last 3 months, minimum 15 minutes; `sourcecountry` takes a name or FIPS code; `sourcelang` takes a language name. |
| Est. rows / size | Matched articles only: about 10–50 per company per quarter × a few thousand companies. Tens of MB at most; a retention cap is needed (P0.11). |
| Verdict | **use**: the main article discovery feed (Phase 7), with relevance and good/bad tagging into the review queue. Kept as it is after the second measurement; a second source is researched beside it (owner, 2026-12-30, D-203). That research chose GDELT's own file list, S61 (owner, 2027-01-01, D-208). **Out of use since 2027-01-02:** the files found no less for any company (P7.60, D-209). Its `sources` row is disabled; its links and its code stay. |

**GDELT measured twice** (`run gdelt --sample 10 --dry-run`; both windows are 89 days)

| | 2026-12-21 (P7.23) | 2026-12-30 (P7.45) |
|---|---|---|
| Days with no article | 19 (P7.23 said 18: it counted 22 December too) | 18 |
| Days under 10,000 articles | 30 | 34 |
| Days with 10,000 to 50,000 | 18 | 19 |
| Days over 50,000 | 22 | 18 |
| Last full days | 2,854 (19 Dec), 3,518 (20 Dec), 6,528 (21 Dec) | 56,382 (27 Dec), 133,909 (28 Dec), 168,486 (29 Dec) |

Articles kept per company, and how many of them are from 5 December or later:

| Company | 2026-12-21 | 2026-12-30 |
|---|---|---|
| Costco | 50 (5) | 50 (25) |
| Coca-Cola | 50 (1) | 50 (10) |
| Lindt | 13 (0) | 8 (1) |
| Hershey | 8 (0) | 8 (1) |
| Mondelez | 8 (0) | 4 (0) |
| Saputo | 3 (0) | 2 (0) |
| Empire | 2 (0) | 2 (0) |
| Metro | 2 (0) | 0 |
| Agropur | 0 | 0 |
| Nature's Path | 0 | 0 |

50 is our cap. Of the allow-listed domains only `cbc.ca` appears, once, both times. The Canadian companies have almost nothing although 18 of the days have over 50,000 articles, so a steady index alone would probably not fill their pages.

### S24 Publisher RSS feeds (e.g. CBC, Globe and Mail, trade press)

Checked 2026-12-15 with our own User-Agent (`Sarvis-research/0.1`). Every feed URL answered; none passes both terms and robots.txt. **Verdict for the whole source: avoid. The owner dropped all six feeds on 2026-12-15 (D-174).** Headline-and-link items reach the app through GDELT (S23) instead, and the allow-list below decides which of those show without review.

| Feed | Feed URL and how it answered | robots.txt | Terms (quoted) | Items | Verdict |
|---|---|---|---|---|---|
| S24a CBC News Business | `https://www.cbc.ca/webfeed/rss/rss-business` redirects to `rss.cbc.ca/lineup/business.xml`: HTTP 200 to our User-Agent (the 403 of 2026-10-26 no longer happens), `Cache-Control: max-age=120`. The channel says "FOR PERSONAL USE ONLY". | `Disallow` list has no feed path (`/cp/`, `/search/`, sports includes…). Allowed. | https://cbc.radio-canada.ca/en/vision/governance/terms-of-use-digital-services (the old termsofuse.html redirects there): "These terms also apply to the use of CBC/Radio-Canada news feeds. Any use other than for private purposes must be subject to an agreement with CBC/Radio-Canada". "You may not use any CBC/Radio-Canada digital services for business or commercial purposes without prior written permission." "You may place links to CBC/Radio-Canada digital pages on your own web pages or sites". https://www.cbc.ca/rss/commercial/ is a request form. | title, link, pubDate, description (HTML teaser) | **drop** (a link is allowed, the feed is private use only) |
| S24b Globe and Mail, Report on Business | `https://www.theglobeandmail.com/arc/outboundfeeds/rss/category/business/`: HTTP 200, ETag and Last-Modified, `ttl` 1, hourly. | `/feeds/` is disallowed; the `arc/outboundfeeds` path is not. Allowed. | https://www.theglobeandmail.com/privacy-terms/terms-and-conditions/ s.8: "You may not... create a database, create a media monitoring service, aggregate, deep link, republish... by caching, scraping, harvesting, framing or similar means, without the prior written consent of The Globe and Mail". s.9 bars "any spider, robot, other automatic device or manual process to monitor, harvest or copy the Content". https://www.theglobeandmail.com/privacy-terms/licensing-and-permissions/: "permission to reprint the article headline and then link back to the full text of the article, on our website... for individual articles on a non-commercial basis". | title, link, description (one line), pubDate | **drop** (a headline with a link, one article at a time, is allowed; a feed reader is not) |
| S24c Financial Post (Postmedia) | `https://financialpost.com/feed` answers 301 to the home page: **no feed**. | `Disallow: /feed$` and `/*/feed/$` for every agent. | Postmedia terms page not readable (the tool and `postmedia.com/terms-of-use/` 404). The RSL licence (https://common-assets.gprod.postmedia.digital/assets/postmedia-network-license.xml, robots.txt `X-RSL`): `republication` = `deny`; `ai-retrieval` and `ai-training` = `license-required`, `paid`. | none | **drop** |
| S24d Canadian Grocer (EnsembleIQ) | `https://canadiangrocer.com/rss.xml` (also `/rss`): HTTP 200 `application/rss+xml`, 34 KB, no ETag. The `www.` host redirects to the bare domain. | `Disallow: /search`, `/secure-file/`. Allowed. | https://ensembleiq.com/terms (effective 2026-12-07) s.6: "The Services and the Content are for your personal use. You may not reproduce, duplicate, copy... publicly display... without the prior written consent of the owner." s.7: "We welcome links to the homepage of an EnsembleIQ Website... We do not permit framing or inline linking". Nothing on RSS, robots or scraping. | title, link, pubDate, description (image plus one line) | **drop** (terms are silent on feeds and restrictive on reuse; the owner chose not to ask) |
| S24e Food in Canada (Annex) | `https://www.foodincanada.com/feed/`: HTTP 200, ETag, `max-age=3600`. | `Disallow: /feed/`, `/*feed/*`, `/*rss/*` for every agent. | Annex publishes only a privacy statement (https://www.annexbusinessmedia.com/privacy-policy/): no terms on content reuse found. | title, link, pubDate, one-line description | **drop** (robots.txt disallows the feed) |
| S24f The Narwhal | `https://thenarwhal.ca/feed/`: HTTP 200, `max-age=7200`. A page invites readers to subscribe (https://thenarwhal.ca/rss-feeds/). | `Disallow: /wp-admin/` only. Allowed. | https://thenarwhal.ca/privacy-terms/: "You agree not to use any robot, spider, device, artificial intelligence software or mechanism or any manual process to monitor, search or copy the website or the content thereon." "...you agree that you will not employ 'screen scraping', 'database scraping' or any artificial intelligence technologies... to search, collect, store, re-organize, summarize or manipulate any content... without the express written consent of The Narwhal." Links are welcome if "not for a commercial purpose". | title, link, pubDate, description, full content | **drop** (the terms bar automated and AI reading; the feed is for human readers) |

### S24g The article allow-list (owner, 2026-12-15, D-174)

The allow-list names the domains whose **untagged** (`neutral`) GDELT links show without review (P7.26). We never fetch these sites for it: GDELT gives the URL, title and date, and the app shows the headline with a link out.

| Domain | Terms on a headline with a link | Verdict |
|---|---|---|
| `cbc.ca` | "You may place links to CBC/Radio-Canada digital pages on your own web pages or sites" (s.2c) | **allow-list** |
| `theglobeandmail.com` | "permission to reprint the article headline and then link back to the full text of the article, on our website... for individual articles on a non-commercial basis" (Licensing and permissions). Non-commercial only: revisit if D-015 changes. | **allow-list** |
| `thenarwhal.ca` | Links welcome "provided... the link is not for a commercial purpose" (privacy-terms). Non-commercial only. | **allow-list** |
| `canadiangrocer.com` | Terms silent on article links, restrictive on reuse | not listed |
| `ctvnews.ca` (Bell Media) | s.4 bars making Content available "by caching, framing or similar means"; links are not addressed. robots.txt allows articles. | not listed |
| `bloomberg.com` | Terms bar a database of any part of the Service; the linking section was read only through a summary | not listed (avoid) |
| `globalnews.ca` (Corus) | Terms page is a script-only page, not read. robots.txt allows articles. 2027-01-02: its terms are at https://www.corusent.com/terms-of-use/, which answers 403 to an automated reader. | not listed (unread) |
| `bnnbloomberg.ca` (Bell Media) | https://www.bellmedia.ca/bell-media-website-terms-conditions/ (19 March 2018, read 2027-01-02) s.4: "you agree not to reproduce, make derivative works of, retransmit, distribute, sell, publish, communicate" any content; use is "for your own personal and non-commercial use only". Links to its pages aren't mentioned. | not listed |
| `foodnavigator.com`, `confectionerynews.com`, `bakeryandsnacks.com`, `foodmanufacture.co.uk`, `beveragedaily.com` (William Reed) | The subscriber terms (https://www.william-reed.com/individual-subscriptions/, December 2026, read 2027-01-02) 12.3.3: "You may not frame the Site or link or deep-link to any page other than the Site's home page from another website". The terms for ordinary visitors weren't found. | not listed (avoid) |
| `fooddive.com`, `just-food.com` | Read 2027-01-02, but each site's footer names other terms (Informa TechTarget, GlobalData), not read. What was read bars copying and doesn't address a link. | not listed |
| The Metroland papers (`insidehalton.com`, `yorkregion.com` and others), `financialpost.com` and the other Postmedia papers, `winnipegfreepress.com`, `lesaffaires.com`, `dailyhive.com` | 2027-01-02: every one tried refused the automated reader. ZoomerMedia, Daily Hive's owner, bars "Data scraping or text and data mining" in its privacy page; its terms of service weren't found. | not listed (unread) |
| `thestar.com`, `nationalpost.com`, `reuters.com`, `apnews.com`, `thecanadianpress.com` | Terms not read (the fetch tool blocked the hosts, or the page has none) | not listed (unread) |

**What the list would show** (counted in P7.60, files of 2026-10-05 to 2027-01-01): CBC 15 and the Globe and Mail 17 stories that name a scored company, The Narwhal none. By our own reading about 18 of the 32 are neutral (4 and 14), for 9 companies, mostly results, prices and takeovers. The rest are bad news (data breaches, lawsuits, garment workers' pay), which goes to review anyway, or not about the company. Unlisted publishers with the most stories: the Metroland papers (up to 46 each, largely the same ones), Daily Hive 30, BNN Bloomberg 30, Winnipeg Free Press 25, Global News 17, Financial Post 17.

Links from any other domain go to review whatever their stance. Add a domain only after its terms are read and quoted here. Both listed non-commercial terms depend on D-015 (Sarvis is non-commercial for now).

### S25 Google News RSS

| Field | Value |
|---|---|
| Provides | Aggregated news search results as RSS. |
| Licence | Unknown: Google's terms page wasn't fetched, because robots.txt alone rules this source out (checked 2026-10-26). |
| Terms on automated access | robots.txt forbids it (below). |
| robots.txt | `news.google.com`: `*` → `Disallow: /`, with Allow only for `/`, `/home`, `/topics/`, `/publications/`, `/stories/`, `/about`, `/swg/`. **`/rss` is not allowed.** ClaudeBot, GPTBot, CCBot and other AI agents are fully disallowed. |
| Access method | RSS (`/rss/search?q=…`). |
| Auth | None. |
| Rate limits | Unknown: not published. |
| Ontario coverage | Good (Canadian edition). |
| Freshness | Live. |
| Key fields | link, title, pubDate, source. |
| Est. rows / size | Not applicable (avoided). |
| Verdict | **avoid**: robots.txt disallows the RSS path. |

### S26 NewsAPI (Developer, free)

| Field | Value |
|---|---|
| Provides | Article search across many publishers. |
| Licence | Commercial service. Free plan "cannot be used in a staging or production environment"; the cheapest paid plan is "$449" a month. https://newsapi.org/pricing (checked 2026-10-26). |
| Terms on automated access | API use is the intended access, but the free tier is development-only (above). |
| robots.txt | Disallows `/v1/` and `/v2/` for crawlers (the API paths; the API is used with a key, not crawled). |
| Access method | REST API. |
| Auth | API key. |
| Rate limits | "100 requests per day"; "Articles have a 24 hour delay"; "Search articles up to a month old". |
| Ontario coverage | Includes Canadian sources. |
| Freshness | 24-hour delay on the free tier. |
| Key fields | url, title, publishedAt, source. |
| Est. rows / size | Not applicable (avoided). |
| Verdict | **avoid**: the free tier forbids production use and paid is $449 a month. |

### S27 B Corp directory (B Lab)

| Field | Value |
|---|---|
| Provides | Certified B Corporations, with overall B Impact score and certification status. Positive evidence for scores. |
| Licence | Proprietary. "These Terms of Use permit You to use the Website for Your personal, non-commercial use only." Last updated August 25, 2026. https://www.bcorporation.net/en-us/terms-of-use/ (checked 2026-10-26). The open "B Corp Impact Data" set on data.world is retired: "the open data community datasets are no longer accessible or available for download" (https://data.world/blab/b-corp-impact-data, checked 2026-10-26). |
| Terms on automated access | **Explicitly prohibited:** "Use any robot, spider or other automatic device, process or means to access the Website for any purpose, including monitoring or copying any of the material on the Website. Use any manual process to monitor or copy any of the material on the Website … without our prior written consent" (same URL, checked 2026-10-26). |
| robots.txt | `*` → `Allow: /` (permissive, but the terms override it). |
| Access method | HTML directory. No public API. |
| Auth | None to browse. |
| Rate limits | Unknown: not published. Non-browser fetches got 403. |
| Ontario coverage | Includes Canadian and Ontario B Corps (a minority of grocery brands). |
| Freshness | Live (certifications renew every 3 years). |
| Key fields | company name (key), certification status and date (key), overall score, directory URL (key; citation). |
| Est. rows / size | A few hundred relevant companies at most. Small. |
| Verdict | **manual only** (owner decision D6): automated access is banned. An admin records B Corp status per company with the directory URL as the citation. No bulk import. |

### S28 Fairtrade Canada: brand and product finder

| Field | Value |
|---|---|
| Provides | Fairtrade-certified brands and products sold in Canada: positive evidence (certification). |
| Licence | Unknown: the Fairtrade Canada site (now `fairtrade.net/ca-en`) shows no reuse terms on the home or policies pages fetched (https://fairtrade.net/ca-en.html, https://www.fairtrade.net/ca-en/policies.html, checked 2026-10-26). |
| Terms on automated access | Unknown (as above). |
| robots.txt | Unknown: `fairtrade.ca/robots.txt` returned the HTML home page (redirect to fairtrade.net), not a robots file. The fairtrade.net robots.txt wasn't fetched. |
| Access method | HTML finder (https://www.fairtrade.net/ca-en/products/fairtrade-local.html). |
| Auth | None. |
| Rate limits | Unknown (not published). |
| Ontario coverage | National brand list (includes brands sold in Ontario). |
| Freshness | Unknown (not stated). |
| Key fields | brand name (key), product category, certification (key), page URL (key; citation). |
| Est. rows / size | Small (dozens to a few hundred brands, estimated). |
| Verdict | **manual only** (owner decision D6): an admin records Fairtrade certification per brand with the finder URL as the citation. No bulk import. |

### S29 KnowTheChain benchmarks (Business & Human Rights Resource Centre)

| Field | Value |
|---|---|
| Provides | Forced-labour benchmark scores for large food and beverage companies (2026 edition: 45 companies). Labour-category evidence. |
| Licence | Unknown: no licence or reuse terms stated on https://www.business-humanrights.org/en/from-us/knowthechain/ (checked 2026-10-26). |
| Terms on automated access | Unknown: no terms published on the page. Data access is gated behind an email sign-up ("Access data" goes to a Mailchimp form). |
| robots.txt | Unknown: `knowthechain.org/robots.txt` returned an HTML page (the site redirects to business-humanrights.org). That site's robots.txt wasn't fetched. |
| Access method | Published reports and scorecards (HTML/PDF); data on request. |
| Auth | Email sign-up for data. |
| Rate limits | Not applicable (manual). |
| Ontario coverage | Multinationals whose brands are sold in Ontario (company list not confirmed). |
| Freshness | Benchmark every 2–3 years (food and beverage 2026). |
| Key fields | company (key), benchmark year (key), score (key), report URL (key; citation). |
| Est. rows / size | 45 companies per edition. Tiny. |
| Verdict | **manual only** (owner decision D6): an admin cites the public benchmark report per company. No bulk import. |

### S30 Ethical Consumer

| Field | Value |
|---|---|
| Provides | Company ethical ratings and shopping guides (UK). |
| Licence | Paid subscription: "£39.50" (direct debit) / "£45.50" a year for "12 months full access to all Shopping Guides and Company Profiles". No API or data-licensing offer listed. https://www.ethicalconsumer.org/subscriptions (checked 2026-10-26). |
| Terms on automated access | Unknown: not stated on the subscriptions page. Content is behind a paywall. |
| robots.txt | Disallows `/search/`, `/stories/`, user and admin paths. |
| Access method | Paywalled HTML. |
| Auth | Subscription login. |
| Rate limits | Not applicable. |
| Ontario coverage | UK-focused; overlaps for multinationals. |
| Freshness | Ongoing. |
| Key fields | company, rating, category scores. |
| Est. rows / size | Not applicable (avoided). |
| Verdict | **avoid**: paid. Note only. |

### S61 GDELT Article List (GAL), files

| Field | Value |
|---|---|
| Provides | One line for every article GDELT monitors: date, address, domain, outlet name, **headline**, one-sentence description, language, author, image (https://blog.gdeltproject.org/announcing-the-gdelt-article-list-rss-feed/). Every language; about a third is English or French. |
| Licence and terms | As S23: "all datasets released by the GDELT Project are available for unlimited and unrestricted use for any academic, commercial, or governmental use of any kind without fee", with the same citation and link the app already shows (https://www.gdeltproject.org/about.html). Commercial use is allowed, so a change of D-015 wouldn't touch it. |
| robots.txt | `data.gdeltproject.org/robots.txt` is 404 (2027-01-01): no restrictions. |
| Access method | Plain files, no key: `https://data.gdeltproject.org/gdeltv3/gal/YYYYMMDDHHMM00.gal.json.gz` (UTC). In practice 8 files an hour, in the two minutes after each quarter (`:01`, `:02`, `:16`, `:17`, `:31`, `:32`, `:46`, `:47`). |
| Rate limits | None published; GDELT sends heavy users to its files (S23). Sarvis asks 1 file a second. Each answered in about 0.2 seconds, where the search API needs 9 to 12 to connect, and none was refused. |
| Size | About 0.7 MB a file, about 120 MB a day: one week is 1,344 files, 23 minutes and 0.8 to 0.9 GB to download. Three months is about 16,000 files, 4 hours 50 minutes and 11 GB (37.4 million lines, 7.8 million of them English or French from Canada, the US or the UK). One pass serves every company. Too big for our storage, so only the lines that match can be kept. |
| History | Files go back to 2020-01-01, so a missed week can be read later. |
| Gaps | **No missing day.** All 89 days had files, also the 18 for which the search index has none (178 of the 194 files asked for on those days were there). About 6% of the files asked for don't exist, spread over the days (read whole in P7.60, 5 October to 1 January: 1,063 of 17,088, between 2 and 28 a day, none broken). 25 December is thin (12 articles in the one file sampled). |
| What it lacks | The article's text. The search index finds a company anywhere in an article; here only the headline and the description can be searched. So "Market Outlook: Dollarama beats estimates as Empire falls short" is found only if "Empire" is accepted without a trade word. It has no country of the outlet either, so "Canada, US and UK only" (D-191) needs a list of outlets (next row). |
| Outlets by country | GDELT's own list, `https://data.gdeltproject.org/blog/2018-news-outlets-by-country-may2018-update/MASTER-GDELTDOMAINSBYCOUNTRY-MAY2018.TXT` (5.6 MB: domain, FIPS code, country), announced 2018-05-14 (https://blog.gdeltproject.org/?p=4818, read 2027-01-01). The post sets no terms of its own, so GDELT's general ones apply. **Checked:** it gives the country the search gave for all 925 outlets in the search's stored answers. About 1% of English and French lines come from an outlet it doesn't have; those count only with a `.ca` or `.uk` address. GDELT's 2021 file ranks outlets by mentions and has no country, so it isn't used. |
| Verdict | **use** (owner, 2027-01-01, D-208). Built in P7.60 as `run gdelt-gal`; it took the search's place on 2027-01-02 (D-209). |

**All 40 scored companies, three months** (P7.60, 2027-01-02; files of 2026-10-05 to 2027-01-01)

"Stories" are different headlines that name the company and pass the rules. At most 50 per company are kept in a run. The search's links are from all its runs, so a busy company can have more than 50.

| Company | Search: links | Files: stories | Files: kept | Company | Search: links | Files: stories | Files: kept |
|---|---|---|---|---|---|---|---|
| Empire | 2 | 40 | 40 | Lindt | 14 | 42 | 42 |
| Loblaw | 8 | 106 | 50 | Campbell's | 3 | 42 | 42 |
| Metro | 2 | 32 | 32 | Saputo | 3 | 14 | 14 |
| Walmart | 50 | 2,207 | 50 | Hershey | 9 | 121 | 50 |
| Pattison | 0 | 18 | 18 | Lactalis | 1 | 10 | 10 |
| Costco | 76 | 1,029 | 50 | McCormick | 5 | 40 | 40 |
| PepsiCo | 33 | 256 | 50 | Unilever | 9 | 94 | 50 |
| Nestlé | 26 | 225 | 50 | Grupo Bimbo | 2 | 13 | 13 |
| Kraft Heinz | 5 | 96 | 50 | Danone | 3 | 43 | 43 |
| Mondelez | 8 | 71 | 50 | Agropur | 0 | 2 | 2 |
| Mars | 3 | 62 | 50 | Conagra | 7 | 48 | 48 |
| Ferrero | 3 | 25 | 25 | Starbucks | 50 | 729 | 50 |
| General Mills | 2 | 73 | 50 | Magnum | 0 | 10 | 10 |
| Federated Co-op | 0 | 3 | 3 | Bob's Red Mill | 2 | 5 | 5 |
| Coca-Cola | 60 | 573 | 50 | Restaurant Brands | 0 | 11 | 11 |
| Whole Foods | 7 | 73 | 50 | Nortera | 0 | 8 | 8 |
| Maple Leaf Foods | 9 | 22 | 22 | Keurig Dr Pepper | 0 | 20 | 20 |

- **Nothing in either:** Dare, Leclerc, Recipe Unlimited, Old Dutch, Summerhill Market, Nature's Path.
- **Stored in all:** 1,231 links that the search didn't have, for 34 companies; the search had 402, for 27.
- **The other way round:** 15 of the search's 402 are older than the files' window. Of the other 387, the files have 378. Nine are missing (one each from nj.com, abc7news.com and seven others), none about a Canadian company.
- **Read by hand:** 20 stored links picked at random, 10 of them found by a store banner. All 20 are about the right company. Four say little (holiday hours, a plush toy at Costco, a store someone wishes for, a free cup).
- **Most is not about ethics:** results, prices, products and shares. AOL and The Motley Fool alone have 175 of the 1,633 links. The tagger decides what counts (P7.25).

**Counted beside the search index** (P7.57, 2027-01-01; the same 89 days as P7.45, 2026-10-02 to 2026-12-29)

The headline has to name the company, by the same code as `run gdelt` (`titleNames`). For Metro and Empire the headline or description also has to hold a trade word (grocer, supermarket, Sobeys, Food Basics, "Metro Inc" …). I then read every headline and counted stories, not copies. The news days are 54 hours with known company news: 5 to 6 November (Saputo's results), 18 November (Metro's) and 10 December (Empire's).

| Company | Search index (S23), 89 days | File list, those 54 hours | File list, random sample of 900 files (5% of the 89 days) |
|---|---|---|---|
| Empire | 2 kept, 1 about the company | **5** | 1 (also 10 December) |
| Metro | 0 | **5** | 0 (one list of shops open on Thanksgiving names it) |
| Saputo | 2 | **2** | 0 (a job advert and a page title) |
| Agropur | 0 | 0 | 0 |
| Nature's Path | 0 | 0 | 0 |

- **Empire's other article** in the search index is about a takeover of Empire State Bank in New York.
- **Most of it is results news.** Nearly all 12 stories are about quarterly results or the shares. Those are neutral (D-195), and a neutral article shows without review only from an allow-listed publisher. The outlets were Global News, BNN Bloomberg, the Financial Post, local dailies, stock sites and two reposted company releases, none of them on the list. That is P7.58's question.
- **Noise:** the bare words "Metro" and "Empire" gave 712 headlines in those 54 hours (Montréal's métro, Metro Vancouver, empires), and the trade words left 21.
- **Outside results days there is little.** The sample can miss a rare story, so its zeros mean "few", not "none". Agropur and Nature's Path may stay empty whatever the source.
- **Banner names find more than the owners' names.** In the sample, headlines with FreshCo, Farm Boy, Longo's or Sobeys gave 5 real stories (Longo's buys Vince's Market, a recall at Farm Boy, two local charity stories, the holiday hours), against 1 with "Empire" or "Metro". Since D-208 a banner counts for its owner.
- **The allow-listed publishers are well covered:** about 2,290 articles of CBC and the Globe and Mail in the two sets together. Six of their headlines name a food company (Maple Leaf Foods twice, Loblaw, Costco, Save-On-Foods, Starbucks), none of them one of the five.

### S62 GDELT Web NGrams 3.0, files

| Field | Value |
|---|---|
| Provides | Every word of every article with a few words around it and the article's address, each minute (https://blog.gdeltproject.org/announcing-the-new-web-news-ngrams-3-0-dataset/). **No headline.** |
| Licence, terms, robots.txt | As S61. |
| Access method | `https://data.gdeltproject.org/gdeltv3/webngrams/YYYYMMDDHHMM00.webngrams.json.gz`, no key. |
| Size | 29.9 MB for one file (2026-12-29 15:01), 42 times S61's file for that minute: 5 to 6 GB a day. |
| Verdict | **avoid**: it finds a name inside an article's text, which S61 can't, but at 5 to 6 GB a day, and the headline would still have to come from S61. |

### S63 to S76 Other candidates for a second article source (P7.57)

Read on 2027-01-01 with `Sarvis-research/0.1`. The question for each: is it free for a public app, does it give at least headline, address and date, and may we **store** a headline and show it with a link? A source that fails on its terms was not fetched further.

**News services with a free plan.** All need an account and a key, so none was counted: signing up is the owner's to do. No robots.txt bars the sites' pages. GNews, Currents, NewsData.io and NewsAPI.ai disallow `/api/` for crawlers; World News API, The News API, Marketaux, mediastack and Webz.io disallow nothing. As with S26, an API is used with a key, not crawled.

| # | Source | Free plan | Terms (quoted) | Verdict |
|---|---|---|---|---|
| S63 | **GNews** (gnews.io) | 100 requests a day, 10 articles each, 12-hour delay, "Last 30 days of historical data" (https://gnews.io/pricing). | "you may use the API, and the data you retrieve through it during that time, for personal, academic, evaluation, and other non-commercial purposes only"; no database "for the purpose of creating a competing service, redistributing the data, or avoiding API usage limits"; after the account ends "you may keep the data" (https://gnews.io/legal/terms-of-service, updated 2026-10-18). | **avoid** for now (the owner chose S61 alone, D-208). The best of the keyed ones: allowed while Sarvis is non-commercial (D-015), after that US$49 a month. |
| S64 | **Currents** (currentsapi.services) | 250 requests a day, 20 results each, 30 days of history, 7 days per search (https://currentsapi.services/en/product/price, updated 2026-10-27). | "Free includes basic low-volume commercial and testing use"; only paid plans name "commercial production applications" and "temporary caching"; not allowed to "'mirror' the data on any other server 'as-is'"; when the licence ends "delete any retained data"; "Powered by Currents News API" must be shown (https://currentsapi.services/terms, updated 2026-03-23). | **avoid** unless they confirm in writing that stored headlines are fine: storing isn't covered on the free plan. |
| S65 | **NewsData.io** | 200 credits a day, 10 articles each, 12-hour delay, "Access to past 48 hours" (https://newsdata.io/pricing). | "Commercial use is not allowed on the Free plan" and "Everything you need to learn, test and prototype" (https://newsdata.io/free-news-api); "Powered by NewsData.io API" must be shown (https://newsdata.io/terms). | **avoid**: 48 hours of news means asking every other day for ever, and the plan is for prototypes. |
| S66 | **Webz.io** | US$5 of credit a month; US$0.01 a call and US$0.005 a result, so under 1,000 articles (https://webz.io/pricing/). | Excerpts may be shown to customers only if "User's terms of service with such customers require them to comply with the restrictions applicable to the User" (https://webz.io/tos/, revised 2027-01-01). | **avoid**: it would put Webz's conditions into our own terms of use, and use above the credit costs money. |
| S67 | **World News API** | 50 points a day, backlink. | "You may not scrape the World News API or in any way attempt to copy or store the information it provides" (https://worldnewsapi.com/terms/, updated 2025-03-20). | **avoid**: nothing may be stored. |
| S68 | **The News API** and **Marketaux** (same terms) | 25 requests a day, 3 articles each. | "solely for your personal, non-commercial use"; the site "may not be used in connection with any commercial endeavors" (https://www.thenewsapi.com/tos, updated 2021-07-08; https://www.marketaux.com/tos). | **avoid**: personal use only, and 75 articles a day at most. |
| S69 | **mediastack** | 100 calls a **month**, delayed, "Non-Commercial Use" (https://mediastack.com/pricing). | "permitted solely to use mediastack API Data & Services for reference by Your end users" (https://mediastack.com/terms). | **avoid**: too small for 40 companies. |
| S70 | **NewsAPI.ai** (Event Registry) | 2,000 tokens, once. | "Production use, a public launch, or actual research or commercial work requires a paid plan" (https://newsapi.ai/terms, updated 2026-10-07). Paid starts at US$90 a month. | **avoid** |
| S71 | **The Guardian** Open Platform | 500 calls a day, non-commercial. | "you must not keep any OP Content for longer than 24 hours" (https://www.theguardian.com/open-platform/terms-and-conditions). | **avoid**: one British newspaper, and nothing may be kept. |

**Government news, press releases and web archives**

| # | Source | Access and robots.txt | Terms (quoted) | Verdict |
|---|---|---|---|---|
| S72 | **Canada.ca news**, all departments | The JSON feed of S54 without `dept`; no key. `api.io.canada.ca/robots.txt` is 404. | As S54: reproduction "for non-commercial purposes … without charge or further permission". | **avoid as an article source**: allowed, but 0 of 1,344 releases in the 3 months name one of the five companies in the headline or teaser. The Competition Bureau's part is already read (S54). |
| S73 | **Ontario Newsroom** | `api.news.ontario.ca/api/v1/releases?language=en`; no key; its robots.txt allows everything. Undocumented. | "the materials may be reproduced for non-commercial purposes if no changes are made to the original content" (https://www.ontario.ca/page/copyright-information). | **avoid as an article source**: allowed, but 0 of 333 releases name one of the five, even in the full text. |
| S74 | **Québec** government news | `https://www.quebec.ca/fil-de-presse.rss` (not fetched). | "Il est interdit de reproduire, télécharger, stocker, traduire, adapter, publier ou représenter en public les contenus du gouvernement du Québec sans autorisation préalable" (https://www.quebec.ca/droit-auteur). | **avoid**: storing needs permission. |
| S75 | **Cision / CNW** (newswire.ca, prnewswire.com) and **GlobeNewswire** | newswire.ca and prnewswire.com disallow `/search/` and a few templates. GlobeNewswire answers 403 to our User-Agent, also for robots.txt; not tried further. | newswire.ca links to PR Newswire's terms: not allowed to "use any robot, spider, site search/retrieval application, or other manual or automatic device or process to access, search, download, retrieve, index or 'data mine' any content" (https://www.prnewswire.com/terms-of-use/, updated 2023-09-01). | **avoid**: automated access prohibited. They are also the companies' own words, not reporting. |
| S76 | **Common Crawl** CC-NEWS | Daily WARC files of whole pages, open. `data.commoncrawl.org/robots.txt`: `Disallow: /`. | "YOU AGREE TO RESPECT THE COPYRIGHTS AND OTHER APPLICABLE RIGHTS OF THIRD PARTIES" (https://commoncrawl.org/terms-of-use). | **avoid**: full pages to download and parse for a headline that S61 gives ready-made. |

---

## 7. Decisions for owner

**Answered 2026-10-26** (recorded as DECISIONS.md D-013). The original questions are kept below with each answer.

| # | Answer |
|---|---|
| D1 | **Accept** ODbL share-alike for OFF / Open Prices data. |
| D2 | **Avoid all** Ontario grocer websites (S7, S8, S9, S12, S13, S14). S10 Walmart.ca and S11 Costco.ca avoided too. |
| D3 | **No** Flipp scraping, and no data partnership for now. |
| D4 | I pick a provisional feed list (S24); the owner narrows it later. |
| D5 | **Skip** UPCitemdb. |
| D6 | **Manual** citation per company for B Corp, Fairtrade and KnowTheChain. |
| D7 | **Yes**: receipts are the main store-price source, and consenting users' prices may go to Open Prices. The consent wording is still a Phase 8 task. |

**Answered 2026-10-27, amended 2026-10-29** (DECISIONS.md D-015):
- **User-Agent contact:** the repo URL. Sources that ask for an email (OFF, SEC EDGAR) get the owner's email from `.env` (`PIPELINE_CONTACT_EMAIL`), never committed.
- **Commercial status:** non-commercial for now and probably for a year or more, but it may become commercial. Prefer licences that allow commercial use; keep non-commercial-only data separable.

### Original questions


Answer these before any P3 retailer task (PLAN P0.10 🟡). Each item names its sources.

- **D1. Open Food Facts / Open Prices licence (ODbL share-alike): S1, S2, S5.** If Sarvis publicly uses a database adapted from OFF or Open Prices, that adapted database must be offered under the ODbL. Open Prices also asks us to avoid combining it with non-free data we can't release openly.
  - **(a)** Accept: keep OFF-derived tables separable and publish an ODbL extract. Show attribution in the app.
  - **(b)** Use OFF only as a lookup, without a stored, merged catalog. That loses most of the coverage.
  - *Recommendation:* (a). It also opens the option of contributing receipt prices back to Open Prices (see D7).
- **D2. Ontario grocers: S7 Loblaw banners, S8 Sobeys group, S9 Metro / Food Basics, S12 Longo's, S13 Farm Boy, S14 Giant Tiger.** All restrict their sites to personal, non-commercial use and ban copying. S7, S8 and S12 add Akamai blocking, and S9's robots.txt disallows pagination and store parameters.
  - *Recommendation:* **avoid all** under D-002. If you want a retailer, the route is to ask for written permission or a data partnership. Tell me which to approach and I'll draft the request.
  - Also please confirm **avoid** for **S10 Walmart.ca** (bot challenge; terms not found) and **S11 Costco.ca** (explicit ban on bots and price collection).
- **D3. Flipp: S15 (and S16 Reebee).** Flyer prices cover most chains, but there's no public API and the terms couldn't be found.
  - *Recommendation:* no scraping. Optionally send a partnership request.
- **D4. Publisher RSS: S24.** Approve a short list of outlets (e.g. CBC Business, Globe and Mail, trade press). I'd then check each feed's terms and store only headline, link and date.
- **D5. UPCitemdb: S3.** Use the free tier (100 lookups a day) as a second barcode fallback?
  - *Recommendation:* skip for now. The storage and display rights are unclear and the value next to OFF is low.
- **D6. Certification evidence: S27 B Corp, S28 Fairtrade, S29 KnowTheChain.**
  - B Corp bans automated *and* manual copying without consent.
  - Fairtrade's terms are unknown.
  - KnowTheChain's data is behind a sign-up.
  - *Recommendation:* cite their public pages manually per company with a URL, and ask B Lab for consent if you want B Corp status at scale.
- **D7. Receipt prices (existing D-002 follow-up, Phase 8).** With retailers avoided, users' receipts are the main source of real store prices. Confirm that this remains the plan, and whether consenting users' prices may also be contributed back to Open Prices (ties to D1).

---

## 8. Evidence for the five rubric categories (P7.3)

Checked **2026-12-15** (P7.3). Same method as above: terms, robots.txt and API docs read; one bulk file or a handful of lookups per source; no scraping. Quotes are verbatim. A card with "unread" or "not verified" says what was out of reach. Verdicts: **automated**, **manual only** (an admin cites it by hand, D-013 D6), **avoid**. Join keys are the field that links a record to one of our companies; most are an exact legal name, so every match goes to review.

**Independence.** A company's own report (sustainability report, S-211 report, modern-slavery statement, CDP response, certification page) is the company's claim, not independent evidence. Government records, benchmark bodies, courts and news are independent.

### 8.1 Environment

| ID | Source | What and join key | Terms (quoted, URL, 2026-12-15) | Access and robots | Verdict |
|---|---|---|---|---|---|
| S31 | **NPRI** (Environment Canada) | Facility releases and disposals by substance. Key: company name (free text), NPRI ID. 2024 file: 60,575 rows, 39.4 MB; the 2025 CSV is listed but 404. | "Open Government Licence - Canada" (https://open.canada.ca/data/en/dataset/348504f1-43a6-4e0c-aee5-fc470b1dc888). No anti-automation text. | CKAN `package_show` lists the CSV on `data-donnees.az.ec.gc.ca` (`Allow: /`); `open.canada.ca` has `Crawl-delay: 20`. Follow redirects (the first URL gave an empty 302). Annual. | **automated** (facility facts; name-only join, so review queue) |
| S32 | **GHGRP** (Environment Canada) | Facility GHG emissions, 2004 to 2024. Key: **Business Number, legal name, trade name**, NPRI ID. 20,685 rows, 11.3 MB. | "Open Government Licence - Canada" (https://open.canada.ca/data/en/dataset/a8ba14b7-7f23-462a-bdbb-83b0ef629823). "Facilities that emit 10 kilotonnes or more of GHGs … per year must report", so most food and retail sites are absent. | Same hosts and rules as S31. Annual. | **automated** (best join key of the three; thin coverage) |
| S33 | **SBTi** target dashboard | Company target status (validated, committed, removed, expired), 1.5 °C class, years. Key: **LEI, ISIN**. 16,242 rows, 2.4 MB XLSX, updated weekly. | Site terms allow "other non-commercial use" and require "you credit the 'Science Based Targets initiative' as the source"; "If you wish to use data from our site in any way not expressly permitted" contact SBTi (https://sciencebasedtargets.org/about-us/website-terms-of-use). | `files.sciencebasedtargets.org/production/files/companies-excel.xlsx`; robots disallows only `/cpresources/`. | **automated** (D-173): weekly XLSX, credit "Science Based Targets initiative", flagged non-commercial-only. "Commitment Removed" is a negative signal and must show. **In use since P7.39** (`run sbti`; terms re-read 2026-12-22, unchanged; each citation also needs "a link to the relevant page"). 16,335 rows, updated on Thursdays, removals once a month; the files host has no robots.txt. The LEIs come from GLEIF's public API (CC0) and the ISINs from Wikidata (CC0), read once and kept in `sbti/identifiers.ts` (D-198) |
| S34 | **CDP** | A to F scores. | s.15.1: "You shall not conduct, facilitate, authorise or permit any text or data mining or web scraping in relation to our site" (https://www.cdp.net/en/info/terms-and-conditions); data is "internal, non-commercial use". | HTML; paid licences. Not looked up, to avoid scraping. | **avoid.** A company's posted CDP response (for example Walmart's archive) is its own claim |
| S35 | **World Benchmarking Alliance**: Food and Agriculture, Corporate Human Rights (CHRB), Social benchmarks | Scores per company, 0 to 100 (Food and Agriculture 2026: 350 companies). Key: company name and slug (slugs aren't predictable). Serves **environment, labour and human rights**. | "Our work is licensed under the Creative Commons Attribution 4.0 International License" (https://www.worldbenchmarkingalliance.org/disclaimer). ToS: "We reserve the right to impose reasonable technical limits (including rate limits)". | Static HTML company pages (`/company/<slug>`); main site robots disallows admin, search and user paths; `data.worldbenchmarkingalliance.org` has no robots file. The data explorer and API need sign-in (not tried). | **automated, built** (`run wba`, P7.16): the only open-licence benchmark. Terms re-read 2026-12-21: CC BY 4.0; the tools may be used "for lawful personal, business, or internal purposes", within "reasonable technical limits (including rate limits)". Nothing against automated access. robots.txt allows `/company/` and `/company_benchmarks/`. Access: `/sitemap.xml` lists the 2,000 company pages; `/company/{slug}` has the scores; `/company_benchmarks/tab-content/{nid}/{tid}` returns a benchmark's tab as JSON with HTML (rank and measurement areas). Up to 4 requests per company, at most 1 per second. A subdomain of the company's site counts as its site (D-190); 29 pages read for the 40 (P7.17). Credit: "World Benchmarking Alliance, CC BY 4.0". |
| S36 | **EPA ECHO** | US facility compliance, penalties. No Canadian sites. Key: facility name (a name search for "Walmart" gave 6,575 facilities). | Licence not found (`echo.epa.gov/about/data-and-disclaimers` is 404). API: "If your requests exceed 300 per hour or 1,500 per day, we will throttle your request"; points to bulk downloads. | `echodata.epa.gov/robots.txt` is `Disallow: *`, which conflicts with the API. We were throttled after about 8 calls. | **manual only**; if built, bulk files only, after the licence is read |
| S37 | **CFIA / Health Canada recalls** | Recall notices. **Food safety, not environment or animal welfare.** Key: none (brand only inside the title). 34,534 rows, 10.8 MB, latest row 2026-12-12. | "Open Government Licence - Canada" (https://open.canada.ca/data/en/dataset/d38de914-c94c-429b-8ab1-8776c31643e3). | Bulk CSV/JSON on `recalls-rappels.canada.ca`; robots allows `*`. | **automated** as a product or brand safety event, never as a category rating |
| S38 | **openFDA food enforcement** | US recalls, `recalling_firm` free text. Food safety. | "public domain and made available with a Creative Commons CC0 1.0 Universal dedication" (https://open.fda.gov/terms/); "Third party copy rights may apply". Without a key 240 requests a minute and 1,000 a day. | REST JSON; `api.fda.gov` has no robots file. Updated 2026-12-09. | **automated**, same use as S37 |

### 8.2 Animal welfare

| ID | Source | What and join key | Terms | Access and robots | Verdict |
|---|---|---|---|---|---|
| S39 | **BBFAW** (Business Benchmark on Farm Animal Welfare) | Tier 1 to 6 and A to F rating for about 150 large food companies, 2025 edition. Key: company name. Measures **disclosure and management, not conditions**. Tier 6 means "limited if any evidence" of recognising the issue, so show it as "not disclosed", never "poor". | "Commercial use of any material is prohibited without prior authorisation from the BBFAW Secretariat" (https://www.bbfaw.com/terms-conditions/). | A PDF (`/media/2209/bbfaw-benchmark-2025.pdf`); robots.txt re-read 2026-12-22: the content-signals text with no signal set, and no disallowed path. | **manual, cited with a link** (D-173), flagged non-commercial-only; the owner asks the Secretariat for written authorisation |
| S40 | **Mercy For Animals, Canada Animal Welfare Scorecard 2026** | 46 Canadian companies on cage-free eggs and the Better Chicken Commitment. Advocacy group: cite the facts (a percentage, "no policy") with the page and date, not its ranking. | "© 2026 Mercy For Animals, Inc. All Rights Reserved." No reuse licence (https://mercyforanimals.org/?p=107571). Terms page unread. | PDF, linked from mercyforanimals.org/canada-scorecard/. robots.txt read 2026-12-22: the PDF isn't disallowed. | **manual only**; credited on the method page since P7.51 |
| S41 | Open Wing Alliance tracker; Humane League | JavaScript site, nothing readable; no Humane League tracker found. | Not found. | No robots file (`openwingalliance.org` returns the app shell). | **not verified**: don't rely on it |

**A company's own welfare page (P7.52, D-202): manual only.** One quoted sentence of at most 300 characters with a link, as the company's claim. No script fetches these pages. Terms read on 2026-12-22:

| Site | What its terms say |
|---|---|
| mondelezinternational.com | Robots and "other automated means" are banned, although its robots.txt allows Claude by name. **Not to be fetched again**; the session read the page before it read the terms. |
| saputo.com, ferrero.com, danone.com, mapleleaffoods.com | Personal, non-commercial use; no reproduction. Saputo and Maple Leaf Foods also ask for consent before a link. |
| thehersheycompany.com | No reproduction; a link from a personal site needs consent. |
| Lactalis (policy PDF), csr.saveonfoods.com | No such clause found. Save-On-Foods: Crawl-delay 10. |
| Grupo Bimbo (report PDF) | None found: its terms are per country and the page tried was a 404. |
| eggfarmers.ca | Non-commercial and educational use allowed. |
| conagrabrands.com, recipeunlimited.com | Refuse automated readers (403), so terms unread. A person reads them. |

The owner allowed the quote and the link on 2026-12-22, knowing this. PR Newswire bans automated access: don't use it.

CCAC covers research animals, not food companies (my background knowledge, not fetched): out of scope. NFACC codes weren't checked.

### 8.3 Labour and human rights

| ID | Source | What and join key | Terms | Access and robots | Verdict |
|---|---|---|---|---|---|
| S42 | **Supply Chains Act (S-211) reports**, Public Safety Canada | About 5,200 annual reports a year (2025 CSV: 5,232 rows, 3.8 MB), each a PDF **written by the company**. Key: exact legal name of the filing entity (often a subsidiary: "Wal-Mart Canada Corp.", "Nestlé Canada Inc."); no registry number. | "Open Government Licence - Canada" on the collections (https://open.canada.ca/data/en/dataset/c97954e2-0146-4cdd-afc5-f91250e126fd). Catalogue: "Public Safety Canada is not responsible for the contents of reports". Canada.ca terms: see S54. | Open-data CSV with the PDF URL per row; the catalogue author search (`rslts-en.aspx?a="<name>"`) works. `publicsafety.gc.ca/robots.txt` is 404; `open.canada.ca` `Crawl-delay: 20`; the PDFs are on `scalca.blob.core.windows.net` and the CSVs on `opencanada.blob.core.windows.net`, which have no robots.txt. Annual, due 31 May. | **automated** since P7.40 (`run s211-reports`, D-199; terms re-read 2026-12-22): exact author name, the text of the newest readable report, one sentence per topic as context. The licence covers the dataset; its credit is "Contains information licensed under the Open Government Licence – Canada", on the method page since P7.51. A filed report shows the company reports, not that its chain is clean |
| S43 | **Ontario OHS field visits and orders** (Ministry of Labour) | Visits, workplaces, contraveners and orders. Key: contravener or workplace name and address; no registry number. 2023 CSV 34 MB. | "Open Government Licence - Ontario". Caveats PDF: "The information does not reflect any qualitative assessment of a regulated person's compliance/non-compliance with the OHSA"; "this data should not be used to measure current compliance status"; "Employer names appearing under the Workplace name may not necessarily be the contravener" (https://files.ontario.ca/mol-ohs-dataset-terms-of-use-notes-caveats-en-2019-08-14.pdf). | Bulk CSV/XLSX under `/dataset/…/download/`; `data.ontario.ca` robots disallows `/api/` and has `Crawl-Delay: 10`, so use the file paths only. Updated 2026-12-11. | **automated, strong limits**: counts follow store count, an order is not a conviction. Never a raw count score |
| S44 | **US DOL enforcement data** (OSHA, Wage and Hour) via the DOL Data Portal | US establishments only; no parent field. | Licence not stated; `www.dol.gov` answered 403, so its terms are unread. API needs a free key. | `apiprod.dol.gov/v4` answered 502 unauthenticated; `data.dol.gov` robots disallows `/static/`. Endpoint and filters unverified. | **automated, conditional** on a key, the licence and an endpoint check. Matters only for Walmart, PepsiCo, Kraft Heinz, Mondelez |
| S45 | OSHA Establishment Search (website) | Same data as S44. | Page serves "Let's confirm you are human" (405) and 403 to curl; robots.txt 403. Not bypassed. | HTML form. | **manual only** |
| S46 | **KnowTheChain 2026 Food and Beverage** (BHRRC) | Forced-labour score for 45 companies: public Key findings PDF (15 MB). Update to S29. Measures disclosed policy and process, not whether forced labour occurred. | No licence text readable; the site is behind a Cloudflare challenge and its robots.txt is 403. A snippet of "Using Our Data" says BHRRC reserves the right to disallow uses it judges to harm human rights (page unread). | PDF at `media.business-humanrights.org/media/documents/KTC_2026_FB_Key_findings_report_EN_pAoYOPL.pdf`. | **manual only** (as S29) |
| S47 | **BHRRC company profiles and allegations** | Allegations, company responses and lawsuit profiles (seen only through search summaries). | Unread: Cloudflare blocked curl, WebFetch and a headless browser. | HTML only. | **avoid for automation**; an admin may cite one article. An allegation or a non-response is a claim, not a finding |
| S48 | **UK Modern Slavery Statement Registry** | 34,427 organisations, 24,174 statements, **written by the companies**. Key: organisation name. | "All content is available under the Open Government Licence v3.0, except where otherwise stated"; "You can also download statement data as CSV files" (https://modern-slavery-statement-registry.service.gov.uk). | CSV per year at `/download`; no robots file. | **automated**, low value for Ontario scoring (UK subsidiaries only) |
| S49 | Australia Modern Slavery Statements Register | About 17,900 statements. | Terms unread; the page asks users to re-register. | Search parameter not found; robots disallows `/admin/`, `/statements/file/`, `/compliance/`. | **manual only** until checked |
| S50 | Fairtrade, Rainforest Alliance, Fair Labor Association; US DOL ILAB List of Goods | Certification of **products or farm groups**, never a company (FLA accredits apparel, so it doesn't apply). The ILAB list is goods by country (cocoa from Côte d'Ivoire), with no company names. | FLA: users must not "disable, or otherwise interfere with security-related features of the Site or features that prevent or restrict use or copying of any content" (https://www.fairlabor.org/home/terms-of-use/). Fairtrade and Rainforest Alliance terms unreadable; `dol.gov` is 403. | HTML. | **manual only**; positive evidence for a named product line, or a flag on a risky ingredient. Not a company rating |
| S58 | **SEC 10-K text** (extends S20) | Item 3 Legal Proceedings and Item 1A name labour, human-rights, tax and political proceedings. Only US filers (Walmart, PepsiCo, Kraft Heinz, Mondelez); Nestlé and the Canadian companies don't file 10-Ks. | Terms re-read 2026-12-22: "Current max request rate: 10 requests/second", "Please declare your user agent in request headers", "Anyone can access and download this information for free"; information on sec.gov "is considered public information and may be copied or further distributed by users of the web site without the SEC's permission", and it asks to be cited. `www.sec.gov/robots.txt` doesn't disallow `/Archives/`; `data.sec.gov` has none (404). We send at most about 1 request a second per host, with the contact address of D-015. | `data.sec.gov/submissions/CIK….json`, then the newest 10-K under `/Archives/`. | **automated, built** (`run sec-10k` 1.0.0, P7.17, D-193): 15 of the 40 file one. Text for the AI to quote. Policy language in Item 1 is the company's claim; Item 3 is the useful part |

### 8.4 Politics and tax

| ID | Source | What and join key | Terms | Access and robots | Verdict |
|---|---|---|---|---|---|
| S51 | **Registry of Lobbyists** (federal) | Every registration since 1996, weekly. Key: client or corporation name (free text), registration number. | Dataset: "Open Data Licence Agreement - Office of the Commissioner of Lobbying" (https://open.canada.ca/data/en/dataset/70ef2117-1095-4d77-80eb-b87f2bada2a4). Licence read by the owner 2026-12-15 (version 2.0, modified 2026-07-16): "a worldwide, royalty-free, perpetual, non-exclusive licence to use the Information, including for commercial purposes"; attribution "Contains information licensed under the Open Data Licence Agreement — Office of the Commissioner of Lobbying"; excludes "Personal Information" (Privacy Act s.3). | The zip answered 403 with a Cloudflare challenge to every script. robots.txt carries `Content-Signal: search=yes,ai-train=no,use=reference` and disallows ClaudeBot. | **manual monthly download** (D-173), never scripted; organisation-level fields only, no names of individuals; attribution line shown. Registration alone is routine and not a negative |
| S52 | Elections Canada contributions | 118 MB zip, individuals almost entirely (corporate donations are banned federally; from my knowledge, the statute wasn't fetched). | "Open Government Licence - Canada" (https://open.canada.ca/data/en/dataset/ef1e3528-b570-4a42-92ef-18a9749af8f2). | `elections.ca/fin/oda/od_cntrbtn_audt_e.zip`; robots allows it. | **avoid** for company ratings (wrong unit) |
| S53 | Elections Ontario finance data | Party and candidate contributions. | "use software, devices, scripts, robots or any other means or processes (including crawlers, browser plugins and add-ons or any other technology) to scrape the sites or services or otherwise copy data from the sites or services" (https://www.elections.on.ca/en/terms-of-use.html). | HTML search only; robots permissive, terms override. | **avoid** |
| S54 | **Competition Bureau** news and consent agreements | The strongest legal-finding evidence on Canadian grocers. Key: release URL, free-text parties. | Canada.ca: "you may reproduce the materials in whole or in part for non-commercial purposes … without charge or further permission"; "you may not reproduce materials on this site … for the purposes of commercial redistribution without prior written permission" (https://www.canada.ca/en/transparency/terms.html). | The news JSON feed `api.io.canada.ca/io-server/gc/news/en/v2?dept=competitionbureau&format=json` answered 200 without a key. `canada.ca` robots disallows only search, menu and CRA paths. | **automated discovery**, classified into the review queue (finding, investigation or allegation). A headline, date, URL and our own one-line summary are within the terms; never the full text (D-173). **In use since P7.39** (`run competition-bureau`; terms re-read 2026-12-22, unchanged: a reproduction names the **complete** title and the author and says it is a copy of the version at the URL; re-read 2027-01-01, P7.51: credited on the method page, and the company page never cuts a source's title). 528 releases since 2016-11-21, not sorted by date; `api.io.canada.ca/robots.txt` is 404. What a release means was read by hand (`competition-bureau/matters.ts`), and the run names newer ones nobody has read |
| S55 | OpenSecrets | US money in politics. | "licensed under a Creative Commons Attribution-Noncommercial-Share Alike 3.0 United States License"; "Commercial republishing of OpenSecrets' data may involve a fee" (https://www.opensecrets.org/open-data/bulk-data). | Bulk needs a login; robots has the `ai-train=no` signal. | **avoid** |
| S56 | FEC / openFEC (US) | Committees and receipts; corporate PACs. | Acceptable use policy forbids use "for commercial purposes including, but not limited to training data for large language models, machine learning models or artificial intelligence models" (https://github.com/fecgov/FEC/blob/master/ACCEPTABLE-USE-POLICY.md). | `api.open.fec.gov` robots: `Disallow: /v1/*`. | **avoid** (manual citation of one committee page only if the owner allows) |
| S57 | **US Senate LDA** (`lda.gov`) | Federal lobbying filings: client, registrant, expenses, issues. Key: client name (fuzzy: "Metro Inc" matched "Metropolitan Opera Association"). | "Data accessed through LDA.gov do not, and should not, include controls over its end use" (https://lda.gov/api/tos/, re-read 2026-12-22). Users should cite the date of access and "must clearly state that 'Senate Office of Public Records cannot vouch for the data or analyses derived from these data after the data have been retrieved from LDA.gov.'" No Senate seal. Since P7.51 (terms re-read 2027-01-01, unchanged) the sentence is on the method page and each citation shows the day it was read. Anonymous 15 requests a minute, 120 with a free key. | REST JSON at `lda.gov/api/v1/filings/`; robots: `Allow: /api/v1/` with `Crawl-delay: 4`. Quarterly. | **automated** since P7.40 (`run us-lda`, D-199): the company's registrant ID and exact client name, one document a year. No name of a lobbyist or contact is stored |
| S59 | **SEC XBRL tax facts** (extends S20) | `EffectiveIncomeTaxRateContinuingOperations` and `IncomeTaxExpenseBenefit` per CIK and year; Exhibit 21 jurisdictions. | As S20. Tested with a declared User-Agent: 200 for Walmart, PepsiCo, Kraft Heinz, Mondelez. | `data.sec.gov/api/xbrl/companyconcept/CIK##########/us-gaap/<tag>.json`. Then the filing's `FilingSummary.xml` and income statement page under `/Archives/`. The ready-made rate tag isn't used. | **automated, built** (`run sec-xbrl` 1.0.0, P7.17, D-193; terms as re-read for S58). One year is not evidence (Kraft Heinz: -2.205 FY2024, -0.074 FY2025). Haven counts need an owner-approved jurisdiction list |
| S60 | Fair Tax Mark, ITEP, Tax Justice Network, EU public country-by-country reports, CRA | Fair Tax Mark certifies 275 mostly UK businesses (none of ours in the static list). ITEP reports US effective rates (`/terms-of-use` is 404; robots blocks named scrapers). TJN scores countries, not companies. EU CbC has no central register. CRA publishes no company data. | Unread or none. | HTML or PDF. | **manual only** (ITEP, Fair Tax Mark, EU reports); **avoid** TJN for company scoring |

### 8.5 What the catalog already holds

- **Wikipedia summaries** (S19): context only. They support no rating in any category and almost nothing for politics or tax.
- **About 80 SEC filings** (S20): subsidiary names and jurisdictions, half of a tax-haven signal, usable once the owner approves the haven list.
- **Legacy certifications and events:** untrusted until the owner approves them in the portal (not read here).

### 8.6 Coverage: 10 of the first 40 scoring-list companies, looked up by hand

Companies by products covered on 2026-12-15: Empire, George Weston (Loblaw), Metro, Walmart, PepsiCo, Nestlé, Kraft Heinz, Mondelez, Maple Leaf Foods, Saputo. "Not found" is a miss in the method named, not proof of a clean record. `n/a` = the source can't cover that company.

**Environment**

| Company | NPRI 2024 | GHGRP | SBTi | WBA Food and Agriculture | openFDA |
|---|---|---|---|---|---|
| Empire | none | none | found: validated near-term, 1.5 °C, 2030; long-term status "Commitment Removed", "Expired commitment" | Sobey's: 16.0 | n/a |
| George Weston | none ("Weston Bakeries" is a name hit only) | none | Loblaw found (validated, 1.5 °C, 2030, updated 2024-04); George Weston not in the file | Loblaw: 15.9 | n/a |
| Metro | "Metro Richelieu Inc." name hit, unconfirmed | none | found: the row "METRO" is Metro Inc. by its LEI and ISIN (P7.39), "Commitment Removed"; "Metro AG" is the German company | no page found | n/a |
| Walmart | Walmart Canada Logistics ULC, 3 sites | none | found: 1.5 °C, FY2031; net-zero "Commitment Removed" | 17.8 | 4 recalls |
| PepsiCo | found (Cambridge ON, Peterborough ON) | found (PepsiCo Canada ULC) | found: validated, net-zero 2050 | 24.6 | 24 |
| Nestlé | found (Nestle Canada Inc.) | none | found: validated, net-zero 2050 | 53.2 (4th) | 80 |
| Kraft Heinz | none ("Kraft Foods Inc." is a legacy name) | none | found: validated, net-zero 2050 | 22.1 | 35 |
| Mondelez | found (Mondelez Canada Inc) | found | found: validated, net-zero 2050 | 38.2 | 45 |
| Maple Leaf | found (7 facilities) | found | found: validated, well-below 2 °C, 2030 | no page found | none |
| Saputo | found (14 facilities) | found | found: validated, 1.5 °C | 18.0 | 24 |

ECHO name searches found US facilities for Walmart, Nestlé, Kraft Heinz and Mondelez, but a name hit is not corporate ownership. CDP was not looked up (S34).

**Animal welfare** (both checked against the rendered pages in P7.41; the full list of 40 values is in `ANIMAL_WELFARE_ENTRIES.md`)

| Company | BBFAW 2025 | MFA Canada Scorecard 2026 |
|---|---|---|
| Empire | Tier 6 (F) | Sobeys cage-free 17.5% (2025), "No policy" on the Better Chicken Commitment, "No reporting", "No roadmaps" |
| George Weston | **not assessed**; Loblaw Companies: Tier 6 (F) | Loblaws cage-free 18% (2025), "No policy", "84% private label fresh chicken CAS" |
| Metro | Tier 5 (F) | cage-free 14% of sales (2026), "No policy" |
| Walmart | Tier 6 (F) | Walmart Canada 9% (2025), "No policy", "No reporting" |
| PepsiCo | **not assessed** | not found |
| Nestlé | Tier 5 (F) | 81.7% (worldwide; deadline 2025), Better Chicken policy (2024). Corrected in P7.41: the 39% first written here is Restaurant Brands' row |
| Kraft Heinz | Tier 5 (F) | 67% (2025), "No policy", "No reporting" |
| Mondelez | Tier 6 (F) | not found |
| Maple Leaf | Tier 4 (E), checked on the rendered page (P7.41) | reports progress on the Better Chicken Commitment; "fully transitioned to controlled-atmosphere stunning"; no total score found |
| Saputo | Tier 5 (F) | not found (a dairy company; the scorecard covers eggs and chicken) |

**Labour and human rights** (S-211 and KnowTheChain from the report PDF; Ontario counts from the 2023 CSV, as rows, not incidents)

| Company | S-211 report (company's own) | Ontario OHS 2023 rows / workplaces / rows with an order | KnowTheChain 2026 (0 to 100) | WBA Social / CHRB | UK MSA |
|---|---|---|---|---|---|
| Empire | found (2024, 2025) | 247 / 76 / 166 | 7 | Social 21.8 | none |
| George Weston | joint report with Loblaw (2024) | Loblaw group: 663 / 217 / 396 | not benchmarked; Loblaw 12 | no page (404 on 4 guesses); Loblaw Social 29.6 | none |
| Metro | found (2024 to 2026) | 145 / 67 / 70 | 7 | no page (`metro-ag` is a different company) | none |
| Walmart | Wal-Mart Canada Corp. (2025 only) | 171 / 75 / 59 | 25 | Social 21.3 | none |
| PepsiCo | PepsiCo Canada (2024, 2025) | 47 / 10 / 18 | **not in the 45** | CHRB 42.9; Social 26.4 | Walkers Snack Foods (ownership link assumed from the name) |
| Nestlé | Nestlé Canada Inc. (2024, 2025) | 14 / 4 / 0 | 26 | CHRB 79.0; Social 73.2 | Nestlé UK Ltd 2020 to 2026 |
| Kraft Heinz | Kraft Heinz Canada ULC | 7 / 1 / 7, **unreliable** (name pattern) | 8 | Social 42.1 | none |
| Mondelez | Mondelez Canada Inc. | 20 / 7 / 10 | 30 | CHRB 54.6; Social 51.4 | none |
| Maple Leaf | found (2024 to 2026) | 42 / 12 / 18 | **not in the 45** | no page (404) | none |
| Saputo | Saputo Inc. | 12 / 3 / 2 | 3 | Social 7.4 | Saputo Dairy UK Ltd 2022 |

OSHA and WHD (S44, S45) and the Australian register (S49) were not looked up for any company: a gap, not a no-hit. BHRRC (S47) shows allegations for Nestlé, PepsiCo, Mondelez and Walmart in search summaries only. Nestlé scores 79.0 on CHRB and 26 on KnowTheChain: the two measure different things, so the app must not blend benchmarks into one number.

**Politics and tax**

| Company | Registry of Lobbyists | Competition Bureau | US LDA, 2025 filings | FEC committee | SEC effective tax rate |
|---|---|---|---|---|---|
| Empire | not verified (blocked) | consent agreement on grocery property controls, 2026-09-22 (a different matter from bread) | 0 | none | not a filer |
| George Weston | Loblaw seen on a third-party mirror, not official | Loblaw and Weston Foods announced in 2017 that they took part in bread price-fixing (immunity applicants); **Canada Bread pleaded guilty to four counts of price-fixing, fined $50 million, 2023-06-21**, but it was **Maple Leaf Foods' unit at the time**, not Weston's (corrected in P7.6: "At the time of the price-fixing, Canada Bread was under the ownership of Maple Leaf Foods"); "Weston, Loblaw and GWL received immunity from prosecution" (not a conviction); a class-action settlement of about $500M in 2025 is reported by secondary sources only | 0 | none | not a filer |
| Metro | not verified | bread: search warrants, "continues to investigate", no outcome | false hit only | not searched | F-6 ADR only |
| Walmart | not verified | bread: search warrants, no outcome | 53 filings | C00093054 | 0.244 (FY2026), 0.234 |
| PepsiCo | not verified | none found | 25 | C00039321 | 0.194 (FY2024), 0.19 |
| Nestlé | not verified | none found | 12 (Nestle USA) | inactive committees | not a filer |
| Kraft Heinz | not verified | none found | 22 | C00077701 | -2.205 (FY2024), -0.074 (FY2025) |
| Mondelez | not verified | none found | 26 | C00529073 | 0.235, 0.259 |
| Maple Leaf | mirror shows an active registration (not official) | Canada Bread, its unit during the bread conduct, pleaded guilty in 2023 (found in P7.6) | 0 | none | not a filer |
| Saputo | official listing shows an in-house entry (2024-05-29) | none found | 0 | none | F-6 ADR only |

Sources: the bread release is https://www.canada.ca/en/competition-bureau/news/2023/06/canada-bread-sentenced-to-50-million-fine-after-pleading-guilty-to-fixing-wholesale-bread-prices.html; the Empire agreement is https://www.canada.ca/en/competition-bureau/news/2026/09/competition-bureau-reaches-agreement-with-sobeys-parent-company-empire-to-address-grocery-property-controls.html. Sobeys, Metro, Walmart Canada and Giant Tiger must **not** be rated negatively on bread: the Bureau has found no outcome for them. A search with no Bureau hit for the other six is a miss, not a clean record.

### 8.7 Least evidence that supports a rating, and what "no evidence" produces

These feed the rubric (P7.6, owner approval). They are recommendations.

**For every category:** no evidence means **no rating for that category**, shown as "not enough evidence". It is never a default `Mixed` and never a positive. Absence from a regulator's file is not a clean record. A rating needs at least one **independent** document from the source types below, with a date, plus any claim from the company marked as the company's.

| Category | Least evidence for a rating | Can't be scored from this alone |
|---|---|---|
| **Environment** | One regulator or benchmark fact matched on a stable key: GHGRP or NPRI record (Business Number or legal name), an SBTi record (LEI) or a WBA score. | A Wikipedia summary; the company's sustainability report or CDP response; a target alone (SBTi shows Empire's and Walmart's long-term commitments lapsed). GHGRP covers only sites at 10 kt or more, so a retailer with no record has no evidence either way. |
| **Animal welfare** | One independent benchmark (BBFAW tier or the MFA scorecard) **plus** the company's own policy and its reported progress. | The company's own cage-free percentage (its claim). BBFAW measures disclosure: Tier 6 is "not disclosed". Nothing here shows farm conditions or whether a pledge was met. George Weston has no BBFAW tier of its own: Loblaw's can't be copied across without the owner's parent-score rule. |
| **Labour** | One independent finding or benchmark (KnowTheChain, WBA, a regulator order matched to the parent with the match checked), with its context (window, count per establishment, order type). | An S-211 report or UK statement (the company's claim). A raw Ontario order count (store count drives it; an order is not a conviction). An allegation or "did not respond" on BHRRC. |
| **Human rights** | One independent benchmark (CHRB, KnowTheChain, WBA Social) or a court or regulator finding. | A certification (one product line, not the company). Policy language in a 10-K's Item 1. The ILAB goods list (commodities, not companies). |
| **Politics and tax** | Two independent primary facts: a quantified lobbying record (LDA, Registry) plus a legal finding or a disclosure benchmark; for tax, three years of effective rate from filings plus a reviewed Exhibit 21 haven count. | A lobbying registration or a PAC (routine for every large company). One year's tax rate. An investigation or search warrant (context only). The Canadian-only companies have no public tax data from any automated source, so they get no tax rating. |

Where a category falls short of two sources that aren't the company itself, the gap is stated: **animal welfare** has BBFAW and MFA (both manual only); **tax** for Canadian-only companies has none.

### 8.8 Build order for P7.16 and P7.17 (automated sources, by companies covered per unit of work)

1. **WBA company pages** (S35): found for 8 of the 10 looked up, static HTML, CC BY 4.0, serves three categories. Built in P7.16; terms re-read 2026-12-21.
2. **SEC XBRL tax facts and 10-K Legal Proceedings** (S59, S58): reuses the S20 client and host. Built in P7.17. The rest is split over the tasks Evidence (c) to (f). **SBTi and the Competition Bureau (items 9 and 6) move to the front:** of what is left, only they give a signal under RUBRIC v1; the others are context. Recalls are no rubric category, so no evidence task builds them.
3. **GHGRP and NPRI** (S32, S31): bulk CSVs, 7 of 10 found; match by Business Number or legal name, then review.
4. **S-211 reports** (S42): all 10 found; the PDFs are the company's claim, so it adds context and disclosure, not a rating. Built in P7.40: 40 of 42 filers have a readable report; terms re-read 2026-12-22.
5. **US LDA** (S57): exact client name. Built in P7.40: 20 companies for 2025; terms re-read 2026-12-22.
6. **Competition Bureau feed** (S54): all Canadian grocers, few findings; headline, date, link and our own summary only (D-173). Built in P7.39: 20 releases about 11 companies, read by hand; terms re-read 2026-12-22.
7. **Ontario OHS** (S43): all 10 found, but the weakest evidence per row; only with the context rules above.
8. **UK modern slavery** (S48), **CFIA and openFDA recalls** (S37, S38): low value; product-level safety events rather than category evidence.
9. **SBTi** (S33): weekly XLSX, LEI or ISIN join, credited and non-commercial-only (D-173). Built in P7.39: 26 companies; terms re-read 2026-12-22. **Later:** DOL (S44) after a key and licence check.

### 8.9 Owner decisions (D-173, 2026-12-15)

- **Avoid:** CDP (S34), Elections Ontario (S53), OpenSecrets (S55), FEC (S56).
- **BBFAW (S39):** by hand with a citation and link, non-commercial-only; the owner asks for written authorisation.
- **SBTi (S33):** automated weekly download with credit, non-commercial-only.
- **canada.ca (S54, S42 pages):** headline, date, link and our own summary; never the full text.
- **Registry of Lobbyists (S51):** licence read (commercial use allowed, attribution required, personal information excluded); monthly manual download, organisation-level fields only; never scripted.
- **BHRRC and KnowTheChain (S46, S47):** cite by hand only.
- **Tax-haven list:** P7.6 drafts it from GAO-08-778 for the owner's review; the count is context only.
