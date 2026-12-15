-- P7.2 The AI module's database side (D-009, D-172).
-- 1. `openrouter`: the source the AI module's raw responses are filed under (raw_objects.source_id is
--    required; retention.ts already keeps `openrouter` files 13 months). Facts the AI makes cite their
--    evidence's own sources; this row only owns the stored responses.
-- 2. `ai_month_spend_usd()`: this month's (UTC) OpenRouter spend, which the spend guard reads before
--    every call. The same sum as `budget_stats().ai_cost_usd_month`, so the guard and the budget
--    monitor agree. Service role only.
-- Adds a row and a function; alters nothing a scheduled job uses (PLAN.md freeze, D-169).

insert into public.sources as s (
  key, sources_md_id, name, homepage_url, licence, licence_url, attribution_text, access_method,
  terms_url, terms_checked_at, verdict, url_template, rate_limit_per_sec, enabled
)
values
  ('openrouter', null, 'OpenRouter (responses of the AI module)', 'https://openrouter.ai', null, null, null,
   'api', 'https://openrouter.ai/terms', null, 'use', null, 1, true)
on conflict (key) do update set
  sources_md_id = excluded.sources_md_id,
  name = excluded.name,
  homepage_url = excluded.homepage_url,
  licence = excluded.licence,
  licence_url = excluded.licence_url,
  attribution_text = excluded.attribution_text,
  access_method = excluded.access_method,
  terms_url = excluded.terms_url,
  terms_checked_at = excluded.terms_checked_at,
  verdict = excluded.verdict,
  url_template = excluded.url_template,
  rate_limit_per_sec = excluded.rate_limit_per_sec,
  enabled = excluded.enabled
where (
  s.sources_md_id, s.name, s.homepage_url, s.licence, s.licence_url, s.attribution_text, s.access_method,
  s.terms_url, s.terms_checked_at, s.verdict, s.url_template, s.rate_limit_per_sec, s.enabled
) is distinct from (
  excluded.sources_md_id, excluded.name, excluded.homepage_url, excluded.licence, excluded.licence_url,
  excluded.attribution_text, excluded.access_method, excluded.terms_url, excluded.terms_checked_at, excluded.verdict,
  excluded.url_template, excluded.rate_limit_per_sec, excluded.enabled
);

create function public.ai_month_spend_usd()
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(cost_usd), 0)
    from public.ai_calls
   where at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
$$;

revoke execute on function public.ai_month_spend_usd() from public, anon, authenticated;
grant execute on function public.ai_month_spend_usd() to service_role;

comment on function public.ai_month_spend_usd() is
  'P7.2: this UTC month''s sum of ai_calls.cost_usd, read by the spend guard before every AI call. Same sum as budget_stats().ai_cost_usd_month. Service role only.';
