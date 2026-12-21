-- P7.14 get_company_articles returns a company's approved article links and its brands', and nothing else.
-- One transaction, rolled back. Every row of the last select must be ok. Run with `npm run test:sql`.
--
-- Fixture companies (approved and active unless noted):
--   main     owns brand_a (approved) and brand_p (pending); once owned brand_old (closed edge)
--   hidden   pending; owns brand_h
--   gone     merged into main
--   many     35 neutral links, for the limit
--   none     no links

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);
grant insert, select on results to anon, authenticated;
grant usage on sequence results_n_seq to anon, authenticated;

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000a714';
  v_src uuid;
  v_gdelt uuid;
  v_main constant uuid := '00000000-0000-4000-8000-000000714001';
  v_hidden constant uuid := '00000000-0000-4000-8000-000000714002';
  v_gone constant uuid := '00000000-0000-4000-8000-000000714003';
  v_many constant uuid := '00000000-0000-4000-8000-000000714004';
  v_none constant uuid := '00000000-0000-4000-8000-000000714005';
  v_ba constant uuid := '00000000-0000-4000-8000-000000714011';
  v_bp constant uuid := '00000000-0000-4000-8000-000000714012';
  v_bold constant uuid := '00000000-0000-4000-8000-000000714013';
  v_bh constant uuid := '00000000-0000-4000-8000-000000714014';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'articles-admin@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';
  select id into v_gdelt from public.sources where key = 'gdelt';

  insert into public.companies (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  select id, slug, slug, 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'
  from (values (v_main, 'zqa-main'), (v_hidden, 'zqa-hidden'), (v_gone, 'zqa-gone'), (v_many, 'zqa-many'), (v_none, 'zqa-none'))
    as f(id, slug);
  update public.companies set review_status = 'pending', reviewed_at = null, decision_method = null where id = v_hidden;
  update public.companies set status = 'merged', merged_into_id = v_main where id = v_gone;

  insert into public.brands (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  select id, slug, slug, 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'
  from (values (v_ba, 'zqa-brand-a'), (v_bp, 'zqa-brand-p'), (v_bold, 'zqa-brand-old'), (v_bh, 'zqa-brand-h')) as f(id, slug);
  update public.brands set review_status = 'pending', reviewed_at = null, decision_method = null where id = v_bp;
  insert into public.brand_ownership
    (brand_id, company_id, relation, valid_from, valid_to, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_ba, v_main, 'owner', null, null, 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
         (v_bp, v_main, 'owner', null, null, 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
         (v_bold, v_main, 'owner', '2020-01-01', '2024-01-01', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
         (v_bh, v_hidden, 'owner', null, null, 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');

  -- One document per link name; the date orders the list. `twice` is linked to main and to its brand.
  insert into public.documents (url, url_normalized, kind, title, publisher, domain, published_at, source_id, fetched_at, method, method_version)
  select 'https://example.org/zqa/' || k, 'https://example.org/zqa/' || k, 'news',
         case when k <> 'untitled' then 'Headline ' || k end,
         case when k <> 'untitled' then 'Example News' end, 'example.org', d::timestamptz,
         case when k = 'neutral-rule' then v_gdelt else v_src end, now(), 'api', 'test'
  from (values
    ('bad-admin', '2026-12-10'), ('brand-good', '2026-12-09'), ('neutral-rule', '2026-12-08'), ('neutral-admin', '2026-12-07'),
    ('twice', '2026-12-06'), ('untitled', '2026-12-05'), ('undated', null),
    ('x-pending', '2026-12-20'), ('x-rejected', '2026-12-20'), ('x-superseded', '2026-12-20'), ('x-bad-auto', '2026-12-20'),
    ('x-good-auto', '2026-12-20'), ('x-legacy', '2026-12-20'), ('x-brand-pending', '2026-12-20'), ('x-brand-old', '2026-12-20'),
    ('x-hidden', '2026-12-20'), ('x-hidden-brand', '2026-12-20')) as f(k, d);
  insert into public.documents (url, url_normalized, kind, title, publisher, published_at, source_id, fetched_at, method, method_version)
  select 'https://example.org/zqa/many-' || i, 'https://example.org/zqa/many-' || i, 'news', 'Many ' || i, 'Example News',
         '2026-01-01'::timestamptz + i * interval '1 day', v_src, now(), 'api', 'test'
  from generate_series(1, 35) i;

  insert into public.document_entities
    (document_id, company_id, brand_id, relevance, stance, categories, summary, review_status, reviewed_at, decision_method,
     source_id, fetched_at, method, method_version)
  select d.id, f.company_id, f.brand_id, 0.9, f.stance, f.categories, 'Secret summary', f.status,
         case when f.status <> 'pending' then now() end, f.decided, v_src, now(), 'api', 'test'
  from (values
    ('bad-admin', v_main, null::uuid, 'bad', array['labour', 'human_rights'], 'approved', 'admin'),
    ('brand-good', null, v_ba, 'good', array['environment'], 'approved', 'admin'),
    ('neutral-rule', v_main, null, 'neutral', '{}', 'approved', 'auto'),
    ('neutral-admin', v_main, null, 'neutral', '{}', 'approved', 'admin'),
    ('twice', v_main, null, 'neutral', '{}', 'approved', 'auto'),
    ('twice', null, v_ba, 'bad', array['labour'], 'approved', 'admin'),
    ('untitled', v_main, null, 'neutral', '{}', 'approved', 'admin'),
    ('undated', v_main, null, 'neutral', '{}', 'approved', 'admin'),
    ('x-pending', v_main, null, 'neutral', '{}', 'pending', null),
    ('x-rejected', v_main, null, 'bad', array['labour'], 'rejected', 'admin'),
    ('x-superseded', v_main, null, 'neutral', '{}', 'superseded', 'admin'),
    ('x-bad-auto', v_main, null, 'bad', array['labour'], 'approved', 'auto'),
    ('x-good-auto', v_main, null, 'good', '{}', 'approved', 'auto'),
    ('x-legacy', v_main, null, 'neutral', '{}', 'approved', 'legacy'),
    ('x-brand-pending', null, v_bp, 'neutral', '{}', 'approved', 'admin'),
    ('x-brand-old', null, v_bold, 'neutral', '{}', 'approved', 'admin'),
    ('x-hidden', v_hidden, null, 'bad', array['labour'], 'approved', 'admin'),
    ('x-hidden-brand', null, v_bh, 'neutral', '{}', 'approved', 'admin')
  ) as f(k, company_id, brand_id, stance, categories, status, decided)
  join public.documents d on d.url = 'https://example.org/zqa/' || f.k;
  insert into public.document_entities
    (document_id, company_id, relevance, stance, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  select d.id, v_many, 0.9, 'neutral', 'approved', now(), 'auto', v_src, now(), 'api', 'test'
  from public.documents d where d.url like 'https://example.org/zqa/many-%';

  set constraints all immediate;
end;
$$;

-- Read as anon, then as an admin: the same answers.
create temp table got (who text, subject text, ord bigint, headline text, url text, publisher text, published_at timestamptz,
  stance text, categories text[], source_key text);
grant insert, select on got to anon, authenticated;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
insert into got
select 'anon', s, a.* from unnest(array['zqa-main', 'zqa-gone', 'zqa-hidden', 'zqa-many', 'zqa-none', 'zqa-no-such']) s
cross join lateral (select row_number() over (), x.* from public.get_company_articles(s) x) a;
insert into results (check_name, ok, detail)
select 'the limit: 5 gives 5, 0 and below give 1, null and more than 30 give 30',
       array[a, b, c, d, e] = array[5, 1, 1, 30, 30]::bigint[], array[a, b, c, d, e]::text
from (select (select count(*) from public.get_company_articles('zqa-many', 5)) a,
             (select count(*) from public.get_company_articles('zqa-many', 0)) b,
             (select count(*) from public.get_company_articles('zqa-many', -3)) c,
             (select count(*) from public.get_company_articles('zqa-many', null)) d,
             (select count(*) from public.get_company_articles('zqa-many', 500)) e) x;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000a714', 'role', 'authenticated')::text, true);
insert into got
select 'admin', s, a.* from unnest(array['zqa-main', 'zqa-gone', 'zqa-hidden', 'zqa-many', 'zqa-none', 'zqa-no-such']) s
cross join lateral (select row_number() over (), x.* from public.get_company_articles(s) x) a;
reset role;

create temp view g as select * from got where who = 'anon';

insert into results (check_name, ok, detail)
select 'the approved links of the company and its brand, newest first, the undated last',
       string_agg(replace(url, 'https://example.org/zqa/', ''), ',' order by ord)
         = 'bad-admin,brand-good,neutral-rule,neutral-admin,twice,untitled,undated',
       string_agg(replace(url, 'https://example.org/zqa/', ''), ',' order by ord)
from g where subject = 'zqa-main'
union all
select 'no pending, rejected, superseded or legacy link',
       count(*) = 0, count(*) || ' rows'
from g where url ~ 'x-(pending|rejected|superseded|legacy)$'
union all
select 'a good or bad link nobody reviewed is not shown', count(*) = 0, count(*) || ' rows'
from g where url ~ 'x-(bad|good)-auto$'
union all
select 'no link of a pending brand or of a brand it no longer owns', count(*) = 0, count(*) || ' rows'
from g where url ~ 'x-brand-(pending|old)$'
union all
select 'a hidden company answers nothing, and its links are nowhere', count(*) = 0, count(*) || ' rows'
from g where subject = 'zqa-hidden' or url ~ 'x-hidden'
union all
select 'a link carries headline, publisher, date, stance and categories',
       headline = 'Headline bad-admin' and publisher = 'Example News' and published_at = '2026-12-10'
         and stance = 'bad' and categories = array['labour', 'human_rights'] and source_key = 'fixture',
       g::text
from g where subject = 'zqa-main' and url like '%/bad-admin'
union all
select 'the source that found the article comes with it (GDELT asks for a credit)',
       source_key = 'gdelt', source_key
from g where subject = 'zqa-main' and url like '%/neutral-rule'
union all
select 'an article linked twice shows once, with the reviewed link''s tag',
       count(*) = 1 and min(stance) = 'bad', count(*) || ' ' || min(stance)
from g where subject = 'zqa-main' and url like '%/twice'
union all
select 'without a headline or publisher: the address and the domain',
       headline = url and publisher = 'example.org', headline || ' ' || publisher
from g where subject = 'zqa-main' and url like '%/untitled'
union all
select 'our summary is never returned', count(*) = 0, count(*) || ' rows'
from g where g::text like '%Secret%'
union all
select 'a merged company answers as the one it became',
       (select array_agg(url order by ord) from g where subject = 'zqa-gone')
         = (select array_agg(url order by ord) from g where subject = 'zqa-main'),
       (select count(*) from g where subject = 'zqa-gone')::text
union all
select 'at most 30, the newest ones', count(*) = 30 and min(headline) filter (where ord = 1) = 'Many 35'
         and min(headline) filter (where ord = 30) = 'Many 6', count(*)::text
from g where subject = 'zqa-many'
union all
select 'no links, and an unknown company: no rows', count(*) = 0, count(*)::text
from g where subject in ('zqa-none', 'zqa-no-such')
union all
select 'an admin gets exactly what anon gets',
       not exists ((select subject, ord, url, stance from got where who = 'admin') except (select subject, ord, url, stance from got where who = 'anon'))
         and (select count(*) from got where who = 'admin') = (select count(*) from got where who = 'anon'),
       (select count(*) from got where who = 'admin')::text;

select n, check_name, ok, detail from results order by n;

rollback;
