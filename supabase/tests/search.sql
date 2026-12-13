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
  insert into results (check_name, ok, detail) values ('[dev-data] a common word answers under 200 ms', ms < 200, round(ms) || ' ms');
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

-- P5B.1: a company that users can't see is never in a product's owner chain, whatever the edges say.
-- Brand -> owner (pending at first) -> parent (pending at first), both edges approved.
do $$
declare
  v_src uuid;
  v_brand constant uuid := '00000000-0000-4000-8000-0000000d0f11';
  v_owner constant uuid := '00000000-0000-4000-8000-0000000c0f11';
  v_parent constant uuid := '00000000-0000-4000-8000-0000000c0f12';
  v_prod constant uuid := '00000000-0000-4000-8000-0000000e0f11';
  v_chain jsonb;
  v_rel text;
  v_slug text;
  n bigint;
begin
  select id into v_src from public.sources where key = 'fixture';
  insert into public.companies (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_owner, 'zqchain-owner', 'Zqchain Owner', v_src, now(), 'manual', 'manual@test'),
         (v_parent, 'zqchain-parent', 'Zqchain Parent', v_src, now(), 'manual', 'manual@test');
  insert into public.brands
    (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_brand, 'zqchain-brand', 'Zqchainbrand', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');
  insert into public.brand_ownership
    (brand_id, company_id, relation, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_brand, v_owner, 'owner', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');
  insert into public.company_ownership
    (parent_company_id, child_company_id, relation, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_parent, v_owner, 'subsidiary', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');
  insert into public.products
    (id, external_id, name, brand_id, status, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_prod, 'zq-chain', 'Zqchain Crackers', v_brand, 'active', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');

  -- 1. Both companies pending: no owner at all.
  set local role anon;
  select g.owner_relation, g.chain into v_rel, v_chain from public.get_product(v_prod) g;
  select s.owner_company_slug into v_slug from public.search_products('zqchain') s;
  insert into results (check_name, ok, detail) values ('P5B.1 pending owner: get_product shows no owner',
    v_rel is null and v_chain = '[]'::jsonb, coalesce(v_rel, '-') || ' ' || v_chain::text);
  insert into results (check_name, ok, detail) values ('P5B.1 pending owner: search_products shows no owner',
    v_slug is null, coalesce(v_slug, '-'));
  reset role;

  -- 2. Owner approved, parent still pending: the chain stops at the owner.
  update public.companies set review_status = 'approved', reviewed_at = now(), decision_method = 'admin' where id = v_owner;
  set local role anon;
  select g.owner_relation, g.chain into v_rel, v_chain from public.get_product(v_prod) g;
  select s.owner_company_slug into v_slug from public.search_products('zqchain') s;
  insert into results (check_name, ok, detail) values ('P5B.1 pending parent: the chain stops at the last visible company',
    v_rel = 'owner' and v_chain = '[{"slug": "zqchain-owner", "name": "Zqchain Owner", "kind": "company"}]'::jsonb,
    coalesce(v_rel, '-') || ' ' || v_chain::text);
  insert into results (check_name, ok, detail) values ('P5B.1 approved owner: search_products shows it',
    v_slug = 'zqchain-owner', coalesce(v_slug, '-'));
  reset role;

  -- 3. Both approved: the whole chain.
  update public.companies set review_status = 'approved', reviewed_at = now(), decision_method = 'admin' where id = v_parent;
  set local role anon;
  select g.chain into v_chain from public.get_product(v_prod) g;
  insert into results (check_name, ok, detail) values ('P5B.1 both approved: owner then parent',
    (select array_agg(e ->> 'slug' order by o) from jsonb_array_elements(v_chain) with ordinality x(e, o))
      = array['zqchain-owner', 'zqchain-parent'], v_chain::text);
  reset role;

  -- 3b. P5B.7: a defunct company opens in get_company with its status and is found by search_companies;
  -- defunct_owner_edges lists the edges that end at it (the brand's owner edge and the parent edge).
  update public.companies set status = 'defunct' where id in (v_owner, v_parent);
  set local role anon;
  select count(*) into n from public.get_company('zqchain-parent') g where g.status = 'defunct';
  insert into results (check_name, ok, detail) values ('P5B.7 defunct company: get_company serves it with its status',
    n = 1, n::text);
  select count(*) into n from public.search_companies('zqchain') s;
  insert into results (check_name, ok, detail) values ('P5B.7 defunct company: search_companies finds it',
    n = 2, n::text);
  reset role;
  select count(*) into n from public.defunct_owner_edges() d
  where d.subject_slug in ('zqchain-brand') and d.company_slug = 'zqchain-owner' and d.edge_table = 'brand_ownership';
  insert into results (check_name, ok, detail) values ('P5B.7 defunct owner: its brand edge is listed',
    n = 1, n::text);
  select count(*) into n from public.defunct_owner_edges() d where d.edge_table = 'company_ownership' and d.company_slug = 'zqchain-parent';
  insert into results (check_name, ok, detail) values ('P5B.7 defunct parent: its company edge is listed',
    n = 1, n::text);
  update public.companies set status = 'active' where id in (v_owner, v_parent);

  -- 4. The parent is merged away: the chain stops at the owner again.
  update public.companies set status = 'merged', merged_into_id = v_owner where id = v_parent;
  set local role anon;
  select g.chain into v_chain from public.get_product(v_prod) g;
  insert into results (check_name, ok, detail) values ('P5B.1 merged parent: left out of the chain',
    jsonb_array_length(v_chain) = 1 and v_chain -> 0 ->> 'slug' = 'zqchain-owner', v_chain::text);
  reset role;
  update public.companies set status = 'active', merged_into_id = null where id = v_parent;

  -- 5. The owner is rejected (its approved edges stay): no owner, and nothing above it either.
  update public.companies set review_status = 'rejected' where id = v_owner;
  set local role anon;
  select g.owner_relation, g.chain into v_rel, v_chain from public.get_product(v_prod) g;
  select s.owner_company_slug into v_slug from public.search_products('zqchain') s;
  insert into results (check_name, ok, detail) values ('P5B.1 rejected owner: get_product shows no owner',
    v_rel is null and v_chain = '[]'::jsonb, coalesce(v_rel, '-') || ' ' || v_chain::text);
  insert into results (check_name, ok, detail) values ('P5B.1 rejected owner: search_products shows no owner',
    v_slug is null, coalesce(v_slug, '-'));
  reset role;

  -- 6. The same as a signed-in user.
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000a0f11"}', true);
  select g.chain into v_chain from public.get_product(v_prod) g;
  insert into results (check_name, ok, detail) values ('P5B.1 rejected owner: hidden from a signed-in user too',
    v_chain = '[]'::jsonb, v_chain::text);
  reset role;

  -- 7. Real data: every company get_product can return (one product per owning company) opens in
  -- get_company as anon, defunct ones included (P5B.7).
  set local role anon;
  select count(*) into n
  from (
    select distinct on (o.company_id) p.id
    from public.brand_ownership o
    join public.products p on p.brand_id = o.brand_id
      and p.status = 'active' and p.review_status = 'approved' and not p.is_generic
    where o.valid_to is null and o.review_status = 'approved' and o.relation in ('owner', 'private_label_of')
    order by o.company_id, p.id
  ) one
  cross join lateral public.get_product(one.id) g
  cross join lateral jsonb_array_elements(g.chain) e
  where not exists (select 1 from public.get_company(e ->> 'slug'));
  insert into results (check_name, ok, detail) values ('[dev-data] P5B.1 every company in a real chain opens in get_company',
    n = 0, n || ' dead links');
  reset role;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
