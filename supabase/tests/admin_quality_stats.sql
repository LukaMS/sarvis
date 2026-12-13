-- P5.5 checks for admin_quality_stats(): every number against a direct query, access, speed, and a
-- fixture's effect. Run the whole file with the supabase-dev MCP `execute_sql`. One transaction,
-- rolled back. The last select lists every check; each must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000c001';
  v_user constant uuid := '00000000-0000-4000-8000-00000000c002';
  v_co constant uuid := '00000000-0000-4000-8000-0000005c0c01';
  v_br constant uuid := '00000000-0000-4000-8000-0000005c0b01';
  v_src uuid;
  r jsonb;
  r2 jsonb;
  n bigint;
  t0 timestamptz;
  ms numeric;
  leaf uuid;
  res text[] := '{}';
  refused text;
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'qs-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'qs-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  -- Access.
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin perform public.admin_quality_stats(); refused := 'allowed'; exception when others then refused := sqlstate; end;
  res := res || format('anon is refused|%s|%s', refused in ('42501'), refused);
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  begin perform public.admin_quality_stats(); refused := 'allowed'; exception when others then refused := sqlstate; end;
  res := res || format('a normal user is refused|%s|%s', refused = '42501', refused);
  reset role;

  -- Admin: baseline numbers and time.
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  t0 := clock_timestamp();
  r := public.admin_quality_stats(90);
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  res := res || format('[dev-data] the RPC answers in under 2 s|%s|%s ms', ms < 2000, round(ms));
  reset role;

  select count(*) into n from public.products where status = 'active' and review_status = 'approved';
  res := res || format('active approved products|%s|%s vs %s', (r #>> '{coverage,products}')::bigint = n, r #>> '{coverage,products}', n);
  select count(*) into n from public.products where status = 'active' and review_status = 'approved' and brand_id is not null;
  res := res || format('with a brand|%s|%s vs %s', (r #>> '{coverage,with_brand}')::bigint = n, r #>> '{coverage,with_brand}', n);
  select count(*) into n from public.products p where p.status = 'active' and p.review_status = 'approved'
     and exists (select 1 from public.brand_ownership bo where bo.brand_id = p.brand_id and bo.review_status = 'approved' and bo.valid_to is null);
  res := res || format('with an owner chain|%s|%s vs %s', (r #>> '{coverage,with_owner}')::bigint = n, r #>> '{coverage,with_owner}', n);
  select count(*) into n from public.products where status = 'active' and review_status = 'approved' and category_id is not null;
  res := res || format('with a category|%s|%s vs %s', (r #>> '{coverage,with_category}')::bigint = n, r #>> '{coverage,with_category}', n);
  select count(*) into n from public.products p join public.categories c on c.id = p.category_id
   where p.status = 'active' and p.review_status = 'approved' and c.level = 2;
  res := res || format('with a leaf category|%s|%s vs %s', (r #>> '{coverage,with_leaf}')::bigint = n, r #>> '{coverage,with_leaf}', n);
  select count(*) into n from public.products where status = 'active' and review_status = 'approved' and unit_parse_status = 'ok';
  res := res || format('with a size|%s|%s vs %s', (r #>> '{coverage,with_size}')::bigint = n, r #>> '{coverage,with_size}', n);
  select count(*) into n from public.products p join public.categories c on c.id = p.category_id
   where p.status = 'active' and p.review_status = 'approved' and c.level = 2 and p.unit_parse_status = 'ok';
  res := res || format('leaf and size|%s|%s vs %s', (r #>> '{coverage,leaf_and_size}')::bigint = n, r #>> '{coverage,leaf_and_size}', n);
  select count(*) into n from public.products p join public.categories c on c.id = p.category_id
   where p.status = 'active' and p.review_status = 'approved' and c.level = 2
     and exists (select 1 from public.brand_ownership bo where bo.brand_id = p.brand_id and bo.review_status = 'approved' and bo.valid_to is null);
  res := res || format('leaf and owner|%s|%s vs %s', (r #>> '{coverage,leaf_and_owner}')::bigint = n, r #>> '{coverage,leaf_and_owner}', n);
  select count(*) into n from public.products p join public.categories c on c.id = p.category_id
   where p.status = 'active' and p.review_status = 'approved' and c.level = 2 and p.unit_parse_status = 'ok'
     and exists (select 1 from public.brand_ownership bo where bo.brand_id = p.brand_id and bo.review_status = 'approved' and bo.valid_to is null);
  res := res || format('leaf, size and owner|%s|%s vs %s', (r #>> '{coverage,leaf_size_owner}')::bigint = n, r #>> '{coverage,leaf_size_owner}', n);

  select count(*) into n from (
    select p.brand_id from public.products p join public.brands b on b.id = p.brand_id
     where p.status = 'active' and p.review_status = 'approved' and b.status = 'active'
       and not exists (select 1 from public.brand_ownership bo where bo.brand_id = p.brand_id and bo.review_status = 'approved' and bo.valid_to is null)
     group by p.brand_id having count(*) >= 20) x;
  res := res || format('brands on 20+ products with no owner|%s|%s vs %s', (r #>> '{brands_unowned_20plus,brands}')::bigint = n, r #>> '{brands_unowned_20plus,brands}', n);

  select count(*) into n from public.price_observations;
  res := res || format('price observations|%s|%s vs %s', (r #>> '{prices,total}')::bigint = n, r #>> '{prices,total}', n);
  select count(*) into n from public.price_observations where coalesce(last_confirmed_on, observed_on) < current_date - 90;
  res := res || format('stale prices at 90 days|%s|%s vs %s', (r #>> '{prices,stale}')::bigint = n, r #>> '{prices,stale}', n);
  res := res || format('price age buckets add up|%s|%s',
    (r #>> '{prices,d30}')::bigint + (r #>> '{prices,d90}')::bigint + (r #>> '{prices,d180}')::bigint + (r #>> '{prices,older}')::bigint = (r #>> '{prices,total}')::bigint,
    r -> 'prices');

  select count(*) into n from public.review_queue where status = 'open';
  res := res || format('open queue rows by type add up|%s|%s vs %s',
    (select coalesce(sum(value::bigint), 0) from jsonb_each_text(r -> 'queue')) = n,
    (select coalesce(sum(value::bigint), 0) from jsonb_each_text(r -> 'queue')), n);

  res := res || format('every source is listed|%s|%s vs %s', jsonb_array_length(r -> 'sources') = (select count(*) from public.sources), jsonb_array_length(r -> 'sources'), (select count(*) from public.sources));
  select count(*) into n from public.products p where p.status = 'active' and p.source_id = (select id from public.sources where key = 'off');
  res := res || format('OFF active products per source|%s|%s vs %s',
    (select (s ->> 'products')::bigint from jsonb_array_elements(r -> 'sources') s where s ->> 'key' = 'off') = n,
    (select (s ->> 'products') from jsonb_array_elements(r -> 'sources') s where s ->> 'key' = 'off'), n);

  res := res || format('database bytes|%s|%s', abs((r #>> '{budget,database_bytes}')::bigint - pg_database_size(current_database())) < 5000000, r #>> '{budget,database_bytes}');
  select coalesce(sum((metadata ->> 'size')::bigint), 0) into n from storage.objects;
  res := res || format('storage bytes|%s|%s vs %s', (r #>> '{budget,storage_bytes}')::bigint = n, r #>> '{budget,storage_bytes}', n);
  res := res || format('catalog bytes are below the database size|%s|%s', (r #>> '{budget,catalog_bytes}')::bigint between 1 and (r #>> '{budget,database_bytes}')::bigint, r #>> '{budget,catalog_bytes}');
  res := res || format('largest tables are sorted|%s|%s', (r #>> '{budget,largest_tables,0,bytes}')::bigint >= (r #>> '{budget,largest_tables,1,bytes}')::bigint, r #>> '{budget,largest_tables,0,name}');

  -- A fixture: one approved company that owns a brand with 1 active leaf product with a size.
  select id into leaf from public.categories c where level = 2 limit 1;
  insert into public.companies (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_co, 'qs-co', 'QS Co', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test');
  insert into public.brands (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_br, 'qs-brand', 'QS Brand', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test');
  insert into public.brand_ownership (brand_id, company_id, relation, review_status, reviewed_at, decision_method, source_id, source_url, fetched_at, method, method_version)
  values (v_br, v_co, 'owner', 'approved', now(), 'auto', v_src, 'https://example.invalid/qs', now(), 'manual', 'fixture@test');
  insert into public.products (external_id, name, brand_id, category_id, unit_parse_status, net_quantity, net_unit, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values ('qs-p1', 'QS Product', v_br, leaf, 'ok', 100, 'g', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test');

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  r2 := public.admin_quality_stats(90);
  reset role;
  res := res || format('a fixture product adds 1 to products, brand, owner, category, leaf, size|%s|%s',
    (r2 #>> '{coverage,products}')::bigint - (r #>> '{coverage,products}')::bigint = 1
    and (r2 #>> '{coverage,with_owner}')::bigint - (r #>> '{coverage,with_owner}')::bigint = 1
    and (r2 #>> '{coverage,leaf_size_owner}')::bigint - (r #>> '{coverage,leaf_size_owner}')::bigint = 1
    and (r2 #>> '{coverage,with_size}')::bigint - (r #>> '{coverage,with_size}')::bigint = 1,
    r2 -> 'coverage');
  res := res || format('the unscored fixture company is listed with 1 product|%s|%s',
    exists (select 1 from jsonb_array_elements(r2 #> '{unscored,top}') t where t ->> 'slug' = 'qs-co' and (t ->> 'products')::int = 1)
    or (r2 #>> '{unscored,companies}')::int - (r #>> '{unscored,companies}')::int = 1,
    (r2 #>> '{unscored,companies}') || ' vs ' || (r #>> '{unscored,companies}'));

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
