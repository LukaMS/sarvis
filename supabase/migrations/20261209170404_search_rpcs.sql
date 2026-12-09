-- P4B.1 Search: typed lookup of products and companies for the Search tab (D-117).
--
-- search_products: active, approved, non-generic products whose name (products.name_key, trigram index)
-- or whose brand's name contains the typed text. A substring match through gin_trgm_ops, so it needs 3 or
-- more letters. Ranked: name starts with the text, then a whole-word hit, then similarity, then name.
-- security invoker: RLS still decides what anon sees; review_status is checked here too, as in
-- match_product_candidates. Generic items (P4.28) are left out.
create function public.search_products(q text, max_rows integer default 20, skip_rows integer default 0)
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
  select p.id, p.name, b.name, p.quantity_text, p.image_key, o.company_slug, o.company_name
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

comment on function public.search_products(text, integer, integer) is
  'Products whose name or brand name contains the typed text (3+ letters), best first. Visible products only (P4B.1).';

-- search_companies: companies (not rejected or merged) whose name or an alias contains the text.
create function public.search_companies(q text, max_rows integer default 20, skip_rows integer default 0)
returns table (
  slug text,
  name text,
  country text,
  kind text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_q text := public.normalize_match_text(coalesce(search_companies.q, ''));
  v_esc text;
begin
  if char_length(v_q) < 3 then
    return;
  end if;
  v_esc := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
  select c.slug::text, c.name, c.country::text, c.kind
  from public.companies c
  where c.status = 'active'
    and (
      public.normalize_match_text(c.name) like '%' || v_esc || '%'
      or exists (
        select 1 from unnest(c.aliases) as a(alias)
        where public.normalize_match_text(a.alias) like '%' || v_esc || '%'
      )
    )
  order by
    (public.normalize_match_text(c.name) like v_esc || '%') desc,
    extensions.similarity(public.normalize_match_text(c.name), v_q) desc,
    c.name,
    c.slug
  limit least(greatest(search_companies.max_rows, 1), 50)
  offset greatest(search_companies.skip_rows, 0);
end;
$$;

comment on function public.search_companies(text, integer, integer) is
  'Active companies whose name or alias contains the typed text (3+ letters), best first (P4B.1).';

revoke execute on function public.search_products(text, integer, integer) from public;
revoke execute on function public.search_companies(text, integer, integer) from public;
grant execute on function public.search_products(text, integer, integer) to anon, authenticated;
grant execute on function public.search_companies(text, integer, integer) to anon, authenticated;
