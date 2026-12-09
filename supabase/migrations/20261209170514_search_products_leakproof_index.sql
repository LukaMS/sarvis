-- P4B.1: tried the leakproof word-similarity operator <% to get the trigram index under RLS; it did not
-- help (no trigram operator is leakproof, so the index can't be used as anon). Replaced at once by
-- 20261209170536_search_products_definer.sql; nothing to replay.
select 1;
