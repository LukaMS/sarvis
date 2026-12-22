-- P7.33: `sources` rows for the evidence sources of Phase 7, for facts the AI module makes, and GDELT's
-- terms as re-read in P7.4 (D-186). Mirrors docs/catalog/SOURCES.md §1, §6 and §8: change a verdict or a
-- terms check there first, then in a new migration.
--   - One row per automated source on P7.3's list (§8.8), in its build order. Each key is the source's
--     `run <key>`. The manual ones (BBFAW, MFA, KnowTheChain, the Registry of Lobbyists) need none.
--   - S44 (US DOL) has no row: its licence was never readable, so there is no terms URL to record.
--   - S58 and S59 are SEC EDGAR (S20) under its terms, last read 2026-10-26, with keys of their own
--     because a run is filed under its source.
--   - rate_limit_per_sec is the ceiling per host. A host's Crawl-delay slows it further (open.canada.ca 20 s,
--     data.ontario.ca 10 s). LDA allows 15 anonymous requests a minute.
--   - `sarvis-ai` is the source_id of a score or an article link with method = ai. `openrouter` only owns
--     the stored responses.
-- Re-runnable: upserts on key, and only touches a row when a mirrored column differs.

insert into public.sources as s (
  key, sources_md_id, name, homepage_url, licence, licence_url, attribution_text, access_method,
  terms_url, terms_checked_at, verdict, url_template, rate_limit_per_sec, enabled
)
values
  ('wba', 'S35', 'World Benchmarking Alliance: Food and Agriculture, Social and Corporate Human Rights benchmarks',
   'https://www.worldbenchmarkingalliance.org/',
   'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/',
   'Benchmark scores from the World Benchmarking Alliance (worldbenchmarkingalliance.org), licensed under CC BY 4.0.',
   'scrape', 'https://www.worldbenchmarkingalliance.org/disclaimer', date '2026-12-15', 'use', null, 1, true),
  ('sec-xbrl', 'S59', 'SEC XBRL company facts: tax rates (extends S20)',
   'https://www.sec.gov/edgar',
   'Public filings (free access)', 'https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data',
   'Tax figures from U.S. Securities and Exchange Commission filings (EDGAR XBRL data).',
   'api', 'https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data', date '2026-10-26', 'use', null, 1, true),
  ('sec-10k', 'S58', 'SEC 10-K text: legal proceedings (extends S20)',
   'https://www.sec.gov/edgar',
   'Public filings (free access)', 'https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data',
   'Annual reports filed with the U.S. Securities and Exchange Commission (EDGAR).',
   'api', 'https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data', date '2026-10-26', 'use', null, 1, true),
  ('ghgrp', 'S32', 'Greenhouse Gas Reporting Program (Environment and Climate Change Canada)',
   'https://open.canada.ca/data/en/dataset/a8ba14b7-7f23-462a-bdbb-83b0ef629823',
   'Open Government Licence – Canada', 'https://open.canada.ca/en/open-government-licence-canada',
   'Contains information licensed under the Open Government Licence – Canada.',
   'bulk_dump', 'https://open.canada.ca/data/en/dataset/a8ba14b7-7f23-462a-bdbb-83b0ef629823', date '2026-12-15', 'use', null, 1, true),
  ('npri', 'S31', 'National Pollutant Release Inventory (Environment and Climate Change Canada)',
   'https://open.canada.ca/data/en/dataset/348504f1-43a6-4e0c-aee5-fc470b1dc888',
   'Open Government Licence – Canada', 'https://open.canada.ca/en/open-government-licence-canada',
   'Contains information licensed under the Open Government Licence – Canada.',
   'bulk_dump', 'https://open.canada.ca/data/en/dataset/348504f1-43a6-4e0c-aee5-fc470b1dc888', date '2026-12-15', 'use', null, 1, true),
  ('s211-reports', 'S42', 'Supply Chains Act (S-211) reports (Public Safety Canada)',
   'https://open.canada.ca/data/en/dataset/c97954e2-0146-4cdd-afc5-f91250e126fd',
   'Open Government Licence – Canada', 'https://open.canada.ca/en/open-government-licence-canada',
   'Contains information licensed under the Open Government Licence – Canada.',
   'bulk_dump', 'https://open.canada.ca/data/en/dataset/c97954e2-0146-4cdd-afc5-f91250e126fd', date '2026-12-15', 'use', null, 1, true),
  ('us-lda', 'S57', 'US Senate lobbying disclosures (LDA.gov)',
   'https://lda.gov/',
   'LDA.gov API terms (no end-use controls)', 'https://lda.gov/api/tos/',
   'Lobbying filings from the US Senate Office of Public Records (LDA.gov).',
   'api', 'https://lda.gov/api/tos/', date '2026-12-15', 'use', null, 0.25, true),
  ('competition-bureau', 'S54', 'Competition Bureau Canada: news releases and consent agreements',
   'https://www.canada.ca/en/competition-bureau.html',
   'Canada.ca terms: non-commercial reproduction (headline, date, link and our own summary only, D-173)', 'https://www.canada.ca/en/transparency/terms.html',
   'Source: Competition Bureau Canada (canada.ca).',
   'api', 'https://www.canada.ca/en/transparency/terms.html', date '2026-12-15', 'use', null, 1, true),
  ('ontario-ohs', 'S43', 'Ontario occupational health and safety field visits and orders (Ministry of Labour)',
   'https://data.ontario.ca/',
   'Open Government Licence – Ontario', 'https://www.ontario.ca/page/open-government-licence-ontario',
   'Contains information licensed under the Open Government Licence – Ontario.',
   'bulk_dump', 'https://files.ontario.ca/mol-ohs-dataset-terms-of-use-notes-caveats-en-2019-08-14.pdf', date '2026-12-15', 'use', null, 1, true),
  ('uk-modern-slavery', 'S48', 'UK Modern Slavery Statement Registry',
   'https://modern-slavery-statement-registry.service.gov.uk',
   'Open Government Licence v3.0', 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
   'Contains public sector information licensed under the Open Government Licence v3.0.',
   'bulk_dump', 'https://modern-slavery-statement-registry.service.gov.uk', date '2026-12-15', 'use', null, 1, true),
  ('cfia-recalls', 'S37', 'CFIA and Health Canada recalls',
   'https://open.canada.ca/data/en/dataset/d38de914-c94c-429b-8ab1-8776c31643e3',
   'Open Government Licence – Canada', 'https://open.canada.ca/en/open-government-licence-canada',
   'Contains information licensed under the Open Government Licence – Canada.',
   'bulk_dump', 'https://open.canada.ca/data/en/dataset/d38de914-c94c-429b-8ab1-8776c31643e3', date '2026-12-15', 'use', null, 1, true),
  ('openfda-recalls', 'S38', 'openFDA food enforcement reports',
   'https://open.fda.gov/',
   'CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/',
   'US food recall data from openFDA (open.fda.gov).',
   'api', 'https://open.fda.gov/terms/', date '2026-12-15', 'use', null, 1, true),
  ('sbti', 'S33', 'Science Based Targets initiative: target dashboard',
   'https://sciencebasedtargets.org/',
   'SBTi website terms: non-commercial use with credit (D-173)', 'https://sciencebasedtargets.org/about-us/website-terms-of-use',
   'Climate targets: Science Based Targets initiative (sciencebasedtargets.org).',
   'bulk_dump', 'https://sciencebasedtargets.org/about-us/website-terms-of-use', date '2026-12-15', 'use', null, 1, true),

  -- Articles: the rate and the credit P7.4 recorded (S23) --------------------
  ('gdelt', 'S23', 'GDELT DOC 2.0 API', 'https://www.gdeltproject.org/',
   'GDELT open use (citation and link required)', 'https://www.gdeltproject.org/about.html',
   'News links: GDELT Project (https://www.gdeltproject.org/).',
   'api', 'https://www.gdeltproject.org/about.html', date '2026-12-15', 'use', null, 0.2, true),

  -- Internal ------------------------------------------------------------------
  ('sarvis-ai', null, 'Sarvis AI module (scores and tags a model made from stored evidence)', null, null, null, null,
   'internal', null, null, 'use', null, 1, true)
on conflict (key) do update set
  sources_md_id = excluded.sources_md_id,
  name = excluded.name,
  homepage_url = excluded.homepage_url,
  licence = excluded.licence,
  licence_url = excluded.licence_url,
  attribution_text = excluded.attribution_text,
  access_method = excluded.access_method,
  terms_url = excluded.terms_url,
  terms_checked_at = excluded.terms_checked_at,
  verdict = excluded.verdict,
  url_template = excluded.url_template,
  rate_limit_per_sec = excluded.rate_limit_per_sec,
  enabled = excluded.enabled
where (
  s.sources_md_id, s.name, s.homepage_url, s.licence, s.licence_url, s.attribution_text, s.access_method,
  s.terms_url, s.terms_checked_at, s.verdict, s.url_template, s.rate_limit_per_sec, s.enabled
) is distinct from (
  excluded.sources_md_id, excluded.name, excluded.homepage_url, excluded.licence, excluded.licence_url,
  excluded.attribution_text, excluded.access_method, excluded.terms_url, excluded.terms_checked_at, excluded.verdict,
  excluded.url_template, excluded.rate_limit_per_sec, excluded.enabled
);
