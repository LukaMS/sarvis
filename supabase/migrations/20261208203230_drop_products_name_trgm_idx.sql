-- P4.44: drop the unused expression index on products. Since P4.18 the name channels and
-- active_products_named read products.name_key, which has its own trigram index
-- (products_name_key_trgm_idx, D-109). The old index on normalize_match_text(name) took ~7.5 MB of
-- the 500 MB free tier and was only maintained on every write.
drop index public.products_name_trgm_idx;
