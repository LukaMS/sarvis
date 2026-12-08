-- P4.28 (D-107): generic items, the products for things sold without a barcode (bananas, chicken
-- breast). A generic item has no GTIN, no brand and no owner, and sits in a leaf category.
--   is_generic: marks them; the shape check keeps them brand-free and categorised.
--   name_fr: the French name (the English one is `name`).
--   aliases: receipt spellings the matcher (P4.18) reads as extra names for the product.
alter table public.products
  add column is_generic boolean not null default false,
  add column name_fr text check (char_length(name_fr) between 1 and 500),
  add column aliases text[] not null default '{}'
    check (array_position(aliases, null) is null and cardinality(aliases) <= 40),
  add constraint products_generic_shape check (
    not is_generic or (gtin is null and brand_id is null and brand_text is null and category_id is not null)
  );

comment on column public.products.is_generic is
  'A generic item (bananas, chicken breast): no GTIN, no brand, no owner, a leaf category. Seeded by the generic-items job (P4.28).';
comment on column public.products.name_fr is 'French name; used by generic items (P4.28). Null elsewhere.';
comment on column public.products.aliases is
  'Receipt spellings of a generic item, lower-case (P4.28); the matcher (P4.18) reads them as extra names. Empty elsewhere.';

create index products_generic_category_idx on public.products (category_id) where is_generic;
