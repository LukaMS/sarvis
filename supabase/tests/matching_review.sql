-- P2.3 RLS and constraint checks for the matching and review domain; P5B.11 product matcher checks.
-- Run the whole file with the supabase-dev MCP `execute_sql`. Everything happens inside one
-- transaction that is rolled back, so it leaves no rows behind. The last select lists every check;
-- each row must have ok = true.
-- Since P5.2 (D-125) the API roles cannot write catalog tables directly: writes by anon, a user or an
-- admin raise 42501; admin writes go through audited RPCs (see admin_review.sql).

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000a001';
  v_user constant uuid := '00000000-0000-4000-8000-00000000a002';
  v_listing constant uuid := '00000000-0000-4000-8000-0000000b0001';
  v_product constant uuid := '00000000-0000-4000-8000-0000000b0002';
  v_brand constant uuid := '00000000-0000-4000-8000-0000000b0003';
  v_mc bigint;
  v_rq bigint;
  n bigint;
  state text;
  res text[] := '{}';

  -- Each check appends "name|ok|detail"; the rows are written after the role is reset.
begin
  -- Fixtures (as the migration owner) ----------------------------------------
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'rls-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'rls-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;

  insert into public.match_candidates
    (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version)
  values ('listing_product', 'store_listings', v_listing, 'products', v_product, 0.912, 'trigram', 'matcher@0.0.0')
  returning id into v_mc;
  insert into public.review_queue (item_type, item_table, item_id, reason)
  values ('match_candidate', 'match_candidates', v_mc::text, 'fixture') returning id into v_rq;

  -- Constraints -------------------------------------------------------------
  begin
    insert into public.match_candidates
      (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version)
    values ('listing_product', 'store_listings', v_listing, 'products', v_product, 0.5, 'name_exact', 'matcher@0.0.0');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('duplicate (kind, subject, candidate, version) rejected|%s|%s', state = '23505', state);
  begin
    insert into public.match_candidates
      (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version)
    values ('listing_product', 'store_listings', v_listing, 'products', v_product, 0.5, 'trigram', 'matcher@0.0.1');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('same pair with a new method version allowed|%s|%s', state = 'none', state);
  begin
    insert into public.match_candidates
      (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version)
    values ('product_brand', 'brands', v_product, 'brands', v_brand, 0.5, 'trigram', 'matcher@0.0.0');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('kind/type mismatch rejected|%s|%s', state = '23514', state);
  begin
    insert into public.match_candidates
      (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version)
    values ('product_brand', 'products', v_product, 'brands', v_brand, 1.2, 'trigram', 'matcher@0.0.0');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('score above 1 rejected|%s|%s', state = '23514', state);
  begin
    insert into public.match_candidates
      (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version)
    values ('product_brand', 'products', v_product, 'brands', v_brand, 0.5, 'guess', 'matcher@0.0.0');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('unknown match_method rejected|%s|%s', state = '23514', state);
  begin
    insert into public.match_candidates
      (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version)
    values ('product_brand', 'products', v_product, 'brands', v_brand, 0.5, 'rule:strip-suffix', 'matcher@0.0.0');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('rule:<name> match_method accepted|%s|%s', state = 'none', state);
  begin
    update public.match_candidates set status = 'accepted' where id = v_mc;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('accepted without decided_at rejected|%s|%s', state = '23514', state);
  begin
    update public.match_candidates set status = 'accepted', decided_at = now(), decision_method = 'auto', decided_by = v_admin
    where id = v_mc;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('auto decision with a person rejected|%s|%s', state = '23514', state);
  begin
    insert into public.match_candidates
      (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version, features)
    values ('brand_company', 'brands', v_brand, 'companies', v_product, 0.5, 'trigram', 'matcher@0.0.0',
            jsonb_build_object('pad', repeat('x', 1100)));
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('features over 1 KB rejected|%s|%s', state = '23514', state);
  begin
    insert into public.review_queue (item_type, item_table, item_id) values ('match_candidate', 'match_candidates', v_mc::text);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('second open queue row for one item rejected|%s|%s', state = '23505', state);
  begin
    insert into public.review_queue (item_type, item_table, item_id) values ('product', 'products', 'not-an-id');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('malformed item_id rejected|%s|%s', state = '23514', state);
  begin
    update public.review_queue set status = 'done' where id = v_rq;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('done without resolved_at rejected|%s|%s', state = '23514', state);

  -- anon --------------------------------------------------------------------
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);

  begin perform 1 from public.match_candidates; state := 'none'; exception when others then state := sqlstate; end;
  res := res || format('anon denied match_candidates|%s|%s', state = '42501', state);
  begin perform 1 from public.review_queue; state := 'none'; exception when others then state := sqlstate; end;
  res := res || format('anon denied review_queue|%s|%s', state = '42501', state);
  begin
    insert into public.review_queue (item_type, item_table, item_id) values ('product', 'products', '1');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('anon cannot insert review_queue|%s|%s', state = '42501', state);

  reset role;

  -- authenticated, not an admin ----------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  select (select count(*) from public.match_candidates) + (select count(*) from public.review_queue) into n;
  res := res || format('user sees no matching or review rows|%s|%s rows', n = 0, n);
  begin
    insert into public.review_queue (item_type, item_table, item_id) values ('product', 'products', '1');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('user cannot insert review_queue|%s|%s', state = '42501', state);
  begin
    insert into public.match_candidates
      (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version)
    values ('brand_company', 'brands', v_brand, 'companies', v_product, 0.5, 'trigram', 'matcher@0.0.0');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('user cannot insert match_candidates|%s|%s', state = '42501', state);
  begin
    update public.match_candidates set status = 'rejected', decided_at = now(), decision_method = 'admin' where id = v_mc;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('user cannot decide a candidate|%s|%s', state = '42501', state);

  reset role;

  -- admin -------------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  select (select count(*) from public.match_candidates where id = v_mc) + (select count(*) from public.review_queue where id = v_rq)
  into n;
  res := res || format('admin reads both tables|%s|%s rows', n = 2, n);
  begin
    update public.match_candidates
    set status = 'accepted', decided_at = now(), decision_method = 'admin', decided_by = v_admin
    where id = v_mc;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot accept a candidate directly (D-125)|%s|%s', state = '42501', state);
  begin
    update public.review_queue set status = 'done', resolved_at = now(), resolved_by = v_admin where id = v_rq;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot resolve a queue row directly (D-125)|%s|%s', state = '42501', state);
  begin
    insert into public.review_queue (item_type, item_table, item_id) values ('match_candidate', 'match_candidates', v_mc::text);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot queue an item directly (D-125)|%s|%s', state = '42501', state);
  begin
    delete from public.review_queue where id = v_rq;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot delete a queue row directly (D-125)|%s|%s', state = '42501', state);

  reset role;

  insert into results (check_name, ok, detail)
  select split_part(r, '|', 1), split_part(r, '|', 2)::boolean, split_part(r, '|', 3) from unnest(res) as r;
