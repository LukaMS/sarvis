-- P5B.4 Review decisions that lose a brand's owner.
--
--  1. admin_close_edge ("close as wrong") on the only current owner opens a "no owner" queue row,
--     as admin_reject_candidate does, so the brand comes back to review.
--  2. admin_brand_merge_run compares the survivor's edge by status: a duplicate's approved edge is no
--     longer superseded by a survivor edge that is only pending (that one is approved, carrying the
--     decision over) and a rejected or superseded survivor edge stops the merge with a message.
--  3. admin_accept_brand_candidate and admin_add_brand_owner refuse, with a message, when the pair
--     already has an ended edge with the same key (brand_ownership_key allows one row per key).
--  4. admin_edit_company: clearing a field that is already null changes nothing.
--  5. admin_normalize_url drops every tracking parameter, not every second one.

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

  if p_valid_to is null then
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

  -- Rejecting the brand's only current owner puts the brand back in the queue (apply-brand-links
  -- queues a brand once, and brand-candidates never re-proposes a decided pair).
  if p_table = 'brand_ownership' and p_valid_to is null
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
      'review_status', case when p_valid_to is null then jsonb_build_array(v_review, 'rejected') end,
      'valid_to', case when p_valid_to is not null then jsonb_build_array(null, p_valid_to) end,
      'decision_method', jsonb_build_array(v_method, 'admin'),
      'resolved_queue_ids', to_jsonb(v_queue),
      'requeued_queue_id', v_requeued),
    p_note);

  return jsonb_build_object('changed', true, 'table', p_table, 'id', p_id,
    'review_status', case when p_valid_to is null then 'rejected' else 'approved' end,
    'valid_to', p_valid_to, 'resolved_queue_ids', to_jsonb(v_queue), 'requeued_queue_id', v_requeued, 'audit_id', v_audit);
end;
$$;

create or replace function private.admin_accept_brand_candidate(p_candidate_id bigint, p_note text)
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
  v_edge_end date;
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

  select e.id, e.review_status, e.valid_to into v_edge, v_edge_review, v_edge_end
    from public.brand_ownership e
   where e.brand_id = v_mc.subject_id and e.company_id = v_mc.candidate_id
     and e.relation = 'owner' and e.valid_from is null
   for update;
  if v_edge is not null and v_edge_end is not null and v_edge_review = 'approved' then
    raise exception 'This pair already has an owner edge that ended on %. Add the new period with a start date instead.', v_edge_end
      using errcode = '55000';
  end if;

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

