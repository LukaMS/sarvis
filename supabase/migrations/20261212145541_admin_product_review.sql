-- P5.7 Review one product with its legacy facts (D-131).
--
-- 1. admin_review_legacy_fact now also decides product_features and transparency_steps (approve or
--    dismiss with a note; same audit, queue and refusal rules as P5.6).
-- 2. admin_product_review(id): the product with its brand, category, source, its features and steps
--    (each with its open queue row) and open queue rows. products.gtin is unique, so there is no
--    same-GTIN twin to list; near-duplicates come from the matcher in the client.

create or replace function private.admin_review_legacy_fact(p_table text, p_id uuid, p_decision text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_target text;
  v_review text;
  v_method text;
  v_row_method text;
  v_doc uuid;
  v_queue bigint[];
  v_audit bigint;
begin
  if p_table is null or p_table not in ('company_scores', 'certifications', 'company_events', 'product_features', 'transparency_steps') then
    raise exception 'Unknown table %', p_table using errcode = '22023';
  end if;
  if p_decision is null or p_decision not in ('approve', 'dismiss') then
    raise exception 'Decision must be approve or dismiss' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'A note is required' using errcode = '22023';
  end if;
  v_target := case p_decision when 'approve' then 'approved' else 'rejected' end;

  if p_table = 'certifications' then
    select review_status, decision_method, method, document_id into v_review, v_method, v_row_method, v_doc
      from public.certifications where id = p_id for update;
  else
    execute format('select review_status, decision_method, method from public.%I where id = $1 for update', p_table)
      into v_review, v_method, v_row_method using p_id;
  end if;
  if v_review is null then
    raise exception 'No % row %', p_table, p_id using errcode = 'P0002';
  end if;
  if v_review in ('rejected', 'superseded') and v_review <> v_target then
    raise exception 'This row was %; that decision stands', v_review using errcode = '55000';
  end if;
  if v_target = 'approved' and p_table = 'company_scores' then
    raise exception 'A legacy score has no rubric, confidence or citation, so it can''t be approved. Dismiss it; Phase 7 scores the company with sources.'
      using errcode = '55000';
  end if;
  if v_target = 'approved' and p_table = 'certifications' and v_doc is null then
    raise exception 'An approved certification must cite a page, and this one has none.' using errcode = '55000';
  end if;

  if v_review = v_target
     and cardinality(private.admin_open_queue_ids(p_table, array[p_id::text])) = 0 then
    return jsonb_build_object('changed', false, 'table', p_table, 'id', p_id, 'review_status', v_review);
  end if;

  if v_review <> v_target then
    execute format(
      'update public.%I set review_status = $1, reviewed_by = $2, reviewed_at = now(), decision_method = ''admin'' where id = $3',
      p_table) using v_target, v_actor, p_id;
  end if;
  v_queue := private.admin_resolve_queue(p_table, array[p_id::text], v_actor,
    case p_decision when 'approve' then 'done' else 'dismissed' end);

  v_audit := private.admin_audit(v_actor, p_table, p_id::text, 'review',
    jsonb_build_object(
      'review_status', jsonb_build_array(v_review, v_target),
      'decision_method', jsonb_build_array(v_method, 'admin'),
      'resolved_queue_ids', to_jsonb(v_queue)),
    p_note);

  return jsonb_build_object('changed', true, 'table', p_table, 'id', p_id, 'review_status', v_target,
    'resolved_queue_ids', to_jsonb(v_queue), 'audit_id', v_audit);
end;
$$;

revoke execute on function private.admin_review_legacy_fact(text, uuid, text, text) from public, anon;
grant execute on function private.admin_review_legacy_fact(text, uuid, text, text) to authenticated;

create function public.admin_product_review(p_product_id uuid)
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
         and q.item_table in ('products', 'product_features', 'transparency_steps')), '[]'));
end;
$$;

revoke execute on function public.admin_product_review(uuid) from public, anon;
grant execute on function public.admin_product_review(uuid) to authenticated;

comment on function public.admin_product_review(uuid) is
  'Admin: one product with brand, category, source, features, steps and open queue rows (P5.7, D-131).';
