-- P7.10 Score review: the decision RPCs (D-178).
-- One transaction, rolled back. Every row of the last select must be ok. Run with `npm run test:sql`.
-- Every row decided here is a fixture under the `fixture` source (slugs `zsr-`).
--
-- Companies and events (E = score_events; categories with their citation counts):
--   main:   E0 pending, 3 days old (superseded when E1 is approved)
--           E1 2 days old: environment Good, labour Mixed, human_rights Poor, an overall the job got wrong
--           E2 1 day old: environment Good (3), labour Good, animal_welfare Mixed, politics_tax Poor, overall
--           E8 inserted after E2 is published, backdated 10 days: refused (a newer event is published)
--   rej:    E3 one category, rejected
--   short:  E4 environment with 1 citation: approval refused
--   two:    E6 older, E7 newer; approving E7 supersedes E6

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

-- A row of an event, with one citation per document.
create function pg_temp.mk_row(p_event uuid, p_category text, p_rating text, p_conf numeric, p_docs uuid[],
                               p_score smallint default null, p_grade text default null)
returns uuid language plpgsql as $$
declare
  v_id uuid;
  v_e public.score_events;
begin
  select * into v_e from public.score_events where id = p_event;
  insert into public.company_scores
    (company_id, rubric_id, category, rating, score, grade, rationale, confidence, model, event_id,
     source_id, fetched_at, method, method_version)
  values (v_e.company_id, v_e.rubric_id, p_category, p_rating, p_score, p_grade, 'Rationale ' || p_category,
          p_conf, 'test/model', p_event, (select id from public.sources where key = 'fixture'), v_e.created_at,
          'ai', 'score-category-v1')
  returning id into v_id;
  insert into public.score_citations (score_id, document_id, quote, stance, added_by_method)
  select v_id, d, 'Quote ' || ord, 'supports_good', 'ai' from unnest(p_docs) with ordinality as u(d, ord);
  return v_id;
