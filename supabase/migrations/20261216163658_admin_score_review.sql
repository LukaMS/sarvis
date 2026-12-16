-- P7.10 Score review: the decision RPCs (D-178).
--
-- A scoring event is one run of the scorer for one company: up to five category rows and the
-- overall row, written together. Until now nothing tied those rows together, so this adds:
--   - public.score_events: one row per company and scoring event (the scoring job, P7.18, writes it
--     with the service role before its company_scores rows);
--   - company_scores.event_id: the event a row belongs to (null for legacy rows), and at most one
--     pending row per event and category.
-- The review queue holds one open row per event: item_type 'company_score', item_table
-- 'score_events', item_id the event id.
--
-- Decisions, in the P5.2 pattern (security definer in `private`, private.admin_actor() first,
-- reviewed_by = auth.uid(), one audit_log row with [old, new] and the note, a public invoker
-- wrapper for rpc()):
--   admin_approve_score_event(event, note)  publishes the event's pending rows. The overall score,
--       grade and confidence are recomputed here from the categories being published
--       (private.score_rollup, the same RUBRIC §4/§5 roll-up as packages/core/src/scoring/rollup.ts;
--       one table of cases in supabase/tests/admin_score_review.sql tests both). The company's
--       earlier published rows are superseded in the same transaction. Refused for a category with
--       fewer than the rubric's two documents.
--   admin_reject_score_event(event, note)   rejects the event's pending rows (a note is required).
--   admin_edit_score_category(event, category, rating, rationale, note)   replaces one pending
--       category row with a `manual` row by the admin (same citations); the replaced row is kept
--       as superseded.
--   admin_remove_score_citation(citation, note)   removes a citation from a pending row.
-- Read: admin_company_scores(company) gives the newest event with its rows, citations and
-- documents, and the published version beside it.
--
-- Errors (as in P5.2): 42501 not an admin, 22023 bad argument, P0002 no such row, 55000 the state
-- forbids it, 23514 under the citation minimum.

-- ---------------------------------------------------------------------------------------------
-- score_events

create table public.score_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  rubric_id uuid not null references public.rubrics (id) on delete restrict,
  created_at timestamptz not null default now()
);

comment on table public.score_events is
  'P7.10: one scoring event (one scorer run for one company); its company_scores rows carry event_id. Admin read only; the scoring job writes it.';

create index score_events_company_idx on public.score_events (company_id, created_at desc);
create index score_events_rubric_idx on public.score_events (rubric_id);

alter table public.score_events enable row level security;
revoke all on table public.score_events from anon, authenticated;
grant select on table public.score_events to authenticated;
grant all on table public.score_events to service_role;

create policy score_events_select_admin on public.score_events
  for select to authenticated
  using ((select private.is_admin()));

alter table public.company_scores
  add column event_id uuid references public.score_events (id);

comment on column public.company_scores.event_id is
  'The scoring event this row belongs to (P7.10). Null for legacy rows.';

create index company_scores_event_idx on public.company_scores (event_id);
-- One decidable row per event and category: an admin's edit supersedes the row it replaces.
create unique index company_scores_event_pending on public.company_scores (event_id, category)
  where review_status = 'pending' and event_id is not null;

-- ---------------------------------------------------------------------------------------------
-- The roll-up (RUBRIC v1 §4, §5). p_ratings and p_confidences are the rated categories, in any
-- order, null entries ignored ("not enough evidence"). Same numbers as rollUp() in TypeScript.

