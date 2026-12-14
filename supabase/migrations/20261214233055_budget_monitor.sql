-- P6.10: the budget monitor's numbers and its weekly snapshots (`npm run pipeline -- budget check`).
--
-- public.budget_stats() is for the service role only: one call returns the whole database size, the
-- catalog tables' size, every public table's size, each Storage bucket's size and this month's
-- OpenRouter cost. Bytes, not MB: the code compares bytes and every message uses decimal MB
-- (D-155). "Catalog tables" is the same set as private.admin_quality_stats: every public table
-- except profiles, receipts, receipt_lines and user_*.
--
-- public.budget_snapshots keeps one row per day and metric (database_bytes, catalog_bytes,
-- storage_bytes, table:<name>) so the next run can say how much a table grew in a week. Admins
-- read it; only the service role writes (a `rows cleanup` rule keeps it a year).

create table public.budget_snapshots (
  id bigint generated always as identity primary key,
  taken_on date not null default current_date,
  metric text not null check (char_length(metric) between 1 and 100),
  bytes bigint not null check (bytes >= 0),
  created_at timestamptz not null default now(),
  constraint budget_snapshots_day_metric unique (taken_on, metric)
);

comment on table public.budget_snapshots is
  'P6.10: one size per day and metric, written by `budget check`; the weekly growth line compares it with the one about 7 days back. Kept a year.';

alter table public.budget_snapshots enable row level security;

revoke all on table public.budget_snapshots from anon, authenticated;
grant select on table public.budget_snapshots to authenticated;
grant all on table public.budget_snapshots to service_role;

create policy budget_snapshots_select_admin on public.budget_snapshots
  for select to authenticated
  using ((select private.is_admin()));

create function public.budget_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with tbl as (
    select c.relname::text as name, pg_total_relation_size(c.oid) as bytes,
           (c.relname = 'profiles' or c.relname like 'receipt%' or c.relname like 'user\_%') as is_user
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
  ),
  buckets as (
    select b.id::text as bucket, coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint as bytes,
           count(o.id) as objects
      from storage.buckets b left join storage.objects o on o.bucket_id = b.id
     group by b.id
  )
  select jsonb_build_object(
    'generated_at', now(),
    'database_bytes', pg_database_size(current_database()),
    'catalog_bytes', (select coalesce(sum(bytes), 0) from tbl where not is_user),
    'tables', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'bytes', bytes) order by name) from tbl), '[]'),
    'buckets', coalesce((select jsonb_agg(to_jsonb(b) order by b.bucket) from buckets b), '[]'),
    'ai_cost_usd_month', (
      select coalesce(sum(cost_usd), 0)
        from public.ai_calls
       where at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc')
  )
$$;

revoke execute on function public.budget_stats() from public, anon, authenticated;
grant execute on function public.budget_stats() to service_role;

comment on function public.budget_stats() is
  'P6.10: sizes in bytes for the budget monitor (database, catalog tables, each table, each Storage bucket) and this month''s ai_calls cost. Service role only.';
