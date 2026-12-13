-- P5B.18 Review screens: certifications and ended ownership.
--
--  1. admin_product_review and admin_brand_review list the open queue rows of the subject's
--     certifications, so the 14 legacy product certifications (and any brand ones) show on the page
--     they open. The screens decide them through the P5.14 entry RPCs (admin_save_certification =
--     cite and approve, admin_retract_entry = dismiss), which resolve those rows.
--  2. admin_end_edge: an approved, current ownership edge ended on a date, with a required citation.
--     The edge stays approved (history), so brand-candidates doesn't block the old owner the way a
--     rejection ("close as wrong") does. Ending a brand's only current owner opens a "brand" queue
--     row to find the new owner. admin_close_edge no longer takes a date: ending needs a citation.
--  3. admin_company_review: "current" in brand_edges (order and the 200-row cut) uses the one
--     meaning of owner (owner, private_label_of; approved; no end date), not any relation.

-- ---------------------------------------------------------------------------------------------
-- 2. Ending an edge.

create or replace function private.admin_close_edge(p_table text, p_id uuid, p_note text, p_valid_to date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_review text;
  v_method text;
  v_valid_to date;
  v_brand uuid;
  v_relation text;
  v_priority smallint;
  v_requeued bigint;
  v_queue bigint[];
  v_audit bigint;
begin
  if p_table is null or p_table not in ('brand_ownership', 'company_ownership') then
    raise exception 'Unknown edge table %', p_table using errcode = '22023';
  end if;
  if p_valid_to is not null then
    raise exception 'To end an ownership on a date, use admin_end_edge with a citation' using errcode = '22023';
  end if;
  if p_table = 'brand_ownership' then
    select e.review_status, e.decision_method, e.valid_to, e.brand_id, e.relation
      into v_review, v_method, v_valid_to, v_brand, v_relation
      from public.brand_ownership e where e.id = p_id for update;
  else
    select e.review_status, e.decision_method, e.valid_to into v_review, v_method, v_valid_to
      from public.company_ownership e where e.id = p_id for update;
  end if;
  if v_review is null then
    raise exception 'No % row %', p_table, p_id using errcode = 'P0002';
  end if;

  if v_review = 'rejected' then
    return jsonb_build_object('changed', false, 'table', p_table, 'id', p_id, 'review_status', v_review);
  end if;
  if v_review <> 'approved' then
    raise exception 'Only an approved edge can be closed; this one is %', v_review using errcode = '55000';
  end if;
  if p_table = 'brand_ownership' then
    select max(q.priority) into v_priority
      from public.review_queue q
     where q.status = 'open' and q.item_table = 'brand_ownership' and q.item_id = p_id::text;
    update public.brand_ownership
       set review_status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
     where id = p_id;
  else
    update public.company_ownership
       set review_status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
     where id = p_id;
  end if;

  v_queue := private.admin_resolve_queue(p_table, array[p_id::text], v_actor);

  -- Rejecting the brand's only current owner puts the brand back in the queue (apply-brand-links
  -- queues a brand once, and brand-candidates never re-proposes a decided pair).
  if p_table = 'brand_ownership'
     and v_relation in ('owner', 'private_label_of') and v_valid_to is null
     and not exists (select 1 from public.brand_ownership e
                      where e.brand_id = v_brand and e.relation in ('owner', 'private_label_of')
                        and e.valid_to is null and e.review_status = 'approved')
     and not exists (select 1 from public.review_queue q
                      where q.status = 'open' and q.item_table = 'brands' and q.item_id = v_brand::text) then
    insert into public.review_queue (item_type, item_table, item_id, priority, reason)
    select 'brand', 'brands', b.id::text, coalesce(v_priority, 50),
           format('Brand "%s" (%s) has no owner after its owner edge was closed as wrong. Find its owner.',
                  b.name, b.slug)
      from public.brands b
     where b.id = v_brand
    returning id into v_requeued;
  end if;

  v_audit := private.admin_audit(v_actor, p_table, p_id::text, 'review',
    jsonb_build_object(
      'review_status', jsonb_build_array(v_review, 'rejected'),
      'decision_method', jsonb_build_array(v_method, 'admin'),
      'resolved_queue_ids', to_jsonb(v_queue),
      'requeued_queue_id', v_requeued),
    p_note);

  return jsonb_build_object('changed', true, 'table', p_table, 'id', p_id, 'review_status', 'rejected',
    'resolved_queue_ids', to_jsonb(v_queue), 'requeued_queue_id', v_requeued, 'audit_id', v_audit);
