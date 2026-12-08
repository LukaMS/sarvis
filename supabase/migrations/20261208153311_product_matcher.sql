-- P4.18 Product matcher (D-109): the candidate RPC and the listing decision writer.
--
-- products.name_key stores normalize_match_text(name), with its own trigram index. The old
-- expression index (products_name_trgm_idx) served the % operator, but every recheck and
-- every similarity() call re-ran normalize_match_text (unaccent), about 1 ms a row: "lean ground
-- beef" took 1.4 s for 1,400 hits. A stored key costs ~3 MB and makes those calls cheap.
alter table public.products
  add column name_key text generated always as (public.normalize_match_text(name)) stored;

comment on column public.products.name_key is
  'normalize_match_text(name), stored for the trigram index and the matcher (P4.18).';

create index products_name_key_trgm_idx on public.products
  using gin (name_key extensions.gin_trgm_ops);

-- active_products_named (P4.31) read the old expression index; it now reads the column.
create or replace function public.active_products_named(source_id uuid, names text[])
returns table (external_id text, name text, brand_text text)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.external_id, p.name, p.brand_text
  from public.products p
  where p.source_id = active_products_named.source_id
    and p.status = 'active'
    and p.name_key = any (
      array(select distinct public.normalize_match_text(n) from unnest(active_products_named.names) as u(n))
    )
  order by p.external_id;
$$;

