-- P5.18: the admin queue counts products per brand with index-only scans. After a pipeline run changed
-- some thousand rows, the visibility map was stale (12,000 heap fetches, 357 ms; 0 fetches and 160 ms after
-- a vacuum), and under load the call passed the 8 s statement timeout. The default 20% threshold fires
-- once in a long while on a 96k-row table; 2% (and 5% for brands) keeps the map fresh.
alter table public.products set (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.02,
  autovacuum_vacuum_insert_scale_factor = 0.02
);
alter table public.brands set (
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_scale_factor = 0.05,
  autovacuum_vacuum_insert_scale_factor = 0.05
);
