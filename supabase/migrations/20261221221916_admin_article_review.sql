-- P7.13 Article review: the read and the decisions (D-181).
--
-- An article link is a document_entities row: one document about one company or one brand, with a
-- relevance, a stance and rubric categories. The tagging job (P7.25) writes it `pending`; the
-- owner's rule (P7.26) may approve a neutral one (decision_method 'auto'); everything else waits
-- for a person. Decisions follow the P5.2 pattern: security definer in `private`,
-- private.admin_actor() first, reviewed_by = auth.uid(), one audit_log row per link with
-- [old, new] and the note, the link's open queue rows resolved, a public invoker wrapper.
--
--   admin_review_articles(ids, decision, note)   up to 100 links in one transaction, all or none:
--       approve  a pending link is shown. A link the rule showed becomes the admin's decision, so
--                neither the rule nor the cap touches it again.
--       reject   a pending link is never shown.
--       hide     a shown link (by the rule or by an admin) becomes `rejected` with the admin as
--                reviewer. Rejected stands: no later decision, and no `pending` for the rule.
--   admin_retag_article(id, stance, categories, note)   corrects the tags and approves the link in
--       one decision. A pending row can't name a reviewer (document_entities_review_decided), so a
--       corrected link that stayed pending would look like the job's own. Changed tags make the
--       row's method `manual`; the model and the AI call stay, as who proposed the link.
--   admin_article_links(view, ...)   the links of one view, grouped by company, newest first:
--       review   pending, and tagged good or bad or with an open queue row
--       waiting  pending neutral links nobody queued (P7.26: a publisher off the allow-list)
--       rule     shown by the rule
--       approved approved by an admin
--
-- The queue: a `document_entity` row (item_table 'document_entities') is grouped under its company
-- or brand.
--
-- Errors (as in P5.2): 42501 not an admin, 22023 bad argument, P0002 no such row, 55000 the state
-- forbids it.

-- ---------------------------------------------------------------------------------------------
-- Approve, reject, hide

