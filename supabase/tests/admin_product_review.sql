-- P5.7 checks for admin_review_legacy_fact on product_features / transparency_steps and for
-- admin_product_review. P5B.18: the product's certification queue rows show in the review and are
-- decided with the entry RPCs (cite and approve, retract). Run the whole file with the supabase-dev MCP `execute_sql`. One
-- transaction, rolled back; fixtures are under the `fixture` source. Each result must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000d001';
  v_user constant uuid := '00000000-0000-4000-8000-00000000d002';
  v_p1 constant uuid := '00000000-0000-4000-8000-0000005d0001';
  v_f1 constant uuid := '00000000-0000-4000-8000-0000005d0f01';
  v_f2 constant uuid := '00000000-0000-4000-8000-0000005d0f02';
  v_s1 constant uuid := '00000000-0000-4000-8000-0000005d0a01';
  v_c1 constant uuid := '00000000-0000-4000-8000-0000005d0c01';
  v_c2 constant uuid := '00000000-0000-4000-8000-0000005d0c02';
  v_src uuid;
  r jsonb;
  r2 jsonb;
  n bigint;
  state text;
  res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'pr-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'pr-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.products (id, external_id, name, gtin, source_id, fetched_at, method, method_version)
  values (v_p1, 'pr-1', 'PR Product One', '04006381333931', v_src, now(), 'legacy-import', 'fixture@test');
  insert into public.product_features (id, product_id, icon, title, sort_order, source_id, fetched_at, method, method_version)
  values (v_f1, v_p1, 'leaf', 'PR feature 1', 0, v_src, now(), 'legacy-import', 'fixture@test'),
         (v_f2, v_p1, 'leaf', 'PR feature 2', 1, v_src, now(), 'legacy-import', 'fixture@test');
  insert into public.transparency_steps (id, product_id, step, title, source_id, fetched_at, method, method_version)
  values (v_s1, v_p1, 'sourcing', 'PR step 1', v_src, now(), 'legacy-import', 'fixture@test');
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('legacy_fact', 'products', v_p1::text, 50, 'pr: product'),
         ('legacy_fact', 'product_features', v_f1::text, 50, 'pr: feature 1'),
         ('legacy_fact', 'product_features', v_f2::text, 50, 'pr: feature 2'),
         ('legacy_fact', 'transparency_steps', v_s1::text, 50, 'pr: step');
  insert into public.certifications (id, product_id, scheme, review_status, source_id, fetched_at, method, method_version)
  values (v_c1, v_p1, 'fairtrade', 'pending', v_src, now(), 'legacy-import', 'fixture@test'),
         (v_c2, v_p1, 'rspo', 'pending', v_src, now(), 'legacy-import', 'fixture@test');
  insert into public.review_queue (item_type, item_table, item_id, priority, reason)
  values ('legacy_fact', 'certifications', v_c1::text, 50, 'pr: cert 1'),
         ('legacy_fact', 'certifications', v_c2::text, 50, 'pr: cert 2');

  -- Refused callers
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin perform public.admin_product_review(v_p1); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('anon can''t read the product review|%s|%s', state = '42501', state);
  begin perform public.admin_review_legacy_fact('product_features', v_f1, 'dismiss', 'x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('anon can''t decide a feature|%s|%s', state = '42501', state);
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  begin perform public.admin_product_review(v_p1); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t read the product review|%s|%s', state = '42501', state);
  begin perform public.admin_review_legacy_fact('transparency_steps', v_s1, 'dismiss', 'x'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t decide a step|%s|%s', state = '42501', state);
  reset role;

  -- The admin
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  r := public.admin_product_review(v_p1);
  res := res || format('review: the product, 2 features, 1 step, 6 open queue rows (2 certifications)|%s|%s/%s/%s',
    r -> 'product' ->> 'name' = 'PR Product One' and r -> 'product' ->> 'source_key' = 'fixture'
      and jsonb_array_length(r -> 'features') = 2 and jsonb_array_length(r -> 'steps') = 1
      and jsonb_array_length(r -> 'queue') = 6
      and (select count(*) from jsonb_array_elements(r -> 'queue') x where x ->> 'item_table' = 'certifications') = 2
      and (select bool_and((x ->> 'queue_id') is not null) from jsonb_array_elements(r -> 'features') x),
    jsonb_array_length(r -> 'features'), jsonb_array_length(r -> 'steps'), jsonb_array_length(r -> 'queue'));
  begin perform public.admin_product_review('00000000-0000-4000-8000-0000005d00ff'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an unknown product is refused|%s|%s', state = 'P0002', state);

  begin perform public.admin_review_legacy_fact('product_features', v_f1, 'dismiss', ' '); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a note is required|%s|%s', state = '22023', state);

  r := public.admin_review_legacy_fact('product_features', v_f1, 'dismiss', 'not true');
  res := res || format('dismissing a feature rejects it, records the admin and resolves its row|%s|%s',
    (r ->> 'changed')::boolean
      and (select review_status = 'rejected' and reviewed_by = v_admin and decision_method = 'admin' from public.product_features where id = v_f1)
      and (select status = 'dismissed' and resolved_by = v_admin from public.review_queue where item_id = v_f1::text and item_table = 'product_features'), r);
  select count(*) into n from public.audit_log where table_name = 'product_features' and row_id = v_f1::text and actor_id = v_admin and note = 'not true';
  res := res || format('and writes one audit row|%s|%s', n = 1, n);
  r2 := public.admin_review_legacy_fact('product_features', v_f1, 'dismiss', 'again');
  res := res || format('a repeat changes nothing|%s|%s', not (r2 ->> 'changed')::boolean, r2);
  begin perform public.admin_review_legacy_fact('product_features', v_f1, 'approve', 'changed my mind'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a dismissed feature can''t be approved|%s|%s', state = '55000', state);

  r := public.admin_review_legacy_fact('transparency_steps', v_s1, 'approve', 'checked');
  res := res || format('approving a step approves it and marks its row done|%s|%s',
    (select review_status = 'approved' from public.transparency_steps where id = v_s1)
      and (select status = 'done' from public.review_queue where item_id = v_s1::text and item_table = 'transparency_steps'), r);

  r := public.admin_review_entity('products', v_p1, 'approve', 'looks right');
  res := res || format('the product can be approved|%s|%s',
    (select review_status = 'approved' from public.products where id = v_p1)
      and (select status = 'done' from public.review_queue where item_id = v_p1::text and item_table = 'products'), r);
  -- Certifications: cite and approve one, retract (dismiss) the other.
  r := public.admin_save_certification(v_c1, null, null, '{}', 'https://www.fairtrade.ca/pr-product', current_date);
  res := res || format('cite and approve: the certification is approved with a document and its row done|%s|%s',
    (select review_status = 'approved' and document_id is not null from public.certifications where id = v_c1)
      and (select status = 'done' from public.review_queue where item_id = v_c1::text and item_table = 'certifications'), r);
  r := public.admin_retract_entry('certifications', v_c2, 'no evidence');
  res := res || format('retract: the certification is rejected and its row dismissed|%s|%s',
    (select review_status = 'rejected' from public.certifications where id = v_c2)
      and (select status = 'dismissed' from public.review_queue where item_id = v_c2::text and item_table = 'certifications'), r);
  r := public.admin_product_review(v_p1);
  res := res || format('review after: 1 open queue row left (the second feature)|%s|%s', jsonb_array_length(r -> 'queue') = 1, jsonb_array_length(r -> 'queue'));
  reset role;

  -- What anon sees
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from public.product_features where id in (v_f1, v_f2);
  res := res || format('anon sees neither the dismissed nor the pending feature|%s|%s rows', n = 0, n);
  select count(*) into n from public.transparency_steps where id = v_s1;
  res := res || format('anon sees the approved step|%s|%s rows', n = 1, n);
  select count(*) into n from public.get_product(v_p1);
  res := res || format('anon gets the approved product through get_product|%s|%s rows', n = 1, n);
  reset role;

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
