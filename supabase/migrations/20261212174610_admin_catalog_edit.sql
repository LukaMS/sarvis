-- P5.11 Catalog editor: audited field edits with locks and manual provenance (D-135).
--
-- One edit RPC per table (admin_edit_company, admin_edit_brand, admin_edit_product) and one
-- admin_unlock_field. Each checks private.is_admin() first, takes the field from a fixed allow-list
-- and writes it with static SQL (no column name from the client reaches a statement), adds the
-- field to locked_fields so imports and derived jobs skip it (D-046), and writes one audit_log row
-- with the field as [old, new], `source = manual`, `method = manual` and the citation. A merged or
-- rejected row (status or review) is frozen (55000). A call that changes nothing returns
-- {"changed": false} and writes nothing.
--
-- Facts (a company's country, Wikipedia title and Corporations Canada number) need a citation URL
-- when set; it is also stored on the company's `manual` company_sources row, whose `fields` list
-- the columns an admin set. Other fields take an optional citation, kept in the audit row.
--
-- Renaming a company or brand keeps the old name in `aliases` (DATA_MODEL §1.3), locked too, so
-- link-brands and the resolvers still find the old spelling.
--
-- Errors: 42501 not an admin, 22023 bad field or value or missing citation, P0002 no such row,
-- 55000 the row is merged or rejected, 23514 a table check (a generic product can't take a brand).
--
-- Shape as P5.2: SECURITY DEFINER in `private`, EXECUTE for authenticated, invoker wrappers in
-- `public`.

-- ---------------------------------------------------------------------------------------------
-- Helpers (private, not callable by API roles).

-- `p_arr` plus the items of `p_add` it doesn't hold, in order.
create function private.admin_array_add(p_arr text[], p_add text[])
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_arr, '{}') || coalesce(array(
    select x from unnest(p_add) with ordinality u(x, i)
     where not (x = any (coalesce(p_arr, '{}')))
     order by i), '{}');
$$;

-- `p_arr` without the items of `p_remove`.
create function private.admin_array_remove(p_arr text[], p_remove text[])
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array(
    select x from unnest(p_arr) with ordinality u(x, i)
     where not (x = any (p_remove))
     order by i), '{}');
$$;

