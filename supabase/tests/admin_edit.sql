-- P5.11 checks for the catalog editor RPCs: admin_edit_company, admin_edit_brand,
-- admin_edit_product and admin_unlock_field. Run the whole file with the supabase-dev MCP
-- `execute_sql`. One transaction, rolled back; fixtures are under the `fixture` source. Each
-- result must be ok = true.

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000e001';
  v_user constant uuid := '00000000-0000-4000-8000-00000000e002';
  v_c1 constant uuid := '00000000-0000-4000-8000-0000005e0c01';
  v_c2 constant uuid := '00000000-0000-4000-8000-0000005e0c02';
  v_b1 constant uuid := '00000000-0000-4000-8000-0000005e0b01';
  v_b2 constant uuid := '00000000-0000-4000-8000-0000005e0b02';
  v_p1 constant uuid := '00000000-0000-4000-8000-0000005e0a01';
  v_src uuid;
  v_manual uuid;
  v_cat uuid;
  r jsonb;
  n bigint;
  state text;
  a jsonb;
  res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'ed-admin@test.invalid', 'authenticated', 'authenticated'),
         (v_user, 'ed-user@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';
  select id into v_manual from public.sources where key = 'manual';
  select id into v_cat from public.categories order by slug limit 1;

  insert into public.companies (id, slug, name, source_id, fetched_at, method, method_version)
  values (v_c1, 'ed-company-one', 'ED Company One', v_src, now(), 'api', 'fixture@test');
  insert into public.companies (id, slug, name, status, source_id, fetched_at, method, method_version, merged_into_id)
  values (v_c2, 'ed-company-two', 'ED Company Two', 'merged', v_src, now(), 'api', 'fixture@test', v_c1);
  insert into public.brands (id, slug, name, aliases, source_id, fetched_at, method, method_version)
  values (v_b1, 'ed-brand-one', 'ED Brand One', '{EDB1}', v_src, now(), 'api', 'fixture@test');
  insert into public.brands (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_b2, 'ed-brand-two', 'ED Brand Two', 'rejected', now(), 'admin', v_src, now(), 'api', 'fixture@test');
  insert into public.products (id, external_id, name, source_id, fetched_at, method, method_version)
  values (v_p1, 'ed-1', 'ED Product One', v_src, now(), 'api', 'fixture@test');

  -- Refused callers
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin perform public.admin_edit_brand(v_b1, 'name', '"x"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('anon can''t edit a brand|%s|%s', state = '42501', state);
  begin perform public.admin_edit_product(v_p1, 'name', '"x"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('anon can''t edit a product|%s|%s', state = '42501', state);
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  begin perform public.admin_edit_company(v_c1, 'name', '"x"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t edit a company|%s|%s', state = '42501', state);
  begin perform public.admin_edit_brand(v_b1, 'name', '"x"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t edit a brand|%s|%s', state = '42501', state);
  begin perform public.admin_edit_product(v_p1, 'name', '"x"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t edit a product|%s|%s', state = '42501', state);
  begin perform public.admin_unlock_field('products', v_p1, 'name'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t unlock a field|%s|%s', state = '42501', state);
  begin update public.products set name = 'direct' where id = v_p1; state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a normal user can''t update a product directly|%s|%s', state = '42501', state);
  reset role;

  -- The admin
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  begin update public.products set name = 'direct' where id = v_p1; state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an admin can''t update a product directly either|%s|%s', state = '42501', state);

  -- Fields outside the allow-lists
  begin perform public.admin_edit_company(v_c1, 'slug', '"new-slug"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('company slug is outside the allow-list|%s|%s', state = '22023', state);
  begin perform public.admin_edit_brand(v_b1, 'review_status', '"approved"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('brand review_status is outside the allow-list|%s|%s', state = '22023', state);
  begin perform public.admin_edit_product(v_p1, 'gtin', '"04006381333931"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('product gtin is outside the allow-list|%s|%s', state = '22023', state);
  begin perform public.admin_edit_product(v_p1, 'name = ''x'', review_status', '"x"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an injected field name is refused|%s|%s', state = '22023', state);
  begin perform public.admin_unlock_field('products', v_p1, 'review_status'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('unlocking a field outside the allow-list is refused|%s|%s', state = '22023', state);

  -- Bad values
  begin perform public.admin_edit_product(v_p1, 'name', '"   "'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a blank name is refused|%s|%s', state = '22023', state);
  begin perform public.admin_edit_company(v_c1, 'kind', '"giant"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an unknown company kind is refused|%s|%s', state = '22023', state);
  begin perform public.admin_edit_product(v_p1, 'status', '"merged"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a product can''t be set merged by an edit|%s|%s', state = '22023', state);

  -- Company: name keeps the old name as an alias; both lock; one audit row
  r := public.admin_edit_company(v_c1, 'name', '"ED Company Renamed"', null, 'typo');
  res := res || format('company rename writes the value and keeps the old name as an alias|%s|%s',
    (r ->> 'changed')::boolean
      and (select name = 'ED Company Renamed' and aliases = '{ED Company One}'
                  and locked_fields = '{name,aliases}' from public.companies where id = v_c1), r);
  select changes into a from public.audit_log
   where table_name = 'companies' and row_id = v_c1::text and actor_id = v_admin and action = 'update';
  res := res || format('and one audit row with [old, new], manual source and method|%s|%s',
    a -> 'name' = '["ED Company One", "ED Company Renamed"]'::jsonb
      and a ->> 'source' = 'manual' and a ->> 'method' = 'manual'
      and a -> 'locked_fields' -> 1 = '["name", "aliases"]'::jsonb, a);

  -- Company facts need a citation
  begin perform public.admin_edit_company(v_c1, 'country', '"ca"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a country without a citation is refused|%s|%s', state = '22023', state);
  begin perform public.admin_edit_company(v_c1, 'country', '"CA"', 'not a url'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a citation that isn''t a URL is refused|%s|%s', state = '22023', state);
  r := public.admin_edit_company(v_c1, 'country', '"ca"', 'https://example.org/ed-country', 'registry');
  res := res || format('a cited country is written upper-case and locked|%s|%s',
    (select country = 'CA' and 'country' = any (locked_fields) from public.companies where id = v_c1), r);
  res := res || format('the citation is on the company''s manual source row|%s|%s',
    exists (select 1 from public.company_sources
             where company_id = v_c1 and source_id = v_manual and fields = '{country}'
               and source_url = 'https://example.org/ed-country' and method = 'manual'), r);
  r := public.admin_edit_company(v_c1, 'corp_canada_number', '"1234567"', 'https://example.org/ed-corp');
  res := res || format('a second fact joins the manual row with the latest citation|%s|%s',
    exists (select 1 from public.company_sources
             where company_id = v_c1 and source_id = v_manual and fields = '{country,corp_canada_number}'
               and source_url = 'https://example.org/ed-corp'), r);
  select count(*) into n from public.audit_log where table_name = 'companies' and row_id = v_c1::text;
  r := public.admin_edit_company(v_c1, 'country', '"CA"', 'https://example.org/ed-country');
  res := res || format('a repeat changes nothing and writes no audit row|%s|%s',
    not (r ->> 'changed')::boolean
      and (select count(*) from public.audit_log where table_name = 'companies' and row_id = v_c1::text) = n, r);
  r := public.admin_edit_company(v_c1, 'website', '"https://ed.example.org"');
  res := res || format('a website needs no citation|%s|%s',
    (select website = 'https://ed.example.org' from public.companies where id = v_c1), r);

  -- Brand: aliases, private label, rename
  r := public.admin_edit_brand(v_b1, 'aliases', '["EDB1", " edb1 ", "ED One", "", "ed brand one"]');
  res := res || format('brand aliases are trimmed, deduplicated and the name left out|%s|%s',
    (select aliases = '{EDB1,ED One}' and locked_fields = '{aliases}' from public.brands where id = v_b1), r);
  r := public.admin_edit_brand(v_b1, 'is_private_label', 'true');
  res := res || format('private label is set and locked|%s|%s',
    (select is_private_label and locked_fields = '{aliases,is_private_label}' from public.brands where id = v_b1), r);
  begin perform public.admin_edit_brand(v_b1, 'is_private_label', '"yes"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('private label takes a boolean|%s|%s', state = '22023', state);
  r := public.admin_edit_brand(v_b1, 'name', '"ED Brand Uno"');
  res := res || format('brand rename keeps the old name as an alias|%s|%s',
    (select name = 'ED Brand Uno' and aliases = '{EDB1,ED One,ED Brand One}'
            and 'name' = any (locked_fields) from public.brands where id = v_b1), r);
  begin perform public.admin_edit_brand(v_b2, 'name', '"x"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a rejected brand is frozen|%s|%s', state = '55000', state);
  begin perform public.admin_edit_company(v_c2, 'name', '"x"'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a merged company is frozen|%s|%s', state = '55000', state);

  -- Product: name, brand, category, size, status
  r := public.admin_edit_product(v_p1, 'name', '"ED Product  Fixed"', null, 'spelling');
  res := res || format('product name is written (spaces collapsed) and locked|%s|%s',
    (select name = 'ED Product Fixed' and locked_fields = '{name}' from public.products where id = v_p1), r);
  select count(*) into n from public.audit_log
   where table_name = 'products' and row_id = v_p1::text and actor_id = v_admin
     and changes -> 'name' = '["ED Product One", "ED Product Fixed"]'::jsonb and note = 'spelling';
  res := res || format('and one audit row with [old, new]|%s|%s', n = 1, n);
  begin perform public.admin_edit_product(v_p1, 'brand_id', to_jsonb(v_b2::text)); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('a rejected brand can''t be linked|%s|%s', state = '55000', state);
  r := public.admin_edit_product(v_p1, 'brand_id', to_jsonb(v_b1::text));
  res := res || format('product brand is set and locked|%s|%s',
    (select brand_id = v_b1 and 'brand_id' = any (locked_fields) from public.products where id = v_p1), r);
  r := public.admin_edit_product(v_p1, 'category_id', to_jsonb(v_cat::text));
  res := res || format('product category is set with rule 90 and both columns lock|%s|%s',
    (select category_id = v_cat and category_rule = 90
            and locked_fields @> '{category_id,category_rule}' from public.products where id = v_p1), r);
  r := public.admin_edit_product(v_p1, 'quantity_text',
    '{"quantity_text": "6 x 355 mL", "net_quantity": 2130, "net_unit": "ml", "pack_count": 6, "unit_parse_status": "ok"}');
  res := res || format('product size is written with its parse and the five columns lock|%s|%s',
    (select quantity_text = '6 x 355 mL' and net_quantity = 2130 and net_unit = 'ml' and pack_count = 6
            and unit_parse_status = 'ok'
            and locked_fields @> '{quantity_text,net_quantity,net_unit,pack_count,unit_parse_status}'
       from public.products where id = v_p1), r);
  begin perform public.admin_edit_product(v_p1, 'quantity_text',
    '{"quantity_text": "1 L", "unit_parse_status": "ok"}'); state := 'none';
  exception when others then state := sqlstate; end;
  res := res || format('an ok size without a quantity is refused|%s|%s', state = '22023', state);
  r := public.admin_edit_product(v_p1, 'status', '"discontinued"');
  res := res || format('product status is set and locked|%s|%s',
    (select status = 'discontinued' and 'status' = any (locked_fields) from public.products where id = v_p1), r);

  -- Unlock
  r := public.admin_unlock_field('products', v_p1, 'category_id', 'let the rules decide');
  res := res || format('unlocking the category frees both columns and keeps the value|%s|%s',
    (select category_id = v_cat and not (locked_fields && '{category_id,category_rule}') from public.products where id = v_p1), r);
  select count(*) into n from public.audit_log
   where table_name = 'products' and row_id = v_p1::text and changes ->> 'unlocked' = 'category_id'
     and actor_id = v_admin and note = 'let the rules decide';
  res := res || format('and writes one audit row|%s|%s', n = 1, n);
  r := public.admin_unlock_field('products', v_p1, 'category_id');
  res := res || format('a repeat unlock changes nothing|%s|%s', not (r ->> 'changed')::boolean, r);
  reset role;

  -- The pipeline's batch setter skips the locked brand (run as the service role would)
  perform public.set_product_brands(array[v_p1], array[(select id from public.brands where slug <> 'ed-brand-one' and status = 'active' limit 1)]);
  res := res || format('set_product_brands leaves the locked brand alone|%s|%s',
    (select brand_id = v_b1 from public.products where id = v_p1), (select brand_id from public.products where id = v_p1));

  insert into results (check_name, ok, detail)
  select split_part(x, '|', 1), split_part(x, '|', 2)::boolean, split_part(x, '|', 3) from unnest(res) as x;
end;
$$;

select n, check_name, ok, detail from results order by n;

rollback;
