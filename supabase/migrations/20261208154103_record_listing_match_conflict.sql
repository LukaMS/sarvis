-- P4.18 (D-109): record_listing_match's parameters share names with match_candidates columns, so
-- the ON CONFLICT clause was ambiguous. Columns win inside the function; parameters stay qualified.
create or replace function public.record_listing_match(
  listing_id uuid,
  product_id uuid,
  score numeric,
  match_method text,
  match_method_version text,
  reason text,
  features jsonb default '{}'::jsonb,
  status text default 'pending',
  decision_method text default null,
  run_id uuid default null
)
returns bigint
language plpgsql
volatile
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  cid bigint;
  current_status text;
  who uuid := case when record_listing_match.decision_method = 'admin' then auth.uid() end;
begin
  if record_listing_match.status not in ('pending', 'accepted', 'rejected') then
    raise exception 'status must be pending, accepted or rejected';
  end if;
  if (record_listing_match.status = 'pending') <> (record_listing_match.decision_method is null) then
    raise exception 'a decided status needs decision_method auto or admin, and pending needs none';
  end if;

  insert into public.match_candidates as m (
    kind, subject_type, subject_id, candidate_type, candidate_id, score, match_method,
    match_method_version, features, reason, status, decision_method, decided_by, decided_at, run_id
  )
  values (
    'listing_product', 'store_listings', record_listing_match.listing_id, 'products',
    record_listing_match.product_id, record_listing_match.score, record_listing_match.match_method,
    record_listing_match.match_method_version, record_listing_match.features,
    record_listing_match.reason, record_listing_match.status, record_listing_match.decision_method,
    who, case when record_listing_match.status <> 'pending' then now() end,
    record_listing_match.run_id
  )
  on conflict on constraint match_candidates_unique do update
    set status = excluded.status,
        decision_method = excluded.decision_method,
        decided_by = excluded.decided_by,
        decided_at = excluded.decided_at,
        score = excluded.score,
        features = excluded.features,
        reason = excluded.reason
    where m.status = 'pending' and excluded.status <> 'pending'
  returning m.id, m.status into cid, current_status;

  if cid is null then
    -- The row exists and was decided already, or both are pending: leave it as it is.
    select m.id, m.status into cid, current_status
    from public.match_candidates m
    where m.kind = 'listing_product'
      and m.subject_id = record_listing_match.listing_id
      and m.candidate_id = record_listing_match.product_id
      and m.match_method_version = record_listing_match.match_method_version;
    return cid;
  end if;

  if current_status = 'accepted' then
    update public.match_candidates m
      set status = 'superseded', decision_method = 'auto', decided_by = null, decided_at = now()
    where m.kind = 'listing_product'
      and m.subject_id = record_listing_match.listing_id
      and m.id <> cid
      and m.status = 'pending';
    update public.store_listings sl
      set product_id = record_listing_match.product_id, match_candidate_id = cid, updated_at = now()
    where sl.id = record_listing_match.listing_id
      and sl.product_id is null;
  elsif current_status = 'pending' then
    update public.store_listings sl
      set match_candidate_id = cid, updated_at = now()
    where sl.id = record_listing_match.listing_id
      and sl.match_candidate_id is null;
  end if;
  return cid;
end;
$$;
