-- P7.13 Article review: the read and the decision RPCs (D-181).
-- One transaction, rolled back. Every row of the last select must be ok. Run with `npm run test:sql`.
-- Every row decided here is a fixture under the `fixture` source (slugs `zar-`).
--
-- Links (company A owns brand B; company C stands alone; brand N has no owner):
--   bad     A, bad, pending, queued          approved
--   good    B, good, pending, queued         rejected
--   retag   A, neutral, pending, queued      retagged to bad, labour
--   wait    A, neutral, pending, not queued  the "waiting" view
--   rule    A, neutral, shown by the rule    hidden
--   rule2   C, neutral, shown by the rule    approved by hand (kept)
--   b1, b2  N, bad, pending                  a batch, first together with a decided link

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

create function pg_temp.mk_link(p_n integer, p_title text, p_publisher text, p_at timestamptz, p_company uuid,
                                p_brand uuid, p_stance text, p_auto boolean, p_queue boolean)
returns bigint language plpgsql as $$
declare
  v_src uuid := (select id from public.sources where key = 'fixture');
  v_doc uuid;
  v_id bigint;
begin
  insert into public.documents (url, url_normalized, kind, title, publisher, domain, published_at, source_id, fetched_at, method, method_version)
  values ('https://example.org/zar' || p_n, 'https://example.org/zar' || p_n, 'news', p_title, p_publisher,
          'example.org', p_at, v_src, now(), 'api', 'gdelt@test')
  returning id into v_doc;
  insert into public.document_entities
    (document_id, company_id, brand_id, relevance, stance, categories, model, review_status, reviewed_at,
     decision_method, source_id, fetched_at, method, method_version)
  values (v_doc, p_company, p_brand, 0.9, p_stance, array['environment'], 'test/model',
          case when p_auto then 'approved' else 'pending' end, case when p_auto then now() end,
          case when p_auto then 'auto' end, v_src, now(), 'ai', 'tag-document-v1')
  returning id into v_id;
  if p_queue then
    insert into public.review_queue (item_type, item_table, item_id, reason)
    values ('document_entity', 'document_entities', v_id::text, 'zar: tagged article');
  end if;
  return v_id;
