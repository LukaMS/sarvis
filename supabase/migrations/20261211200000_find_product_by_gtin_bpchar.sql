-- P4B.8: find_product_by_gtin took 4-5 s on the dev catalog (statement timeouts under load, shown as
-- "You appear to be offline" on the Scan tab). products.gtin is bpchar and the parameter is text, so
-- `p.gtin = p_gtin` compared as text and could not use products_gtin_key. Cast the parameter instead.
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
    where p.gtin = p_gtin::bpchar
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
