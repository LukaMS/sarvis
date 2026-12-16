-- P7.8 Read model: published ratings, own or inherited (D-170, D-177).
-- get_company and get_product gain `rating`: the company's published rating, or the one it inherits from
-- the nearest company up its public owner path that has one (the owner's rule, D-170). The path is the
-- one the pages already show (company_ultimate_parent), cut before the first hidden company (D-144).
-- Only reviewed rows: published_company_scores now also leaves out legacy rows and anything superseded,
-- and the rating is read by a security definer helper, so an admin calling the public RPCs sees exactly
-- what anon sees. Additive: every existing column keeps its name, type and position.
-- Separate file from any data change: it drops get_company and get_product (their return types change).

-- published_company_scores: approved, not superseded, never legacy -----------------------------

create or replace view public.published_company_scores
with (security_invoker = true)
as
select
  s.id as score_id,
  s.company_id,
  s.category,
  s.rating,
  s.score,
  s.grade,
  s.rationale,
  s.confidence,
  s.model,
  s.rubric_id,
  r.version as rubric_version,
  s.method,
  s.method_version,
  s.fetched_at,
  s.reviewed_at
from public.company_scores s
left join public.rubrics r on r.id = s.rubric_id
where s.review_status = 'approved'
  and s.superseded_by_id is null
  and s.method <> 'legacy-import';

comment on view public.published_company_scores is
  'The approved score per company x category (at most one, by a partial unique index), with its rubric version. '
  'Never a superseded or legacy row (P7.8). The only source of what users see as a rating.';

-- company_rating: the rating for an owner path -------------------------------------------------

create function public.company_rating(p_path uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with steps as (
    -- The path up to, not including, the first company users may not see (D-144).
    select t.cid, t.ord
    from unnest(p_path) with ordinality as t(cid, ord)
    where t.ord < coalesce((
      select min(h.ord)
      from unnest(p_path) with ordinality as h(cid, ord)
      left join public.companies hc on hc.id = h.cid
      where hc.id is null or not private.company_shown(hc.review_status, hc.status)
    ), 2147483647)
  ),
  rated as (
    -- The nearest company on it with any published row.
    select s.cid, s.ord
    from steps s
    where exists (select 1 from public.published_company_scores ps where ps.company_id = s.cid)
    order by s.ord
    limit 1
  ),
  scores as (
    select ps.*
    from rated r
    join public.published_company_scores ps on ps.company_id = r.cid
  )
  select jsonb_build_object(
    'rated_as', jsonb_build_object('slug', c.slug, 'name', c.name, 'kind', c.kind),
    'inherited', r.ord > 1,
    'overall', (
      select jsonb_build_object(
        'score', o.score, 'grade', o.grade, 'rating', o.rating,
        'confidence', o.confidence, 'rationale', o.rationale)
      from scores o
      where o.category = 'overall'
    ),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
          'category', s.category,
          'rating', s.rating,
          'rationale', s.rationale,
          'confidence', s.confidence,
          'rubric_version', s.rubric_version,
          'citations', coalesce((
            select jsonb_agg(jsonb_build_object(
                'title', d.title,
                'publisher', d.publisher,
                'url', d.url,
                'archive_url', d.archive_url,
                'published_at', d.published_at,
                'fetched_at', d.fetched_at,
                'quote', sc.quote,
                'stance', sc.stance)
              order by d.published_at desc nulls last, sc.id)
            from public.score_citations sc
            join public.documents d on d.id = sc.document_id
            where sc.score_id = s.score_id
          ), '[]'::jsonb))
        order by array_position(
          array['environment', 'animal_welfare', 'labour', 'human_rights', 'politics_tax'], s.category))
      from scores s
      where s.category <> 'overall'
    ), '[]'::jsonb),
    'rubric_version', (
      select x.rubric_version
      from scores x
      order by (x.category = 'overall') desc, x.reviewed_at desc
      limit 1
    ),
    'scored_at', (select min(x.fetched_at) from scores x),
    'reviewed_at', (select min(x.reviewed_at) from scores x),
    -- RUBRIC §8: from 24 months after review the app says "Rated in <year>, being reviewed".
    'stale', (select min(x.reviewed_at) from scores x) < now() - interval '24 months'
  )
  from rated r
  join public.companies c on c.id = r.cid;
$$;

comment on function public.company_rating(uuid[]) is
  'The published rating for an owner path (the company first, its top parent last): the nearest shown company '
  'with a published score; null when none. A hidden company ends the path (D-144). Security definer so the '
  'caller''s role never widens it to unreviewed rows (P7.8, D-177). Used by get_company and get_product.';

revoke execute on function public.company_rating(uuid[]) from public, anon, authenticated;
grant execute on function public.company_rating(uuid[]) to anon, authenticated;

-- get_company: adds rating --------------------------------------------------------------------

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
  status text,
  rating jsonb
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
      from unnest(u.path) with ordinality as t(cid, ord)
      join public.companies pc on pc.id = t.cid
      where t.ord > 1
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
    c.status,
    public.company_rating(coalesce(u.path, array[c.id]))
  from target t
  join public.companies c on c.id = t.id
  left join public.company_ultimate_parent u on u.company_id = c.id
  left join public.documents d on d.id = c.wikipedia_document_id and d.kind = 'wikipedia';
$$;

comment on function public.get_company(text) is
  'One visible company by slug with profile, status (active or defunct), Wikipedia summary, parent chain (nearest first), '
  'owned brands, subsidiaries and its published rating, own or inherited (P4B.4, D-120; defunct since P5B.7; rating since P7.8).';

revoke execute on function public.get_company(text) from public, anon, authenticated;
grant execute on function public.get_company(text) to anon, authenticated;

-- get_product: adds rating (the owner company's, own or inherited; no product grade) ----------

drop function public.get_product(uuid);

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
  source_attribution text,
  rating jsonb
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
      where t.ord < coalesce((
        select min(h.ord)
        from unnest(u.path) with ordinality as h(cid, ord)
        join public.companies hc on hc.id = h.cid
        where not private.company_shown(hc.review_status, hc.status)
      ), 2147483647)
    ), '[]'::jsonb),
    coalesce((
      select array_agg(l.name order by l.name)
      from public.labels l
      where l.id = any (p.label_codes)
    ), '{}'),
    s.name,
    coalesce(p.source_url, replace(s.url_template, '{external_id}', p.external_id)),
    s.licence, s.attribution_text,
    case when o.company_id is not null
      then public.company_rating(coalesce(u.path, array[o.company_id])) end
  from public.products p
  join public.sources s on s.id = p.source_id
  left join public.brands b
    on b.id = p.brand_id and b.status = 'active' and b.review_status = 'approved'
  left join lateral (
    select bo.relation, bo.company_id
    from public.brand_current_owner bo
    join public.companies oc on oc.id = bo.company_id
    where bo.brand_id = b.id and private.company_shown(oc.review_status, oc.status)
  ) o on true
  left join public.company_ultimate_parent u on u.company_id = o.company_id
  where p.id = p_id
    and p.status = 'active' and p.review_status = 'approved' and not p.is_generic;
$$;

comment on function public.get_product(uuid) is
  'One visible product with brand, owner chain (nearest first), labels, source and its owner company''s published rating '
  '(own or inherited; not a product grade). Security definer with the anon visibility rules spelled out (P4B.2, D-118); '
  'a hidden company ends the chain (P5B.1, D-144); rating since P7.8.';

revoke execute on function public.get_product(uuid) from public, anon, authenticated;
grant execute on function public.get_product(uuid) to anon, authenticated;