end;
$$;

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000a7b1';
  v_user constant uuid := '00000000-0000-4000-8000-00000000a7b2';
  v_a constant uuid := '00000000-0000-4000-8000-000000713011';
  v_c constant uuid := '00000000-0000-4000-8000-000000713012';
  v_b constant uuid := '00000000-0000-4000-8000-000000713021';
  v_n constant uuid := '00000000-0000-4000-8000-000000713022';
  v_src uuid;
  l_bad bigint; l_good bigint; l_retag bigint; l_wait bigint; l_rule bigint; l_rule2 bigint; l_b1 bigint; l_b2 bigint;
  res text[] := '{}';
  r jsonb;
  e public.document_entities;
  state text;
  msg text;
  n integer;
  m integer;
  v_role text;
  v_call text;
  v_calls text[];
  v_bad text[];
  v_before text;
  v_after text;
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'article-review-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'article-review-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.companies (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_a, 'zar-a', 'Zar Alpha', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
         (v_c, 'zar-c', 'Zar Gamma', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');
  insert into public.brands (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_b, 'zar-b', 'Zar Beta', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
         (v_n, 'zar-n', 'Zar Orphan', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');
  insert into public.brand_ownership (brand_id, company_id, relation, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_b, v_a, 'owner', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');

  l_bad := pg_temp.mk_link(1, 'Zar bad', 'Zar Times', '2026-12-01', v_a, null, 'bad', false, true);
  l_good := pg_temp.mk_link(2, 'Zar good', 'Zar Post', '2026-12-03', null, v_b, 'good', false, true);
  l_retag := pg_temp.mk_link(3, 'Zar retag', 'Zar Times', '2026-12-02', v_a, null, 'neutral', false, true);
  l_wait := pg_temp.mk_link(4, 'Zar wait', 'Zar Blog', '2026-12-04', v_a, null, 'neutral', false, false);
  l_rule := pg_temp.mk_link(5, 'Zar rule', 'Zar Times', '2026-11-01', v_a, null, 'neutral', true, false);
  l_rule2 := pg_temp.mk_link(6, 'Zar rule two', 'Zar Post', '2026-11-02', v_c, null, 'neutral', true, false);
  l_b1 := pg_temp.mk_link(7, 'Zar batch one', 'Zar Times', '2026-12-10', null, v_n, 'bad', false, true);
  l_b2 := pg_temp.mk_link(8, 'Zar batch two', 'Zar Times', '2026-12-09', null, v_n, 'bad', false, true);

  -- anon and a signed-in user: every RPC refused, nothing changed ------------------------------
  v_calls := array[
    'select public.admin_article_links()',
    format('select public.admin_review_articles(array[%s]::bigint[], %L)', l_bad, 'approve'),
    format('select public.admin_review_articles(array[%s]::bigint[], %L)', l_rule, 'hide'),
    format('select public.admin_retag_article(%s, %L)', l_retag, 'bad')];
  v_before := (select string_agg(x.id || x.review_status || x.stance, ',' order by x.id) from public.document_entities x)
    || (select count(*) from public.audit_log) || (select count(*) from public.review_queue where status = 'open');
  foreach v_role in array array['anon', 'authenticated'] loop
    v_bad := '{}';
    perform set_config('request.jwt.claims', case v_role when 'anon' then '{"role":"anon"}'
      else json_build_object('sub', v_user, 'role', 'authenticated')::text end, true);
    foreach v_call in array v_calls loop
      execute format('set local role %I', v_role);
      begin
        execute v_call;
        state := 'none';
      exception when others then state := sqlstate; end;
      reset role;
      if state <> '42501' then v_bad := v_bad || (v_call || ' gave ' || state); end if;
    end loop;
    res := res || format('%s: every article RPC is refused (42501)|%s|%s',
      case v_role when 'anon' then 'anon' else 'a signed-in user' end, cardinality(v_bad) = 0, array_to_string(v_bad, '; '));
  end loop;
  v_after := (select string_agg(x.id || x.review_status || x.stance, ',' order by x.id) from public.document_entities x)
    || (select count(*) from public.audit_log) || (select count(*) from public.review_queue where status = 'open');
  res := res || format('the refused calls changed nothing|%s|', v_before = v_after);

  -- As the admin ------------------------------------------------------------------------------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- Read
  r := public.admin_article_links('review', null, null, null, null, 'zar');
  res := res || format('read: tagged and queued links by company, newest first|%s|%s',
    (select jsonb_agg(x -> 'id') from jsonb_array_elements(r -> 'rows') x) = to_jsonb(array[l_b1, l_b2, l_good, l_retag, l_bad])
      and (r ->> 'total')::int = 5,
    (select jsonb_agg(x -> 'headline') from jsonb_array_elements(r -> 'rows') x));
  res := res || format('read: the counts per view|%s|%s',
    r -> 'by_view' = '{"review": 5, "waiting": 1, "rule": 2}', r -> 'by_view');
  r := r -> 'rows' -> 2;
  res := res || format('read: a brand''s link carries the brand, its owner and the tags|%s|%s',
    r #>> '{brand,slug}' = 'zar-b' and r #>> '{company,slug}' = 'zar-a' and r ->> 'publisher' = 'Zar Post'
      and r ->> 'stance' = 'good' and (r ->> 'relevance')::numeric = 0.9 and r -> 'categories' = '["environment"]'
      and r ->> 'model' = 'test/model' and r ->> 'url' = 'https://example.org/zar2'
      and (r ->> 'shown_by_rule')::boolean = false and (r ->> 'published_at')::timestamptz = '2026-12-03', r);
  r := public.admin_article_links('review', 'bad', 'Zar Times', v_a);
  res := res || format('read: stance, publisher and company filters combine|%s|%s',
    (r ->> 'total')::int = 1 and (r #>> '{rows,0,id}')::bigint = l_bad and r #>> '{subject,name}' = 'Zar Alpha', r ->> 'total');
  r := public.admin_article_links('review', null, null, null, v_n, null, 1, 1);
  res := res || format('read: the brand filter and paging|%s|%s',
    (r ->> 'total')::int = 2 and jsonb_array_length(r -> 'rows') = 1 and (r #>> '{rows,0,id}')::bigint = l_b2, r ->> 'total');
  r := public.admin_article_links('rule', null, null, null, null, 'zar');
  res := res || format('read: the links shown by the rule|%s|%s',
    (r ->> 'total')::int = 2 and (select bool_and((x ->> 'shown_by_rule')::boolean) from jsonb_array_elements(r -> 'rows') x)
      and r -> 'publishers' = '[{"n": 1, "publisher": "Zar Post"}, {"n": 1, "publisher": "Zar Times"}]', r -> 'publishers');
  begin
    perform public.admin_article_links('nope');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('read: an unknown view is refused|%s|%s', state = '22023', state);

  -- The queue groups the links under their company or brand
  r := public.admin_review_queue('document_entity', null, 'zar', 25, 0);
  res := res || format('queue: article rows grouped by company and brand|%s|%s',
    (r ->> 'total')::int = 3
      and (select jsonb_object_agg(x ->> 'name', x ->> 'kind' || ' ' || (x ->> 'open_rows')) from jsonb_array_elements(r -> 'rows') x)
        = '{"Zar Alpha": "company 2", "Zar Beta": "brand 1", "Zar Orphan": "brand 2"}',
    (select jsonb_object_agg(x ->> 'name', x ->> 'kind' || ' ' || (x ->> 'open_rows')) from jsonb_array_elements(r -> 'rows') x));

  -- Bad arguments
  v_bad := '{}';
  foreach v_call in array array[
    'select public.admin_review_articles(array[]::bigint[], ''approve'')',
    'select public.admin_review_articles(null, ''approve'')',
    'select public.admin_review_articles((select array_agg(x) from generate_series(1, 101) x), ''approve'')',
    format('select public.admin_review_articles(array[%s]::bigint[], ''maybe'')', l_bad),
    format('select public.admin_retag_article(%s, ''awful'')', l_bad),
    format('select public.admin_retag_article(%s, null, array[''weather''])', l_bad),
    format('select public.admin_retag_article(%s, null, array[null]::text[])', l_bad)] loop
    begin
      execute v_call;
      state := 'none';
    exception when others then state := sqlstate; end;
    if state <> '22023' then v_bad := v_bad || (v_call || ' gave ' || state); end if;
  end loop;
  begin
    perform public.admin_review_articles(array[l_bad, 0], 'approve');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('bad arguments are refused, and an unknown id refuses the batch|%s|%s',
    cardinality(v_bad) = 0 and state = 'P0002'
      and (select review_status from public.document_entities where id = l_bad) = 'pending', array_to_string(v_bad, '; ') || state);

  -- Approve
  r := public.admin_review_articles(array[l_bad], 'approve', 'Relevant');
  select * into e from public.document_entities where id = l_bad;
  res := res || format('approve: shown, with the admin as reviewer|%s|%s',
    (r ->> 'changed')::boolean and e.review_status = 'approved' and e.reviewed_by = v_admin and e.decision_method = 'admin'
      and e.stance = 'bad' and e.method = 'ai', e.review_status);
  select count(*) into n from public.review_queue
   where item_table = 'document_entities' and item_id = l_bad::text and status = 'done' and resolved_by = v_admin;
  select count(*) into m from public.audit_log
   where table_name = 'document_entities' and row_id = l_bad::text and action = 'review' and note = 'Relevant'
     and changes ->> 'decision' = 'approve' and changes -> 'review_status' = '["pending", "approved"]'
     and changes ->> 'company_id' = v_a::text;
  res := res || format('approve: the queue row is resolved and one audit row written|%s|%s queue, %s audit', n = 1 and m = 1, n, m);
  r := public.admin_review_articles(array[l_bad, l_bad], 'approve');
  res := res || format('approve: a second approve changes nothing|%s|%s',
    not (r ->> 'changed')::boolean and (r ->> 'unchanged')::int = 1, r);
  begin
    perform public.admin_review_articles(array[l_bad], 'reject');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('reject: refused for a shown link (hide it)|%s|%s', state = '55000', state);

  -- Reject
  r := public.admin_review_articles(array[l_good], 'reject', 'Another company');
  select * into e from public.document_entities where id = l_good;
  select count(*) into m from public.audit_log
   where table_name = 'document_entities' and row_id = l_good::text and note = 'Another company'
     and changes ->> 'decision' = 'reject' and changes -> 'review_status' = '["pending", "rejected"]';
  res := res || format('reject: rejected, queue resolved, one audit row|%s|%s, %s audit',
    e.review_status = 'rejected' and e.reviewed_by = v_admin and m = 1 and jsonb_array_length(r -> 'resolved_queue_ids') = 1,
    e.review_status, m);

  -- Retag
  r := public.admin_retag_article(l_retag, 'bad', array['human_rights', 'labour', 'labour'], 'It is about a strike');
  select * into e from public.document_entities where id = l_retag;
  res := res || format('retag: the new tags are shown, as a person''s|%s|%s %s',
    e.review_status = 'approved' and e.decision_method = 'admin' and e.reviewed_by = v_admin and e.stance = 'bad'
      and e.categories = array['labour', 'human_rights'] and e.method = 'manual'
      and e.method_version = 'admin-article-review@1.0.0' and e.model = 'test/model', e.stance, e.categories);
  select count(*) into m from public.audit_log
   where table_name = 'document_entities' and row_id = l_retag::text and note = 'It is about a strike'
     and changes ->> 'decision' = 'retag' and changes -> 'stance' = '["neutral", "bad"]'
     and changes -> 'categories' = '[["environment"], ["labour", "human_rights"]]' and changes -> 'method' = '["ai", "manual"]'
     and jsonb_array_length(changes -> 'resolved_queue_ids') = 1;
  res := res || format('retag: one audit row with the old and new tags|%s|%s', m = 1, m);
  r := public.admin_retag_article(l_retag, 'bad', array['labour', 'human_rights']);
  res := res || format('retag: the same tags again change nothing|%s|%s', not (r ->> 'changed')::boolean, r);
  r := public.admin_retag_article(l_bad, null, array[]::text[]);
  select * into e from public.document_entities where id = l_bad;
  res := res || format('retag: a shown link''s categories can be cleared, its stance kept|%s|%s',
    e.stance = 'bad' and e.categories = '{}' and e.method = 'manual', e.categories);
  begin
    perform public.admin_retag_article(l_good, 'bad');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('retag: refused for a rejected link|%s|%s', state = '55000', state);

  -- Hide a link the rule showed: anon saw it, and never does again
  begin
    perform public.admin_review_articles(array[l_wait], 'hide');
    state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('hide: refused for a link that isn''t shown|%s|%s', state = '55000', state);
  reset role;
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from public.document_entities where id = l_rule;
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  r := public.admin_review_articles(array[l_rule], 'hide', 'Off topic');
  select * into e from public.document_entities where id = l_rule;
  select count(*) into m from public.audit_log
   where table_name = 'document_entities' and row_id = l_rule::text and note = 'Off topic'
     and changes ->> 'decision' = 'hide' and changes -> 'review_status' = '["approved", "rejected"]'
     and changes -> 'decision_method' = '["auto", "admin"]';
  res := res || format('hide: rejected by the admin, one audit row|%s|%s, %s audit',
    n = 1 and e.review_status = 'rejected' and e.reviewed_by = v_admin and e.decision_method = 'admin' and m = 1, e.review_status, m);
  v_bad := '{}';
  foreach v_call in array array[
    format('select public.admin_review_articles(array[%s]::bigint[], ''approve'')', l_rule),
    format('select public.admin_retag_article(%s, ''good'')', l_rule)] loop
    begin
      execute v_call;
      state := 'none';
    exception when others then state := sqlstate; end;
    if state <> '55000' then v_bad := v_bad || (v_call || ' gave ' || state); end if;
  end loop;
  r := public.admin_review_articles(array[l_rule], 'hide');
  res := res || format('hide: it can''t be shown again, and a second hide changes nothing|%s|%s',
    cardinality(v_bad) = 0 and not (r ->> 'changed')::boolean, array_to_string(v_bad, '; '));
  reset role;
  -- What the rule and the tagging job may touch is `pending`; an import of the same link conflicts on its key.
  update public.document_entities set review_status = 'approved', reviewed_at = now(), decision_method = 'auto'
   where company_id = v_a and stance = 'neutral' and review_status = 'pending';
  insert into public.document_entities
    (document_id, company_id, relevance, stance, model, source_id, fetched_at, method, method_version)
  select document_id, company_id, 1, 'neutral', 'test/model', source_id, now(), 'ai', 'tag-document-v2'
    from public.document_entities where id = l_rule
  on conflict (document_id, company_id, brand_id) do nothing;
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from public.document_entities where id = l_rule;
  select count(*) into m from public.documents where url = 'https://example.org/zar5';
  reset role;
  res := res || format('hide: after the rule and the job run again, anon sees neither the link nor its document|%s|%s, %s', n = 0 and m = 0, n, m);

  -- Approve a link the rule showed: it becomes the admin's
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  r := public.admin_review_articles(array[l_rule2], 'approve');
  select * into e from public.document_entities where id = l_rule2;
  res := res || format('approve: a link the rule showed becomes a person''s decision|%s|%s',
    (r ->> 'changed')::boolean and e.review_status = 'approved' and e.decision_method = 'admin' and e.reviewed_by = v_admin, e.decision_method);

  -- A batch is all or nothing
  begin
    perform public.admin_review_articles(array[l_b1, l_b2, l_good], 'approve');
    state := 'none';
  exception when others then
    state := sqlstate;
    msg := sqlerrm;
  end;
  select count(*) into n from public.document_entities where id in (l_b1, l_b2) and review_status = 'pending';
  res := res || format('batch: one decided link refuses the whole batch and is named|%s|%s, %s pending',
    state = '55000' and n = 2 and msg like '%Zar good%', msg, n);
  r := public.admin_review_articles(array[l_b2, l_b1], 'reject', 'Same story');
  select count(*) into n from public.document_entities where id in (l_b1, l_b2) and review_status = 'rejected';
  select count(*) into m from public.audit_log
   where table_name = 'document_entities' and row_id in (l_b1::text, l_b2::text) and note = 'Same story';
  res := res || format('batch: both rejected with an audit row each|%s|%s rows, %s audit',
    n = 2 and m = 2 and r -> 'changed_ids' = to_jsonb(array[l_b1, l_b2]), n, m);

  select count(*), count(*) filter (where actor_id = v_admin) into n, m from public.audit_log
   where at = now() and table_name = 'document_entities';
  res := res || format('every audit row has the admin as actor|%s|%s of %s', n = m and n = 8, m, n);
  reset role;

  -- A queue row whose link is gone doesn't break the queue
  delete from public.document_entities where id = l_wait;
  insert into public.review_queue (item_type, item_table, item_id, reason)
  values ('document_entity', 'document_entities', l_wait::text, 'zar: gone');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  r := public.admin_review_queue('document_entity', null, null, 100, 0);
  reset role;
  res := res || format('queue: a row whose link was deleted is listed as other|%s|%s',
    exists (select 1 from jsonb_array_elements(r -> 'rows') x where x ->> 'kind' = 'other' and x ->> 'id' = l_wait::text), r ->> 'total');

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
