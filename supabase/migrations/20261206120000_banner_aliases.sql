-- P4.29 Banner seed (D-098): the spellings a receipt header or a store name uses for a banner.
-- An added column (mirrors brands.aliases), so nothing is dropped. The banner-seed job compares
-- them case-, accent- and punctuation-insensitively.

alter table public.banners
  add column aliases text[] not null default '{}'
    check (array_position(aliases, null) is null and cardinality(aliases) <= 50);

comment on column public.banners.aliases is
  'Spellings of the banner (receipt headers, store names, other-language names), name included. Folded before comparing (D-098).';
