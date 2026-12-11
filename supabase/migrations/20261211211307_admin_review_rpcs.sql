-- P5.2 Review decisions: audited RPCs for the admin portal (D-125).
--
-- Every admin decision goes through one of these functions. Each one checks private.is_admin()
-- first, fills the review block with auth.uid() (D-052), resolves the item's open review_queue rows,
-- and writes exactly one audit_log row with actor_id, all in the caller's transaction. A merged or
-- rejected row is refused; a call that would change nothing returns {"changed": false} and writes
-- nothing.
--
-- Shape (supabase/README.md rule): the writers are SECURITY DEFINER functions in `private` (not
-- exposed by the Data API), with EXECUTE for authenticated only, and each has a SECURITY INVOKER
-- wrapper in `public` for rpc(). The two read functions are invoker: admins already read every row
-- through RLS.
--
-- Direct admin writes: the insert/update/delete grants on the catalog tables are revoked from the
-- API roles, so a signed-in admin can't change a catalog row without an audit row. The pipeline and
-- Supabase Studio use the service role and are unaffected. Bookkeeping tables (sources,
-- ingestion_runs, ingestion_run_events, raw_objects, validation_failures, ai_calls,
-- price_sanity_bounds) and audit_log's insert-as-yourself policy keep their admin access.
--
-- Errors the client maps (app/src/lib/admin/review.ts): 42501 not an admin, 22023 bad argument,
-- P0002 no such row, 55000 the row's state forbids the decision (merged, rejected, already
-- decided another way), 23505 the one-current-owner or one-controlling-parent rule, 23514 a check
-- (the ownership cycle trigger, valid_to before valid_from).

-- ---------------------------------------------------------------------------------------------
-- Helpers (private, not callable by API roles).

create function private.admin_actor()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- Resolves the open queue rows on these items. p_skip_types leaves rows of those item types open.
create function private.admin_resolve_queue(
  p_table text,
  p_ids text[],
  p_actor uuid,
  p_status text default 'done',
  p_skip_types text[] default '{}'
)
returns bigint[]
language sql
security definer
set search_path = ''
as $$
  with done as (
    update public.review_queue q
       set status = p_status, resolved_at = now(), resolved_by = p_actor
     where q.status = 'open'
       and q.item_table = p_table
       and q.item_id = any (p_ids)
       and not (q.item_type = any (p_skip_types))
    returning q.id
  )
  select coalesce(array_agg(id order by id), '{}') from done;
$$;

create function private.admin_open_queue_ids(p_table text, p_ids text[], p_skip_types text[] default '{}')
returns bigint[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(q.id order by q.id), '{}')
    from public.review_queue q
   where q.status = 'open' and q.item_table = p_table and q.item_id = any (p_ids)
     and not (q.item_type = any (p_skip_types));
$$;

create function private.admin_audit(
  p_actor uuid,
  p_table text,
  p_row_id text,
  p_action text,
  p_changes jsonb,
  p_note text
)
returns bigint
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_id, table_name, row_id, action, changes, note)
  values (p_actor, p_table, p_row_id, p_action, jsonb_strip_nulls(p_changes),
          nullif(left(btrim(coalesce(p_note, '')), 1000), ''))
  returning id;
$$;

