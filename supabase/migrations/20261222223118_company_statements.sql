-- P7.52 (D-202): what a company says on its own page, as evidence entered by hand.
--
-- One quoted sentence from one page, for one rubric category. It is the company's claim, so
-- `job catalog-evidence` makes it context (RUBRIC §1, §3): cited, never counted, but it can be the second
-- document a category needs (§2). The page's title and its own date live on its `documents` row.
-- Admin only, like company_evidence: a user sees a sentence when a published score cites it.
-- Saving, retracting and reading go the way of the other entries (P5.14, D-139).

create table public.company_statements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  category text not null
    check (category in ('environment', 'labour', 'animal_welfare', 'politics_tax', 'human_rights')),
  -- No longer than a citation's quote (MAX_QUOTE_CHARS), so the whole sentence can be cited.
  quote text not null check (char_length(quote) between 20 and 300 and quote !~ '[\n\r]'),
  document_id uuid not null references public.documents (id) on delete restrict,
  -- +review
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'superseded')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  decision_method text check (decision_method in ('admin', 'auto', 'legacy')),
  constraint company_statements_review_decided check (
    (review_status = 'pending') = (reviewed_at is null)
    and (review_status = 'pending') = (decision_method is null)
    and (review_status <> 'pending' or reviewed_by is null)
    and (decision_method is distinct from 'auto' or reviewed_by is null)
  ),
  -- +prov (a person reads the page, never a scraper)
  source_id uuid not null references public.sources (id) on delete restrict,
  source_url text not null check (source_url ~ '^https?://'),
  fetched_at timestamptz not null,
  method text not null check (method in ('manual')),
  method_version text not null check (char_length(method_version) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_statements_key unique (company_id, category, document_id)
);

comment on table public.company_statements is
  'One sentence quoted from a company''s own page for one rubric category (P7.52, D-202). Admin only. Context: it never moves a rating.';
comment on column public.company_statements.quote is
  'The company''s words, copied as they stand on the page. Never a paraphrase.';

create index company_statements_document_idx on public.company_statements (document_id);
create index company_statements_reviewed_by_idx on public.company_statements (reviewed_by);
create index company_statements_source_idx on public.company_statements (source_id);

create trigger company_statements_set_updated_at
before update on public.company_statements
for each row execute function private.set_updated_at();

alter table public.company_statements enable row level security;
revoke all on table public.company_statements from anon, authenticated;
grant select on table public.company_statements to authenticated;
grant all on table public.company_statements to service_role;

create policy company_statements_select_admin on public.company_statements for select to authenticated
  using ((select private.is_admin()));

-- Save ----------------------------------------------------------------------------
-- p_values: category, quote, page_title, published_on (the date the page itself gives, if any).
-- The same errors as the other entries: 42501, 22023, P0002, 55000, 23505.

