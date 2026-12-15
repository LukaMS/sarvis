-- P7.2 checks for the spend guard's database side: ai_month_spend_usd() sums this UTC month only and
-- agrees with budget_stats(), only the service role may call it, and the `openrouter` source exists.
-- Run with `npm run test:sql`. One transaction, rolled back. The last select lists every check; each
-- row must have ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  res text[] := '{}';
  before_spend numeric;
  after_spend numeric;
  state text;
begin
  before_spend := public.ai_month_spend_usd();
  insert into public.ai_calls (at, purpose, model, prompt_version, cost_usd, status)
  values (now(), 'score_company', 'test/model', 'v-test', 0.75, 'ok'),
         (date_trunc('month', now() at time zone 'utc') at time zone 'utc' - interval '1 second',
          'score_company', 'test/model', 'v-test', 5, 'ok');
  insert into public.ai_calls (purpose, model, prompt_version, status, mock)
  values ('score_company', 'mock/model', 'v-test', 'ok', true),
         ('score_company', 'test/model', 'v-test', 'budget_blocked', false);
  after_spend := public.ai_month_spend_usd();
  res := res || format('a call this month adds its cost; last month''s, a mock and a blocked call add nothing|%s|%s -> %s',
    after_spend - before_spend = 0.75, before_spend, after_spend);
  res := res || format('the same sum as budget_stats()|%s|%s',
    after_spend = (public.budget_stats() ->> 'ai_cost_usd_month')::numeric, after_spend);

  res := res || format('the openrouter source is there, enabled, verdict use|%s|',
    exists (select 1 from public.sources where key = 'openrouter' and enabled and verdict = 'use'));

  res := res || format('anon cannot execute ai_month_spend_usd|%s|',
    not has_function_privilege('anon', 'public.ai_month_spend_usd()', 'execute'));
  res := res || format('authenticated cannot execute ai_month_spend_usd|%s|',
    not has_function_privilege('authenticated', 'public.ai_month_spend_usd()', 'execute'));
  res := res || format('service_role can execute ai_month_spend_usd|%s|',
    has_function_privilege('service_role', 'public.ai_month_spend_usd()', 'execute'));

  set local role authenticated;
  begin
    perform public.ai_month_spend_usd();
    state := 'none';
  exception when others then state := sqlstate; end;
  reset role;
  res := res || format('a signed-in call is refused|%s|%s', state = '42501', state);

  insert into results (check_name, ok, detail)
  select split_part(r, '|', 1), split_part(r, '|', 2)::boolean, split_part(r, '|', 3) from unnest(res) as r;
end $$;

select n, check_name, ok, detail from results order by n;

rollback;
