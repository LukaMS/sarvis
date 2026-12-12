-- P5.14 Manual entry: certifications, external ratings and company events (D-139).
--
-- One save RPC per table (insert when p_id is null, else edit) and one retract RPC for all three.
-- Same shape as P5.11: a SECURITY DEFINER writer in `private` behind a SECURITY INVOKER wrapper in
-- `public`, `is_admin()` first, one audit_log row naming the admin.
--
-- Every entry cites a page (required http(s) URL). The page becomes a `documents` row (keyed on its
-- normalised URL, source `manual`) and the entry points to it. The entry is stored with
-- source `manual`, method `manual`, `source_url` = the citation, `fetched_at` = the date the admin
-- saw the page, and is approved at once (decision_method `admin`, reviewed_by the admin). Saving a
-- pending legacy row approves it the same way and resolves its open queue rows.
-- Retract = review_status `rejected` (never a delete); a rejected row is frozen, but saving the same
-- key again revives it.
--
-- Errors: 42501 not an admin, 22023 bad argument (missing citation, bad field), P0002 no such
-- subject or row, 55000 the row is rejected or superseded, 23505 the entry already exists.

create function private.admin_normalize_url(p_url text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
           regexp_replace(regexp_replace(p_url, '#.*$', ''),
             '([?&])(utm_[^&=]*|fbclid|gclid)=[^&]*&?', '\1', 'gi'),
           '[?&]$', '')
$$;

