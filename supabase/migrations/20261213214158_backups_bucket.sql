-- P6.4: the private bucket for the weekly backup (`npm run pipeline -- export backup`, D-154). It
-- holds admin decisions, the audit log and profiles, so it is private, and there are no
-- storage.objects policies for it: no client (anon or signed in) can list, read, upload or delete a
-- file. Only the pipeline's service role reads and writes. Layout: `<UTC date>/<table>.ndjson.gz`
-- and `manifest.json`, the latest 8 folders.

-- 50 MB is the free-tier per-file cap; a whole backup was ≈ 3 MB when this was written (BUDGET §5).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('backups', 'backups', false, 52428800, array['application/gzip', 'application/json'])
on conflict (id) do nothing;
