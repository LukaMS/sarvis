-- P5B.5: the Stores page's geography filter. The client read the first 1,000 of 25,960
-- reference_prices rows with no order and took the distinct values, so a geography outside that
-- slice was missing. This returns every distinct geography, sorted. Read only, security invoker:
-- the admin RLS policy decides what is visible.

create function public.admin_reference_geographies()
returns text[]
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  return coalesce(
    (select array_agg(g order by g)
       from (select distinct geography as g from public.reference_prices) d),
    '{}'::text[]);
end;
$$;

revoke execute on function public.admin_reference_geographies() from public, anon;
grant execute on function public.admin_reference_geographies() to authenticated;