end;
$$;

-- An approved, current edge ended on p_valid_to (not in the future, not before its start), with
-- the page that says so. The citation goes in the audit row (the edge's own source_url stays the
-- evidence that it existed).
create function private.admin_end_edge(p_table text, p_id uuid, p_valid_to date, p_source_url text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_url text := private.admin_check_citation(p_source_url, true);
  v_review text;
  v_method text;
  v_valid_from date;
  v_valid_to date;
  v_brand uuid;
  v_company uuid;
  v_relation text;
  v_priority smallint;
  v_requeued bigint;
  v_queue bigint[];
  v_audit bigint;
begin
  if p_table is null or p_table not in ('brand_ownership', 'company_ownership') then
    raise exception 'Unknown edge table %', p_table using errcode = '22023';
  end if;
  if p_valid_to is null then
    raise exception 'The date the ownership ended is required' using errcode = '22023';
  end if;
  if p_valid_to > current_date then
    raise exception 'The end date % is in the future' , p_valid_to using errcode = '22023';
  end if;
  if p_table = 'brand_ownership' then
    select e.review_status, e.decision_method, e.valid_from, e.valid_to, e.brand_id, e.company_id, e.relation
      into v_review, v_method, v_valid_from, v_valid_to, v_brand, v_company, v_relation
      from public.brand_ownership e where e.id = p_id for update;
  else
    select e.review_status, e.decision_method, e.valid_from, e.valid_to
      into v_review, v_method, v_valid_from, v_valid_to
      from public.company_ownership e where e.id = p_id for update;
  end if;
  if v_review is null then
    raise exception 'No % row %', p_table, p_id using errcode = 'P0002';
  end if;
  if v_review = 'approved' and v_valid_to = p_valid_to then
    return jsonb_build_object('changed', false, 'table', p_table, 'id', p_id, 'valid_to', v_valid_to);
  end if;
  if v_review <> 'approved' then
    raise exception 'Only an approved edge can be ended; this one is %', v_review using errcode = '55000';
  end if;
  if v_valid_to is not null then
    raise exception 'This edge already ended on %', v_valid_to using errcode = '55000';
  end if;
  if v_valid_from is not null and p_valid_to < v_valid_from then
    raise exception 'The end date % is before the start date %', p_valid_to, v_valid_from using errcode = '22023';
  end if;

  if p_table = 'brand_ownership' then
    select max(q.priority) into v_priority
      from public.review_queue q
     where q.status = 'open' and q.item_table = 'brand_ownership' and q.item_id = p_id::text;
    update public.brand_ownership
       set valid_to = p_valid_to, reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
     where id = p_id;
  else
    update public.company_ownership
       set valid_to = p_valid_to, reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
     where id = p_id;
  end if;

  v_queue := private.admin_resolve_queue(p_table, array[p_id::text], v_actor);

  -- The brand's only current owner ended: the brand comes back to find its new owner.
  if p_table = 'brand_ownership'
     and v_relation in ('owner', 'private_label_of')
     and not exists (select 1 from public.brand_ownership e
                      where e.brand_id = v_brand and e.relation in ('owner', 'private_label_of')
                        and e.valid_to is null and e.review_status = 'approved')
     and not exists (select 1 from public.review_queue q
                      where q.status = 'open' and q.item_table = 'brands' and q.item_id = v_brand::text) then
    insert into public.review_queue (item_type, item_table, item_id, priority, reason)
    select 'brand', 'brands', b.id::text, coalesce(v_priority, 50),
           format('Brand "%s" (%s) has no current owner: its ownership by %s ended on %s. Find its new owner.',
                  b.name, b.slug, c.name, to_char(p_valid_to, 'YYYY-MM-DD'))
      from public.brands b, public.companies c
     where b.id = v_brand and c.id = v_company
    returning id into v_requeued;
  end if;

  v_audit := private.admin_audit(v_actor, p_table, p_id::text, 'review',
    jsonb_build_object(
      'valid_to', jsonb_build_array(null, p_valid_to),
      'citation_url', v_url,
      'decision_method', jsonb_build_array(v_method, 'admin'),
      'resolved_queue_ids', to_jsonb(v_queue),
      'requeued_queue_id', v_requeued),
    p_note);

  return jsonb_build_object('changed', true, 'table', p_table, 'id', p_id, 'review_status', 'approved',
    'valid_to', p_valid_to, 'citation_url', v_url, 'resolved_queue_ids', to_jsonb(v_queue),
    'requeued_queue_id', v_requeued, 'audit_id', v_audit);
end;
$$;

revoke execute on function private.admin_end_edge(text, uuid, date, text, text) from public, anon;
grant execute on function private.admin_end_edge(text, uuid, date, text, text) to authenticated;

create function public.admin_end_edge(p_table text, p_id uuid, p_valid_to date, p_source_url text, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_end_edge(p_table, p_id, p_valid_to, p_source_url, p_note); $$;

revoke execute on function public.admin_end_edge(text, uuid, date, text, text) from public, anon;
grant execute on function public.admin_end_edge(text, uuid, date, text, text) to authenticated;

comment on function public.admin_end_edge(text, uuid, date, text, text) is
  'Admin: an approved, current brand or parent ownership edge ended on a date, with a citation; re-queues a brand left with no owner (P5B.18).';
comment on function public.admin_close_edge(text, uuid, text, date) is
  'Admin: close an approved edge as wrong (rejected). Ending on a date is admin_end_edge (P5.2, P5B.4, P5B.18).';

-- ---------------------------------------------------------------------------------------------
-- 1. Certification queue rows on the product and brand review pages.

create or replace function public.admin_product_review(p_product_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_product jsonb;
  v_ids text[];
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  select to_jsonb(p) || jsonb_build_object(
           'source_key', s.key,
           'brand', (select jsonb_build_object('id', b.id, 'slug', b.slug, 'name', b.name,
                       'status', b.status, 'review_status', b.review_status)
                       from public.brands b where b.id = p.brand_id),
           'category', (select jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'level', c.level)
                          from public.categories c where c.id = p.category_id))
    into v_product
    from public.products p join public.sources s on s.id = p.source_id
   where p.id = p_product_id;
  if v_product is null then
    raise exception 'No product %', p_product_id using errcode = 'P0002';
  end if;

  select coalesce(array_agg(x), '{}') into v_ids from (
    select p_product_id::text x
    union all select f.id::text from public.product_features f where f.product_id = p_product_id
    union all select t.id::text from public.transparency_steps t where t.product_id = p_product_id
    union all select c.id::text from public.certifications c where c.product_id = p_product_id
  ) y;

  return jsonb_build_object(
    'product', v_product,
    'features', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('source_key', s.key,
               'queue_id', (select q.id from public.review_queue q
                             where q.status = 'open' and q.item_table = 'product_features' and q.item_id = x.id::text
                             order by q.id limit 1))
             order by x.sort_order, x.created_at)
        from public.product_features x join public.sources s on s.id = x.source_id
       where x.product_id = p_product_id), '[]'),
    'steps', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('source_key', s.key,
               'queue_id', (select q.id from public.review_queue q
                             where q.status = 'open' and q.item_table = 'transparency_steps' and q.item_id = x.id::text
                             order by q.id limit 1))
             order by x.step_number)
        from public.transparency_steps x join public.sources s on s.id = x.source_id
       where x.product_id = p_product_id), '[]'),
    'queue', coalesce((
      select jsonb_agg(to_jsonb(q) order by q.id)
        from public.review_queue q
       where q.status = 'open' and q.item_id = any (v_ids)
         and q.item_table in ('products', 'product_features', 'transparency_steps', 'certifications')), '[]'));
