-- P7.5 checks for admin_scoring_targets(): order, shares, subsidiaries and brands, score states,
-- hidden and defunct companies left out, a hidden parent cuts the chain, and who may call it.
-- One transaction, rolled back. The last select lists every check; each must be ok = true.
-- Run with `npm run test:sql` or the supabase-dev MCP `execute_sql`.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000d001';
  v_user constant uuid := '00000000-0000-4000-8000-00000000d002';
  v_src uuid;
  res text[] := '{}';
  refused text;
  r record;
  n bigint;
  total bigint;
  i int;
  ids jsonb := '{}';
  k text;
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'st-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'st-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  -- Companies: top_a (with sub_a), top_b, top_c (under a hidden parent), def (defunct),
  -- hidown (hidden, owns a brand directly), hidtop (hidden, parent of top_c).
  for k in select unnest(array['top_a','sub_a','top_b','top_c','def','hidown','hidtop']) loop
    ids := ids || jsonb_build_object(k, gen_random_uuid());
    insert into public.companies (id, slug, name, status, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
    values ((ids ->> k)::uuid, 'st-' || replace(k, '_', '-'), 'ST ' || k,
      case when k = 'def' then 'defunct' else 'active' end,
      case when k in ('hidown', 'hidtop') then 'pending' else 'approved' end,
      case when k in ('hidown', 'hidtop') then null else now() end,
      case when k in ('hidown', 'hidtop') then null else 'auto' end,
      v_src, now(), 'api', 'fixture@test');
  end loop;

  insert into public.company_ownership (parent_company_id, child_company_id, relation, review_status, reviewed_at, decision_method, source_id, source_url, fetched_at, method, method_version)
  values ((ids ->> 'top_a')::uuid, (ids ->> 'sub_a')::uuid, 'subsidiary', 'approved', now(), 'auto', v_src, 'https://example.invalid/e1', now(), 'manual', 'fixture@test'),
         ((ids ->> 'hidtop')::uuid, (ids ->> 'top_c')::uuid, 'subsidiary', 'approved', now(), 'auto', v_src, 'https://example.invalid/e2', now(), 'manual', 'fixture@test');

  -- Brands and products: brand key, owner key, product count.
  for k, i in select * from (values ('b_a1', 3), ('b_a2', 2), ('b_b', 1), ('b_c', 6), ('b_def', 4), ('b_hid', 7)) v loop
    ids := ids || jsonb_build_object(k, gen_random_uuid());
    insert into public.brands (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
    values ((ids ->> k)::uuid, 'st-' || replace(k, '_', '-'), 'ST ' || k, 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test');
    insert into public.brand_ownership (brand_id, company_id, relation, review_status, reviewed_at, decision_method, source_id, source_url, fetched_at, method, method_version)
    values ((ids ->> k)::uuid,
      (ids ->> case k when 'b_a1' then 'top_a' when 'b_a2' then 'sub_a' when 'b_b' then 'top_b'
                      when 'b_c' then 'top_c' when 'b_def' then 'def' else 'hidown' end)::uuid,
      'owner', 'approved', now(), 'auto', v_src, 'https://example.invalid/' || k, now(), 'manual', 'fixture@test');
    insert into public.products (external_id, name, brand_id, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
    select 'st-' || k || '-' || g, 'ST product ' || k || ' ' || g, (ids ->> k)::uuid, 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'
    from generate_series(1, i) g;
  end loop;

  insert into public.rubrics (id, version, categories, grade_thresholds, evidence_rules)
  values ('00000000-0000-4000-8000-00000000d0f1', 'v998', '{}', '[]', 'Fixture.');

  -- Scores: top_a has an approved overall score, top_b a pending one, top_c a legacy rejected one.
  insert into public.company_scores (company_id, category, rating, rubric_id, confidence, review_status, reviewed_by, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values ((ids ->> 'top_a')::uuid, 'environment', 'Good', '00000000-0000-4000-8000-00000000d0f1', 0.8, 'approved', v_admin, '2026-06-01', 'admin', v_src, now(), 'manual', 'fixture@test'),
         ((ids ->> 'top_b')::uuid, 'environment', 'Mixed', '00000000-0000-4000-8000-00000000d0f1', 0.5, 'pending', null, null, null, v_src, now(), 'manual', 'fixture@test'),
         ((ids ->> 'top_c')::uuid, 'environment', 'Poor', '00000000-0000-4000-8000-00000000d0f1', 0.5, 'rejected', v_admin, now(), 'legacy', v_src, now(), 'legacy-import', 'fixture@test');

  -- Access.
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin perform public.admin_scoring_targets(); refused := 'allowed'; exception when others then refused := sqlstate; end;
  res := res || format('anon is refused|%s|%s', refused = '42501', refused);
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  begin perform public.admin_scoring_targets(); refused := 'allowed'; exception when others then refused := sqlstate; end;
  res := res || format('a normal user is refused|%s|%s', refused = '42501', refused);
  reset role;

  -- The service role is allowed.
  set local role service_role;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  select count(*) into n from public.admin_scoring_targets(3);
  res := res || format('the service role may call it, and the limit applies|%s|%s rows', n = 3, n);
  reset role;

  -- Admin.
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  create temp table t on commit drop as select * from public.admin_scoring_targets();
  reset role;

  select sum(products) into total from t;
  select * into r from t where slug = 'st-top-a';
  res := res || format('top_a: 5 products (own brand 3 + subsidiary brand 2)|%s|%s', r.products = 5, r.products);
  res := res || format('top_a: 1 subsidiary and 2 brands|%s|%s subs, %s brands', r.subsidiaries = 1 and r.brands = 2, r.subsidiaries, r.brands);
  res := res || format('top_a share is its products over all owned products|%s|%s', r.share = round(5::numeric / total, 6), r.share);
  res := res || format('top_a is published, dated by the review|%s|%s %s', r.score_state = 'published' and r.score_date = '2026-06-01', r.score_state, r.score_date);
  select * into r from t where slug = 'st-top-b';
  res := res || format('top_b is pending with no date|%s|%s', r.score_state = 'pending' and r.score_date is null, r.score_state);
  select * into r from t where slug = 'st-top-c';
  res := res || format('top_c: a hidden parent cuts the chain, so top_c is the target with 6 products|%s|%s', r.products = 6, r.products);
  res := res || format('a legacy rejected score leaves top_c at none|%s|%s', r.score_state = 'none', r.score_state);
  select count(*) into n from t where slug in ('st-sub-a', 'st-def', 'st-hidown', 'st-hidtop');
  res := res || format('a subsidiary, a defunct and a hidden company are never targets|%s|%s rows', n = 0, n);

  select count(*) into n from t t1 where exists (select 1 from t t2 where t2.rank = t1.rank and t2.company_id <> t1.company_id);
  res := res || format('ranks are unique|%s|%s clashes', n = 0, n);
  select count(*) into n from (select rank, products, lag(products) over (order by rank) as prev from t) x where prev < products;
  res := res || format('products never rise down the list|%s|%s breaks', n = 0, n);
  res := res || format('the running share ends at 1|%s|%s', (select max(running_share) from t) = 1, (select max(running_share) from t));
  select count(*) into n from (select running_share, lag(running_share) over (order by rank) as p, share from t) x
   where p is not null and abs(running_share - p - share) > 0.000002;
  res := res || format('each running share adds that row''s share|%s|%s breaks', n = 0, n);

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
