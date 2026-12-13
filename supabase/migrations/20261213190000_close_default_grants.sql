-- P5B.6 Grants and policies: close what is open by default.

-- 1. sources: anon sees only the attribution columns of sources that are not `avoid`. Signed-in users see
--    every source that is not `avoid`; admins see all.
drop policy sources_select_all on public.sources;
revoke select on table public.sources from anon;
-- id and url_template: the price_observations_with_source_url view (security invoker) joins on them.
grant select (id, key, name, licence, licence_url, attribution_text, homepage_url, verdict, url_template)
  on table public.sources to anon;
create policy sources_select_anon on public.sources for select to anon
  using (verdict <> 'avoid');
create policy sources_select_authenticated on public.sources for select to authenticated
  using (verdict <> 'avoid' or (select private.is_admin()));

-- 2. Admins no longer write bookkeeping tables directly (D-125): RPCs and the service role do.
revoke insert, update, delete, truncate on table
  public.audit_log, public.sources, public.ingestion_runs, public.ingestion_run_events,
  public.raw_objects, public.validation_failures, public.ai_calls, public.price_sanity_bounds
from anon, authenticated;

-- 3. delete_own_account: refuse for admins (their audit and review rows would lose the actor).
create or replace function private.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if (select private.is_admin()) then
    raise exception 'Admin accounts can''t be deleted here: their decisions would lose the reviewer. Remove the admin role first.'
      using errcode = '42501';
  end if;

  delete from auth.users where id = uid;
end;
$$;

-- 4. Identifiers, listings and prices follow the product's visibility (the products policy applies inside).
drop policy product_identifiers_select_all on public.product_identifiers;
create policy product_identifiers_select_anon on public.product_identifiers for select to anon
  using (exists (select 1 from public.products p where p.id = product_id));
create policy product_identifiers_select_authenticated on public.product_identifiers for select to authenticated
  using (exists (select 1 from public.products p where p.id = product_id) or (select private.is_admin()));

drop policy price_observations_select_all on public.price_observations;
create policy price_observations_select_anon on public.price_observations for select to anon
  using (product_id is not null and exists (select 1 from public.products p where p.id = product_id));
create policy price_observations_select_authenticated on public.price_observations for select to authenticated
  using (
    (product_id is not null and exists (select 1 from public.products p where p.id = product_id))
    or (select private.is_admin())
  );

drop policy store_listings_select_anon on public.store_listings;
drop policy store_listings_select_authenticated on public.store_listings;
create policy store_listings_select_anon on public.store_listings for select to anon
  using (product_id is not null and exists (select 1 from public.products p where p.id = product_id));
create policy store_listings_select_authenticated on public.store_listings for select to authenticated
  using (
    (product_id is not null and exists (select 1 from public.products p where p.id = product_id))
    or (select private.is_admin())
  );

-- 5. New tables and functions in public are closed to the API roles until a migration grants them.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
-- PUBLIC's EXECUTE is a global default: it can only be revoked without `in schema`. Applies to functions the
-- migration role creates from now on, in any schema; a migration grants what a role needs.
alter default privileges for role postgres revoke execute on functions from public;
do $$
begin
  alter default privileges for role supabase_admin in schema public revoke all on tables from anon, authenticated;
  alter default privileges for role supabase_admin in schema public revoke all on sequences from anon, authenticated;
  alter default privileges for role supabase_admin in schema public revoke all on functions from anon, authenticated;
exception when insufficient_privilege then
  raise notice 'supabase_admin default privileges left as they are';
end $$;

-- 6. record_listing_match can't work for a signed-in user (invoker, no INSERT on match_candidates).
revoke execute on function public.record_listing_match(uuid, uuid, numeric, text, text, text, jsonb, text, text, uuid)
  from authenticated;
