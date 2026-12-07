-- P4.14 Brand -> company candidates (D-103). Two pipeline-only reads for the brand-candidates job.
--
-- brand_company_subjects: the brands the job works on, in id order, a page at a time. A brand is
-- `eligible` when it is approved, active or defunct, has no current approved owner and no accepted
-- brand_company candidate. Brands that aren't eligible are returned only while they still hold
-- pending brand_company candidates, so the job can supersede them. Each row carries the brand's
-- product count and its multi-part OFF brand strings with their counts (the "text names a
-- company" rule), at most 20.
--
-- brand_company_trigram: for each name, the closest approved companies by trigram similarity of
-- normalize_match_text(name), through the companies_name_trgm_idx expression index with the %
-- operator (not a full scan). `ord` is the name's 1-based position in the input array.
create function public.brand_company_subjects(
  after_id uuid,
  max_rows integer
)
returns table (
  id uuid,
  slug text,
  name text,
  aliases text[],
  products bigint,
  co_texts jsonb,
  eligible boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with b as (
    select
      b.id,
      b.slug::text as slug,
      b.name,
      b.aliases,
      (
        b.review_status = 'approved'
        and b.status in ('active', 'defunct')
        and not exists (
          select 1 from public.brand_ownership o
          where o.brand_id = b.id
            and o.relation in ('owner', 'private_label_of')
            and o.valid_to is null
            and o.review_status = 'approved'
        )
        and not exists (
          select 1 from public.match_candidates m
          where m.kind = 'brand_company' and m.subject_id = b.id and m.status = 'accepted'
        )
      ) as eligible
    from public.brands b
    where brand_company_subjects.after_id is null or b.id > brand_company_subjects.after_id
  )
  select
    b.id,
    b.slug,
    b.name,
    b.aliases,
    (select count(*) from public.products p where p.brand_id = b.id) as products,
    coalesce(
      (
        select jsonb_agg(jsonb_build_object('t', x.t, 'n', x.n) order by x.n desc, x.t)
        from (
          select p.brand_text as t, count(*) as n
          from public.products p
          where p.brand_id = b.id and p.brand_text like '%,%'
          group by p.brand_text
          order by count(*) desc, p.brand_text
          limit 20
        ) x
      ),
      '[]'::jsonb
    ) as co_texts,
    b.eligible
  from b
  where b.eligible
    or exists (
      select 1 from public.match_candidates m
      where m.kind = 'brand_company' and m.subject_id = b.id and m.status = 'pending'
    )
  order by b.id
  limit brand_company_subjects.max_rows;
$$;

comment on function public.brand_company_subjects(uuid, integer) is
  'Brands for the brand-candidates job, in id order: eligible ones (approved, no current owner) and any still holding pending brand_company candidates. Pipeline only (P4.14, D-103).';

revoke execute on function public.brand_company_subjects(uuid, integer) from public, anon, authenticated;
grant execute on function public.brand_company_subjects(uuid, integer) to service_role;

create function public.brand_company_trigram(
  names text[],
  min_similarity real,
  max_per_name integer
)
returns table (ord integer, company_id uuid, similarity real)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  -- The % operator compares against this threshold; local to the transaction.
  perform set_config('pg_trgm.similarity_threshold', brand_company_trigram.min_similarity::text, true);
  return query
  select n.ord::integer, c.id, c.sim
  from (
    select u.ord, public.normalize_match_text(u.name) as q
    from unnest(brand_company_trigram.names) with ordinality as u(name, ord)
    where u.name is not null
  ) n
  cross join lateral (
    select
      co.id,
      extensions.similarity(public.normalize_match_text(co.name), n.q) as sim
    from public.companies co
    where public.normalize_match_text(co.name) operator(extensions.%) n.q
      and co.review_status = 'approved'
      and co.status in ('active', 'defunct')
    order by sim desc, co.id
    limit brand_company_trigram.max_per_name
  ) c;
end;
$$;

comment on function public.brand_company_trigram(text[], real, integer) is
  'Closest approved companies per name by trigram similarity, through the companies name index with %. Pipeline only (P4.14, D-103).';

revoke execute on function public.brand_company_trigram(text[], real, integer) from public, anon, authenticated;
grant execute on function public.brand_company_trigram(text[], real, integer) to service_role;
