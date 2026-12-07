-- P4.13 Brand rows and product links (D-101). The link-brands job sets products.brand_id for a
-- batch of products at a time: one PostgREST update per product would be ~84,000 requests on the
-- first run, so the job sends (id, brand) pairs, as set_product_categories does (P4.9).
--
-- Only brand_id changes. A row is left alone when its locked_fields hold brand_id (an admin
-- decision) or it already holds that brand (so a re-run updates 0 rows). brand_text stays.
-- Returns the ids it changed.
create function public.set_product_brands(
  ids uuid[],
  brand_ids uuid[]
)
returns setof uuid
language sql
volatile
security invoker
set search_path = ''
as $$
  update public.products p
  set brand_id = c.brand_id
  from unnest(set_product_brands.ids, set_product_brands.brand_ids) as c(id, brand_id)
  where p.id = c.id
    and c.brand_id is not null
    and not (p.locked_fields && array['brand_id'])
    and p.brand_id is distinct from c.brand_id
  returning p.id;
$$;

comment on function public.set_product_brands(uuid[], uuid[]) is
  'Sets products.brand_id in one batch, skipping rows with brand_id locked and rows already equal. Pipeline only (P4.13, D-101).';

revoke execute on function public.set_product_brands(uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.set_product_brands(uuid[], uuid[]) to service_role;
