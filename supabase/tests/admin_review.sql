-- P5.2 checks for the audited admin review RPCs (D-125).
-- Run the whole file with the supabase-dev MCP `execute_sql`. Everything happens inside one
-- transaction that is rolled back, so it leaves no rows behind. The last select lists every check;
-- each row must have ok = true. Every row decided here is a fixture under the `fixture` source.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000a001';
  v_user constant uuid := '00000000-0000-4000-8000-00000000a002';
  -- Companies: approved owner target, approved other, pending (queued), review-rejected.
  v_ca constant uuid := '00000000-0000-4000-8000-0000005a0c01';
  v_cb constant uuid := '00000000-0000-4000-8000-0000005a0c02';
  v_cp constant uuid := '00000000-0000-4000-8000-0000005a0c03';
  v_cr constant uuid := '00000000-0000-4000-8000-0000005a0c04';
  -- Brands: pending (queued), no owner with 2 candidates, no owner with 1 queued candidate,
  -- pending edge, approved edge, add-owner target.
  v_bp constant uuid := '00000000-0000-4000-8000-0000005a0b01';
  v_bn constant uuid := '00000000-0000-4000-8000-0000005a0b02';
  v_br constant uuid := '00000000-0000-4000-8000-0000005a0b03';
  v_be constant uuid := '00000000-0000-4000-8000-0000005a0b04';
  v_bc constant uuid := '00000000-0000-4000-8000-0000005a0b05';
  v_bo constant uuid := '00000000-0000-4000-8000-0000005a0b06';
  v_pp constant uuid := '00000000-0000-4000-8000-0000005a0d01';
  v_ep constant uuid := '00000000-0000-4000-8000-0000005a0e01';
  v_ec constant uuid := '00000000-0000-4000-8000-0000005a0e02';
  v_ec2 constant uuid := '00000000-0000-4000-8000-0000005a0e03';
  v_cep constant uuid := '00000000-0000-4000-8000-0000005a0e04';
  -- P5B.1: a merged brand and a pending edge on it; pending edges to a rejected company.
  v_bm constant uuid := '00000000-0000-4000-8000-0000005a0b07';
  v_bx constant uuid := '00000000-0000-4000-8000-0000005a0b08';
  v_em constant uuid := '00000000-0000-4000-8000-0000005a0e05';
  v_er constant uuid := '00000000-0000-4000-8000-0000005a0e06';
  v_cer constant uuid := '00000000-0000-4000-8000-0000005a0e07';
  v_src uuid;
  v_derived uuid;
  v_manual uuid;
  v_mc1 bigint; v_mc2 bigint; v_mc3 bigint;
  v_qc bigint; v_qb bigint; v_qp bigint; v_qn bigint; v_qm1 bigint; v_qm3 bigint; v_qe bigint;
  v_qce bigint; v_qx bigint;
  v_audit_before bigint;
  r jsonb;
  r2 jsonb;
  v_edge uuid;
  n bigint;
  m bigint;
  state text;
  ok boolean;
  v_snapshot text;
  v_after text;
  res text[] := '{}';
  v_call text;
  v_calls constant text[] := array[
    format('select public.admin_review_entity(''companies'', %L, ''approve'')', v_cp),
    format('select public.admin_review_edge(''brand_ownership'', %L, ''approve'')', v_ep),
    format('select public.admin_accept_brand_candidate(%s)', 0),
    format('select public.admin_reject_candidate(%s)', 0),
    format('select public.admin_add_brand_owner(%L, %L, ''https://example.com/a'')', v_bo, v_ca),
    format('select public.admin_add_company_parent(%L, %L, ''https://example.com/a'')', v_cp, v_ca),
    format('select public.admin_close_edge(''brand_ownership'', %L)', v_ec),
    format('select public.admin_end_edge(''brand_ownership'', %L, date ''2026-01-01'', ''https://example.com/a'')', v_ec),
    format('select public.admin_resolve_queue_row(%s, ''dismissed'', ''x'')', 0),
    format('select public.admin_brand_review(%L)', v_bn),
    format('select public.admin_company_review(%L)', v_ca)];
