-- P4B.3 Barcode scan: the product id for a GTIN-14 (D-119). Looks at products.gtin, then gtin_alt identifiers.
-- Same visibility as get_product (D-118): active, approved, non-generic. Returns no row on a miss.
create function public.find_product_by_gtin(p_gtin text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.products p
  where p.status = 'active' and p.review_status = 'approved' and not p.is_generic
    and (
      p.gtin = p_gtin
      or exists (
        select 1 from public.product_identifiers i
        where i.product_id = p.id and i.scheme = 'gtin_alt' and i.value = p_gtin
      )
    )
  order by (p.gtin = p_gtin) desc, p.id
  limit 1;
$$;

comment on function public.find_product_by_gtin(text) is
  'Visible product id for a GTIN-14 (primary or alternate code), or null. Security definer with the anon visibility rules spelled out (P4B.3, D-119).';

revoke execute on function public.find_product_by_gtin(text) from public, anon, authenticated;
grant execute on function public.find_product_by_gtin(text) to anon, authenticated;
