-- P5B.7 Owners that no longer exist.
-- 1. search_companies serves `defunct` companies, so no ownership link is dead (get_company: next migration).
-- 2. defunct_owner_edges(): the approved current owner and parent edges that end at a defunct company, with the
--    successor (the defunct company's own approved parent) when one exists. The `defunct-owners` job queues
--    each one once. Edges are queued, not changed: the owner decides each in the portal.

-- search_companies: defunct companies are found too, active ones first ----------------------------

create or replace function public.search_companies(q text, max_rows integer default 20, skip_rows integer default 0)
returns table (
  slug text,
  name text,
  country text,
  kind text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_q text := public.normalize_match_text(coalesce(search_companies.q, ''));
  v_esc text;
begin
  if char_length(v_q) < 3 then
    return;
  end if;
  v_esc := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
  select c.slug::text, c.name, c.country::text, c.kind
  from public.companies c
  where c.status in ('active', 'defunct')
    and (
      public.normalize_match_text(c.name) like '%' || v_esc || '%'
      or exists (
        select 1 from unnest(c.aliases) as a(alias)
        where public.normalize_match_text(a.alias) like '%' || v_esc || '%'
      )
    )
  order by
    (c.status = 'active') desc,
    (public.normalize_match_text(c.name) like v_esc || '%') desc,
    extensions.similarity(public.normalize_match_text(c.name), v_q) desc,
    c.name,
    c.slug
  limit least(greatest(search_companies.max_rows, 1), 50)
  offset greatest(search_companies.skip_rows, 0);
end;
$$;

comment on function public.search_companies(text, integer, integer) is
  'Visible companies (active, then defunct) whose name or alias contains the typed text (3+ letters), best first (P4B.1, P5B.7).';

-- defunct_owner_edges ---------------------------------------------------------------------------

create function public.defunct_owner_edges()
returns table (
  edge_table text,
  edge_id uuid,
  subject_slug text,
  subject_name text,
  relation text,
  company_slug text,
  company_name text,
  successor_slug text,
  successor_name text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with defunct_edges as (
    select 'brand_ownership'::text as edge_table, o.id as edge_id, b.slug::text as subject_slug, b.name as subject_name,
           o.relation, o.company_id
    from public.brand_ownership o
    join public.brands b on b.id = o.brand_id and b.status in ('active', 'defunct') and b.review_status = 'approved'
    where o.review_status = 'approved' and o.valid_to is null and o.relation in ('owner', 'private_label_of')
    union all
    select 'company_ownership', e.id, ch.slug::text, ch.name, e.relation, e.parent_company_id
    from public.company_ownership e
    join public.companies ch on ch.id = e.child_company_id and ch.status in ('active', 'defunct')
    where e.review_status = 'approved' and e.valid_to is null
      and e.relation in ('subsidiary', 'majority_stake', 'division')
  )
  select d.edge_table, d.edge_id, d.subject_slug, d.subject_name, d.relation,
         c.slug::text, c.name, s.slug::text, s.name
  from defunct_edges d
  join public.companies c on c.id = d.company_id and c.status = 'defunct'
  left join lateral (
    select sp.slug, sp.name
    from public.company_ownership pe
    join public.companies sp on sp.id = pe.parent_company_id and sp.status = 'active'
    where pe.child_company_id = c.id and pe.review_status = 'approved' and pe.valid_to is null
      and pe.relation in ('subsidiary', 'majority_stake', 'division')
    limit 1
  ) s on true
  where not exists (
    select 1 from public.review_queue q
    where q.item_table = d.edge_table and q.item_id = d.edge_id::text
  )
  order by d.edge_table, d.edge_id;
$$;

comment on function public.defunct_owner_edges() is
  'Approved current owner and parent edges that end at a defunct company and have no queue row yet, with the successor when the catalog knows one. Read by the defunct-owners job (P5B.7).';

revoke execute on function public.defunct_owner_edges() from public, anon, authenticated;
grant execute on function public.defunct_owner_edges() to service_role;