-- Lower-case scheme and host (the rest of the URL keeps its case).
create function private.admin_norm_key(p_url text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := private.admin_normalize_url(p_url);
  m text[] := regexp_match(v, '^(https?://[^/?]+)(.*)$', 'i');
begin
  if m is null then
    return v;
  end if;
  return lower(m[1]) || m[2];
end;
$$;

-- The `documents` row for a citation: found by normalised URL, else created as a manual document.
create function private.admin_cite_document(p_url text, p_seen_on date, p_kind text, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_manual uuid := (select s.id from public.sources s where s.key = 'manual');
  v_norm text := private.admin_norm_key(p_url);
  v_id uuid;
begin
  if p_kind is null or p_kind not in ('news', 'certification_page', 'report', 'company_site', 'other') then
    raise exception 'Page kind % is not allowed', p_kind using errcode = '22023';
  end if;
  insert into public.documents
    (url, url_normalized, kind, title, domain, source_id, source_url, fetched_at, method, method_version)
  values
    (p_url, v_norm, p_kind, left(nullif(btrim(coalesce(p_title, '')), ''), 500),
     lower(substring(v_norm from '^https?://([^/:?#]+)')),
     v_manual, p_url, p_seen_on::timestamptz, 'manual', 'admin-entry@1.0.0')
  on conflict (url_normalized) do update set url = public.documents.url
  returning id into v_id;
  return v_id;
end;
$$;

-- The fields of `p_new` that differ from `p_old`, as { field: [old, new] }.
create function private.admin_diff(p_old jsonb, p_new jsonb, p_keys text[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_array(p_old -> k, p_new -> k))
                  filter (where (p_old -> k) is distinct from (p_new -> k)), '{}'::jsonb)
    from unnest(p_keys) k
$$;

create function private.admin_check_seen(p_seen_on date)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_seen_on is null then
    raise exception 'The date you saw the page is required' using errcode = '22023';
  end if;
  if p_seen_on > current_date + 1 or p_seen_on < date '2000-01-01' then
    raise exception 'The date seen must be between 2000 and today' using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Certifications
-- ---------------------------------------------------------------------------------------------
create function private.admin_save_certification(
  p_id uuid,
  p_subject_table text,
  p_subject_id uuid,
  p_values jsonb,
  p_source_url text,
  p_seen_on date,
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
  v_url text := private.admin_check_citation(p_source_url, true);
  keys constant text[] := array['scheme', 'scheme_name', 'status', 'certified_on', 'expires_on', 'score', 'document_id', 'review_status', 'source_url', 'fetched_at'];
  old public.certifications%rowtype;
  v_row public.certifications%rowtype;
  v_doc uuid;
  v_id uuid := p_id;
  v_company uuid; v_brand uuid; v_product uuid;
  v_audit bigint;
  v_queue bigint[];
  v_changes jsonb;
  v_revived boolean := false;
  v_scheme text; v_name text; v_status text; v_cert date; v_exp date; v_score numeric;
begin
  perform private.admin_check_seen(p_seen_on);
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Values must be an object' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_values) k
              where k not in ('scheme', 'scheme_name', 'status', 'certified_on', 'expires_on', 'score')) then
    raise exception 'Unknown certification field' using errcode = '22023';
  end if;

  if v_id is not null then
    select * into old from public.certifications where id = v_id for update;
    if not found then
      raise exception 'No certification %', v_id using errcode = 'P0002';
    end if;
    if old.review_status in ('rejected', 'superseded') then
      raise exception 'This certification is %; it can''t be edited. Add it again to revive it.', old.review_status
        using errcode = '55000';
    end if;
  else
    if p_subject_table is null or p_subject_table not in ('companies', 'brands', 'products') then
      raise exception 'A certification belongs to a company, brand or product' using errcode = '22023';
    end if;
    if p_subject_id is null or not (case p_subject_table
         when 'companies' then exists (select 1 from public.companies where id = p_subject_id)
         when 'brands' then exists (select 1 from public.brands where id = p_subject_id)
         else exists (select 1 from public.products where id = p_subject_id) end) then
      raise exception 'No % row %', p_subject_table, p_subject_id using errcode = 'P0002';
    end if;
    v_company := case when p_subject_table = 'companies' then p_subject_id end;
    v_brand := case when p_subject_table = 'brands' then p_subject_id end;
    v_product := case when p_subject_table = 'products' then p_subject_id end;
  end if;

  v_scheme := coalesce(p_values ->> 'scheme', old.scheme);
  if v_scheme is null then
    raise exception 'A scheme is required' using errcode = '22023';
  end if;
  v_name := case when p_values ? 'scheme_name' then nullif(btrim(p_values ->> 'scheme_name'), '') else old.scheme_name end;
  v_status := coalesce(p_values ->> 'status', old.status, 'certified');
  v_cert := case when p_values ? 'certified_on' then nullif(p_values ->> 'certified_on', '')::date else old.certified_on end;
  v_exp := case when p_values ? 'expires_on' then nullif(p_values ->> 'expires_on', '')::date else old.expires_on end;
  v_score := case when p_values ? 'score' then nullif(p_values ->> 'score', '')::numeric else old.score end;

  v_doc := private.admin_cite_document(v_url, p_seen_on, 'certification_page', null);

  if v_id is null then
    -- A retracted entry with the same key is revived instead of colliding with it.
    select * into old from public.certifications c
     where c.company_id is not distinct from v_company and c.brand_id is not distinct from v_brand
       and c.product_id is not distinct from v_product and c.scheme = v_scheme
       and c.scheme_name is not distinct from v_name
     for update;
    if found then
      if old.review_status = 'rejected' then
        v_id := old.id;
        v_revived := true;
      else
        raise exception 'That certification already exists; edit it instead' using errcode = '23505';
      end if;
    end if;
  end if;

  if v_id is null then
    insert into public.certifications
      (company_id, brand_id, product_id, scheme, scheme_name, status, certified_on, expires_on, score,
       document_id, review_status, reviewed_by, reviewed_at, decision_method,
       source_id, source_url, fetched_at, method, method_version)
    values
      (v_company, v_brand, v_product, v_scheme, v_name, v_status, v_cert, v_exp, v_score,
       v_doc, 'approved', v_actor, now(), 'admin',
       v_manual, v_url, p_seen_on::timestamptz, 'manual', 'admin-entry@1.0.0')
    returning * into v_row;
    v_audit := private.admin_audit(v_actor, 'certifications', v_row.id::text, 'insert',
      jsonb_build_object('fields', to_jsonb(v_row) - 'id' - 'created_at' - 'updated_at',
        'source', 'manual', 'method', 'manual', 'method_version', 'admin-entry@1.0.0', 'source_url', v_url),
      p_note);
    return jsonb_build_object('changed', true, 'created', true, 'table', 'certifications', 'id', v_row.id,
      'audit_id', v_audit);
  end if;

  update public.certifications set
    scheme = v_scheme, scheme_name = v_name, status = v_status, certified_on = v_cert,
    expires_on = v_exp, score = v_score, document_id = v_doc,
    review_status = 'approved', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin',
    source_id = v_manual, source_url = v_url, fetched_at = p_seen_on::timestamptz,
    method = 'manual', method_version = 'admin-entry@1.0.0'
  where id = v_id
  returning * into v_row;

  v_changes := private.admin_diff(to_jsonb(old), to_jsonb(v_row), keys);
  v_queue := private.admin_resolve_queue('certifications', array[v_id::text], v_actor, 'done');
  v_audit := private.admin_audit(v_actor, 'certifications', v_id::text, 'update',
    v_changes || jsonb_build_object('revived', case when v_revived then true end,
      'source', 'manual', 'method', 'manual', 'method_version', 'admin-entry@1.0.0', 'source_url', v_url,
      'queue_ids', to_jsonb(v_queue)),
    p_note);
  return jsonb_build_object('changed', true, 'created', false, 'revived', v_revived, 'table', 'certifications',
    'id', v_id, 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- External ratings (KnowTheChain)
-- ---------------------------------------------------------------------------------------------
create function private.admin_save_external_rating(
  p_id uuid,
  p_company_id uuid,
  p_values jsonb,
  p_source_url text,
  p_seen_on date,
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
  v_url text := private.admin_check_citation(p_source_url, true);
  keys constant text[] := array['scheme', 'period', 'score', 'max_score', 'document_id', 'review_status', 'source_url', 'fetched_at'];
  old public.external_ratings%rowtype;
  v_row public.external_ratings%rowtype;
  v_doc uuid;
  v_id uuid := p_id;
  v_audit bigint;
  v_queue bigint[];
  v_revived boolean := false;
  v_scheme text; v_period text; v_score numeric; v_max numeric;
begin
  perform private.admin_check_seen(p_seen_on);
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Values must be an object' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_values) k where k not in ('scheme', 'period', 'score', 'max_score')) then
    raise exception 'Unknown rating field' using errcode = '22023';
  end if;

  if v_id is not null then
    select * into old from public.external_ratings where id = v_id for update;
    if not found then
      raise exception 'No rating %', v_id using errcode = 'P0002';
    end if;
    if old.review_status in ('rejected', 'superseded') then
      raise exception 'This rating is %; it can''t be edited. Add it again to revive it.', old.review_status
        using errcode = '55000';
    end if;
  elsif not exists (select 1 from public.companies where id = p_company_id) then
    raise exception 'No company %', p_company_id using errcode = 'P0002';
  end if;

  v_scheme := coalesce(p_values ->> 'scheme', old.scheme, 'knowthechain');
  v_period := coalesce(p_values ->> 'period', old.period);
  v_score := coalesce(nullif(p_values ->> 'score', '')::numeric, old.score);
  v_max := coalesce(nullif(p_values ->> 'max_score', '')::numeric, old.max_score);
  if v_period is null or v_score is null or v_max is null then
    raise exception 'A period, a score and a maximum score are required' using errcode = '22023';
  end if;

  v_doc := private.admin_cite_document(v_url, p_seen_on, 'report', null);

  if v_id is null then
    select * into old from public.external_ratings r
     where r.company_id = p_company_id and r.scheme = v_scheme and r.period = v_period for update;
    if found then
      if old.review_status = 'rejected' then
        v_id := old.id;
        v_revived := true;
      else
        raise exception 'That rating already exists; edit it instead' using errcode = '23505';
      end if;
    end if;
  end if;

  if v_id is null then
    insert into public.external_ratings
      (company_id, scheme, period, score, max_score, document_id, review_status, reviewed_by, reviewed_at,
       decision_method, source_id, source_url, fetched_at, method, method_version)
    values
      (p_company_id, v_scheme, v_period, v_score, v_max, v_doc, 'approved', v_actor, now(), 'admin',
       v_manual, v_url, p_seen_on::timestamptz, 'manual', 'admin-entry@1.0.0')
    returning * into v_row;
    v_audit := private.admin_audit(v_actor, 'external_ratings', v_row.id::text, 'insert',
      jsonb_build_object('fields', to_jsonb(v_row) - 'id' - 'created_at' - 'updated_at',
        'source', 'manual', 'method', 'manual', 'method_version', 'admin-entry@1.0.0', 'source_url', v_url),
      p_note);
    return jsonb_build_object('changed', true, 'created', true, 'table', 'external_ratings', 'id', v_row.id,
      'audit_id', v_audit);
  end if;

  update public.external_ratings set
    scheme = v_scheme, period = v_period, score = v_score, max_score = v_max, document_id = v_doc,
    review_status = 'approved', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin',
    source_id = v_manual, source_url = v_url, fetched_at = p_seen_on::timestamptz,
    method = 'manual', method_version = 'admin-entry@1.0.0'
  where id = v_id
  returning * into v_row;

  v_queue := private.admin_resolve_queue('external_ratings', array[v_id::text], v_actor, 'done');
  v_audit := private.admin_audit(v_actor, 'external_ratings', v_id::text, 'update',
    private.admin_diff(to_jsonb(old), to_jsonb(v_row), keys)
      || jsonb_build_object('revived', case when v_revived then true end,
           'source', 'manual', 'method', 'manual', 'method_version', 'admin-entry@1.0.0', 'source_url', v_url,
           'queue_ids', to_jsonb(v_queue)),
    p_note);
  return jsonb_build_object('changed', true, 'created', false, 'revived', v_revived, 'table', 'external_ratings',
    'id', v_id, 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Company events
-- ---------------------------------------------------------------------------------------------
create function private.admin_save_company_event(
  p_id uuid,
  p_company_id uuid,
  p_values jsonb,
  p_source_url text,
  p_seen_on date,
  p_note text,
  p_page_kind text default 'news'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_manual uuid := (select s.id from public.sources s where s.key = 'manual');
  v_url text := private.admin_check_citation(p_source_url, true);
  keys constant text[] := array['kind', 'title', 'description', 'event_date', 'date_text', 'status', 'severity', 'document_id', 'review_status', 'source_url', 'fetched_at'];
  old public.company_events%rowtype;
  v_row public.company_events%rowtype;
  v_doc uuid;
  v_id uuid := p_id;
  v_audit bigint;
  v_queue bigint[];
  v_revived boolean := false;
  v_kind text; v_title text; v_desc text; v_date date; v_date_text text; v_status text; v_sev text;
begin
  perform private.admin_check_seen(p_seen_on);
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Values must be an object' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_values) k
              where k not in ('kind', 'title', 'description', 'event_date', 'date_text', 'status', 'severity')) then
    raise exception 'Unknown event field' using errcode = '22023';
  end if;

  if v_id is not null then
    select * into old from public.company_events where id = v_id for update;
    if not found then
      raise exception 'No event %', v_id using errcode = 'P0002';
    end if;
    if old.review_status in ('rejected', 'superseded') then
      raise exception 'This event is %; it can''t be edited. Add it again to revive it.', old.review_status
        using errcode = '55000';
    end if;
  elsif not exists (select 1 from public.companies where id = p_company_id) then
    raise exception 'No company %', p_company_id using errcode = 'P0002';
  end if;

  v_kind := coalesce(p_values ->> 'kind', old.kind);
  v_title := coalesce(nullif(btrim(p_values ->> 'title'), ''), old.title);
  v_desc := case when p_values ? 'description' then nullif(btrim(p_values ->> 'description'), '') else old.description end;
  v_date := case when p_values ? 'event_date' then nullif(p_values ->> 'event_date', '')::date else old.event_date end;
  v_date_text := case when p_values ? 'date_text' then nullif(btrim(p_values ->> 'date_text'), '') else old.date_text end;
  v_status := coalesce(p_values ->> 'status', old.status, 'active');
  v_sev := case when p_values ? 'severity' then nullif(p_values ->> 'severity', '') else old.severity end;
  if v_kind is null or v_title is null then
    raise exception 'A kind and a title are required' using errcode = '22023';
  end if;

  v_doc := private.admin_cite_document(v_url, p_seen_on, p_page_kind, null);

  if v_id is null then
    select * into old from public.company_events e
     where e.company_id = p_company_id and e.kind = v_kind and e.title = v_title
       and e.event_date is not distinct from v_date for update;
    if found then
      if old.review_status = 'rejected' then
        v_id := old.id;
        v_revived := true;
      else
        raise exception 'That event already exists; edit it instead' using errcode = '23505';
      end if;
    end if;
  end if;

  if v_id is null then
    insert into public.company_events
      (company_id, kind, title, description, event_date, date_text, status, severity, document_id,
       review_status, reviewed_by, reviewed_at, decision_method,
       source_id, source_url, fetched_at, method, method_version)
    values
      (p_company_id, v_kind, v_title, v_desc, v_date, v_date_text, v_status, v_sev, v_doc,
       'approved', v_actor, now(), 'admin',
       v_manual, v_url, p_seen_on::timestamptz, 'manual', 'admin-entry@1.0.0')
    returning * into v_row;
    v_audit := private.admin_audit(v_actor, 'company_events', v_row.id::text, 'insert',
      jsonb_build_object('fields', to_jsonb(v_row) - 'id' - 'created_at' - 'updated_at',
        'source', 'manual', 'method', 'manual', 'method_version', 'admin-entry@1.0.0', 'source_url', v_url),
      p_note);
    return jsonb_build_object('changed', true, 'created', true, 'table', 'company_events', 'id', v_row.id,
      'audit_id', v_audit);
  end if;

  update public.company_events set
    kind = v_kind, title = v_title, description = v_desc, event_date = v_date, date_text = v_date_text,
    status = v_status, severity = v_sev, document_id = v_doc,
    review_status = 'approved', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin',
    source_id = v_manual, source_url = v_url, fetched_at = p_seen_on::timestamptz,
    method = 'manual', method_version = 'admin-entry@1.0.0'
  where id = v_id
  returning * into v_row;

  v_queue := private.admin_resolve_queue('company_events', array[v_id::text], v_actor, 'done');
  v_audit := private.admin_audit(v_actor, 'company_events', v_id::text, 'update',
    private.admin_diff(to_jsonb(old), to_jsonb(v_row), keys)
      || jsonb_build_object('revived', case when v_revived then true end,
           'source', 'manual', 'method', 'manual', 'method_version', 'admin-entry@1.0.0', 'source_url', v_url,
           'queue_ids', to_jsonb(v_queue)),
    p_note);
  return jsonb_build_object('changed', true, 'created', false, 'revived', v_revived, 'table', 'company_events',
    'id', v_id, 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Retract: rejected, never deleted
-- ---------------------------------------------------------------------------------------------
create function private.admin_retract_entry(p_table text, p_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_review text;
  v_queue bigint[];
  v_audit bigint;
begin
  if p_table is null or p_table not in ('certifications', 'external_ratings', 'company_events') then
    raise exception 'Unknown table %', p_table using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'A note saying why is required' using errcode = '22023';
  end if;
  execute format('select review_status from public.%I where id = $1 for update', p_table) into v_review using p_id;
  if v_review is null then
    raise exception 'No % row %', p_table, p_id using errcode = 'P0002';
  end if;
  if v_review = 'superseded' then
    raise exception 'This row was superseded; that decision stands' using errcode = '55000';
  end if;
  if v_review = 'rejected' then
    return jsonb_build_object('changed', false, 'table', p_table, 'id', p_id);
  end if;
  execute format(
    'update public.%I set review_status = ''rejected'', reviewed_by = $2, reviewed_at = now(), decision_method = ''admin'' where id = $1',
    p_table) using p_id, v_actor;
  v_queue := private.admin_resolve_queue(p_table, array[p_id::text], v_actor, 'dismissed');
  v_audit := private.admin_audit(v_actor, p_table, p_id::text, 'review',
    jsonb_build_object('review_status', jsonb_build_array(v_review, 'rejected'), 'decision', 'retract',
      'decision_method', 'admin', 'method', 'manual', 'queue_ids', to_jsonb(v_queue)),
    p_note);
  return jsonb_build_object('changed', true, 'table', p_table, 'id', p_id, 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Read: a subject's entries (any review status) with their citation
-- ---------------------------------------------------------------------------------------------
create function public.admin_entries(p_subject_table text, p_subject_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_subject_table is null or p_subject_table not in ('companies', 'brands', 'products') then
    raise exception 'Unknown subject table %', p_subject_table using errcode = '22023';
  end if;
  return jsonb_build_object(
    'certifications', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('source_key', s.key,
               'document_url', (select d.url from public.documents d where d.id = x.document_id))
             order by (x.review_status = 'rejected'), x.scheme, x.created_at)
        from public.certifications x join public.sources s on s.id = x.source_id
       where (p_subject_table = 'companies' and x.company_id = p_subject_id)
          or (p_subject_table = 'brands' and x.brand_id = p_subject_id)
          or (p_subject_table = 'products' and x.product_id = p_subject_id)), '[]'),
    'ratings', case when p_subject_table = 'companies' then coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('source_key', s.key,
               'document_url', (select d.url from public.documents d where d.id = x.document_id))
             order by (x.review_status = 'rejected'), x.period desc)
        from public.external_ratings x join public.sources s on s.id = x.source_id
       where x.company_id = p_subject_id), '[]') else '[]'::jsonb end,
    'events', case when p_subject_table = 'companies' then coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('source_key', s.key,
               'document_url', (select d.url from public.documents d where d.id = x.document_id))
             order by (x.review_status = 'rejected'), x.event_date desc nulls last, x.created_at)
        from public.company_events x join public.sources s on s.id = x.source_id
       where x.company_id = p_subject_id), '[]') else '[]'::jsonb end);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants and public wrappers
