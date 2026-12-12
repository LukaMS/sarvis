-- P5.19: the manual-entry page's list. The latest certifications, KnowTheChain ratings and company
-- events across every subject, each with its subject and citation. p_origin picks which:
-- 'manual' (entered by an admin, P5.14), 'legacy' (legacy-import rows, approved or still waiting
-- for a citation) or 'all'. Read only, security invoker: the admin RLS policies on the three
-- tables decide what is visible, like admin_entries.

create function public.admin_recent_entries(
  p_origin text default 'manual',
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_origin text := coalesce(p_origin, 'manual');
  v_result jsonb;
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if v_origin not in ('manual', 'legacy', 'all') then
    raise exception 'Unknown origin %', v_origin using errcode = '22023';
  end if;

  with e as (
    select 'certifications'::text as entry_table, x.id, to_jsonb(x) as entry, x.method,
           x.updated_at, x.source_id, x.document_id,
           case when x.product_id is not null then 'products'
                when x.brand_id is not null then 'brands' else 'companies' end as subject_table,
           coalesce(x.product_id, x.brand_id, x.company_id) as subject_id
      from public.certifications x
    union all
    select 'external_ratings', x.id, to_jsonb(x), x.method, x.updated_at, x.source_id,
           x.document_id, 'companies', x.company_id
      from public.external_ratings x
    union all
    select 'company_events', x.id, to_jsonb(x), x.method, x.updated_at, x.source_id,
           x.document_id, 'companies', x.company_id
      from public.company_events x
  ), f as (
    select * from e
     where v_origin = 'all'
        or (v_origin = 'manual' and e.method = 'manual')
        or (v_origin = 'legacy' and e.method = 'legacy-import')
  ), page as (
    select f.* from f order by f.updated_at desc, f.id limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'entry_table', p.entry_table,
               'subject_table', p.subject_table,
               'subject_id', p.subject_id,
               'subject_name', case p.subject_table
                   when 'companies' then (select c.name from public.companies c where c.id = p.subject_id)
                   when 'brands' then (select b.name from public.brands b where b.id = p.subject_id)
                   else (select pr.name from public.products pr where pr.id = p.subject_id) end,
               'entry', p.entry || jsonb_build_object(
                   'source_key', (select s.key from public.sources s where s.id = p.source_id),
                   'document_url', (select d.url from public.documents d where d.id = p.document_id)))
             order by p.updated_at desc, p.id)
        from page p), '[]'::jsonb))
    into v_result;
  return v_result;
end;
$$;

revoke execute on function public.admin_recent_entries(text, integer, integer) from public, anon;
grant execute on function public.admin_recent_entries(text, integer, integer) to authenticated;

comment on function public.admin_recent_entries(text, integer, integer) is
  'Admin: the latest certifications, ratings and company events across subjects, with subject and citation; p_origin manual | legacy | all (P5.19).';
