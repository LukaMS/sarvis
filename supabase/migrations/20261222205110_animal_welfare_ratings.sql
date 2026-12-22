-- P7.41: BBFAW and Mercy For Animals as external ratings, entered by hand (RUBRIC §3.2, SOURCES S39 and S40).
--
-- How each is stored (D-200):
--   bbfaw       `score` is the tier, 1 to 6, and `max_score` is 6. Tier 1 is the best, so the number is
--               never read as a score of 100. The A to F impact rating isn't stored: the rubric uses the tier.
--   mfa_canada  the scorecard's facts, not its points or its ranking: `score` is the percentage of eggs
--               that are cage-free (null when nothing is reported), `max_score` is 100, and three columns
--               hold the two policies and the company's own cage-free deadline (its year, null when the
--               scorecard gives none, "Fulfilled" included).
-- Everything else (approval, citation, audit, retraction) is P5.14's. admin_entries and
-- admin_recent_entries return whole rows, so they show the new columns as they are.

alter table public.external_ratings
  add column cage_free_policy text check (cage_free_policy in ('full', 'partial', 'none')),
  add column cage_free_deadline smallint check (cage_free_deadline between 2000 and 2100),
  add column better_chicken_policy text check (better_chicken_policy in ('full', 'partial', 'none')),
  alter column score drop not null;

alter table public.external_ratings drop constraint external_ratings_scheme_check;
alter table public.external_ratings
  add constraint external_ratings_scheme_check check (scheme in ('knowthechain', 'bbfaw', 'mfa_canada')),
  add constraint external_ratings_scheme_values check (
    case scheme
      when 'mfa_canada' then max_score = 100 and cage_free_policy is not null and better_chicken_policy is not null
        and (cage_free_policy <> 'none' or cage_free_deadline is null)
      else score is not null and cage_free_policy is null and cage_free_deadline is null and better_chicken_policy is null
        and (scheme <> 'bbfaw' or (score in (1, 2, 3, 4, 5, 6) and max_score = 6))
    end);

comment on table public.external_ratings is
  'Third-party benchmark ratings entered by hand, each citing its report: KnowTheChain (S29), BBFAW (S39) and the Mercy For Animals Canada scorecard (S40).';
comment on column public.external_ratings.score is
  'KnowTheChain: the score. BBFAW: the tier, 1 (best) to 6. mfa_canada: the cage-free percentage of eggs, null when not reported.';
comment on column public.external_ratings.cage_free_policy is 'mfa_canada only: whether the company has a cage-free egg policy (partial: the scorecard says so).';
comment on column public.external_ratings.cage_free_deadline is 'mfa_canada only: the year of the company''s own cage-free deadline.';
comment on column public.external_ratings.better_chicken_policy is 'mfa_canada only: whether the company has a Better Chicken Commitment policy (partial: only some components or brands).';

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
  keys constant text[] := fields || array['document_id', 'review_status', 'source_url', 'fetched_at'];
  old public.external_ratings%rowtype;
  v_row public.external_ratings%rowtype;
  v_doc uuid;
  v_id uuid := p_id;
  v_audit bigint;
  v_queue bigint[];
  v_revived boolean := false;
  v_scheme text; v_period text; v_score numeric; v_max numeric;
  v_cage text; v_deadline smallint; v_chicken text;
begin
  perform private.admin_check_seen(p_seen_on);
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Values must be an object' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_values) k where k <> all (fields)) then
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

  v_doc := private.admin_cite_document(v_url, p_seen_on, 'report',
    case v_scheme
      when 'bbfaw' then 'Business Benchmark on Farm Animal Welfare ' || v_period
      when 'mfa_canada' then 'Mercy For Animals Canada Animal Welfare Scorecard ' || v_period
    end);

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
       v_manual, v_url, p_seen_on::timestamptz, 'manual', 'admin-entry@1.1.0')
    returning * into v_row;
    v_audit := private.admin_audit(v_actor, 'external_ratings', v_row.id::text, 'insert',
      jsonb_build_object('fields', to_jsonb(v_row) - 'id' - 'created_at' - 'updated_at',
        'source', 'manual', 'method', 'manual', 'method_version', 'admin-entry@1.1.0', 'source_url', v_url),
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
    method = 'manual', method_version = 'admin-entry@1.1.0'
  where id = v_id
  returning * into v_row;

  v_queue := private.admin_resolve_queue('external_ratings', array[v_id::text], v_actor, 'done');
  v_audit := private.admin_audit(v_actor, 'external_ratings', v_id::text, 'update',
    private.admin_diff(to_jsonb(old), to_jsonb(v_row), keys)
      || jsonb_build_object('revived', case when v_revived then true end,
           'source', 'manual', 'method', 'manual', 'method_version', 'admin-entry@1.1.0', 'source_url', v_url,
           'queue_ids', to_jsonb(v_queue)),
    p_note);
  return jsonb_build_object('changed', true, 'created', false, 'revived', v_revived, 'table', 'external_ratings',
    'id', v_id, 'audit_id', v_audit);
end;
$$;
