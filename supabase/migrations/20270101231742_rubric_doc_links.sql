-- P7.36: the rubric links point at the commits' new ids.
-- The history was rewritten on 2026-12-30, so the ids stored by rubric_v1 and rubric_v2_evidence_finding
-- lead to commits that GitHub may drop. Same commits, same text, new ids. Idempotent: it changes a row
-- only while the row still holds the old link.

update public.rubrics
set doc_url = 'https://github.com/LukaMS/sarvis/blob/fdb4eb637b9a13b5a2b8ccfe85da9a61c5df11ff/docs/catalog/RUBRIC.md'
where version = 'v1'
  and doc_url = 'https://github.com/LukaMS/sarvis/blob/a7f4ad233c356c1cd63866b1ca77e8544b6d8fa2/docs/catalog/RUBRIC.md';

update public.rubrics
set doc_url = 'https://github.com/LukaMS/sarvis/blob/9d76679097f558c314721c6769878fbc04fe6a70/docs/catalog/RUBRIC.md'
where version = 'v2'
  and doc_url = 'https://github.com/LukaMS/sarvis/blob/4059e1f99bae55b9b1dbd7efedb2db0d5e44ab4b/docs/catalog/RUBRIC.md';
