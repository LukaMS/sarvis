-- P5.20: the admin queue and quality reads touch far fewer pages, so their first call on a cold
-- dev instance stays well under the 8 s statement timeout (D-141).
--
-- Evidence (explain analyze buffers, as the e2e admin): admin_review_queue ran as security invoker, so
-- RLS added "(approved and active) or is_admin()" to every table it read. That turned the per-brand
-- product counts into heap reads (15k buffer hits) and the product-name join into a seq scan of all
-- 96k products, hashed and spilled to disk: 22k buffer hits and 346 temp pages per call, against 3.2k
-- and none without RLS. admin_quality_stats scanned the products heap twice (a seq scan for the
-- coverage, then 97k random heap hits for the per-source counts) and spilled the shared CTE: 110k
-- hits and 674 temp pages. On this instance a page that has gone cold costs ~0.5 ms even when it is
-- a shared-buffer hit (76 ms vs 0.4 ms for the same 91-page scan), so the page count is the cost.
--
-- 1. products_active_stats_idx: a partial covering index for the quality passes (index-only scans).
-- 2. private.admin_quality_stats: three index-only passes over it; no materialized products CTE.
-- 3. admin_review_queue becomes the P5.2 shape: a security definer reader in private (is_admin()
--    first, the same body, so the same result: an admin already sees every row through RLS) behind a
--    security invoker wrapper in public. Same signature and output.

create index if not exists products_active_stats_idx
  on public.products (brand_id) include (category_id, source_id, review_status, unit_parse_status)
  where status = 'active';

comment on index public.products_active_stats_idx is
  'P5.20: covers admin_quality_stats''s product passes (coverage, per brand, per source) as index-only scans.';

