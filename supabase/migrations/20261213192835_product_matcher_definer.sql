-- P5B.11 (D-149): match_product_candidates fast enough for a receipt, and closed to anon.
-- Measured on dev as a signed-in user before this change: 1 line 1.34 s, 10 lines 13.5 s, 30 lines
-- 38 s. Two causes:
--   1. The GTIN channel compared `gtin::text = any(text[])` (products.gtin is char(14)), so it could
--      not use products_gtin_key and read all 97k products for every line, GTIN or not (3.3 s of a
--      3.6 s line as the owner). The list is now cast to bpchar[] (as P4B.8 did for
--      find_product_by_gtin), and a line without a GTIN skips the channel.
--   2. As security invoker, RLS added a filter no trigram operator can pass (not leakproof), so the
--      name channels seq-scanned products (585 ms against 64 ms for one line). The body now runs as
--      its owner and spells out what the caller may see, as search_products does (D-117):
--        products  active and approved; unreviewed only with include_unreviewed, and only for an
--                  admin or the service role (before: RLS hid them from everyone else);
--        brands    approved and not rejected, or any brand for an admin or the service role (the
--                  brand channel and the brand name shown);
--        listings  only through a product the caller may see (the final join).
-- Inputs are bounded so a call can't be used to stall the database: at most 50 lines, 300
-- characters a text or key, 10 GTINs a line, 1 to 50 rows a channel, min_similarity 0.2 to 1 and
-- min_word_similarity 0.4 to 1 (the defaults, 25, 0.3 and 0.6, are unchanged).
-- anon loses EXECUTE: the callers are the admin portal (a signed-in admin), the pipeline (service
-- role) and, in Phase 8, a signed-in user's receipt. Scores and candidate sets are unchanged.

