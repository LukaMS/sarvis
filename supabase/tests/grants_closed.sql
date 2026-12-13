-- P5B.6: what anon, a user and an admin can reach is what the migrations say.
-- One transaction, rolled back. The last select lists every check; each must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000d101';
  v_user constant uuid := '00000000-0000-4000-8000-00000000d102';
  v_src uuid;
  v_avoid uuid;
  v_store uuid;
  v_hidden uuid;
  v_shown uuid;
  n int;
  state text;
  res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'grants-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'grants-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;

  select id into v_avoid from public.sources where verdict = 'avoid' limit 1;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.stores (slug, name, province, status, source_id, fetched_at, method, method_version)
  values ('grants-store', 'Grants Store', 'ON', 'active', v_src, now(), 'manual', 'manual@test')
  returning id into v_store;

  insert into public.products (external_id, name, source_id, fetched_at, method, method_version)
  values ('grants-hidden', 'Grants Hidden', v_src, now(), 'manual', 'manual@test')
  returning id into v_hidden;
  insert into public.products (external_id, name, source_id, fetched_at, method, method_version,
                               review_status, reviewed_at, decision_method)
  values ('grants-shown', 'Grants Shown', v_src, now(), 'manual', 'manual@test', 'approved', now(), 'legacy')
  returning id into v_shown;

  insert into public.product_identifiers (product_id, scheme, value, source_id, fetched_at, method, method_version)
  values (v_hidden, 'plu', '90001', v_src, now(), 'manual', 'manual@test'),
         (v_shown, 'plu', '90002', v_src, now(), 'manual', 'manual@test');
  insert into public.price_observations (store_id, product_id, observed_on, price, source_id, fetched_at, method, method_version)
  values (v_store, v_hidden, '2026-10-20', 1, v_src, now(), 'manual', 'manual@test'),
         (v_store, v_shown, '2026-10-20', 2, v_src, now(), 'manual', 'manual@test');

  -- anon
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from public.sources where verdict = 'avoid';
  res := res || format('anon sees no avoid source|%s|%s', n = 0, n);
  begin perform terms_url from public.sources limit 1; state := 'allowed'; exception when others then state := sqlstate; end;
  res := res || format('anon can''t read a source''s terms column|%s|%s', state = '42501', state);
  select count(*) into n from public.source_attributions;
  res := res || format('anon reads the attribution view|%s|%s', n >= 1, n);
  select count(*) into n from public.product_identifiers where value in ('90001', '90002');
  res := res || format('anon sees only the shown product''s identifier|%s|%s', n = 1, n);
  select count(*) into n from public.price_observations where store_id = v_store;
  res := res || format('anon sees only the shown product''s price|%s|%s', n = 1, n);

  -- a signed-in user
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  select count(*) into n from public.sources where verdict = 'avoid';
  res := res || format('a user sees no avoid source|%s|%s', n = 0, n);
  select count(*) into n from public.product_identifiers where value in ('90001', '90002');
  res := res || format('a user sees only the shown product''s identifier|%s|%s', n = 1, n);
  select count(*) into n from public.price_observations where store_id = v_store;
  res := res || format('a user sees only the shown product''s price|%s|%s', n = 1, n);
  begin perform public.record_listing_match(null, null, 1, 'x', 'x', 'x', '{}', 'pending', null, null); state := 'allowed'; exception when others then state := sqlstate; end;
  res := res || format('a user can''t call record_listing_match|%s|%s', state = '42501', state);
  begin perform public.delete_own_account(); state := 'deleted'; exception when others then state := sqlstate; end;
  res := res || format('a plain user can still delete their account|%s|%s', state = 'deleted', state);

  -- an admin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  select count(*) into n from public.sources where verdict = 'avoid';
  res := res || format('an admin sees avoid sources|%s|%s', v_avoid is null or n > 0, n);
  select count(*) into n from public.product_identifiers where value in ('90001', '90002');
  res := res || format('an admin sees both identifiers|%s|%s', n = 2, n);
  select count(*) into n from public.price_observations where store_id = v_store;
  res := res || format('an admin sees both prices|%s|%s', n = 2, n);
  begin perform public.delete_own_account(); state := 'deleted'; exception when others then state := sqlstate; end;
  res := res || format('an admin can''t delete their account|%s|%s', state = '42501', state);
  reset role;
  select count(*) into n from auth.users where id = v_admin;
  res := res || format('the admin still exists|%s|%s', n = 1, n);

  -- write grants
  res := res || format('authenticated has no write on the bookkeeping tables|%s|',
    not exists (
      select 1 from unnest(array['audit_log','sources','ingestion_runs','ingestion_run_events','raw_objects',
                                 'validation_failures','ai_calls','price_sanity_bounds']) t,
           unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p
      where has_table_privilege('authenticated', 'public.' || t, p) or has_table_privilege('anon', 'public.' || t, p)));

  -- default privileges: a new table is closed to the API roles
  create table public.grants_probe (id int);
  res := res || format('a new table grants nothing to anon or authenticated|%s|%s',
    not has_table_privilege('anon', 'public.grants_probe', 'SELECT')
    and not has_table_privilege('authenticated', 'public.grants_probe', 'SELECT'), '');
  create function public.grants_probe_fn() returns int language sql as 'select 1';
  res := res || format('a new function isn''t executable by anon or authenticated|%s|%s',
    not has_function_privilege('anon', 'public.grants_probe_fn()', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.grants_probe_fn()', 'EXECUTE'), '');

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