CREATE OR REPLACE FUNCTION private.admin_quality_stats(p_stale_days integer DEFAULT 90)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_stale integer := least(greatest(coalesce(p_stale_days, 90), 1), 3650);
  v_result jsonb;
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  -- P5.20: every products pass reads products_active_stats_idx only (an index-only scan), never the
  -- 42 MB heap, and none is materialized (work_mem is 2 MB; the old shared CTE spilled to disk).
  with owned_brands as (
    select distinct bo.brand_id
      from public.brand_ownership bo
     where bo.review_status = 'approved' and bo.valid_to is null
  ),
  coverage as (
    select count(*) as products,
           count(pr.brand_id) as with_brand,
           count(*) filter (where ob.brand_id is not null) as with_owner,
           count(pr.category_id) as with_category,
           count(*) filter (where c.level = 2) as with_leaf,
           count(*) filter (where pr.unit_parse_status = 'ok') as with_size,
           count(*) filter (where c.level = 2 and pr.unit_parse_status = 'ok') as leaf_and_size,
           count(*) filter (where c.level = 2 and ob.brand_id is not null) as leaf_and_owner,
           count(*) filter (where c.level = 2 and ob.brand_id is not null and pr.unit_parse_status = 'ok') as leaf_size_owner
      from public.products pr
      left join owned_brands ob on ob.brand_id = pr.brand_id
      left join public.categories c on c.id = pr.category_id
     where pr.status = 'active' and pr.review_status = 'approved'
  ),
  brand_products as (
    select pr.brand_id, count(*) as n
      from public.products pr
     where pr.status = 'active' and pr.review_status = 'approved' and pr.brand_id is not null
     group by pr.brand_id
  ),
  source_products as materialized (  -- one pass, not one per source
    select pr.source_id, count(*) as n from public.products pr where pr.status = 'active' group by pr.source_id
  ),
  source_brands as materialized (
    select b.source_id, count(*) as n from public.brands b group by b.source_id
  ),
  unowned as (
    select count(*) as brands, coalesce(sum(bp.n), 0) as products
      from brand_products bp
      join public.brands b on b.id = bp.brand_id
     where bp.n >= 20 and b.status = 'active' and not exists (select 1 from owned_brands ob where ob.brand_id = bp.brand_id)
  ),
  company_products as (
    select bo.company_id, sum(bp.n) as products
      from public.brand_ownership bo
      join brand_products bp on bp.brand_id = bo.brand_id
     where bo.review_status = 'approved' and bo.valid_to is null
     group by bo.company_id
  ),
  unscored as (
    select co.id, co.slug, co.name, cp.products
      from company_products cp
      join public.companies co on co.id = cp.company_id
     where co.review_status = 'approved' and co.status = 'active'
       and not exists (
         select 1 from public.company_scores s
          where s.company_id = co.id and s.review_status = 'approved' and s.superseded_by_id is null)
  ),
  prices as (
    select count(*) as total,
           count(*) filter (where coalesce(last_confirmed_on, observed_on) >= current_date - 30) as d30,
           count(*) filter (where coalesce(last_confirmed_on, observed_on) < current_date - 30 and coalesce(last_confirmed_on, observed_on) >= current_date - 90) as d90,
           count(*) filter (where coalesce(last_confirmed_on, observed_on) < current_date - 90 and coalesce(last_confirmed_on, observed_on) >= current_date - 180) as d180,
           count(*) filter (where coalesce(last_confirmed_on, observed_on) < current_date - 180) as older,
           count(*) filter (where coalesce(last_confirmed_on, observed_on) < current_date - v_stale) as stale,
           count(distinct product_id) as products,
           count(distinct store_id) as stores
      from public.price_observations
  ),
  queue as (
    select item_type, count(*) as n from public.review_queue where status = 'open' group by item_type
  ),
  src as (
    select s.key, s.name,
           coalesce((select sp.n from source_products sp where sp.source_id = s.id), 0) as products,
           coalesce((select sb.n from source_brands sb where sb.source_id = s.id), 0) as brands,
           (select count(*) from public.companies x where x.source_id = s.id) as companies,
           (select count(*) from public.price_observations x where x.source_id = s.id) as prices,
           lr.status as last_status, lr.mode as last_mode, lr.started_at as last_started_at,
           lr.finished_at as last_finished_at, lr.id as last_run_id, lr.error_summary as last_error
      from public.sources s
      left join lateral (
        select r.id, r.status, r.mode, r.started_at, r.finished_at, r.error_summary
          from public.ingestion_runs r where r.source_id = s.id order by r.started_at desc limit 1
      ) lr on true
  ),
  tbl as (
    select c.relname::text as name, pg_total_relation_size(c.oid) as bytes,
           (c.relname = 'profiles' or c.relname like 'receipt%' or c.relname like 'user\_%') as is_user
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
  ),
  buckets as (
    select b.id::text as bucket, coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes, count(o.id) as objects
      from storage.buckets b left join storage.objects o on o.bucket_id = b.id
     group by b.id
  )
  select jsonb_build_object(
    'generated_at', now(),
    'stale_days', v_stale,
    'coverage', (select to_jsonb(c) from coverage c),
    'brands_unowned_20plus', (select to_jsonb(u) from unowned u),
    'unscored', jsonb_build_object(
      'companies', (select count(*) from unscored),
      'products', (select coalesce(sum(products), 0) from unscored),
      'top', coalesce((select jsonb_agg(to_jsonb(t)) from (select * from unscored order by products desc, name limit 10) t), '[]')),
    'prices', (select to_jsonb(x) from prices x),
    'queue', coalesce((select jsonb_object_agg(item_type, n) from queue), '{}'),
    'sources', coalesce((select jsonb_agg(to_jsonb(s) order by s.key) from src s), '[]'),
    'budget', jsonb_build_object(
      'database_bytes', pg_database_size(current_database()),
      'catalog_bytes', (select coalesce(sum(bytes), 0) from tbl where not is_user),
      'storage_bytes', (select coalesce(sum(bytes), 0) from buckets),
      'largest_tables', coalesce((select jsonb_agg(to_jsonb(t)) from (select name, bytes from tbl order by bytes desc limit 8) t), '[]'),
      'buckets', coalesce((select jsonb_agg(to_jsonb(b) order by b.bytes desc) from buckets b), '[]'))
  ) into v_result;

  return v_result;
end;
$function$;

create or replace function private.admin_review_queue(
  p_type text default null,    -- item_type; null = all
  p_table text default null,   -- item_table, for legacy_fact rows; null = all
  p_search text default null,  -- part of the subject's name or slug
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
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
      left join public.brands b on g.subject_kind = 'brand' and b.id = (case when g.subject_kind = 'brand' then g.subject_id::uuid end)
      left join public.companies c on g.subject_kind = 'company' and c.id = (case when g.subject_kind = 'company' then g.subject_id::uuid end)
      left join public.products p on g.subject_kind = 'product' and p.id = (case when g.subject_kind = 'product' then g.subject_id::uuid end)
      left join public.stories st on g.subject_kind = 'story' and st.id = (case when g.subject_kind = 'story' then g.subject_id::uuid end)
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

revoke execute on function private.admin_review_queue(text, text, text, integer, integer) from public, anon;
grant execute on function private.admin_review_queue(text, text, text, integer, integer) to authenticated;

create or replace function public.admin_review_queue(
  p_type text default null,
  p_table text default null,
  p_search text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select private.admin_review_queue(p_type, p_table, p_search, p_limit, p_offset) $$;

revoke execute on function public.admin_review_queue(text, text, text, integer, integer) from public, anon;
grant execute on function public.admin_review_queue(text, text, text, integer, integer) to authenticated;

comment on function public.admin_review_queue(text, text, text, integer, integer) is
  'Admin: open review_queue rows grouped by the brand, company or product they are about, biggest first, filtered by type and name, paged (P5.3). Reads as its owner (P5.20, D-141).';
