-- P5.6 checks for admin_review_legacy_fact, admin_dismiss_legacy_scores and admin_company_facts.
-- Run the whole file with the supabase-dev MCP `execute_sql`. One transaction, rolled back; the
-- fixtures are under the `fixture` source. The last select lists every check; each must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000c001';
  v_user constant uuid := '00000000-0000-4000-8000-00000000c002';
  v_co constant uuid := '00000000-0000-4000-8000-0000005c0c01';
  v_co2 constant uuid := '00000000-0000-4000-8000-0000005c0c02';
  v_sc1 constant uuid := '00000000-0000-4000-8000-0000005c0a01';
  v_sc2 constant uuid := '00000000-0000-4000-8000-0000005c0a02';
  v_sc3 constant uuid := '00000000-0000-4000-8000-0000005c0a03';
  v_ce1 constant uuid := '00000000-0000-4000-8000-0000005c0b01';
  v_ce2 constant uuid := '00000000-0000-4000-8000-0000005c0b02';
  v_ev1 constant uuid := '00000000-0000-4000-8000-0000005c0e01';
  v_ev2 constant uuid := '00000000-0000-4000-8000-0000005c0e02';
  v_doc constant uuid := '00000000-0000-4000-8000-0000005c0d01';
  v_src uuid;
  r jsonb;
  r2 jsonb;
  n bigint;
  state text;
  res text[] := '{}';
  v_real_pending bigint;
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'lf-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'lf-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.companies (id, slug, name, source_id, fetched_at, method, method_version, review_status, reviewed_at, decision_method, reviewed_by)
  values (v_co, 'lf-co', 'LF Co', v_src, now(), 'api', 'fixture@test', 'approved', now(), 'admin', v_admin),
         (v_co2, 'lf-co2', 'LF Co 2', v_src, now(), 'api', 'fixture@test', 'approved', now(), 'admin', v_admin);
  insert into public.documents (id, url, url_normalized, kind, source_id, fetched_at, method, method_version)
  values (v_doc, 'https://example.test/lf', 'https://example.test/lf', 'certification_page', v_src, now(), 'manual', 'fixture@test');
  insert into public.company_scores (id, company_id, category, rating, source_id, fetched_at, method, method_version)
  values (v_sc1, v_co, 'environment', 'Good', v_src, now(), 'legacy-import', 'fixture@test'),
         (v_sc2, v_co, 'overall', 'Mixed', v_src, now(), 'legacy-import', 'fixture@test'),
         (v_sc3, v_co2, 'labour', 'Poor', v_src, now(), 'legacy-import', 'fixture@test');
  insert into public.certifications (id, company_id, scheme, source_id, fetched_at, method, method_version, document_id)
  values (v_ce1, v_co, 'b_corp', v_src, now(), 'legacy-import', 'fixture@test', null);
  insert into public.certifications (id, company_id, scheme, source_id, fetched_at, method, method_version, document_id)
  values (v_ce2, v_co, 'fairtrade', v_src, now(), 'legacy-import', 'fixture@test', v_doc);
  insert into public.company_events (id, company_id, kind, title, source_id, fetched_at, method, method_version)
  values (v_ev1, v_co, 'boycott', 'LF event one', v_src, now(), 'legacy-import', 'fixture@test'),
         (v_ev2, v_co, 'award', 'LF event two', v_src, now(), 'legacy-import', 'fixture@test');
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('legacy_fact', 'company_scores', v_sc1::text, 50, 'lf: score 1'),
         ('legacy_fact', 'company_scores', v_sc2::text, 50, 'lf: score 2'),
         ('legacy_fact', 'company_scores', v_sc3::text, 50, 'lf: score 3'),
         ('legacy_fact', 'certifications', v_ce1::text, 50, 'lf: cert 1'),
         ('legacy_fact', 'certifications', v_ce2::text, 50, 'lf: cert 2'),
         ('legacy_fact', 'company_events', v_ev1::text, 50, 'lf: event 1'),
         ('legacy_fact', 'company_events', v_ev2::text, 50, 'lf: event 2');

  -- Refused callers ------------------------------------------------------------
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin perform public.admin_review_legacy_fact('company_events', v_ev1, 'dismiss', 'x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('anon can''t decide a fact|%s|%s', state = '42501', state);
  begin perform public.admin_company_facts(v_co); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('anon can''t read the facts|%s|%s', state = '42501', state);
  begin perform public.admin_dismiss_legacy_scores(null, 'x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('anon can''t bulk dismiss|%s|%s', state = '42501', state);
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  begin perform public.admin_review_legacy_fact('company_events', v_ev1, 'dismiss', 'x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t decide a fact|%s|%s', state = '42501', state);
  begin perform public.admin_dismiss_legacy_scores(v_co, 'x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t bulk dismiss|%s|%s', state = '42501', state);
  reset role;

  -- The admin -------------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  r := public.admin_company_facts(v_co);
  res := res || format('facts: 2 scores, 2 certifications, 2 events, each with its queue row|%s|%s/%s/%s',
    jsonb_array_length(r -> 'scores') = 2 and jsonb_array_length(r -> 'certifications') = 2 and jsonb_array_length(r -> 'events') = 2
      and (select bool_and((x ->> 'queue_id') is not null) from jsonb_array_elements(r -> 'scores') x),
    jsonb_array_length(r -> 'scores'), jsonb_array_length(r -> 'certifications'), jsonb_array_length(r -> 'events'));

  begin perform public.admin_review_legacy_fact('company_events', v_ev1, 'dismiss', '  '); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a note is required|%s|%s', state = '22023', state);
  begin perform public.admin_review_legacy_fact('products', v_ev1, 'dismiss', 'x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('other tables are refused|%s|%s', state = '22023', state);
  begin perform public.admin_review_legacy_fact('company_scores', v_sc1, 'approve', 'x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a legacy score can''t be approved|%s|%s', state = '55000', state);
  begin perform public.admin_review_legacy_fact('certifications', v_ce1, 'approve', 'x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a certification with no document can''t be approved|%s|%s', state = '55000', state);
  begin perform public.admin_review_legacy_fact('company_events', '00000000-0000-4000-8000-0000005c0eff', 'dismiss', 'x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an unknown row is refused|%s|%s', state = 'P0002', state);

  -- Dismiss an event.
  r := public.admin_review_legacy_fact('company_events', v_ev1, 'dismiss', 'not a real boycott');
  res := res || format('dismissing an event rejects it, records the admin and resolves its row|%s|%s',
    (r ->> 'changed')::boolean and r ->> 'review_status' = 'rejected' and jsonb_array_length(r -> 'resolved_queue_ids') = 1
      and (select review_status = 'rejected' and reviewed_by = v_admin and decision_method = 'admin' from public.company_events where id = v_ev1)
      and (select status = 'dismissed' and resolved_by = v_admin from public.review_queue where item_id = v_ev1::text and item_table = 'company_events'),
    r);
  select count(*) into n from public.audit_log where table_name = 'company_events' and row_id = v_ev1::text and actor_id = v_admin and note = 'not a real boycott';
  res := res || format('and writes one audit row|%s|%s', n = 1, n);
  r2 := public.admin_review_legacy_fact('company_events', v_ev1, 'dismiss', 'again');
  res := res || format('a repeat changes nothing|%s|%s', not (r2 ->> 'changed')::boolean, r2);
  begin perform public.admin_review_legacy_fact('company_events', v_ev1, 'approve', 'changed my mind'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a dismissed row can''t be approved|%s|%s', state = '55000', state);

  -- Approve an event and a cited certification.
  r := public.admin_review_legacy_fact('company_events', v_ev2, 'approve', 'checked, real');
  res := res || format('approving an event approves it and marks its row done|%s|%s',
    (select review_status = 'approved' from public.company_events where id = v_ev2)
      and (select status = 'done' from public.review_queue where item_id = v_ev2::text and item_table = 'company_events'), r);
  r := public.admin_review_legacy_fact('certifications', v_ce2, 'approve', 'cited');
  res := res || format('a cited certification can be approved|%s|%s',
    (select review_status = 'approved' from public.certifications where id = v_ce2), r);
  r := public.admin_review_legacy_fact('certifications', v_ce1, 'dismiss', 'no evidence');
  res := res || format('an uncited certification is dismissed|%s|%s',
    (select review_status = 'rejected' from public.certifications where id = v_ce1), r);

  -- Bulk dismiss, one company.
  r := public.admin_dismiss_legacy_scores(v_co, 'Re-scored in Phase 7');
  res := res || format('bulk dismiss of one company takes its 2 scores and leaves the other company''s|%s|%s',
    (r ->> 'dismissed')::int = 2
      and (select count(*) from public.company_scores where company_id = v_co and review_status = 'rejected') = 2
      and (select review_status = 'pending' from public.company_scores where id = v_sc3), r);
  select count(*) into n from public.audit_log where table_name = 'company_scores' and row_id in (v_sc1::text, v_sc2::text) and actor_id = v_admin;
  res := res || format('bulk dismiss writes one audit row per score|%s|%s', n = 2, n);
  r := public.admin_dismiss_legacy_scores(v_co, 'Re-scored in Phase 7');
  res := res || format('a repeat bulk dismiss changes nothing|%s|%s', not (r ->> 'changed')::boolean, r);
  select count(*) into v_real_pending from public.company_scores where method = 'legacy-import' and review_status = 'pending' and company_id <> v_co2;
  r := public.admin_dismiss_legacy_scores(null, 'Re-scored in Phase 7');
  res := res || format('bulk dismiss of all takes every pending legacy score, fixtures included|%s|dismissed %s, expected %s',
    (r ->> 'dismissed')::bigint = v_real_pending + 1
      and not exists (select 1 from public.company_scores where method = 'legacy-import' and review_status = 'pending'), r ->> 'dismissed', v_real_pending + 1);
  begin perform public.admin_dismiss_legacy_scores(null, ''); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('bulk dismiss needs a note|%s|%s', state = '22023', state);
  reset role;

  -- What anon sees ----------------------------------------------------------------
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from public.certifications where id in (v_ce1, v_ce2);
  res := res || format('anon sees the approved certification and not the dismissed one|%s|%s rows', n = 1, n);
  select count(*) into n from public.company_events where id in (v_ev1, v_ev2);
  res := res || format('anon sees the approved event and not the dismissed one|%s|%s rows', n = 1, n);
  select count(*) into n from public.company_scores where company_id in (v_co, v_co2);
  res := res || format('anon sees none of the dismissed scores|%s|%s rows', n = 0, n);
  reset role;

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
