-- P4B.2 Product page: one product with its brand, owner chain, labels and source (D-118).
-- Runs as its owner and spells out anon's visibility, as search_products does (D-117): an active, approved,
-- non-generic product; the brand only when active and approved; owner links and parent edges only when
-- approved and current (brand_current_owner / company_ultimate_parent already filter those).
-- chain: companies from the brand's owner up to the top parent, nearest first (empty with no owner).
create function public.get_product(p_id uuid)
returns table (
  product_id uuid,
  name text,
  gtin text,
  quantity_text text,
  image_key text,
  brand_name text,
  brand_slug text,
  owner_relation text,
  chain jsonb,
  labels text[],
  source_name text,
  source_url text,
  source_licence text,
  source_attribution text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id, p.name, p.gtin::text, p.quantity_text, p.image_key,
    b.name, b.slug::text, o.relation,
    coalesce((
      select jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'kind', c.kind) order by t.ord)
      from unnest(u.path) with ordinality as t(cid, ord)
      join public.companies c on c.id = t.cid
    ), '[]'::jsonb),
    coalesce((
      select array_agg(l.name order by l.name)
      from public.labels l
      where l.id = any (p.label_codes)
    ), '{}'),
    s.name,
    coalesce(p.source_url, replace(s.url_template, '{external_id}', p.external_id)),
    s.licence, s.attribution_text
  from public.products p
  join public.sources s on s.id = p.source_id
  left join public.brands b
    on b.id = p.brand_id and b.status = 'active' and b.review_status = 'approved'
  left join public.brand_current_owner o on o.brand_id = b.id
  left join public.company_ultimate_parent u on u.company_id = o.company_id
  where p.id = p_id
    and p.status = 'active' and p.review_status = 'approved' and not p.is_generic;
$$;

comment on function public.get_product(uuid) is
  'One visible product with brand, owner chain (nearest first), labels and source, for the product screen. Security definer with the anon visibility rules spelled out (P4B.2, D-118).';

revoke execute on function public.get_product(uuid) from public, anon, authenticated;
grant execute on function public.get_product(uuid) to anon, authenticated;