-- A JSON string or null as trimmed text; '' becomes null. Anything else is refused.
create function private.admin_json_text(p_value jsonb, p_field text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'string' then
    raise exception '% must be text', p_field using errcode = '22023';
  end if;
  return nullif(btrim(regexp_replace(p_value #>> '{}', '\s+', ' ', 'g')), '');
end;
$$;

create function private.admin_check_citation(p_url text, p_required boolean)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if v is null then
    if p_required then
      raise exception 'A citation URL (http or https) is required for this field' using errcode = '22023';
    end if;
    return null;
  end if;
  if v !~ '^https?://[^\s]+$' or char_length(v) > 2000 then
    raise exception 'The citation must be an http or https URL' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- Old name into aliases on a rename: when it differs from the new name other than by case and
-- isn't already an alias.
create function private.admin_rename_aliases(p_aliases text[], p_old text, p_new text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_old is null or lower(p_old) = lower(p_new)
      or exists (select 1 from unnest(coalesce(p_aliases, '{}')) a where lower(a) = lower(p_old))
    then coalesce(p_aliases, '{}')
    else coalesce(p_aliases, '{}') || p_old
  end;
$$;

revoke execute on function private.admin_array_add(text[], text[]) from public, anon, authenticated;
revoke execute on function private.admin_array_remove(text[], text[]) from public, anon, authenticated;
revoke execute on function private.admin_json_text(jsonb, text) from public, anon, authenticated;
revoke execute on function private.admin_check_citation(text, boolean) from public, anon, authenticated;
revoke execute on function private.admin_rename_aliases(text[], text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Companies: name, kind, country, website, wikipedia_title, corp_canada_number.

create function private.admin_edit_company(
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
  v_new := to_jsonb(v_text);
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

-- ---------------------------------------------------------------------------------------------
-- Brands: name, aliases, is_private_label.

create function private.admin_edit_brand(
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
  b public.brands%rowtype;
  v_text text;
  v_bool boolean;
  v_list text[];
  v_old jsonb;
  v_new jsonb;
  v_url text;
  v_lock text[];
  v_aliases text[];
  v_audit bigint;
begin
  if p_field is null or p_field not in ('name', 'aliases', 'is_private_label') then
    raise exception 'Field % can''t be edited on a brand', p_field using errcode = '22023';
  end if;

  select * into b from public.brands where id = p_id for update;
  if not found then
    raise exception 'No brand %', p_id using errcode = 'P0002';
  end if;
  if b.status in ('merged', 'rejected') or b.review_status in ('rejected', 'superseded') then
    raise exception 'This brand is merged or rejected, so it can''t be edited' using errcode = '55000';
  end if;

  v_aliases := b.aliases;
  v_lock := private.admin_array_add(b.locked_fields, array[p_field]);
  case p_field
    when 'name' then
      v_text := private.admin_json_text(p_value, p_field);
      if v_text is null or char_length(v_text) > 200 then
        raise exception 'A name is 1 to 200 characters' using errcode = '22023';
      end if;
      v_new := to_jsonb(v_text);
      v_aliases := private.admin_rename_aliases(b.aliases, b.name, v_text);
      -- The new name isn't also an alias.
      v_aliases := array(select a from unnest(v_aliases) a where lower(a) <> lower(v_text));
      if v_aliases is distinct from b.aliases then
        v_lock := private.admin_array_add(v_lock, array['aliases']);
      end if;
    when 'aliases' then
      if p_value is null or jsonb_typeof(p_value) <> 'array' then
        raise exception 'aliases must be a list of text' using errcode = '22023';
      end if;
      if exists (select 1 from jsonb_array_elements(p_value) e where jsonb_typeof(e) <> 'string') then
        raise exception 'aliases must be a list of text' using errcode = '22023';
      end if;
      -- Trimmed, blanks and the name left out, duplicates (ignoring case) kept once, in order.
      select coalesce(array_agg(t order by i), '{}') into v_list
        from (
          select distinct on (lower(t)) t, i
            from (
              select btrim(regexp_replace(e #>> '{}', '\s+', ' ', 'g')) t, i
                from jsonb_array_elements(p_value) with ordinality x(e, i)
            ) y
           where t <> '' and lower(t) <> lower(b.name)
           order by lower(t), i
        ) z;
      if cardinality(v_list) > 40 or exists (select 1 from unnest(v_list) a where char_length(a) > 200) then
        raise exception 'At most 40 aliases of up to 200 characters' using errcode = '22023';
      end if;
      v_aliases := v_list;
      v_new := to_jsonb(v_list);
    when 'is_private_label' then
      if p_value is null or jsonb_typeof(p_value) <> 'boolean' then
        raise exception 'is_private_label must be true or false' using errcode = '22023';
      end if;
      v_bool := (p_value #>> '{}')::boolean;
      v_new := to_jsonb(v_bool);
  end case;
  v_url := private.admin_check_citation(p_source_url, false);
  v_old := to_jsonb(b) -> p_field;

  if v_old is not distinct from v_new and v_aliases is not distinct from b.aliases
     and v_lock = b.locked_fields then
    return jsonb_build_object('changed', false, 'table', 'brands', 'id', p_id, 'field', p_field);
  end if;

  update public.brands set
    name = case when p_field = 'name' then v_text else name end,
    aliases = v_aliases,
    is_private_label = case when p_field = 'is_private_label' then v_bool else is_private_label end,
    locked_fields = v_lock
  where id = p_id;

  v_audit := private.admin_audit(v_actor, 'brands', p_id::text, 'update',
    jsonb_build_object(
      p_field, jsonb_build_array(v_old, v_new),
      'aliases', case when p_field <> 'aliases' and v_aliases is distinct from b.aliases
                      then jsonb_build_array(to_jsonb(b.aliases), to_jsonb(v_aliases)) end,
      'locked_fields', case when v_lock <> b.locked_fields then jsonb_build_array(to_jsonb(b.locked_fields), to_jsonb(v_lock)) end,
      'source', 'manual',
      'method', 'manual',
      'method_version', 'admin-edit@1.0.0',
      'source_url', v_url),
    p_note);

  return jsonb_build_object('changed', true, 'table', 'brands', 'id', p_id, 'field', p_field,
    'old', v_old, 'new', v_new, 'locked_fields', to_jsonb(v_lock), 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Products: name, brand_id, category_id, quantity_text (with its parse), status.
--
-- brand_id and category_id take a uuid string or null. A category gets category_rule 90 (manual,
-- TAXONOMY.md §4); both columns lock. quantity_text takes the object the client's parseSize
-- produced: {quantity_text, net_quantity, net_unit, pack_count, unit_parse_status}; all five lock.
-- status takes 'active' or 'discontinued'.

create function private.admin_edit_product(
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
  p public.products%rowtype;
  v_text text;
  v_uuid uuid;
  v_qty numeric;
  v_unit text;
  v_pack smallint;
  v_parse text;
  v_cols text[];
  v_old jsonb;
  v_new jsonb;
  v_url text;
  v_lock text[];
  v_changes jsonb := '{}';
  v_after public.products%rowtype;
  v_col text;
  v_audit bigint;
begin
  if p_field is null or p_field not in ('name', 'brand_id', 'category_id', 'quantity_text', 'status') then
    raise exception 'Field % can''t be edited on a product', p_field using errcode = '22023';
  end if;

  select * into p from public.products where id = p_id for update;
  if not found then
    raise exception 'No product %', p_id using errcode = 'P0002';
  end if;
  if p.status in ('merged', 'rejected') or p.review_status in ('rejected', 'superseded') then
    raise exception 'This product is merged or rejected, so it can''t be edited' using errcode = '55000';
  end if;

  case p_field
    when 'name' then
      v_cols := array['name'];
      v_text := private.admin_json_text(p_value, p_field);
      if v_text is null or char_length(v_text) > 500 then
        raise exception 'A name is 1 to 500 characters' using errcode = '22023';
      end if;
    when 'brand_id', 'category_id' then
      v_cols := case p_field when 'brand_id' then array['brand_id'] else array['category_id', 'category_rule'] end;
      v_text := private.admin_json_text(p_value, p_field);
      if v_text is not null then
        if v_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          raise exception '% must be an id', p_field using errcode = '22023';
        end if;
        v_uuid := v_text::uuid;
        if p_field = 'brand_id' then
          if not exists (select 1 from public.brands x where x.id = v_uuid) then
            raise exception 'No brand %', v_uuid using errcode = 'P0002';
          end if;
          if exists (select 1 from public.brands x where x.id = v_uuid
                      and (x.status in ('merged', 'rejected') or x.review_status in ('rejected', 'superseded'))) then
            raise exception 'That brand is merged or rejected' using errcode = '55000';
          end if;
        elsif not exists (select 1 from public.categories x where x.id = v_uuid) then
          raise exception 'No category %', v_uuid using errcode = 'P0002';
        end if;
      end if;
    when 'quantity_text' then
      v_cols := array['quantity_text', 'net_quantity', 'net_unit', 'pack_count', 'unit_parse_status'];
      if p_value is null or jsonb_typeof(p_value) <> 'object' then
        raise exception 'quantity_text takes the parsed size object' using errcode = '22023';
      end if;
      if exists (select 1 from jsonb_object_keys(p_value) k where k <> all (v_cols)) then
        raise exception 'Unknown key in the size object' using errcode = '22023';
      end if;
      v_text := private.admin_json_text(p_value -> 'quantity_text', 'quantity_text');
      if v_text is not null and char_length(v_text) > 200 then
        raise exception 'A size is at most 200 characters' using errcode = '22023';
      end if;
      v_parse := coalesce(p_value ->> 'unit_parse_status', 'unparsed');
      if v_parse not in ('ok', 'unparsed', 'ambiguous') then
        raise exception 'Unknown parse status %', v_parse using errcode = '22023';
      end if;
      if v_parse = 'ok' then
        if jsonb_typeof(p_value -> 'net_quantity') <> 'number' or (p_value ->> 'net_quantity')::numeric <= 0
           or (p_value ->> 'net_quantity')::numeric > 999999999 then
          raise exception 'A parsed size needs a positive quantity' using errcode = '22023';
        end if;
        v_qty := (p_value ->> 'net_quantity')::numeric;
        v_unit := p_value ->> 'net_unit';
        if v_unit is null or v_unit not in ('g', 'ml', 'ct') then
          raise exception 'A parsed size needs a unit g, ml or ct' using errcode = '22023';
        end if;
        if jsonb_typeof(p_value -> 'pack_count') = 'number' then
          if (p_value ->> 'pack_count')::numeric not between 2 and 32767
             or (p_value ->> 'pack_count')::numeric <> trunc((p_value ->> 'pack_count')::numeric) then
            raise exception 'A pack count is a whole number from 2' using errcode = '22023';
          end if;
          v_pack := (p_value ->> 'pack_count')::smallint;
        elsif coalesce(jsonb_typeof(p_value -> 'pack_count'), 'null') <> 'null' then
          raise exception 'A pack count is a number' using errcode = '22023';
        end if;
        if v_text is null then
          raise exception 'A parsed size needs its text' using errcode = '22023';
        end if;
      end if;
    when 'status' then
      v_cols := array['status'];
      v_text := private.admin_json_text(p_value, p_field);
      if v_text is null or v_text not in ('active', 'discontinued') then
        raise exception 'A product status is active or discontinued' using errcode = '22023';
      end if;
  end case;
  v_url := private.admin_check_citation(p_source_url, false);
  v_lock := private.admin_array_add(p.locked_fields, v_cols);

  update public.products set
    name = case when p_field = 'name' then v_text else name end,
    brand_id = case when p_field = 'brand_id' then v_uuid else brand_id end,
    category_id = case when p_field = 'category_id' then v_uuid else category_id end,
    category_rule = case when p_field = 'category_id' then case when v_uuid is null then null else 90 end
                         else category_rule end,
    quantity_text = case when p_field = 'quantity_text' then v_text else quantity_text end,
    net_quantity = case when p_field = 'quantity_text' then v_qty else net_quantity end,
    net_unit = case when p_field = 'quantity_text' then v_unit else net_unit end,
    pack_count = case when p_field = 'quantity_text' then v_pack else pack_count end,
    unit_parse_status = case when p_field = 'quantity_text' then v_parse else unit_parse_status end,
    status = case when p_field = 'status' then v_text else status end,
    locked_fields = v_lock
  where id = p_id
  returning * into v_after;

  foreach v_col in array v_cols loop
    v_old := to_jsonb(p) -> v_col;
    v_new := to_jsonb(v_after) -> v_col;
    if v_old is distinct from v_new then
      v_changes := v_changes || jsonb_build_object(v_col, jsonb_build_array(v_old, v_new));
    end if;
  end loop;

  if v_changes = '{}' and v_lock = p.locked_fields then
    -- Nothing changed: undo the no-op update's updated_at bump by not keeping it.
    raise exception using errcode = 'P0001', message = 'admin_edit_noop';
  end if;

  v_audit := private.admin_audit(v_actor, 'products', p_id::text, 'update',
    v_changes || jsonb_build_object(
      'locked_fields', case when v_lock <> p.locked_fields then jsonb_build_array(to_jsonb(p.locked_fields), to_jsonb(v_lock)) end,
      'source', 'manual',
      'method', 'manual',
      'method_version', 'admin-edit@1.0.0',
      'source_url', v_url),
    p_note);

  return jsonb_build_object('changed', true, 'table', 'products', 'id', p_id, 'field', p_field,
    'old', (select jsonb_object_agg(k, to_jsonb(p) -> k) from unnest(v_cols) k),
    'new', (select jsonb_object_agg(k, to_jsonb(v_after) -> k) from unnest(v_cols) k),
    'locked_fields', to_jsonb(v_lock), 'audit_id', v_audit);
exception when sqlstate 'P0001' then
  if sqlerrm = 'admin_edit_noop' then
    return jsonb_build_object('changed', false, 'table', 'products', 'id', p_id, 'field', p_field);
  end if;
  raise;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Unlock an editable field so imports and jobs may write it again. Same allow-lists; a product's
-- size and category unlock all the columns their edit locked. The value stays as it is.

create function private.admin_unlock_field(p_table text, p_id uuid, p_field text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  v_cols text[];
  v_lock text[];
  v_new text[];
  v_status text;
  v_review text;
  v_audit bigint;
begin
  v_cols := case
    when p_table = 'companies' and p_field in ('name', 'kind', 'country', 'website', 'wikipedia_title', 'corp_canada_number', 'aliases')
      then array[p_field]
    when p_table = 'brands' and p_field in ('name', 'aliases', 'is_private_label')
      then array[p_field]
    when p_table = 'products' and p_field in ('name', 'brand_id', 'status')
      then array[p_field]
    when p_table = 'products' and p_field = 'category_id'
      then array['category_id', 'category_rule']
    when p_table = 'products' and p_field = 'quantity_text'
      then array['quantity_text', 'net_quantity', 'net_unit', 'pack_count', 'unit_parse_status']
  end;
  if v_cols is null then
    raise exception 'Field % of % can''t be unlocked here', p_field, p_table using errcode = '22023';
  end if;

  case p_table
    when 'companies' then
      select locked_fields, status, review_status into v_lock, v_status, v_review
        from public.companies where id = p_id for update;
    when 'brands' then
      select locked_fields, status, review_status into v_lock, v_status, v_review
        from public.brands where id = p_id for update;
    else
      select locked_fields, status, review_status into v_lock, v_status, v_review
        from public.products where id = p_id for update;
  end case;
  if v_status is null then
    raise exception 'No % row %', p_table, p_id using errcode = 'P0002';
  end if;
  if v_status in ('merged', 'rejected') or v_review in ('rejected', 'superseded') then
    raise exception 'This row is merged or rejected, so it can''t be edited' using errcode = '55000';
  end if;

  v_new := private.admin_array_remove(v_lock, v_cols);
  if v_new = v_lock then
    return jsonb_build_object('changed', false, 'table', p_table, 'id', p_id, 'field', p_field);
  end if;

  case p_table
    when 'companies' then update public.companies set locked_fields = v_new where id = p_id;
    when 'brands' then update public.brands set locked_fields = v_new where id = p_id;
    else update public.products set locked_fields = v_new where id = p_id;
  end case;

  v_audit := private.admin_audit(v_actor, p_table, p_id::text, 'update',
    jsonb_build_object('locked_fields', jsonb_build_array(to_jsonb(v_lock), to_jsonb(v_new)),
      'unlocked', p_field, 'method', 'manual', 'method_version', 'admin-edit@1.0.0'),
    p_note);

  return jsonb_build_object('changed', true, 'table', p_table, 'id', p_id, 'field', p_field,
    'locked_fields', to_jsonb(v_new), 'audit_id', v_audit);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants and public wrappers.

revoke execute on function private.admin_edit_company(uuid, text, jsonb, text, text) from public, anon;
revoke execute on function private.admin_edit_brand(uuid, text, jsonb, text, text) from public, anon;
revoke execute on function private.admin_edit_product(uuid, text, jsonb, text, text) from public, anon;
revoke execute on function private.admin_unlock_field(text, uuid, text, text) from public, anon;
grant execute on function private.admin_edit_company(uuid, text, jsonb, text, text) to authenticated;
grant execute on function private.admin_edit_brand(uuid, text, jsonb, text, text) to authenticated;
grant execute on function private.admin_edit_product(uuid, text, jsonb, text, text) to authenticated;
grant execute on function private.admin_unlock_field(text, uuid, text, text) to authenticated;

create function public.admin_edit_company(
  p_id uuid, p_field text, p_value jsonb, p_source_url text default null, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_edit_company(p_id, p_field, p_value, p_source_url, p_note); $$;

create function public.admin_edit_brand(
  p_id uuid, p_field text, p_value jsonb, p_source_url text default null, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_edit_brand(p_id, p_field, p_value, p_source_url, p_note); $$;

create function public.admin_edit_product(
  p_id uuid, p_field text, p_value jsonb, p_source_url text default null, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_edit_product(p_id, p_field, p_value, p_source_url, p_note); $$;

create function public.admin_unlock_field(p_table text, p_id uuid, p_field text, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_unlock_field(p_table, p_id, p_field, p_note); $$;

revoke execute on function public.admin_edit_company(uuid, text, jsonb, text, text) from public, anon;
revoke execute on function public.admin_edit_brand(uuid, text, jsonb, text, text) from public, anon;
revoke execute on function public.admin_edit_product(uuid, text, jsonb, text, text) from public, anon;
revoke execute on function public.admin_unlock_field(text, uuid, text, text) from public, anon;
grant execute on function public.admin_edit_company(uuid, text, jsonb, text, text) to authenticated;
grant execute on function public.admin_edit_brand(uuid, text, jsonb, text, text) to authenticated;
grant execute on function public.admin_edit_product(uuid, text, jsonb, text, text) to authenticated;
grant execute on function public.admin_unlock_field(text, uuid, text, text) to authenticated;

comment on function public.admin_edit_company(uuid, text, jsonb, text, text) is
  'Admin: edit one allow-listed company field; locks it; citation required for country, Wikipedia title and Corporations Canada number; one audit row (P5.11, D-135).';
comment on function public.admin_edit_brand(uuid, text, jsonb, text, text) is
  'Admin: edit a brand''s name, aliases or private label; locks it; one audit row (P5.11, D-135).';
comment on function public.admin_edit_product(uuid, text, jsonb, text, text) is
  'Admin: edit a product''s name, brand, category, size or status; locks it; one audit row (P5.11, D-135).';
comment on function public.admin_unlock_field(text, uuid, text, text) is
  'Admin: unlock an editable field so imports may write it again; one audit row (P5.11, D-135).';