end;
$$;

comment on function public.admin_product_review(uuid) is
  'Admin: one product with brand, category, source, features, steps and open queue rows, its certifications'' included (P5.7, D-131, P5B.18).';

create or replace function public.admin_brand_review(p_brand_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_brand jsonb;
  v_edges jsonb;
  v_candidates jsonb;
  v_edge_ids text[];
  v_candidate_ids text[];
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  select to_jsonb(b) - 'match_key' - 'name_key' || jsonb_build_object('source_key', s.key)
    into v_brand
    from public.brands b join public.sources s on s.id = b.source_id
   where b.id = p_brand_id;
  if v_brand is null then
    raise exception 'No brand %', p_brand_id using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(x.j order by x.current desc, x.review_rank, x.created_at desc), '[]'),
         coalesce(array_agg(x.id::text), '{}')
    into v_edges, v_edge_ids
    from (
      select e.id, e.created_at,
             (e.valid_to is null) as current,
             case e.review_status when 'approved' then 0 when 'pending' then 1 else 2 end as review_rank,
             to_jsonb(e)
             || jsonb_build_object(
                  'source_key', s.key,
                  'company', jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name,
                    'status', c.status, 'review_status', c.review_status, 'country', c.country),
                  'sources', coalesce((
                    select jsonb_agg(to_jsonb(es) || jsonb_build_object('source_key', s2.key) order by es.id)
                      from public.edge_sources es join public.sources s2 on s2.id = es.source_id
                     where es.brand_ownership_id = e.id), '[]')) as j
        from public.brand_ownership e
        join public.sources s on s.id = e.source_id
        join public.companies c on c.id = e.company_id
       where e.brand_id = p_brand_id
    ) x;

  select coalesce(jsonb_agg(x.j order by x.pending desc, x.score desc, x.id), '[]'),
         coalesce(array_agg(x.id::text), '{}')
    into v_candidates, v_candidate_ids
    from (
      select m.id, m.score, (m.status = 'pending') as pending,
             to_jsonb(m)
             || jsonb_build_object('company', jsonb_build_object('id', c.id, 'slug', c.slug,
                  'name', c.name, 'status', c.status, 'review_status', c.review_status,
                  'country', c.country)) as j
        from public.match_candidates m
        join public.companies c on c.id = m.candidate_id
       where m.kind = 'brand_company' and m.subject_id = p_brand_id
    ) x;

  return jsonb_build_object(
    'brand', v_brand,
    'product_count', (select count(*) from public.products p where p.brand_id = p_brand_id and p.status = 'active'),
    'owner_edges', v_edges,
    'candidates', v_candidates,
    'queue', coalesce((
      select jsonb_agg(to_jsonb(q) order by q.priority desc, q.created_at)
        from public.review_queue q
       where q.status = 'open'
         and ((q.item_table = 'brands' and q.item_id = p_brand_id::text)
           or (q.item_table = 'brand_ownership' and q.item_id = any (v_edge_ids))
           or (q.item_table = 'match_candidates' and q.item_id = any (v_candidate_ids))
           or (q.item_table = 'certifications' and q.item_id in (
                 select c.id::text from public.certifications c where c.brand_id = p_brand_id)))), '[]'));