create function private.score_rollup(p_ratings text[], p_confidences numeric[], p_thresholds jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_n integer := 0;
  v_good integer := 0;
  v_mixed integer := 0;
  v_poor integer := 0;
  v_hundredths integer := 0;
  v_x integer;
  v_score integer;
  v_grade text;
  i integer;
begin
  if coalesce(cardinality(p_ratings), 0) <> coalesce(cardinality(p_confidences), 0) then
    raise exception 'Ratings and confidences differ in length' using errcode = '22023';
  end if;
  for i in 1 .. coalesce(cardinality(p_ratings), 0) loop
    continue when p_ratings[i] is null;
    if p_ratings[i] not in ('Good', 'Mixed', 'Poor') then
      raise exception 'Unknown rating %', p_ratings[i] using errcode = '22023';
    end if;
    v_n := v_n + 1;
    v_good := v_good + (p_ratings[i] = 'Good')::integer;
    v_mixed := v_mixed + (p_ratings[i] = 'Mixed')::integer;
    v_poor := v_poor + (p_ratings[i] = 'Poor')::integer;
    v_hundredths := v_hundredths + round(coalesce(p_confidences[i], 0) * 100)::integer;
  end loop;

  if v_n < 3 then
    return jsonb_build_object('rated', v_n, 'good', v_good, 'mixed', v_mixed, 'poor', v_poor,
      'score', null, 'grade', null, 'confidence', null);
  end if;

  -- round(50 × (2G + M) ÷ n), half up, in integers: floor((2x + n) ÷ 2n).
  v_x := 50 * (2 * v_good + v_mixed);
  v_score := (2 * v_x + v_n) / (2 * v_n);

  select t.value ->> 1 into v_grade
    from jsonb_array_elements(case when jsonb_typeof(p_thresholds) = 'array' then p_thresholds else '[]' end) t
   where v_score >= (t.value ->> 0)::numeric
   order by (t.value ->> 0)::numeric desc
   limit 1;
  if v_grade is null then
    raise exception 'The rubric has no grade for score %', v_score using errcode = '22023';
  end if;

  return jsonb_build_object('rated', v_n, 'good', v_good, 'mixed', v_mixed, 'poor', v_poor,
    'score', v_score, 'grade', v_grade,
    -- Mean × n ÷ 5 is the sum ÷ 5; in hundredths so the rounding is exact.
    'confidence', round(v_hundredths / 5.0) / 100);
end;
$$;

revoke execute on function private.score_rollup(text[], numeric[], jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Shared pieces

-- RUBRIC v1 §2 "least evidence": a rated category needs at least two documents (one citation per
-- document, score_citations_key). Independence is judged by the citation check (P7.7) and the
-- reviewer; the database can only count.
create function private.score_min_citations()
returns integer language sql immutable set search_path = '' as $$ select 2 $$;

revoke execute on function private.score_min_citations() from public, anon, authenticated;

-- The event's row, locked with every other event of its company, so two decisions on one company
-- run one after the other.
create function private.score_event_lock(p_event uuid)
returns public.score_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.score_events;
begin
  if p_event is null then
    raise exception 'An event id is required' using errcode = '22023';
  end if;
  select * into v_event from public.score_events where id = p_event;
  if v_event.id is null then
    raise exception 'No score event %', p_event using errcode = 'P0002';
  end if;
  perform 1 from public.score_events where company_id = v_event.company_id order by id for update;
  return v_event;
end;
$$;

revoke execute on function private.score_event_lock(uuid) from public, anon, authenticated;

-- One company_scores row as the review screen shows it, with its citations and their documents.
create function private.score_row_json(p_score uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id,
    'event_id', s.event_id,
    'category', s.category,
    'rating', s.rating,
    'score', s.score,
    'grade', s.grade,
    'rationale', s.rationale,
    'confidence', s.confidence,
    'model', s.model,
    'method', s.method,
    'method_version', s.method_version,
    'rubric_version', r.version,
    'ai_call_id', s.ai_call_id,
    'cost_usd', a.cost_usd,
    'review_status', s.review_status,
    'superseded_by_id', s.superseded_by_id,
    'reviewed_by', s.reviewed_by,
    'reviewed_at', s.reviewed_at,
    'fetched_at', s.fetched_at,
    'created_at', s.created_at,
    'citations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'quote', c.quote,
        'stance', c.stance,
        'added_by_method', c.added_by_method,
        'document', jsonb_build_object(
          'id', d.id, 'url', d.url, 'archive_url', d.archive_url, 'kind', d.kind, 'title', d.title,
          'publisher', d.publisher, 'domain', d.domain, 'published_at', d.published_at,
          'fetched_at', d.fetched_at)
      ) order by c.id)
      from public.score_citations c
      join public.documents d on d.id = c.document_id
      where c.score_id = s.id), '[]'::jsonb)
  )
  from public.company_scores s
  left join public.rubrics r on r.id = s.rubric_id
  left join public.ai_calls a on a.id = s.ai_call_id
  where s.id = p_score;
