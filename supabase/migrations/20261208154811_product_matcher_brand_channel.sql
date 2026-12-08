-- P4.18 (D-109): a brand channel for match_product_candidates. Receipts print the brand and a short
-- name ("SIGGI YOG RAS"), and OFF names often leave the brand out ("simple ingredient skyr
-- Raspberry"), so the name channels miss them. brands.match_key is the brand name as the TS
-- matchKey writes it (no accents or apostrophes, other punctuation a space), stored with a btree,
-- and the channel looks up the line's first 1 to 3 words (and their possessive form) in it.
-- A word-similarity index on brand names can't serve this direction (brand inside the line): it
-- was a 1 s sequential scan.
alter table public.brands
  add column match_key text generated always as (
    btrim(regexp_replace(
      regexp_replace(public.normalize_match_text(name), '[''’`]', '', 'g'),
      '[^[:alnum:]]+', ' ', 'g'
    ))
  ) stored;

comment on column public.brands.match_key is
  'The name as the TS matchKey writes it (no accents or apostrophes, other punctuation a space): the product matcher''s brand channel (P4.18).';

create index brands_match_key_idx on public.brands (match_key);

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
      and (match_product_candidates.include_unreviewed or g.review_status = 'approved')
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
    select l.ord, h.id, 'brand'
    from l
    cross join lateral (
      select p.id
      from public.brands b
      join public.products p on p.brand_id = b.id
      where b.match_key in (select lp.prefix from lp where lp.ord = l.ord)
        and p.status = 'active'
        and (match_product_candidates.include_unreviewed or p.review_status = 'approved')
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
  left join public.brands b on b.id = p.brand_id
  left join gen gn on gn.id = p.id
  cross join lateral (
    select public.normalize_match_text(coalesce(b.name, p.brand_text) || ' ' || p.name) as v
  ) bn
  where p.status = 'active'
    and (match_product_candidates.include_unreviewed or p.review_status = 'approved')
  order by per.ord, p.id;
end;
$$;

