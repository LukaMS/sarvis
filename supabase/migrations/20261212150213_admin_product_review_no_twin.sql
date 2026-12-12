-- P5.7: products.gtin is unique, so admin_product_review has no same-GTIN list (D-131). The first
-- migration file now matches this body; this one is what was applied on dev after it.

create or replace function public.admin_product_review(p_product_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_product jsonb;
  v_ids text[];
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  select to_jsonb(p) || jsonb_build_object(
           'source_key', s.key,
           'brand', (select jsonb_build_object('id', b.id, 'slug', b.slug, 'name', b.name,
                       'status', b.status, 'review_status', b.review_status)
                       from public.brands b where b.id = p.brand_id),
           'category', (select jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'level', c.level)
                          from public.categories c where c.id = p.category_id))
    into v_product
    from public.products p join public.sources s on s.id = p.source_id
   where p.id = p_product_id;
  if v_product is null then
    raise exception 'No product %', p_product_id using errcode = 'P0002';
  end if;

  select coalesce(array_agg(x), '{}') into v_ids from (
    select p_product_id::text x
    union all select f.id::text from public.product_features f where f.product_id = p_product_id
    union all select t.id::text from public.transparency_steps t where t.product_id = p_product_id
  ) y;

  return jsonb_build_object(
    'product', v_product,
    'features', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('source_key', s.key,
               'queue_id', (select q.id from public.review_queue q
                             where q.status = 'open' and q.item_table = 'product_features' and q.item_id = x.id::text
                             order by q.id limit 1))
             order by x.sort_order, x.created_at)
        from public.product_features x join public.sources s on s.id = x.source_id
       where x.product_id = p_product_id), '[]'),
    'steps', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('source_key', s.key,
               'queue_id', (select q.id from public.review_queue q
                             where q.status = 'open' and q.item_table = 'transparency_steps' and q.item_id = x.id::text
                             order by q.id limit 1))
             order by x.step_number)
        from public.transparency_steps x join public.sources s on s.id = x.source_id
       where x.product_id = p_product_id), '[]'),
    'queue', coalesce((
      select jsonb_agg(to_jsonb(q) order by q.id)
        from public.review_queue q
       where q.status = 'open' and q.item_id = any (v_ids)
         and q.item_table in ('products', 'product_features', 'transparency_steps')), '[]'));
end;
$$;

comment on function public.admin_product_review(uuid) is
  'Admin: one product with brand, category, source, features, steps and open queue rows (P5.7, D-131).';
