-- P5.12 Merge two brands (D-136).
--
-- admin_brand_merge_preview(from, into) lists what a merge of `from` (the duplicate) into `into`
-- (the survivor) would do; admin_merge_brand(from, into, source_url, note) does it in one
-- transaction. Both run the same private function, so the preview is exactly what happens.
--
-- A merge:
--   * moves every product of the duplicate to the survivor (a lock on brand_id stays: the lock
--     pinned the duplicate, which is now the survivor);
--   * adds the duplicate's name and aliases to the survivor's aliases (skipping any whose match key,
--     as products.match_key / brands.match_key compute it, the survivor already has) and locks
--     `aliases` when it adds one, as link-brands does for a new spelling;
--   * moves each live (pending or approved) owner edge of the duplicate to the survivor, unless the
--     survivor already has the same edge key (brand, company, relation, valid_from) or the edge is a
--     current approved owner and the survivor already has one: then the duplicate's edge is closed
--     as `superseded` (the row is kept) and its open queue rows are dismissed;
--   * moves the duplicate's certifications and document links where the survivor has no row with
--     the same key (the rest stay on the duplicate, counted);
--   * supersedes the duplicate's pending match candidates (brand → company, and product → brand
--     suggestions that name it) and dismisses their open queue rows and the brand's own;
--   * re-points brands already merged into the duplicate at the survivor;
--   * sets the duplicate's status = merged and merged_into_id. link-brands then reads its spellings
--     as the survivor's (the "merged" step), exactly as after a brand-fix merge.
--
-- Audit: one `merge` row on the duplicate (counts, product ids up to 150, edges and what happened to
-- each, aliases added, citation), one `update` row on the survivor when its aliases change, and one
-- row per edge moved (`update`) or closed (`review`).
--
-- Errors: 42501 not an admin, 22023 same brand or a bad citation, P0002 no such brand, 55000 the
-- duplicate is already merged or rejected, or the survivor is merged or rejected.

create function private.brand_match_key(p_text text)
returns text
language sql
stable
set search_path = ''
as $$
  select btrim(regexp_replace(regexp_replace(public.normalize_match_text(p_text), '[''’`]', '', 'g'),
                              '[^[:alnum:]]+', ' ', 'g'));
$$;

revoke execute on function private.brand_match_key(text) from public, anon, authenticated;

create function private.admin_brand_merge_run(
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
    if exists (select 1 from public.brand_ownership o
                where o.brand_id = p_into and o.company_id = e.company_id
                  and o.relation = e.relation and o.valid_from is not distinct from e.valid_from) then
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

revoke execute on function private.admin_brand_merge_run(uuid, uuid, boolean, text, text) from public, anon;
grant execute on function private.admin_brand_merge_run(uuid, uuid, boolean, text, text) to authenticated;

create function public.admin_brand_merge_preview(p_from uuid, p_into uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_brand_merge_run(p_from, p_into, false, null, null); $$;

create function public.admin_merge_brand(
  p_from uuid, p_into uuid, p_source_url text default null, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_brand_merge_run(p_from, p_into, true, p_source_url, p_note); $$;

revoke execute on function public.admin_brand_merge_preview(uuid, uuid) from public, anon;
revoke execute on function public.admin_merge_brand(uuid, uuid, text, text) from public, anon;
grant execute on function public.admin_brand_merge_preview(uuid, uuid) to authenticated;
grant execute on function public.admin_merge_brand(uuid, uuid, text, text) to authenticated;

comment on function public.admin_brand_merge_preview(uuid, uuid) is
  'Admin: what merging brand p_from into p_into would move, close and dismiss; writes nothing (P5.12, D-136).';
comment on function public.admin_merge_brand(uuid, uuid, text, text) is
  'Admin: merge a duplicate brand into another in one transaction: products, aliases, edges, queue rows; audited (P5.12, D-136).';
