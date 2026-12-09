-- P4B.1 checks for search_products / search_companies (D-117). Run the whole file with the
-- supabase-dev MCP `execute_sql`; everything is rolled back. Every row of the last select must be ok.
begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);
grant all on results to anon, authenticated;
grant usage on sequence results_n_seq to anon, authenticated;

do $$
declare
  v_src uuid;
  v_brand constant uuid := '00000000-0000-4000-8000-0000000d0f01';
  v_co constant uuid := '00000000-0000-4000-8000-0000000c0f01';
  n bigint;
  bad bigint;
  t0 timestamptz;
  ms numeric;
begin
  select id into v_src from public.sources where key = 'fixture';
  insert into public.companies (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_co, 'zqsearch-owner', 'Zqsearch Owner Co', v_src, now(), 'manual', 'manual@test');
  insert into public.brands (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_brand, 'zqsearch-brand', 'Zqsearchbrand', v_src, now(), 'manual', 'manual@test');
  insert into public.brand_ownership (brand_id, company_id, relation, source_id, fetched_at, method, method_version)
  values (v_brand, v_co, 'owner', v_src, now(), 'manual', 'manual@test');
  insert into public.products (external_id, name, brand_id, status, source_id, fetched_at, method, method_version)
  values ('zq-ok', 'Zqsearch Oat Drink', v_brand, 'active', v_src, now(), 'manual', 'manual@test'),
         ('zq-pending', 'Zqsearch Pending', v_brand, 'active', v_src, now(), 'manual', 'manual@test'),
         ('zq-rejected', 'Zqsearch Rejected', v_brand, 'rejected', v_src, now(), 'manual', 'manual@test'),
         ('zq-discontinued', 'Zqsearch Discontinued', v_brand, 'discontinued', v_src, now(), 'manual', 'manual@test');
  insert into public.products (external_id, name, is_generic, category_id, status, source_id, fetched_at, method, method_version)
  values ('zq-generic', 'Zqsearch Generic Item', true, (select id from public.categories order by level desc, id limit 1), 'active', v_src, now(), 'manual', 'manual@test');

  update public.companies set review_status = 'approved', reviewed_at = now(), decision_method = 'admin' where id = v_co;
  update public.brands set review_status = 'approved', reviewed_at = now(), decision_method = 'admin' where id = v_brand;
  update public.brand_ownership set review_status = 'approved', reviewed_at = now(), decision_method = 'admin' where brand_id = v_brand;
  update public.products set review_status = 'approved', reviewed_at = now(), decision_method = 'admin'
  where external_id in ('zq-ok', 'zq-rejected', 'zq-discontinued', 'zq-generic');

  set local role anon;
  select count(*) into n from public.search_products('zqsearch');
  insert into results (check_name, ok, detail) values ('anon sees only the approved active non-generic product', n = 1, n || ' rows');
  select count(*) into n from public.search_products('zqsearchbrand');
  insert into results (check_name, ok, detail) values ('a brand-name search finds the same single product', n = 1, n || ' rows');
  select count(*) into n from public.search_products('zqsearch') where owner_company_slug = 'zqsearch-owner' and brand_name = 'Zqsearchbrand';
  insert into results (check_name, ok, detail) values ('the row carries brand and owner', n = 1, n || ' rows');
  select count(*) into n from public.search_products('zq');
  insert into results (check_name, ok, detail) values ('under 3 letters returns nothing', n = 0, n || ' rows');
  select count(*) into n from public.search_products('zqsearch%');
  insert into results (check_name, ok, detail) values ('a % in the text is not a wildcard', n = 0, n || ' rows');
  select count(*) into n from public.search_products('ZQSEARCH oat');
  insert into results (check_name, ok, detail) values ('case-insensitive, several words', n = 1, n || ' rows');
  select count(*) into n from public.search_companies('zqsearch');
  insert into results (check_name, ok, detail) values ('anon finds the approved company', n = 1, n || ' rows');
  select count(*) into n from public.search_products('milk', 500);
  insert into results (check_name, ok, detail) values ('max_rows is capped at 50', n <= 50, n || ' rows');
  t0 := clock_timestamp();
  perform * from public.search_products('milk', 20);
  ms := extract(milliseconds from clock_timestamp() - t0);
  insert into results (check_name, ok, detail) values ('a common word answers under 200 ms', ms < 200, round(ms) || ' ms');
  reset role;

  -- Every row a broad search returns is one anon could read, and approved.
  set local role anon;
  select count(*) into bad from public.search_products('chocolate', 50) s
  where not exists (select 1 from public.products p where p.id = s.product_id and p.status = 'active' and p.review_status = 'approved' and not p.is_generic);
  insert into results (check_name, ok, detail) values ('every result of a broad search is visible to anon', bad = 0, bad || ' bad rows');
  reset role;

  select count(*) into n from information_schema.routine_privileges
  where routine_name = 'search_products' and grantee not in ('anon', 'authenticated', 'postgres', 'service_role', 'supabase_admin') and privilege_type = 'EXECUTE';
  insert into results (check_name, ok, detail) values ('no other role can execute search_products', n = 0, n || ' grants');
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
