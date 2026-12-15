# Seed catalog for the local stack

A slice of the dev catalog (P6.13), as NDJSON, one file per table, with the **same ids as dev**.
`manifest.json` lists each file's rows, bytes and sha256, and the tables the loader replaces whole
(`sources`, `categories`, `price_sanity_bounds`: the migrations create them with ids of their own).

- Load: `supabase db reset --local`, then `npm run seed:local`. It prints exported, present and equal
  rows per table and exits 1 on any difference. The SQL tests pass before and after the load.
- Rebuild (reads dev, needs `PIPELINE_TARGET=dev`): `npm run pipeline -- export seed`. The same dev
  data gives the same bytes. The roots (companies, products, GTINs, search terms) are at the top of
  `pipeline/src/exports/seed.ts`; a spec that needs another row adds it there. The review queue holds
  the open rows about the seed's own rows, plus the first row of each kind `QUEUE_HEADS` names (and a
  dozen new brands, for a second page of subjects) with what they are about (P6.14). Keep the files
  under 1 MB in all (D-166).
- The Playwright e2e reads it (P6.14): `npm run e2e` refuses an empty catalog.
- Left out: `profiles`, `auth` rows and anything naming a person. Links to runs, raw objects, AI calls
  and people the seed doesn't hold are null. No raw files (storage) are included.

## Attributions

- Product rows come from [Open Food Facts](https://world.openfoodfacts.org), © its contributors,
  under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/); images are CC BY-SA and are not
  included (rows hold only an image key).
- Company summaries are text from Wikipedia, under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); each row's document names the page
  and revision.
- Wikidata and SEC EDGAR facts are public domain (CC0 and US government data).
- Price rows come from Open Prices and the stores' own public pages, as `docs/catalog/SOURCES.md`
  records for each source.
