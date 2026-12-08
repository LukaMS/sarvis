# Generic items

Products for things sold without a barcode: bananas, chicken breast, a baguette, bulk almonds (P4.28, D-107). A receipt line for one of these matches a generic item, so it counts in spending. The app shows them as "fresh item, no brand" (Phase 8): no brand, no owner, no grade.

## Shape

A `products` row with `is_generic = true`, no GTIN, no `brand_id`, no `brand_text`, and a leaf category (check `products_generic_shape`). Extra columns: `name_fr` (French name; `name` is English) and `aliases` (receipt spellings, lower-case).

- Source `sarvis-derived`, `external_id = generic:<key>`, `method = derived`, `method_version = generic-items@<list version>`, `source_url` = this file.
- Approved on insert (`decision_method = auto`), as reference data like the taxonomy. `category_rule = 90`.
- An admin's decision (rejected, merged, not approved) or a `locked_fields` column is never overwritten by the job.

## The list

`pipeline/src/jobs/generic-items-list.ts` (`GENERIC_ITEMS`, version in `GENERIC_ITEMS_VERSION`). 189 items, each in one of the 84 `categories.sold_loose` leaves of the taxonomy (produce, meat and seafood, deli, bakery, bulk grains, legumes, nuts and dried fruit). Names follow the leaf names and the StatCan table 18-10-0245-01 product list. Aliases are plain English and French receipt spellings (singular and plural, common variety, "bulk" forms). Unit tests check that every item sits in a sold-loose leaf and that no spelling belongs to two items.

To change it: edit the list, bump the version, run `npm run pipeline -- job generic-items`. Only new or changed items are written, and a re-run reads 0.

## Not included

- **PLU codes.** Check the IFPS terms first; a separate task if wanted.
- **Prices.** StatCan reference prices stay on the categories they already map to.
- **Abbreviations** such as `RST BF` or `BNLS SKLS CHK BRST`. Expanding those is the matcher's job (P4.18).