create function private.admin_save_company_statement(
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
  version constant text := 'admin-entry@1.2.0';
  keys constant text[] := array['category', 'quote', 'document_id', 'review_status', 'source_url', 'fetched_at'];
  old public.company_statements%rowtype;
  v_row public.company_statements%rowtype;
  v_old_page jsonb;
  v_page jsonb;
  v_doc uuid;
  v_id uuid := p_id;
  v_audit bigint;
  v_queue bigint[];
  v_revived boolean := false;
  v_category text; v_quote text; v_title text; v_published date;
begin
  perform private.admin_check_seen(p_seen_on);
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Values must be an object' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_values) k
              where k not in ('category', 'quote', 'page_title', 'published_on')) then
    raise exception 'Unknown statement field' using errcode = '22023';
  end if;

  if v_id is not null then
    select * into old from public.company_statements where id = v_id for update;
    if not found then
      raise exception 'No statement %', v_id using errcode = 'P0002';
    end if;
    if old.review_status in ('rejected', 'superseded') then
      raise exception 'This statement is %; it can''t be edited. Add it again to revive it.', old.review_status
        using errcode = '55000';
    end if;
  elsif not exists (select 1 from public.companies where id = p_company_id) then
    raise exception 'No company %', p_company_id using errcode = 'P0002';
  end if;

  v_category := coalesce(p_values ->> 'category', old.category);
  v_quote := coalesce(nullif(btrim(regexp_replace(p_values ->> 'quote', '\s+', ' ', 'g')), ''), old.quote);
  v_title := nullif(btrim(p_values ->> 'page_title'), '');
  v_published := nullif(p_values ->> 'published_on', '')::date;
  if v_category is null or v_quote is null or (v_id is null and v_title is null) then
    raise exception 'A category, a quote and the page''s title are required' using errcode = '22023';
  end if;
  if v_published > p_seen_on then
    raise exception 'The page''s date can''t be after the day you saw it' using errcode = '22023';
  end if;

  v_doc := private.admin_cite_document(v_url, p_seen_on, 'company_site', v_title);
  -- The title and date of a page entered by hand can be corrected; a page a source stored keeps its own.
  select jsonb_build_object('page_title', d.title, 'published_on', d.published_at::date) into v_old_page
    from public.documents d where d.id = v_doc;
  update public.documents d set
    title = coalesce(left(v_title, 500), d.title),
    published_at = case when p_values ? 'published_on' then v_published::timestamptz else d.published_at end
  where d.id = v_doc and d.source_id = v_manual and d.kind = 'company_site';
  select jsonb_build_object('page_title', d.title, 'published_on', d.published_at::date) into v_page
    from public.documents d where d.id = v_doc;

  if v_id is null then
    select * into old from public.company_statements s
     where s.company_id = p_company_id and s.category = v_category and s.document_id = v_doc for update;
    if found then
      if old.review_status = 'rejected' then
        v_id := old.id;
        v_revived := true;
      else
        raise exception 'That page already has a statement for this category; edit it instead' using errcode = '23505';
      end if;
    end if;
  end if;

  if v_id is null then
    insert into public.company_statements
      (company_id, category, quote, document_id, review_status, reviewed_by, reviewed_at, decision_method,
       source_id, source_url, fetched_at, method, method_version)
    values
      (p_company_id, v_category, v_quote, v_doc, 'approved', v_actor, now(), 'admin',
       v_manual, v_url, p_seen_on::timestamptz, 'manual', version)
    returning * into v_row;
    v_audit := private.admin_audit(v_actor, 'company_statements', v_row.id::text, 'insert',
      jsonb_build_object('fields', (to_jsonb(v_row) - 'id' - 'created_at' - 'updated_at') || v_page,
        'source', 'manual', 'method', 'manual', 'method_version', version, 'source_url', v_url),
      p_note);
    return jsonb_build_object('changed', true, 'created', true, 'table', 'company_statements', 'id', v_row.id,
      'audit_id', v_audit);
  end if;

  update public.company_statements set
    category = v_category, quote = v_quote, document_id = v_doc,
    review_status = 'approved', reviewed_by = v_actor, reviewed_at = now(), decision_method = 'admin',
    source_id = v_manual, source_url = v_url, fetched_at = p_seen_on::timestamptz,
    method = 'manual', method_version = version
  where id = v_id
  returning * into v_row;

  v_queue := private.admin_resolve_queue('company_statements', array[v_id::text], v_actor, 'done');
  v_audit := private.admin_audit(v_actor, 'company_statements', v_id::text, 'update',
    private.admin_diff(to_jsonb(old), to_jsonb(v_row), keys)
      || private.admin_diff(v_old_page, v_page, array['page_title', 'published_on'])
      || jsonb_build_object('revived', case when v_revived then true end,
           'source', 'manual', 'method', 'manual', 'method_version', version, 'source_url', v_url,
           'queue_ids', to_jsonb(v_queue)),
    p_note);
  return jsonb_build_object('changed', true, 'created', false, 'revived', v_revived, 'table', 'company_statements',
    'id', v_id, 'audit_id', v_audit);
end;
$$;

