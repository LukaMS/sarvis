-- P5.12 checks for admin_brand_merge_preview and admin_merge_brand (D-136). Run the whole file with
-- the supabase-dev MCP `execute_sql`. One transaction, rolled back; fixtures are under the
-- `fixture` source. Each result must be ok = true.
--
-- Pair 1: "MG Dup" (A) into "MG Brand Co" (B). A has an owner edge to C1 that B also has (closed as
-- a duplicate), a pending licensee edge to C2 (moves), two products (one with a locked brand), a
-- pending brand → company candidate with a queue row, its own queue row, and brand D already merged
-- into it (re-pointed). Pair 2: E (approved owner C2) into B (approved owner C1): E's owner is
-- closed with a warning. Pair 3: F (approved owner C2) into G (no owner): the owner edge moves.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000e101';
  v_user constant uuid := '00000000-0000-4000-8000-00000000e102';
  v_c1 constant uuid := '00000000-0000-4000-8000-0000005f0c01';
  v_c2 constant uuid := '00000000-0000-4000-8000-0000005f0c02';
  v_a constant uuid := '00000000-0000-4000-8000-0000005f0b0a';
  v_b constant uuid := '00000000-0000-4000-8000-0000005f0b0b';
  v_d constant uuid := '00000000-0000-4000-8000-0000005f0b0d';
  v_e constant uuid := '00000000-0000-4000-8000-0000005f0b0e';
  v_f constant uuid := '00000000-0000-4000-8000-0000005f0b0f';
  v_g constant uuid := '00000000-0000-4000-8000-0000005f0b10';
  v_p1 constant uuid := '00000000-0000-4000-8000-0000005f0a01';
  v_p2 constant uuid := '00000000-0000-4000-8000-0000005f0a02';
  v_p3 constant uuid := '00000000-0000-4000-8000-0000005f0a03';
  v_e_a1 constant uuid := '00000000-0000-4000-8000-0000005f0e01';
  v_e_a2 constant uuid := '00000000-0000-4000-8000-0000005f0e02';
  v_e_b1 constant uuid := '00000000-0000-4000-8000-0000005f0e03';
  v_e_e1 constant uuid := '00000000-0000-4000-8000-0000005f0e04';
  v_e_f1 constant uuid := '00000000-0000-4000-8000-0000005f0e05';
  v_src uuid;
  v_cand bigint;
  v_q_brand bigint;
  v_q_cand bigint;
  v_q_edge bigint;
  v_q_moved bigint;
  pv jsonb;
  r jsonb;
  n bigint;
  state text;
  res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'mg-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'mg-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.companies (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_c1, 'mg-company-one', 'MG Company One', v_src, now(), 'api', 'fixture@test'),
         (v_c2, 'mg-company-two', 'MG Company Two', v_src, now(), 'api', 'fixture@test');
  insert into public.brands (id, slug, name, aliases, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_a, 'mg-dup', 'MG Dup', '{"mg-dup","MGB","M.G. Dupe"}', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'),
         (v_b, 'mg-brand-co', 'MG Brand Co', '{MGB}', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'),
         (v_e, 'mg-e', 'MG E', '{}', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'),
         (v_f, 'mg-f', 'MG F', '{}', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test'),
         (v_g, 'mg-g', 'MG G', '{}', 'approved', now(), 'auto', v_src, now(), 'api', 'fixture@test');
  insert into public.brands (id, slug, name, status, merged_into_id, source_id, fetched_at, method, method_version)
  values (v_d, 'mg-d', 'MG D', 'merged', v_a, v_src, now(), 'api', 'fixture@test');

  insert into public.brand_ownership (id, brand_id, company_id, relation, review_status, reviewed_at, decision_method, source_id, source_url, fetched_at, method, method_version)
  values (v_e_a1, v_a, v_c1, 'owner', 'approved', now(), 'auto', v_src, 'https://example.org/a1', now(), 'api', 'fixture@test'),
         (v_e_b1, v_b, v_c1, 'owner', 'approved', now(), 'auto', v_src, 'https://example.org/b1', now(), 'api', 'fixture@test'),
         (v_e_e1, v_e, v_c2, 'owner', 'approved', now(), 'auto', v_src, 'https://example.org/e1', now(), 'api', 'fixture@test'),
         (v_e_f1, v_f, v_c2, 'owner', 'approved', now(), 'auto', v_src, 'https://example.org/f1', now(), 'api', 'fixture@test');
  insert into public.brand_ownership (id, brand_id, company_id, relation, source_id, source_url, fetched_at, method, method_version)
  values (v_e_a2, v_a, v_c2, 'licensee', v_src, 'https://example.org/a2', now(), 'api', 'fixture@test');

  insert into public.products (id, external_id, name, brand_id, locked_fields, source_id, fetched_at, method, method_version)
  values (v_p1, 'mg-1', 'MG Product One', v_a, '{}', v_src, now(), 'api', 'fixture@test'),
         (v_p2, 'mg-2', 'MG Product Two', v_a, '{brand_id}', v_src, now(), 'api', 'fixture@test'),
         (v_p3, 'mg-3', 'MG Product Three', v_b, '{}', v_src, now(), 'api', 'fixture@test');

  insert into public.match_candidates (kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method, match_method_version)
  values ('brand_company', 'brands', v_a, 'companies', v_c2, 0.5, 'trigram', 'mg-test@1')
  returning id into v_cand;
  insert into public.review_queue (item_type, item_table, item_id) values ('brand', 'brands', v_a::text)
  returning id into v_q_brand;
  insert into public.review_queue (item_type, item_table, item_id) values ('match_candidate', 'match_candidates', v_cand::text)
  returning id into v_q_cand;
  insert into public.review_queue (item_type, item_table, item_id) values ('brand_ownership', 'brand_ownership', v_e_a1::text)
  returning id into v_q_edge;
  insert into public.review_queue (item_type, item_table, item_id) values ('brand_ownership', 'brand_ownership', v_e_a2::text)
  returning id into v_q_moved;

  -- Refused callers
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin perform public.admin_merge_brand(v_a, v_b); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('anon can''t merge|%s|%s', state = '42501', state);
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  begin perform public.admin_brand_merge_preview(v_a, v_b); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t preview a merge|%s|%s', state = '42501', state);
  begin perform public.admin_merge_brand(v_a, v_b); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t merge|%s|%s', state = '42501', state);
  reset role;

  -- The admin
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  begin perform public.admin_merge_brand(v_a, v_a); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a brand can''t merge into itself|%s|%s', state = '22023', state);
  begin perform public.admin_merge_brand(v_a, v_d); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('nothing merges into a merged brand|%s|%s', state = '55000', state);
  begin perform public.admin_merge_brand(v_a, v_b, 'not a url'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a bad citation is refused|%s|%s', state = '22023', state);

  -- Preview
  pv := public.admin_brand_merge_preview(v_a, v_b);
  res := res || format('the preview counts 2 products, 1 locked|%s|%s',
    (pv ->> 'products')::int = 2 and (pv ->> 'products_locked')::int = 1, pv);
  res := res || format('the preview adds only the new spellings|%s|%s',
    pv -> 'aliases_added' = '["MG Dup", "M.G. Dupe"]'::jsonb, pv -> 'aliases_added');
  res := res || format('the preview closes the duplicate edge and moves the licensee|%s|%s',
    (select bool_and(case x ->> 'id' when v_e_a1::text then x ->> 'action' = 'close'
                                     when v_e_a2::text then x ->> 'action' = 'move' end)
          and count(*) = 2 from jsonb_array_elements(pv -> 'edges') x), pv -> 'edges');
  res := res || format('the preview counts the candidate, 3 queue rows and 1 redirect|%s|%s',
    (pv ->> 'candidates')::int = 1 and (pv ->> 'queue_rows')::int = 3 and (pv ->> 'redirected_brands')::int = 1, pv);
  res := res || format('the preview writes nothing|%s|%s',
    (select status = 'active' from public.brands where id = v_a)
    and (select count(*) = 2 from public.products where brand_id = v_a)
    and not exists (select 1 from public.audit_log where row_id = v_a::text), '');

  -- Merge
  r := public.admin_merge_brand(v_a, v_b, 'https://example.org/same-brand', 'one brand, two rows');
  res := res || format('the merge reports what the preview said|%s|%s',
    (r - 'changed' - 'table' - 'id' - 'audit_id') = pv, r);
  -- What brand-fix's mergeBrand writes for {brand: mg-dup, into: mg-brand-co}
  res := res || format('the duplicate is merged into the survivor, as brand-fix sets it|%s|%s',
    (select status = 'merged' and merged_into_id = v_b from public.brands where id = v_a), '');
  res := res || format('the products move, the lock stays|%s|%s',
    (select count(*) = 3 from public.products where brand_id = v_b)
    and (select 'brand_id' = any (locked_fields) from public.products where id = v_p2), '');
  res := res || format('the survivor answers to the duplicate''s names, aliases locked|%s|%s',
    (select aliases = '{MGB,"MG Dup","M.G. Dupe"}' and 'aliases' = any (locked_fields) from public.brands where id = v_b),
    (select aliases from public.brands where id = v_b));
  res := res || format('the duplicate owner edge is superseded, kept, decided by the admin|%s|%s',
    (select brand_id = v_a and review_status = 'superseded' and reviewed_by = v_admin and decision_method = 'admin'
       from public.brand_ownership where id = v_e_a1), '');
  res := res || format('the licensee edge moved and stays pending|%s|%s',
    (select brand_id = v_b and review_status = 'pending' from public.brand_ownership where id = v_e_a2), '');
  res := res || format('the survivor keeps one current owner|%s|%s',
    (select count(*) = 1 from public.brand_ownership where brand_id = v_b and relation = 'owner' and review_status = 'approved'), '');
  res := res || format('the candidate is superseded|%s|%s',
    (select status = 'superseded' and decided_by = v_admin from public.match_candidates where id = v_cand), '');
  res := res || format('queue rows of the brand, candidate and closed edge are dismissed; the moved edge''s stays open|%s|%s',
    (select count(*) = 3 from public.review_queue where id in (v_q_brand, v_q_cand, v_q_edge) and status = 'dismissed' and resolved_by = v_admin)
    and (select status = 'open' from public.review_queue where id = v_q_moved), '');
  res := res || format('a brand merged into the duplicate now points at the survivor|%s|%s',
    (select merged_into_id = v_b from public.brands where id = v_d), '');
  select count(*) into n from public.audit_log
   where table_name = 'brands' and row_id = v_a::text and action = 'merge' and actor_id = v_admin
     and note = 'one brand, two rows' and changes ->> 'source_url' = 'https://example.org/same-brand'
     and (changes ->> 'products')::int = 2 and jsonb_array_length(changes -> 'product_ids') = 2;
  res := res || format('one merge audit row on the duplicate|%s|%s', n = 1, n);
  select count(*) into n from public.audit_log
   where (table_name = 'brands' and row_id = v_b::text and changes ? 'aliases')
      or (table_name = 'brand_ownership' and row_id in (v_e_a1::text, v_e_a2::text));
  res := res || format('audit rows on the survivor and both edges|%s|%s', n = 3, n);

  -- A second merge
  begin perform public.admin_merge_brand(v_a, v_b); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a second merge is refused|%s|%s', state = '55000', state);
  begin perform public.admin_brand_merge_preview(v_a, v_g); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a merged brand can''t be previewed into another|%s|%s', state = '55000', state);

  -- Pair 2: conflicting current owners
  pv := public.admin_brand_merge_preview(v_e, v_b);
  res := res || format('a conflicting owner is closed with a warning|%s|%s',
    pv -> 'edges' -> 0 ->> 'action' = 'close' and jsonb_array_length(pv -> 'warnings') = 1, pv);
  r := public.admin_merge_brand(v_e, v_b);
  res := res || format('the survivor keeps its owner|%s|%s',
    (select company_id = v_c1 from public.brand_ownership where brand_id = v_b and relation = 'owner' and review_status = 'approved')
    and (select review_status = 'superseded' from public.brand_ownership where id = v_e_e1), '');

  -- Pair 3: the survivor has no owner
  r := public.admin_merge_brand(v_f, v_g);
  res := res || format('the owner edge moves to an ownerless survivor|%s|%s',
    (select brand_id = v_g and review_status = 'approved' from public.brand_ownership where id = v_e_f1),
    r -> 'edges');
  reset role;

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, left(detail, 300) as detail from results order by n;

rollback;