end;
$$;

-- P5B.11 (D-149): match_product_candidates runs as its owner with the caller's visibility spelled
-- out, bounds its inputs, and is closed to anon. Uses the users created above.
do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000a001';
  v_user constant uuid := '00000000-0000-4000-8000-00000000a002';
  v_brand_ok constant uuid := '00000000-0000-4000-8000-0000000b1001';
  v_brand_pending constant uuid := '00000000-0000-4000-8000-0000000b1002';
  v_p_ok constant uuid := '00000000-0000-4000-8000-0000000b1003';
  v_p_pending constant uuid := '00000000-0000-4000-8000-0000000b1004';
  v_p_hidden_brand constant uuid := '00000000-0000-4000-8000-0000000b1005';
  v_gtin constant text := '00999991234566';
  v_src uuid;
  v_line jsonb;
  v_ch text[];
  v_brand_name text;
  n bigint;
  state text;
  res text[] := '{}';
begin
  select id into v_src from public.sources where key = 'fixture';
  insert into public.brands (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_brand_ok, 'zqmatch-brand', 'Zqmatchbrand', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');
  insert into public.brands (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_brand_pending, 'zqmatchpending', 'Zqmatchpending', v_src, now(), 'manual', 'manual@test');
  insert into public.products
    (id, external_id, name, gtin, brand_id, brand_text, status, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values
    (v_p_ok, 'zqm-ok', 'Zqmatch Oat Crackers', v_gtin, v_brand_ok, null, 'active', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
    (v_p_hidden_brand, 'zqm-hb', 'Zqmatch Oat Biscuits', null, v_brand_pending, 'Zqtextbrand', 'active', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');
  insert into public.products (id, external_id, name, brand_id, status, source_id, fetched_at, method, method_version)
  values (v_p_pending, 'zqm-pending', 'Zqmatch Oat Wafers', v_brand_ok, 'active', v_src, now(), 'manual', 'manual@test');
  v_line := jsonb_build_object('text', 'zqmatch oat crackers', 'key', 'ZQMATCH OAT CRACKERS', 'gtins', jsonb_build_array(v_gtin));

  -- anon ----------------------------------------------------------------------
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin perform 1 from public.match_product_candidates(jsonb_build_array(v_line)); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('matcher: anon refused|%s|%s', state = '42501', state);
  reset role;

  -- a signed-in user ----------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  select m.channels into v_ch from public.match_product_candidates(jsonb_build_array(v_line)) m where m.product_id = v_p_ok;
  res := res || format('matcher: user finds the product by gtin and name|%s|%s',
    coalesce(v_ch @> array['gtin', 'name'], false), v_ch);
  select count(*) into n from public.match_product_candidates(
    jsonb_build_array(jsonb_build_object('text', 'zqmatch oat wafers', 'key', '')), include_unreviewed => true) m
  where m.product_id = v_p_pending;
  res := res || format('matcher: user gets no unreviewed product, even when asking|%s|%s', n = 0, n);
  select m.brand_name, m.channels into v_brand_name, v_ch from public.match_product_candidates(
    jsonb_build_array(jsonb_build_object('text', 'zqmatchpending oat biscuits', 'key', ''))) m
  where m.product_id = v_p_hidden_brand;
  res := res || format('matcher: user sees brand_text for an unreviewed brand, no brand channel|%s|%s %s',
    v_brand_name = 'Zqtextbrand' and not ('brand' = any (v_ch)), v_brand_name, v_ch);

  -- bounds
  begin perform 1 from public.match_product_candidates((select jsonb_agg(v_line) from generate_series(1, 51))); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('matcher: 51 lines refused|%s|%s', state = '22023', state);
  select count(distinct m.ord) into n from public.match_product_candidates((select jsonb_agg(v_line) from generate_series(1, 50))) m;
  res := res || format('matcher: 50 lines answered|%s|%s lines', n = 50, n);
  begin perform 1 from public.match_product_candidates('{"text":"x"}'::jsonb); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('matcher: non-array refused|%s|%s', state = '22023', state);
  begin perform 1 from public.match_product_candidates(jsonb_build_array(jsonb_build_object('text', repeat('a', 301)))); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('matcher: 301-character text refused|%s|%s', state = '22023', state);
  begin perform 1 from public.match_product_candidates(jsonb_build_array(jsonb_build_object('text', 'x',
    'gtins', (select jsonb_agg(v_gtin) from generate_series(1, 11))))); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('matcher: 11 gtins refused|%s|%s', state = '22023', state);
  begin perform 1 from public.match_product_candidates(jsonb_build_array(v_line), max_per_channel => 0); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('matcher: max_per_channel 0 refused|%s|%s', state = '22023', state);
  begin perform 1 from public.match_product_candidates(jsonb_build_array(v_line), max_per_channel => 51); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('matcher: max_per_channel 51 refused|%s|%s', state = '22023', state);
  begin perform 1 from public.match_product_candidates(jsonb_build_array(v_line), min_similarity => 0); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('matcher: min_similarity 0 refused|%s|%s', state = '22023', state);
  begin perform 1 from public.match_product_candidates(jsonb_build_array(v_line), min_word_similarity => 0.1); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('matcher: min_word_similarity 0.1 refused|%s|%s', state = '22023', state);
  reset role;

  -- an admin ------------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  select count(*) into n from public.match_product_candidates(
    jsonb_build_array(jsonb_build_object('text', 'zqmatch oat wafers', 'key', ''))) m
  where m.product_id = v_p_pending;
  res := res || format('matcher: admin gets no unreviewed product by default|%s|%s', n = 0, n);
  select count(*) into n from public.match_product_candidates(
    jsonb_build_array(jsonb_build_object('text', 'zqmatch oat wafers', 'key', '')), include_unreviewed => true) m
  where m.product_id = v_p_pending;
  res := res || format('matcher: admin gets it with include_unreviewed|%s|%s', n = 1, n);
  select m.brand_name, m.channels into v_brand_name, v_ch from public.match_product_candidates(
    jsonb_build_array(jsonb_build_object('text', 'zqmatchpending oat biscuits', 'key', ''))) m
  where m.product_id = v_p_hidden_brand;
  res := res || format('matcher: admin sees the unreviewed brand and its channel|%s|%s %s',
    v_brand_name = 'Zqmatchpending' and 'brand' = any (v_ch), v_brand_name, v_ch);
  reset role;

  -- the service role (the pipeline) -------------------------------------------
  set local role service_role;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  select count(*) into n from public.match_product_candidates(
    jsonb_build_array(jsonb_build_object('text', 'zqmatch oat wafers', 'key', '')), include_unreviewed => true) m
  where m.product_id = v_p_pending;
  res := res || format('matcher: service role gets an unreviewed product with include_unreviewed|%s|%s', n = 1, n);
  select m.brand_name into v_brand_name from public.match_product_candidates(
    jsonb_build_array(jsonb_build_object('text', 'zqmatchpending oat biscuits', 'key', ''))) m
  where m.product_id = v_p_hidden_brand;
  res := res || format('matcher: service role sees the unreviewed brand|%s|%s', v_brand_name = 'Zqmatchpending', v_brand_name);
  reset role;

  insert into results (check_name, ok, detail)
  select split_part(r, '|', 1), split_part(r, '|', 2)::boolean, split_part(r, '|', 3) from unnest(res) as r;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
