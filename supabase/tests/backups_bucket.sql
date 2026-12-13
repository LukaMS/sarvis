-- P6.4: the backups bucket is private, and no client role can list, read or write it: anon, a
-- signed-in user, and an admin too (no storage.objects policy names it; only the service role).
-- One transaction, rolled back. The last select lists every check; each must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_user constant uuid := '00000000-0000-4000-8000-00000000b601';
  v_admin constant uuid := '00000000-0000-4000-8000-00000000b602';
  n int;
  state text;
  res text[] := '{}';
  pub boolean;
begin
  insert into auth.users (id, email, aud, role)
  values (v_user, 'backups-user@test.invalid', 'authenticated', 'authenticated'),
         (v_admin, 'backups-admin@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;

  select public into pub from storage.buckets where id = 'backups';
  res := res || format('the backups bucket exists and is private|%s|public=%s', pub is false, pub);
  select count(*) into n from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and (qual ilike '%backups%' or with_check ilike '%backups%');
  res := res || format('no storage.objects policy names the backups bucket|%s|%s', n = 0, n);

  insert into storage.objects (bucket_id, name) values ('backups', '2026-12-13/manifest.json');

  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from storage.objects where bucket_id = 'backups';
  res := res || format('anon cannot list or read the backups bucket|%s|%s objects', n = 0, n);
  begin
    insert into storage.objects (bucket_id, name) values ('backups', 'anon.json'); state := 'allowed';
  exception when others then state := sqlstate; end;
  res := res || format('anon cannot upload to the backups bucket|%s|%s', state <> 'allowed', state);
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  select count(*) into n from storage.objects where bucket_id = 'backups';
  res := res || format('a user cannot list or read the backups bucket|%s|%s objects', n = 0, n);
  begin
    insert into storage.objects (bucket_id, name, owner) values ('backups', 'user.json', v_user); state := 'allowed';
  exception when others then state := sqlstate; end;
  res := res || format('a user cannot upload to the backups bucket|%s|%s', state <> 'allowed', state);
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  select count(*) into n from storage.objects where bucket_id = 'backups';
  res := res || format('an admin cannot list or read the backups bucket either|%s|%s objects', n = 0, n);
  reset role;

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
