-- P5B.7 get_company returns the company's status and serves `defunct` companies; the page labels a defunct one
-- "No longer operating". Its successor is its current approved parent in `parents`, when the catalog knows one.
-- Separate file: it drops the old function (the return type changes), which the unattended MCP refuses to run.

-- get_company: adds status; serves defunct ------------------------------------------------------

drop function public.get_company(text);

create function public.get_company(p_slug text)
returns table (
  slug text,
  name text,
  legal_name text,
  kind text,
  country text,
  headquarters text,
  founded_year smallint,
  ownership_type text,
  stock_ticker text,
  website text,
  description text,
  logo_url text,
  wiki_summary text,
  wiki_title text,
  wiki_url text,
  parents jsonb,
  brands jsonb,
  brand_count integer,
  subsidiaries jsonb,
  status text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with target as (
    select coalesce(m.id, c.id) as id
    from public.companies c
    left join public.companies m on m.id = c.merged_into_id and m.status in ('active', 'defunct')
    where c.slug = p_slug and c.status in ('active', 'merged', 'defunct')
      and (c.status in ('active', 'defunct') or m.id is not null)
  )
  select
    c.slug::text, c.name, c.legal_name, c.kind, c.country::text, c.headquarters, c.founded_year,
    c.ownership_type, c.stock_ticker, c.website, c.description, c.logo_url,
    d.summary, coalesce(d.title, c.wikipedia_title), coalesce(d.source_url, d.url),
    coalesce((
      select jsonb_agg(jsonb_build_object('slug', pc.slug, 'name', pc.name, 'kind', pc.kind) order by t.ord)
      from public.company_ultimate_parent u
      cross join lateral unnest(u.path) with ordinality as t(cid, ord)
      join public.companies pc on pc.id = t.cid
      where u.company_id = c.id and t.ord > 1
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('slug', b.slug, 'name', b.name, 'private_label', b.is_private_label) order by b.name)
      from (
        select b.slug, b.name, b.is_private_label
        from public.brand_current_owner o
        join public.brands b on b.id = o.brand_id
        where o.company_id = c.id and b.status = 'active' and b.review_status = 'approved'
        order by b.name limit 100
      ) b
    ), '[]'::jsonb),
    (
      select count(*)::integer
      from public.brand_current_owner o
      join public.brands b on b.id = o.brand_id
      where o.company_id = c.id and b.status = 'active' and b.review_status = 'approved'
    ),
    coalesce((
      select jsonb_agg(jsonb_build_object('slug', s.slug, 'name', s.name, 'kind', s.kind) order by s.name)
      from (
        select sc.slug, sc.name, sc.kind
        from public.company_ownership e
        join public.companies sc on sc.id = e.child_company_id and sc.status = 'active'
        where e.parent_company_id = c.id and e.valid_to is null and e.review_status = 'approved'
          and e.relation in ('subsidiary', 'majority_stake', 'division')
        order by sc.name limit 50
      ) s
    ), '[]'::jsonb),
    c.status
  from target t
  join public.companies c on c.id = t.id
  left join public.documents d on d.id = c.wikipedia_document_id and d.kind = 'wikipedia';
$$;

comment on function public.get_company(text) is
  'One visible company by slug with profile, status (active or defunct), Wikipedia summary, parent chain (nearest first), owned brands and subsidiaries, for the company screen (P4B.4, D-120; defunct served since P5B.7).';

revoke execute on function public.get_company(text) from public, anon, authenticated;
grant execute on function public.get_company(text) to anon, authenticated;
