-- P7.33 Groundwork for evidence and articles (D-186): two admin-only tables and what a company merge
-- does to them.
--
--   company_evidence    which company and rubric category a document is evidence for, with the few
--                       short passages the scorer reads and a citation's quote is checked against.
--                       The full text stays in the raw file (D-014).
--   article_candidates  an article found for a company that nobody has tagged yet. A table of its own,
--                       so no read of document_entities (P7.13, P7.14) can return one.

-- company_evidence ------------------------------------------------------------

create table public.company_evidence (
  id bigint generated always as identity primary key,
  -- restrict, as score_citations: a purge of unlinked documents that forgets evidence fails instead of deleting it.
  document_id uuid not null references public.documents (id) on delete restrict,
  company_id uuid not null references public.companies (id) on delete cascade,
  category text not null
    check (category in ('environment', 'labour', 'animal_welfare', 'politics_tax', 'human_rights')),
  origin text not null check (origin in ('independent', 'company')),
  counted_as text not null check (char_length(counted_as) between 1 and 100),
  signal text check (signal in ('G', 'M', 'P', 'C')),
  passages text[] not null,
  matched_on text not null check (char_length(matched_on) between 1 and 300),
  -- +prov (code or a person links evidence, never a model)
  source_id uuid not null references public.sources (id) on delete restrict,
  source_url text check (source_url ~ '^https?://'),
  fetched_at timestamptz not null,
  method text not null check (method in ('import', 'api', 'manual', 'derived')),
  method_version text not null check (char_length(method_version) between 1 and 200),
  ingestion_run_id uuid references public.ingestion_runs (id) on delete set null,
  raw_object_id uuid references public.raw_objects (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_evidence_passages check (
    cardinality(passages) between 1 and 5
    and array_ndims(passages) = 1
    and array_position(passages, null) is null
    and array_position(passages, '') is null
    and char_length(array_to_string(passages, '')) <= 4000
  ),
  constraint company_evidence_key unique (document_id, company_id, category)
);

comment on table public.company_evidence is
  'A document as evidence for one company in one rubric category (P7.33, D-186). Admin only. A subsidiary''s evidence names the subsidiary.';
comment on column public.company_evidence.origin is
  'RUBRIC §1. company: anything the company wrote, filed about itself or paid for.';
comment on column public.company_evidence.counted_as is
  'The independent source this counts as, once per category (EvidenceDocument.source): one benchmark, one dataset, one regulator matter. Rows with the same value are one source.';
comment on column public.company_evidence.signal is
  'The signal code read from the rubric''s tables, for structured evidence (RUBRIC §6.3). Null for text the model classifies.';
comment on column public.company_evidence.passages is
  '1 to 5 passages copied word for word from the stored raw response, about 1,000 characters together, 4,000 at most. Never shown to users as a whole.';
comment on column public.company_evidence.matched_on is
  'The key that joined the source''s record to this company, with its value, e.g. "legal_name: Saputo Inc." or "cik: 0000077476".';

create index company_evidence_company_idx on public.company_evidence (company_id, category);
create index company_evidence_source_idx on public.company_evidence (source_id);
create index company_evidence_ingestion_run_idx on public.company_evidence (ingestion_run_id);
create index company_evidence_raw_object_idx on public.company_evidence (raw_object_id);

create trigger company_evidence_set_updated_at
before update on public.company_evidence
for each row execute function private.set_updated_at();

-- article_candidates ----------------------------------------------------------

create table public.article_candidates (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  outcome text check (outcome in ('linked', 'not_relevant')),
  decided_at timestamptz,
  relevance numeric(3, 2) check (relevance between 0 and 1),
  ai_call_id bigint references public.ai_calls (id) on delete set null,
  -- +prov (how the article was found, not how it was tagged)
  source_id uuid not null references public.sources (id) on delete restrict,
  source_url text check (source_url ~ '^https?://'),
  fetched_at timestamptz not null,
  method text not null check (method in ('import', 'api', 'manual', 'derived')),
  method_version text not null check (char_length(method_version) between 1 and 200),
  ingestion_run_id uuid references public.ingestion_runs (id) on delete set null,
  raw_object_id uuid references public.raw_objects (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint article_candidates_decided check (
    (outcome is null) = (decided_at is null)
    and (outcome is not null or (relevance is null and ai_call_id is null))
  ),
  constraint article_candidates_key unique (document_id, company_id)
);

comment on table public.article_candidates is
  'Articles found for a company, waiting for the tagging job (P7.33, D-186). Admin only; no user read touches it.';
comment on column public.article_candidates.outcome is
  'Null: not tagged yet. linked: the job wrote a document_entities row. not_relevant: under the relevance floor, no link. A decided row stays, so finding the article again does not pay for a second call.';

create index article_candidates_open_idx on public.article_candidates (id) where outcome is null;
create index article_candidates_company_idx on public.article_candidates (company_id);
create index article_candidates_ai_call_idx on public.article_candidates (ai_call_id);
create index article_candidates_source_idx on public.article_candidates (source_id);
create index article_candidates_ingestion_run_idx on public.article_candidates (ingestion_run_id);
create index article_candidates_raw_object_idx on public.article_candidates (raw_object_id);

create trigger article_candidates_set_updated_at
before update on public.article_candidates
for each row execute function private.set_updated_at();

-- A merged company's rows go to the survivor ------------------------------------
-- A trigger, not a step of one merge function: company merges are made by jobs and one-off scripts
-- (P7.15), and each would have to remember it. Where both companies hold the same key, the survivor's
-- row stays. Other tables (document_entities, scores, certifications ...) are the merge's own work.

create function private.move_merged_company_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.company_evidence e
   using public.company_evidence k
   where e.company_id = new.id
     and k.company_id = new.merged_into_id
     and k.document_id = e.document_id
     and k.category = e.category;
  update public.company_evidence set company_id = new.merged_into_id where company_id = new.id;

  delete from public.article_candidates a
   using public.article_candidates k
   where a.company_id = new.id
     and k.company_id = new.merged_into_id
     and k.document_id = a.document_id;
  update public.article_candidates set company_id = new.merged_into_id where company_id = new.id;
  return null;
end;
$$;

revoke execute on function private.move_merged_company_links() from public, anon, authenticated;

create trigger companies_move_merged_links
after update of merged_into_id on public.companies
for each row
when (new.merged_into_id is not null and new.merged_into_id is distinct from old.merged_into_id)
execute function private.move_merged_company_links();

-- Privileges and RLS: admin reads, the service role writes ------------------------

alter table public.company_evidence enable row level security;
alter table public.article_candidates enable row level security;

revoke all on table public.company_evidence, public.article_candidates from anon, authenticated;
grant select on table public.company_evidence, public.article_candidates to authenticated;
grant all on table public.company_evidence, public.article_candidates to service_role;

create policy company_evidence_select_admin on public.company_evidence for select to authenticated
  using ((select private.is_admin()));
create policy article_candidates_select_admin on public.article_candidates for select to authenticated
  using ((select private.is_admin()));