create or replace function public.match_product_candidates(
  lines jsonb,
  banner_id uuid default null,
  max_per_channel integer default 25,
  min_similarity real default 0.3,
  min_word_similarity real default 0.6,
  include_unreviewed boolean default false
)
returns table (
  ord integer,
  product_id uuid,
  channels text[],
  name text,
  name_fr text,
  brand_name text,
  brand_aliases text[],
  gtin text,
  is_generic boolean,
  aliases text[],
  quantity_text text,
  net_quantity numeric,
  net_unit text,
  pack_count smallint,
  category_id uuid,
  sim_name real,
  word_sim_name real,
  sim_brand_name real,
  word_sim_brand_name real,
  sim_alias real
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- An admin or the service role sees unreviewed brands (as RLS lets them) and may ask for
  -- unreviewed products.
  v_priv constant boolean := coalesce((select auth.jwt() ->> 'role') = 'service_role', false)
    or (select private.is_admin());
  v_unreviewed constant boolean := coalesce(match_product_candidates.include_unreviewed, false) and v_priv;
begin
  if jsonb_typeof(match_product_candidates.lines) is distinct from 'array'
     or jsonb_array_length(match_product_candidates.lines) > 50 then
    raise exception 'lines must be a jsonb array of at most 50 lines' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(match_product_candidates.lines) as e(value)
    where jsonb_typeof(e.value) is distinct from 'object'
       or length(coalesce(e.value ->> 'text', '')) > 300
       or length(coalesce(e.value ->> 'key', '')) > 300
       or (e.value ? 'gtins' and (jsonb_typeof(e.value -> 'gtins') is distinct from 'array'
                                  or jsonb_array_length(e.value -> 'gtins') > 10))
  ) then
    raise exception 'each line is an object with text and key of at most 300 characters and at most 10 gtins'
      using errcode = '22023';
  end if;
  if match_product_candidates.max_per_channel is null
     or match_product_candidates.max_per_channel not between 1 and 50 then
    raise exception 'max_per_channel must be between 1 and 50' using errcode = '22023';
  end if;
  if match_product_candidates.min_similarity is null
     or match_product_candidates.min_similarity not between 0.2 and 1
     or match_product_candidates.min_word_similarity is null
     or match_product_candidates.min_word_similarity not between 0.4 and 1 then
    raise exception 'min_similarity must be between 0.2 and 1, min_word_similarity between 0.4 and 1'
      using errcode = '22023';
  end if;
  -- The % and %> operators compare against these; local to the transaction.
  perform set_config('pg_trgm.similarity_threshold', match_product_candidates.min_similarity::text, true);
  perform set_config('pg_trgm.word_similarity_threshold', match_product_candidates.min_word_similarity::text, true);
  return query
  with l as (
    select
      e.ord::integer as ord,
      public.normalize_match_text(coalesce(e.value ->> 'text', '')) as q,
      public.normalize_match_text(coalesce(e.value ->> 'key', '')) as k,
      array(select jsonb_array_elements_text(coalesce(e.value -> 'gtins', '[]'::jsonb)))::bpchar[] as gtins
    from jsonb_array_elements(match_product_candidates.lines) with ordinality as e(value, ord)
  ),
  -- The line's first 1 to 3 words, each also with a possessive s (SIGGI -> siggis), for the
  -- brand channel: receipts print the brand first, and the product name often lacks it.
  lp as (
    select l.ord, x.prefix
    from l
    cross join lateral (
      select array_to_string((string_to_array(l.q, ' '))[1:n], ' ') as p
      from generate_series(1, least(3, coalesce(array_length(string_to_array(l.q, ' '), 1), 0))) as n
    ) w
    cross join lateral (values (w.p), (w.p || 's')) as x(prefix)
    where l.q <> ''
  ),
  -- Generic items with their names normalized once per call, not once per line.
  gen as materialized (
    select
      g.id,
      array(
        select public.normalize_match_text(a)
        from unnest(array[g.name, g.name_fr] || g.aliases) as a
        where a is not null
      ) as names
    from public.products g
    where g.is_generic
      and g.status = 'active'
      and (v_unreviewed or g.review_status = 'approved')
  ),
  hits as (
    select l.ord, h.id, 'gtin'::text as channel
    from l
    cross join lateral (
      select p.id from public.products p
      where p.gtin = any (l.gtins)
      limit match_product_candidates.max_per_channel
    ) h
    where cardinality(l.gtins) > 0
    union all
    select l.ord, h.id, 'listing'
    from l
    cross join lateral (
      select sl.product_id as id from public.store_listings sl
      where match_product_candidates.banner_id is not null
        and sl.banner_id = match_product_candidates.banner_id
        and sl.listing_key = l.k
        and sl.product_id is not null
      limit match_product_candidates.max_per_channel
    ) h
    where l.k <> ''
    union all
    select l.ord, h.id, 'name'
    from l
    cross join lateral (
      select p.id from public.products p
      where p.name_key operator(extensions.%) l.q
        and p.status = 'active'
        and (v_unreviewed or p.review_status = 'approved')
      order by extensions.similarity(p.name_key, l.q) desc, p.id
      limit match_product_candidates.max_per_channel
    ) h
    where l.q <> ''
    union all
    select l.ord, h.id, 'name'
    from l
    cross join lateral (
      select p.id from public.products p
      where p.name_key operator(extensions.%>) l.q
        and p.status = 'active'
        and (v_unreviewed or p.review_status = 'approved')
      order by extensions.word_similarity(l.q, p.name_key) desc,
        extensions.similarity(p.name_key, l.q) desc, p.id
      limit match_product_candidates.max_per_channel
    ) h
    where l.q <> ''
    union all
    select l.ord, h.id, 'brand'
    from l
    cross join lateral (
      select p.id
      from public.brands b
      join public.products p on p.brand_id = b.id
      where b.match_key in (select lp.prefix from lp where lp.ord = l.ord)
        and ((b.review_status = 'approved' and b.status <> 'rejected') or v_priv)
        and p.status = 'active'
        and (v_unreviewed or p.review_status = 'approved')
      order by extensions.similarity(p.name_key, l.q) desc, p.id
      limit match_product_candidates.max_per_channel
    ) h
    where l.q <> ''
    union all
    select l.ord, h.id, 'generic'
    from l
    cross join lateral (
      select g.id
      from gen g
      cross join lateral (
        select max(extensions.similarity(a, l.q)) as s from unnest(g.names) as a
      ) gs
      where gs.s >= match_product_candidates.min_similarity
      order by gs.s desc, g.id
      limit match_product_candidates.max_per_channel
    ) h
    where l.q <> ''
  ),
  per as (
    select hits.ord, hits.id, array_agg(distinct hits.channel order by hits.channel) as channels
    from hits
    group by hits.ord, hits.id
  )
  select
    per.ord,
    p.id,
    per.channels,
    p.name,
    p.name_fr,
    coalesce(b.name, p.brand_text),
    coalesce(b.aliases, '{}'::text[]),
    p.gtin::text,
    p.is_generic,
    p.aliases,
    p.quantity_text,
    p.net_quantity,
    p.net_unit,
    p.pack_count,
    p.category_id,
    extensions.similarity(p.name_key, l.q),
    extensions.word_similarity(l.q, p.name_key),
    case when bn.v is null then 0::real else extensions.similarity(bn.v, l.q) end,
    case when bn.v is null then 0::real else extensions.word_similarity(l.q, bn.v) end,
    coalesce((select max(extensions.similarity(a, l.q)) from unnest(gn.names) as a), 0)::real
  from per
  join l on l.ord = per.ord
  join public.products p on p.id = per.id
  left join public.brands b
    on b.id = p.brand_id
   and ((b.review_status = 'approved' and b.status <> 'rejected') or v_priv)
  left join gen gn on gn.id = p.id
  cross join lateral (
    select public.normalize_match_text(coalesce(b.name, p.brand_text) || ' ' || p.name) as v
  ) bn
  where p.status = 'active'
    and (v_unreviewed or p.review_status = 'approved')
  order by per.ord, p.id;
end;
$$;

comment on function public.match_product_candidates(jsonb, uuid, integer, real, real, boolean) is
  'Product candidates per receipt or listing line (GTIN, banner listing, trigram name, brand, generic item), with similarities for the TS scorer. Security definer with the caller''s visibility spelled out (P5B.11, D-149); at most 50 lines; signed-in callers and the service role only.';

revoke execute on function public.match_product_candidates(jsonb, uuid, integer, real, real, boolean)
  from public, anon;
grant execute on function public.match_product_candidates(jsonb, uuid, integer, real, real, boolean)
  to authenticated, service_role;
