-- P7.8 The public readers return a published rating, own or inherited, and never anything unreviewed.
-- One transaction, rolled back. Every row of the last select must be ok. Run with `npm run test:sql`.
--
-- Fixture companies (all approved and active unless noted), child -> parent:
--   leaf -> mid -> top          top rated; mid and leaf inherit (parent, grandparent)
--   near_leaf -> near_mid -> near_top   both near_mid and near_top rated; the nearer wins
--   cut_leaf -> cut_mid (pending) -> cut_top   cut_top rated; the hidden company ends the path
--   unrev: only pending, rejected, superseded and legacy rows
--   mixed: an approved environment row, a pending labour row, a superseded environment row
--   old: rated, reviewed 25 months ago (stale)

begin;

create temp table results (n serial, check_name text not null, ok boolean not null, detail text);
grant insert, select on results to anon, authenticated;
grant usage on sequence results_n_seq to anon, authenticated;

do $$
declare
  v_admin constant uuid := '00000000-0000-4000-8000-00000000a781';
  v_src uuid;
  v_rub constant uuid := '00000000-0000-4000-8000-000000078001';
  v_top constant uuid := '00000000-0000-4000-8000-000000078011';
  v_mid constant uuid := '00000000-0000-4000-8000-000000078012';
  v_leaf constant uuid := '00000000-0000-4000-8000-000000078013';
  v_ntop constant uuid := '00000000-0000-4000-8000-000000078021';
  v_nmid constant uuid := '00000000-0000-4000-8000-000000078022';
  v_nleaf constant uuid := '00000000-0000-4000-8000-000000078023';
  v_ctop constant uuid := '00000000-0000-4000-8000-000000078031';
  v_cmid constant uuid := '00000000-0000-4000-8000-000000078032';
  v_cleaf constant uuid := '00000000-0000-4000-8000-000000078033';
  v_unrev constant uuid := '00000000-0000-4000-8000-000000078041';
  v_mixed constant uuid := '00000000-0000-4000-8000-000000078042';
  v_old constant uuid := '00000000-0000-4000-8000-000000078043';
  v_doc1 constant uuid := '00000000-0000-4000-8000-000000078051';
  v_doc2 constant uuid := '00000000-0000-4000-8000-000000078052';
  v_doc_hidden constant uuid := '00000000-0000-4000-8000-000000078053';
  v_br_leaf constant uuid := '00000000-0000-4000-8000-000000078061';
  v_br_cut constant uuid := '00000000-0000-4000-8000-000000078062';
  v_br_none constant uuid := '00000000-0000-4000-8000-000000078063';
  v_p_leaf constant uuid := '00000000-0000-4000-8000-000000078071';
  v_p_cut constant uuid := '00000000-0000-4000-8000-000000078072';
  v_p_none constant uuid := '00000000-0000-4000-8000-000000078073';
  v_s_mixed_env constant uuid := '00000000-0000-4000-8000-000000078081';