create function public.admin_save_company_statement(
  p_id uuid, p_company_id uuid, p_values jsonb,
  p_source_url text, p_seen_on date, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_save_company_statement(p_id, p_company_id, p_values, p_source_url, p_seen_on, p_note); $$;

revoke execute on function
  private.admin_save_company_statement(uuid, uuid, jsonb, text, date, text),
  public.admin_save_company_statement(uuid, uuid, jsonb, text, date, text)
  from public, anon;
grant execute on function
  private.admin_save_company_statement(uuid, uuid, jsonb, text, date, text),
  public.admin_save_company_statement(uuid, uuid, jsonb, text, date, text)
  to authenticated;

comment on function public.admin_save_company_statement(uuid, uuid, jsonb, text, date, text) is
  'Admin: add (p_id null) or edit one sentence quoted from a company''s own page, for one rubric category; approved at once (P7.52, D-202).';

-- The shared RPCs learn the new table ------------------------------------------------
-- Their bodies as they were (P5.14, P5.19), with company_statements added.

create or replace function private.admin_retract_entry(p_table text, p_id uuid, p_note text)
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
  if p_table is null or p_table not in ('certifications', 'external_ratings', 'company_events', 'company_statements') then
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

create or replace function public.admin_recent_entries(
  p_origin text default 'manual',
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_origin text := coalesce(p_origin, 'manual');
  v_result jsonb;
begin
  if not (select private.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if v_origin not in ('manual', 'legacy', 'all') then
    raise exception 'Unknown origin %', v_origin using errcode = '22023';
  end if;

  with e as (
    select 'certifications'::text as entry_table, x.id, to_jsonb(x) as entry, x.method,
           x.updated_at, x.source_id, x.document_id,
           case when x.product_id is not null then 'products'
                when x.brand_id is not null then 'brands' else 'companies' end as subject_table,
           coalesce(x.product_id, x.brand_id, x.company_id) as subject_id
      from public.certifications x
    union all
    select 'external_ratings', x.id, to_jsonb(x), x.method, x.updated_at, x.source_id,
           x.document_id, 'companies', x.company_id
      from public.external_ratings x
    union all
    select 'company_events', x.id, to_jsonb(x), x.method, x.updated_at, x.source_id,
           x.document_id, 'companies', x.company_id
      from public.company_events x
    union all
    select 'company_statements', x.id, to_jsonb(x), x.method, x.updated_at, x.source_id,
           x.document_id, 'companies', x.company_id
      from public.company_statements x
  ), f as (
    select * from e
     where v_origin = 'all'
        or (v_origin = 'manual' and e.method = 'manual')
        or (v_origin = 'legacy' and e.method = 'legacy-import')
  ), page as (
    select f.* from f order by f.updated_at desc, f.id limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'entry_table', p.entry_table,
               'subject_table', p.subject_table,
               'subject_id', p.subject_id,
               'subject_name', case p.subject_table
                   when 'companies' then (select c.name from public.companies c where c.id = p.subject_id)
                   when 'brands' then (select b.name from public.brands b where b.id = p.subject_id)
                   else (select pr.name from public.products pr where pr.id = p.subject_id) end,
               'entry', p.entry || jsonb_build_object(
                   'source_key', (select s.key from public.sources s where s.id = p.source_id),
                   'document_url', (select d.url from public.documents d where d.id = p.document_id)))
             order by p.updated_at desc, p.id)
        from page p), '[]'::jsonb))
    into v_result;
  return v_result;
end;
$$;

comment on function public.admin_retract_entry(text, uuid, text) is
  'Admin: retract a certification, rating, event or company statement (rejected, never deleted) with a note (P5.14, D-139).';
comment on function public.admin_entries(text, uuid) is
  'Admin: the certifications, ratings, events and own statements of a company, or the certifications of a brand or product (P5.14).';
comment on function public.admin_recent_entries(text, integer, integer) is
  'Admin: the latest certifications, ratings, company events and own statements across subjects, with subject and citation; p_origin manual | legacy | all (P5.19).';