-- ---------------------------------------------------------------------------------------------
revoke execute on function private.admin_normalize_url(text), private.admin_norm_key(text),
  private.admin_cite_document(text, date, text, text), private.admin_diff(jsonb, jsonb, text[]),
  private.admin_check_seen(date),
  private.admin_save_certification(uuid, text, uuid, jsonb, text, date, text),
  private.admin_save_external_rating(uuid, uuid, jsonb, text, date, text),
  private.admin_save_company_event(uuid, uuid, jsonb, text, date, text, text),
  private.admin_retract_entry(text, uuid, text)
  from public, anon;
grant execute on function
  private.admin_save_certification(uuid, text, uuid, jsonb, text, date, text),
  private.admin_save_external_rating(uuid, uuid, jsonb, text, date, text),
  private.admin_save_company_event(uuid, uuid, jsonb, text, date, text, text),
  private.admin_retract_entry(text, uuid, text)
  to authenticated;

create function public.admin_save_certification(
  p_id uuid, p_subject_table text, p_subject_id uuid, p_values jsonb,
  p_source_url text, p_seen_on date, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_save_certification(p_id, p_subject_table, p_subject_id, p_values, p_source_url, p_seen_on, p_note); $$;

create function public.admin_save_external_rating(
  p_id uuid, p_company_id uuid, p_values jsonb,
  p_source_url text, p_seen_on date, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_save_external_rating(p_id, p_company_id, p_values, p_source_url, p_seen_on, p_note); $$;

create function public.admin_save_company_event(
  p_id uuid, p_company_id uuid, p_values jsonb,
  p_source_url text, p_seen_on date, p_note text default null, p_page_kind text default 'news')
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_save_company_event(p_id, p_company_id, p_values, p_source_url, p_seen_on, p_note, p_page_kind); $$;

create function public.admin_retract_entry(p_table text, p_id uuid, p_note text)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_retract_entry(p_table, p_id, p_note); $$;

revoke execute on function
  public.admin_save_certification(uuid, text, uuid, jsonb, text, date, text),
  public.admin_save_external_rating(uuid, uuid, jsonb, text, date, text),
  public.admin_save_company_event(uuid, uuid, jsonb, text, date, text, text),
  public.admin_retract_entry(text, uuid, text),
  public.admin_entries(text, uuid)
  from public, anon;
grant execute on function
  public.admin_save_certification(uuid, text, uuid, jsonb, text, date, text),
  public.admin_save_external_rating(uuid, uuid, jsonb, text, date, text),
  public.admin_save_company_event(uuid, uuid, jsonb, text, date, text, text),
  public.admin_retract_entry(text, uuid, text),
  public.admin_entries(text, uuid)
  to authenticated;

comment on function public.admin_save_certification(uuid, text, uuid, jsonb, text, date, text) is
  'Admin: add (p_id null) or edit a certification of a company, brand or product, citing a page; approved at once (P5.14, D-139).';
comment on function public.admin_save_external_rating(uuid, uuid, jsonb, text, date, text) is
  'Admin: add or edit a KnowTheChain rating of a company, citing the report (P5.14, D-139).';
comment on function public.admin_save_company_event(uuid, uuid, jsonb, text, date, text, text) is
  'Admin: add or edit a company event (boycott, controversy, recall, lawsuit, award), citing a page (P5.14, D-139).';
comment on function public.admin_retract_entry(text, uuid, text) is
  'Admin: retract a certification, rating or event (rejected, never deleted) with a note (P5.14, D-139).';
comment on function public.admin_entries(text, uuid) is
  'Admin: the certifications, ratings and events of a company, or the certifications of a brand or product (P5.14).';