create function private.admin_review_articles(p_ids bigint[], p_decision text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_target text;
  v_ids bigint[];
  v_missing bigint;
  v_link public.document_entities;
  v_title text;
  v_queue bigint[];
  v_audit bigint;
  v_changed bigint[] := '{}';
  v_queues bigint[] := '{}';
  v_audits bigint[] := '{}';
begin
  if p_decision is null or p_decision not in ('approve', 'reject', 'hide') then
    raise exception 'Decision must be approve, reject or hide' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_ids from unnest(p_ids) x where x is not null;
  if cardinality(v_ids) = 0 then
    raise exception 'Choose at least one article link' using errcode = '22023';
  end if;
  if cardinality(v_ids) > 100 then
    raise exception 'At most 100 article links at a time' using errcode = '22023';
  end if;
  v_target := case p_decision when 'approve' then 'approved' else 'rejected' end;

  select x into v_missing from unnest(v_ids) x
   where not exists (select 1 from public.document_entities e where e.id = x) order by x limit 1;
  if v_missing is not null then
    raise exception 'No article link %', v_missing using errcode = 'P0002';
  end if;

  -- Locked in id order, so two batches that share links run one after the other.
  for v_link in
    select * from public.document_entities where id = any (v_ids) order by id for update
  loop
    if v_link.review_status = v_target and v_link.decision_method = 'admin'
       and cardinality(private.admin_open_queue_ids('document_entities', array[v_link.id::text])) = 0 then
      continue;
    end if;
    if (v_link.review_status in ('rejected', 'superseded') and v_link.review_status <> v_target)
       or (p_decision = 'reject' and v_link.review_status = 'approved')
       or (p_decision = 'hide' and v_link.review_status = 'pending') then
      select coalesce(d.title, d.url) into v_title from public.documents d where d.id = v_link.document_id;
      raise exception '"%" is %, so % was not applied to any link', left(v_title, 120),
        case v_link.review_status when 'approved' then 'already shown' when 'pending' then 'not shown yet'
          else v_link.review_status end, p_decision
        using errcode = '55000',
              hint = case v_link.review_status when 'approved' then 'Hide it instead.'
                       when 'pending' then 'Reject it instead.' else 'That decision stands.' end;
    end if;

    -- A row already decided the same way by an admin keeps its reviewer; only its queue row closes.
    if v_link.review_status <> v_target or v_link.decision_method is distinct from 'admin' then
      update public.document_entities
         set review_status = v_target, reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
       where id = v_link.id;
    end if;
    v_queue := private.admin_resolve_queue('document_entities', array[v_link.id::text], v_actor);
    v_audit := private.admin_audit(v_actor, 'document_entities', v_link.id::text, 'review',
      jsonb_build_object(
        'decision', p_decision,
        'review_status', jsonb_build_array(v_link.review_status, v_target),
        'decision_method', jsonb_build_array(v_link.decision_method, 'admin'),
        'document_id', v_link.document_id,
        'company_id', v_link.company_id,
        'brand_id', v_link.brand_id,
        'resolved_queue_ids', to_jsonb(v_queue)),
      p_note);
    v_changed := v_changed || v_link.id;
    v_queues := v_queues || v_queue;
    v_audits := v_audits || v_audit;
  end loop;

  return jsonb_build_object('changed', cardinality(v_changed) > 0, 'review_status', v_target,
    'changed_ids', to_jsonb(v_changed), 'unchanged', cardinality(v_ids) - cardinality(v_changed),
    'resolved_queue_ids', to_jsonb(v_queues), 'audit_ids', to_jsonb(v_audits));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Retag: correct the stance or the categories, and approve. A null argument keeps the value.

create function private.admin_retag_article(p_id bigint, p_stance text, p_categories text[], p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_all constant text[] := array['environment', 'labour', 'animal_welfare', 'politics_tax', 'human_rights'];
  v_link public.document_entities;
  v_stance text;
  v_categories text[];
  v_retagged boolean;
  v_queue bigint[];
  v_audit bigint;
begin
  if p_id is null then
    raise exception 'An article link id is required' using errcode = '22023';
  end if;
  if p_stance is not null and p_stance not in ('good', 'bad', 'neutral') then
    raise exception 'Stance must be good, bad or neutral' using errcode = '22023';
  end if;
  if p_categories is not null and (array_position(p_categories, null) is not null or not p_categories <@ v_all) then
    raise exception 'Unknown category in %', p_categories using errcode = '22023';
  end if;
  select * into v_link from public.document_entities where id = p_id for update;
  if v_link.id is null then
    raise exception 'No article link %', p_id using errcode = 'P0002';
  end if;
  if v_link.review_status in ('rejected', 'superseded') then
    raise exception 'This article link is %; that decision stands', v_link.review_status using errcode = '55000';
  end if;

  v_stance := coalesce(p_stance, v_link.stance);
  -- Each category once, in the rubric's order.
  select coalesce(array_agg(c order by array_position(v_all, c)), '{}') into v_categories
    from (select distinct unnest(coalesce(p_categories, v_link.categories)) as c) u;
  v_retagged := v_stance <> v_link.stance
    or not (v_categories <@ v_link.categories and v_link.categories <@ v_categories);

  if not v_retagged and v_link.review_status = 'approved' and v_link.decision_method = 'admin'
     and cardinality(private.admin_open_queue_ids('document_entities', array[p_id::text])) = 0 then
    return jsonb_build_object('changed', false, 'id', p_id, 'review_status', 'approved');
  end if;

  update public.document_entities
     set stance = v_stance,
         categories = case when v_retagged then v_categories else categories end,
         method = case when v_retagged then 'manual' else method end,
         method_version = case when v_retagged then 'admin-article-review@1.0.0' else method_version end,
         review_status = 'approved', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
   where id = p_id;
  v_queue := private.admin_resolve_queue('document_entities', array[p_id::text], v_actor);
  v_audit := private.admin_audit(v_actor, 'document_entities', p_id::text, 'review',
    jsonb_build_object(
      'decision', 'retag',
      'review_status', jsonb_build_array(v_link.review_status, 'approved'),
      'decision_method', jsonb_build_array(v_link.decision_method, 'admin'),
      'stance', case when v_stance <> v_link.stance then jsonb_build_array(v_link.stance, v_stance) end,
      'categories', case when v_retagged then jsonb_build_array(to_jsonb(v_link.categories), to_jsonb(v_categories)) end,
      'method', case when v_retagged then jsonb_build_array(v_link.method, 'manual') end,
      'method_version', case when v_retagged then jsonb_build_array(v_link.method_version, 'admin-article-review@1.0.0') end,
      'document_id', v_link.document_id,
      'company_id', v_link.company_id,
      'brand_id', v_link.brand_id,
      'resolved_queue_ids', to_jsonb(v_queue)),
    p_note);

  return jsonb_build_object('changed', true, 'id', p_id, 'review_status', 'approved', 'stance', v_stance,
    'categories', to_jsonb(v_categories), 'retagged', v_retagged,
    'resolved_queue_ids', to_jsonb(v_queue), 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Read. A brand's link is grouped under the brand's current owner. The counts per view and the
-- stance and publisher lists ignore the filter they belong to, so a chip shows what choosing it gives.

create function private.admin_article_links(
  p_view text, p_stance text, p_publisher text, p_company_id uuid, p_brand_id uuid, p_search text,
  p_limit integer, p_offset integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_view text := coalesce(p_view, 'review');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_result jsonb;
begin
  perform private.admin_actor();
  if v_view not in ('review', 'waiting', 'rule', 'approved') then
    raise exception 'Unknown view %', p_view using errcode = '22023';
  end if;
  if p_stance is not null and p_stance not in ('good', 'bad', 'neutral') then
    raise exception 'Stance must be good, bad or neutral' using errcode = '22023';
  end if;

  with queued as materialized (
    select q.item_id from public.review_queue q
     where q.status = 'open' and q.item_table = 'document_entities'
  ),
  links as materialized (
    select e.id, e.document_id, e.relevance, e.stance, e.categories, e.model, e.method, e.method_version,
           e.review_status, e.decision_method, e.reviewed_at, e.fetched_at, e.brand_id,
           case
             when e.review_status = 'approved' and e.decision_method = 'auto' then 'rule'
             when e.review_status = 'approved' then 'approved'
             when e.stance in ('good', 'bad') or e.id::text in (select item_id from queued) then 'review'
             when e.stance = 'neutral' then 'waiting'
           end as view,
           d.url, d.domain, d.published_at,
           coalesce(d.title, d.url) as headline,
           coalesce(d.publisher, d.domain, 'Unknown publisher') as publisher,
           coalesce(d.published_at, e.fetched_at) as sort_at,
           b.name as brand_name, b.slug as brand_slug,
           c.id as company_id, c.name as company_name, c.slug as company_slug
      from public.document_entities e
      join public.documents d on d.id = e.document_id
      left join public.brands b on b.id = e.brand_id
      left join public.brand_ownership o on o.brand_id = e.brand_id
        and o.relation in ('owner', 'private_label_of') and o.valid_to is null and o.review_status = 'approved'
      left join public.companies c on c.id = coalesce(e.company_id, o.company_id)
     where e.review_status in ('pending', 'approved')
  ),
  scoped as (
    select * from links
     where view is not null
       and (p_company_id is null or company_id = p_company_id)
       and (p_brand_id is null or brand_id = p_brand_id)
       and (v_search is null
            or strpos(lower(headline), v_search) > 0
            or strpos(lower(publisher), v_search) > 0
            or strpos(lower(coalesce(company_name, '')), v_search) > 0
            or strpos(lower(coalesce(brand_name, '')), v_search) > 0)
  ),
  by_view as (
    select view, count(*) as n from scoped
     where (p_stance is null or stance = p_stance) and (p_publisher is null or publisher = p_publisher)
     group by view
  ),
  by_stance as (
    select stance, count(*) as n from scoped
     where view = v_view and (p_publisher is null or publisher = p_publisher) group by stance
  ),
  by_publisher as (
    select publisher, count(*) as n from scoped
     where view = v_view and (p_stance is null or stance = p_stance)
     group by publisher
     order by (publisher = p_publisher) is true desc, count(*) desc, publisher limit 12
  ),
  matched as (
    select s.*,
           coalesce(company_id, brand_id) as group_id,
           max(sort_at) over (partition by coalesce(company_id, brand_id)) as group_at
      from scoped s
     where view = v_view
       and (p_stance is null or stance = p_stance)
       and (p_publisher is null or publisher = p_publisher)
  ),
  page as (
    select m.*, row_number() over (order by group_at desc, group_id, sort_at desc, id desc) as rn
      from matched m
     order by rn limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'by_view', (select coalesce(jsonb_object_agg(view, n), '{}'::jsonb) from by_view),
    'by_stance', (select coalesce(jsonb_object_agg(stance, n), '{}'::jsonb) from by_stance),
    'publishers', (select coalesce(jsonb_agg(jsonb_build_object('publisher', publisher, 'n', n)
                            order by n desc, publisher), '[]'::jsonb) from by_publisher),
    -- The company or brand the list is narrowed to, also when it has no link left.
    'subject', case
      when p_brand_id is not null then
        (select jsonb_build_object('kind', 'brand', 'id', b.id, 'name', b.name) from public.brands b where b.id = p_brand_id)
      when p_company_id is not null then
        (select jsonb_build_object('kind', 'company', 'id', c.id, 'name', c.name) from public.companies c where c.id = p_company_id)
    end,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pg.id,
        'document_id', pg.document_id,
        'headline', pg.headline,
        'url', pg.url,
        'publisher', pg.publisher,
        'domain', pg.domain,
        'published_at', pg.published_at,
        'fetched_at', pg.fetched_at,
        'company', case when pg.company_id is not null then
          jsonb_build_object('id', pg.company_id, 'slug', pg.company_slug, 'name', pg.company_name) end,
        'brand', case when pg.brand_id is not null then
          jsonb_build_object('id', pg.brand_id, 'slug', pg.brand_slug, 'name', pg.brand_name) end,
        'relevance', pg.relevance,
        'stance', pg.stance,
        'categories', to_jsonb(pg.categories),
        'model', pg.model,
        'method', pg.method,
        'method_version', pg.method_version,
        'review_status', pg.review_status,
        'shown_by_rule', pg.view = 'rule',
        'reviewed_at', pg.reviewed_at
      ) order by pg.rn)
      from page pg), '[]'::jsonb))
    into v_result;
  return v_result;
