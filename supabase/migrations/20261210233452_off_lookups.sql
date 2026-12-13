-- P4B.6: the on-scan Open Food Facts API lookup (S2, D-121). One row per GTIN the app asked OFF
-- about: the outcome, the product it stored, and the API's product object as fetched (the raw
-- copy, so the mapping can be re-run without asking OFF again). The edge function `off-lookup`
-- writes it with the service role; nobody else reads it.

create table public.off_lookups (
  gtin text primary key check (gtin ~ '^[0-9]{14}$'),
  -- pending: a call is in flight; found: OFF had it and it was stored; not_found: OFF has no such
  -- product, or none we keep (no name, no brand or category); error: the call or the write failed.
  outcome text not null check (outcome in ('pending', 'found', 'not_found', 'error')),
  reason text check (char_length(reason) <= 300),
  product_id uuid references public.products (id) on delete set null,
  http_status smallint,
  response jsonb,
  method_version text check (char_length(method_version) <= 200),
  called_at timestamptz not null default now(),
  calls integer not null default 1 check (calls > 0),
  created_at timestamptz not null default now()
);

comment on table public.off_lookups is
  'On-scan OFF API lookups (P4B.6, D-121): outcome per GTIN, the stored product, the raw response. Service role only.';

create index off_lookups_called_at_idx on public.off_lookups (called_at);
create index off_lookups_product_id_idx on public.off_lookups (product_id);

alter table public.off_lookups enable row level security;
-- No policies: anon and authenticated can't read or write it.
revoke all on public.off_lookups from anon, authenticated;

-- Decides whether a lookup may call OFF now, and claims the GTIN if so. Serialised by an
-- advisory lock, so two scans of one code make one call and the per-minute cap holds.
--   'go'          the row is now pending; call OFF, then record the outcome
--   'cached'      asked recently and OFF had nothing we show (a miss, or a product that's hidden)
--   'in_progress' another lookup of this code started less than 30 s ago
--   'busy'        the per-minute cap is reached, or this code failed less than a minute ago
create function public.off_lookup_begin(
  p_gtin text,
  p_miss_ttl interval default interval '7 days',
  p_per_minute integer default 10
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r public.off_lookups;
  recent integer;
begin
  if p_gtin is null or p_gtin !~ '^[0-9]{14}$' then
    raise exception 'off_lookup_begin: % is not a GTIN-14', p_gtin using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.off_lookups'));
  select * into r from public.off_lookups l where l.gtin = p_gtin;
  if found then
    if r.outcome in ('not_found', 'found') and r.called_at > now() - p_miss_ttl then
      return 'cached';
    end if;
    if r.outcome = 'pending' and r.called_at > now() - interval '30 seconds' then
      return 'in_progress';
    end if;
    if r.outcome = 'error' and r.called_at > now() - interval '1 minute' then
      return 'busy';
    end if;
  end if;
  select count(*) into recent from public.off_lookups l where l.called_at > now() - interval '1 minute';
  if recent >= p_per_minute then
    return 'busy';
  end if;
  insert into public.off_lookups as l (gtin, outcome, called_at)
  values (p_gtin, 'pending', now())
  on conflict (gtin) do update
    set outcome = 'pending', reason = null, http_status = null, called_at = now(), calls = l.calls + 1;
  return 'go';
end;
$$;

revoke execute on function public.off_lookup_begin(text, interval, integer) from public, anon, authenticated;
grant execute on function public.off_lookup_begin(text, interval, integer) to service_role;
