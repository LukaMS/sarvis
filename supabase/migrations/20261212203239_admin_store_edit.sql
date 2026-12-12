-- P5.13 Stores: an audited edit of a store's name and banner, locked against imports (D-138).
--
-- `stores` gets `locked_fields` (as companies, brands and products have), and the keyed store
-- writer and banner-seed skip a locked column. `admin_edit_store(id, field, value, citation, note)`
-- takes `name` or `banner_id` (a banner uuid, or null for "no banner"), writes it with static SQL,
-- locks it, and writes one audit row with the field as [old, new], source/method manual and the
-- optional citation. A rejected store is frozen (55000). A call that changes nothing writes nothing.
-- `admin_unlock_store_field` lets imports write the field again.
--
-- Errors: 42501 not an admin, 22023 bad field or value, P0002 no such store or banner,
-- 55000 the store is rejected, 23514 a table check (a store with an external id needs a banner).

alter table public.stores
  add column locked_fields text[] not null default '{}';

comment on column public.stores.locked_fields is
  'Fields an admin edited by hand (name, banner_id). Imports and banner-seed skip them (D-138).';

create function private.admin_edit_store(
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
  s public.stores%rowtype;
  v_text text;
  v_banner uuid;
  v_old jsonb;
  v_new jsonb;
  v_url text;
  v_lock text[];
  v_audit bigint;
begin
  if p_field is null or p_field not in ('name', 'banner_id') then
    raise exception 'Field % can''t be edited on a store', p_field using errcode = '22023';
  end if;

  select * into s from public.stores where id = p_id for update;
  if not found then
    raise exception 'No store %', p_id using errcode = 'P0002';
  end if;
  if s.status = 'rejected' then
    raise exception 'This store is rejected, so it can''t be edited' using errcode = '55000';
  end if;

  if p_field = 'name' then
    v_text := private.admin_json_text(p_value, p_field);
    if v_text is null or char_length(v_text) > 200 then
      raise exception 'A name is 1 to 200 characters' using errcode = '22023';
    end if;
    v_new := to_jsonb(v_text);
  else
    if p_value is null or jsonb_typeof(p_value) = 'null' then
      v_banner := null;
      v_new := 'null'::jsonb;
    else
      if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'banner_id must be a banner id or null' using errcode = '22023';
      end if;
      v_banner := (p_value #>> '{}')::uuid;
      if not exists (select 1 from public.banners where id = v_banner) then
        raise exception 'No banner %', v_banner using errcode = 'P0002';
      end if;
      v_new := to_jsonb(v_banner);
    end if;
  end if;
  v_url := private.admin_check_citation(p_source_url, false);
  v_old := to_jsonb(s) -> p_field;
  v_lock := private.admin_array_add(s.locked_fields, array[p_field]);

  if v_old is not distinct from v_new and v_lock = s.locked_fields then
    return jsonb_build_object('changed', false, 'table', 'stores', 'id', p_id, 'field', p_field);
  end if;

  update public.stores set
    name = case when p_field = 'name' then v_text else name end,
    banner_id = case when p_field = 'banner_id' then v_banner else banner_id end,
    locked_fields = v_lock
  where id = p_id;

  v_audit := private.admin_audit(v_actor, 'stores', p_id::text, 'update',
    jsonb_build_object(
      p_field, jsonb_build_array(v_old, v_new),
      'locked_fields', case when v_lock <> s.locked_fields then jsonb_build_array(to_jsonb(s.locked_fields), to_jsonb(v_lock)) end,
      'source', 'manual',
      'method', 'manual',
      'method_version', 'admin-edit@1.0.0',
      'source_url', v_url),
    p_note);

  return jsonb_build_object('changed', true, 'table', 'stores', 'id', p_id, 'field', p_field,
    'old', v_old, 'new', v_new, 'locked_fields', to_jsonb(v_lock), 'audit_id', v_audit);
end;
$$;

create function private.admin_unlock_store_field(p_id uuid, p_field text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.admin_actor();
  s public.stores%rowtype;
  v_new text[];
  v_audit bigint;
begin
  if p_field is null or p_field not in ('name', 'banner_id') then
    raise exception 'Field % of stores can''t be unlocked here', p_field using errcode = '22023';
  end if;
  select * into s from public.stores where id = p_id for update;
  if not found then
    raise exception 'No store %', p_id using errcode = 'P0002';
  end if;
  if s.status = 'rejected' then
    raise exception 'This store is rejected, so it can''t be edited' using errcode = '55000';
  end if;
  v_new := private.admin_array_remove(s.locked_fields, array[p_field]);
  if v_new = s.locked_fields then
    return jsonb_build_object('changed', false, 'table', 'stores', 'id', p_id, 'field', p_field);
  end if;
  update public.stores set locked_fields = v_new where id = p_id;
  v_audit := private.admin_audit(v_actor, 'stores', p_id::text, 'update',
    jsonb_build_object('locked_fields', jsonb_build_array(to_jsonb(s.locked_fields), to_jsonb(v_new)),
      'unlocked', p_field, 'method', 'manual', 'method_version', 'admin-edit@1.0.0'),
    p_note);
  return jsonb_build_object('changed', true, 'table', 'stores', 'id', p_id, 'field', p_field,
    'locked_fields', to_jsonb(v_new), 'audit_id', v_audit);
end;
$$;

revoke execute on function private.admin_edit_store(uuid, text, jsonb, text, text) from public, anon;
revoke execute on function private.admin_unlock_store_field(uuid, text, text) from public, anon;
grant execute on function private.admin_edit_store(uuid, text, jsonb, text, text) to authenticated;
grant execute on function private.admin_unlock_store_field(uuid, text, text) to authenticated;

create function public.admin_edit_store(
  p_id uuid, p_field text, p_value jsonb, p_source_url text default null, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_edit_store(p_id, p_field, p_value, p_source_url, p_note); $$;

create function public.admin_unlock_store_field(p_id uuid, p_field text, p_note text default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.admin_unlock_store_field(p_id, p_field, p_note); $$;

revoke execute on function public.admin_edit_store(uuid, text, jsonb, text, text) from public, anon;
revoke execute on function public.admin_unlock_store_field(uuid, text, text) from public, anon;
grant execute on function public.admin_edit_store(uuid, text, jsonb, text, text) to authenticated;
grant execute on function public.admin_unlock_store_field(uuid, text, text) to authenticated;

comment on function public.admin_edit_store(uuid, text, jsonb, text, text) is
  'Admin: edit a store''s name or banner; locks it against imports; one audit row (P5.13, D-138).';
comment on function public.admin_unlock_store_field(uuid, text, text) is
  'Admin: unlock a store field so imports may write it again; one audit row (P5.13, D-138).';