begin
  -- Fixtures (as the migration owner) ----------------------------------------
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'rls-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'rls-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;

  select id into v_src from public.sources where key = 'fixture';
  select id into v_derived from public.sources where key = 'sarvis-derived';
  select id into v_manual from public.sources where key = 'manual';

  insert into public.companies
    (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_ca, 'rls-ar-co-a', 'RLS AR Co A', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'),
         (v_cb, 'rls-ar-co-b', 'RLS AR Co B', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'),
         (v_cr, 'rls-ar-co-r', 'RLS AR Co Rejected', 'rejected', now(), 'admin', v_src, now(), 'api', 'fixture@test');
  insert into public.companies (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_cp, 'rls-ar-co-p', 'RLS AR Co Pending', v_src, now(), 'api', 'fixture@test');

  insert into public.brands (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_bp, 'rls-ar-brand-p', 'RLS AR Brand Pending', v_src, now(), 'api', 'fixture@test');
  insert into public.brands
    (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  select id, slug, name, 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'
    from (values (v_bn, 'rls-ar-brand-n', 'RLS AR Brand No Owner'),
                 (v_br, 'rls-ar-brand-r', 'RLS AR Brand Reject'),
                 (v_be, 'rls-ar-brand-e', 'RLS AR Brand Edge'),
                 (v_bc, 'rls-ar-brand-c', 'RLS AR Brand Close'),
                 (v_bo, 'rls-ar-brand-o', 'RLS AR Brand Add Owner')) as t (id, slug, name);

  insert into public.brands
    (id, slug, name, status, merged_into_id, source_id, fetched_at, method, method_version)
  values (v_bm, 'rls-ar-brand-m', 'RLS AR Brand Merged', 'merged', v_bn, v_src, now(), 'api', 'fixture@test');
  insert into public.brands
    (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_bx, 'rls-ar-brand-x', 'RLS AR Brand To Rejected', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test');
  insert into public.brand_ownership (id, brand_id, company_id, relation, source_id, fetched_at, method, method_version)
  values (v_em, v_bm, v_cb, 'owner', v_src, now(), 'api', 'fixture@test'),
         (v_er, v_bx, v_cr, 'owner', v_src, now(), 'api', 'fixture@test');
  insert into public.company_ownership
    (id, parent_company_id, child_company_id, relation, source_id, fetched_at, method, method_version)
  values (v_cer, v_cr, v_cb, 'minority_stake', v_src, now(), 'api', 'fixture@test');

  insert into public.products (id, external_id, name, brand_id, source_id, fetched_at, method, method_version)
  values (v_pp, 'rls-ar-pp', 'RLS AR Pending Product', v_bn, v_src, now(), 'api', 'fixture@test');

  insert into public.brand_ownership (id, brand_id, company_id, relation, source_id, fetched_at, method, method_version)
  values (v_ep, v_be, v_ca, 'owner', v_src, now(), 'api', 'fixture@test'),
         (v_ec2, v_bc, v_ca, 'owner', v_src, now(), 'api', 'fixture@test');
  insert into public.brand_ownership
    (id, brand_id, company_id, relation, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_ec, v_bc, v_cb, 'owner', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test');
  insert into public.company_ownership
    (id, parent_company_id, child_company_id, relation, source_id, fetched_at, method, method_version)
  values (v_cep, v_ca, v_cb, 'subsidiary', v_src, now(), 'api', 'fixture@test');

  insert into public.match_candidates
    (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version, reason)
  values ('brand_company', 'brands', v_bn, 'companies', v_ca, 0.640, 'trigram', 'brand-company@test', 'fixture')
  returning id into v_mc1;
  insert into public.match_candidates
    (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version, reason)
  values ('brand_company', 'brands', v_bn, 'companies', v_cb, 0.500, 'trigram', 'brand-company@test', 'fixture')
  returning id into v_mc2;
  insert into public.match_candidates
    (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version, reason)
  values ('brand_company', 'brands', v_br, 'companies', v_cb, 0.450, 'trigram', 'brand-company@test', 'fixture')
  returning id into v_mc3;

  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('legacy_fact', 'companies', v_cp::text, 50, 'fixture') returning id into v_qc;
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('legacy_fact', 'brands', v_bp::text, 50, 'fixture') returning id into v_qb;
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('product', 'products', v_pp::text, 50, 'fixture') returning id into v_qp;
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('brand', 'brands', v_bn::text, 60, 'fixture: no owner') returning id into v_qn;
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('match_candidate', 'match_candidates', v_mc1::text, 60, 'fixture') returning id into v_qm1;
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('match_candidate', 'match_candidates', v_mc3::text, 55, 'fixture') returning id into v_qm3;
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('brand_ownership', 'brand_ownership', v_ep::text, 50, 'fixture') returning id into v_qe;
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('company_ownership', 'company_ownership', v_cep::text, 50, 'fixture') returning id into v_qce;
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('brand', 'brands', v_bo::text, 50, 'fixture: no owner findable?') returning id into v_qx;

  -- A fingerprint of every fixture row's decision state, to show refused calls change nothing.
  v_snapshot := (
    select string_agg(x, ',' order by x) from (
      select id::text || review_status || coalesce(reviewed_by::text, '-') from public.companies where id in (v_ca, v_cb, v_cp, v_cr)
      union all select id::text || review_status from public.brands where id in (v_bp, v_bn, v_br, v_be, v_bc, v_bo)
      union all select id::text || review_status from public.products where id = v_pp
      union all select id::text || review_status from public.brand_ownership where brand_id in (v_bn, v_be, v_bc, v_bo)
      union all select id::text || review_status from public.company_ownership where id = v_cep or child_company_id = v_cp
      union all select id::text || status from public.match_candidates where id in (v_mc1, v_mc2, v_mc3)
      union all select id::text || status from public.review_queue where id in (v_qc, v_qb, v_qp, v_qn, v_qm1, v_qm3, v_qe, v_qce, v_qx)
    ) s (x));
  select count(*) into v_audit_before from public.audit_log;

  -- anon: every RPC is refused ----------------------------------------------
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  foreach v_call in array v_calls loop
    begin
      execute v_call;
      state := 'none';
    exception when others then state := sqlstate; end;
    res := res || format('anon refused: %s|%s|%s', split_part(split_part(v_call, '(', 1), '.', 2), state = '42501', state);
  end loop;
  reset role;

  -- a signed-in user: every RPC and every direct write is refused --------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  foreach v_call in array v_calls loop
    begin
      execute v_call;
      state := 'none';
    exception when others then state := sqlstate; end;
    res := res || format('user refused: %s|%s|%s', split_part(split_part(v_call, '(', 1), '.', 2), state = '42501', state);
  end loop;
  reset role;

  v_after := (
    select string_agg(x, ',' order by x) from (
      select id::text || review_status || coalesce(reviewed_by::text, '-') from public.companies where id in (v_ca, v_cb, v_cp, v_cr)
      union all select id::text || review_status from public.brands where id in (v_bp, v_bn, v_br, v_be, v_bc, v_bo)
      union all select id::text || review_status from public.products where id = v_pp
      union all select id::text || review_status from public.brand_ownership where brand_id in (v_bn, v_be, v_bc, v_bo)
      union all select id::text || review_status from public.company_ownership where id = v_cep or child_company_id = v_cp
      union all select id::text || status from public.match_candidates where id in (v_mc1, v_mc2, v_mc3)
      union all select id::text || status from public.review_queue where id in (v_qc, v_qb, v_qp, v_qn, v_qm1, v_qm3, v_qe, v_qce, v_qx)
    ) s (x));
  select count(*) into n from public.audit_log;
  res := res || format('refused calls changed nothing and wrote no audit row|%s|%s audit rows added',
    v_after = v_snapshot and n = v_audit_before, n - v_audit_before);

  -- admin -------------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- Direct writes are gone, even for an admin.
  begin
    update public.companies set name = 'Changed' where id = v_ca;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot update companies directly|%s|%s', state = '42501', state);
  begin
    insert into public.brand_ownership (brand_id, company_id, relation, source_id, fetched_at, method, method_version)
    values (v_bo, v_cb, 'owner', v_src, now(), 'manual', 'x');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot insert brand_ownership directly|%s|%s', state = '42501', state);
  begin
    update public.review_queue set status = 'dismissed', resolved_at = now() where id = v_qx;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot update review_queue directly|%s|%s', state = '42501', state);
  begin
    update public.match_candidates set status = 'rejected', decided_at = now(), decision_method = 'admin' where id = v_mc2;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot update match_candidates directly|%s|%s', state = '42501', state);
  select count(*) into n from public.review_queue where id = v_qx;
  res := res || format('admin still reads review_queue|%s|%s rows', n = 1, n);

  -- 1. Approve a pending company.
  r := public.admin_review_entity('companies', v_cp, 'approve', 'Checked the source.');
  select count(*) into n from public.companies
   where id = v_cp and review_status = 'approved' and reviewed_by = v_admin and decision_method = 'admin' and reviewed_at is not null;
  res := res || format('approve company: row approved by the admin|%s|%s', (r ->> 'changed')::boolean and n = 1, r);
  select count(*) into n from public.review_queue where id = v_qc and status = 'done' and resolved_by = v_admin;
  res := res || format('approve company: queue row done by the admin|%s|%s rows', n = 1, n);
  select count(*) into n from public.audit_log
   where table_name = 'companies' and row_id = v_cp::text and actor_id = v_admin and action = 'review'
     and changes -> 'review_status' = '["pending", "approved"]' and note = 'Checked the source.';
  res := res || format('approve company: one audit row with actor and change|%s|%s rows', n = 1, n);
  r := public.admin_review_entity('companies', v_cp, 'approve', 'Checked the source.');
  select count(*) into n from public.audit_log where table_name = 'companies' and row_id = v_cp::text;
  res := res || format('approve company again: no change, no audit row|%s|%s, %s audit rows',
    not (r ->> 'changed')::boolean and n = 1, r ->> 'changed', n);

  -- 2. Reject a pending brand; it then stays rejected.
  r := public.admin_review_entity('brands', v_bp, 'reject', 'Not a grocery brand.');
  select count(*) into n from public.brands where id = v_bp and review_status = 'rejected' and reviewed_by = v_admin;
  select count(*) into m from public.review_queue where id = v_qb and status = 'done';
  res := res || format('reject brand: rejected and queue row done|%s|%s / %s', n = 1 and m = 1, n, m);
  r := public.admin_review_entity('brands', v_bp, 'reject');
  select count(*) into n from public.audit_log where table_name = 'brands' and row_id = v_bp::text and actor_id = v_admin;
  res := res || format('reject brand again: no change, one audit row in all|%s|%s, %s audit rows',
    not (r ->> 'changed')::boolean and n = 1, r ->> 'changed', n);
  begin
    perform public.admin_review_entity('brands', v_bp, 'approve');
    state := 'none';
  exception when others then state := sqlstate; end;
  select count(*) into n from public.brands where id = v_bp and review_status = 'rejected';
  res := res || format('approving a rejected brand is refused|%s|%s, still rejected: %s', state = '55000' and n = 1, state, n);
  begin
    perform public.admin_review_entity('companies', v_cr, 'approve');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('approving a review-rejected company is refused|%s|%s', state = '55000', state);
  begin
    perform public.admin_review_entity('stores', v_cr, 'approve');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an unknown table is refused|%s|%s', state = '22023', state);

  -- 3. Approve a pending product.
  r := public.admin_review_entity('products', v_pp, 'approve');
  select count(*) into n from public.products where id = v_pp and review_status = 'approved' and reviewed_by = v_admin;
  select count(*) into m from public.review_queue where id = v_qp and status = 'done' and resolved_by = v_admin;
  res := res || format('approve product: approved and queue row done|%s|%s / %s', n = 1 and m = 1, n, m);
  select count(*) into n from public.audit_log where table_name = 'products' and row_id = v_pp::text and actor_id = v_admin;
  res := res || format('approve product: one audit row|%s|%s', n = 1, n);

  -- 4. Accept a brand_company candidate.
  r := public.admin_accept_brand_candidate(v_mc1, 'Owner confirmed on their site.');
  v_edge := (r ->> 'edge_id')::uuid;
  select count(*) into n from public.brand_ownership
   where id = v_edge and brand_id = v_bn and company_id = v_ca and relation = 'owner'
     and review_status = 'approved' and reviewed_by = v_admin and decision_method = 'admin'
     and source_id = v_derived and method = 'derived' and method_version = 'brand-company@test'
     and match_candidate_id = v_mc1 and confidence = 0.64;
  res := res || format('accept candidate: approved derived owner edge with its evidence|%s|%s', n = 1, r);
  select count(*) into n from public.match_candidates where id = v_mc1 and status = 'accepted' and decided_by = v_admin and decision_method = 'admin';
  select count(*) into m from public.match_candidates where id = v_mc2 and status = 'superseded' and decided_by = v_admin;
  res := res || format('accept candidate: accepted, the other superseded|%s|%s / %s', n = 1 and m = 1, n, m);
  select count(*) into n from public.review_queue where id in (v_qm1, v_qn) and status = 'done' and resolved_by = v_admin;
  res := res || format('accept candidate: candidate and "no owner" queue rows done|%s|%s of 2', n = 2, n);
  select count(*) into n from public.audit_log where table_name = 'brand_ownership' and row_id = v_edge::text and actor_id = v_admin and action = 'insert';
  res := res || format('accept candidate: one audit row|%s|%s', n = 1, n);
  r := public.admin_accept_brand_candidate(v_mc1);
  select count(*) into n from public.audit_log where table_name = 'brand_ownership' and row_id = v_edge::text;
  select count(*) into m from public.brand_ownership where brand_id = v_bn;
  res := res || format('accept candidate again: no change|%s|%s, %s audit, %s edges',
    not (r ->> 'changed')::boolean and n = 1 and m = 1, r ->> 'changed', n, m);
  begin
    perform public.admin_accept_brand_candidate(v_mc2);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('accepting a superseded candidate is refused|%s|%s', state = '55000', state);

  -- 5. Reject a queued candidate: the ownerless brand goes back in the queue.
  r := public.admin_reject_candidate(v_mc3, 'Different company.');
  select count(*) into n from public.match_candidates where id = v_mc3 and status = 'rejected' and decided_by = v_admin;
  select count(*) into m from public.review_queue where id = v_qm3 and status = 'done' and resolved_by = v_admin;
  res := res || format('reject candidate: rejected and queue row done|%s|%s / %s', n = 1 and m = 1, n, m);
  select count(*) into n from public.review_queue
   where item_table = 'brands' and item_id = v_br::text and status = 'open' and item_type = 'brand' and priority = 55;
  res := res || format('reject candidate: the ownerless brand is queued again|%s|%s rows', n = 1, n);
  r2 := public.admin_reject_candidate(v_mc3, 'Different company.');
  select count(*) into n from public.audit_log where table_name = 'match_candidates' and row_id = v_mc3::text;
  select count(*) into m from public.review_queue where item_table = 'brands' and item_id = v_br::text;
  res := res || format('reject candidate again: no change|%s|%s, %s audit, %s queue rows',
    not (r2 ->> 'changed')::boolean and n = 1 and m = 1, r2 ->> 'changed', n, m);

  -- 6. Approve a pending owner edge; a second owner for one brand is refused.
  r := public.admin_review_edge('brand_ownership', v_ep, 'approve');
  select count(*) into n from public.brand_ownership where id = v_ep and review_status = 'approved' and reviewed_by = v_admin;
  select count(*) into m from public.review_queue where id = v_qe and status = 'done';
  res := res || format('approve edge: approved and queue row done|%s|%s / %s', n = 1 and m = 1, n, m);
  select count(*) into n from public.audit_log where table_name = 'brand_ownership' and row_id = v_ep::text and actor_id = v_admin;
  res := res || format('approve edge: one audit row|%s|%s', n = 1, n);
  r := public.admin_review_edge('brand_ownership', v_ep, 'approve');
  res := res || format('approve edge again: no change|%s|%s', not (r ->> 'changed')::boolean, r ->> 'changed');
  begin
    perform public.admin_review_edge('brand_ownership', v_ec2, 'approve');
    state := 'none';
  exception when others then state := sqlstate; end;
  select count(*) into n from public.brand_ownership where id = v_ec2 and review_status = 'pending';
  res := res || format('approving a second current owner is refused|%s|%s, still pending: %s', state = '23505' and n = 1, state, n);
  begin
    perform public.admin_review_edge('brand_ownership', v_ec, 'reject');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('rejecting an approved edge is refused (close it)|%s|%s', state = '55000', state);

  -- 7. Close the current edge (wrong): rejected, never deleted; then it's frozen.
  r := public.admin_close_edge('brand_ownership', v_ec, 'Sold in 2019, wrong owner.');
  select count(*) into n from public.brand_ownership where id = v_ec and review_status = 'rejected' and reviewed_by = v_admin;
  res := res || format('close edge: rejected, row kept|%s|%s', n = 1, r);
  select count(*) into n from public.audit_log where table_name = 'brand_ownership' and row_id = v_ec::text and actor_id = v_admin;
  res := res || format('close edge: one audit row|%s|%s', n = 1, n);
  r := public.admin_close_edge('brand_ownership', v_ec);
  select count(*) into n from public.audit_log where table_name = 'brand_ownership' and row_id = v_ec::text;
  res := res || format('close edge again: no change|%s|%s, %s audit', not (r ->> 'changed')::boolean and n = 1, r ->> 'changed', n);
  begin
    perform public.admin_review_edge('brand_ownership', v_ec, 'approve');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('approving a rejected edge is refused|%s|%s', state = '55000', state);
  -- With the wrong owner closed, the other pending edge can be approved.
  r := public.admin_review_edge('brand_ownership', v_ec2, 'approve');
  res := res || format('after closing, the pending owner edge is approved|%s|%s', (r ->> 'changed')::boolean, r ->> 'changed');
  -- Ending an approved edge on a date (P5B.18): admin_end_edge, with a citation; it stays approved.
  begin
    perform public.admin_close_edge('brand_ownership', v_ec2, 'Brand sold.', date '2026-01-31');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('close edge with a date is refused (end it with a citation)|%s|%s', state = '22023', state);
  begin
    perform public.admin_end_edge('brand_ownership', v_ec2, date '2026-01-31', null, 'Brand sold.');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('end edge without a citation is refused|%s|%s', state = '22023', state);
  begin
    perform public.admin_end_edge('brand_ownership', v_ec2, current_date + 30, 'https://example.com/sale', 'Brand sold.');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('end edge in the future is refused|%s|%s', state = '22023', state);
  select count(*) into n from public.brand_ownership where id = v_ec2 and review_status = 'approved' and valid_to is null;
  res := res || format('refused ends change nothing|%s|%s', n = 1, n);
  r := public.admin_end_edge('brand_ownership', v_ec2, date '2026-01-31', 'https://example.com/sale', 'Brand sold.');
  select count(*) into n from public.brand_ownership where id = v_ec2 and review_status = 'approved' and valid_to = date '2026-01-31';
  res := res || format('end edge: approved with valid_to|%s|%s', n = 1, r);
  select count(*) into n from public.audit_log where table_name = 'brand_ownership' and row_id = v_ec2::text
     and actor_id = v_admin and changes ? 'valid_to' and changes ->> 'citation_url' = 'https://example.com/sale';
  res := res || format('end edge: one audit row with the citation|%s|%s', n = 1, n);
  select count(*) into n from public.review_queue
   where status = 'open' and item_table = 'brands' and item_id = v_bc::text and item_type = 'brand'
     and id = (r ->> 'requeued_queue_id')::bigint and reason like '%ended on 2026-01-31%';
  res := res || format('end edge: the brand with no owner left is queued again|%s|%s', n = 1, r ->> 'requeued_queue_id');
  r := public.admin_end_edge('brand_ownership', v_ec2, date '2026-01-31', 'https://example.com/sale', 'Brand sold.');
  select count(*) into n from public.audit_log where table_name = 'brand_ownership' and row_id = v_ec2::text and changes ? 'citation_url';
  res := res || format('end edge again: no change|%s|%s, %s audit', not (r ->> 'changed')::boolean and n = 1, r ->> 'changed', n);
  begin
    perform public.admin_end_edge('brand_ownership', v_ec2, date '2026-02-28', 'https://example.com/sale', null);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('ending an ended edge again is refused|%s|%s', state = '55000', state);

  -- 8. Add an owner by hand with a citation.
  begin
    perform public.admin_add_brand_owner(v_bo, v_ca, null);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('add owner without a citation is refused|%s|%s', state = '22023', state);
  r := public.admin_add_brand_owner(v_bo, v_ca, 'https://example.com/annual-report', 'owner', null, 'Annual report p. 4.');
  v_edge := (r ->> 'edge_id')::uuid;
  select count(*) into n from public.brand_ownership
   where id = v_edge and brand_id = v_bo and company_id = v_ca and review_status = 'approved' and reviewed_by = v_admin
     and source_id = v_manual and method = 'manual' and source_url = 'https://example.com/annual-report';
  res := res || format('add owner: approved manual edge with the citation|%s|%s', n = 1, r);
  select count(*) into n from public.review_queue where id = v_qx and status = 'done';
  res := res || format('add owner: the brand''s "no owner" row done|%s|%s', n = 1, n);
  select count(*) into n from public.audit_log where table_name = 'brand_ownership' and row_id = v_edge::text and actor_id = v_admin
     and changes ->> 'source_url' = 'https://example.com/annual-report';
  res := res || format('add owner: one audit row with the citation|%s|%s', n = 1, n);
  r := public.admin_add_brand_owner(v_bo, v_ca, 'https://example.com/annual-report');
  select count(*) into n from public.brand_ownership where brand_id = v_bo;
  select count(*) into m from public.audit_log where table_name = 'brand_ownership' and row_id = v_edge::text;
  res := res || format('add owner again: no change|%s|%s, %s edges, %s audit',
    not (r ->> 'changed')::boolean and n = 1 and m = 1, r ->> 'changed', n, m);
  begin
    perform public.admin_add_brand_owner(v_bo, v_cb, 'https://example.com/other');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('adding a second current owner is refused|%s|%s', state = '23505', state);

  -- 9. Parent edges: approve a pending one, add one by hand, refuse a cycle.
  r := public.admin_review_edge('company_ownership', v_cep, 'approve');
  select count(*) into n from public.company_ownership where id = v_cep and review_status = 'approved' and reviewed_by = v_admin;
  select count(*) into m from public.review_queue where id = v_qce and status = 'done';
  res := res || format('approve parent edge: approved and queue row done|%s|%s / %s', n = 1 and m = 1, n, m);
  r := public.admin_add_company_parent(v_cp, v_ca, 'https://example.com/filing');
  v_edge := (r ->> 'edge_id')::uuid;
  select count(*) into n from public.company_ownership
   where id = v_edge and parent_company_id = v_ca and child_company_id = v_cp and relation = 'subsidiary'
     and review_status = 'approved' and source_id = v_manual and source_url = 'https://example.com/filing';
  select count(*) into m from public.audit_log where table_name = 'company_ownership' and row_id = v_edge::text and actor_id = v_admin;
  res := res || format('add parent: approved manual edge and one audit row|%s|%s / %s', n = 1 and m = 1, n, m);
  r := public.admin_add_company_parent(v_cp, v_ca, 'https://example.com/filing');
  res := res || format('add parent again: no change|%s|%s', not (r ->> 'changed')::boolean, r ->> 'changed');
  begin
    perform public.admin_add_company_parent(v_ca, v_cp, 'https://example.com/filing', 'minority_stake');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a cycle is refused|%s|%s', state = '23514', state);

  -- 9b. P5B.1: an edge whose brand or company is merged or rejected can't be approved (rejecting it is fine).
  begin
    perform public.admin_review_edge('brand_ownership', v_em, 'approve');
    state := 'none';
  exception when others then state := sqlstate; end;
  select count(*) into n from public.brand_ownership where id = v_em and review_status = 'pending';
  res := res || format('approving an edge on a merged brand is refused|%s|%s, still pending: %s', state = '55000' and n = 1, state, n);
  begin
    perform public.admin_review_edge('brand_ownership', v_er, 'approve');
    state := 'none';
  exception when others then state := sqlstate; end;
  select count(*) into n from public.brand_ownership where id = v_er and review_status = 'pending';
  res := res || format('approving an owner edge to a rejected company is refused|%s|%s, still pending: %s', state = '55000' and n = 1, state, n);
  begin
    perform public.admin_review_edge('company_ownership', v_cer, 'approve');
    state := 'none';
  exception when others then state := sqlstate; end;
  select count(*) into n from public.company_ownership where id = v_cer and review_status = 'pending';
  res := res || format('approving a parent edge to a rejected company is refused|%s|%s, still pending: %s', state = '55000' and n = 1, state, n);
  r := public.admin_review_edge('brand_ownership', v_em, 'reject');
  res := res || format('rejecting the edge on a merged brand still works|%s|%s', r ->> 'review_status' = 'rejected', r ->> 'review_status');

  -- 10. Resolve a queue row with a note.
  -- The row step 5 re-queued for the ownerless brand: dismissed as "no owner findable".
  select id into v_qx from public.review_queue where item_table = 'brands' and item_id = v_br::text and status = 'open';
  begin
    perform public.admin_resolve_queue_row(v_qx, 'dismissed', '  ');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('dismiss without a note is refused|%s|%s', state = '22023', state);
  r := public.admin_resolve_queue_row(v_qx, 'dismissed', 'No owner findable: store brand of a defunct chain.');
  select count(*) into n from public.review_queue where id = v_qx and status = 'dismissed' and resolved_by = v_admin;
  select count(*) into m from public.audit_log where table_name = 'review_queue' and row_id = v_qx::text and actor_id = v_admin
     and note like 'No owner findable%';
  res := res || format('dismiss queue row: dismissed with one audit row|%s|%s / %s', n = 1 and m = 1, n, m);
  r := public.admin_resolve_queue_row(v_qx, 'dismissed', 'No owner findable: store brand of a defunct chain.');
  select count(*) into m from public.audit_log where table_name = 'review_queue' and row_id = v_qx::text;
  res := res || format('dismiss again: no change|%s|%s, %s audit', not (r ->> 'changed')::boolean and m = 1, r ->> 'changed', m);
  begin
    perform public.admin_resolve_queue_row(v_qx, 'done', 'Changed my mind.');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('re-resolving a dismissed row is refused|%s|%s', state = '55000', state);

  -- 11. Read RPCs.
  r := public.admin_brand_review(v_bn);
  res := res || format('brand review: brand, 1 product, 1 owner edge, 2 candidates, 0 open queue rows|%s|%s / %s / %s / %s',
    r -> 'brand' ->> 'slug' = 'rls-ar-brand-n' and (r ->> 'product_count')::int = 1
      and jsonb_array_length(r -> 'owner_edges') = 1 and jsonb_array_length(r -> 'candidates') = 2
      and jsonb_array_length(r -> 'queue') = 0
      and r -> 'owner_edges' -> 0 -> 'company' ->> 'slug' = 'rls-ar-co-a'
      and r -> 'owner_edges' -> 0 ->> 'source_key' = 'sarvis-derived',
    r ->> 'product_count', jsonb_array_length(r -> 'owner_edges'), jsonb_array_length(r -> 'candidates'),
    jsonb_array_length(r -> 'queue'));
  r := public.admin_brand_review(v_br);
  res := res || format('brand review: a rejected candidate, no open queue row after the dismissal|%s|%s candidates, %s queue',
    jsonb_array_length(r -> 'candidates') = 1 and r -> 'candidates' -> 0 ->> 'status' = 'rejected'
      and jsonb_array_length(r -> 'queue') = 0,
    jsonb_array_length(r -> 'candidates'), jsonb_array_length(r -> 'queue'));
  -- P5B.18: a brand's certification queue row shows on its review.
  reset role;
  insert into public.certifications (id, brand_id, scheme, review_status, source_id, fetched_at, method, method_version)
  values ('00000000-0000-4000-8000-0000005a0f01', v_br, 'fairtrade', 'pending', v_src, now(), 'legacy-import', 'fixture@test');
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('legacy_fact', 'certifications', '00000000-0000-4000-8000-0000005a0f01', 50, 'ar: brand cert');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  r := public.admin_brand_review(v_br);
  res := res || format('brand review: the brand''s certification queue row is listed|%s|%s queue',
    jsonb_array_length(r -> 'queue') = 1 and r -> 'queue' -> 0 ->> 'item_table' = 'certifications',
    jsonb_array_length(r -> 'queue'));
  r := public.admin_company_review(v_ca);
  res := res || format('company review: brands owned, child edges, the parent edge''s child|%s|brand_count %s, brand_edges %s, child_edges %s',
    (r ->> 'brand_count')::int = 3 and jsonb_array_length(r -> 'brand_edges') = 4
      and jsonb_array_length(r -> 'child_edges') = 2 and r -> 'company' ->> 'source_key' = 'fixture',
    r ->> 'brand_count', jsonb_array_length(r -> 'brand_edges'), jsonb_array_length(r -> 'child_edges'));
  r := public.admin_company_review(v_cp);
  res := res || format('company review: the hand-added parent with the chain to the top|%s|%s parents, top %s',
    jsonb_array_length(r -> 'parent_edges') = 1 and r -> 'ultimate_parent' ->> 'ultimate_parent_slug' = 'rls-ar-co-a',
    jsonb_array_length(r -> 'parent_edges'), r -> 'ultimate_parent' ->> 'ultimate_parent_slug');
  begin
    perform public.admin_brand_review('00000000-0000-4000-8000-0000005affff');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('brand review of a missing brand: P0002|%s|%s', state = 'P0002', state);

  -- Every audit row this file wrote names the admin.
  select count(*), count(*) filter (where actor_id = v_admin) into n, m from public.audit_log where at = now();
  res := res || format('every audit row written here has the admin as actor|%s|%s of %s', n = m and n > 0, m, n);

  reset role;

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
