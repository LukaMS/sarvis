-- P7.14 Read model: a company's article links for the company page (D-182).
--
-- get_company_articles(slug, limit): the approved links of a company and of the brands it owns now,
-- newest first, one row per article, at most 30. Only the headline, publisher, date and link of the
-- article leave the database, with our stance and categories: no summary and no text (D-170).
--
-- What may show:
--   neutral      approved by an admin or by the owner's rule (P7.26, decision_method 'auto')
--   good, bad    approved by an admin only. A tagged link is reviewed first (owner, D-170), so one that
--                a job or the rule approved by mistake stays out.
-- The company must be one users may see (private.company_shown), and a brand's links need an approved,
-- active brand. Security definer with those rules spelled out, so an admin gets exactly what anon gets.

create function public.get_company_articles(p_slug text, p_limit integer default 30)
returns table (
  headline text,
  url text,
  publisher text,
  published_at timestamptz,
  stance text,
  categories text[],
  source_key text
)
language sql
stable
security definer
set search_path = ''
as $$
  with target as (
    -- As get_company: a merged company answers as the one it was merged into.
    select coalesce(m.id, c.id) as id
    from public.companies c
    left join public.companies m on m.id = c.merged_into_id
    where c.slug = p_slug
      and case when c.status = 'merged'
            then private.company_shown(m.review_status, m.status)
            else private.company_shown(c.review_status, c.status) end
  ),
  links as (
    select e.id, e.document_id, e.stance, e.categories, e.decision_method, true as own
    from target t
    join public.document_entities e on e.company_id = t.id
    where e.review_status = 'approved'
    union all
    select e.id, e.document_id, e.stance, e.categories, e.decision_method, false
    from target t
    join public.brand_current_owner o on o.company_id = t.id
    join public.brands b on b.id = o.brand_id and b.status = 'active' and b.review_status = 'approved'
    join public.document_entities e on e.brand_id = b.id
    where e.review_status = 'approved'
  ),
  shown as (
    -- An article linked to the company and to a brand shows once: a person's decision before the
    -- rule's, then the company's own link.
    select distinct on (l.document_id) l.*
    from links l
    where l.decision_method = 'admin' or (l.decision_method = 'auto' and l.stance = 'neutral')
    order by l.document_id, (l.decision_method = 'admin') desc, l.own desc, l.id
  )
  select coalesce(d.title, d.url), d.url, coalesce(d.publisher, d.domain), d.published_at,
         s.stance, s.categories, src.key
  from shown s
  join public.documents d on d.id = s.document_id
  join public.sources src on src.id = d.source_id
  order by d.published_at desc nulls last, s.id desc
  limit least(greatest(coalesce(p_limit, 30), 1), 30);
$$;

comment on function public.get_company_articles(text, integer) is
  'The approved article links of one visible company and its brands, newest first, one row per article, at most 30: '
  'headline, link, publisher, date, stance, categories and the source that found it (for its credit). A good or bad link '
  'only after an admin approved it. Security definer with the visibility rules spelled out (P7.14, D-182).';

revoke execute on function public.get_company_articles(text, integer) from public, anon, authenticated;
grant execute on function public.get_company_articles(text, integer) to anon, authenticated;
