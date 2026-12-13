-- P5B.1 Hidden companies stay hidden in the ownership chain (D-144).
-- get_product and search_products run as their owner (D-117, D-118), so RLS doesn't hide a pending,
-- rejected or merged company for them: they joined brand_current_owner and company_ultimate_parent
-- with only the edges' review_status checked. Approving an edge to a pending company, or rejecting
-- a company that owns brands, would have shown that company on product pages.
-- Now a company is shown only when private.company_shown() holds (approved; active or defunct; the
-- defunct dead links are P5B.7's), at every step: a hidden direct owner means no owner at all, and
-- the chain stops at the last shown company below the first hidden one.
-- admin_review_edge also refuses to approve an edge whose brand or company is merged or rejected,
-- as admin_accept_brand_candidate and admin_add_brand_owner already do.

create function private.company_shown(p_review_status text, p_status text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_review_status = 'approved' and p_status in ('active', 'defunct');
$$;

comment on function private.company_shown(text, text) is
  'Whether users may see a company in an owner chain: approved, and not rejected or merged away (P5B.1, D-144). '
  'The security definer readers (get_product, search_products) apply it at every step of the chain.';

revoke execute on function private.company_shown(text, text) from public, anon, authenticated;

-- get_product --------------------------------------------------------------------------------

create or replace function public.get_product(p_id uuid)
returns table (
  product_id uuid,
  name text,
  gtin text,
  quantity_text text,
  image_key text,
  brand_name text,
  brand_slug text,
  owner_relation text,
  chain jsonb,
  labels text[],
  source_name text,
  source_url text,
  source_licence text,
  source_attribution text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id, p.name, p.gtin::text, p.quantity_text, p.image_key,
    b.name, b.slug::text, o.relation,
    coalesce((
      select jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'kind', c.kind) order by t.ord)
      from unnest(u.path) with ordinality as t(cid, ord)
      join public.companies c on c.id = t.cid
      where t.ord < coalesce((
        select min(h.ord)
        from unnest(u.path) with ordinality as h(cid, ord)
        join public.companies hc on hc.id = h.cid
        where not private.company_shown(hc.review_status, hc.status)
      ), 2147483647)
    ), '[]'::jsonb),
    coalesce((
      select array_agg(l.name order by l.name)
      from public.labels l
      where l.id = any (p.label_codes)
    ), '{}'),
    s.name,
    coalesce(p.source_url, replace(s.url_template, '{external_id}', p.external_id)),
    s.licence, s.attribution_text
  from public.products p
  join public.sources s on s.id = p.source_id
  left join public.brands b
    on b.id = p.brand_id and b.status = 'active' and b.review_status = 'approved'
  left join lateral (
    select bo.relation, bo.company_id
    from public.brand_current_owner bo
    join public.companies oc on oc.id = bo.company_id
    where bo.brand_id = b.id and private.company_shown(oc.review_status, oc.status)
  ) o on true
  left join public.company_ultimate_parent u on u.company_id = o.company_id
  where p.id = p_id
    and p.status = 'active' and p.review_status = 'approved' and not p.is_generic;
$$;

comment on function public.get_product(uuid) is
  'One visible product with brand, owner chain (nearest first), labels and source, for the product screen. '
  'Security definer with the anon visibility rules spelled out (P4B.2, D-118); a hidden company ends the chain (P5B.1, D-144).';

-- search_products ----------------------------------------------------------------------------

create or replace function public.search_products(q text, max_rows integer default 20, skip_rows integer default 0)
returns table (
  product_id uuid,
  name text,
  brand_name text,
  quantity_text text,
  image_key text,
  owner_company_slug text,
  owner_company_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := public.normalize_match_text(coalesce(search_products.q, ''));
  v_esc text;
begin
  if char_length(v_q) < 3 then
    return;
  end if;
  v_esc := replace(replace(replace(v_q, '\', '\'), '%', '\%'), '_', '\_');
  return query
  with hits as (
    select p.id
    from public.products p
    where p.name_key like '%' || v_esc || '%'
      and p.status = 'active' and p.review_status = 'approved' and not p.is_generic
    union
    select p.id
    from public.brands b
    join public.products p on p.brand_id = b.id
    where b.name_key like '%' || v_esc || '%'
      and b.status = 'active' and b.review_status = 'approved'
      and p.status = 'active' and p.review_status = 'approved' and not p.is_generic
  ),
  page as (
    select p.id, p.name, p.brand_id, p.quantity_text, p.image_key,
      (p.name_key like v_esc || '%') as starts, (p.name_key like '% ' || v_esc || '%') as word,
      extensions.similarity(p.name_key, v_q) as sim
    from hits h
    join public.products p on p.id = h.id
    order by starts desc, word desc, sim desc, p.name, p.id
    limit least(greatest(search_products.max_rows, 1), 50)
    offset greatest(search_products.skip_rows, 0)
  )
  select g.id, g.name, b.name, g.quantity_text, g.image_key, o.slug::text, o.name
  from page g
  left join public.brands b on b.id = g.brand_id and b.status = 'active' and b.review_status = 'approved'
  left join lateral (
    select oc.slug, oc.name
    from public.brand_current_owner bo
    join public.companies oc on oc.id = bo.company_id
    where bo.brand_id = b.id and private.company_shown(oc.review_status, oc.status)
  ) o on true
  order by g.starts desc, g.word desc, g.sim desc, g.name, g.id;
end;
$$;

comment on function public.search_products(text, integer, integer) is
  'Products whose name or brand name contains the typed text (3+ letters), best first. Security definer with the anon '
  'visibility rules spelled out, so the trigram index can serve it (P4B.1, D-117); a hidden owner is left out (P5B.1, D-144).';

-- admin_review_edge: no approving an edge whose ends are merged or rejected -------------------

create or replace function private.admin_review_edge(p_table text, p_id uuid, p_decision text, p_note text)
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
  v_relation text;
  v_valid_to date;
  v_brand uuid;
  v_company uuid;
  v_parent uuid;
  v_queue bigint[];
  v_settled jsonb := '{}';
  v_audit bigint;
begin
  if p_table is null or p_table not in ('brand_ownership', 'company_ownership') then
    raise exception 'Unknown edge table %', p_table using errcode = '22023';
  end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'Decision must be approve or reject' using errcode = '22023';
  end if;
  v_target := case p_decision when 'approve' then 'approved' else 'rejected' end;

  if p_table = 'brand_ownership' then
    select e.review_status, e.decision_method, e.relation, e.valid_to, e.brand_id, e.company_id
      into v_review, v_method, v_relation, v_valid_to, v_brand, v_company
      from public.brand_ownership e where e.id = p_id for update;
  else
    select e.review_status, e.decision_method, e.relation, e.valid_to, e.child_company_id, e.parent_company_id
      into v_review, v_method, v_relation, v_valid_to, v_company, v_parent
      from public.company_ownership e where e.id = p_id for update;
  end if;
  if v_review is null then
    raise exception 'No % row %', p_table, p_id using errcode = 'P0002';
  end if;
  if v_review in ('rejected', 'superseded') and v_review <> v_target then
    raise exception 'This edge was %; that decision stands', v_review using errcode = '55000';
  end if;
  if v_review = 'approved' and v_target = 'rejected' then
    raise exception 'This edge is approved; close it instead' using errcode = '55000';
  end if;
  if v_review = v_target
     and cardinality(private.admin_open_queue_ids(p_table, array[p_id::text])) = 0 then
    return jsonb_build_object('changed', false, 'table', p_table, 'id', p_id, 'review_status', v_review);
  end if;

  if v_target = 'approved' then
    if exists (select 1 from public.brands b where b.id = v_brand
                and (b.status in ('merged', 'rejected') or b.review_status in ('rejected', 'superseded'))) then
      raise exception 'The brand is merged or rejected' using errcode = '55000';
    end if;
    if exists (select 1 from public.companies c where c.id = v_company
                and (c.status in ('merged', 'rejected') or c.review_status in ('rejected', 'superseded'))) then
      raise exception 'The company is merged or rejected' using errcode = '55000';
    end if;
    if exists (select 1 from public.companies c where c.id = v_parent
                and (c.status in ('merged', 'rejected') or c.review_status in ('rejected', 'superseded'))) then
      raise exception 'The parent company is merged or rejected' using errcode = '55000';
    end if;
  end if;

  begin
    if p_table = 'brand_ownership' then
      update public.brand_ownership
         set review_status = v_target, reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
       where id = p_id;
    else
      update public.company_ownership
         set review_status = v_target, reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
       where id = p_id;
    end if;
  exception when unique_violation then
    raise exception '%', case p_table
      when 'brand_ownership' then 'This brand already has a current owner. Close that edge first.'
      else 'This company already has a controlling parent. Close that edge first.' end
      using errcode = '23505';
  end;

  v_queue := private.admin_resolve_queue(p_table, array[p_id::text], v_actor);
  if p_table = 'brand_ownership' and v_target = 'approved' and v_valid_to is null
     and v_relation in ('owner', 'private_label_of') then
    v_settled := private.admin_brand_owner_settled(v_brand, v_company, v_actor);
    v_queue := v_queue || array(select jsonb_array_elements_text(v_settled -> 'resolved_queue_ids')::bigint);
  end if;

  v_audit := private.admin_audit(v_actor, p_table, p_id::text, 'review',
    jsonb_build_object(
      'review_status', jsonb_build_array(v_review, v_target),
      'decision_method', jsonb_build_array(v_method, 'admin'),
      'resolved_queue_ids', to_jsonb(v_queue))
    || (v_settled - 'resolved_queue_ids'),
    p_note);

  return jsonb_build_object('changed', true, 'table', p_table, 'id', p_id, 'review_status', v_target,
    'resolved_queue_ids', to_jsonb(v_queue), 'audit_id', v_audit) || (v_settled - 'resolved_queue_ids');
end;
$$;
