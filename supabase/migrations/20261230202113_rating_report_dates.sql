-- P7.54: a benchmark's report has a publication date, so a rating that rests on it gets the recency part of
-- its confidence (RUBRIC §5).
--
-- The date belongs to the report, not to one company's rating, so it lives on the `documents` row, like a
-- company's own page (P7.52). admin_save_external_rating takes `published_on`; admin_entries returns it.
-- Their bodies are otherwise as they were (P7.41, P7.52).

create or replace function private.admin_save_external_rating(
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
  fields constant text[] := array['scheme', 'period', 'score', 'max_score', 'cage_free_policy', 'cage_free_deadline', 'better_chicken_policy'];
  version constant text := 'admin-entry@1.3.0';
  keys constant text[] := fields || array['document_id', 'review_status', 'source_url', 'fetched_at'];
  old public.external_ratings%rowtype;
  v_row public.external_ratings%rowtype;
  v_old_page jsonb;
  v_page jsonb;
  v_doc uuid;
  v_id uuid := p_id;
  v_audit bigint;
  v_queue bigint[];
  v_revived boolean := false;
  v_scheme text; v_period text; v_score numeric; v_max numeric;
  v_cage text; v_deadline smallint; v_chicken text; v_published date;
begin
  perform private.admin_check_seen(p_seen_on);
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Values must be an object' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_values) k where k <> all (fields || 'published_on'::text)) then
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
  -- A key that is there with null clears the value: a scorecard can stop reporting a percentage.
  v_score := case when p_values ? 'score' then nullif(p_values ->> 'score', '')::numeric else old.score end;
  v_max := coalesce(nullif(p_values ->> 'max_score', '')::numeric, old.max_score);
  v_cage := case when p_values ? 'cage_free_policy' then nullif(p_values ->> 'cage_free_policy', '') else old.cage_free_policy end;
  v_deadline := case when p_values ? 'cage_free_deadline' then nullif(p_values ->> 'cage_free_deadline', '')::smallint else old.cage_free_deadline end;
  v_chicken := case when p_values ? 'better_chicken_policy' then nullif(p_values ->> 'better_chicken_policy', '') else old.better_chicken_policy end;
  if v_period is null or v_max is null or (v_score is null and v_scheme <> 'mfa_canada') then
    raise exception 'A period, a score and a maximum score are required' using errcode = '22023';
  end if;
  v_published := nullif(p_values ->> 'published_on', '')::date;
  if v_published > p_seen_on then
    raise exception 'The report''s date can''t be after the day you saw it' using errcode = '22023';
  end if;

  v_doc := private.admin_cite_document(v_url, p_seen_on, 'report',
    case v_scheme
      when 'bbfaw' then 'Business Benchmark on Farm Animal Welfare ' || v_period
      when 'mfa_canada' then 'Mercy For Animals Canada Animal Welfare Scorecard ' || v_period
    end);
  -- One report covers many companies: a date corrects it for all of them, and no date leaves it as it is.
  -- A page a source stored keeps its own.
  select jsonb_build_object('published_on', d.published_at::date) into v_old_page
    from public.documents d where d.id = v_doc;
  if v_published is not null then
    update public.documents d set published_at = v_published::timestamptz
     where d.id = v_doc and d.source_id = v_manual and d.kind = 'report'
       and d.published_at is distinct from v_published::timestamptz;
  end if;
  select jsonb_build_object('published_on', d.published_at::date) into v_page
    from public.documents d where d.id = v_doc;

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
      (company_id, scheme, period, score, max_score, cage_free_policy, cage_free_deadline,
       better_chicken_policy, document_id, review_status, reviewed_by, reviewed_at,
       decision_method, source_id, source_url, fetched_at, method, method_version)
    values
      (p_company_id, v_scheme, v_period, v_score, v_max, v_cage, v_deadline, v_chicken, v_doc, 'approved', v_actor, now(), 'admin',
       v_manual, v_url, p_seen_on::timestamptz, 'manual', version)
    returning * into v_row;
    v_audit := private.admin_audit(v_actor, 'external_ratings', v_row.id::text, 'insert',
      jsonb_build_object('fields', (to_jsonb(v_row) - 'id' - 'created_at' - 'updated_at') || v_page,
        'source', 'manual', 'method', 'manual', 'method_version', version, 'source_url', v_url),
      p_note);
    return jsonb_build_object('changed', true, 'created', true, 'table', 'external_ratings', 'id', v_row.id,
      'audit_id', v_audit);
  end if;

  update public.external_ratings set
    scheme = v_scheme, period = v_period, score = v_score, max_score = v_max,
    cage_free_policy = v_cage, cage_free_deadline = v_deadline, better_chicken_policy = v_chicken,
    document_id = v_doc,
    review_status = 'approved', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin',
    source_id = v_manual, source_url = v_url, fetched_at = p_seen_on::timestamptz,
    method = 'manual', method_version = version
  where id = v_id
  returning * into v_row;

  v_queue := private.admin_resolve_queue('external_ratings', array[v_id::text], v_actor, 'done');
  v_audit := private.admin_audit(v_actor, 'external_ratings', v_id::text, 'update',
    private.admin_diff(to_jsonb(old), to_jsonb(v_row), keys)
      || private.admin_diff(v_old_page, v_page, array['published_on'])
      || jsonb_build_object('revived', case when v_revived then true end,
           'source', 'manual', 'method', 'manual', 'method_version', version, 'source_url', v_url,
           'queue_ids', to_jsonb(v_queue)),
    p_note);
  return jsonb_build_object('changed', true, 'created', false, 'revived', v_revived, 'table', 'external_ratings',
    'id', v_id, 'audit_id', v_audit);
end;
$$;

create or replace function public.admin_entries(p_subject_table text, p_subject_id uuid)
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
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('source_key', s.key, 'document_url', d.url,
               'published_on', d.published_at::date)
             order by (x.review_status = 'rejected'), x.period desc)
        from public.external_ratings x
        join public.sources s on s.id = x.source_id
        left join public.documents d on d.id = x.document_id
       where x.company_id = p_subject_id), '[]') else '[]'::jsonb end,
    'events', case when p_subject_table = 'companies' then coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('source_key', s.key,
               'document_url', (select d.url from public.documents d where d.id = x.document_id))
             order by (x.review_status = 'rejected'), x.event_date desc nulls last, x.created_at)
        from public.company_events x join public.sources s on s.id = x.source_id
       where x.company_id = p_subject_id), '[]') else '[]'::jsonb end,
    'statements', case when p_subject_table = 'companies' then coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('source_key', s.key, 'document_url', d.url,
               'page_title', d.title, 'published_on', d.published_at::date)
             order by (x.review_status = 'rejected'), x.category, x.created_at)
        from public.company_statements x
        join public.sources s on s.id = x.source_id
        join public.documents d on d.id = x.document_id
       where x.company_id = p_subject_id), '[]') else '[]'::jsonb end);
end;
$$;

-- The two reports entered on 2026-12-22 without a date. A database that doesn't have them changes nothing.
--   BBFAW 2025: released on 5 May 2026 (https://bbfaw.com/news-and-events/events/bbfaw-2025-report-launch/)
--   Mercy For Animals Canada scorecard 2026: published on 24 June 2026 (ANIMAL_WELFARE_ENTRIES.md)
update public.documents d set published_at = v.published_at
  from (values
    ('https://www.bbfaw.com/media/2209/bbfaw-benchmark-2025.pdf', timestamptz '2026-05-05 00:00:00+00'),
    ('https://file-cdn.mercyforanimals.org/mercy4animals.wpengine.com/sites/450/2026/06/CAWS-2026-Canada-Scorecard-PDF-Report-3.pdf',
     timestamptz '2026-06-24 00:00:00+00')
  ) as v (url_normalized, published_at)
 where d.url_normalized = v.url_normalized
   and d.published_at is null
   and d.source_id = (select s.id from public.sources s where s.key = 'manual');
