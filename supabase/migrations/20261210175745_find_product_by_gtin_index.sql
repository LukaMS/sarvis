-- P4B.3: find_product_by_gtin as two index lookups (primary code, then gtin_alt) instead of one OR that
-- forced a sequential scan of products (53 ms at 96k rows). Same result and visibility (D-119).
create or replace function public.find_product_by_gtin(p_gtin text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from (
    select p.id, 0 as rank
    from public.products p
    where p.gtin = p_gtin
      and p.status = 'active' and p.review_status = 'approved' and not p.is_generic
    union all
    select p.id, 1
    from public.product_identifiers i
    join public.products p on p.id = i.product_id
    where i.scheme = 'gtin_alt' and i.value = p_gtin
      and p.status = 'active' and p.review_status = 'approved' and not p.is_generic
  ) m
  order by rank, id
  limit 1;
$$;