-- match_product_candidates: per input line, the products worth scoring, with the similarities the
-- TS scorer (packages/core/src/match/product.ts) needs. Channels, each bounded:
--   gtin     products.gtin equals one of the line's GTIN-14 codes;
--   listing  a store_listings row of the banner whose listing_key equals the line's key and that
--            has a product;
--   name     trigram neighbours of the line's text through products_name_key_trgm_idx: the %
--            operator (whole-name similarity) and %> (the text found inside a longer name);
--   generic  generic items (P4.28) whose name, French name or an alias is similar to the text.
-- `lines` is a jsonb array of {"text": ..., "key": ..., "gtins": [...]}: text is the cleaned,
-- abbreviation-expanded line (the trigram query), key the raw line for the listing key.
-- security invoker: RLS decides what a caller sees (anon: approved, active products only).
-- Unreviewed products are left out unless include_unreviewed, which only admins can use.
create function public.match_product_candidates(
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
security invoker
set search_path = ''
as $$
begin
  if jsonb_typeof(match_product_candidates.lines) is distinct from 'array'
     or jsonb_array_length(match_product_candidates.lines) > 100 then
    raise exception 'lines must be a jsonb array of at most 100 lines';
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
      array(select jsonb_array_elements_text(coalesce(e.value -> 'gtins', '[]'::jsonb))) as gtins
    from jsonb_array_elements(match_product_candidates.lines) with ordinality as e(value, ord)
  ),
  hits as (
    select l.ord, h.id, 'gtin'::text as channel
    from l
    cross join lateral (
      select p.id from public.products p
      where p.gtin = any (l.gtins)
      limit match_product_candidates.max_per_channel
    ) h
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
        and (match_product_candidates.include_unreviewed or p.review_status = 'approved')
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
        and (match_product_candidates.include_unreviewed or p.review_status = 'approved')
      order by extensions.word_similarity(l.q, p.name_key) desc,
        extensions.similarity(p.name_key, l.q) desc, p.id
      limit match_product_candidates.max_per_channel
    ) h
    where l.q <> ''
    union all
    select l.ord, h.id, 'generic'
    from l
    cross join lateral (
      select g.id
      from public.products g
      cross join lateral (
        select max(extensions.similarity(public.normalize_match_text(a), l.q)) as s
        from unnest(array[g.name, g.name_fr] || g.aliases) as a
        where a is not null
      ) gs
      where g.is_generic
        and g.status = 'active'
        and (match_product_candidates.include_unreviewed or g.review_status = 'approved')
        and gs.s >= match_product_candidates.min_similarity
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
    case when p.is_generic then (
      select coalesce(max(extensions.similarity(public.normalize_match_text(a), l.q)), 0)::real
      from unnest(array[p.name, p.name_fr] || p.aliases) as a
      where a is not null
    ) else 0::real end
  from per
  join l on l.ord = per.ord
  join public.products p on p.id = per.id
  left join public.brands b on b.id = p.brand_id
  cross join lateral (
    select public.normalize_match_text(coalesce(b.name, p.brand_text) || ' ' || p.name) as v
  ) bn
  where p.status = 'active'
    and (match_product_candidates.include_unreviewed or p.review_status = 'approved')
  order by per.ord, p.id;
end;
$$;

comment on function public.match_product_candidates(jsonb, uuid, integer, real, real, boolean) is
  'Product candidates per receipt or listing line (GTIN, banner listing, trigram name, generic item), with similarities for the TS scorer. RLS applies (P4.18, D-109).';

revoke execute on function public.match_product_candidates(jsonb, uuid, integer, real, real, boolean) from public;
grant execute on function public.match_product_candidates(jsonb, uuid, integer, real, real, boolean)
  to anon, authenticated, service_role;

-- record_listing_match: one listing -> product decision in match_candidates (listing_product).
-- Idempotent on (kind, subject, candidate, version). A decided row is never changed (D-046): a
-- second call returns it as it is. Accepting a candidate supersedes the listing's other pending
-- candidates and links the listing (store_listings.product_id, match_candidate_id), unless the
-- listing already has a product. security invoker: only admins and the service role can write
-- match_candidates (RLS).
create function public.record_listing_match(
  listing_id uuid,
  product_id uuid,
  score numeric,
  match_method text,
  match_method_version text,
  reason text,
  features jsonb default '{}'::jsonb,
  status text default 'pending',
  decision_method text default null,
  run_id uuid default null
)
returns bigint
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  cid bigint;
  current_status text;
  who uuid := case when record_listing_match.decision_method = 'admin' then auth.uid() end;
begin
  if record_listing_match.status not in ('pending', 'accepted', 'rejected') then
    raise exception 'status must be pending, accepted or rejected';
  end if;
  if (record_listing_match.status = 'pending') <> (record_listing_match.decision_method is null) then
    raise exception 'a decided status needs decision_method auto or admin, and pending needs none';
  end if;

  insert into public.match_candidates as m (
    kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method,
    match_method_version, features, reason, status, decision_method, decided_by, decided_at, run_id
  )
  values (
    'listing_product', 'store_listings', record_listing_match.listing_id, 'products',
    record_listing_match.product_id, record_listing_match.score, record_listing_match.match_method,
    record_listing_match.match_method_version, record_listing_match.features,
    record_listing_match.reason, record_listing_match.status, record_listing_match.decision_method,
    who, case when record_listing_match.status <> 'pending' then now() end,
    record_listing_match.run_id
  )
  on conflict (kind, subject_id, candidate_id, match_method_version) do update
    set status = excluded.status,
        decision_method = excluded.decision_method,
        decided_by = excluded.decided_by,
        decided_at = excluded.decided_at,
        score = excluded.score,
        features = excluded.features,
        reason = excluded.reason
    where m.status = 'pending' and excluded.status <> 'pending'
  returning m.id, m.status into cid, current_status;

  if cid is null then
    -- The row exists and was decided already, or both are pending: leave it as it is.
    select m.id, m.status into cid, current_status
    from public.match_candidates m
    where m.kind = 'listing_product'
      and m.subject_id = record_listing_match.listing_id
      and m.candidate_id = record_listing_match.product_id
      and m.match_method_version = record_listing_match.match_method_version;
    return cid;
  end if;

  if current_status = 'accepted' then
    update public.match_candidates m
      set status = 'superseded', decision_method = 'auto', decided_by = null, decided_at = now()
    where m.kind = 'listing_product'
      and m.subject_id = record_listing_match.listing_id
      and m.id <> cid
      and m.status = 'pending';
    update public.store_listings sl
      set product_id = record_listing_match.product_id, match_candidate_id = cid, updated_at = now()
    where sl.id = record_listing_match.listing_id
      and sl.product_id is null;
  elsif current_status = 'pending' then
    update public.store_listings sl
      set match_candidate_id = cid, updated_at = now()
    where sl.id = record_listing_match.listing_id
      and sl.match_candidate_id is null;
  end if;
  return cid;
end;
$$;

comment on function public.record_listing_match(uuid, uuid, numeric, text, text, text, jsonb, text, text, uuid) is
  'Writes one listing -> product match decision (match_candidates, listing_product); accepting links the listing. Admins and the service role only (P4.18, D-109).';

revoke execute on function public.record_listing_match(uuid, uuid, numeric, text, text, text, jsonb, text, text, uuid)
  from public, anon;
grant execute on function public.record_listing_match(uuid, uuid, numeric, text, text, text, jsonb, text, text, uuid)
  to authenticated, service_role;
