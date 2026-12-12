-- P5.5: the admin quality dashboard's numbers in one call.
--
-- public.admin_quality_stats(p_stale_days) is a SECURITY INVOKER wrapper (rpc target) over
-- private.admin_quality_stats, a SECURITY DEFINER reader: pg_database_size and storage.objects aren't
-- readable by `authenticated`. Both check private.is_admin() first (42501 otherwise).
--
-- Definitions (the same as the P4.23 exit check):
--   active product      = products.status = 'active' and review_status = 'approved'
--   brand               = brand_id is not null
--   owner chain         = the brand has an approved current brand_ownership edge (valid_to is null)
--   category / leaf     = category_id is not null / the category's level = 2
--   size                = unit_parse_status = 'ok'
-- Catalog tables = every public table except the user-data ones (profiles, receipts, receipt_lines,
-- user_*), for BUDGET §6's "catalog tables" line. Budget numbers are bytes; the client formats them
-- in decimal MB (BUDGET §2).
-- Product counts are exact (index-backed, well under 2 s); table sizes use pg_total_relation_size.

create function private.admin_quality_stats(p_stale_days integer default 90)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_stale integer := least(greatest(coalesce(p_stale_days, 90), 1), 3650);
  v_result jsonb;
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  with owned_brands as (
    select distinct bo.brand_id
      from public.brand_ownership bo
     where bo.review_status = 'approved' and bo.valid_to is null
  ),
  p as (
    select pr.id, pr.brand_id, pr.category_id, pr.unit_parse_status,
           (ob.brand_id is not null) as has_owner,
           (c.level = 2) as is_leaf
      from public.products pr
      left join owned_brands ob on ob.brand_id = pr.brand_id
      left join public.categories c on c.id = pr.category_id
     where pr.status = 'active' and pr.review_status = 'approved'
  ),
  coverage as (
    select count(*) as products,
           count(*) filter (where brand_id is not null) as with_brand,
           count(*) filter (where has_owner) as with_owner,
           count(*) filter (where category_id is not null) as with_category,
           count(*) filter (where is_leaf) as with_leaf,
           count(*) filter (where unit_parse_status = 'ok') as with_size,
           count(*) filter (where is_leaf and unit_parse_status = 'ok') as leaf_and_size,
           count(*) filter (where is_leaf and has_owner) as leaf_and_owner,
           count(*) filter (where is_leaf and has_owner and unit_parse_status = 'ok') as leaf_size_owner
      from p
  ),
  brand_products as (
    select brand_id, count(*) as n from p where brand_id is not null group by brand_id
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
           count(*) filter (where last_confirmed_on >= current_date - 30) as d30,
           count(*) filter (where last_confirmed_on < current_date - 30 and last_confirmed_on >= current_date - 90) as d90,
           count(*) filter (where last_confirmed_on < current_date - 90 and last_confirmed_on >= current_date - 180) as d180,
           count(*) filter (where last_confirmed_on < current_date - 180) as older,
           count(*) filter (where last_confirmed_on < current_date - v_stale) as stale,
           count(distinct product_id) as products,
           count(distinct store_id) as stores
      from public.price_observations
  ),
  queue as (
    select item_type, count(*) as n from public.review_queue where status = 'open' group by item_type
  ),
  src as (
    select s.key, s.name,
           (select count(*) from public.products x where x.source_id = s.id and x.status = 'active') as products,
           (select count(*) from public.brands x where x.source_id = s.id) as brands,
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
$$;

revoke execute on function private.admin_quality_stats(integer) from public, anon;
grant execute on function private.admin_quality_stats(integer) to authenticated;

create function public.admin_quality_stats(p_stale_days integer default 90)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select private.admin_quality_stats(p_stale_days) $$;

revoke execute on function public.admin_quality_stats(integer) from public, anon;
grant execute on function public.admin_quality_stats(integer) to authenticated;

comment on function public.admin_quality_stats(integer) is
  'Admin: catalog completeness and freshness, rows per source, queue by type, and DB / Storage size against the free-tier limits (P5.5).';
