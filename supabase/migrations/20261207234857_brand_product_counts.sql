-- P4.14 (D-103): products per brand, for the brand-candidates job. A company whose owned brands
-- have products sells groceries; one whose only brands are Wikidata rows with no products may be
-- an unrelated namesake (Tyson Hotel). Pipeline only.
create function public.brand_product_counts()
returns table (brand_id uuid, products bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.brand_id, count(*) as products
  from public.products p
  where p.brand_id is not null
  group by p.brand_id
  order by p.brand_id;
$$;

comment on function public.brand_product_counts() is
  'Products per brand (brands with at least one). Pipeline only (P4.14, D-103).';

revoke execute on function public.brand_product_counts() from public, anon, authenticated;
grant execute on function public.brand_product_counts() to service_role;
