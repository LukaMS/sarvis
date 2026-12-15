-- P7.5 admin_scoring_targets(): the ordered list of companies to score.
-- One row per top parent (company_ultimate_parent, D-097) that users can see, with the active
-- products under it, its share and running share of the products that have a known owner, its
-- subsidiaries and brands counted, and its score state. Each product's chain is cut at the first
-- hidden company, as get_product does (D-144), so a hidden company is never a target, and a
-- defunct one is skipped (a defunct company gets no new score). Admin only; the service role may
-- call it too, for the scoring job.

create function public.admin_scoring_targets(p_limit integer default null)
returns table (
  rank integer,
  company_id uuid,
  slug text,
  name text,
  kind text,
  country text,
  products bigint,
  share numeric,
  running_share numeric,
  subsidiaries bigint,
  brands bigint,
  score_state text,
  score_date timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.role()) is distinct from 'service_role' and not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  return query
  with owned as (
    -- Active, approved products whose brand has a shown current owner, with the owner's chain.
    select p.id as product_id, b.id as brand_id, o.company_id as owner_id, u.path
    from public.products p
    join public.brands b on b.id = p.brand_id and b.status = 'active' and b.review_status = 'approved'
    join public.brand_current_owner o on o.brand_id = b.id
    join public.company_ultimate_parent u on u.company_id = o.company_id
    where p.status = 'active' and p.review_status = 'approved'
  ),
  cut as (
    -- The last shown company below the first hidden one (the whole path when none is hidden).
    select ow.product_id, ow.brand_id,
      (select t.cid
         from unnest(ow.path) with ordinality as t(cid, ord)
         where t.ord < coalesce((
           select min(h.ord)
           from unnest(ow.path) with ordinality as h(cid, ord)
           join public.companies hc on hc.id = h.cid
           where not private.company_shown(hc.review_status, hc.status)
         ), 2147483647)
         order by t.ord desc limit 1) as top_id
    from owned ow
  ),
  per as (
    select c.top_id, count(*) as products, count(distinct c.brand_id) as brands
    from cut c
    join public.companies tc on tc.id = c.top_id
    where tc.status = 'active' and tc.review_status = 'approved'
    group by c.top_id
  ),
  total as (select sum(products) as n from per),
  subs as (
    select u.ultimate_parent_id as top_id, count(*) as n
    from public.company_ultimate_parent u
    join public.companies s on s.id = u.company_id
    where u.company_id <> u.ultimate_parent_id
      and private.company_shown(s.review_status, s.status)
    group by u.ultimate_parent_id
  ),
  sc as (
    select s.company_id,
      case when bool_or(s.review_status = 'approved') then 'published'
           when bool_or(s.review_status = 'pending') then 'pending' else 'none' end as state,
      max(s.reviewed_at) filter (where s.review_status = 'approved') as at
    from public.company_scores s
    where s.review_status in ('approved', 'pending')
      and s.superseded_by_id is null
      and s.decision_method is distinct from 'legacy'
    group by s.company_id
  ),
  ranked as (
    select c.id, c.slug::text as slug, c.name, c.kind, c.country::text as country,
      pr.products, pr.brands,
      coalesce(sb.n, 0) as subsidiaries,
      row_number() over (order by pr.products desc, c.slug) as rn,
      sum(pr.products) over (order by pr.products desc, c.slug) as running
    from per pr
    join public.companies c on c.id = pr.top_id
    left join subs sb on sb.top_id = c.id
  )
  select r.rn::integer, r.id, r.slug, r.name, r.kind, r.country, r.products,
    round(r.products::numeric / nullif(t.n, 0), 6),
    round(r.running::numeric / nullif(t.n, 0), 6),
    r.subsidiaries, r.brands,
    coalesce(sc.state, 'none'), sc.at
  from ranked r
  cross join total t
  left join sc on sc.company_id = r.id
  order by r.rn
  limit p_limit;
end;
$$;

revoke execute on function public.admin_scoring_targets(integer) from public, anon;
grant execute on function public.admin_scoring_targets(integer) to authenticated, service_role;

comment on function public.admin_scoring_targets(integer) is
  'Admin or service role: the companies to score, by active products under each top parent, with share, running share, subsidiaries, brands and score state (P7.5). Hidden and defunct companies are left out.';