begin
  insert into auth.users (id, email, aud, role)
  values (v_admin, 'ratings-admin@test.invalid', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_src from public.sources where key = 'fixture';

  insert into public.rubrics (id, version, categories, grade_thresholds, evidence_rules, published_at)
  values (v_rub, 'v978', '{"environment": "test"}', '[[0, "F"]]', 'Test.', now());

  insert into public.companies (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  select id, slug, slug, 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'
  from (values
    (v_top, 'zqr-top'), (v_mid, 'zqr-mid'), (v_leaf, 'zqr-leaf'),
    (v_ntop, 'zqr-near-top'), (v_nmid, 'zqr-near-mid'), (v_nleaf, 'zqr-near-leaf'),
    (v_ctop, 'zqr-cut-top'), (v_cmid, 'zqr-cut-mid'), (v_cleaf, 'zqr-cut-leaf'),
    (v_unrev, 'zqr-unreviewed'), (v_mixed, 'zqr-mixed'), (v_old, 'zqr-old')
  ) as f(id, slug);
  update public.companies set review_status = 'pending', reviewed_at = null, decision_method = null where id = v_cmid;

  insert into public.company_ownership
    (parent_company_id, child_company_id, relation, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  select parent, child, 'subsidiary', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'
  from (values (v_top, v_mid), (v_mid, v_leaf), (v_ntop, v_nmid), (v_nmid, v_nleaf), (v_ctop, v_cmid), (v_cmid, v_cleaf))
    as e(parent, child);

  insert into public.documents (id, url, url_normalized, kind, title, publisher, published_at, source_id, fetched_at, method, method_version)
  values (v_doc1, 'https://example.org/r1', 'https://example.org/r1', 'report', 'Report one', 'Example Org', '2026-01-02', v_src, now(), 'manual', 'manual@test'),
         (v_doc2, 'https://example.org/r2', 'https://example.org/r2', 'news', 'News two', 'Example News', '2026-03-04', v_src, now(), 'manual', 'manual@test'),
         (v_doc_hidden, 'https://example.org/hidden', 'https://example.org/hidden', 'news', 'Hidden doc', 'Example', null, v_src, now(), 'manual', 'manual@test');

  -- Approved rows: one category and the overall per rated company. All carry a citation.
  insert into public.company_scores
    (company_id, rubric_id, category, rating, score, grade, rationale, confidence, model, review_status, reviewed_at, decision_method,
     source_id, fetched_at, method, method_version)
  select co, v_rub, cat, rat, sc, gr, 'Rationale ' || slug, 0.7, 'test/model', 'approved', rev, 'admin', v_src, rev, 'ai', 'test'
  from (values
    (v_top, 'zqr-top', 'environment', 'Good', null::smallint, null, now()),
    (v_top, 'zqr-top', 'labour', 'Poor', null, null, now()),
    (v_top, 'zqr-top', 'overall', null, 50::smallint, 'C', now()),
    (v_ntop, 'zqr-near-top', 'overall', null, 0::smallint, 'F', now()),
    (v_nmid, 'zqr-near-mid', 'overall', null, 100::smallint, 'A+', now()),
    (v_ctop, 'zqr-cut-top', 'overall', null, 50::smallint, 'C', now()),
    (v_old, 'zqr-old', 'overall', null, 50::smallint, 'C', now() - interval '25 months')
  ) as s(co, slug, cat, rat, sc, gr, rev);
  insert into public.score_citations (score_id, document_id, quote, stance, added_by_method)
  select s.id, v_doc1, 'Quoted line.', 'supports_good', 'ai'
  from public.company_scores s where s.rubric_id = v_rub;
  insert into public.score_citations (score_id, document_id, quote, stance, added_by_method)
  select s.id, v_doc2, null, 'supports_poor', 'ai'
  from public.company_scores s where s.rubric_id = v_rub and s.company_id = v_top and s.category = 'labour';

  -- Unreviewed: pending, rejected and legacy rows (each cites the hidden document), and a superseded one.
  insert into public.company_scores
    (company_id, rubric_id, category, rating, confidence, model, review_status, reviewed_at, decision_method,
     source_id, fetched_at, method, method_version)
  values (v_unrev, v_rub, 'environment', 'Good', 0.9, 'test/model', 'pending', null, null, v_src, now(), 'ai', 'test'),
         (v_unrev, v_rub, 'labour', 'Good', 0.9, 'test/model', 'rejected', now(), 'admin', v_src, now(), 'ai', 'test'),
         (v_mixed, v_rub, 'labour', 'Poor', 0.9, 'test/model', 'pending', null, null, v_src, now(), 'ai', 'test');
  -- A legacy row even when approved and complete (the view must still leave it out), and a pending one.
  insert into public.company_scores
    (company_id, rubric_id, category, rating, confidence, review_status, reviewed_at, decision_method,
     source_id, fetched_at, method, method_version)
  values (v_unrev, v_rub, 'animal_welfare', 'Good', 0.9, 'approved', now(), 'legacy', v_src, now(), 'legacy-import', 'legacy'),
         (v_unrev, null, 'overall', 'Good', null, 'pending', null, null, v_src, now(), 'legacy-import', 'legacy');
  insert into public.company_scores
    (id, company_id, rubric_id, category, rating, confidence, model, review_status, reviewed_at, decision_method,
     source_id, fetched_at, method, method_version)
  values (v_s_mixed_env, v_mixed, v_rub, 'environment', 'Mixed', 0.5, 'test/model', 'approved', now(), 'admin', v_src, now(), 'ai', 'test');
  insert into public.company_scores
    (company_id, rubric_id, category, rating, confidence, model, superseded_by_id, review_status, reviewed_at, decision_method,
     source_id, fetched_at, method, method_version)
  values (v_mixed, v_rub, 'environment', 'Good', 0.9, 'test/model', v_s_mixed_env, 'superseded', now(), 'admin', v_src, now(), 'ai', 'test'),
         (v_unrev, v_rub, 'politics_tax', 'Good', 0.9, 'test/model', v_s_mixed_env, 'superseded', now(), 'admin', v_src, now(), 'ai', 'test');
  insert into public.score_citations (score_id, document_id, quote, stance, added_by_method)
  select s.id, case when s.id = v_s_mixed_env then v_doc1 else v_doc_hidden end,
         case when s.id = v_s_mixed_env then 'Shown quote.' else 'Hidden quote.' end, 'context', 'ai'
  from public.company_scores s where s.company_id in (v_unrev, v_mixed);

  -- Products under leaf, under cut_leaf, and one whose brand has no owner.
  insert into public.brands (id, slug, name, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_br_leaf, 'zqr-brand-leaf', 'Zqr Leaf', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
         (v_br_cut, 'zqr-brand-cut', 'Zqr Cut', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
         (v_br_none, 'zqr-brand-none', 'Zqr None', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');
  insert into public.brand_ownership
    (brand_id, company_id, relation, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_br_leaf, v_leaf, 'owner', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
         (v_br_cut, v_cleaf, 'owner', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');
  insert into public.products
    (id, external_id, name, brand_id, status, review_status, reviewed_at, decision_method, source_id, fetched_at, method, method_version)
  values (v_p_leaf, 'zqr-p-leaf', 'Zqr Leaf Crackers', v_br_leaf, 'active', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
         (v_p_cut, 'zqr-p-cut', 'Zqr Cut Crackers', v_br_cut, 'active', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test'),
         (v_p_none, 'zqr-p-none', 'Zqr None Crackers', v_br_none, 'active', 'approved', now(), 'admin', v_src, now(), 'manual', 'manual@test');

  set constraints all immediate;
end;
$$;

-- The checks, run as anon and then as an admin (the same answers: the readers never widen).
create temp table ratings_as (who text, subject text, rating jsonb);
grant insert, select on ratings_as to anon, authenticated;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
insert into ratings_as
select 'anon', s, (select rating from public.get_company(s))
from unnest(array['zqr-top', 'zqr-mid', 'zqr-leaf', 'zqr-near-top', 'zqr-near-mid', 'zqr-near-leaf',
                  'zqr-cut-top', 'zqr-cut-leaf', 'zqr-unreviewed', 'zqr-mixed', 'zqr-old']) as s;
insert into ratings_as
select 'anon', 'product:' || x, (select rating from public.get_product(x::uuid))
from unnest(array['00000000-0000-4000-8000-000000078071', '00000000-0000-4000-8000-000000078072',
                  '00000000-0000-4000-8000-000000078073']) as x;
insert into results (check_name, ok, detail)
select 'anon sees no pending, rejected or superseded score rows directly',
       count(*) = 0, count(*) || ' rows'
from public.company_scores s
where s.company_id = '00000000-0000-4000-8000-000000078041'::uuid and s.review_status <> 'approved';
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000a781', 'role', 'authenticated')::text, true);
insert into ratings_as
select 'admin', s, (select rating from public.get_company(s))
from unnest(array['zqr-top', 'zqr-mid', 'zqr-leaf', 'zqr-near-top', 'zqr-near-mid', 'zqr-near-leaf',
                  'zqr-cut-top', 'zqr-cut-leaf', 'zqr-unreviewed', 'zqr-mixed', 'zqr-old']) as s;
insert into ratings_as
select 'admin', 'product:' || x, (select rating from public.get_product(x::uuid))
from unnest(array['00000000-0000-4000-8000-000000078071', '00000000-0000-4000-8000-000000078072',
                  '00000000-0000-4000-8000-000000078073']) as x;
reset role;

create temp view r as select subject, rating from ratings_as where who = 'anon';

insert into results (check_name, ok, detail)
select 'own score: top is rated as itself, not inherited',
       rating->'rated_as'->>'slug' = 'zqr-top' and (rating->>'inherited')::boolean = false,
       rating->'rated_as'->>'slug' || ' inherited=' || (rating->>'inherited')
from r where subject = 'zqr-top'
union all
select 'own score: overall score, grade, rubric version and dates',
       (rating->'overall'->>'score')::int = 50 and rating->'overall'->>'grade' = 'C'
         and rating->>'rubric_version' = 'v978' and rating->>'scored_at' is not null
         and rating->>'reviewed_at' is not null and (rating->>'stale')::boolean = false,
       (rating->'overall')::text || ' ' || coalesce(rating->>'rubric_version', 'null')
from r where subject = 'zqr-top'
union all
select 'own score: categories in rubric order, overall not among them',
       (select string_agg(c->>'category' || ':' || (c->>'rating'), ',' order by o) from jsonb_array_elements(rating->'categories') with ordinality as x(c, o))
         = 'environment:Good,labour:Poor',
       (select string_agg(c->>'category' || ':' || (c->>'rating'), ',' order by o) from jsonb_array_elements(rating->'categories') with ordinality as x(c, o))
from r where subject = 'zqr-top'
union all
select 'own score: each category has rationale, confidence and its citations',
       (select bool_and(c->>'rationale' = 'Rationale zqr-top' and (c->>'confidence')::numeric = 0.7) from jsonb_array_elements(rating->'categories') c)
         and (select jsonb_array_length(c->'citations') from jsonb_array_elements(rating->'categories') c where c->>'category' = 'labour') = 2
         and (select jsonb_array_length(c->'citations') from jsonb_array_elements(rating->'categories') c where c->>'category' = 'environment') = 1,
       (rating->'categories')::text
from r where subject = 'zqr-top'
union all
select 'a citation carries title, publisher, url, date, quote and stance',
       x->>'title' = 'Report one' and x->>'publisher' = 'Example Org' and x->>'url' = 'https://example.org/r1'
         and x->>'published_at' like '2026-01-02%' and x->>'quote' = 'Quoted line.' and x->>'stance' = 'supports_good',
       x::text
from r, jsonb_array_elements(r.rating->'categories') c, jsonb_array_elements(c->'citations') x
where subject = 'zqr-top' and c->>'category' = 'environment'
union all
select 'inherited from the parent: mid is rated as top',
       rating->'rated_as'->>'slug' = 'zqr-top' and (rating->>'inherited')::boolean,
       coalesce(rating->'rated_as'->>'slug', 'null')
from r where subject = 'zqr-mid'
union all
select 'inherited from the grandparent: leaf is rated as top, with the same block',
       rating->'rated_as'->>'slug' = 'zqr-top' and (rating->>'inherited')::boolean
         and rating->'overall' = (select rating->'overall' from r where subject = 'zqr-top'),
       coalesce(rating->'rated_as'->>'slug', 'null')
from r where subject = 'zqr-leaf'
union all
select 'the nearer score wins: near-leaf is rated as near-mid, not near-top',
       rating->'rated_as'->>'slug' = 'zqr-near-mid' and rating->'overall'->>'grade' = 'A+',
       coalesce(rating->'rated_as'->>'slug', 'null')
from r where subject = 'zqr-near-leaf'
union all
select 'a rated company keeps its own score under a rated parent',
       rating->'rated_as'->>'slug' = 'zqr-near-mid' and not (rating->>'inherited')::boolean,
       coalesce(rating->'rated_as'->>'slug', 'null')
from r where subject = 'zqr-near-mid'
union all
select 'a hidden company in the path ends the inheritance',
       rating is null, coalesce(rating::text, 'null')
from r where subject = 'zqr-cut-leaf'
union all
select 'the company above the hidden one keeps its own rating',
       rating->'rated_as'->>'slug' = 'zqr-cut-top', coalesce(rating->'rated_as'->>'slug', 'null')
from r where subject = 'zqr-cut-top'
union all
select 'pending, rejected, superseded and legacy rows are never a rating',
       rating is null, coalesce(rating::text, 'null')
from r where subject = 'zqr-unreviewed'
union all
select 'only the approved category shows: no pending labour, no superseded Good',
       jsonb_array_length(rating->'categories') = 1
         and rating->'categories'->0->>'category' = 'environment' and rating->'categories'->0->>'rating' = 'Mixed'
         and rating->'overall' = 'null'::jsonb,
       (rating->'categories')::text
from r where subject = 'zqr-mixed'
union all
select 'no unreviewed citation is returned',
       position('Hidden' in rating::text) = 0, coalesce(rating::text, 'null')
from r where subject = 'zqr-mixed'
union all
select 'stale after 24 months since review',
       (rating->>'stale')::boolean, coalesce(rating->>'stale', 'null')
from r where subject = 'zqr-old'
union all
select 'product: the owner''s inherited rating, marked as the top company''s',
       rating->'rated_as'->>'slug' = 'zqr-top' and (rating->>'inherited')::boolean and not (rating ? 'product_grade'),
       coalesce(rating->'rated_as'->>'slug', 'null')
from r where subject = 'product:00000000-0000-4000-8000-000000078071'
union all
select 'product: a hidden company in the owner path ends the inheritance',
       rating is null, coalesce(rating::text, 'null')
from r where subject = 'product:00000000-0000-4000-8000-000000078072'
union all
select 'product: no owner, no rating',
       rating is null, coalesce(rating::text, 'null')
from r where subject = 'product:00000000-0000-4000-8000-000000078073'
union all
select 'an admin calling the public readers gets exactly what anon gets',
       count(*) = 14 and bool_and(a.rating is not distinct from n.rating),
       count(*) || ' pairs, ' || count(*) filter (where a.rating is distinct from n.rating) || ' differ'
from ratings_as a join ratings_as n on n.subject = a.subject and n.who = 'anon'
where a.who = 'admin'
union all
select 'existing get_company fields keep their shape (parents of leaf)',
       (select parents from public.get_company('zqr-leaf')) = '[{"slug": "zqr-mid", "kind": "company", "name": "zqr-mid"}, {"slug": "zqr-top", "kind": "company", "name": "zqr-top"}]'::jsonb,
       (select parents::text from public.get_company('zqr-leaf'))
union all
select 'published_company_scores: approved only, no superseded, no legacy',
       (select count(*) from public.published_company_scores where company_id in
          ('00000000-0000-4000-8000-000000078041'::uuid, '00000000-0000-4000-8000-000000078042'::uuid)) = 1,
       (select count(*) from public.published_company_scores where company_id in
          ('00000000-0000-4000-8000-000000078041'::uuid, '00000000-0000-4000-8000-000000078042'::uuid))::text || ' rows';

select n, check_name, ok, detail from results order by n;

rollback;