end;
$$;

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000a7a1';
  v_user constant uuid := '00000000-0000-4000-8000-00000000a7a2';
  v_rub constant uuid := '00000000-0000-4000-8000-000000710001';
  v_main constant uuid := '00000000-0000-4000-8000-000000710011';
  v_rej constant uuid := '00000000-0000-4000-8000-000000710012';
  v_short constant uuid := '00000000-0000-4000-8000-000000710013';
  v_two constant uuid := '00000000-0000-4000-8000-000000710014';
  v_d1 constant uuid := '00000000-0000-4000-8000-000000710021';
  v_d2 constant uuid := '00000000-0000-4000-8000-000000710022';
  v_d3 constant uuid := '00000000-0000-4000-8000-000000710023';
  v_e0 constant uuid := '00000000-0000-4000-8000-000000710030';
  v_e1 constant uuid := '00000000-0000-4000-8000-000000710031';
  v_e2 constant uuid := '00000000-0000-4000-8000-000000710032';
  v_e3 constant uuid := '00000000-0000-4000-8000-000000710033';
  v_e4 constant uuid := '00000000-0000-4000-8000-000000710034';
  v_e6 constant uuid := '00000000-0000-4000-8000-000000710036';
  v_e7 constant uuid := '00000000-0000-4000-8000-000000710037';
  v_e8 constant uuid := '00000000-0000-4000-8000-000000710038';
  v_src uuid;
  v_call1 bigint;
  v_call2 bigint;
  -- rows
  v_e0_env uuid;
  v_e1_env uuid;
  v_e1_lab uuid;
  v_e1_hr uuid;
  v_e1_all uuid;
  v_e2_env uuid;
  v_e2_lab uuid;
  v_e2_aw uuid;
  v_e2_pt uuid;
  v_e2_all uuid;
  v_e6_env uuid;
  v_e7_env uuid;
  v_cit_d3 bigint;
  v_cit_e1 bigint;
  v_lab_manual uuid;
  -- work
  res text[] := '{}';
  r jsonb;
  r2 jsonb;
  state text;
  n integer;
  m integer;
  v_audit_before integer;
  v_snapshot text;
  v_after text;
  v_call text;
  v_calls text[];
  v_cases jsonb;
  v_case jsonb;
  v_bad text[] := '{}';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'score-review-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'score-review-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.rubrics (id, version, categories, grade_thresholds, evidence_rules, published_at)
  select v_rub, 'v977', categories, grade_thresholds, 'Test.', now() from public.rubrics where version = 'v1';

  insert into public.companies (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  select id, slug, slug, 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'
  from (values (v_main, 'zsr-main'), (v_rej, 'zsr-rej'), (v_short, 'zsr-short'), (v_two, 'zsr-two')) as f(id, slug);

  insert into public.documents (id, url, url_normalized, kind, title, publisher, published_at, source_id, fetched_at, method, method_version)
  values (v_d1, 'https://example.org/zsr1', 'https://example.org/zsr1', 'report', 'Report one', 'Example Org', '2026-01-02', v_src, now(), 'manual', 'manual@test'),
         (v_d2, 'https://example.org/zsr2', 'https://example.org/zsr2', 'news', 'News two', 'Example News', '2026-03-04', v_src, now(), 'manual', 'manual@test'),
         (v_d3, 'https://example.org/zsr3', 'https://example.org/zsr3', 'news', 'News three', 'Example News', '2026-05-06', v_src, now(), 'manual', 'manual@test');

  insert into public.ai_calls (purpose, model, prompt_version, rubric_version, input_tokens, output_tokens, cost_usd, status)
  values ('score_company', 'test/model', 'score-category-v1', 'v977', 8000, 900, 0.0012, 'ok') returning id into v_call1;
  insert into public.ai_calls (purpose, model, prompt_version, rubric_version, input_tokens, output_tokens, cost_usd, status)
  values ('score_company', 'test/model', 'score-category-v1', 'v977', 7000, 800, 0.0008, 'ok') returning id into v_call2;

  insert into public.score_events (id, company_id, rubric_id, created_at)
  values (v_e0, v_main, v_rub, now() - interval '3 days'),
         (v_e1, v_main, v_rub, now() - interval '2 days'),
         (v_e2, v_main, v_rub, now() - interval '1 day'),
         (v_e3, v_rej, v_rub, now() - interval '1 day'),
         (v_e4, v_short, v_rub, now() - interval '1 day'),
         (v_e6, v_two, v_rub, now() - interval '2 days'),
         (v_e7, v_two, v_rub, now() - interval '1 day');

  v_e0_env := pg_temp.mk_row(v_e0, 'environment', 'Poor', 0.5, array[v_d1, v_d2]);
  v_e1_env := pg_temp.mk_row(v_e1, 'environment', 'Good', 0.6, array[v_d1, v_d2]);
  v_e1_lab := pg_temp.mk_row(v_e1, 'labour', 'Mixed', 0.7, array[v_d1, v_d2]);
  v_e1_hr := pg_temp.mk_row(v_e1, 'human_rights', 'Poor', 0.8, array[v_d1, v_d2]);
  v_e1_all := pg_temp.mk_row(v_e1, 'overall', null, 0.99, '{}', 99::smallint, 'A+');
  v_e2_env := pg_temp.mk_row(v_e2, 'environment', 'Good', 0.8, array[v_d1, v_d2, v_d3]);
  v_e2_lab := pg_temp.mk_row(v_e2, 'labour', 'Good', 0.6, array[v_d1, v_d2]);
  v_e2_aw := pg_temp.mk_row(v_e2, 'animal_welfare', 'Mixed', 0.5, array[v_d1, v_d2]);
  v_e2_pt := pg_temp.mk_row(v_e2, 'politics_tax', 'Poor', 0.7, array[v_d2, v_d3]);
  v_e2_all := pg_temp.mk_row(v_e2, 'overall', null, 0.5, '{}', 77::smallint, 'B');
  update public.company_scores set ai_call_id = v_call1 where id = v_e2_env;
  update public.company_scores set ai_call_id = v_call2 where id = v_e2_lab;
  perform pg_temp.mk_row(v_e3, 'environment', 'Good', 0.6, array[v_d1, v_d2]);
  perform pg_temp.mk_row(v_e4, 'environment', 'Good', 0.6, array[v_d1]);
  perform pg_temp.mk_row(v_e4, 'labour', 'Good', 0.6, array[v_d1, v_d2]);
  v_e6_env := pg_temp.mk_row(v_e6, 'environment', 'Poor', 0.6, array[v_d1, v_d2]);
  v_e7_env := pg_temp.mk_row(v_e7, 'environment', 'Good', 0.6, array[v_d1, v_d2]);
  select id into v_cit_d3 from public.score_citations where score_id = v_e2_env and document_id = v_d3;
  select id into v_cit_e1 from public.score_citations where score_id = v_e1_env and document_id = v_d1;

  insert into public.review_queue (item_type, item_table, item_id, reason)
  select 'company_score', 'score_events', e::text, 'New scores'
  from unnest(array[v_e0, v_e1, v_e2, v_e3, v_e4, v_e6, v_e7]) e;

  -- The roll-up's shared cases (packages/core/src/scoring/rollup-cases.test.ts reads this block and
  -- runs the same cases through rollUp). Ratings by category in rubric order, null = not enough evidence.
  -- rollup-cases:begin
  v_cases := $cases$[
    {"ratings": ["Good", "Good", "Good", "Good", "Good"], "confidences": [0.6, 0.6, 0.6, 0.6, 0.6], "score": 100, "grade": "A+", "confidence": 0.6},
    {"ratings": ["Good", "Good", "Good", "Good", "Poor"], "confidences": [0.6, 0.6, 0.6, 0.6, 0.6], "score": 80, "grade": "B+", "confidence": 0.6},
    {"ratings": ["Good", "Good", "Good", "Mixed", "Mixed"], "confidences": [0.6, 0.6, 0.6, 0.6, 0.6], "score": 80, "grade": "B+", "confidence": 0.6},
    {"ratings": ["Good", "Good", "Mixed", "Mixed", "Poor"], "confidences": [0.6, 0.6, 0.6, 0.6, 0.6], "score": 60, "grade": "C+", "confidence": 0.6},
    {"ratings": ["Mixed", "Mixed", "Mixed", "Mixed", "Mixed"], "confidences": [0.6, 0.6, 0.6, 0.6, 0.6], "score": 50, "grade": "C", "confidence": 0.6},
    {"ratings": ["Good", "Good", "Good", "Mixed", "Poor"], "confidences": [0.7, 0.6, 0.5, 0.4, 0.3], "score": 70, "grade": "B-", "confidence": 0.5},
    {"ratings": ["Good", "Poor", "Poor", "Poor", "Poor"], "confidences": [0.6, 0.6, 0.6, 0.6, 0.6], "score": 20, "grade": "D", "confidence": 0.6},
    {"ratings": ["Mixed", "Poor", "Poor", "Poor", "Poor"], "confidences": [0.6, 0.6, 0.6, 0.6, 0.6], "score": 10, "grade": "D-", "confidence": 0.6},
    {"ratings": ["Good", "Good", "Good", "Poor", null], "confidences": [0.6, 0.6, 0.6, 0.6, null], "score": 75, "grade": "B", "confidence": 0.48},
    {"ratings": ["Good", "Mixed", "Poor", "Poor", null], "confidences": [0.6, 0.6, 0.6, 0.6, null], "score": 38, "grade": "D+", "confidence": 0.48},
    {"ratings": ["Good", "Good", "Mixed", "Poor", null], "confidences": [0.8, 0.6, 0.5, 0.7, null], "score": 63, "grade": "C+", "confidence": 0.52},
    {"ratings": ["Mixed", "Mixed", "Poor", "Poor", null], "confidences": [0.6, 0.6, 0.6, 0.6, null], "score": 25, "grade": "D", "confidence": 0.48},
    {"ratings": ["Good", "Poor", "Poor", null, null], "confidences": [0.6, 0.6, 0.6, null, null], "score": 33, "grade": "D+", "confidence": 0.36},
    {"ratings": ["Mixed", "Poor", "Poor", null, null], "confidences": [0.6, 0.6, 0.6, null, null], "score": 17, "grade": "D-", "confidence": 0.36},
    {"ratings": ["Poor", "Poor", "Poor", null, null], "confidences": [0.6, 0.6, 0.6, null, null], "score": 0, "grade": "F", "confidence": 0.36},
    {"ratings": ["Good", "Mixed", "Poor", null, null], "confidences": [0.85, 0.4, 0.55, null, null], "score": 50, "grade": "C", "confidence": 0.36},
    {"ratings": ["Good", "Good", "Good", null, null], "confidences": [0.81, 0.82, 0.83, null, null], "score": 100, "grade": "A+", "confidence": 0.49},
    {"ratings": ["Good", "Good", null, null, null], "confidences": [0.9, 0.9, null, null, null], "score": null, "grade": null, "confidence": null},
    {"ratings": [null, null, null, null, null], "confidences": [null, null, null, null, null], "score": null, "grade": null, "confidence": null}
  ]$cases$;
  -- rollup-cases:end

  for v_case in select value from jsonb_array_elements(v_cases) loop
    r := private.score_rollup(
      array(select jsonb_array_elements_text(v_case -> 'ratings')),
      array(select (x #>> '{}')::numeric from jsonb_array_elements(v_case -> 'confidences') x),
      (select grade_thresholds from public.rubrics where version = 'v1'));
    if r -> 'score' is distinct from v_case -> 'score' or r -> 'grade' is distinct from v_case -> 'grade'
       or (r ->> 'confidence')::numeric is distinct from (v_case ->> 'confidence')::numeric then
      v_bad := v_bad || (v_case ->> 'ratings') || r::text;
    end if;
  end loop;
  res := res || format('roll-up: %s shared cases match in SQL|%s|%s', jsonb_array_length(v_cases),
    cardinality(v_bad) = 0, coalesce(array_to_string(v_bad, ' / '), ''));

  -- anon and a signed-in user: every RPC refused, nothing changed ----------------------------
  v_calls := array[
    format('select public.admin_company_scores(%L)', v_main),
    format('select public.admin_approve_score_event(%L, %L)', v_e1, 'x'),
    format('select public.admin_reject_score_event(%L, %L)', v_e3, 'x'),
    format('select public.admin_edit_score_category(%L, %L, %L, null, null)', v_e2, 'labour', 'Poor'),
    format('select public.admin_remove_score_citation(%s, null)', v_cit_d3)];
  v_snapshot := (select string_agg(id::text || review_status, ',' order by id) from public.company_scores where event_id is not null)
    || (select string_agg(id::text || status, ',' order by id) from public.review_queue where item_table = 'score_events')
    || (select count(*)::text from public.score_citations);
  select count(*) into v_audit_before from public.audit_log;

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

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  foreach v_call in array v_calls loop
    begin
      execute v_call;
      state := 'none';
    exception when others then state := sqlstate; end;
    res := res || format('user refused: %s|%s|%s', split_part(split_part(v_call, '(', 1), '.', 2), state = '42501', state);
  end loop;
  select count(*) into n from public.score_events where id = v_e1;
  res := res || format('a non-admin reads no score_events|%s|%s rows', n = 0, n);
  reset role;

  v_after := (select string_agg(id::text || review_status, ',' order by id) from public.company_scores where event_id is not null)
    || (select string_agg(id::text || status, ',' order by id) from public.review_queue where item_table = 'score_events')
    || (select count(*)::text from public.score_citations);
  select count(*) into n from public.audit_log;
  res := res || format('refused calls changed nothing and wrote no audit row|%s|%s audit rows added',
    v_after = v_snapshot and n = v_audit_before, n - v_audit_before);

  -- admin ------------------------------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  begin
    update public.company_scores set review_status = 'approved', reviewed_at = now(), decision_method = 'admin', reviewed_by = v_admin
     where id = v_e7_env;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot publish a score directly (update company_scores)|%s|%s', state = '42501', state);
  begin
    insert into public.score_events (company_id, rubric_id) values (v_main, v_rub);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot insert score_events directly|%s|%s', state = '42501', state);
  begin
    delete from public.score_citations where id = v_cit_d3;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('admin cannot delete score_citations directly|%s|%s', state = '42501', state);

  -- The queue groups each event's row under its company.
  r := public.admin_review_queue('company_score', null, 'zsr-', 25, 0);
  select count(*) filter (where x ->> 'kind' = 'company'),
         coalesce(sum((x -> 'types' ->> 'company_score')::int), 0)
    into n, m from jsonb_array_elements(r -> 'rows') x;
  res := res || format('admin_review_queue: company_score rows grouped by company|%s|%s companies, %s rows, main has %s',
    n = 4 and m = 7 and (select (x -> 'types' ->> 'company_score')::int from jsonb_array_elements(r -> 'rows') x where x ->> 'slug' = 'zsr-main') = 3,
    n, m, (select x -> 'types' ->> 'company_score' from jsonb_array_elements(r -> 'rows') x where x ->> 'slug' = 'zsr-main'));

  -- Read: newest event, with its rows and citations; nothing published yet.
  r := public.admin_company_scores(v_main);
  res := res || format('read: the newest event (E2) with 5 rows, nothing published|%s|%s',
    r #>> '{event,id}' = v_e2::text and jsonb_array_length(r #> '{event,rows}') = 5
      and r #>> '{event,review_status}' = 'pending' and r -> 'published' = 'null'::jsonb
      and r #>> '{company,slug}' = 'zsr-main',
    r #>> '{event,id}');
  res := res || format('read: rows in rubric order with citations, documents, prompt and rubric version|%s|%s',
    (select string_agg(x ->> 'category', ',' order by o) from jsonb_array_elements(r #> '{event,rows}') with ordinality t(x, o))
      = 'environment,labour,animal_welfare,politics_tax,overall'
    and jsonb_array_length(r #> '{event,rows,0,citations}') = 3
    and r #>> '{event,rows,0,citations,0,document,title}' = 'Report one'
    and r #>> '{event,rows,0,method_version}' = 'score-category-v1'
    and r #>> '{event,rows,0,rubric_version}' = 'v977'
    and (r #>> '{event,cost_usd}')::numeric = 0.002
    and (r #>> '{event,queue_id}') is not null,
    (select string_agg(x ->> 'category', ',' order by o) from jsonb_array_elements(r #> '{event,rows}') with ordinality t(x, o))
      || ' cost ' || coalesce(r #>> '{event,cost_usd}', 'null'));
  begin
    perform public.admin_company_scores('00000000-0000-4000-8000-0000000000ff');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('read: an unknown company is P0002|%s|%s', state = 'P0002', state);

  -- Approve E1: categories published, overall recomputed, the older pending E0 superseded.
  select count(*) into v_audit_before from public.audit_log;
  r := public.admin_approve_score_event(v_e1, 'Looks right');
  res := res || format('approve E1: changed, 4 rows approved (3 categories + overall)|%s|%s',
    (r ->> 'changed')::boolean and jsonb_array_length(r -> 'approved_score_ids') = 4, r ->> 'approved_score_ids');
  select count(*) into n from public.company_scores
   where event_id = v_e1 and review_status = 'approved' and reviewed_by = v_admin and decision_method = 'admin' and reviewed_at = now();
  res := res || format('approve E1: reviewed_by is the admin on every row|%s|%s rows', n = 4, n);
  select count(*) into n from public.company_scores
   where id = v_e1_all and score = 50 and grade = 'C' and confidence = 0.42;
  res := res || format('approve E1: overall recomputed from G, M, P (99 A+ -> 50 C, confidence 0.42)|%s|%s', n = 1,
    (select score || ' ' || grade || ' ' || confidence from public.company_scores where id = v_e1_all));
  select count(*) into n from public.score_citations where score_id = v_e1_all;
  res := res || format('approve E1: the overall cites each document of its categories once|%s|%s citations', n = 2, n);
  select count(*) into n from public.company_scores where id = v_e0_env and review_status = 'superseded' and reviewed_by = v_admin;
  res := res || format('approve E1: the older pending event E0 is superseded|%s|%s', n = 1,
    (select review_status from public.company_scores where id = v_e0_env));
  select count(*) into n from public.review_queue
   where item_table = 'score_events' and item_id in (v_e0::text, v_e1::text) and status = 'done' and resolved_by = v_admin;
  res := res || format('approve E1: the queue rows of E1 and E0 are resolved|%s|%s', n = 2, n);
  select count(*) into n from public.audit_log
   where id > 0 and table_name = 'score_events' and row_id = v_e1::text and action = 'review' and actor_id = v_admin
     and changes -> 'review_status' = '["pending", "approved"]' and note = 'Looks right'
     and changes #>> '{overall,0,score}' = '99' and changes #>> '{overall,1,score}' = '50';
  res := res || format('approve E1: one audit row with [old, new], the overall change and the note|%s|%s', n = 1, n);
  select count(*) into n from public.published_company_scores where company_id = v_main;
  res := res || format('approve E1: published_company_scores has its 4 rows|%s|%s', n = 4, n);
  select count(*) into n from public.audit_log;
  m := n;
  r := public.admin_approve_score_event(v_e1, 'Again');
  select count(*) into n from public.audit_log;
  res := res || format('a second approve changes nothing|%s|%s, %s audit rows added',
    not (r ->> 'changed')::boolean and n = m, r ->> 'changed', n - m);

  -- Remove a citation (E2 environment keeps 2); a published score's citation can't be removed.
  r := public.admin_remove_score_citation(v_cit_d3, 'Quote not in the document');
  res := res || format('remove citation: done, 2 left|%s|%s',
    (r ->> 'changed')::boolean and (r ->> 'citations_left')::int = 2
      and not exists (select 1 from public.score_citations where id = v_cit_d3), r ->> 'citations_left');
  select count(*) into n from public.audit_log
   where table_name = 'score_citations' and row_id = v_cit_d3::text and action = 'delete' and actor_id = v_admin
     and changes -> 'document_id' = jsonb_build_array(v_d3, null) and note = 'Quote not in the document';
  res := res || format('remove citation: audit row with the old citation|%s|%s', n = 1, n);
  begin
    perform public.admin_remove_score_citation(v_cit_e1, null);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('remove citation: refused on a published score|%s|%s', state = '55000', state);

  -- Edit E2 labour Good -> Poor: a manual row replaces it, the AI row kept as superseded.
  r := public.admin_edit_score_category(v_e2, 'labour', 'Poor', 'Independent finding outweighs.', 'Fine in 2024');
  v_lab_manual := (r ->> 'score_id')::uuid;
  select count(*) into n from public.company_scores
   where id = v_lab_manual and method = 'manual' and rating = 'Poor' and rationale = 'Independent finding outweighs.'
     and review_status = 'pending' and event_id = v_e2 and confidence = 0.6 and model is null;
  res := res || format('edit: a pending manual row with the new rating and rationale|%s|%s', n = 1, r::text);
  select count(*) into n from public.company_scores
   where id = v_e2_lab and review_status = 'superseded' and superseded_by_id = v_lab_manual and reviewed_by = v_admin and method = 'ai';
  res := res || format('edit: the AI row is kept, superseded by the manual row|%s|%s', n = 1, n);
  select count(*) into n from public.score_citations where score_id = v_lab_manual;
  res := res || format('edit: the manual row keeps the citations|%s|%s', n = 2, n);
  select count(*) into n from public.audit_log
   where table_name = 'company_scores' and row_id = v_lab_manual::text and action = 'insert' and actor_id = v_admin
     and changes -> 'rating' = '["Good", "Poor"]' and changes ->> 'replaces_score_id' = v_e2_lab::text and note = 'Fine in 2024';
  res := res || format('edit: audit row with [old, new] rating|%s|%s', n = 1, n);
  r := public.admin_edit_score_category(v_e2, 'labour', 'Poor', null, null);
  res := res || format('edit: the same values change nothing|%s|%s', not (r ->> 'changed')::boolean, r ->> 'changed');
  begin
    perform public.admin_edit_score_category(v_e2, 'overall', 'Good', null, null);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('edit: the overall is refused (computed)|%s|%s', state = '22023', state);
  begin
    perform public.admin_edit_score_category(v_e2, 'labour', 'Great', null, null);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('edit: an unknown rating is refused|%s|%s', state = '22023', state);
  begin
    perform public.admin_edit_score_category(v_e2, 'human_rights', 'Good', null, null);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('edit: a category the event has no rating for is P0002|%s|%s', state = 'P0002', state);
  begin
    perform public.admin_edit_score_category(v_e1, 'environment', 'Poor', null, null);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('edit: refused on a published event|%s|%s', state = '55000', state);

  -- Approve E2: supersedes E1, overall from G (env), P (labour, manual), M, P.
  r := public.admin_approve_score_event(v_e2, null);
  res := res || format('approve E2: changed, 5 rows approved, 4 earlier rows superseded|%s|%s',
    (r ->> 'changed')::boolean and jsonb_array_length(r -> 'approved_score_ids') = 5
      and jsonb_array_length(r -> 'superseded_score_ids') = 4, r::text);
  select count(*) into n from public.company_scores where id = v_e2_all and score = 38 and grade = 'D+' and confidence = 0.52;
  res := res || format('approve E2: overall recomputed with the edit (77 B -> 38 D+, 0.52)|%s|%s', n = 1,
    (select score || ' ' || grade || ' ' || confidence from public.company_scores where id = v_e2_all));
  select string_agg(category || ':' || coalesce(superseded_by_id::text, '-'), ',' order by category) into v_after
    from public.company_scores where event_id = v_e1;
  res := res || format('approve E2: E1 superseded, each row pointing at its replacement|%s|%s',
    v_after = format('environment:%s,human_rights:-,labour:%s,overall:%s', v_e2_env, v_lab_manual, v_e2_all)
      and not exists (select 1 from public.company_scores where event_id = v_e1 and review_status <> 'superseded'),
    v_after);
  select count(*), count(*) filter (where score_id in (select id from public.company_scores where event_id = v_e2))
    into n, m from public.published_company_scores where company_id = v_main;
  res := res || format('approve E2: only E2 is published (5 rows), E1 no longer|%s|%s of %s', n = 5 and m = 5, m, n);
  select count(*) into n from public.company_scores where id = v_e2_lab and review_status = 'superseded';
  res := res || format('approve E2: the edited AI row stays superseded, unpublished|%s|%s', n = 1, n);
  reset role;
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select (c.rating #>> '{overall,score}') || ' ' || (c.rating #>> '{overall,grade}') || ' ' || jsonb_array_length(c.rating -> 'categories')
    into v_after from public.get_company('zsr-main') c;
  res := res || format('the public company page shows the new version|%s|%s', v_after = '38 D+ 4', v_after);
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  r := public.admin_company_scores(v_main);
  res := res || format('read after: the event and the published version are E2|%s|%s',
    r #>> '{event,id}' = v_e2::text and r #>> '{event,review_status}' = 'approved'
      and r #>> '{published,event_id}' = v_e2::text and jsonb_array_length(r #> '{published,rows}') = 5
      and jsonb_array_length(r #> '{event,rows}') = 6,
    r #>> '{published,event_id}');

  -- An older event can't replace a newer published one (written by the job after E2 was approved).
  reset role;
  insert into public.score_events (id, company_id, rubric_id, created_at) values (v_e8, v_main, v_rub, now() - interval '10 days');
  perform pg_temp.mk_row(v_e8, 'environment', 'Poor', 0.6, array[v_d1, v_d2]);
  perform pg_temp.mk_row(v_e8, 'labour', 'Poor', 0.6, array[v_d1, v_d2]);
  perform pg_temp.mk_row(v_e8, 'animal_welfare', 'Poor', 0.6, array[v_d1, v_d2]);
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  begin
    perform public.admin_approve_score_event(v_e8, null);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('approve: refused for an event older than the published one|%s|%s', state = '55000', state);

  -- Under the citation minimum: refused, nothing changes.
  begin
    perform public.admin_approve_score_event(v_e4, null);
    state := 'none';
  exception when others then state := sqlstate; end;
  select count(*) into n from public.company_scores where event_id = v_e4 and review_status = 'pending';
  res := res || format('approve: refused under the 2-document minimum, rows still pending|%s|%s, %s pending',
    state = '23514' and n = 2, state, n);

  -- Approving E7 supersedes the older pending E6; E6 can't be approved afterwards.
  r := public.admin_approve_score_event(v_e7, null);
  select count(*) into n from public.company_scores where id = v_e6_env and review_status = 'superseded';
  res := res || format('approve E7: the older pending E6 is superseded, its queue row resolved|%s|%s',
    n = 1 and r -> 'superseded_event_ids' = jsonb_build_array(v_e6)
      and exists (select 1 from public.review_queue where item_table = 'score_events' and item_id = v_e6::text and status = 'done'),
    r ->> 'superseded_event_ids');
  select count(*) into n from public.company_scores where id = v_e7_env and review_status = 'approved';
  res := res || format('approve E7: one category approved, no overall (fewer than 3 rated)|%s|%s',
    n = 1 and (r #>> '{overall,score}') is null
      and not exists (select 1 from public.company_scores where event_id = v_e7 and category = 'overall'),
    r ->> 'overall');
  begin
    perform public.admin_approve_score_event(v_e6, null);
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('approve: refused for a superseded event|%s|%s', state = '55000', state);

  -- Reject E3: a note is required; then rejected, queue resolved, audited; a second reject changes nothing.
  begin
    perform public.admin_reject_score_event(v_e3, '  ');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('reject: refused without a note|%s|%s', state = '22023', state);
  r := public.admin_reject_score_event(v_e3, 'Evidence is about another company');
  select count(*) into n from public.company_scores
   where event_id = v_e3 and review_status = 'rejected' and reviewed_by = v_admin and decision_method = 'admin';
  res := res || format('reject: the event''s rows are rejected|%s|%s', n = 1 and (r ->> 'changed')::boolean, n);
  select count(*) into n from public.review_queue
   where item_table = 'score_events' and item_id = v_e3::text and status = 'done' and resolved_by = v_admin;
  res := res || format('reject: the queue row is resolved|%s|%s', n = 1, n);
  select count(*) into n from public.audit_log
   where table_name = 'score_events' and row_id = v_e3::text and action = 'review'
     and changes -> 'review_status' = '["pending", "rejected"]' and note = 'Evidence is about another company';
  res := res || format('reject: one audit row with the note|%s|%s', n = 1, n);
  r := public.admin_reject_score_event(v_e3, 'Again');
  res := res || format('reject: a second reject changes nothing|%s|%s', not (r ->> 'changed')::boolean, r ->> 'changed');
  begin
    perform public.admin_approve_score_event(v_e3, null);
    state := 'none';
  exception when others then state := sqlstate; end;
  select count(*) into n from public.published_company_scores where company_id = v_rej;
  res := res || format('reject: a rejected event can''t be approved and shows nothing|%s|%s, %s published',
    state = '55000' and n = 0, state, n);
  begin
    perform public.admin_reject_score_event(v_e2, 'Too late');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('reject: refused for a published event|%s|%s', state = '55000', state);

  -- Every audit row written here names the admin.
  select count(*), count(*) filter (where actor_id = v_admin) into n, m from public.audit_log where at = now();
  res := res || format('every audit row written here has the admin as actor|%s|%s of %s', n = m and n = 6, m, n);

  reset role;

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
