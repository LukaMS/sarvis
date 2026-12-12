-- P5.16 (D-125): drop the admin write policies that P5.2 left dead.
--
-- P5.2 revoked INSERT/UPDATE/DELETE/TRUNCATE on 32 catalog tables from `anon` and `authenticated`,
-- so these policies can no longer let anything through (privileges are checked before RLS). Admin
-- writes go through the audited `admin_*` RPCs (security definer) or the service role, neither of
-- which uses these policies. Dropping them leaves each table with select policies only.

-- 27 tables with one admin policy per command.
do $$
declare
  t text;
  c text;
begin
  foreach t in array array[
    'companies', 'brands', 'products', 'brand_ownership', 'company_ownership', 'banners',
    'categories', 'category_mappings', 'labels', 'product_identifiers', 'stores', 'store_listings',
    'price_observations', 'price_points_weekly', 'price_points_monthly', 'reference_prices',
    'documents', 'document_entities', 'company_scores', 'score_citations', 'certifications',
    'external_ratings', 'company_events', 'rubrics', 'product_features', 'transparency_steps',
    'stories'
  ] loop
    foreach c in array array['insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on public.%I', t || '_' || c || '_admin', t);
    end loop;
  end loop;
end
$$;

-- 5 admin-only tables whose single `for all` policy becomes select-only.
drop policy if exists edge_sources_admin on public.edge_sources;
create policy edge_sources_select_admin on public.edge_sources for select to authenticated
  using ((select private.is_admin()));

drop policy if exists company_sources_admin on public.company_sources;
create policy company_sources_select_admin on public.company_sources for select to authenticated
  using ((select private.is_admin()));

drop policy if exists product_sources_admin on public.product_sources;
create policy product_sources_select_admin on public.product_sources for select to authenticated
  using ((select private.is_admin()));

drop policy if exists match_candidates_admin on public.match_candidates;
create policy match_candidates_select_admin on public.match_candidates for select to authenticated
  using ((select private.is_admin()));

drop policy if exists review_queue_admin on public.review_queue;
create policy review_queue_select_admin on public.review_queue for select to authenticated
  using ((select private.is_admin()));
