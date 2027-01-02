-- P7.33 company_evidence and article_candidates (D-186): constraints, what a company merge does to them,
-- that nobody but an admin reads them, that no article read returns a candidate, and the `sources` rows of
-- the evidence sources.
-- One transaction, rolled back. The last select lists every check; each must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000a001';
  v_user constant uuid := '00000000-0000-4000-8000-00000000a002';
  v_old constant uuid := '00000000-0000-4000-8000-000000733c01';
  v_new constant uuid := '00000000-0000-4000-8000-000000733c02';
  v_d1 constant uuid := '00000000-0000-4000-8000-000000733d01';
  v_d2 constant uuid := '00000000-0000-4000-8000-000000733d02';
  v_d3 constant uuid := '00000000-0000-4000-8000-000000733d03';
  v_src uuid;
  v_kept bigint;
  v_cand bigint;
  v_call bigint;
  v_json jsonb;
  t text;
  n bigint;
  state text;
  res text[] := '{}';
  v_keys constant text[] := array['wba', 'sec-xbrl', 'sec-10k', 'ghgrp', 'npri', 's211-reports', 'us-lda',
    'competition-bureau', 'ontario-ohs', 'uk-modern-slavery', 'cfia-recalls', 'openfda-recalls', 'sbti'];
begin
  -- Fixtures (as the migration owner) ----------------------------------------
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'rls-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'rls-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.companies (id, slug, name, status, source_id, fetched_at, method, method_version,
                                review_status, reviewed_at, decision_method)
  values (v_old, 'rls-p733-old', 'RLS P733 Old', 'active', v_src, now(), 'manual', 'manual@test', 'approved', now(), 'legacy'),
         (v_new, 'rls-p733-new', 'RLS P733 New', 'active', v_src, now(), 'manual', 'manual@test', 'approved', now(), 'legacy');
  insert into public.documents (id, url, url_normalized, kind, title, source_id, fetched_at, method, method_version)
  values (v_d1, 'https://p733.test/1', 'https://p733.test/1', 'report', 'P733 one', v_src, now(), 'manual', 'manual@test'),
         (v_d2, 'https://p733.test/2', 'https://p733.test/2', 'report', 'P733 two', v_src, now(), 'manual', 'manual@test'),
         (v_d3, 'https://p733.test/3', 'https://p733.test/3', 'news', 'P733 three', v_src, now(), 'manual', 'manual@test');
  insert into public.ai_calls (purpose, model, prompt_version, status, mock)
  values ('tag_document', 'mock', 'tag@test', 'ok', true) returning id into v_call;

  -- company_evidence: constraints --------------------------------------------
  insert into public.company_evidence (document_id, company_id, category, origin, counted_as, signal, passages, matched_on,
                                       source_id, fetched_at, method, method_version)
  values (v_d1, v_old, 'environment', 'independent', 'wba-food', 'P', array['Kept only on the old row.'], 'slug: old', v_src, now(), 'import', 'x@test'),
         (v_d1, v_old, 'labour', 'independent', 'wba-social', null, array['Old labour passage.'], 'slug: old', v_src, now(), 'import', 'x@test'),
         (v_d2, v_old, 'labour', 'company', 'own-report', null, array['One.', 'Two.'], 'slug: old', v_src, now(), 'import', 'x@test');
  insert into public.company_evidence (document_id, company_id, category, origin, counted_as, passages, matched_on,
                                       source_id, fetched_at, method, method_version)
  values (v_d1, v_new, 'labour', 'independent', 'wba-social', array['Survivor passage.'], 'slug: new', v_src, now(), 'import', 'x@test')
  returning id into v_kept;
  res := res || 'one document is evidence in several categories and for two companies|true|4 rows'::text;

  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d1, v_old, 'labour', 'independent', 's', array['Again.'], 'm', v_src, now(), 'import', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a second row for (document, company, category) is rejected|%s|%s', state = '23505', state);
  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, 'overall', 'independent', 's', array['Text.'], 'm', v_src, now(), 'import', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('evidence for "overall" is rejected|%s|%s', state = '23514', state);
  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, 'labour', 'press', 's', array['Text.'], 'm', v_src, now(), 'import', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an unknown origin is rejected|%s|%s', state = '23514', state);
  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, signal, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, 'labour', 'independent', 's', 'X', array['Text.'], 'm', v_src, now(), 'import', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an unknown signal is rejected|%s|%s', state = '23514', state);
  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, finding, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, 'labour', 'independent', 's', 'grave', array['Text.'], 'm', v_src, now(), 'import', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an unknown finding is rejected|%s|%s', state = '23514', state);
  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, signal, finding, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, 'labour', 'independent', 's', 'P', 'serious', array['Text.'], 'm', v_src, now(), 'import', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a finding beside a signal is rejected|%s|%s', state = '23514', state);
  select count(*) into n from public.rubrics
   where version = 'v2' and published_at is not null and approved_by_owner_at = date '2026-12-22'
     and grade_thresholds = (select grade_thresholds from public.rubrics where version = 'v1');
  res := res || format('rubric v2 is published with v1''s grades|%s|%s', n = 1, n);
  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, 'labour', 'independent', 's', array['Text.'], 'm', v_src, now(), 'ai', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('evidence made by a model is rejected|%s|%s', state = '23514', state);
  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, 'labour', 'independent', 's', '{}', 'm', v_src, now(), 'import', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('evidence with no passage is rejected|%s|%s', state = '23514', state);
  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, 'labour', 'independent', 's', array['Text.', ''], 'm', v_src, now(), 'import', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an empty passage is rejected|%s|%s', state = '23514', state);
  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, 'labour', 'independent', 's', array['1', '2', '3', '4', '5', '6'], 'm', v_src, now(), 'import', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a sixth passage is rejected|%s|%s', state = '23514', state);
  begin
    insert into public.company_evidence (document_id, company_id, category, origin, counted_as, passages, matched_on, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, 'labour', 'independent', 's', array[repeat('x', 2001), repeat('y', 2000)], 'm', v_src, now(), 'import', 'x@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('passages over 4,000 characters together are rejected|%s|%s', state = '23514', state);
  begin
    delete from public.documents where id = v_d1;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a document that is evidence can''t be deleted|%s|%s', state in ('23503', '23001'), state);

  -- article_candidates: constraints ------------------------------------------
  insert into public.article_candidates (document_id, company_id, source_id, fetched_at, method, method_version)
  values (v_d3, v_old, v_src, now(), 'api', 'gdelt@test') returning id into v_cand;
  insert into public.article_candidates (document_id, company_id, source_id, fetched_at, method, method_version)
  values (v_d2, v_old, v_src, now(), 'api', 'gdelt@test'), (v_d2, v_new, v_src, now(), 'api', 'gdelt@test');
  begin
    insert into public.article_candidates (document_id, company_id, source_id, fetched_at, method, method_version)
    values (v_d3, v_old, v_src, now(), 'api', 'gdelt@test');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a second candidate for (document, company) is rejected|%s|%s', state = '23505', state);
  begin
    update public.article_candidates set outcome = 'linked' where id = v_cand;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an outcome without its date is rejected|%s|%s', state = '23514', state);
  begin
    update public.article_candidates set relevance = 0.5 where id = v_cand;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a relevance on an undecided candidate is rejected|%s|%s', state = '23514', state);
  begin
    update public.article_candidates set outcome = 'maybe', decided_at = now() where id = v_cand;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an unknown outcome is rejected|%s|%s', state = '23514', state);
  begin
    update public.article_candidates set outcome = 'not_relevant', decided_at = now(), relevance = 0.1, ai_call_id = v_call
     where id = v_cand;
    update public.article_candidates set outcome = null, decided_at = null, relevance = null, ai_call_id = null where id = v_cand;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a decided candidate keeps its relevance and call|%s|%s', state = 'none', state);

  -- anon --------------------------------------------------------------------
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  foreach t in array array['company_evidence', 'article_candidates'] loop
    begin execute format('select 1 from public.%I limit 1', t); state := 'none'; exception when others then state := sqlstate; end;
    res := res || format('anon cannot read %s|%s|%s', t, state = '42501', state);
  end loop;
  select count(*) into n from public.documents where id in (v_d1, v_d2, v_d3);
  res := res || format('anon sees no document that is only evidence or a candidate|%s|%s rows', n = 0, n);
  select count(*) into n from public.document_entities where document_id in (v_d1, v_d2, v_d3);
  res := res || format('anon sees no article link for a candidate|%s|%s rows', n = 0, n);
  select count(*) into n from public.get_company_articles('rls-p733-old');
  res := res || format('get_company_articles returns no candidate|%s|%s rows', n = 0, n);
  reset role;

  -- a signed-in user ----------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  select (select count(*) from public.company_evidence) + (select count(*) from public.article_candidates) into n;
  res := res || format('a user sees no evidence and no candidate|%s|%s rows', n = 0, n);
  select count(*) into n from public.documents where id in (v_d1, v_d2, v_d3);
  res := res || format('a user sees no document that is only evidence or a candidate|%s|%s rows', n = 0, n);
  begin
    update public.article_candidates set decided_at = now(), outcome = 'linked' where id = v_cand;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a user cannot write a candidate|%s|%s', state = '42501', state);
  reset role;

  -- admin ---------------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  select (select count(*) from public.company_evidence where company_id in (v_old, v_new))
       + (select count(*) from public.article_candidates where company_id in (v_old, v_new)) into n;
  res := res || format('an admin reads both tables|%s|%s rows', n = 7, n);
  begin
    delete from public.company_evidence where company_id = v_old;
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an admin cannot write evidence directly (D-125)|%s|%s', state = '42501', state);
  n := 0;
  foreach t in array array['review', 'waiting', 'rule', 'approved'] loop
    v_json := public.admin_article_links(p_view => t, p_company_id => v_old);
    n := n + (v_json ->> 'total')::bigint;
  end loop;
  res := res || format('admin_article_links lists no candidate in any view|%s|%s links', n = 0, n);
  reset role;

  -- A company merge carries the rows over -------------------------------------
  update public.companies set status = 'merged', merged_into_id = v_new where id = v_old;
  select (select count(*) from public.company_evidence where company_id = v_old)
       + (select count(*) from public.article_candidates where company_id = v_old) into n;
  res := res || format('a merge leaves nothing on the merged company|%s|%s rows', n = 0, n);
  select count(*) into n from public.company_evidence where company_id = v_new;
  res := res || format('the survivor has the evidence of both, once per key|%s|%s rows', n = 3, n);
  select count(*) into n from public.company_evidence where id = v_kept and passages = array['Survivor passage.'];
  res := res || format('where both had the key, the survivor''s row stays|%s|%s rows', n = 1, n);
  select count(*) into n from public.article_candidates where company_id = v_new;
  res := res || format('the survivor has the candidates of both, once per article|%s|%s rows', n = 2, n);

  -- Deleting --------------------------------------------------------------------
  delete from public.documents where id = v_d3;
  select count(*) into n from public.article_candidates where document_id = v_d3;
  res := res || format('a candidate goes with its document|%s|%s rows', n = 0, n);

  select count(*) into n from pg_class
   where oid in ('public.company_evidence'::regclass, 'public.article_candidates'::regclass) and relrowsecurity;
  res := res || format('both tables have RLS enabled|%s|%s', n = 2, n);

  -- sources ---------------------------------------------------------------------
  select count(*) into n from public.sources
   where key = any (v_keys) and verdict = 'use' and enabled and access_method <> 'internal'
     and terms_url is not null and terms_checked_at is not null and attribution_text is not null and sources_md_id is not null;
  res := res || format('every automated evidence source has its row, terms URL and check date|%s|%s of %s', n = cardinality(v_keys), n, cardinality(v_keys));
  select count(*) into n from public.sources where key = 'sarvis-ai' and access_method = 'internal' and enabled;
  res := res || format('facts the AI module makes have a source|%s|%s', n = 1, n);
  select count(*) into n from public.sources where key = 'gdelt' and rate_limit_per_sec = 0.2 and terms_checked_at = '2026-12-15';
  res := res || format('GDELT has the rate P7.4 recorded|%s|%s', n = 1, n);
  select count(*) into n from public.sources where (key, enabled) in (('gdelt', false), ('gdelt-gal', true));
  res := res || format('GDELT''s files are in use in the place of its search|%s|%s of 2', n = 2, n);

  insert into results (check_name, ok, detail)
  select split_part(r, '|', 1), split_part(r, '|', 2)::boolean, split_part(r, '|', 3) from unnest(res) as r;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
