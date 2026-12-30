-- P5.14 checks for the manual-entry RPCs (D-139), plus admin_recent_entries (P5.19). Run the whole
-- file with the supabase-dev MCP `execute_sql` (or `supabase db query --linked -f`). One transaction, rolled back; rows are under
-- fixture subjects. Each result must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000f201';
  v_user constant uuid := '00000000-0000-4000-8000-00000000f202';
  v_co constant uuid := '00000000-0000-4000-8000-0000005f0c01';
  v_br constant uuid := '00000000-0000-4000-8000-0000005f0b01';
  v_leg constant uuid := '00000000-0000-4000-8000-0000005f0ce1';
  v_src uuid;
  v_legacy uuid;
  r jsonb; r2 jsonb;
  cid uuid; rid uuid; eid uuid; mid uuid; bid uuid; sid uuid;
  res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'me-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'me-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';
  insert into public.companies (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_co, 'me-company', 'Me Company', v_src, now(), 'api', 'fixture@test');
  insert into public.brands (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_br, 'me-brand', 'Me Brand', v_src, now(), 'api', 'fixture@test');

  -- anon and a user are refused, on every RPC
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    perform public.admin_save_certification(null, 'companies', v_co, '{"scheme":"b_corp"}', 'https://example.org/a', current_date);
    res := res || 'anon is refused (certification)|false|no error';
  exception when others then
    res := res || format('anon is refused (certification)|%s|%s', true, sqlstate);
  end;
  begin
    perform public.admin_entries('companies', v_co);
    res := res || 'anon is refused (read)|false|no error';
  exception when others then
    res := res || format('anon is refused (read)|%s|%s', true, sqlstate);
  end;
  begin
    perform public.admin_recent_entries();
    res := res || 'anon is refused (recent)|false|no error';
  exception when others then
    res := res || format('anon is refused (recent)|%s|%s', true, sqlstate);
  end;
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  begin
    perform public.admin_save_certification(null, 'companies', v_co, '{"scheme":"b_corp"}', 'https://example.org/a', current_date);
    res := res || 'a user is refused (certification)|false|no error';
  exception when others then
    res := res || format('a user is refused (certification)|%s|%s', sqlstate = '42501', sqlstate);
  end;
  begin
    perform public.admin_save_external_rating(null, v_co, '{"period":"2024","score":50,"max_score":100}', 'https://example.org/a', current_date);
    res := res || 'a user is refused (rating)|false|no error';
  exception when others then
    res := res || format('a user is refused (rating)|%s|%s', sqlstate = '42501', sqlstate);
  end;
  begin
    perform public.admin_save_company_event(null, v_co, '{"kind":"award","title":"x"}', 'https://example.org/a', current_date);
    res := res || 'a user is refused (event)|false|no error';
  exception when others then
    res := res || format('a user is refused (event)|%s|%s', sqlstate = '42501', sqlstate);
  end;
  begin
    perform public.admin_save_company_statement(null, v_co, '{"category":"labour","quote":"We pay a living wage.","page_title":"x"}', 'https://example.org/a', current_date);
    res := res || 'a user is refused (statement)|false|no error';
  exception when others then
    res := res || format('a user is refused (statement)|%s|%s', sqlstate = '42501', sqlstate);
  end;
  begin
    perform public.admin_retract_entry('certifications', gen_random_uuid(), 'x');
    res := res || 'a user is refused (retract)|false|no error';
  exception when others then
    res := res || format('a user is refused (retract)|%s|%s', sqlstate = '42501', sqlstate);
  end;
  begin
    perform public.admin_entries('companies', v_co);
    res := res || 'a user is refused (read)|false|no error';
  exception when others then
    res := res || format('a user is refused (read)|%s|%s', sqlstate = '42501', sqlstate);
  end;
  begin
    perform public.admin_recent_entries();
    res := res || 'a user is refused (recent)|false|no error';
  exception when others then
    res := res || format('a user is refused (recent)|%s|%s', sqlstate = '42501', sqlstate);
  end;
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- citation is required, and must be http(s)
  begin
    perform public.admin_save_certification(null, 'companies', v_co, '{"scheme":"b_corp"}', null, current_date);
    res := res || 'no citation is refused|false|no error';
  exception when others then
    res := res || format('no citation is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_save_certification(null, 'companies', v_co, '{"scheme":"b_corp"}', 'ftp://x.org/a', current_date);
    res := res || 'a non-http citation is refused|false|no error';
  exception when others then
    res := res || format('a non-http citation is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_save_certification(null, 'companies', v_co, '{"scheme":"b_corp"}', 'https://example.org/a', null);
    res := res || 'no date seen is refused|false|no error';
  exception when others then
    res := res || format('no date seen is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_save_certification(null, 'companies', v_co, '{"scheme":"other"}', 'https://example.org/a', current_date);
    res := res || 'scheme other needs a name|false|no error';
  exception when others then
    res := res || format('scheme other needs a name|%s|%s', sqlstate = '23514', sqlstate);
  end;
  begin
    perform public.admin_save_certification(null, 'companies', v_co, '{"scheme":"b_corp","bogus":1}', 'https://example.org/a', current_date);
    res := res || 'an unknown field is refused|false|no error';
  exception when others then
    res := res || format('an unknown field is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_save_certification(null, 'companies', gen_random_uuid(), '{"scheme":"b_corp"}', 'https://example.org/a', current_date);
    res := res || 'a missing subject is refused|false|no error';
  exception when others then
    res := res || format('a missing subject is refused|%s|%s', sqlstate = 'P0002', sqlstate);
  end;

  -- add a certification to a company
  r := public.admin_save_certification(null, 'companies', v_co,
         '{"scheme":"b_corp","score":88.5,"certified_on":"2024-03-01"}',
         'https://www.bcorporation.net/en-us/find-a-b-corp/company/me/?utm_source=x#top',
         date '2026-12-01', 'seen in the directory');
  cid := (r ->> 'id')::uuid;
  res := res || format('a certification is added approved and cited|%s|%s',
    (r ->> 'created')::boolean and exists (
      select 1 from public.certifications c join public.sources s on s.id = c.source_id
        join public.documents d on d.id = c.document_id
       where c.id = cid and c.company_id = v_co and c.review_status = 'approved' and c.decision_method = 'admin'
         and c.reviewed_by = v_admin and s.key = 'manual' and c.method = 'manual'
         and c.source_url like 'https://www.bcorporation.net/%' and c.fetched_at::date = date '2026-12-01'
         and c.score = 88.5 and d.kind = 'certification_page' and d.source_id = c.source_id
         and d.url_normalized = 'https://www.bcorporation.net/en-us/find-a-b-corp/company/me/'
         and d.domain = 'www.bcorporation.net'), r);
  res := res || format('the add is audited with the admin|%s|%s',
    exists (select 1 from public.audit_log a where a.table_name = 'certifications' and a.row_id = cid::text
              and a.action = 'insert' and a.actor_id = v_admin and a.changes ->> 'method' = 'manual'
              and a.note = 'seen in the directory'), '');

  -- a duplicate is refused; a brand certification works
  begin
    perform public.admin_save_certification(null, 'companies', v_co, '{"scheme":"b_corp"}', 'https://example.org/b', current_date);
    res := res || 'a duplicate is refused|false|no error';
  exception when others then
    res := res || format('a duplicate is refused|%s|%s', sqlstate = '23505', sqlstate);
  end;
  r2 := public.admin_save_certification(null, 'brands', v_br, '{"scheme":"fairtrade"}', 'https://www.fairtrade.net/x', current_date);
  res := res || format('a brand certification is added|%s|%s',
    exists (select 1 from public.certifications where id = (r2 ->> 'id')::uuid and brand_id = v_br and company_id is null), r2);

  -- edit: a field changes, the audit shows [old, new]
  r := public.admin_save_certification(cid, null, null, '{"score":90,"status":"lapsed"}',
         'https://www.bcorporation.net/en-us/find-a-b-corp/company/me/', date '2026-12-02', 'rescored');
  res := res || format('an edit changes fields and audits old and new|%s|%s',
    exists (select 1 from public.certifications c where c.id = cid and c.score = 90 and c.status = 'lapsed' and c.fetched_at::date = date '2026-12-02')
    and exists (select 1 from public.audit_log a where a.table_name = 'certifications' and a.row_id = cid::text
                  and a.action = 'update' and a.changes -> 'score' = '[88.5, 90]'::jsonb), r);
  res := res || format('the same page is one document|%s|%s',
    (select count(*) = 1 from public.documents where url_normalized = 'https://www.bcorporation.net/en-us/find-a-b-corp/company/me/'), '');

  -- retract: rejected, row kept, audited; then frozen; add again revives it
  begin
    perform public.admin_retract_entry('certifications', cid, ' ');
    res := res || 'retract needs a note|false|no error';
  exception when others then
    res := res || format('retract needs a note|%s|%s', sqlstate = '22023', sqlstate);
  end;
  r := public.admin_retract_entry('certifications', cid, 'wrong company');
  res := res || format('a retract rejects and keeps the row|%s|%s',
    (r ->> 'changed')::boolean and exists (select 1 from public.certifications where id = cid and review_status = 'rejected' and decision_method = 'admin' and reviewed_by = v_admin)
    and exists (select 1 from public.audit_log a where a.table_name = 'certifications' and a.row_id = cid::text and a.action = 'review' and a.actor_id = v_admin and a.note = 'wrong company'), r);
  r := public.admin_retract_entry('certifications', cid, 'again');
  res := res || format('a second retract changes nothing|%s|%s', not (r ->> 'changed')::boolean, r);
  begin
    perform public.admin_save_certification(cid, null, null, '{"score":10}', 'https://example.org/b', current_date);
    res := res || 'a rejected certification is frozen|false|no error';
  exception when others then
    res := res || format('a rejected certification is frozen|%s|%s', sqlstate = '55000', sqlstate);
  end;
  r := public.admin_save_certification(null, 'companies', v_co, '{"scheme":"b_corp"}', 'https://www.bcorporation.net/revived', current_date, 'back again');
  res := res || format('adding the same key revives the retracted row|%s|%s',
    (r ->> 'revived')::boolean and (r ->> 'id')::uuid = cid
    and exists (select 1 from public.certifications where id = cid and review_status = 'approved'), r);
  reset role;

  -- a pending legacy certification is approved by saving it with a citation; its queue row resolves
  select id into v_legacy from public.sources where key = 'legacy-import';
  insert into public.certifications (id, brand_id, scheme, review_status, source_id, fetched_at, method, method_version)
  values (v_leg, v_br, 'rspo', 'pending', v_legacy, now(), 'legacy-import', 'fixture@test');
  insert into public.review_queue (item_type, item_table, item_id, reason, priority)
  values ('certification', 'certifications', v_leg::text, 'legacy fixture', 5);
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  r := public.admin_save_certification(v_leg, null, null, '{}', 'https://rspo.org/members/x', current_date);
  reset role;
  res := res || format('saving a pending legacy row approves it and resolves its queue row|%s|%s',
    exists (select 1 from public.certifications where id = v_leg and review_status = 'approved' and document_id is not null and method = 'manual')
    and not exists (select 1 from public.review_queue where item_id = v_leg::text and status = 'open'), r);

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- external ratings
  begin
    perform public.admin_save_external_rating(null, v_co, '{"period":"2024","score":120,"max_score":100}', 'https://example.org/k', current_date);
    res := res || 'a score above the maximum is refused|false|no error';
  exception when others then
    res := res || format('a score above the maximum is refused|%s|%s', sqlstate = '23514', sqlstate);
  end;
  begin
    perform public.admin_save_external_rating(null, v_co, '{"period":"2024","score":50}', 'https://example.org/k', current_date);
    res := res || 'a rating without a maximum is refused|false|no error';
  exception when others then
    res := res || format('a rating without a maximum is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_save_external_rating(null, v_co, '{"period":"2024","score":50,"max_score":100}', null, current_date);
    res := res || 'a rating without a citation is refused|false|no error';
  exception when others then
    res := res || format('a rating without a citation is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  r := public.admin_save_external_rating(null, v_co, '{"period":"2024","score":42.5,"max_score":100}',
         'https://www.business-humanrights.org/ktc-me', date '2026-11-30');
  rid := (r ->> 'id')::uuid;
  res := res || format('a rating is added approved with its report|%s|%s',
    exists (select 1 from public.external_ratings x join public.documents d on d.id = x.document_id
             where x.id = rid and x.scheme = 'knowthechain' and x.review_status = 'approved' and x.reviewed_by = v_admin
               and x.method = 'manual' and d.kind = 'report'), r);
  begin
    perform public.admin_save_external_rating(null, v_co, '{"period":"2024","score":1,"max_score":100}', 'https://example.org/k', current_date);
    res := res || 'a duplicate rating is refused|false|no error';
  exception when others then
    res := res || format('a duplicate rating is refused|%s|%s', sqlstate = '23505', sqlstate);
  end;
  r := public.admin_retract_entry('external_ratings', rid, 'misread the table');
  res := res || format('a rating is retracted|%s|%s',
    exists (select 1 from public.external_ratings where id = rid and review_status = 'rejected'), r);

  -- P7.41: BBFAW tiers and the Mercy For Animals scorecard
  begin
    perform public.admin_save_external_rating(null, v_co, '{"scheme":"bbfaw","period":"2025","score":7,"max_score":7}', 'https://example.org/b', current_date);
    res := res || 'a BBFAW tier above 6 is refused|false|no error';
  exception when others then
    res := res || format('a BBFAW tier above 6 is refused|%s|%s', sqlstate = '23514', sqlstate);
  end;
  begin
    perform public.admin_save_external_rating(null, v_co, '{"scheme":"bbfaw","period":"2025","max_score":6}', 'https://example.org/b', current_date);
    res := res || 'a BBFAW rating without a tier is refused|false|no error';
  exception when others then
    res := res || format('a BBFAW rating without a tier is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_save_external_rating(null, v_co, '{"scheme":"bbfaw","period":"2025","score":5,"max_score":6,"cage_free_policy":"full"}', 'https://example.org/b', current_date);
    res := res || 'a BBFAW rating with scorecard facts is refused|false|no error';
  exception when others then
    res := res || format('a BBFAW rating with scorecard facts is refused|%s|%s', sqlstate = '23514', sqlstate);
  end;
  begin
    perform public.admin_save_external_rating(null, v_co, '{"scheme":"mfa_canada","period":"2026","score":9,"max_score":100,"cage_free_policy":"partial"}', 'https://example.org/m', current_date);
    res := res || 'a scorecard entry without both policies is refused|false|no error';
  exception when others then
    res := res || format('a scorecard entry without both policies is refused|%s|%s', sqlstate = '23514', sqlstate);
  end;
  begin
    perform public.admin_save_external_rating(null, v_co, '{"scheme":"mfa_canada","period":"2026","score":null,"max_score":100,"cage_free_policy":"none","cage_free_deadline":2025,"better_chicken_policy":"none"}', 'https://example.org/m', current_date);
    res := res || 'a deadline without a policy is refused|false|no error';
  exception when others then
    res := res || format('a deadline without a policy is refused|%s|%s', sqlstate = '23514', sqlstate);
  end;
  -- P7.54: the report's own date, on its document
  begin
    perform public.admin_save_external_rating(null, v_co, '{"scheme":"bbfaw","period":"2025","score":6,"max_score":6,"published_on":"2026-12-23"}', 'https://www.bbfaw.com/me-report.pdf#page=21', date '2026-12-22');
    res := res || 'a report dated after the visit is refused|false|no error';
  exception when others then
    res := res || format('a report dated after the visit is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  r := public.admin_save_external_rating(null, v_co, '{"scheme":"bbfaw","period":"2025","score":6,"max_score":6,"published_on":"2026-05-05"}',
         'https://www.bbfaw.com/me-report.pdf#page=21', date '2026-12-22');
  bid := (r ->> 'id')::uuid;
  res := res || format('a BBFAW tier is added approved, its report named and dated|%s|%s',
    exists (select 1 from public.external_ratings x join public.documents d on d.id = x.document_id
             where x.id = bid and x.score = 6 and x.max_score = 6 and x.review_status = 'approved'
               and d.title = 'Business Benchmark on Farm Animal Welfare 2025' and d.published_at::date = date '2026-05-05')
    and exists (select 1 from public.audit_log a where a.table_name = 'external_ratings' and a.row_id = bid::text
              and a.action = 'insert' and a.changes -> 'fields' ->> 'published_on' = '2026-05-05'), r);
  r := public.admin_save_external_rating(bid, null, '{"score":5,"published_on":null}', 'https://www.bbfaw.com/me-report.pdf#page=21', date '2026-12-22');
  res := res || format('a save without a date keeps the report''s date|%s|%s',
    exists (select 1 from public.external_ratings x join public.documents d on d.id = x.document_id
             where x.id = bid and x.score = 5 and d.published_at::date = date '2026-05-05')
    and not exists (select 1 from public.audit_log a where a.table_name = 'external_ratings' and a.row_id = bid::text
              and a.action = 'update' and a.changes ? 'published_on'), r);
  r := public.admin_save_external_rating(bid, null, '{"published_on":"2026-05-06"}', 'https://www.bbfaw.com/me-report.pdf#page=21', date '2026-12-22');
  res := res || format('an edit corrects the report''s date, and audits it|%s|%s',
    exists (select 1 from public.external_ratings x join public.documents d on d.id = x.document_id
             where x.id = bid and x.score = 5 and d.published_at::date = date '2026-05-06')
    and exists (select 1 from public.audit_log a where a.table_name = 'external_ratings' and a.row_id = bid::text
              and a.changes -> 'published_on' = '["2026-05-05", "2026-05-06"]'::jsonb), r);
  r := public.admin_entries('companies', v_co);
  res := res || format('admin_entries lists a rating with its report''s date|%s|%s',
    exists (select 1 from jsonb_array_elements(r -> 'ratings') x where x ->> 'id' = bid::text
              and x ->> 'published_on' = '2026-05-06' and x ->> 'document_url' = 'https://www.bbfaw.com/me-report.pdf#page=21'),
    left((r -> 'ratings')::text, 200));
  perform public.admin_retract_entry('external_ratings', bid, 'test');
  r := public.admin_save_external_rating(null, v_co, '{"scheme":"mfa_canada","period":"2026","score":17.5,"max_score":100,"cage_free_policy":"partial","cage_free_deadline":2025,"better_chicken_policy":"none"}',
         'https://example.org/scorecard-me.pdf', date '2026-12-22');
  mid := (r ->> 'id')::uuid;
  r := public.admin_save_external_rating(mid, null, '{"score":null}', 'https://example.org/scorecard-me.pdf', date '2026-12-22');
  res := res || format('a scorecard percentage can be cleared, the policies stay|%s|%s',
    exists (select 1 from public.external_ratings where id = mid and score is null and cage_free_policy = 'partial'
              and cage_free_deadline = 2025 and better_chicken_policy = 'none')
    and exists (select 1 from public.audit_log a where a.table_name = 'external_ratings' and a.row_id = mid::text
              and a.changes -> 'score' = '[17.5, null]'::jsonb), r);
  perform public.admin_retract_entry('external_ratings', mid, 'test');

  -- P7.52: one sentence from the company's own page
  begin
    perform public.admin_save_company_statement(null, v_co, '{"category":"animal_welfare","quote":"We care for the animals in our supply chain.","page_title":"Animals"}', null, current_date);
    res := res || 'a statement without a citation is refused|false|no error';
  exception when others then
    res := res || format('a statement without a citation is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_save_company_statement(null, v_co, '{"category":"animal_welfare","quote":"We care for the animals in our supply chain."}', 'https://me.example.org/animals', current_date);
    res := res || 'a statement without a page title is refused|false|no error';
  exception when others then
    res := res || format('a statement without a page title is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_save_company_statement(null, v_co, '{"category":"animal_welfare","quote":"We care.","page_title":"Animals"}', 'https://me.example.org/animals', current_date);
    res := res || 'a quote too short to cite is refused|false|no error';
  exception when others then
    res := res || format('a quote too short to cite is refused|%s|%s', sqlstate = '23514', sqlstate);
  end;
  begin
    perform public.admin_save_company_statement(null, v_co, '{"category":"animal_welfare","quote":"We care for the animals in our supply chain.","page_title":"Animals","signal":"G"}', 'https://me.example.org/animals', current_date);
    res := res || 'a statement can''t bring a signal|false|no error';
  exception when others then
    res := res || format('a statement can''t bring a signal|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_save_company_statement(null, v_co, '{"category":"animal_welfare","quote":"We care for the animals in our supply chain.","page_title":"Animals","published_on":"2026-12-22"}', 'https://me.example.org/animals', date '2026-12-21');
    res := res || 'a page dated after the visit is refused|false|no error';
  exception when others then
    res := res || format('a page dated after the visit is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  r := public.admin_save_company_statement(null, v_co, E'{"category":"animal_welfare","quote":" We care for the animals\\n in our supply chain. ","page_title":"Animals","published_on":"2025-05-21"}',
         'https://me.example.org/animals', date '2026-12-22', 'read on the page');
  sid := (r ->> 'id')::uuid;
  res := res || format('a statement is added approved, its page titled and dated|%s|%s',
    exists (select 1 from public.company_statements x join public.documents d on d.id = x.document_id
             where x.id = sid and x.quote = 'We care for the animals in our supply chain.' and x.category = 'animal_welfare'
               and x.review_status = 'approved' and x.reviewed_by = v_admin and x.method = 'manual'
               and d.kind = 'company_site' and d.title = 'Animals' and d.published_at::date = date '2025-05-21')
    and exists (select 1 from public.audit_log a where a.table_name = 'company_statements' and a.row_id = sid::text
              and a.action = 'insert' and a.actor_id = v_admin and a.changes -> 'fields' ->> 'page_title' = 'Animals'), r);
  begin
    perform public.admin_save_company_statement(null, v_co, '{"category":"animal_welfare","quote":"We also care for the hens we buy from.","page_title":"Animals"}', 'https://me.example.org/animals#hens', current_date);
    res := res || 'a second statement from one page and category is refused|false|no error';
  exception when others then
    res := res || format('a second statement from one page and category is refused|%s|%s', sqlstate = '23505', sqlstate);
  end;
  r := public.admin_save_company_statement(sid, null, '{"page_title":"Animal welfare policy","published_on":null}', 'https://me.example.org/animals', date '2026-12-22');
  res := res || format('an edit corrects the page''s title and date, and audits both|%s|%s',
    exists (select 1 from public.company_statements x join public.documents d on d.id = x.document_id
             where x.id = sid and x.quote like 'We care%' and d.title = 'Animal welfare policy' and d.published_at is null)
    and exists (select 1 from public.audit_log a where a.table_name = 'company_statements' and a.row_id = sid::text
              and a.changes -> 'page_title' = '["Animals", "Animal welfare policy"]'::jsonb
              and a.changes -> 'published_on' = '["2025-05-21", null]'::jsonb), r);
  r := public.admin_entries('companies', v_co);
  res := res || format('admin_entries lists the statement with its page|%s|%s',
    jsonb_array_length(r -> 'statements') = 1 and r -> 'statements' -> 0 ->> 'page_title' = 'Animal welfare policy'
    and r -> 'statements' -> 0 ->> 'document_url' = 'https://me.example.org/animals', left((r -> 'statements')::text, 200));
  r := public.admin_recent_entries('manual', 200);
  res := res || format('admin_recent_entries lists the statement|%s|%s',
    exists (select 1 from jsonb_array_elements(r -> 'rows') x where x ->> 'entry_table' = 'company_statements'
              and x -> 'entry' ->> 'id' = sid::text and x ->> 'subject_name' = 'Me Company'), '');
  perform public.admin_retract_entry('company_statements', sid, 'test');
  r := public.admin_save_company_statement(null, v_co, '{"category":"animal_welfare","quote":"We care for the animals in our supply chain.","page_title":"Animal welfare policy"}', 'https://me.example.org/animals', current_date);
  res := res || format('a retracted statement is revived by adding it again|%s|%s',
    (r ->> 'revived')::boolean and (r ->> 'id')::uuid = sid, r);
  perform public.admin_retract_entry('company_statements', sid, 'test');
  reset role;
  -- admin only: even an approved sentence is read through a score's citation, never from this table
  update public.company_statements set review_status = 'approved' where id = sid;
  res := res || format('anon has no access to the statements|%s|%s',
    not has_table_privilege('anon', 'public.company_statements', 'SELECT'), '');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  res := res || format('a user reads no statement and not its page|%s|%s',
    (select count(*) from public.company_statements) = 0
    and not exists (select 1 from public.documents where url = 'https://me.example.org/animals'), '');
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  begin
    insert into public.company_statements (company_id, category, quote, document_id, source_id, source_url, fetched_at, method, method_version)
    select company_id, 'labour', quote, document_id, source_id, source_url, fetched_at, method, method_version from public.company_statements where id = sid;
    res := res || 'an admin writes only through the RPC|false|no error';
  exception when others then
    res := res || format('an admin writes only through the RPC|%s|%s', sqlstate = '42501', sqlstate);
  end;

  -- company events
  begin
    perform public.admin_save_company_event(null, v_co, '{"kind":"scandal","title":"x"}', 'https://example.org/e', current_date);
    res := res || 'a bad event kind is refused|false|no error';
  exception when others then
    res := res || format('a bad event kind is refused|%s|%s', sqlstate = '23514', sqlstate);
  end;
  begin
    perform public.admin_save_company_event(null, v_co, '{"kind":"recall","title":"x"}', null, current_date);
    res := res || 'an event without a citation is refused|false|no error';
  exception when others then
    res := res || format('an event without a citation is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  r := public.admin_save_company_event(null, v_co,
         '{"kind":"recall","title":"Peanut recall","event_date":"2025-05-02","severity":"high","description":"Recalled."}',
         'https://www.inspection.canada.ca/recall-me', date '2026-12-05', 'CFIA notice', 'other');
  eid := (r ->> 'id')::uuid;
  res := res || format('an event is added approved with its page|%s|%s',
    exists (select 1 from public.company_events e join public.documents d on d.id = e.document_id
             where e.id = eid and e.kind = 'recall' and e.severity = 'high' and e.event_date = date '2025-05-02'
               and e.review_status = 'approved' and e.method = 'manual' and d.kind = 'other'), r);
  r := public.admin_save_company_event(eid, null, '{"status":"resolved"}', 'https://www.inspection.canada.ca/recall-me', date '2026-12-06');
  res := res || format('an event is edited|%s|%s',
    exists (select 1 from public.company_events where id = eid and status = 'resolved')
    and exists (select 1 from public.audit_log a where a.table_name = 'company_events' and a.row_id = eid::text and a.changes -> 'status' = '["active", "resolved"]'::jsonb), r);

  -- read
  r := public.admin_entries('companies', v_co);
  res := res || format('admin_entries lists the entries with their pages|%s|%s',
    jsonb_array_length(r -> 'certifications') = 1 and jsonb_array_length(r -> 'ratings') = 3
    and jsonb_array_length(r -> 'events') = 1 and (r -> 'certifications' -> 0 ->> 'document_url') like 'https://www.bcorporation.net/%'
    and (r -> 'ratings' -> 0 ->> 'review_status') = 'rejected', left(r::text, 120));
  r := public.admin_entries('brands', v_br);
  res := res || format('admin_entries reads a brand|%s|%s',
    jsonb_array_length(r -> 'certifications') = 2 and jsonb_array_length(r -> 'ratings') = 0, '');

  -- P5.19: the latest entries across subjects
  r := public.admin_recent_entries('manual', 200);
  res := res || format('admin_recent_entries lists the manual entries of both subjects|%s|%s',
    (select count(*) from jsonb_array_elements(r -> 'rows') x where (x ->> 'subject_id')::uuid in (v_co, v_br)) = 8
    and (select count(*) from jsonb_array_elements(r -> 'rows') x
          where (x ->> 'subject_id')::uuid = v_br and x ->> 'subject_name' = 'Me Brand' and x ->> 'subject_table' = 'brands') = 2
    and exists (select 1 from jsonb_array_elements(r -> 'rows') x
          where (x ->> 'subject_id')::uuid = v_co and x ->> 'entry_table' = 'company_events'
            and x ->> 'subject_name' = 'Me Company' and x -> 'entry' ->> 'document_url' like 'https://%'
            and x -> 'entry' ->> 'source_key' = 'manual')
    and exists (select 1 from jsonb_array_elements(r -> 'rows') x
          where (x ->> 'subject_id')::uuid = v_co and x ->> 'entry_table' = 'external_ratings'
            and x -> 'entry' ->> 'review_status' = 'rejected')
    and (r ->> 'total')::int >= 5, (r ->> 'total'));
  res := res || format('admin_recent_entries is newest first|%s|%s',
    not exists (select 1 from jsonb_array_elements(r -> 'rows') with ordinality a(x, i)
                  join jsonb_array_elements(r -> 'rows') with ordinality b(y, j) on j = i + 1
                 where (a.x -> 'entry' ->> 'updated_at')::timestamptz < (b.y -> 'entry' ->> 'updated_at')::timestamptz), '');
  r := public.admin_recent_entries('legacy', 200);
  res := res || format('admin_recent_entries legacy leaves out manual rows|%s|%s',
    not exists (select 1 from jsonb_array_elements(r -> 'rows') x where x -> 'entry' ->> 'method' <> 'legacy-import')
    and not exists (select 1 from jsonb_array_elements(r -> 'rows') x where (x ->> 'subject_id')::uuid in (v_co, v_br)), (r ->> 'total'));
  r := public.admin_recent_entries('all', 1, 0);
  res := res || format('admin_recent_entries pages|%s|%s',
    jsonb_array_length(r -> 'rows') = 1 and (r ->> 'total')::int >= 5, (r ->> 'total'));
  begin
    perform public.admin_recent_entries('nope');
    res := res || 'admin_recent_entries refuses an unknown origin|false|no error';
  exception when others then
    res := res || format('admin_recent_entries refuses an unknown origin|%s|%s', sqlstate = '22023', sqlstate);
  end;
  reset role;

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, left(detail, 300) as detail from results order by n;

rollback;
