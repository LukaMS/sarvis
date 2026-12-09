-- P4B.1: brands.name_key, as products.name_key (D-109). The expression index on
-- normalize_match_text(name) can't serve a query under RLS, so the brand lookup seq-scanned (160 ms).
-- (The search_products body this migration also replaced was replaced again by 20261209170536.)
alter table public.brands
  add column name_key text generated always as (public.normalize_match_text(name)) stored;
comment on column public.brands.name_key is 'normalize_match_text(name), stored for the trigram index and search (P4B.1).';
create index brands_name_key_trgm_idx on public.brands using gin (name_key extensions.gin_trgm_ops);