end;
$$;


-- 3. admin_company_review: "current" brand edges are the brands it owns today.

create or replace function public.admin_company_review(p_company_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_company jsonb;
  v_brands jsonb;
  v_brand_edge_ids text[];
  v_parents jsonb;
  v_children jsonb;
  v_company_edge_ids text[];
  v_candidates jsonb;
  v_candidate_ids text[];
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  select to_jsonb(c) || jsonb_build_object('source_key', s.key)
    into v_company
    from public.companies c join public.sources s on s.id = c.source_id
   where c.id = p_company_id;
  if v_company is null then
    raise exception 'No company %', p_company_id using errcode = 'P0002';
  end if;

  -- Brands it owns or owned (edges to this company), largest first, at most 200.
  select coalesce(jsonb_agg(x.j order by x.current desc, x.products desc, x.slug), '[]'),
         coalesce(array_agg(x.id::text), '{}')
    into v_brands, v_brand_edge_ids
    from (
      select e.id, b.slug,
             (e.valid_to is null and e.review_status = 'approved' and e.relation in ('owner', 'private_label_of')) as current,
             pc.n as products,
             to_jsonb(e)
             || jsonb_build_object(
                  'source_key', s.key,
                  'brand', jsonb_build_object('id', b.id, 'slug', b.slug, 'name', b.name,
                    'status', b.status, 'review_status', b.review_status, 'product_count', pc.n)) as j
        from public.brand_ownership e
        join public.brands b on b.id = e.brand_id
        join public.sources s on s.id = e.source_id
        cross join lateral (
          select count(*) as n from public.products p where p.brand_id = b.id and p.status = 'active') pc
       where e.company_id = p_company_id
       order by (e.valid_to is null and e.review_status = 'approved' and e.relation in ('owner', 'private_label_of')) desc, pc.n desc, b.slug
       limit 200
    ) x;

  select coalesce(jsonb_agg(x.j order by x.current desc, x.review_rank, x.created_at desc), '[]')
    into v_parents
    from (
      select e.created_at, (e.valid_to is null) as current,
             case e.review_status when 'approved' then 0 when 'pending' then 1 else 2 end as review_rank,
             to_jsonb(e)
             || jsonb_build_object(
                  'source_key', s.key,
                  'parent', jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name,
                    'kind', c.kind, 'status', c.status, 'review_status', c.review_status),
                  'sources', coalesce((
                    select jsonb_agg(to_jsonb(es) || jsonb_build_object('source_key', s2.key) order by es.id)
                      from public.edge_sources es join public.sources s2 on s2.id = es.source_id
                     where es.company_ownership_id = e.id), '[]')) as j
        from public.company_ownership e
        join public.sources s on s.id = e.source_id
        join public.companies c on c.id = e.parent_company_id
       where e.child_company_id = p_company_id
    ) x;

  select coalesce(jsonb_agg(x.j order by x.current desc, x.slug), '[]')
    into v_children
    from (
      select c.slug, (e.valid_to is null and e.review_status = 'approved') as current,
             to_jsonb(e)
             || jsonb_build_object(
                  'source_key', s.key,
                  'child', jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name,
                    'kind', c.kind, 'status', c.status, 'review_status', c.review_status)) as j
        from public.company_ownership e
        join public.sources s on s.id = e.source_id
        join public.companies c on c.id = e.child_company_id
       where e.parent_company_id = p_company_id
       order by (e.valid_to is null and e.review_status = 'approved') desc, c.slug
       limit 200
    ) x;

  select coalesce(array_agg(e.id::text), '{}') into v_company_edge_ids
    from public.company_ownership e
   where e.child_company_id = p_company_id or e.parent_company_id = p_company_id;

  -- Brands that may belong to it: pending brand_company candidates naming it, best first.
  select coalesce(jsonb_agg(x.j order by x.score desc, x.id), '[]'),
         coalesce(array_agg(x.id::text), '{}')
    into v_candidates, v_candidate_ids
    from (
      select m.id, m.score,
             to_jsonb(m)
             || jsonb_build_object('brand', jsonb_build_object('id', b.id, 'slug', b.slug,
                  'name', b.name, 'status', b.status, 'review_status', b.review_status)) as j
        from public.match_candidates m
        join public.brands b on b.id = m.subject_id
       where m.kind = 'brand_company' and m.candidate_id = p_company_id and m.status = 'pending'
       order by m.score desc, m.id
       limit 100
    ) x;

  return jsonb_build_object(
    'company', v_company,
    'brand_count', (select count(*) from public.brand_ownership e
                     where e.company_id = p_company_id and e.valid_to is null and e.review_status = 'approved'
                       and e.relation in ('owner', 'private_label_of')),
    'product_count', (select count(*) from public.products p
                       join public.brand_ownership e on e.brand_id = p.brand_id
                      where e.company_id = p_company_id and e.valid_to is null and e.review_status = 'approved'
                        and e.relation in ('owner', 'private_label_of') and p.status = 'active'),
    'ultimate_parent', (select to_jsonb(u) from public.company_ultimate_parent u where u.company_id = p_company_id),
    'brand_edges', v_brands,
    'parent_edges', v_parents,
    'child_edges', v_children,
    'candidates', v_candidates,
    'queue', coalesce((
      select jsonb_agg(to_jsonb(q) order by q.priority desc, q.created_at)
        from public.review_queue q
       where q.status = 'open'
         and ((q.item_table = 'companies' and q.item_id = p_company_id::text)
           or (q.item_table = 'company_ownership' and q.item_id = any (v_company_edge_ids))
           or (q.item_table = 'brand_ownership' and q.item_id = any (v_brand_edge_ids))
           or (q.item_table = 'match_candidates' and q.item_id = any (v_candidate_ids)))), '[]'));
end;
$$;
