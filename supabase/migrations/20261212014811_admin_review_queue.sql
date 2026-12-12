-- P5.3: the admin review queue grouped by subject.
-- One row per brand, company or product (or story with no company) with its open review_queue rows
-- counted by type and reason, the products it covers and the oldest row's age. Grouping, filtering,
-- sorting and paging are done here so the 600+ open rows never load at once.
--
-- The subject of a row: a brand, company or product row is its own subject; a candidate, brand edge
-- or certification belongs to the brand (or product / company) it names; a company edge belongs to
-- the child company; scores and events belong to their company; features and steps to their product.
-- Products covered: a brand's products; a company's = the products of the brands it owns through an
-- approved current edge; a product = 1.

create function public.admin_review_queue(
  p_type text default null,    -- item_type; null = all
  p_table text default null,   -- item_table, for legacy_fact rows; null = all
  p_search text default null,  -- part of the subject's name or slug
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_result jsonb;
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  with rq as (
    select q.id, q.item_type, q.item_table, q.reason, q.created_at,
           case
             when q.item_table in ('brands', 'match_candidates', 'brand_ownership') then 'brand'
             when q.item_table = 'products' then 'product'
             when q.item_table in ('companies', 'company_ownership', 'company_scores', 'company_events') then 'company'
             when q.item_table in ('product_features', 'transparency_steps') then 'product'
             when q.item_table = 'certifications' then
               case when ce.product_id is not null then 'product'
                    when ce.brand_id is not null then 'brand' else 'company' end
             when q.item_table = 'stories' then case when st.company_id is null then 'story' else 'company' end
             else 'other'
           end as subject_kind,
           case
             when q.item_table in ('brands', 'products', 'companies') then q.item_id
             when q.item_table = 'match_candidates' then mc.subject_id::text
             when q.item_table = 'brand_ownership' then bo.brand_id::text
             when q.item_table = 'company_ownership' then co.child_company_id::text
             when q.item_table = 'company_scores' then cs.company_id::text
             when q.item_table = 'company_events' then cev.company_id::text
             when q.item_table = 'product_features' then pf.product_id::text
             when q.item_table = 'transparency_steps' then ts.product_id::text
             when q.item_table = 'certifications' then coalesce(ce.product_id, ce.brand_id, ce.company_id)::text
             when q.item_table = 'stories' then coalesce(st.company_id::text, st.id::text)
             else q.item_id
           end as subject_id
      from public.review_queue q
      left join public.match_candidates mc on q.item_table = 'match_candidates' and mc.id::text = q.item_id
      left join public.brand_ownership bo on q.item_table = 'brand_ownership' and bo.id::text = q.item_id
      left join public.company_ownership co on q.item_table = 'company_ownership' and co.id::text = q.item_id
      left join public.company_scores cs on q.item_table = 'company_scores' and cs.id::text = q.item_id
      left join public.company_events cev on q.item_table = 'company_events' and cev.id::text = q.item_id
      left join public.product_features pf on q.item_table = 'product_features' and pf.id::text = q.item_id
      left join public.transparency_steps ts on q.item_table = 'transparency_steps' and ts.id::text = q.item_id
      left join public.certifications ce on q.item_table = 'certifications' and ce.id::text = q.item_id
      left join public.stories st on q.item_table = 'stories' and st.id::text = q.item_id
     where q.status = 'open'
  ),
  -- Chip counts: open rows per filter key, whatever the filter.
  chips as (
    select item_type as k, count(*) as n from rq group by item_type
    union all
    select item_type || ':' || item_table, count(*) from rq where item_type = 'legacy_fact' group by item_type, item_table
  ),
  filtered as (
    select * from rq
     where (p_type is null or item_type = p_type)
       and (p_table is null or item_table = p_table)
  ),
  by_kind_type as (
    select subject_kind, subject_id, item_type, item_table, count(*) as n from filtered group by 1, 2, 3, 4
  ),
  by_reason as (
    select subject_kind, subject_id, reason, count(*) as n,
           row_number() over (partition by subject_kind, subject_id order by count(*) desc, reason) as rn
      from filtered group by 1, 2, 3
  ),
  grouped as (
    select f.subject_kind, f.subject_id, count(*) as open_rows, min(f.created_at) as oldest
      from filtered f group by 1, 2
  ),
  subjects as (
    select g.subject_kind, g.subject_id, g.open_rows, g.oldest,
           coalesce(b.name, c.name, p.name, st.title, '(missing ' || g.subject_kind || ')') as name,
           coalesce(b.slug, c.slug) as slug,
           case g.subject_kind
             when 'brand' then (select count(*) from public.products x where x.brand_id = b.id)
             when 'company' then (select count(*) from public.products x
                                   where x.brand_id in (select o.brand_id from public.brand_ownership o
                                                         where o.company_id = c.id and o.valid_to is null
                                                           and o.review_status = 'approved'))
             when 'product' then 1
             else 0
           end as products
      from grouped g
      left join public.brands b on g.subject_kind = 'brand' and b.id::text = g.subject_id
      left join public.companies c on g.subject_kind = 'company' and c.id::text = g.subject_id
      left join public.products p on g.subject_kind = 'product' and p.id::text = g.subject_id
      left join public.stories st on g.subject_kind = 'story' and st.id::text = g.subject_id
  ),
  matched as (
    select * from subjects s
     where v_search is null
        or strpos(lower(s.name), v_search) > 0
        or strpos(lower(coalesce(s.slug, '')), v_search) > 0
  ),
  page as (
    select * from matched
     order by products desc, open_rows desc, oldest, name, subject_id
     limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'open_rows', (select count(*) from rq),
    'by_type', (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from chips),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', pg.subject_kind,
        'id', pg.subject_id,
        'name', pg.name,
        'slug', pg.slug,
        'products', pg.products,
        'open_rows', pg.open_rows,
        'oldest', pg.oldest,
        'types', (select jsonb_object_agg(t.item_type || case when t.item_type = 'legacy_fact' then ':' || t.item_table else '' end, t.n)
                    from by_kind_type t where t.subject_kind = pg.subject_kind and t.subject_id = pg.subject_id),
        'reasons', (select jsonb_agg(jsonb_build_object('reason', r.reason, 'n', r.n) order by r.rn)
                      from by_reason r where r.subject_kind = pg.subject_kind and r.subject_id = pg.subject_id and r.rn <= 3)
      ) order by pg.products desc, pg.open_rows desc, pg.oldest, pg.name, pg.subject_id)
      from page pg), '[]'::jsonb))
    into v_result;

  return v_result;
end;
$$;

revoke execute on function public.admin_review_queue(text, text, text, integer, integer) from public, anon;
grant execute on function public.admin_review_queue(text, text, text, integer, integer) to authenticated;

comment on function public.admin_review_queue(text, text, text, integer, integer) is
  'Admin: open review_queue rows grouped by the brand, company or product they are about, biggest first, filtered by type and name, paged (P5.3).';
