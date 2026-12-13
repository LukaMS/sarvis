-- P5B.5: admin_reference_geographies returns every distinct geography, sorted, to an admin only.
-- One transaction, rolled back. The last select lists every check; each must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000c101';
  v_user constant uuid := '00000000-0000-4000-8000-00000000c102';
  v_geos text[];
  v_expected text[];
  refused text;
  res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'geo-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'geo-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;

  select coalesce(array_agg(g order by g), '{}') into v_expected
    from (select distinct geography g from public.reference_prices) d;

  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin perform public.admin_reference_geographies(); refused := 'allowed'; exception when others then refused := sqlstate; end;
  res := res || format('anon is refused|%s|%s', refused <> 'allowed', refused);

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  begin perform public.admin_reference_geographies(); refused := 'allowed'; exception when others then refused := sqlstate; end;
  res := res || format('a non-admin is refused|%s|%s', refused = '42501', refused);

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_geos := public.admin_reference_geographies();
  res := res || format('an admin gets every distinct geography, sorted|%s|%s rows', v_geos = v_expected, coalesce(array_length(v_geos, 1), 0));
  reset role;

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
