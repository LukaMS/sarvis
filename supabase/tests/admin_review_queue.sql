-- P5.3 checks for admin_review_queue(): the queue grouped by subject.
-- Run the whole file with the supabase-dev MCP `execute_sql`. One transaction, rolled back; the
-- fixtures are under the `fixture` source. The last select lists every check; each must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000b001';
  v_user constant uuid := '00000000-0000-4000-8000-00000000b002';
  v_ca constant uuid := '00000000-0000-4000-8000-0000005b0c01';
  v_cb constant uuid := '00000000-0000-4000-8000-0000005b0c02';
  v_b1 constant uuid := '00000000-0000-4000-8000-0000005b0b01';
  v_b2 constant uuid := '00000000-0000-4000-8000-0000005b0b02';
  v_p1 constant uuid := '00000000-0000-4000-8000-0000005b0d01';
  v_e1 constant uuid := '00000000-0000-4000-8000-0000005b0e01';
  v_src uuid;
  v_mc bigint;
  r jsonb;
  r2 jsonb;
  row1 jsonb;
  n bigint;
  m bigint;
  state text;
  res text[] := '{}';
  v_pages jsonb;
  v_sum bigint := 0;
  v_off integer := 0;
  t0 timestamptz;
  ms numeric;
  v_real bigint;
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'rq-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'rq-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.companies (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_ca, 'rq-co-a', 'RQ Co A', v_src, now(), 'api', 'fixture@test'),
         (v_cb, 'rq-co-b', 'RQ Co B', v_src, now(), 'api', 'fixture@test');
  insert into public.brands (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_b1, 'rq-brand-one', 'RQ Zebra Brand', v_src, now(), 'api', 'fixture@test'),
         (v_b2, 'rq-brand-two', 'RQ Other Brand', v_src, now(), 'api', 'fixture@test');
  insert into public.products (id, external_id, name, brand_id, source_id, fetched_at, method, method_version)
  values (v_p1, 'rq-p1', 'RQ Product', v_b1, v_src, now(), 'api', 'fixture@test');
  insert into public.brand_ownership (id, brand_id, company_id, relation, source_id, fetched_at, method, method_version)
  values (v_e1, v_b1, v_ca, 'owner', v_src, now(), 'api', 'fixture@test');
  insert into public.match_candidates
    (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version, reason)
  values ('brand_company', 'brands', v_b1, 'companies', v_cb, 0.5, 'trigram', 'brand-company@test', 'fixture')
  returning id into v_mc;
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('brand', 'brands', v_b1::text, 60, 'rq: no owner'),
         ('match_candidate', 'match_candidates', v_mc::text, 60, 'rq: candidate'),
         ('brand_ownership', 'brand_ownership', v_e1::text, 50, 'rq: edge'),
         ('legacy_fact', 'brands', v_b2::text, 50, 'rq: legacy'),
         ('legacy_fact', 'companies', v_ca::text, 50, 'rq: legacy co');

  select count(*) into v_real from public.review_queue where status = 'open';

  -- Refused callers ------------------------------------------------------------
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    perform public.admin_review_queue();
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('anon is refused|%s|%s', state in ('42501'), state);
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  begin
    perform public.admin_review_queue();
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user is refused (42501)|%s|%s', state = '42501', state);
  reset role;

  -- As the admin ---------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- The first call (unfiltered, the page's default) is timed: P5.20 budget 2 s, well under the 8 s
  -- statement timeout even with a cold cache.
  t0 := clock_timestamp();
  r := public.admin_review_queue();
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  res := res || format('[dev-data] the first call answers in under 2 s|%s|%s ms', ms < 2000, round(ms));

  -- Page through every subject: the open_rows counts add up to the open rows of review_queue.
  loop
    r := public.admin_review_queue(null, null, null, 7, v_off);
    exit when jsonb_array_length(r -> 'rows') = 0;
    select v_sum + coalesce(sum((x ->> 'open_rows')::bigint), 0) into v_sum from jsonb_array_elements(r -> 'rows') x;
    v_off := v_off + 7;
  end loop;
  res := res || format('subject counts add up to the open queue rows|%s|%s vs %s', v_sum = v_real, v_sum, v_real);
  res := res || format('open_rows equals the open queue rows|%s|%s vs %s', (r ->> 'open_rows')::bigint = v_real, r ->> 'open_rows', v_real);

  -- Every type chip adds up, and a type filter returns exactly that many rows.
  r := public.admin_review_queue();
  select sum(value::bigint) into n from jsonb_each_text(r -> 'by_type') where key not like '%:%';
  res := res || format('the type chips add up to the open rows|%s|%s vs %s', n = v_real, n, v_real);
  select sum(value::bigint) into n from jsonb_each_text(r -> 'by_type') where key like 'legacy_fact:%';
  res := res || format('the legacy table chips add up to the legacy rows|%s|%s vs %s', n = (r -> 'by_type' ->> 'legacy_fact')::bigint, n, r -> 'by_type' ->> 'legacy_fact');
  n := 0; v_off := 0;
  loop
    r2 := public.admin_review_queue('match_candidate', null, null, 100, v_off);
    exit when jsonb_array_length(r2 -> 'rows') = 0;
    select n + coalesce(sum((x ->> 'open_rows')::bigint), 0) into n from jsonb_array_elements(r2 -> 'rows') x;
    v_off := v_off + 100;
  end loop;
  res := res || format('filtering by type returns that type''s rows|%s|%s vs %s', n = (r -> 'by_type' ->> 'match_candidate')::bigint, n, r -> 'by_type' ->> 'match_candidate');
  r2 := public.admin_review_queue('legacy_fact', 'companies', null, 100, 0);
  select sum((x ->> 'open_rows')::bigint) into n from jsonb_array_elements(r2 -> 'rows') x;
  res := res || format('filtering by legacy table|%s|%s vs %s', n = (r -> 'by_type' ->> 'legacy_fact:companies')::bigint, n, r -> 'by_type' ->> 'legacy_fact:companies');

  -- The fixture brand: three rows of three types become one subject.
  r := public.admin_review_queue(null, null, 'rq zebra', 25, 0);
  row1 := r -> 'rows' -> 0;
  res := res || format('search finds one subject by name|%s|total %s', (r ->> 'total')::int = 1, r ->> 'total');
  res := res || format('the brand''s queue row, candidate and edge group into one subject|%s|%s rows, kind %s, types %s',
    (row1 ->> 'open_rows')::int = 3 and row1 ->> 'kind' = 'brand' and row1 ->> 'id' = v_b1::text
      and row1 -> 'types' ->> 'brand' = '1' and row1 -> 'types' ->> 'match_candidate' = '1'
      and row1 -> 'types' ->> 'brand_ownership' = '1',
    row1 ->> 'open_rows', row1 ->> 'kind', row1 ->> 'types');
  res := res || format('products covered counts the brand''s products|%s|%s', (row1 ->> 'products')::int = 1, row1 ->> 'products');
  res := res || format('reasons are counted|%s|%s', jsonb_array_length(row1 -> 'reasons') = 3, row1 -> 'reasons');
  r := public.admin_review_queue(null, null, 'RQ-BRAND-TWO', 25, 0);
  res := res || format('search matches the slug, ignoring case|%s|total %s', (r ->> 'total')::int = 1, r ->> 'total');
  r := public.admin_review_queue(null, null, 'rq zebra', 25, 0);
  r2 := public.admin_review_queue('brand_ownership', null, 'rq zebra', 25, 0);
  res := res || format('search and type filter combine|%s|%s rows', (r2 -> 'rows' -> 0 ->> 'open_rows')::int = 1, r2 -> 'rows' -> 0 ->> 'open_rows');
  r := public.admin_review_queue(null, null, 'no such name zzz', 25, 0);
  res := res || format('no match gives an empty list|%s|total %s', (r ->> 'total')::int = 0 and jsonb_array_length(r -> 'rows') = 0, r ->> 'total');

  -- Biggest first: the fixture brand has 1 product, the other fixture subjects 0, so it ranks above them.
  r := public.admin_review_queue(null, null, 'rq', 25, 0);
  res := res || format('sorted by products covered, biggest first|%s|first is %s', r -> 'rows' -> 0 ->> 'id' = v_b1::text, r -> 'rows' -> 0 ->> 'name');
  -- Limit is clamped.
  r := public.admin_review_queue(null, null, null, 100000, 0);
  res := res || format('the page size is capped at 100|%s|%s rows', jsonb_array_length(r -> 'rows') <= 100, jsonb_array_length(r -> 'rows'));

  reset role;

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
