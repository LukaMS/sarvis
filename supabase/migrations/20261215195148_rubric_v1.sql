-- P7.6: rubric v1, approved by the owner on 2026-12-15 (D-175).
-- The full text is docs/catalog/RUBRIC.md at the approving commit (doc_url).
-- Data only: one row in public.rubrics. Idempotent on the version key.

insert into public.rubrics (version, categories, grade_thresholds, evidence_rules, doc_url, approved_by_owner_at, published_at)
values (
  'v1',
  jsonb_build_object(
    'environment', jsonb_build_object(
      'label', 'Environment',
      'definition', 'The company''s climate, pollution and land-use record in its operations and supply chain.',
      'signals', 'WBA Food and Agriculture Benchmark (G >= 50, M 20 to < 50, P < 20); SBTi (M: a validated or committed target, none removed; P: any target removed or expired); environmental findings (P; serious -> Poor). Context: GHGRP, NPRI, ECHO, company reports, CDP responses.'),
    'animal_welfare', jsonb_build_object(
      'label', 'Animal welfare',
      'definition', 'How the company''s supply chain treats farm animals: housing, breeding, slaughter, and the policies and reporting behind them.',
      'signals', 'BBFAW (G Tier 1-2, M Tier 3-4, P Tier 5-6; Tier 6 cited as not disclosed); Mercy For Animals Canada scorecard facts (G: a policy on every applicable commitment and cage-free >= 75% where eggs apply; P: no policy on any applicable commitment, or cage-free < 25% after its own deadline; else M); animal-welfare findings (P; serious -> Poor). Context: company policies and percentages, single-line certifications.'),
    'labour', jsonb_build_object(
      'label', 'Labour',
      'definition', 'Workers in the company''s operations and supply chain: pay, health and safety, freedom of association, forced and child labour.',
      'signals', 'WBA Social Benchmark and KnowTheChain (each G >= 50, M 20 to < 50, P < 20); labour findings (P; serious -> Poor). Context: Ontario OHS orders, S-211 and UK statements, BHRRC allegations.'),
    'human_rights', jsonb_build_object(
      'label', 'Human rights',
      'definition', 'The company''s human-rights due diligence and its effect on people beyond its own workers: communities, land and water, Indigenous peoples.',
      'signals', 'WBA Corporate Human Rights Benchmark (G >= 50, M 20 to < 50, P < 20); human-rights findings (P; serious -> Poor). Context: BHRRC allegations, certifications, the ILAB goods list, 10-K policy text, S-211 reports.'),
    'politics_tax', jsonb_build_object(
      'label', 'Politics and tax',
      'definition', 'Political influence, tax conduct and fair dealing: lobbying and political spending, the tax a company pays, and competition-law findings.',
      'signals', 'Three-year effective tax rate from audited filings, total tax / total pre-tax income (G >= 15%, M 10% to < 15%, P < 10%; none if pre-tax income <= 0); competition-law, tax and political-finance findings (P; serious -> Poor). Context: lobbying records, PACs, the GAO-09-157 haven count, investigations, one year''s tax rate.')
  ),
  '[[95, "A+"], [90, "A"], [85, "A-"], [80, "B+"], [75, "B"], [70, "B-"], [60, "C+"], [50, "C"], [40, "C-"], [30, "D+"], [20, "D"], [10, "D-"], [0, "F"]]'::jsonb,
  'Least evidence: a category is rated only with at least two documents, at least one independent with a G, M or P signal or a serious finding; otherwise "not enough evidence" (no rating, never a default Mixed). '
  || 'Independent: government, courts, regulators, benchmark bodies, news. Company claims are context and never move a rating; admissions against interest and audited figures count as independent. '
  || 'Evidence about a company it controlled when the fact happened counts for the scored company. '
  || 'Serious finding (10 years): a criminal conviction or guilty plea; a penalty, fine or settlement of 1 million dollars or more; or an admission of conduct a court penalised in the same matter. Lesser finding (5 years): a P signal. Allegations, lawsuits, investigations and absence from a file are context. '
  || 'Window: a benchmark or scorecard in its newest edition, published within 4 years; tax over the last three fiscal years. Each source gives one signal per category. '
  || 'Rule: a serious finding gives Poor; else with g, m, p independent sources by signal, Good if g >= 1, p = 0 and g >= m; Poor if p >= 1, g = 0 and p >= m; otherwise Mixed. '
  || 'Roll-up: Good 100, Mixed 50, Poor 0; overall = round(50 * (2 * Good + Mixed) / rated), half up, over rated categories only; at least 3 rated categories for an overall score and grade; grade from grade_thresholds. '
  || 'Confidence (code, not the model): 0.2 per independent source with a signal (max 3) + 0.2 * share agreeing with the rating + recency (0.2 within 24 months, 0.1 within 48); overall = mean of rated categories * rated / 5. '
  || 'Staleness: due when a category''s evidence changes, the rubric version changes, or the score is 12 months old; the published rating stays until a new one is approved; past 24 months it reads "Rated in <year>, being reviewed".',
  'https://github.com/LukaMS/sarvis/blob/a7f4ad233c356c1cd63866b1ca77e8544b6d8fa2/docs/catalog/RUBRIC.md',
  date '2026-12-15',
  now()
)
on conflict (version) do nothing;
