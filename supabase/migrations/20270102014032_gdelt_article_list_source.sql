-- P7.60 (D-208): the `sources` row of GDELT's Article List files (SOURCES S61), for `run gdelt-gal`. A key of
-- its own, because its host takes one file a second where GDELT's search (S23) asks for five seconds, and a
-- link says which of the two found it. Terms and credit are S23's: one licence for all of GDELT's datasets.

insert into public.sources (
  key, sources_md_id, name, homepage_url, licence, licence_url, attribution_text, access_method,
  terms_url, terms_checked_at, verdict, url_template, rate_limit_per_sec, enabled
)
values
  ('gdelt-gal', 'S61', 'GDELT Article List, files', 'https://www.gdeltproject.org/',
   'GDELT open use (citation and link required)', 'https://www.gdeltproject.org/about.html',
   'News links: GDELT Project (https://www.gdeltproject.org/).',
   'bulk_dump', 'https://www.gdeltproject.org/about.html', date '2027-01-01', 'use', null, 1, true)
on conflict (key) do nothing;
