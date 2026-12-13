-- P5B.4 checks: review decisions that lose a brand's owner. Run the whole file with the
-- supabase-dev MCP `execute_sql`, or `npm run test:sql`. One transaction, rolled back; every row of
-- the last select must be ok. All rows are fixtures under the `fixture` source.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000b001';
  v_ca constant uuid := '00000000-0000-4000-8000-0000005b0c01';
  v_cb constant uuid := '00000000-0000-4000-8000-0000005b0c02';
  -- brands: close-as-wrong, accept (ended edge), add owner (ended edge), merge survivors/duplicates
  v_b1 constant uuid := '00000000-0000-4000-8000-0000005b0b01';
  v_b2 constant uuid := '00000000-0000-4000-8000-0000005b0b02';
  v_b3 constant uuid := '00000000-0000-4000-8000-0000005b0b03';
  v_ms constant uuid := '00000000-0000-4000-8000-0000005b0b04';
  v_md constant uuid := '00000000-0000-4000-8000-0000005b0b05';
  v_ms2 constant uuid := '00000000-0000-4000-8000-0000005b0b06';
  v_md2 constant uuid := '00000000-0000-4000-8000-0000005b0b07';
  v_e1 constant uuid := '00000000-0000-4000-8000-0000005b0e01';
  v_e2 constant uuid := '00000000-0000-4000-8000-0000005b0e02';
  v_e3 constant uuid := '00000000-0000-4000-8000-0000005b0e03';
  v_ems constant uuid := '00000000-0000-4000-8000-0000005b0e04';
  v_emd constant uuid := '00000000-0000-4000-8000-0000005b0e05';
  v_ems2 constant uuid := '00000000-0000-4000-8000-0000005b0e06';
  v_emd2 constant uuid := '00000000-0000-4000-8000-0000005b0e07';
  v_src uuid;
  v_mc bigint;
  r jsonb;
  n bigint;
  state text;
  res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'ol-admin@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.companies
    (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_ca, 'ol-co-a', 'OL Co A', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'),
         (v_cb, 'ol-co-b', 'OL Co B', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test');
  insert into public.brands
    (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  select id, slug, name, 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'
    from (values (v_b1, 'ol-brand-1', 'OL Brand One'), (v_b2, 'ol-brand-2', 'OL Brand Two'),
                 (v_b3, 'ol-brand-3', 'OL Brand Three'), (v_ms, 'ol-surv-1', 'OL Survivor One'),
                 (v_md, 'ol-dup-1', 'OL Duplicate One'), (v_ms2, 'ol-surv-2', 'OL Survivor Two'),
                 (v_md2, 'ol-dup-2', 'OL Duplicate Two')) as t (id, slug, name);

  -- 1. close as wrong: the only owner, with an open queue row on the edge.
  insert into public.brand_ownership
    (id, brand_id, company_id, relation, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_e1, v_b1, v_ca, 'owner', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test');
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('brand_ownership', 'brand_ownership', v_e1::text, 72, 'fixture');

  -- 3. ended approved edges for the same key.
  insert into public.brand_ownership
    (id, brand_id, company_id, relation, review_status, reviewed_at, decision_method, valid_to, source_id, fetched_at, method, method_version)
  values (v_e2, v_b2, v_ca, 'owner', 'approved', now(), 'auto', date '2020-01-01', v_src, now(), 'api', 'fixture@test'),
         (v_e3, v_b3, v_ca, 'owner', 'approved', now(), 'auto', date '2020-01-01', v_src, now(), 'api', 'fixture@test');
  insert into public.match_candidates
    (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version, reason)
  values ('brand_company', 'brands', v_b2, 'companies', v_ca, 0.7, 'trigram', 'brand-company@test', 'fixture')
  returning id into v_mc;

  -- 2. merge: duplicate approved owner vs survivor pending (1) or rejected (2) edge, same key.
  insert into public.brand_ownership
    (id, brand_id, company_id, relation, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_emd, v_md, v_ca, 'owner', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'),
         (v_emd2, v_md2, v_ca, 'owner', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test');
  insert into public.brand_ownership (id, brand_id, company_id, relation, source_id, fetched_at, method, method_version)
  values (v_ems, v_ms, v_ca, 'owner', v_src, now(), 'api', 'fixture@test');
  insert into public.brand_ownership
    (id, brand_id, company_id, relation, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_ems2, v_ms2, v_ca, 'owner', 'rejected', now(), 'admin', v_src, now(), 'api', 'fixture@test');

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- 1.
  r := public.admin_close_edge('brand_ownership', v_e1, 'wrong owner');
  select count(*) into n from public.review_queue
   where item_table = 'brands' and item_id = v_b1::text and status = 'open' and priority = 72;
  res := res || format('close as wrong: the brand is back in the queue at the edge''s priority|%s|%s, %s', n = 1 and (r ->> 'requeued_queue_id') is not null, n, r ->> 'requeued_queue_id');
  r := public.admin_close_edge('brand_ownership', v_e1, 'wrong owner');
  select count(*) into n from public.review_queue where item_table = 'brands' and item_id = v_b1::text;
  res := res || format('close as wrong again: no second queue row|%s|%s', n = 1 and not (r ->> 'changed')::boolean, n);

  -- 3.
  begin perform public.admin_accept_brand_candidate(v_mc); state := 'none';
  exception when others then state := sqlstate; end;
  select count(*) into n from public.match_candidates where id = v_mc and status = 'pending';
  res := res || format('accept with an ended edge for the pair: refused, candidate still pending|%s|%s, %s', state = '55000' and n = 1, state, n);
  begin perform public.admin_add_brand_owner(v_b3, v_ca, 'https://example.com/x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('add owner with an ended edge for the pair: refused|%s|%s', state = '55000', state);
  r := public.admin_add_brand_owner(v_b3, v_ca, 'https://example.com/x', 'owner', date '2021-01-01', null);
  select count(*) into n from public.brand_ownership
   where brand_id = v_b3 and company_id = v_ca and valid_from = date '2021-01-01' and valid_to is null and review_status = 'approved';
  res := res || format('add owner with a start date writes the new period|%s|%s', n = 1, n);

  -- 2.
  r := public.admin_brand_merge_preview(v_md, v_ms);
  res := res || format('merge preview: the pending survivor edge is approved, the duplicate''s closed|%s|%s',
    r -> 'edges' -> 0 ->> 'action' = 'close' and jsonb_array_length(r -> 'warnings') >= 1, r -> 'edges' -> 0);
  perform public.admin_merge_brand(v_md, v_ms, 'https://example.com/merge');
  select count(*) into n from public.brand_ownership where brand_id = v_ms and company_id = v_ca and review_status = 'approved';
  res := res || format('merge: the survivor ends with an approved owner|%s|%s', n = 1, n);
  begin perform public.admin_merge_brand(v_md2, v_ms2, 'https://example.com/merge'); state := 'none';
  exception when others then state := sqlstate; end;
  select count(*) into n from public.brands where id = v_md2 and status <> 'merged';
  res := res || format('merge onto a rejected survivor edge: refused, nothing changes|%s|%s, %s', state = '55000' and n = 1, state, n);

  -- 4. clearing a field that is already null.
  perform public.admin_edit_company(v_cb, 'website', 'null'::jsonb, null, null);
  r := public.admin_edit_company(v_cb, 'website', 'null'::jsonb, null, null);
  res := res || format('edit company: clearing an already-null field changes nothing|%s|%s', not (r ->> 'changed')::boolean, r ->> 'changed');

  reset role;

  -- 5. URL normalising.
  res := res || format('url: three tracking parameters in a row all go|%s|%s',
    private.admin_normalize_url('https://e.com/p?utm_source=a&utm_medium=b&id=3') = 'https://e.com/p?id=3',
    private.admin_normalize_url('https://e.com/p?utm_source=a&utm_medium=b&id=3'));
  res := res || format('url: only tracking parameters leaves no query|%s|%s',
    private.admin_normalize_url('https://e.com/p?utm_source=a&fbclid=b&gclid=c') = 'https://e.com/p',
    private.admin_normalize_url('https://e.com/p?utm_source=a&fbclid=b&gclid=c'));
  res := res || format('url: other parameters, order and the fragment|%s|%s',
    private.admin_normalize_url('https://e.com/p?a=1&utm_x=2&b=3#top') = 'https://e.com/p?a=1&b=3',
    private.admin_normalize_url('https://e.com/p?a=1&utm_x=2&b=3#top'));
  res := res || format('url: no query is untouched|%s|%s',
    private.admin_normalize_url('https://e.com/p/') = 'https://e.com/p/', private.admin_normalize_url('https://e.com/p/'));

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