end;
$$;

revoke execute on function private.admin_review_articles(bigint[], text, text) from public, anon;
revoke execute on function private.admin_retag_article(bigint, text, text[], text) from public, anon;
revoke execute on function private.admin_article_links(text, text, text, uuid, uuid, text, integer, integer) from public, anon;
grant execute on function private.admin_review_articles(bigint[], text, text) to authenticated;
grant execute on function private.admin_retag_article(bigint, text, text[], text) to authenticated;
grant execute on function private.admin_article_links(text, text, text, uuid, uuid, text, integer, integer) to authenticated;

create function public.admin_review_articles(p_ids bigint[], p_decision text, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_review_articles(p_ids, p_decision, p_note); $$;

create function public.admin_retag_article(
  p_id bigint, p_stance text default null, p_categories text[] default null, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_retag_article(p_id, p_stance, p_categories, p_note); $$;

create function public.admin_article_links(
  p_view text default 'review', p_stance text default null, p_publisher text default null,
  p_company_id uuid default null, p_brand_id uuid default null, p_search text default null,
  p_limit integer default 50, p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.admin_article_links(p_view, p_stance, p_publisher, p_company_id, p_brand_id, p_search, p_limit, p_offset); $$;

revoke execute on function public.admin_review_articles(bigint[], text, text) from public, anon;
revoke execute on function public.admin_retag_article(bigint, text, text[], text) from public, anon;
revoke execute on function public.admin_article_links(text, text, text, uuid, uuid, text, integer, integer) from public, anon;
grant execute on function public.admin_review_articles(bigint[], text, text) to authenticated;
grant execute on function public.admin_retag_article(bigint, text, text[], text) to authenticated;
grant execute on function public.admin_article_links(text, text, text, uuid, uuid, text, integer, integer) to authenticated;

comment on function public.admin_review_articles(bigint[], text, text) is
  'Admin: approve, reject or hide up to 100 article links in one transaction, one audit row each; resolves their queue rows (P7.13, D-181).';
comment on function public.admin_retag_article(bigint, text, text[], text) is
  'Admin: correct an article link''s stance or categories and approve it, audited (P7.13, D-181).';
comment on function public.admin_article_links(text, text, text, uuid, uuid, text, integer, integer) is
  'Admin: article links to review, waiting, shown by the rule or approved, by company and newest first, paged (P7.13).';

-- ---------------------------------------------------------------------------------------------
-- The queue: an article link's row is grouped under its company or brand (the reader as in
-- 20261216163658, plus document_entities).

create or replace function private.admin_review_queue(
  p_type text default null,    -- item_type; null = all
  p_table text default null,   -- item_table, for legacy_fact rows; null = all
  p_search text default null,  -- part of the subject's name or slug
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_result jsonb;
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  with rq as (
    select q.id, q.item_type, q.item_table, q.reason, q.created_at,
           case
             when q.item_table in ('brands', 'match_candidates', 'brand_ownership') then 'brand'
             when q.item_table = 'products' then 'product'
             when q.item_table in ('companies', 'company_ownership', 'company_scores', 'score_events', 'company_events') then 'company'
             when q.item_table in ('product_features', 'transparency_steps') then 'product'
             when q.item_table = 'certifications' then
               case when ce.product_id is not null then 'product'
                    when ce.brand_id is not null then 'brand' else 'company' end
             when q.item_table = 'document_entities' then
               case when de.brand_id is not null then 'brand' when de.company_id is not null then 'company' else 'other' end
             when q.item_table = 'stories' then case when st.company_id is null then 'story' else 'company' end
             else 'other'
           end as subject_kind,
           case
             when q.item_table in ('brands', 'products', 'companies') then q.item_id
             when q.item_table = 'match_candidates' then mc.subject_id::text
             when q.item_table = 'brand_ownership' then bo.brand_id::text
             when q.item_table = 'company_ownership' then co.child_company_id::text
             when q.item_table = 'company_scores' then cs.company_id::text
             when q.item_table = 'score_events' then se.company_id::text
             when q.item_table = 'company_events' then cev.company_id::text
             when q.item_table = 'product_features' then pf.product_id::text
             when q.item_table = 'transparency_steps' then ts.product_id::text
             when q.item_table = 'certifications' then coalesce(ce.product_id, ce.brand_id, ce.company_id)::text
             when q.item_table = 'document_entities' then coalesce(de.brand_id::text, de.company_id::text, q.item_id)
             when q.item_table = 'stories' then coalesce(st.company_id::text, st.id::text)
             else q.item_id
           end as subject_id
      from public.review_queue q
      left join public.match_candidates mc on q.item_table = 'match_candidates' and mc.id::text = q.item_id
      left join public.brand_ownership bo on q.item_table = 'brand_ownership' and bo.id::text = q.item_id
      left join public.company_ownership co on q.item_table = 'company_ownership' and co.id::text = q.item_id
      left join public.company_scores cs on q.item_table = 'company_scores' and cs.id::text = q.item_id
      left join public.score_events se on q.item_table = 'score_events' and se.id::text = q.item_id
      left join public.company_events cev on q.item_table = 'company_events' and cev.id::text = q.item_id
      left join public.product_features pf on q.item_table = 'product_features' and pf.id::text = q.item_id
      left join public.transparency_steps ts on q.item_table = 'transparency_steps' and ts.id::text = q.item_id
      left join public.certifications ce on q.item_table = 'certifications' and ce.id::text = q.item_id
      left join public.document_entities de on q.item_table = 'document_entities' and de.id::text = q.item_id
      left join public.stories st on q.item_table = 'stories' and st.id::text = q.item_id
     where q.status = 'open'
  ),
  -- Chip counts: open rows per filter key, whatever the filter.
  chips as (
    select item_type as k, count(*) as n from rq group by item_type
    union all
    select item_type || ':' || item_table, count(*) from rq where item_type = 'legacy_fact' group by item_type, item_table
  ),
  filtered as (
    select * from rq
     where (p_type is null or item_type = p_type)
       and (p_table is null or item_table = p_table)
  ),
  by_kind_type as (
    select subject_kind, subject_id, item_type, item_table, count(*) as n from filtered group by 1, 2, 3, 4
  ),
  by_reason as (
    select subject_kind, subject_id, reason, count(*) as n,
           row_number() over (partition by subject_kind, subject_id order by count(*) desc, reason) as rn
      from filtered group by 1, 2, 3
  ),
  grouped as (
    select f.subject_kind, f.subject_id, count(*) as open_rows, min(f.created_at) as oldest
      from filtered f group by 1, 2
  ),
  subjects as (
    select g.subject_kind, g.subject_id, g.open_rows, g.oldest,
           coalesce(b.name, c.name, p.name, st.title, '(missing ' || g.subject_kind || ')') as name,
           coalesce(b.slug, c.slug) as slug,
           case g.subject_kind
             when 'brand' then (select count(*) from public.products x where x.brand_id = b.id)
             when 'company' then (select count(*) from public.products x
                                   where x.brand_id in (select o.brand_id from public.brand_ownership o
                                                         where o.company_id = c.id and o.valid_to is null
                                                           and o.review_status = 'approved'))
             when 'product' then 1
             else 0
           end as products
      from grouped g
      left join public.brands b on g.subject_kind = 'brand' and b.id = (case when g.subject_kind = 'brand' then g.subject_id::uuid end)
      left join public.companies c on g.subject_kind = 'company' and c.id = (case when g.subject_kind = 'company' then g.subject_id::uuid end)
      left join public.products p on g.subject_kind = 'product' and p.id = (case when g.subject_kind = 'product' then g.subject_id::uuid end)
      left join public.stories st on g.subject_kind = 'story' and st.id = (case when g.subject_kind = 'story' then g.subject_id::uuid end)
  ),
  matched as (
    select * from subjects s
     where v_search is null
        or strpos(lower(s.name), v_search) > 0
        or strpos(lower(coalesce(s.slug, '')), v_search) > 0
  ),
  page as (
    select * from matched
     order by products desc, open_rows desc, oldest, name, subject_id
     limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'open_rows', (select count(*) from rq),
    'by_type', (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from chips),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', pg.subject_kind,
        'id', pg.subject_id,
        'name', pg.name,
        'slug', pg.slug,
        'products', pg.products,
        'open_rows', pg.open_rows,
        'oldest', pg.oldest,
        'types', (select jsonb_object_agg(t.item_type || case when t.item_type = 'legacy_fact' then ':' || t.item_table else '' end, t.n)
                    from by_kind_type t where t.subject_kind = pg.subject_kind and t.subject_id = pg.subject_id),
        'reasons', (select jsonb_agg(jsonb_build_object('reason', r.reason, 'n', r.n) order by r.rn)
                      from by_reason r where r.subject_kind = pg.subject_kind and r.subject_id = pg.subject_id and r.rn <= 3)
      ) order by pg.products desc, pg.open_rows desc, pg.oldest, pg.name, pg.subject_id)
      from page pg), '[]'::jsonb))
    into v_result;

  return v_result;
end;
$$;

revoke execute on function private.admin_review_queue(text, text, text, integer, integer) from public, anon;
grant execute on function private.admin_review_queue(text, text, text, integer, integer) to authenticated;
