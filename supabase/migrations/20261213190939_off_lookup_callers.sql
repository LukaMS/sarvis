-- P5B.10 (D-148): the on-scan OFF lookup asks for a code's UPC-E form too, and each caller has a
-- budget under the global cap.
--
-- 1. off_lookups.asked: the code forms sent to OFF on the last call. A miss cached before this
--    migration (asked is null: only the EAN-13/EAN-8 was asked) is not a cached miss for a code
--    that has a UPC-E form, so the next scan asks again. No row is removed.
-- 2. off_lookup_calls: one row per lookup that reached OFF, with the caller's key (an HMAC of the
--    user id or the client address, made by the edge function) and how many requests it sent.
--    Only the last day (the longest window) is counted; the lookup code removes older rows after
--    each claim (pipeline/src/sources/off/api.ts), so a caller key is kept about a day.
-- 3. off_lookup_claim replaces off_lookup_begin (which the edge function no longer calls; its
--    execute grant is revoked here; the function itself stays).

alter table public.off_lookups
  add column asked text[] check (asked is null or cardinality(asked) between 1 and 2);

comment on column public.off_lookups.asked is
  'The code forms sent to OFF on the last call, in order (the UPC-E first when the code has one; P5B.10). Null on rows from before: one form, the EAN-13 or EAN-8.';

create table public.off_lookup_calls (
  id bigint generated always as identity primary key,
  caller text not null check (caller ~ '^(user|ip):[0-9a-f]{32}$'),
  requests smallint not null check (requests between 1 and 2),
  called_at timestamptz not null default now()
);

comment on table public.off_lookup_calls is
  'On-scan OFF lookups that reached OFF, per caller key (HMAC of a user id or client address; P5B.10, D-148). Rows older than a day are removed after each claim. Service role only.';

create index off_lookup_calls_called_at_idx on public.off_lookup_calls (called_at);
create index off_lookup_calls_caller_idx on public.off_lookup_calls (caller, called_at);

alter table public.off_lookup_calls enable row level security;
-- No policies: anon and authenticated can't read or write it.
revoke all on public.off_lookup_calls from anon, authenticated;

-- Decides whether a lookup may call OFF now, and claims the GTIN if so. Serialised by an advisory
-- lock, so two scans of one code make one call and the caps hold. p_requests is how many code forms
-- will be asked (1, or 2 when the code has a UPC-E form); both count against the global caps.
--   'go'           the row is now pending; call OFF, then record the outcome
--   'cached'       asked recently and OFF had nothing we show (a miss, or a product that's hidden)
--   'in_progress'  another lookup of this code started less than 30 s ago
--   'caller_limit' this caller's lookups in the last hour or day reached its budget
--   'daily_limit'  the requests sent to OFF in the last day reached the ceiling
--   'busy'         the per-minute cap is reached, or this code failed less than a minute ago
create function public.off_lookup_claim(
  p_gtin text,
  p_caller text,
  p_requests integer default 1,
  p_miss_ttl interval default interval '7 days',
  p_per_minute integer default 10,
  p_per_day integer default 1500,
  p_caller_per_hour integer default 10,
  p_caller_per_day integer default 30
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r public.off_lookups;
  caller_hour integer;
  caller_day integer;
  sent_minute integer;
  sent_day integer;
begin
  if p_gtin is null or p_gtin !~ '^[0-9]{14}$' then
    raise exception 'off_lookup_claim: % is not a GTIN-14', p_gtin using errcode = '22023';
  end if;
  if p_caller is null or p_caller !~ '^(user|ip):[0-9a-f]{32}$' then
    raise exception 'off_lookup_claim: the caller key is malformed' using errcode = '22023';
  end if;
  if p_requests is null or p_requests not between 1 and 2 then
    raise exception 'off_lookup_claim: p_requests must be 1 or 2' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.off_lookups'));

  select * into r from public.off_lookups l where l.gtin = p_gtin;
  if found then
    if r.called_at > now() - p_miss_ttl and (
      r.outcome = 'found'
      or (r.outcome = 'not_found' and coalesce(cardinality(r.asked), 1) >= p_requests)
    ) then
      return 'cached';
    end if;
    if r.outcome = 'pending' and r.called_at > now() - interval '30 seconds' then
      return 'in_progress';
    end if;
    if r.outcome = 'error' and r.called_at > now() - interval '1 minute' then
      return 'busy';
    end if;
  end if;

  select count(*) filter (where c.called_at > now() - interval '1 hour'), count(*)
    into caller_hour, caller_day
    from public.off_lookup_calls c
   where c.caller = p_caller and c.called_at > now() - interval '1 day';
  if caller_hour >= p_caller_per_hour or caller_day >= p_caller_per_day then
    return 'caller_limit';
  end if;

  select coalesce(sum(c.requests) filter (where c.called_at > now() - interval '1 minute'), 0),
         coalesce(sum(c.requests), 0)
    into sent_minute, sent_day
    from public.off_lookup_calls c
   where c.called_at > now() - interval '1 day';
  if sent_day + p_requests > p_per_day then
    return 'daily_limit';
  end if;
  if sent_minute + p_requests > p_per_minute then
    return 'busy';
  end if;

  insert into public.off_lookup_calls (caller, requests) values (p_caller, p_requests);
  insert into public.off_lookups as l (gtin, outcome, called_at)
  values (p_gtin, 'pending', now())
  on conflict (gtin) do update
    set outcome = 'pending', reason = null, http_status = null, asked = null, called_at = now(),
        calls = l.calls + 1;
  return 'go';
end;
$$;

revoke execute on function public.off_lookup_claim(text, text, integer, interval, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.off_lookup_claim(text, text, integer, interval, integer, integer, integer, integer)
  to service_role;

-- Retired: nothing calls it after the edge function is redeployed with P5B.10.
revoke execute on function public.off_lookup_begin(text, interval, integer) from service_role;
comment on function public.off_lookup_begin(text, interval, integer) is
  'Retired by P5B.10 (use off_lookup_claim). No role may execute it.';