create or replace function private.admin_add_brand_owner(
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
  v_edge_end date;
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

  select e.id, e.review_status, e.source_id, e.valid_to into v_edge, v_review, v_creator, v_edge_end
    from public.brand_ownership e
   where e.brand_id = p_brand_id and e.company_id = p_company_id and e.relation = p_relation
     and e.valid_from is not distinct from p_valid_from
   for update;
  if v_edge is not null and v_review = 'approved' and v_edge_end is not null then
    raise exception 'This edge already ended on %. Add the new period with a start date instead.', v_edge_end
      using errcode = '55000';
  end if;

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

create or replace function private.admin_edit_company(
  p_id uuid,
  p_field text,
  p_value jsonb,
  p_source_url text,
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
  c public.companies%rowtype;
  v_fact boolean;
  v_text text;
  v_old jsonb;
  v_new jsonb;
  v_url text;
  v_lock text[];
  v_aliases text[];
  v_changes jsonb;
  v_source_row bigint;
  v_audit bigint;
begin
  if p_field is null or p_field not in
     ('name', 'kind', 'country', 'website', 'wikipedia_title', 'corp_canada_number') then
    raise exception 'Field % can''t be edited on a company', p_field using errcode = '22023';
  end if;
  v_fact := p_field in ('country', 'wikipedia_title', 'corp_canada_number');

  select * into c from public.companies where id = p_id for update;
  if not found then
    raise exception 'No company %', p_id using errcode = 'P0002';
  end if;
  if c.status in ('merged', 'rejected') or c.review_status in ('rejected', 'superseded') then
    raise exception 'This company is merged or rejected, so it can''t be edited' using errcode = '55000';
  end if;

  v_text := private.admin_json_text(p_value, p_field);
  case p_field
    when 'name' then
      if v_text is null or char_length(v_text) > 200 then
        raise exception 'A name is 1 to 200 characters' using errcode = '22023';
      end if;
    when 'kind' then
      if v_text is null or v_text not in ('company', 'cooperative', 'government', 'individual', 'nonprofit') then
        raise exception 'Unknown kind %', v_text using errcode = '22023';
      end if;
    when 'country' then
      v_text := upper(v_text);
      if v_text is not null and v_text !~ '^[A-Z]{2}$' then
        raise exception 'A country is a two-letter ISO code' using errcode = '22023';
      end if;
    when 'website' then
      if v_text is not null and (v_text !~ '^https?://[^\s]+$' or char_length(v_text) > 2000) then
        raise exception 'A website is an http or https URL' using errcode = '22023';
      end if;
    when 'wikipedia_title' then
      if v_text is not null and char_length(v_text) > 300 then
        raise exception 'A Wikipedia title is at most 300 characters' using errcode = '22023';
      end if;
    when 'corp_canada_number' then
      if v_text is not null and v_text !~ '^[0-9]{1,12}$' then
        raise exception 'A Corporations Canada number is 1 to 12 digits' using errcode = '22023';
      end if;
  end case;
  v_url := private.admin_check_citation(p_source_url, v_fact and v_text is not null);

  v_old := to_jsonb(c) -> p_field;
  v_new := coalesce(to_jsonb(v_text), 'null'::jsonb);
  v_lock := private.admin_array_add(c.locked_fields, array[p_field]);
  v_aliases := c.aliases;
  if p_field = 'name' then
    v_aliases := private.admin_rename_aliases(c.aliases, c.name, v_text);
    if v_aliases is distinct from c.aliases then
      v_lock := private.admin_array_add(v_lock, array['aliases']);
    end if;
  end if;

  if v_old is not distinct from v_new and v_lock = c.locked_fields then
    return jsonb_build_object('changed', false, 'table', 'companies', 'id', p_id, 'field', p_field);
  end if;

  update public.companies set
    name = case when p_field = 'name' then v_text else name end,
    aliases = v_aliases,
    kind = case when p_field = 'kind' then v_text else kind end,
    country = case when p_field = 'country' then v_text::char(2) else country end,
    website = case when p_field = 'website' then v_text else website end,
    wikipedia_title = case when p_field = 'wikipedia_title' then v_text else wikipedia_title end,
    corp_canada_number = case when p_field = 'corp_canada_number' then v_text else corp_canada_number end,
    locked_fields = v_lock
  where id = p_id;

  -- The manual source's record of the fact fields an admin set, with the latest citation.
  if v_fact then
    if v_text is not null then
      insert into public.company_sources
        (company_id, source_id, external_id, source_url, fetched_at, last_seen_at, method, method_version, fields)
      values (p_id, v_manual, c.slug, v_url, now(), now(), 'manual', 'admin-edit@1.0.0', array[p_field])
      on conflict (company_id, source_id) do update
        set source_url = excluded.source_url, fetched_at = excluded.fetched_at,
            last_seen_at = excluded.last_seen_at, method = excluded.method,
            method_version = excluded.method_version,
            fields = private.admin_array_add(public.company_sources.fields, excluded.fields)
      returning id into v_source_row;
    else
      -- Cleared: the column leaves the row's list. A row whose only column it was stays as the
      -- record of the earlier manual value (`fields` can't be empty); the audit row says it was
      -- cleared.
      update public.company_sources
         set fields = private.admin_array_remove(fields, array[p_field])
       where company_id = p_id and source_id = v_manual and p_field = any (fields)
         and cardinality(fields) > 1
      returning id into v_source_row;
    end if;
  end if;

  v_changes := jsonb_build_object(
    p_field, jsonb_build_array(v_old, v_new),
    'locked_fields', case when v_lock <> c.locked_fields then jsonb_build_array(to_jsonb(c.locked_fields), to_jsonb(v_lock)) end,
    'aliases', case when v_aliases is distinct from c.aliases then jsonb_build_array(to_jsonb(c.aliases), to_jsonb(v_aliases)) end,
    'source', 'manual',
    'method', 'manual',
    'method_version', 'admin-edit@1.0.0',
    'source_url', v_url,
    'company_source_id', v_source_row);
  v_audit := private.admin_audit(v_actor, 'companies', p_id::text, 'update', v_changes, p_note);

  return jsonb_build_object('changed', true, 'table', 'companies', 'id', p_id, 'field', p_field,
    'old', v_old, 'new', v_new, 'locked_fields', to_jsonb(v_lock), 'audit_id', v_audit);
end;
$$;

create or replace function private.admin_normalize_url(p_url text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
    case when u ~ '\?' then
      substring(u from '^[^?]*') || '?' || coalesce((
        select string_agg(p.part, '&' order by p.n)
          from unnest(string_to_array(substring(u from '\?(.*)$'), '&')) with ordinality p(part, n)
         where p.part !~* '^(utm_[^&=]*|fbclid|gclid)='), '')
    else u end,
    '[?&]$', '')
    from (select regexp_replace(p_url, '#.*$', '') as u) x
$$;

create or replace function private.admin_brand_merge_run(
  p_from uuid,
  p_into uuid,
  p_apply boolean,
  p_source_url text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_now timestamptz := now();
  v_url text;
  f public.brands%rowtype;
  t public.brands%rowtype;
  v_into_keys text[];
  v_add text[] := '{}';
  v_key text;
  x text;
  v_aliases text[];
  v_lock text[];
  v_edges jsonb := '[]';
  e record;
  v_action text;
  v_reason text;
  v_owner boolean;
  v_closed uuid[] := '{}';
  v_moved uuid[] := '{}';
  v_promote uuid[] := '{}';
  v_twin record;
  v_products bigint;
  v_products_locked bigint;
  v_product_ids uuid[];
  v_certs bigint;
  v_certs_stay bigint;
  v_docs bigint;
  v_docs_stay bigint;
  v_cands bigint[];
  v_queue bigint;
  v_redirect uuid[];
  v_warnings jsonb := '[]';
  v_summary jsonb;
  v_audit bigint;
begin
  if p_from is null or p_into is null or p_from = p_into then
    raise exception 'Pick two different brands' using errcode = '22023';
  end if;
  v_url := private.admin_check_citation(p_source_url, false);

  -- Lock both rows in id order, so two merges of the same pair can't interleave.
  perform 1 from public.brands where id in (p_from, p_into) order by id for update;
  select * into f from public.brands where id = p_from;
  if not found then
    raise exception 'No brand %', p_from using errcode = 'P0002';
  end if;
  select * into t from public.brands where id = p_into;
  if not found then
    raise exception 'No brand %', p_into using errcode = 'P0002';
  end if;
  if f.status in ('merged', 'rejected') or f.review_status in ('rejected', 'superseded') then
    raise exception 'Brand % is already merged or rejected', f.slug using errcode = '55000';
  end if;
  if t.status in ('merged', 'rejected') or t.review_status in ('rejected', 'superseded') then
    raise exception 'Brand % is merged or rejected, so nothing can merge into it', t.slug
      using errcode = '55000';
  end if;

  -- Aliases: the duplicate's names the survivor doesn't already answer to.
  v_into_keys := array(select private.brand_match_key(n)
                         from unnest(array[t.name] || coalesce(t.aliases, '{}')) n);
  foreach x in array (array[f.name] || coalesce(f.aliases, '{}')) loop
    v_key := private.brand_match_key(x);
    if v_key is null or v_key = '' or v_key = any (v_into_keys) then
      continue;
    end if;
    v_add := v_add || x;
    v_into_keys := v_into_keys || v_key;
  end loop;
  v_aliases := coalesce(t.aliases, '{}') || v_add;
  v_lock := case when cardinality(v_add) > 0
                 then private.admin_array_add(t.locked_fields, array['aliases'])
                 else t.locked_fields end;

  -- Edges.
  v_owner := exists (
    select 1 from public.brand_ownership o
     where o.brand_id = p_into and o.relation in ('owner', 'private_label_of')
       and o.valid_to is null and o.review_status = 'approved');
  for e in
    select o.*, c.slug as company_slug, c.name as company_name
      from public.brand_ownership o join public.companies c on c.id = o.company_id
     where o.brand_id = p_from and o.review_status in ('pending', 'approved')
     order by o.created_at, o.id
  loop
    select o.id, o.review_status into v_twin
      from public.brand_ownership o
     where o.brand_id = p_into and o.company_id = e.company_id
       and o.relation = e.relation and o.valid_from is not distinct from e.valid_from;
    if v_twin.id is not null and e.review_status = 'approved' and v_twin.review_status in ('rejected', 'superseded') then
      raise exception 'The survivor already has the % edge to % as %, so the duplicate''s approved edge has nowhere to go. Settle that edge first.',
        e.relation, e.company_name, v_twin.review_status using errcode = '55000';
    elsif v_twin.id is not null and e.review_status = 'approved' and v_twin.review_status = 'pending'
          and not (e.relation in ('owner', 'private_label_of') and e.valid_to is null and v_owner) then
      v_action := 'close';
      v_reason := 'The survivor holds this edge as pending; the duplicate''s approval carries over to it.';
      v_promote := v_promote || v_twin.id;
      if e.relation in ('owner', 'private_label_of') and e.valid_to is null then
        v_owner := true;
      end if;
      v_warnings := v_warnings || to_jsonb(format(
        'The survivor''s pending %s edge to %s is approved, as the duplicate''s was.', e.relation, e.company_name));
    elsif v_twin.id is not null then
      v_action := 'close';
      v_reason := 'The survivor already has this edge.';
    elsif e.relation in ('owner', 'private_label_of') and e.valid_to is null
          and e.review_status = 'approved' and v_owner then
      v_action := 'close';
      v_reason := 'The survivor already has a current owner.';
      v_warnings := v_warnings || to_jsonb(format(
        'The duplicate''s current owner %s is closed; the survivor keeps its own owner.', e.company_name));
    else
      v_action := 'move';
      v_reason := null;
      if e.relation in ('owner', 'private_label_of') and e.valid_to is null
         and e.review_status = 'approved' then
        v_owner := true;
      end if;
    end if;
    if v_action = 'close' then v_closed := v_closed || e.id; else v_moved := v_moved || e.id; end if;
    v_edges := v_edges || jsonb_build_object(
      'id', e.id, 'company_slug', e.company_slug, 'company_name', e.company_name,
      'relation', e.relation, 'review_status', e.review_status, 'valid_to', e.valid_to,
      'action', v_action, 'reason', v_reason);
  end loop;

  -- Counts.
  select count(*), count(*) filter (where 'brand_id' = any (locked_fields))
    into v_products, v_products_locked
    from public.products where brand_id = p_from;
  select count(*), count(*) filter (where exists (
           select 1 from public.certifications d
            where d.brand_id = p_into and d.company_id is null and d.product_id is null
              and d.scheme = c.scheme and d.scheme_name is not distinct from c.scheme_name))
    into v_certs, v_certs_stay
    from public.certifications c where c.brand_id = p_from;
  select count(*), count(*) filter (where exists (
           select 1 from public.document_entities d
            where d.brand_id = p_into and d.document_id = de.document_id))
    into v_docs, v_docs_stay
    from public.document_entities de where de.brand_id = p_from;
  v_cands := array(
    select m.id from public.match_candidates m
     where m.status = 'pending'
       and ((m.kind = 'brand_company' and m.subject_id = p_from)
         or (m.kind = 'product_brand' and m.candidate_id = p_from)));
  select count(*) into v_queue from public.review_queue q
   where q.status = 'open'
     and ((q.item_table = 'brands' and q.item_id = p_from::text)
       or (q.item_table = 'brand_ownership' and q.item_id = any (array(select u::text from unnest(v_closed) u)))
       or (q.item_table = 'match_candidates' and q.item_id = any (array(select u::text from unnest(v_cands) u))));
  v_redirect := array(select b.id from public.brands b where b.merged_into_id = p_from);

  if t.review_status <> 'approved' then
    v_warnings := v_warnings || to_jsonb(format(
      'The survivor %s is %s, so users don''t see it until it is approved.', t.name, t.review_status));
  end if;
  if v_products_locked > 0 then
    v_warnings := v_warnings || to_jsonb(format(
      '%s product(s) have a locked brand; they move too and stay locked.', v_products_locked));
  end if;

  v_summary := jsonb_build_object(
    'from', jsonb_build_object('id', f.id, 'slug', f.slug, 'name', f.name, 'review_status', f.review_status),
    'into', jsonb_build_object('id', t.id, 'slug', t.slug, 'name', t.name, 'review_status', t.review_status),
    'products', v_products,
    'products_locked', v_products_locked,
    'aliases_added', to_jsonb(v_add),
    'edges', v_edges,
    'certifications', v_certs - v_certs_stay,
    'certifications_kept', v_certs_stay,
    'document_entities', v_docs - v_docs_stay,
    'document_entities_kept', v_docs_stay,
    'candidates', cardinality(v_cands),
    'queue_rows', v_queue,
    'redirected_brands', cardinality(v_redirect),
    'warnings', v_warnings);

  if not p_apply then
    return v_summary;
  end if;

  -- Apply. Edges first: close, then move (a closed edge never blocks a move).
  update public.brand_ownership
     set review_status = 'superseded', decision_method = 'admin', reviewed_by = v_actor,
         reviewed_at = v_now
   where id = any (v_closed);
  update public.brand_ownership set brand_id = p_into where id = any (v_moved);
  update public.brand_ownership
     set review_status = 'approved', decision_method = 'admin', reviewed_by = v_actor, reviewed_at = v_now
   where id = any (v_promote);
  for x in select u::text from unnest(v_promote) u loop
    perform private.admin_audit(v_actor, 'brand_ownership', x, 'review',
      jsonb_build_object('review_status', jsonb_build_array('pending', 'approved'),
        'merged_from', f.slug, 'merged_into', t.slug, 'method', 'manual',
        'method_version', 'admin-merge@1.0.0', 'source_url', v_url),
      format('Brand %s merged into %s: the duplicate''s approval carries over.', f.slug, t.slug));
    perform private.admin_resolve_queue('brand_ownership', array[x], v_actor);
  end loop;
  for e in select value as j from jsonb_array_elements(v_edges) loop
    perform private.admin_audit(v_actor, 'brand_ownership', e.j ->> 'id',
      case when e.j ->> 'action' = 'close' then 'review' else 'update' end,
      case when e.j ->> 'action' = 'close'
        then jsonb_build_object('review_status', jsonb_build_array(e.j -> 'review_status', 'superseded'),
               'merged_from', f.slug, 'merged_into', t.slug, 'method', 'manual',
               'method_version', 'admin-merge@1.0.0', 'source_url', v_url)
        else jsonb_build_object('brand_id', jsonb_build_array(p_from, p_into),
               'merged_from', f.slug, 'merged_into', t.slug, 'method', 'manual',
               'method_version', 'admin-merge@1.0.0', 'source_url', v_url)
      end,
      format('Brand %s merged into %s: %s', f.slug, t.slug,
             coalesce(e.j ->> 'reason', 'edge moved to the survivor.')));
  end loop;

  with moved as (
    update public.products set brand_id = p_into where brand_id = p_from returning id
  )
  select array(select id from moved order by id limit 150) into v_product_ids;

  update public.certifications c set brand_id = p_into
   where c.brand_id = p_from and not exists (
     select 1 from public.certifications d
      where d.brand_id = p_into and d.company_id is null and d.product_id is null
        and d.scheme = c.scheme and d.scheme_name is not distinct from c.scheme_name);
  update public.document_entities de set brand_id = p_into
   where de.brand_id = p_from and not exists (
     select 1 from public.document_entities d where d.brand_id = p_into and d.document_id = de.document_id);

  update public.review_queue q
     set status = 'dismissed', resolved_at = v_now, resolved_by = v_actor
   where q.status = 'open'
     and ((q.item_table = 'brands' and q.item_id = p_from::text)
       or (q.item_table = 'brand_ownership' and q.item_id = any (array(select u::text from unnest(v_closed) u)))
       or (q.item_table = 'match_candidates' and q.item_id = any (array(select u::text from unnest(v_cands) u))));
  update public.match_candidates
     set status = 'superseded', decision_method = 'admin', decided_by = v_actor, decided_at = v_now
   where id = any (v_cands);

  update public.brands set merged_into_id = p_into where id = any (v_redirect);
  if cardinality(v_add) > 0 then
    update public.brands set aliases = v_aliases, locked_fields = v_lock where id = p_into;
    perform private.admin_audit(v_actor, 'brands', p_into::text, 'update',
      jsonb_build_object('aliases', jsonb_build_array(to_jsonb(t.aliases), to_jsonb(v_aliases)),
        'locked_fields', case when v_lock <> t.locked_fields
                              then jsonb_build_array(to_jsonb(t.locked_fields), to_jsonb(v_lock)) end,
        'merged_from', f.slug, 'source', 'manual', 'method', 'manual',
        'method_version', 'admin-merge@1.0.0', 'source_url', v_url),
      coalesce(nullif(btrim(coalesce(p_note, '')), ''), format('Brand %s merged into this one.', f.slug)));
  end if;
  update public.brands set status = 'merged', merged_into_id = p_into where id = p_from;

  v_audit := private.admin_audit(v_actor, 'brands', p_from::text, 'merge',
    (v_summary - 'from' - 'into' - 'warnings') || jsonb_build_object(
      'status', jsonb_build_array(f.status, 'merged'),
      'merged_into_id', jsonb_build_array(null::uuid, p_into),
      'merged_into', t.slug,
      'product_ids', to_jsonb(v_product_ids),
      'redirected_brand_ids', to_jsonb(v_redirect),
      'source', 'manual', 'method', 'manual', 'method_version', 'admin-merge@1.0.0',
      'source_url', v_url),
    p_note);

  return v_summary || jsonb_build_object('changed', true, 'table', 'brands', 'id', p_from,
    'audit_id', v_audit);
end;
$$;
