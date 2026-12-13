-- P4B.7 (D-122): the brands an on-scan lookup's brand string could resolve to, so the lookup can
-- run the link-brands resolver on a few rows instead of all 18k.
--
-- A brand key (packages/core/src/brand.ts, D-096) is a brand string's letters and digits, folded,
-- with a leading "the" and trailing legal forms dropped. So every brand whose name or alias has
-- key K has a folded name or alias that starts with K or with "the" || K. brand_link_candidates
-- returns that superset (both sides folded the same way); the caller keeps the exact matches in
-- TypeScript. unaccent and NFKD fold a few rare characters differently, so a candidate can be
-- missed; the link-brands job reads every brand and corrects such a link on its next run.
--
-- Applied on dev as four migrations (brand_link_candidates, _index, _lateral, brand_fold_grants);
-- this file is their end state.

create function public.brand_fold(value text)
returns text
language sql
immutable
parallel safe
strict
set search_path = ''
as $$
  select regexp_replace(
    replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, value)), '&', 'and'),
    '[^[:alnum:]]', '', 'g');
$$;

comment on function public.brand_fold(text) is
  'Lower-case, accent-free letters and digits of a brand string, & read as "and": the base of a brand key before "the" and legal forms are dropped (P4B.7).';

create function public.brand_fold_all(p_name text, p_aliases text[])
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select '|' || array_to_string(
    array(select public.brand_fold(s) from unnest(array[p_name] || coalesce(p_aliases, '{}')) as s),
    '|') || '|';
$$;

comment on function public.brand_fold_all(text, text[]) is
  'A brand''s name and aliases, each through brand_fold, between | marks: the text behind brands_fold_trgm_idx (P4B.7).';

create index brands_fold_trgm_idx on public.brands
  using gin (public.brand_fold_all(name, aliases) extensions.gin_trgm_ops);

create function public.brand_link_candidates(p_keys text[])
returns table (
  id uuid,
  slug text,
  name text,
  aliases text[],
  wikidata_qid text,
  status text,
  merged_into_id uuid,
  review_status text,
  source_id uuid,
  locked_fields text[],
  fetched_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  with k as (
    select distinct public.brand_fold(key) as f
    from unnest(p_keys) as key
    where public.brand_fold(key) <> ''
  ),
  -- One pattern per key and form; each probe uses brands_fold_trgm_idx (LIKE ANY would not).
  p as (
    select '%|' || k.f || '%' as pat from k
    union all
    select '%|the' || k.f || '%' from k
  ),
  hit as (
    select distinct h.id
    from p
    cross join lateral (
      select b.id from public.brands b
      where public.brand_fold_all(b.name, b.aliases) like p.pat
    ) h
  )
  select b.id, b.slug::text, b.name, b.aliases, b.wikidata_qid, b.status::text, b.merged_into_id,
         b.review_status::text, b.source_id, b.locked_fields, b.fetched_at
  from hit join public.brands b on b.id = hit.id
  order by b.id;
$$;

comment on function public.brand_link_candidates(text[]) is
  'Brands whose name or an alias could have one of these brand keys (a superset; P4B.7, D-122). Pipeline only.';

revoke execute on function public.brand_link_candidates(text[]) from public, anon, authenticated;
grant execute on function public.brand_link_candidates(text[]) to service_role;
-- brand_fold and brand_fold_all stay executable by everyone: the index evaluates them on every
-- write to brands, whoever makes it (an admin through the portal, later).
