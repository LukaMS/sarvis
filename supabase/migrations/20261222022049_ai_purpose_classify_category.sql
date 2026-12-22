-- P7.33: `classify_category` is an AI call purpose (the AI categoriser, P7.27; D-186).
-- The same list is `AiPurpose` in supabase/functions/_shared/ai/types.ts.

alter table public.ai_calls drop constraint ai_calls_purpose_check;
alter table public.ai_calls add constraint ai_calls_purpose_check check (purpose in (
  'score_company', 'tag_document', 'classify_category', 'parse_receipt', 'research_brand_owner', 'research_company'
));
