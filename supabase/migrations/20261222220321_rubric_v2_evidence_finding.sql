-- P7.42 (D-201): rubric v2, approved by the owner on 2026-12-22, and the class of a finding a person read.

-- company_evidence.finding -------------------------------------------------------
-- A regulator's release is read and classed by hand (competition-bureau/matters.ts). Until now the class
-- stayed in the code and a model decided it again.

alter table public.company_evidence
  add column finding text check (finding in ('lesser', 'serious')),
  add constraint company_evidence_finding_alone check (finding is null or signal is null);

comment on column public.company_evidence.finding is
  'What a person who read the document found it to be (RUBRIC §1). The scorer keeps it, and its signal is P. Never beside a signal.';

-- rubrics: v2 ----------------------------------------------------------------------
-- v1's row with what changed. The full text is docs/catalog/RUBRIC.md at doc_url's commit. Idempotent.

insert into public.rubrics (version, categories, grade_thresholds, evidence_rules, doc_url, approved_by_owner_at, published_at)
select
  'v2',
  jsonb_set(categories, '{animal_welfare,signals}', to_jsonb(
    (categories #>> '{animal_welfare,signals}')
    || ' A partial policy (some components or brands only) is not enough for G and is not "no policy".')),
  grade_thresholds,
  evidence_rules
  || ' v2: where a source has several records, the rated company''s own comes before one about a company it controls, then the newest, then the lower signal. '
  || 'When a court''s or regulator''s finding counts in a category, what the company''s own filings say against it adds no second source. '
  || 'A finding Sarvis has read by hand keeps its class. Sarvis''s own wording is cited with its label. '
  || 'A subsidiary rated in its group''s place is rated without the group''s evidence.',
  'https://github.com/LukaMS/sarvis/blob/4059e1f99bae55b9b1dbd7efedb2db0d5e44ab4b/docs/catalog/RUBRIC.md',
  date '2026-12-22',
  now()
from public.rubrics
where version = 'v1'
on conflict (version) do nothing;
