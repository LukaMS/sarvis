-- P5.6 Legacy facts on a company: decide one (approve or dismiss) and read them (D-130).
--
-- Same shape as the P5.2 RPCs: a SECURITY DEFINER writer in `private` (authenticated only) behind a
-- SECURITY INVOKER wrapper in `public`; one audit_log row per decided row; the row's open
-- review_queue rows are resolved ('done' for an approval, 'dismissed' for a dismissal).
--
-- Dismiss = review_status 'rejected', decision_method 'admin'. Approve is refused where the
-- table's own constraint would refuse it anyway: a legacy score has no rubric or confidence
-- (Phase 7 re-scores it), a certification needs a citing document.
-- Errors as in P5.2: 42501 not an admin, 22023 bad argument, P0002 no such row, 55000 the row's
-- state forbids it.

create function private.admin_review_legacy_fact(p_table text, p_id uuid, p_decision text, p_note text)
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
  if p_table is null or p_table not in ('company_scores', 'certifications', 'company_events') then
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

-- Dismiss every pending legacy score (of one company, or of all when p_company_id is null) as
-- "re-scored in Phase 7". One audit row per score, through the single-row function.
create function private.admin_dismiss_legacy_scores(p_company_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_n int := 0;
  v_queue int := 0;
  r jsonb;
begin
  perform private.admin_actor();
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'A note is required' using errcode = '22023';
  end if;
  for v_id in
    select s.id from public.company_scores s
     where s.method = 'legacy-import' and s.review_status = 'pending'
       and (p_company_id is null or s.company_id = p_company_id)
     order by s.id
  loop
    r := private.admin_review_legacy_fact('company_scores', v_id, 'dismiss', p_note);
    if (r ->> 'changed')::boolean then
      v_n := v_n + 1;
      v_queue := v_queue + jsonb_array_length(r -> 'resolved_queue_ids');
    end if;
  end loop;
  return jsonb_build_object('changed', v_n > 0, 'dismissed', v_n, 'resolved_queue_rows', v_queue);
end;
$$;

revoke execute on function private.admin_review_legacy_fact(text, uuid, text, text) from public, anon;
revoke execute on function private.admin_dismiss_legacy_scores(uuid, text) from public, anon;
grant execute on function private.admin_review_legacy_fact(text, uuid, text, text) to authenticated;
grant execute on function private.admin_dismiss_legacy_scores(uuid, text) to authenticated;

create function public.admin_review_legacy_fact(p_table text, p_id uuid, p_decision text, p_note text)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_review_legacy_fact(p_table, p_id, p_decision, p_note); $$;

create function public.admin_dismiss_legacy_scores(p_company_id uuid, p_note text)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_dismiss_legacy_scores(p_company_id, p_note); $$;

revoke execute on function public.admin_review_legacy_fact(text, uuid, text, text) from public, anon;
revoke execute on function public.admin_dismiss_legacy_scores(uuid, text) from public, anon;
grant execute on function public.admin_review_legacy_fact(text, uuid, text, text) to authenticated;
grant execute on function public.admin_dismiss_legacy_scores(uuid, text) to authenticated;

-- Read: a company's scores, certifications and events with their open queue row (invoker: admins
-- read every row through RLS).
create function public.admin_company_facts(p_company_id uuid)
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
  return jsonb_build_object(
    'scores', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object(
               'source_key', s.key,
               'queue_id', (select q.id from public.review_queue q
                             where q.status = 'open' and q.item_table = 'company_scores' and q.item_id = x.id::text
                             order by q.id limit 1))
             order by x.review_status, x.category, x.created_at)
        from public.company_scores x join public.sources s on s.id = x.source_id
       where x.company_id = p_company_id), '[]'),
    'certifications', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object(
               'source_key', s.key,
               'document_url', (select d.url from public.documents d where d.id = x.document_id),
               'queue_id', (select q.id from public.review_queue q
                             where q.status = 'open' and q.item_table = 'certifications' and q.item_id = x.id::text
                             order by q.id limit 1))
             order by x.review_status, x.scheme, x.created_at)
        from public.certifications x join public.sources s on s.id = x.source_id
       where x.company_id = p_company_id), '[]'),
    'events', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object(
               'source_key', s.key,
               'queue_id', (select q.id from public.review_queue q
                             where q.status = 'open' and q.item_table = 'company_events' and q.item_id = x.id::text
                             order by q.id limit 1))
             order by x.review_status, x.kind, x.created_at)
        from public.company_events x join public.sources s on s.id = x.source_id
       where x.company_id = p_company_id), '[]'));
end;
$$;

revoke execute on function public.admin_company_facts(uuid) from public, anon;
grant execute on function public.admin_company_facts(uuid) to authenticated;

comment on function public.admin_review_legacy_fact(text, uuid, text, text) is
  'Admin: approve or dismiss one legacy company score, certification or event, with a note; resolves its queue rows (P5.6, D-130).';
comment on function public.admin_dismiss_legacy_scores(uuid, text) is
  'Admin: dismiss every pending legacy score (one company, or all when null) as re-scored in Phase 7 (P5.6, D-130).';
comment on function public.admin_company_facts(uuid) is
  'Admin: a company''s scores, certifications and events with source and open queue row (P5.6).';
