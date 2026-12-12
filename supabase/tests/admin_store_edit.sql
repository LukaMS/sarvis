-- P5.13 checks for admin_edit_store and admin_unlock_store_field (D-138). Run the whole file with
-- the supabase-dev MCP `execute_sql`. One transaction, rolled back; fixtures are under the
-- `fixture` source. Each result must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000e201';
  v_user constant uuid := '00000000-0000-4000-8000-00000000e202';
  v_b1 constant uuid := '00000000-0000-4000-8000-0000005e0b01';
  v_b2 constant uuid := '00000000-0000-4000-8000-0000005e0b02';
  v_s1 constant uuid := '00000000-0000-4000-8000-0000005e0501';
  v_s2 constant uuid := '00000000-0000-4000-8000-0000005e0502';
  v_s3 constant uuid := '00000000-0000-4000-8000-0000005e0503';
  v_src uuid;
  r jsonb;
  code text;
  res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'st-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'st-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.banners (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_b1, 'st-banner-one', 'St Banner One', v_src, now(), 'api', 'fixture@test'),
         (v_b2, 'st-banner-two', 'St Banner Two', v_src, now(), 'api', 'fixture@test');
  insert into public.stores (id, slug, name, banner_id, source_id, fetched_at, method, method_version)
  values (v_s1, 'st-store-one', 'St Store One', v_b1, v_src, now(), 'api', 'fixture@test');
  insert into public.stores (id, slug, name, banner_id, external_store_id, source_id, fetched_at, method, method_version)
  values (v_s2, 'st-store-two', 'St Store Two', v_b1, 'ext-2', v_src, now(), 'api', 'fixture@test');
  insert into public.stores (id, slug, name, status, source_id, fetched_at, method, method_version)
  values (v_s3, 'st-store-three', 'St Store Three', 'rejected', v_src, now(), 'api', 'fixture@test');

  -- anon and a plain user are refused
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    perform public.admin_edit_store(v_s1, 'name', '"x"'::jsonb);
    res := res || 'anon is refused|false|no error';
  exception when others then
    res := res || format('anon is refused|%s|%s', true, sqlstate);
  end;
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  begin
    perform public.admin_edit_store(v_s1, 'name', '"x"'::jsonb);
    res := res || 'a user is refused|false|no error';
  exception when others then
    res := res || format('a user is refused|%s|%s', sqlstate = '42501', sqlstate);
  end;
  begin
    perform public.admin_unlock_store_field(v_s1, 'name');
    res := res || 'a user can''t unlock|false|no error';
  exception when others then
    res := res || format('a user can''t unlock|%s|%s', sqlstate = '42501', sqlstate);
  end;
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- banner change locks and audits
  r := public.admin_edit_store(v_s1, 'banner_id', to_jsonb(v_b2::text), 'https://example.org/banner', 'fix banner');
  res := res || format('a banner edit changes and locks|%s|%s',
    (r ->> 'changed')::boolean
      and (select banner_id = v_b2 and locked_fields = '{banner_id}' from public.stores where id = v_s1), r);
  res := res || format('the audit row names the admin and the change|%s|%s',
    (select actor_id = v_admin and changes -> 'banner_id' = jsonb_build_array(v_b1, v_b2)
        and changes ->> 'method' = 'manual' and changes ->> 'source_url' = 'https://example.org/banner'
        and note = 'fix banner'
       from public.audit_log where table_name = 'stores' and row_id = v_s1::text order by id desc limit 1), '');

  -- the same value again changes nothing and writes no audit row
  r := public.admin_edit_store(v_s1, 'banner_id', to_jsonb(v_b2::text));
  res := res || format('the same value changes nothing|%s|%s',
    not (r ->> 'changed')::boolean
      and (select count(*) = 1 from public.audit_log where table_name = 'stores' and row_id = v_s1::text), r);

  -- name edit
  r := public.admin_edit_store(v_s1, 'name', '"  St  Renamed "'::jsonb);
  res := res || format('a name edit trims and locks|%s|%s',
    (select name = 'St Renamed' and locked_fields @> '{name,banner_id}' from public.stores where id = v_s1), r);

  -- no banner (null) is a choice too
  r := public.admin_edit_store(v_s1, 'banner_id', 'null'::jsonb);
  res := res || format('a null banner is allowed|%s|%s',
    (select banner_id is null from public.stores where id = v_s1), r);

  -- refusals
  begin
    perform public.admin_edit_store(v_s1, 'city', '"x"'::jsonb);
    res := res || 'a field outside the list is refused|false|no error';
  exception when others then
    res := res || format('a field outside the list is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_edit_store(v_s1, 'banner_id', '"00000000-0000-4000-8000-00000000dead"'::jsonb);
    res := res || 'an unknown banner is refused|false|no error';
  exception when others then
    res := res || format('an unknown banner is refused|%s|%s', sqlstate = 'P0002', sqlstate);
  end;
  begin
    perform public.admin_edit_store(v_s1, 'banner_id', '"nope"'::jsonb);
    res := res || 'a bad banner id is refused|false|no error';
  exception when others then
    res := res || format('a bad banner id is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_edit_store(v_s1, 'name', '""'::jsonb);
    res := res || 'an empty name is refused|false|no error';
  exception when others then
    res := res || format('an empty name is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_edit_store(v_s1, 'name', '"x"'::jsonb, 'ftp://nope');
    res := res || 'a bad citation is refused|false|no error';
  exception when others then
    res := res || format('a bad citation is refused|%s|%s', sqlstate = '22023', sqlstate);
  end;
  begin
    perform public.admin_edit_store(v_s3, 'name', '"x"'::jsonb);
    res := res || 'a rejected store is frozen|false|no error';
  exception when others then
    res := res || format('a rejected store is frozen|%s|%s', sqlstate = '55000', sqlstate);
  end;
  begin
    perform public.admin_edit_store('00000000-0000-4000-8000-00000000dead', 'name', '"x"'::jsonb);
    res := res || 'a missing store is refused|false|no error';
  exception when others then
    res := res || format('a missing store is refused|%s|%s', sqlstate = 'P0002', sqlstate);
  end;
  begin
    perform public.admin_edit_store(v_s2, 'banner_id', 'null'::jsonb);
    res := res || 'a store with an external id keeps a banner|false|no error';
  exception when others then
    res := res || format('a store with an external id keeps a banner|%s|%s', sqlstate = '23514', sqlstate);
  end;

  -- unlock
  r := public.admin_unlock_store_field(v_s1, 'banner_id', 'let imports back in');
  res := res || format('unlock removes the lock and audits|%s|%s',
    (r ->> 'changed')::boolean
      and (select locked_fields = '{name}' from public.stores where id = v_s1)
      and (select changes ->> 'unlocked' = 'banner_id' from public.audit_log
            where table_name = 'stores' and row_id = v_s1::text order by id desc limit 1), r);
  r := public.admin_unlock_store_field(v_s1, 'banner_id');
  res := res || format('a second unlock changes nothing|%s|%s', not (r ->> 'changed')::boolean, r);
  reset role;

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, left(detail, 300) as detail from results order by n;

rollback;
