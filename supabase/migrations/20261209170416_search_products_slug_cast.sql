-- P4B.1: companies.slug is the slug domain; the RPC returns text, so cast it.
create or replace function public.search_products(q text, max_rows integer default 20, skip_rows integer default 0)
returns table (
  product_id uuid,
  name text,
  brand_name text,
  quantity_text text,
  image_key text,
  owner_company_slug text,
  owner_company_name text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_q text := public.normalize_match_text(coalesce(search_products.q, ''));
  v_esc text;
begin
  if char_length(v_q) < 3 then
    return;
  end if;
  v_esc := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
  with hits as (
    select p.id
    from public.products p
    where p.name_key like '%' || v_esc || '%'
      and p.status = 'active' and p.review_status = 'approved' and not p.is_generic
    union
    select p.id
    from public.brands b
    join public.products p on p.brand_id = b.id
    where public.normalize_match_text(b.name) like '%' || v_esc || '%'
      and b.status = 'active'
      and p.status = 'active' and p.review_status = 'approved' and not p.is_generic
  )
  select p.id, p.name, b.name, p.quantity_text, p.image_key, o.company_slug::text, o.company_name
  from hits h
  join public.products p on p.id = h.id
  left join public.brands b on b.id = p.brand_id
  left join public.brand_current_owner o on o.brand_id = b.id
  order by
    (p.name_key like v_esc || '%') desc,
    (p.name_key like '% ' || v_esc || '%') desc,
    extensions.similarity(p.name_key, v_q) desc,
    p.name,
    p.id
  limit least(greatest(search_products.max_rows, 1), 50)
  offset greatest(search_products.skip_rows, 0);
end;
$$;