-- A brand's owner is settled: its pending brand_company candidates for that company are accepted,
-- the others superseded, and their queue rows plus the brand's "no owner" row (item_type brand,
-- P4.16) resolved.
create function private.admin_brand_owner_settled(p_brand uuid, p_company uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_accepted bigint[];
  v_superseded bigint[];
  v_queue bigint[];
  v_more bigint[];
begin
  with a as (
    update public.match_candidates
       set status = 'accepted', decision_method = 'admin', decided_by = p_actor, decided_at = now()
     where kind = 'brand_company' and subject_id = p_brand and candidate_id = p_company
       and status = 'pending'
    returning id
  )
  select coalesce(array_agg(id order by id), '{}') into v_accepted from a;

  with s as (
    update public.match_candidates
       set status = 'superseded', decision_method = 'admin', decided_by = p_actor, decided_at = now()
     where kind = 'brand_company' and subject_id = p_brand and candidate_id <> p_company
       and status = 'pending'
    returning id
  )
  select coalesce(array_agg(id order by id), '{}') into v_superseded from s;

  v_queue := private.admin_resolve_queue(
    'match_candidates',
    (select coalesce(array_agg(x::text), '{}') from unnest(v_accepted || v_superseded) x),
    p_actor);
  v_more := private.admin_resolve_queue('brands', array[p_brand::text], p_actor, 'done',
    array['legacy_fact', 'company']);
  return jsonb_build_object(
    'accepted_candidate_ids', to_jsonb(v_accepted),
    'superseded_candidate_ids', to_jsonb(v_superseded),
    'resolved_queue_ids', to_jsonb(v_queue || v_more));
end;
$$;

revoke execute on function private.admin_actor() from public, anon, authenticated;
revoke execute on function private.admin_resolve_queue(text, text[], uuid, text, text[]) from public, anon, authenticated;
revoke execute on function private.admin_open_queue_ids(text, text[], text[]) from public, anon, authenticated;
revoke execute on function private.admin_audit(uuid, text, text, text, jsonb, text) from public, anon, authenticated;
revoke execute on function private.admin_brand_owner_settled(uuid, uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Approve or reject a company, brand or product.
--
-- pending -> approved | rejected; approved -> rejected. A rejected or superseded review, or a
-- merged or rejected status, is frozen. Approving resolves the row's open queue rows, except a
-- brand's "no owner" row (only an owner decision settles that). Rejecting a brand also supersedes
-- its pending brand_company candidates and resolves their queue rows.

create function private.admin_review_entity(p_table text, p_id uuid, p_decision text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_target text;
  v_status text;
  v_review text;
  v_method text;
  v_skip text[];
  v_queue bigint[];
  v_superseded bigint[] := '{}';
  v_audit bigint;
begin
  if p_table is null or p_table not in ('companies', 'brands', 'products') then
    raise exception 'Unknown table %', p_table using errcode = '22023';
  end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'Decision must be approve or reject' using errcode = '22023';
  end if;
  v_target := case p_decision when 'approve' then 'approved' else 'rejected' end;
  v_skip := case when p_table = 'brands' and v_target = 'approved' then array['brand'] else '{}' end;

  execute format('select status, review_status, decision_method from public.%I where id = $1 for update', p_table)
    into v_status, v_review, v_method using p_id;
  if v_review is null then
    raise exception 'No % row %', p_table, p_id using errcode = 'P0002';
  end if;
  if v_status in ('merged', 'rejected') then
    raise exception 'This row is %, so it can''t be reviewed', v_status using errcode = '55000';
  end if;
  if v_review in ('rejected', 'superseded') and v_review <> v_target then
    raise exception 'This row was %; that decision stands', v_review using errcode = '55000';
  end if;

  if v_review = v_target
     and cardinality(private.admin_open_queue_ids(p_table, array[p_id::text], v_skip)) = 0 then
    return jsonb_build_object('changed', false, 'table', p_table, 'id', p_id, 'review_status', v_review);
  end if;

  execute format(
    'update public.%I set review_status = $1, reviewed_by = $2, reviewed_at = now(), decision_method = ''admin'' where id = $3',
    p_table) using v_target, v_actor, p_id;

  v_queue := private.admin_resolve_queue(p_table, array[p_id::text], v_actor, 'done', v_skip);

  if p_table = 'brands' and v_target = 'rejected' then
    with s as (
      update public.match_candidates
         set status = 'superseded', decision_method = 'admin', decided_by = v_actor, decided_at = now()
       where kind = 'brand_company' and subject_id = p_id and status = 'pending'
      returning id
    )
    select coalesce(array_agg(id order by id), '{}') into v_superseded from s;
    v_queue := v_queue || private.admin_resolve_queue('match_candidates',
      (select coalesce(array_agg(x::text), '{}') from unnest(v_superseded) x), v_actor);
  end if;

  v_audit := private.admin_audit(v_actor, p_table, p_id::text, 'review',
    jsonb_build_object(
      'review_status', jsonb_build_array(v_review, v_target),
      'decision_method', jsonb_build_array(v_method, 'admin'),
      'resolved_queue_ids', to_jsonb(v_queue),
      'superseded_candidate_ids', case when cardinality(v_superseded) > 0 then to_jsonb(v_superseded) end),
    p_note);

  return jsonb_build_object('changed', true, 'table', p_table, 'id', p_id, 'review_status', v_target,
    'resolved_queue_ids', to_jsonb(v_queue), 'superseded_candidate_ids', to_jsonb(v_superseded),
    'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Approve or reject a pending brand or parent ownership edge. An approved edge is closed with
-- admin_close_edge, not rejected here. Approving a brand's current owner settles the brand's
-- candidates and "no owner" row.

create function private.admin_review_edge(p_table text, p_id uuid, p_decision text, p_note text)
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
    select e.review_status, e.decision_method, e.relation, e.valid_to
      into v_review, v_method, v_relation, v_valid_to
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

-- ---------------------------------------------------------------------------------------------
-- Accept a brand_company candidate: the brand's `owner` edge to the candidate company is created
-- (sarvis-derived, method derived, the candidate's matcher version, confidence = score,
-- match_candidate_id, as apply-brand-links writes it, D-105) or a pending one approved in place;
-- the brand's other pending candidates are superseded.

create function private.admin_accept_brand_candidate(p_candidate_id bigint, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_mc public.match_candidates%rowtype;
  v_brand_status text;
  v_brand_review text;
  v_owner uuid;
  v_edge uuid;
  v_edge_review text;
  v_action text;
  v_settled jsonb;
  v_queue bigint[];
  v_audit bigint;
begin
  select * into v_mc from public.match_candidates where id = p_candidate_id for update;
  if v_mc.id is null then
    raise exception 'No candidate %', p_candidate_id using errcode = 'P0002';
  end if;
  if v_mc.kind <> 'brand_company' then
    raise exception 'Candidate % is a % candidate, not brand_company', p_candidate_id, v_mc.kind
      using errcode = '22023';
  end if;
  if v_mc.status = 'accepted' then
    return jsonb_build_object('changed', false, 'candidate_id', p_candidate_id, 'status', 'accepted');
  end if;
  if v_mc.status <> 'pending' then
    raise exception 'This candidate was %; that decision stands', v_mc.status using errcode = '55000';
  end if;

  select b.status, b.review_status into v_brand_status, v_brand_review
    from public.brands b where b.id = v_mc.subject_id for update;
  if v_brand_status in ('merged', 'rejected') or v_brand_review in ('rejected', 'superseded') then
    raise exception 'The brand is %, so it takes no owner',
      case when v_brand_status in ('merged', 'rejected') then v_brand_status else v_brand_review end
      using errcode = '55000';
  end if;
  if exists (select 1 from public.companies c where c.id = v_mc.candidate_id
              and (c.status in ('merged', 'rejected') or c.review_status in ('rejected', 'superseded'))) then
    raise exception 'The candidate company is merged or rejected' using errcode = '55000';
  end if;

  select e.company_id into v_owner
    from public.brand_ownership e
   where e.brand_id = v_mc.subject_id and e.relation in ('owner', 'private_label_of')
     and e.valid_to is null and e.review_status = 'approved';
  if v_owner is not null and v_owner <> v_mc.candidate_id then
    raise exception 'This brand already has a current owner. Close that edge first.' using errcode = '23505';
  end if;

  select e.id, e.review_status into v_edge, v_edge_review
    from public.brand_ownership e
   where e.brand_id = v_mc.subject_id and e.company_id = v_mc.candidate_id
     and e.relation = 'owner' and e.valid_from is null
   for update;

  if v_edge is null then
    insert into public.brand_ownership
      (brand_id, company_id, relation, confidence, match_candidate_id,
       review_status, reviewed_by, reviewed_at, decision_method,
       source_id, fetched_at, method, method_version)
    values
      (v_mc.subject_id, v_mc.candidate_id, 'owner', v_mc.score, v_mc.id,
       'approved', v_actor, now(), 'admin',
       (select s.id from public.sources s where s.key = 'sarvis-derived'), now(), 'derived',
       v_mc.match_method_version)
    returning id into v_edge;
    v_action := 'insert';
  elsif v_edge_review = 'pending' then
    update public.brand_ownership
       set review_status = 'approved', reviewed_by = v_actor, reviewed_at = now(),
           decision_method = 'admin', match_candidate_id = coalesce(match_candidate_id, v_mc.id)
     where id = v_edge;
    v_action := 'review';
  elsif v_edge_review = 'approved' then
    v_action := 'review';
  else
    raise exception 'The owner edge for this pair was %; that decision stands', v_edge_review
      using errcode = '55000';
  end if;

  v_settled := private.admin_brand_owner_settled(v_mc.subject_id, v_mc.candidate_id, v_actor);
  v_queue := private.admin_resolve_queue('brand_ownership', array[v_edge::text], v_actor)
    || array(select jsonb_array_elements_text(v_settled -> 'resolved_queue_ids')::bigint);

  v_audit := private.admin_audit(v_actor, 'brand_ownership', v_edge::text, v_action,
    jsonb_build_object(
      'review_status', jsonb_build_array(coalesce(v_edge_review, null), 'approved'),
      'decision_method', 'admin',
      'brand_id', v_mc.subject_id,
      'company_id', v_mc.candidate_id,
      'match_candidate_id', v_mc.id,
      'candidate', jsonb_build_object('match_method', v_mc.match_method,
        'match_method_version', v_mc.match_method_version, 'score', v_mc.score),
      'resolved_queue_ids', to_jsonb(v_queue))
    || (v_settled - 'resolved_queue_ids'),
    p_note);

  return jsonb_build_object('changed', true, 'edge_id', v_edge, 'candidate_id', v_mc.id,
    'resolved_queue_ids', to_jsonb(v_queue), 'audit_id', v_audit) || (v_settled - 'resolved_queue_ids');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Reject a candidate (any kind). Its queue rows are resolved. A queued brand_company candidate
-- whose brand still has no owner puts the brand back in the queue as a "no owner" row, so the
-- brand doesn't fall out of review (apply-brand-links queues a brand only once).

create function private.admin_reject_candidate(p_candidate_id bigint, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_mc public.match_candidates%rowtype;
  v_queue bigint[];
  v_priority smallint;
  v_requeued bigint;
  v_audit bigint;
begin
  select * into v_mc from public.match_candidates where id = p_candidate_id for update;
  if v_mc.id is null then
    raise exception 'No candidate %', p_candidate_id using errcode = 'P0002';
  end if;
  if v_mc.status = 'rejected' then
    return jsonb_build_object('changed', false, 'candidate_id', p_candidate_id, 'status', 'rejected');
  end if;
  if v_mc.status <> 'pending' then
    raise exception 'This candidate was %; that decision stands', v_mc.status using errcode = '55000';
  end if;

  select max(q.priority) into v_priority
    from public.review_queue q
   where q.status = 'open' and q.item_table = 'match_candidates' and q.item_id = v_mc.id::text;

  update public.match_candidates
     set status = 'rejected', decision_method = 'admin', decided_by = v_actor, decided_at = now()
   where id = v_mc.id;
  v_queue := private.admin_resolve_queue('match_candidates', array[v_mc.id::text], v_actor);

  if v_mc.kind = 'brand_company' and v_priority is not null
     and not exists (select 1 from public.brand_ownership e
                      where e.brand_id = v_mc.subject_id and e.relation in ('owner', 'private_label_of')
                        and e.valid_to is null and e.review_status = 'approved')
     and not exists (select 1 from public.review_queue q
                      where q.status = 'open' and q.item_table = 'brands' and q.item_id = v_mc.subject_id::text) then
    insert into public.review_queue (item_type, item_table, item_id, priority, reason)
    select 'brand', 'brands', b.id::text, v_priority,
           format('Brand "%s" (%s) still has no owner after its candidate %s was rejected. Find its owner.',
                  b.name, b.slug, coalesce(c.slug, v_mc.candidate_id::text))
      from public.brands b
      left join public.companies c on c.id = v_mc.candidate_id
     where b.id = v_mc.subject_id
    returning id into v_requeued;
  end if;

  v_audit := private.admin_audit(v_actor, 'match_candidates', v_mc.id::text, 'review',
    jsonb_build_object(
      'status', jsonb_build_array('pending', 'rejected'),
      'decision_method', 'admin',
      'kind', v_mc.kind,
      'subject_id', v_mc.subject_id,
      'candidate_id', v_mc.candidate_id,
      'resolved_queue_ids', to_jsonb(v_queue),
      'requeued_queue_id', v_requeued),
    p_note);

  return jsonb_build_object('changed', true, 'candidate_id', v_mc.id, 'status', 'rejected',
    'resolved_queue_ids', to_jsonb(v_queue), 'requeued_queue_id', v_requeued, 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Add a brand owner by hand, with a citation. A new edge is written under the `manual` source
-- (method manual), approved. An existing pending edge for the same key is approved in place and
-- the citation becomes its `manual` edge_sources row (D-095).

create function private.admin_add_brand_owner(
  p_brand_id uuid,
  p_company_id uuid,
  p_source_url text,
  p_relation text,
  p_valid_from date,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_manual uuid := (select s.id from public.sources s where s.key = 'manual');
  v_edge uuid;
  v_review text;
  v_creator uuid;
  v_action text;
  v_evidence bigint;
  v_settled jsonb := '{}';
  v_queue bigint[];
  v_audit bigint;
begin
  if p_source_url is null or p_source_url !~ '^https?://[^\s]+$' or char_length(p_source_url) > 2000 then
    raise exception 'A citation URL (http or https) is required' using errcode = '22023';
  end if;
  if p_relation is null or p_relation not in ('owner', 'licensee', 'private_label_of') then
    raise exception 'Unknown relation %', p_relation using errcode = '22023';
  end if;
  if not exists (select 1 from public.brands b where b.id = p_brand_id) then
    raise exception 'No brand %', p_brand_id using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.companies c where c.id = p_company_id) then
    raise exception 'No company %', p_company_id using errcode = 'P0002';
  end if;
  perform 1 from public.brands b where b.id = p_brand_id for update;
  if exists (select 1 from public.brands b where b.id = p_brand_id
              and (b.status in ('merged', 'rejected') or b.review_status in ('rejected', 'superseded'))) then
    raise exception 'The brand is merged or rejected' using errcode = '55000';
  end if;
  if exists (select 1 from public.companies c where c.id = p_company_id
              and (c.status in ('merged', 'rejected') or c.review_status in ('rejected', 'superseded'))) then
    raise exception 'The company is merged or rejected' using errcode = '55000';
  end if;

  select e.id, e.review_status, e.source_id into v_edge, v_review, v_creator
    from public.brand_ownership e
   where e.brand_id = p_brand_id and e.company_id = p_company_id and e.relation = p_relation
     and e.valid_from is not distinct from p_valid_from
   for update;

  begin
    if v_edge is null then
      insert into public.brand_ownership
        (brand_id, company_id, relation, valid_from,
         review_status, reviewed_by, reviewed_at, decision_method,
         source_id, source_url, fetched_at, method, method_version)
      values
        (p_brand_id, p_company_id, p_relation, p_valid_from,
         'approved', v_actor, now(), 'admin',
         v_manual, p_source_url, now(), 'manual', 'admin-review@1.0.0')
      returning id into v_edge;
      v_action := 'insert';
    elsif v_review in ('rejected', 'superseded') then
      raise exception 'This edge was %; that decision stands', v_review using errcode = '55000';
    else
      if v_review = 'pending' then
        update public.brand_ownership
           set review_status = 'approved', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
         where id = v_edge;
      end if;
      if v_creator <> v_manual then
        insert into public.edge_sources
          (brand_ownership_id, source_id, source_url, fetched_at, last_seen_at, method, method_version)
        values (v_edge, v_manual, p_source_url, now(), now(), 'manual', 'admin-review@1.0.0')
        on conflict (brand_ownership_id, source_id) where brand_ownership_id is not null do nothing
        returning id into v_evidence;
      end if;
      v_action := 'review';
    end if;
  exception when unique_violation then
    raise exception 'This brand already has a current owner. Close that edge first.' using errcode = '23505';
  end;

  if v_action = 'review' and v_review = 'approved' and v_evidence is null
     and cardinality(private.admin_open_queue_ids('brand_ownership', array[v_edge::text])) = 0 then
    return jsonb_build_object('changed', false, 'edge_id', v_edge, 'review_status', 'approved');
  end if;

  v_queue := private.admin_resolve_queue('brand_ownership', array[v_edge::text], v_actor);
  if p_relation in ('owner', 'private_label_of') then
    v_settled := private.admin_brand_owner_settled(p_brand_id, p_company_id, v_actor);
    v_queue := v_queue || array(select jsonb_array_elements_text(v_settled -> 'resolved_queue_ids')::bigint);
  end if;

  v_audit := private.admin_audit(v_actor, 'brand_ownership', v_edge::text, v_action,
    jsonb_build_object(
      'review_status', jsonb_build_array(v_review, 'approved'),
      'decision_method', 'admin',
      'brand_id', p_brand_id,
      'company_id', p_company_id,
      'relation', p_relation,
      'valid_from', p_valid_from,
      'source', 'manual',
      'method', 'manual',
      'method_version', 'admin-review@1.0.0',
      'source_url', p_source_url,
      'edge_source_id', v_evidence,
      'resolved_queue_ids', to_jsonb(v_queue))
    || (v_settled - 'resolved_queue_ids'),
    p_note);

  return jsonb_build_object('changed', true, 'edge_id', v_edge, 'edge_source_id', v_evidence,
    'resolved_queue_ids', to_jsonb(v_queue), 'audit_id', v_audit) || (v_settled - 'resolved_queue_ids');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Add a parent company by hand, with a citation. Same rules as admin_add_brand_owner. The cycle
-- trigger (23514) and the one-controlling-parent index (23505) still apply.

create function private.admin_add_company_parent(
  p_child_id uuid,
  p_parent_id uuid,
  p_source_url text,
  p_relation text,
  p_share_pct numeric,
  p_valid_from date,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_manual uuid := (select s.id from public.sources s where s.key = 'manual');
  v_edge uuid;
  v_review text;
  v_creator uuid;
  v_action text;
  v_evidence bigint;
  v_queue bigint[];
  v_audit bigint;
begin
  if p_source_url is null or p_source_url !~ '^https?://[^\s]+$' or char_length(p_source_url) > 2000 then
    raise exception 'A citation URL (http or https) is required' using errcode = '22023';
  end if;
  if p_relation is null
     or p_relation not in ('subsidiary', 'majority_stake', 'minority_stake', 'joint_venture', 'division') then
    raise exception 'Unknown relation %', p_relation using errcode = '22023';
  end if;
  if p_child_id = p_parent_id then
    raise exception 'A company can''t be its own parent' using errcode = '22023';
  end if;
  if (select count(*) from public.companies c where c.id in (p_child_id, p_parent_id)) < 2 then
    raise exception 'No such company' using errcode = 'P0002';
  end if;
  perform 1 from public.companies c where c.id = p_child_id for update;
  if exists (select 1 from public.companies c where c.id in (p_child_id, p_parent_id)
              and (c.status in ('merged', 'rejected') or c.review_status in ('rejected', 'superseded'))) then
    raise exception 'A company in this edge is merged or rejected' using errcode = '55000';
  end if;

  select e.id, e.review_status, e.source_id into v_edge, v_review, v_creator
    from public.company_ownership e
   where e.parent_company_id = p_parent_id and e.child_company_id = p_child_id
     and e.relation = p_relation and e.valid_from is not distinct from p_valid_from
   for update;

  begin
    if v_edge is null then
      insert into public.company_ownership
        (parent_company_id, child_company_id, relation, share_pct, valid_from,
         review_status, reviewed_by, reviewed_at, decision_method,
         source_id, source_url, fetched_at, method, method_version)
      values
        (p_parent_id, p_child_id, p_relation, p_share_pct, p_valid_from,
         'approved', v_actor, now(), 'admin',
         v_manual, p_source_url, now(), 'manual', 'admin-review@1.0.0')
      returning id into v_edge;
      v_action := 'insert';
    elsif v_review in ('rejected', 'superseded') then
      raise exception 'This edge was %; that decision stands', v_review using errcode = '55000';
    else
      if v_review = 'pending' then
        update public.company_ownership
           set review_status = 'approved', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
         where id = v_edge;
      end if;
      if v_creator <> v_manual then
        insert into public.edge_sources
          (company_ownership_id, source_id, source_url, fetched_at, last_seen_at, method, method_version)
        values (v_edge, v_manual, p_source_url, now(), now(), 'manual', 'admin-review@1.0.0')
        on conflict (company_ownership_id, source_id) where company_ownership_id is not null do nothing
        returning id into v_evidence;
      end if;
      v_action := 'review';
    end if;
  exception when unique_violation then
    raise exception 'This company already has a controlling parent. Close that edge first.' using errcode = '23505';
  end;

  if v_action = 'review' and v_review = 'approved' and v_evidence is null
     and cardinality(private.admin_open_queue_ids('company_ownership', array[v_edge::text])) = 0 then
    return jsonb_build_object('changed', false, 'edge_id', v_edge, 'review_status', 'approved');
  end if;

  v_queue := private.admin_resolve_queue('company_ownership', array[v_edge::text], v_actor);

  v_audit := private.admin_audit(v_actor, 'company_ownership', v_edge::text, v_action,
    jsonb_build_object(
      'review_status', jsonb_build_array(v_review, 'approved'),
      'decision_method', 'admin',
      'parent_company_id', p_parent_id,
      'child_company_id', p_child_id,
      'relation', p_relation,
      'share_pct', p_share_pct,
      'valid_from', p_valid_from,
      'source', 'manual',
      'method', 'manual',
      'method_version', 'admin-review@1.0.0',
      'source_url', p_source_url,
      'edge_source_id', v_evidence,
      'resolved_queue_ids', to_jsonb(v_queue)),
    p_note);

  return jsonb_build_object('changed', true, 'edge_id', v_edge, 'edge_source_id', v_evidence,
    'resolved_queue_ids', to_jsonb(v_queue), 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Close an approved edge. Without p_valid_to it was wrong: it becomes `rejected` (never deleted,
-- as brand-fix closes edges). With p_valid_to it ended: it stays approved as history with that
-- end date.

create function private.admin_close_edge(p_table text, p_id uuid, p_note text, p_valid_to date)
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
  v_queue bigint[];
  v_audit bigint;
begin
  if p_table is null or p_table not in ('brand_ownership', 'company_ownership') then
    raise exception 'Unknown edge table %', p_table using errcode = '22023';
  end if;
  if p_table = 'brand_ownership' then
    select e.review_status, e.decision_method, e.valid_to into v_review, v_method, v_valid_to
      from public.brand_ownership e where e.id = p_id for update;
  else
    select e.review_status, e.decision_method, e.valid_to into v_review, v_method, v_valid_to
      from public.company_ownership e where e.id = p_id for update;
  end if;
  if v_review is null then
    raise exception 'No % row %', p_table, p_id using errcode = 'P0002';
  end if;

  if p_valid_to is null then
    if v_review = 'rejected' then
      return jsonb_build_object('changed', false, 'table', p_table, 'id', p_id, 'review_status', v_review);
    end if;
    if v_review <> 'approved' then
      raise exception 'Only an approved edge can be closed; this one is %', v_review using errcode = '55000';
    end if;
    if p_table = 'brand_ownership' then
      update public.brand_ownership
         set review_status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
       where id = p_id;
    else
      update public.company_ownership
         set review_status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
       where id = p_id;
    end if;
  else
    if v_review = 'approved' and v_valid_to = p_valid_to then
      return jsonb_build_object('changed', false, 'table', p_table, 'id', p_id, 'valid_to', v_valid_to);
    end if;
    if v_review <> 'approved' then
      raise exception 'Only an approved edge can be ended; this one is %', v_review using errcode = '55000';
    end if;
    if v_valid_to is not null then
      raise exception 'This edge already ended on %', v_valid_to using errcode = '55000';
    end if;
    if p_table = 'brand_ownership' then
      update public.brand_ownership
         set valid_to = p_valid_to, reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
       where id = p_id;
    else
      update public.company_ownership
         set valid_to = p_valid_to, reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
       where id = p_id;
    end if;
  end if;

  v_queue := private.admin_resolve_queue(p_table, array[p_id::text], v_actor);
  v_audit := private.admin_audit(v_actor, p_table, p_id::text, 'review',
    jsonb_build_object(
      'review_status', case when p_valid_to is null then jsonb_build_array(v_review, 'rejected') end,
      'valid_to', case when p_valid_to is not null then jsonb_build_array(null, p_valid_to) end,
      'decision_method', jsonb_build_array(v_method, 'admin'),
      'resolved_queue_ids', to_jsonb(v_queue)),
    p_note);

  return jsonb_build_object('changed', true, 'table', p_table, 'id', p_id,
    'review_status', case when p_valid_to is null then 'rejected' else 'approved' end,
    'valid_to', p_valid_to, 'resolved_queue_ids', to_jsonb(v_queue), 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Resolve (done) or dismiss one queue row with a note, without changing the item: "no owner
-- findable", "duplicate", and so on.

create function private.admin_resolve_queue_row(p_queue_id bigint, p_status text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_status text;
  v_audit bigint;
begin
  if p_status is null or p_status not in ('done', 'dismissed') then
    raise exception 'Status must be done or dismissed' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'A note is required' using errcode = '22023';
  end if;
  select q.status into v_status from public.review_queue q where q.id = p_queue_id for update;
  if v_status is null then
    raise exception 'No queue row %', p_queue_id using errcode = 'P0002';
  end if;
  if v_status = p_status then
    return jsonb_build_object('changed', false, 'queue_id', p_queue_id, 'status', v_status);
  end if;
  if v_status <> 'open' then
    raise exception 'This queue row is already %', v_status using errcode = '55000';
  end if;

  update public.review_queue
     set status = p_status, resolved_at = now(), resolved_by = v_actor
   where id = p_queue_id;
  v_audit := private.admin_audit(v_actor, 'review_queue', p_queue_id::text, 'review',
    jsonb_build_object('status', jsonb_build_array('open', p_status)), p_note);

  return jsonb_build_object('changed', true, 'queue_id', p_queue_id, 'status', p_status, 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants on the definers and their public wrappers.

revoke execute on function private.admin_review_entity(text, uuid, text, text) from public, anon;
revoke execute on function private.admin_review_edge(text, uuid, text, text) from public, anon;
revoke execute on function private.admin_accept_brand_candidate(bigint, text) from public, anon;
revoke execute on function private.admin_reject_candidate(bigint, text) from public, anon;
revoke execute on function private.admin_add_brand_owner(uuid, uuid, text, text, date, text) from public, anon;
revoke execute on function private.admin_add_company_parent(uuid, uuid, text, text, numeric, date, text) from public, anon;
revoke execute on function private.admin_close_edge(text, uuid, text, date) from public, anon;
revoke execute on function private.admin_resolve_queue_row(bigint, text, text) from public, anon;
grant execute on function private.admin_review_entity(text, uuid, text, text) to authenticated;
grant execute on function private.admin_review_edge(text, uuid, text, text) to authenticated;
grant execute on function private.admin_accept_brand_candidate(bigint, text) to authenticated;
grant execute on function private.admin_reject_candidate(bigint, text) to authenticated;
grant execute on function private.admin_add_brand_owner(uuid, uuid, text, text, date, text) to authenticated;
grant execute on function private.admin_add_company_parent(uuid, uuid, text, text, numeric, date, text) to authenticated;
grant execute on function private.admin_close_edge(text, uuid, text, date) to authenticated;
grant execute on function private.admin_resolve_queue_row(bigint, text, text) to authenticated;

create function public.admin_review_entity(p_table text, p_id uuid, p_decision text, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_review_entity(p_table, p_id, p_decision, p_note); $$;

create function public.admin_review_edge(p_table text, p_id uuid, p_decision text, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_review_edge(p_table, p_id, p_decision, p_note); $$;

create function public.admin_accept_brand_candidate(p_candidate_id bigint, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_accept_brand_candidate(p_candidate_id, p_note); $$;

create function public.admin_reject_candidate(p_candidate_id bigint, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_reject_candidate(p_candidate_id, p_note); $$;

create function public.admin_add_brand_owner(
  p_brand_id uuid, p_company_id uuid, p_source_url text, p_relation text default 'owner',
  p_valid_from date default null, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_add_brand_owner(p_brand_id, p_company_id, p_source_url, p_relation, p_valid_from, p_note); $$;

create function public.admin_add_company_parent(
  p_child_id uuid, p_parent_id uuid, p_source_url text, p_relation text default 'subsidiary',
  p_share_pct numeric default null, p_valid_from date default null, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_add_company_parent(p_child_id, p_parent_id, p_source_url, p_relation, p_share_pct, p_valid_from, p_note); $$;

create function public.admin_close_edge(p_table text, p_id uuid, p_note text default null, p_valid_to date default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_close_edge(p_table, p_id, p_note, p_valid_to); $$;

create function public.admin_resolve_queue_row(p_queue_id bigint, p_status text, p_note text)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_resolve_queue_row(p_queue_id, p_status, p_note); $$;

revoke execute on function public.admin_review_entity(text, uuid, text, text) from public, anon;
revoke execute on function public.admin_review_edge(text, uuid, text, text) from public, anon;
revoke execute on function public.admin_accept_brand_candidate(bigint, text) from public, anon;
revoke execute on function public.admin_reject_candidate(bigint, text) from public, anon;
revoke execute on function public.admin_add_brand_owner(uuid, uuid, text, text, date, text) from public, anon;
revoke execute on function public.admin_add_company_parent(uuid, uuid, text, text, numeric, date, text) from public, anon;
revoke execute on function public.admin_close_edge(text, uuid, text, date) from public, anon;
revoke execute on function public.admin_resolve_queue_row(bigint, text, text) from public, anon;
grant execute on function public.admin_review_entity(text, uuid, text, text) to authenticated;
grant execute on function public.admin_review_edge(text, uuid, text, text) to authenticated;
grant execute on function public.admin_accept_brand_candidate(bigint, text) to authenticated;
grant execute on function public.admin_reject_candidate(bigint, text) to authenticated;
grant execute on function public.admin_add_brand_owner(uuid, uuid, text, text, date, text) to authenticated;
grant execute on function public.admin_add_company_parent(uuid, uuid, text, text, numeric, date, text) to authenticated;
grant execute on function public.admin_close_edge(text, uuid, text, date) to authenticated;
grant execute on function public.admin_resolve_queue_row(bigint, text, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Read RPCs for the review screens (invoker: admins read every row through RLS).

create function public.admin_brand_review(p_brand_id uuid)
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
           or (q.item_table = 'match_candidates' and q.item_id = any (v_candidate_ids)))), '[]'));
end;
$$;

create function public.admin_company_review(p_company_id uuid)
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
             (e.valid_to is null and e.review_status = 'approved') as current,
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
       order by (e.valid_to is null and e.review_status = 'approved') desc, pc.n desc, b.slug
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

revoke execute on function public.admin_brand_review(uuid) from public, anon;
revoke execute on function public.admin_company_review(uuid) from public, anon;
grant execute on function public.admin_brand_review(uuid) to authenticated;
grant execute on function public.admin_company_review(uuid) to authenticated;

comment on function public.admin_review_entity(text, uuid, text, text) is
  'Admin: approve or reject a company, brand or product; resolves its queue rows; one audit row (P5.2, D-125).';
comment on function public.admin_review_edge(text, uuid, text, text) is
  'Admin: approve or reject a pending brand_ownership or company_ownership edge (P5.2, D-125).';
comment on function public.admin_accept_brand_candidate(bigint, text) is
  'Admin: accept a brand_company candidate; creates or approves the owner edge, supersedes the brand''s other candidates (P5.2, D-125).';
comment on function public.admin_reject_candidate(bigint, text) is
  'Admin: reject a match candidate; a queued brand candidate re-queues its ownerless brand (P5.2, D-125).';
comment on function public.admin_add_brand_owner(uuid, uuid, text, text, date, text) is
  'Admin: add a brand owner edge by hand with a citation URL (manual source) (P5.2, D-125).';
comment on function public.admin_add_company_parent(uuid, uuid, text, text, numeric, date, text) is
  'Admin: add a parent company edge by hand with a citation URL (manual source) (P5.2, D-125).';
comment on function public.admin_close_edge(text, uuid, text, date) is
  'Admin: close an approved edge: rejected when wrong, or ended on p_valid_to (P5.2, D-125).';
comment on function public.admin_resolve_queue_row(bigint, text, text) is
  'Admin: mark one review_queue row done or dismissed with a note (P5.2, D-125).';
comment on function public.admin_brand_review(uuid) is
  'Admin: one brand with its product count, owner edges and their sources, candidates and open queue rows (P5.2).';
comment on function public.admin_company_review(uuid) is
  'Admin: one company with its brands, parent and child edges, top parent, candidates and open queue rows (P5.2).';

-- ---------------------------------------------------------------------------------------------
-- No direct admin writes on catalog tables: revoke the write privileges from the API roles.
-- Postgres checks privileges before RLS, so the old `*_insert_admin` / `*_update_admin` /
-- `*_delete_admin` policies (and the write half of the admin-only `for all` policies) can no longer
-- let anything through. They stay in place for now: removing them is a destructive statement, which the dev MCP only
-- runs after an interactive confirmation (D-125). The service role keeps every privilege.

revoke insert, update, delete, truncate on table
  public.companies, public.brands, public.products, public.brand_ownership, public.company_ownership,
  public.banners, public.categories, public.category_mappings, public.labels,
  public.product_identifiers, public.stores, public.store_listings, public.price_observations,
  public.price_points_weekly, public.price_points_monthly, public.reference_prices,
  public.documents, public.document_entities, public.company_scores, public.score_citations,
  public.certifications, public.external_ratings, public.company_events, public.rubrics,
  public.product_features, public.transparency_steps, public.stories, public.edge_sources,
  public.company_sources, public.product_sources, public.match_candidates, public.review_queue
from anon, authenticated;
