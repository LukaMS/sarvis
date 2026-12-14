-- P6.10 checks for budget_stats and budget_snapshots: the numbers are there and sane, the function
-- and the table are closed to anon and signed-in users, an admin reads the snapshots and a plain user
-- sees none, the monthly AI cost counts this month only, and one row per day and metric is enforced.
-- Run the whole file with the supabase-dev MCP `execute_sql` or `npm run test:sql`. Everything
-- happens inside one transaction that is rolled back. The last select lists every check; each row
-- must have ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  res text[] := '{}';
  s jsonb;
  admin_id uuid := gen_random_uuid();
  user_id uuid := gen_random_uuid();
  seen bigint;
  before_cost numeric;
  after_cost numeric;
  raised boolean;
begin
  s := public.budget_stats();
  res := res || format('database size is positive|%s|%s', (s ->> 'database_bytes')::bigint > 0, s ->> 'database_bytes');
  res := res || format('catalog is no larger than the database|%s|%s of %s',
    (s ->> 'catalog_bytes')::bigint between 1 and (s ->> 'database_bytes')::bigint, s ->> 'catalog_bytes', s ->> 'database_bytes');
  res := res || format('every public table is listed, budget_snapshots too|%s|%s tables',
    jsonb_array_length(s -> 'tables') >= 20 and exists (select 1 from jsonb_array_elements(s -> 'tables') t where t ->> 'name' = 'budget_snapshots'),
    jsonb_array_length(s -> 'tables'));
  res := res || format('the catalog total leaves out user tables|%s|',
    (s ->> 'catalog_bytes')::bigint = (select sum((t ->> 'bytes')::bigint) from jsonb_array_elements(s -> 'tables') t
      where not (t ->> 'name' = 'profiles' or t ->> 'name' like 'receipt%' or t ->> 'name' like 'user\_%')));
  res := res || format('buckets are listed with bytes and objects|%s|%s buckets',
    jsonb_typeof(s -> 'buckets') = 'array' and (jsonb_array_length(s -> 'buckets') = 0
      or (s -> 'buckets' -> 0) ? 'bytes' and (s -> 'buckets' -> 0) ? 'objects'), jsonb_array_length(s -> 'buckets'));

  -- AI cost this month: a new call adds its cost; one from last month doesn't.
  before_cost := (s ->> 'ai_cost_usd_month')::numeric;
  insert into public.ai_calls (at, purpose, model, prompt_version, cost_usd, status)
  values (now(), 'score_company', 'test/model', 'v-test', 1.25, 'ok'),
         (date_trunc('month', now()) - interval '2 days', 'score_company', 'test/model', 'v-test', 9.00, 'ok');
  after_cost := (public.budget_stats() ->> 'ai_cost_usd_month')::numeric;
  res := res || format('this month''s AI cost counts this month only|%s|%s -> %s', after_cost = before_cost + 1.25, before_cost, after_cost);

  -- One row per day and metric.
  insert into public.budget_snapshots (taken_on, metric, bytes) values ('2026-01-01', 'test_metric', 10);
  raised := false;
  begin
    insert into public.budget_snapshots (taken_on, metric, bytes) values ('2026-01-01', 'test_metric', 11);
  exception when unique_violation then raised := true;
  end;
  res := res || format('a second row for the same day and metric is refused|%s|', raised);

  -- Who reads what.
  insert into auth.users (id, email, aud, role) values
    (admin_id, 'p610-admin@example.test', 'authenticated', 'authenticated'),
    (user_id, 'p610-user@example.test', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = admin_id;

  res := res || format('anon cannot execute budget_stats|%s|', not has_function_privilege('anon', 'public.budget_stats()', 'execute'));
  res := res || format('signed-in users cannot execute budget_stats|%s|', not has_function_privilege('authenticated', 'public.budget_stats()', 'execute'));
  res := res || format('the service role can execute budget_stats|%s|', has_function_privilege('service_role', 'public.budget_stats()', 'execute'));
  res := res || format('anon cannot read budget_snapshots|%s|', not has_table_privilege('anon', 'public.budget_snapshots', 'select'));
  res := res || format('signed-in users cannot write budget_snapshots|%s|',
    not has_table_privilege('authenticated', 'public.budget_snapshots', 'insert')
    and not has_table_privilege('authenticated', 'public.budget_snapshots', 'update')
    and not has_table_privilege('authenticated', 'public.budget_snapshots', 'delete'));

  perform set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into seen from public.budget_snapshots;
  res := res || format('a plain user reads no snapshots|%s|%s rows', seen = 0, seen);
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into seen from public.budget_snapshots where metric = 'test_metric';
  res := res || format('an admin reads the snapshots|%s|%s rows', seen = 1, seen);
  reset role;

  insert into results (check_name, ok, detail)
  select split_part(r, '|', 1), split_part(r, '|', 2)::boolean, split_part(r, '|', 3) from unnest(res) as r;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