$$;

revoke execute on function private.score_row_json(uuid) from public, anon, authenticated;

-- The event's state from its rows: pending while any row is pending, approved while any is
-- approved, rejected when rejected rows remain, else superseded.
create function private.score_event_status(p_event uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when bool_or(review_status = 'pending') then 'pending'
    when bool_or(review_status = 'approved') then 'approved'
    when bool_or(review_status = 'rejected') then 'rejected'
    when count(*) > 0 then 'superseded'
  end
  from public.company_scores where event_id = p_event;
$$;

revoke execute on function private.score_event_status(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Read: the newest event and the published version

create function private.admin_company_scores(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company public.companies;
  v_event public.score_events;
  v_event_json jsonb;
  v_published jsonb;
begin
  perform private.admin_actor();
  if p_company_id is null then
    raise exception 'A company id is required' using errcode = '22023';
  end if;
  select * into v_company from public.companies where id = p_company_id;
  if v_company.id is null then
    raise exception 'No company %', p_company_id using errcode = 'P0002';
  end if;

  select * into v_event from public.score_events
   where company_id = p_company_id order by created_at desc, id desc limit 1;

  if v_event.id is not null then
    select jsonb_build_object(
      'id', v_event.id,
      'created_at', v_event.created_at,
      'rubric_version', (select r.version from public.rubrics r where r.id = v_event.rubric_id),
      'review_status', private.score_event_status(v_event.id),
      'cost_usd', (select sum(a.cost_usd) from public.ai_calls a
                    where a.id in (select s.ai_call_id from public.company_scores s where s.event_id = v_event.id)),
      'queue_id', (select q.id from public.review_queue q
                    where q.status = 'open' and q.item_table = 'score_events' and q.item_id = v_event.id::text
                    order by q.id limit 1),
      'rows', coalesce((
        select jsonb_agg(private.score_row_json(s.id)
                 order by array_position(array['environment', 'labour', 'animal_welfare', 'politics_tax',
                                               'human_rights', 'overall'], s.category), s.created_at, s.id)
          from public.company_scores s where s.event_id = v_event.id), '[]'::jsonb)
    ) into v_event_json;
  end if;

  select jsonb_build_object(
    'event_id', min(s.event_id::text),
    'reviewed_at', min(s.reviewed_at),
    'rows', jsonb_agg(private.score_row_json(s.id)
              order by array_position(array['environment', 'labour', 'animal_welfare', 'politics_tax',
                                            'human_rights', 'overall'], s.category), s.id))
    into v_published
    from public.company_scores s
   where s.company_id = p_company_id and s.review_status = 'approved' and s.method <> 'legacy-import';
  if v_published ->> 'rows' is null then
    v_published := null;
  end if;

  return jsonb_build_object(
    'company', jsonb_build_object('id', v_company.id, 'slug', v_company.slug, 'name', v_company.name),
    'event', v_event_json,
    'published', v_published);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Approve

create function private.admin_approve_score_event(p_event uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_event public.score_events;
  v_status text;
  v_rubric public.rubrics;
  v_short text;
  v_roll jsonb;
  v_overall public.company_scores;
  v_overall_new uuid;
  v_overall_old jsonb;
  v_approved uuid[];
  v_superseded uuid[];
  v_rejected uuid[] := '{}';
  v_older_events uuid[];
  v_older_rows uuid[];
  v_queue bigint[];
  v_audit bigint;
begin
  v_event := private.score_event_lock(p_event);
  v_status := private.score_event_status(v_event.id);

  if v_status = 'approved' and not exists (
    select 1 from public.review_queue q
     where q.status = 'open' and q.item_table = 'score_events' and q.item_id = v_event.id::text) then
    return jsonb_build_object('changed', false, 'event_id', v_event.id, 'review_status', v_status);
  end if;
  if v_status is distinct from 'pending' then
    raise exception 'This score event is %; that decision stands', coalesce(v_status, 'empty') using errcode = '55000';
  end if;
  if exists (
    select 1 from public.company_scores s
      join public.score_events e on e.id = s.event_id
     where s.company_id = v_event.company_id and s.review_status = 'approved'
       and (e.created_at, e.id::text) > (v_event.created_at, v_event.id::text)) then
    raise exception 'A newer score event for this company is already published' using errcode = '55000';
  end if;
  if not exists (select 1 from public.company_scores
                  where event_id = v_event.id and review_status = 'pending' and category <> 'overall') then
    raise exception 'This score event has no category to approve' using errcode = '55000';
  end if;

  select string_agg(s.category || ' (' || n || ')', ', ' order by s.category) into v_short
    from public.company_scores s
    cross join lateral (select count(*) as n from public.score_citations c where c.score_id = s.id) k
   where s.event_id = v_event.id and s.review_status = 'pending' and s.category <> 'overall'
     and k.n < private.score_min_citations();
  if v_short is not null then
    raise exception 'Under the rubric''s minimum of % documents: %', private.score_min_citations(), v_short
      using errcode = '23514', hint = 'Reject the event, or add evidence and score again.';
  end if;

  select * into v_rubric from public.rubrics where id = v_event.rubric_id;
  select private.score_rollup(array_agg(s.rating), array_agg(s.confidence), v_rubric.grade_thresholds)
    into v_roll
    from public.company_scores s
   where s.event_id = v_event.id and s.review_status = 'pending' and s.category <> 'overall';

  select * into v_overall from public.company_scores
   where event_id = v_event.id and review_status = 'pending' and category = 'overall';
  if v_overall.id is not null then
    v_overall_old := jsonb_build_object('score', v_overall.score, 'grade', v_overall.grade,
      'confidence', v_overall.confidence, 'rating', v_overall.rating);
  end if;

  -- Older pending events of the company are replaced by this one.
  select coalesce(array_agg(e.id), '{}') into v_older_events
    from public.score_events e
   where e.company_id = v_event.company_id and e.id <> v_event.id
     and (e.created_at, e.id::text) < (v_event.created_at, v_event.id::text)
     and exists (select 1 from public.company_scores s where s.event_id = e.id and s.review_status = 'pending');
  with o as (
    update public.company_scores
       set review_status = 'superseded', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
     where event_id = any (v_older_events) and review_status = 'pending'
    returning id
  )
  select coalesce(array_agg(id order by id), '{}') into v_older_rows from o;

  -- The overall row: recomputed, created when missing, rejected with fewer than 3 rated categories.
  if (v_roll ->> 'score') is not null then
    if v_overall.id is null then
      insert into public.company_scores
        (company_id, rubric_id, category, score, grade, confidence, event_id,
         source_id, fetched_at, method, method_version)
      values (v_event.company_id, v_event.rubric_id, 'overall', (v_roll ->> 'score')::smallint, v_roll ->> 'grade',
              (v_roll ->> 'confidence')::numeric, v_event.id,
              (select id from public.sources where key = 'manual'), now(), 'manual', 'admin-score-review@1.0.0')
      returning id into v_overall_new;
    else
      v_overall_new := v_overall.id;
      update public.company_scores
         set score = (v_roll ->> 'score')::smallint, grade = v_roll ->> 'grade',
             confidence = (v_roll ->> 'confidence')::numeric, rating = null
       where id = v_overall.id;
    end if;
    -- An approved row needs a citation: the overall cites each document its categories cite, once.
    insert into public.score_citations (score_id, document_id, quote, stance, added_by_method)
    select distinct on (c.document_id) v_overall_new, c.document_id, null, 'context', c.added_by_method
      from public.score_citations c
      join public.company_scores s on s.id = c.score_id
     where s.event_id = v_event.id and s.review_status = 'pending' and s.category <> 'overall'
     order by c.document_id, c.added_by_method
    on conflict (score_id, document_id) do nothing;
  elsif v_overall.id is not null then
    update public.company_scores
       set review_status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
     where id = v_overall.id;
    v_rejected := array[v_overall.id];
  end if;

  -- The published version: every approved row of the company, whatever its category, so the
  -- published overall never sits beside categories of another version.
  with p as (
    update public.company_scores old
       set review_status = 'superseded',
           superseded_by_id = (select n.id from public.company_scores n
                                where n.event_id = v_event.id and n.review_status = 'pending'
                                  and n.category = old.category)
     where old.company_id = v_event.company_id and old.review_status = 'approved'
    returning old.id
  )
  select coalesce(array_agg(id order by id), '{}') into v_superseded from p;

  with a as (
    update public.company_scores
       set review_status = 'approved', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
     where event_id = v_event.id and review_status = 'pending'
    returning id
  )
  select coalesce(array_agg(id order by id), '{}') into v_approved from a;

  v_queue := private.admin_resolve_queue('score_events',
    array[v_event.id::text] || (select coalesce(array_agg(x::text), '{}') from unnest(v_older_events) x),
    v_actor);

  v_audit := private.admin_audit(v_actor, 'score_events', v_event.id::text, 'review',
    jsonb_build_object(
      'review_status', jsonb_build_array('pending', 'approved'),
      'company_id', v_event.company_id,
      'approved_score_ids', to_jsonb(v_approved),
      'rejected_score_ids', case when cardinality(v_rejected) > 0 then to_jsonb(v_rejected) end,
      'superseded_score_ids', to_jsonb(v_superseded),
      'superseded_event_ids', case when cardinality(v_older_events) > 0 then to_jsonb(v_older_events) end,
      'superseded_pending_score_ids', case when cardinality(v_older_rows) > 0 then to_jsonb(v_older_rows) end,
      'overall', jsonb_build_array(v_overall_old,
        case when (v_roll ->> 'score') is not null then
          jsonb_build_object('id', v_overall_new, 'score', (v_roll ->> 'score')::int, 'grade', v_roll ->> 'grade',
                             'confidence', (v_roll ->> 'confidence')::numeric) end),
      'rated', (v_roll ->> 'rated')::int,
      'resolved_queue_ids', to_jsonb(v_queue)),
    p_note);

  return jsonb_build_object('changed', true, 'event_id', v_event.id, 'company_id', v_event.company_id,
    'review_status', 'approved', 'approved_score_ids', to_jsonb(v_approved),
    'rejected_score_ids', to_jsonb(v_rejected), 'superseded_score_ids', to_jsonb(v_superseded),
    'superseded_event_ids', to_jsonb(v_older_events),
    'overall', jsonb_build_object('id', v_overall_new, 'score', (v_roll ->> 'score')::int,
      'grade', v_roll ->> 'grade', 'confidence', (v_roll ->> 'confidence')::numeric,
      'rated', (v_roll ->> 'rated')::int),
    'resolved_queue_ids', to_jsonb(v_queue), 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Reject

create function private.admin_reject_score_event(p_event uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_event public.score_events;
  v_status text;
  v_rejected uuid[];
  v_queue bigint[];
  v_audit bigint;
begin
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'A note is required to reject' using errcode = '22023';
  end if;
  v_event := private.score_event_lock(p_event);
  v_status := private.score_event_status(v_event.id);

  if v_status = 'rejected' and not exists (
    select 1 from public.review_queue q
     where q.status = 'open' and q.item_table = 'score_events' and q.item_id = v_event.id::text) then
    return jsonb_build_object('changed', false, 'event_id', v_event.id, 'review_status', v_status);
  end if;
  if v_status is distinct from 'pending' and v_status is distinct from 'rejected' then
    raise exception 'This score event is %; that decision stands', coalesce(v_status, 'empty') using errcode = '55000';
  end if;

  with r as (
    update public.company_scores
       set review_status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
     where event_id = v_event.id and review_status = 'pending'
    returning id
  )
  select coalesce(array_agg(id order by id), '{}') into v_rejected from r;

  v_queue := private.admin_resolve_queue('score_events', array[v_event.id::text], v_actor);

  v_audit := private.admin_audit(v_actor, 'score_events', v_event.id::text, 'review',
    jsonb_build_object(
      'review_status', jsonb_build_array(v_status, 'rejected'),
      'company_id', v_event.company_id,
      'rejected_score_ids', to_jsonb(v_rejected),
      'resolved_queue_ids', to_jsonb(v_queue)),
    p_note);

  return jsonb_build_object('changed', true, 'event_id', v_event.id, 'company_id', v_event.company_id,
    'review_status', 'rejected', 'rejected_score_ids', to_jsonb(v_rejected),
    'resolved_queue_ids', to_jsonb(v_queue), 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Edit one category before approving: a manual row replaces the pending one

create function private.admin_edit_score_category(
  p_event uuid, p_category text, p_rating text, p_rationale text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_event public.score_events;
  v_old public.company_scores;
  v_rating text := nullif(btrim(coalesce(p_rating, '')), '');
  v_rationale text := nullif(btrim(coalesce(p_rationale, '')), '');
  v_new uuid;
  v_audit bigint;
begin
  if p_category is null or p_category not in ('environment', 'labour', 'animal_welfare', 'politics_tax', 'human_rights') then
    raise exception 'Unknown category % (the overall is computed on approval)', p_category using errcode = '22023';
  end if;
  if v_rating is not null and v_rating not in ('Good', 'Mixed', 'Poor') then
    raise exception 'Rating must be Good, Mixed or Poor' using errcode = '22023';
  end if;
  if char_length(v_rationale) > 1000 then
    raise exception 'The rationale is at most 1,000 characters' using errcode = '22023';
  end if;
  v_event := private.score_event_lock(p_event);

  select * into v_old from public.company_scores
   where event_id = v_event.id and category = p_category and review_status = 'pending';
  if v_old.id is null then
    if private.score_event_status(v_event.id) = 'pending' then
      raise exception 'This event has no pending % rating', p_category using errcode = 'P0002';
    end if;
    raise exception 'This score event is %; only a pending event can be edited',
      coalesce(private.score_event_status(v_event.id), 'empty') using errcode = '55000';
  end if;

  v_rating := coalesce(v_rating, v_old.rating);
  v_rationale := coalesce(v_rationale, v_old.rationale);
  if v_rating = v_old.rating and v_rationale is not distinct from v_old.rationale then
    return jsonb_build_object('changed', false, 'event_id', v_event.id, 'score_id', v_old.id);
  end if;

  -- The old row leaves the pending set first (one pending row per event and category).
  update public.company_scores
     set review_status = 'superseded', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin'
   where id = v_old.id;

  insert into public.company_scores
    (company_id, rubric_id, category, rating, rationale, confidence, event_id,
     source_id, fetched_at, method, method_version)
  values (v_old.company_id, v_old.rubric_id, p_category, v_rating, v_rationale, v_old.confidence, v_event.id,
          (select id from public.sources where key = 'manual'), now(), 'manual', 'admin-score-review@1.0.0')
  returning id into v_new;

  update public.company_scores set superseded_by_id = v_new where id = v_old.id;

  insert into public.score_citations (score_id, document_id, quote, stance, added_by_method)
  select v_new, c.document_id, c.quote, c.stance, c.added_by_method
    from public.score_citations c where c.score_id = v_old.id order by c.id;

  v_audit := private.admin_audit(v_actor, 'company_scores', v_new::text, 'insert',
    jsonb_build_object(
      'event_id', v_event.id,
      'category', p_category,
      'replaces_score_id', v_old.id,
      'rating', case when v_rating is distinct from v_old.rating then jsonb_build_array(v_old.rating, v_rating) end,
      'rationale', case when v_rationale is distinct from v_old.rationale then jsonb_build_array(v_old.rationale, v_rationale) end,
      'method', jsonb_build_array(v_old.method, 'manual')),
    p_note);

  return jsonb_build_object('changed', true, 'event_id', v_event.id, 'score_id', v_new,
    'replaced_score_id', v_old.id, 'rating', v_rating, 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Remove a citation from a pending row

create function private.admin_remove_score_citation(p_citation bigint, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_cit public.score_citations;
  v_score public.company_scores;
  v_audit bigint;
begin
  if p_citation is null then
    raise exception 'A citation id is required' using errcode = '22023';
  end if;
  select * into v_cit from public.score_citations where id = p_citation;
  if v_cit.id is null then
    raise exception 'No citation %', p_citation using errcode = 'P0002';
  end if;
  select * into v_score from public.company_scores where id = v_cit.score_id;
  if v_score.event_id is null then
    raise exception 'This citation isn''t on a scoring event' using errcode = '55000';
  end if;
  perform private.score_event_lock(v_score.event_id);
  -- Re-read under the lock.
  select * into v_score from public.company_scores where id = v_cit.score_id;
  if v_score.review_status <> 'pending' then
    raise exception 'This score is %; only a pending score''s citations can be removed', v_score.review_status
      using errcode = '55000';
  end if;

  delete from public.score_citations where id = p_citation;

  v_audit := private.admin_audit(v_actor, 'score_citations', p_citation::text, 'delete',
    jsonb_build_object(
      'score_id', v_score.id,
      'event_id', v_score.event_id,
      'category', v_score.category,
      'document_id', jsonb_build_array(v_cit.document_id, null),
      'quote', jsonb_build_array(v_cit.quote, null),
      'stance', jsonb_build_array(v_cit.stance, null),
      'added_by_method', v_cit.added_by_method),
    p_note);

  return jsonb_build_object('changed', true, 'citation_id', p_citation, 'score_id', v_score.id,
    'event_id', v_score.event_id,
    'citations_left', (select count(*) from public.score_citations c where c.score_id = v_score.id),
    'audit_id', v_audit);
end;
$$;

revoke execute on function private.admin_company_scores(uuid) from public, anon;
revoke execute on function private.admin_approve_score_event(uuid, text) from public, anon;
revoke execute on function private.admin_reject_score_event(uuid, text) from public, anon;
revoke execute on function private.admin_edit_score_category(uuid, text, text, text, text) from public, anon;
revoke execute on function private.admin_remove_score_citation(bigint, text) from public, anon;
grant execute on function private.admin_company_scores(uuid) to authenticated;
grant execute on function private.admin_approve_score_event(uuid, text) to authenticated;
grant execute on function private.admin_reject_score_event(uuid, text) to authenticated;
grant execute on function private.admin_edit_score_category(uuid, text, text, text, text) to authenticated;
grant execute on function private.admin_remove_score_citation(bigint, text) to authenticated;

create function public.admin_company_scores(p_company_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.admin_company_scores(p_company_id); $$;

create function public.admin_approve_score_event(p_event_id uuid, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_approve_score_event(p_event_id, p_note); $$;

create function public.admin_reject_score_event(p_event_id uuid, p_note text)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_reject_score_event(p_event_id, p_note); $$;

create function public.admin_edit_score_category(
  p_event_id uuid, p_category text, p_rating text default null, p_rationale text default null, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_edit_score_category(p_event_id, p_category, p_rating, p_rationale, p_note); $$;

create function public.admin_remove_score_citation(p_citation_id bigint, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_remove_score_citation(p_citation_id, p_note); $$;

revoke execute on function public.admin_company_scores(uuid) from public, anon;
revoke execute on function public.admin_approve_score_event(uuid, text) from public, anon;
revoke execute on function public.admin_reject_score_event(uuid, text) from public, anon;
revoke execute on function public.admin_edit_score_category(uuid, text, text, text, text) from public, anon;
revoke execute on function public.admin_remove_score_citation(bigint, text) from public, anon;
grant execute on function public.admin_company_scores(uuid) to authenticated;
grant execute on function public.admin_approve_score_event(uuid, text) to authenticated;
grant execute on function public.admin_reject_score_event(uuid, text) to authenticated;
grant execute on function public.admin_edit_score_category(uuid, text, text, text, text) to authenticated;
grant execute on function public.admin_remove_score_citation(bigint, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- The queue: a score event's row is grouped under its company (the reader as in 20261212232425, plus score_events).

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
