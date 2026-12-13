-- P5B.10 checks for off_lookup_claim (D-148): a budget per caller under the global caps, two
-- requests counted for a code with a UPC-E form, the daily ceiling, a pre-P5B.10 miss asked again
-- in its UPC-E form, only the last day counted, and the tables and function closed to the API roles.
-- Run the whole file with the supabase-dev MCP `execute_sql` or `npm run test:sql`. Everything
-- happens inside one transaction that is rolled back. The last select lists every check; each row
-- must have ok = true. now() is fixed inside the transaction, so every claim here is "this minute".

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  a constant text := 'ip:' || repeat('a', 32);
  b constant text := 'ip:' || repeat('b', 32);
  u constant text := 'user:' || repeat('c', 32);
  got text;
  outs text[] := '{}';
  n bigint;
  i integer;
  res text[] := '{}';
begin
  -- A clean slate inside the transaction: the real rows come back on rollback.
  delete from public.off_lookup_calls;
  delete from public.off_lookups where gtin like '0459990001%';

  -- 1. Caller budget: ten lookups an hour per caller; an eleventh is refused, another caller isn't.
  for i in 1..11 loop
    outs := outs || public.off_lookup_claim(format('04599900010%s', lpad(i::text, 3, '0')), a,
      p_per_minute => 100);
  end loop;
  res := res || format('caller a: ten lookups go|%s|%s',
    outs[1:10] = array_fill('go'::text, array[10]), array_to_string(outs[1:10], ','));
  res := res || format('caller a: the eleventh is refused|%s|%s', outs[11] = 'caller_limit', outs[11]);
  got := public.off_lookup_claim('04599900010900', b, p_per_minute => 100);
  res := res || format('caller b still gets through|%s|%s', got = 'go', got);
  got := public.off_lookup_claim('04599900010901', u, p_per_minute => 100);
  res := res || format('a signed-in user has their own budget|%s|%s', got = 'go', got);
  select count(*) into n from public.off_lookups where gtin = '04599900010011';
  res := res || format('a refused claim leaves no pending row|%s|%s rows', n = 0, n);

  -- 2. The daily budget per caller (30) counts the whole day, not just the hour.
  got := public.off_lookup_claim('04599900010902', b, p_per_minute => 100, p_caller_per_hour => 100,
    p_caller_per_day => 1);
  res := res || format('caller b: the daily budget refuses|%s|%s', got = 'caller_limit', got);

  -- 3. Global per-minute cap counts requests: 12 sent so far (a: 10, b: 1, u: 1).
  got := public.off_lookup_claim('04599900010903', b, p_requests => 2, p_per_minute => 13);
  res := res || format('two requests over the minute cap are refused|%s|%s', got = 'busy', got);
  got := public.off_lookup_claim('04599900010903', b, p_requests => 2, p_per_minute => 14);
  res := res || format('two requests at the minute cap go|%s|%s', got = 'go', got);
  select coalesce(sum(requests), 0) into n from public.off_lookup_calls;
  res := res || format('a two-form lookup is charged two requests|%s|%s sent', n = 14, n);

  -- 4. Global daily ceiling.
  got := public.off_lookup_claim('04599900010904', 'ip:' || repeat('d', 32), p_per_minute => 100,
    p_per_day => 14);
  res := res || format('the daily ceiling refuses|%s|%s', got = 'daily_limit', got);

  -- 5. Cached misses: one asked in one form is cached for a one-form code, not for a UPC-E code.
  insert into public.off_lookups (gtin, outcome, reason, called_at)
  values ('04599900010905', 'not_found', 'not_in_off', now() - interval '1 day');
  got := public.off_lookup_claim('04599900010905', 'ip:' || repeat('e', 32), p_per_minute => 100);
  res := res || format('an old one-form miss is cached for one form|%s|%s', got = 'cached', got);
  got := public.off_lookup_claim('04599900010905', 'ip:' || repeat('e', 32), p_requests => 2,
    p_per_minute => 100);
  res := res || format('an old one-form miss is asked again in two forms|%s|%s', got = 'go', got);
  select count(*) into n from public.off_lookups
   where gtin = '04599900010905' and outcome = 'pending' and asked is null and calls = 2;
  res := res || format('the re-ask resets the row to pending|%s|%s', n = 1, n);
  update public.off_lookups set outcome = 'not_found', asked = array['05505908', '0055000000598']
   where gtin = '04599900010905';
  got := public.off_lookup_claim('04599900010905', 'ip:' || repeat('e', 32), p_requests => 2,
    p_per_minute => 100);
  res := res || format('a two-form miss is cached|%s|%s', got = 'cached', got);

  -- 6. Calls older than a day don't count (the lookup code deletes them).
  insert into public.off_lookup_calls (caller, requests, called_at)
  select 'ip:' || repeat('f', 32), 1, now() - interval '25 hours' from generate_series(1, 40);
  got := public.off_lookup_claim('04599900010906', 'ip:' || repeat('f', 32), p_per_minute => 100,
    p_per_day => 30);
  res := res || format('calls older than a day do not count|%s|%s', got = 'go', got);

  -- 7. Bad arguments.
  begin
    perform public.off_lookup_claim('04599900010907', '203.0.113.7');
    res := res || 'a raw address as caller is refused|false|accepted'::text;
  exception when sqlstate '22023' then
    res := res || 'a raw address as caller is refused|true|22023'::text;
  end;
  begin
    perform public.off_lookup_claim('04599900010907', a, p_requests => 3);
    res := res || 'three requests are refused|false|accepted'::text;
  exception when sqlstate '22023' then
    res := res || 'three requests are refused|true|22023'::text;
  end;

  -- 8. Closed to the API roles.
  select count(*) into n from pg_class
   where oid in ('public.off_lookup_calls'::regclass, 'public.off_lookups'::regclass) and relrowsecurity;
  res := res || format('both tables have RLS enabled|%s|%s', n = 2, n);
  res := res || format('anon cannot execute off_lookup_claim|%s|',
    not has_function_privilege('anon', 'public.off_lookup_claim(text, text, integer, interval, integer, integer, integer, integer)', 'execute'));
  res := res || format('authenticated cannot execute off_lookup_claim|%s|',
    not has_function_privilege('authenticated', 'public.off_lookup_claim(text, text, integer, interval, integer, integer, integer, integer)', 'execute'));
  res := res || format('service_role can execute off_lookup_claim|%s|',
    has_function_privilege('service_role', 'public.off_lookup_claim(text, text, integer, interval, integer, integer, integer, integer)', 'execute'));
  res := res || format('no API role can execute the retired off_lookup_begin|%s|',
    not has_function_privilege('service_role', 'public.off_lookup_begin(text, interval, integer)', 'execute')
    and not has_function_privilege('anon', 'public.off_lookup_begin(text, interval, integer)', 'execute'));
  res := res || format('anon cannot read off_lookup_calls|%s|',
    not has_table_privilege('anon', 'public.off_lookup_calls', 'select'));

  insert into results (check_name, ok, detail)
  select split_part(r, '|', 1), split_part(r, '|', 2)::boolean, split_part(r, '|', 3) from unnest(res) as r;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
