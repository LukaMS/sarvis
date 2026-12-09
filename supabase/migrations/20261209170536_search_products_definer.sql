-- P4B.1 (D-117): under RLS no trigram operator is leakproof, so as anon the planner can't use
-- products_name_key_trgm_idx at all (seq scan, 55-90 ms and growing with the catalog). The function
-- therefore runs as its owner and applies, by hand, the same visibility anon gets: active, approved,
-- non-generic products and approved brand/ownership links. It returns only the display columns.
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
security definer
set search_path = ''
as $$
declare
  v_q text := public.normalize_match_text(coalesce(search_products.q, ''));
  v_esc text;
begin
  if char_length(v_q) < 3 then
    return;
  end if;
  v_esc := replace(replace(replace(v_q, '\', '\'), '%', '\%'), '_', '\_');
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
    where b.name_key like '%' || v_esc || '%'
      and b.status = 'active' and b.review_status = 'approved'
      and p.status = 'active' and p.review_status = 'approved' and not p.is_generic
  ),
  page as (
    select p.id, p.name, p.brand_id, p.quantity_text, p.image_key,
      (p.name_key like v_esc || '%') as starts, (p.name_key like '% ' || v_esc || '%') as word,
      extensions.similarity(p.name_key, v_q) as sim
    from hits h
    join public.products p on p.id = h.id
    order by starts desc, word desc, sim desc, p.name, p.id
    limit least(greatest(search_products.max_rows, 1), 50)
    offset greatest(search_products.skip_rows, 0)
  )
  select g.id, g.name, b.name, g.quantity_text, g.image_key, o.company_slug::text, o.company_name
  from page g
  left join public.brands b on b.id = g.brand_id and b.status = 'active' and b.review_status = 'approved'
  left join public.brand_current_owner o on o.brand_id = b.id
  order by g.starts desc, g.word desc, g.sim desc, g.name, g.id;
end;
$$;

comment on function public.search_products(text, integer, integer) is
  'Products whose name or brand name contains the typed text (3+ letters), best first. Security definer with the anon visibility rules spelled out, so the trigram index can serve it (P4B.1, D-117).';

revoke execute on function public.search_products(text, integer, integer) from public, anon, authenticated;
grant execute on function public.search_products(text, integer, integer) to anon, authenticated;
