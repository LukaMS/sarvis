-- P5B.3: the service role's privileges, written down instead of inherited.
--
-- The dev project was created when Supabase's default privileges gave anon, authenticated and
-- service_role ALL on every new table, sequence and function in public. A project created now
-- (and the CLI's local stack, which CI replays these files on) gives them almost nothing by
-- default, so on a fresh database the pipeline (service role) could not read or write a single
-- catalog table. This grants what dev already has, for the existing objects and for future ones.
-- On dev it changes nothing.
--
-- anon and authenticated are left alone: every table they may read has an explicit grant in its
-- own migration, and narrowing what they still get from the old defaults is P5B.6.

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges for role postgres in schema public grant all on tables to service_role;
alter default privileges for role postgres in schema public grant all on sequences to service_role;
alter default privileges for role postgres in schema public grant execute on functions to service_role;
