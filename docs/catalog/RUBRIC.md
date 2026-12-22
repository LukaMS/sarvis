# Sarvis rating rubric, v2

**Status:** v2 approved by the owner on 2026-12-22 (P7.42, D-201); v1 on 2026-12-15 (P7.6, D-175). Each version's `rubrics` row links to this file at its own commit.
**Version:** `v2`. What changed from v1 is in §9. Any change to a rule, a threshold or a source's signal table makes a new version (§9).

A Sarvis rating is **Sarvis's opinion of a company, based on the sources it lists**. The company is a top corporate parent, or a company nearer to the products that has its own score; subsidiaries, brands and products carry it as "Rated as part of <company>" (D-170). The evidence comes from P7.3's sources (`SOURCES.md` §8), is fetched and stored by our code, and is cited by quote.

The rubric is written so that two readers, or two runs, reach the same rating from the same evidence: each piece of evidence gives a **signal** from a table, and a fixed rule turns signals into a rating. The model reads and quotes; where evidence is structured (a benchmark score, a tier, a target status, a tax rate), code applies the tables, not the model (§6.3).

## 1. Terms

- **Document:** one stored page, file or record we can cite: a benchmark's company page, a regulator's release, a dataset row, a filing, a company report.
- **Source:** where a document comes from, counted once per category: one benchmark (its newest edition), one dataset, one regulator matter, one company. Two documents about the same court case are one source. When a court's or regulator's finding counts in a category, what the company's own filings say against it is not a second source there: it may be the same matter.
- **Independent:** a government record, a court, a regulator, a benchmark body or the news. Not independent: anything the company wrote, filed about itself, or paid to have written (sustainability report, S-211 report, UK modern-slavery statement, CDP response, certification page, press release, a 10-K's narrative).
- **Company claim:** what a company says in its own favour. It is cited as context ("<Company> states that …") and **never moves a rating**.
- **Admission against interest:** what a company says or files against itself: a fine or conviction it discloses, a target it reports missing or dropping, a recall it issues, conduct it admits. It counts as **independent**.
- **Audited figures:** the financial statements in a statutory filing (a 10-K's income-tax note, for example) count as independent for the figure itself. The filing's narrative is still a claim.
- **Whose evidence:** facts about the scored company and about any company it controlled **when the fact happened** (our ownership edges). A former unit's conduct stays with the owner of the time. A parent's facts don't count for a subsidiary that has its own score, also when the subsidiary is rated in its group's place.
- **Signal:** what one source says for one category: **G** (points to Good), **M** (middling), **P** (points to Poor) or **C** (context: cited, never counted). A source with several records gives one signal: the rated company's own record comes before one about a company it controls, then the newest record or edition, then the lower signal (P before M before G).
- **Finding:** a decision against the company or a controlled unit by a court or regulator, or the company's admission of the same conduct.
  - **Serious finding:** a criminal conviction or guilty plea; a penalty, fine or settlement of **1 million dollars (US or Canadian) or more**; or the company's public admission of conduct that a court has penalised in the same matter (an immunity applicant in a cartel). Counts for **10 years** from its date.
  - **Lesser finding:** a regulatory conviction, penalty or settlement under 1 million; an order, consent agreement or undertaking a regulator imposed or registered. A **P** signal for **5 years** from its date.
  - **Not findings (C, never a signal):** allegations, lawsuits not yet decided, investigations, search warrants, "did not respond", a settlement with no admission under 1 million, a recall (food safety isn't a category), and absence from a regulator's file.
- **Window:** a benchmark or scorecard counts only in its newest edition, and only if it was published in the last **4 years**. Findings as above. Tax: the last three fiscal years reported.

## 2. The rule for every category

**Least evidence.** A category is rated only when it has **at least two documents**, and **at least one of them is independent and gives a G, M or P signal** (or is a serious finding). Under that, the category is **"not enough evidence"**: no rating, never a default `Mixed`, never a positive. Absence from a file is never evidence.

**The rating.** Count the independent sources in the category by signal: `g` (G), `m` (M), `p` (P, lesser findings included).

1. A **serious finding** in the window: **Poor**, whatever else there is.
2. `g ≥ 1`, `p = 0` and `g ≥ m`: **Good**.
3. `p ≥ 1`, `g = 0` and `p ≥ m`: **Poor**.
4. Anything else that meets the least evidence: **Mixed** (G and P both present, middling evidence only, or more M than G or P).

Company claims and C documents count toward the two documents but never toward `g`, `m` or `p`.

## 3. The five categories

Signal tables give the source (SOURCES ID), the thresholds, and what is context only. A benchmark score is on its own 0 to 100 scale; scores from different benchmarks are never averaged or compared (SOURCES §8.6: Nestlé is 79.0 on CHRB and 26 on KnowTheChain).

**Benchmark bands (WBA, CHRB, KnowTheChain):** **G** at 50 or more, **M** from 20 to under 50, **P** under 20.

### 3.1 Environment (`environment`)

The company's climate, pollution and land-use record in its operations and supply chain.

| Source | G | M | P |
|---|---|---|---|
| WBA Food and Agriculture Benchmark (S35) | ≥ 50 | 20 to < 50 | < 20 |
| SBTi target dashboard (S33) | (none: a target is a commitment, not performance) | a validated or committed target, none removed or expired | any target "Commitment Removed" or expired |
| Environmental findings (court, Environment and Climate Change Canada, EPA, a provincial ministry) | | | lesser finding; serious finding → Poor |

**Context only:** GHGRP and NPRI facility records (S32, S31: facts with no direction in v1, and most food and retail sites are under GHGRP's 10 kt line), EPA ECHO facility lists, the company's sustainability report and CDP response, Wikipedia.

**Worked Good: Nestlé S.A.** WBA Food and Agriculture Benchmark 2026, 53.2 (4th of 350): **G**. SBTi dashboard (weekly XLSX, 2026-12-15): near-term target validated, net-zero 2050 validated, nothing removed: **M**. `g = 1, m = 1, p = 0` → **Good**. Confidence 0.70 (§5).

**Worked Poor: Walmart Inc.** WBA Food and Agriculture Benchmark 2026, 17.8: **P**. SBTi dashboard: near-term 1.5 °C target for FY2031, but the net-zero commitment is "Commitment Removed": **P**. `p = 2` → **Poor**. Confidence 0.80. (Empire is Poor the same way: WBA 16.0 for Sobeys, and SBTi lists its long-term commitment as removed.)

### 3.2 Animal welfare (`animal_welfare`)

How the company's supply chain treats farm animals: housing, breeding, slaughter, and the policies and reporting behind them.

| Source | G | M | P |
|---|---|---|---|
| BBFAW, the Business Benchmark on Farm Animal Welfare (S39, cited by hand, D-173) | Tier 1 or 2 | Tier 3 or 4 | Tier 5 or 6 (Tier 6 is cited as "not disclosed (BBFAW Tier 6)", never as "poor") |
| Mercy For Animals Canada Animal Welfare Scorecard (S40, cite the facts, not the ranking) | a full policy on every commitment that applies to the company (cage-free eggs; the Better Chicken Commitment), and cage-free at 75% or more where eggs apply | any other combination, such as a partial policy (some components or brands only) | no policy, not even a partial one, on any commitment that applies, or cage-free under 25% after the company's own deadline |
| Animal-welfare findings (CFIA humane-transport and slaughter penalties, court convictions) | | | lesser finding; serious finding → Poor |

**Context only:** the company's own welfare policy and its reported percentages (they are claims, though the scorecard's record of them is not), certifications on single product lines, advocacy campaigns.

**Worked Good: Marks & Spencer PLC** (not on our scoring list). BBFAW 2025, Tier 2 ("Integral to business strategy"): **G**. M&S's own animal-welfare policy page is the second document (a claim). `g = 1` → **Good**. Confidence 0.60. BBFAW 2025 has no Tier 1 company, and its four Tier 2 companies (Greggs, Marks & Spencer, Premier Foods, Waitrose) are all British. **No company on the first 40 reaches Good here**: the best are Maple Leaf, Lactalis and Hershey at Tier 4 (**M**, so Mixed). Maple Leaf appears in the MFA scorecard only as a "producer snapshot" (it reports "4% BCC compliance" and "99.9% processed using controlled-atmosphere stunning"), not as a scored company, so the snapshot is context.

**Worked Poor: Empire Company (Sobeys).** BBFAW 2025, Tier 6: **P** (cited as "not disclosed"). MFA Canada Scorecard 2026 (published 2026-06-24), Appendix 1: cage-free deadline "2025 (partial, not time-bound)", progress "17.5%", Better Chicken Commitment "No policy": **P**. `p = 2` → **Poor**. Confidence 0.80. (Walmart, Metro and Loblaw are Poor the same way.)

### 3.3 Labour (`labour`)

Workers in the company's operations and supply chain: pay, health and safety, freedom of association, and forced and child labour.

| Source | G | M | P |
|---|---|---|---|
| WBA Social Benchmark (S35) | ≥ 50 | 20 to < 50 | < 20 |
| KnowTheChain Food and Beverage (S46, cited by hand) | ≥ 50 | 20 to < 50 | < 20 |
| Labour findings (labour boards, OHS or employment-standards convictions, wage-and-hour judgments or settlements, US DOL, ESDC) | | | lesser finding; serious finding → Poor |

**Context only:** Ontario OHS field visits and orders (S43: counts follow store numbers, and an order isn't a conviction), S-211 reports and UK statements (claims, S42, S48), BHRRC allegations (S47), union campaigns.

**Worked Good: Nestlé S.A.** WBA Social Benchmark, 73.2: **G**. KnowTheChain 2026 Food and Beverage, 26: **M**. `g = 1, m = 1` → **Good**. Nestlé Canada's S-211 reports (2024, 2025) are cited as its claim. (Mondelez is Good the same way: 51.4 and 30.)

**Worked Poor: Saputo Inc.** WBA Social Benchmark, 7.4: **P**. KnowTheChain 2026, 3: **P**. `p = 2` → **Poor**. Confidence 0.80. Saputo's S-211 report is cited as its claim.

### 3.4 Human rights (`human_rights`)

The company's human-rights due diligence, and its effect on people beyond its own workers: communities, land and water, Indigenous peoples.

| Source | G | M | P |
|---|---|---|---|
| WBA Corporate Human Rights Benchmark, CHRB (S35) | ≥ 50 | 20 to < 50 | < 20 |
| Human-rights findings (a court or regulator: a forced-labour import ban such as a US Withhold Release Order on the company's goods, a court judgment on community harm) | | | lesser finding; serious finding → Poor |

**Context only:** BHRRC allegations and "did not respond" (S47), certifications (one product line), the ILAB list of goods (commodities, not companies), policy language in a 10-K, S-211 reports.

WBA Social and KnowTheChain sit in **labour** only, so the same benchmark never counts in two categories.

**Worked Good: Mondelez International.** CHRB, 54.6: **G**. Mondelez Canada's S-211 report is the second document (a claim). `g = 1` → **Good**. Confidence 0.60 (one source).

**Worked Poor: The Coca-Cola Company.** CHRB, 17.2 of 100 (104th of 105 on WBA's CHRB ranking; the page doesn't print the year, and the site presents it as the 2026 edition): **P**. Coca-Cola's own human-rights policy page is the second document (a claim). `p = 1` → **Poor**. Confidence 0.60.

### 3.5 Politics and tax (`politics_tax`)

Political influence, tax conduct, and fair dealing: lobbying and political spending, the tax a company pays, and competition-law findings such as price-fixing.

| Source | G | M | P |
|---|---|---|---|
| Effective tax rate from audited filings (SEC XBRL, S59): the three latest fiscal years, total income-tax expense ÷ total pre-tax income. No signal if total pre-tax income is zero or less | ≥ 15% (the OECD global minimum) | 10% to < 15% | < 10% |
| Competition-law findings (Competition Bureau S54, courts, the Competition Tribunal) | | | lesser finding (a consent agreement or order); serious finding → Poor |
| Tax findings (a court decision or a reassessment the company lost or settled) and political-finance findings (an illegal contribution, a lobbying-act violation) | | | lesser finding; serious finding → Poor |

**Context only:** lobbying registrations and filings (S51, S57: routine for any large company), PACs, the Exhibit 21 count of subsidiaries in listed jurisdictions (§10, D-173: never a negative on its own), investigations and search warrants (the bread investigation of Sobeys, Metro, Walmart and Giant Tiger: no outcome, so no signal), one year's tax rate.

Companies that don't file with the SEC have no automated tax data (SOURCES §8.7), so their category usually rests on findings alone. See §11, question 3.

**Worked Good: Walmart Inc.** 10-K income-tax figures, fiscal years ending January 2024, 2025 and 2026: tax-expense rates of 25.5%, 23.4% and 24.4% on pre-tax income of 21.8, 26.3 and 29.5 billion dollars, so 24.4% over the three years: **G**. US LDA filings (53 in 2025) are context. `g = 1` → **Good**. Confidence 0.60.

**Worked Poor: George Weston Limited** (and Loblaw, whose own conduct it is). George Weston and Loblaw, press release, 2017-12-19 (https://loblaw.ca/en/george-weston-and-loblaw-take-action-to-address-industry-wide-anti-competitive-activity): "The participants included Loblaw and the Weston Bakeries division of George Weston", an arrangement over "late 2001 to March 2015"; "As a result of their admission that they participated in the arrangement … the Companies will not face criminal charges or penalties." Competition Bureau, 2023-06-21: Canada Bread was fined $50 million by the Ontario Superior Court after pleading guilty "to four counts of price-fixing", and "Weston, Loblaw and GWL received immunity from prosecution." An admission of conduct a court has penalised in the same matter is a **serious finding** (§1) → **Poor**. Both documents are about one matter, so one source: confidence 0.2 + 0.2 + 0.1 (newest 2023-06) = **0.50**.

**Canada Bread belonged to Maple Leaf Foods,** not George Weston: the Bureau says "At the time of the price-fixing, Canada Bread was under the ownership of Maple Leaf Foods." Its guilty plea is a serious finding for **Maple Leaf Foods** (§1, "whose evidence"), so Maple Leaf is Poor here too once a second document is found. SOURCES §8.6 called Canada Bread "Weston's former unit"; that is corrected.

## 4. The roll-up: overall score and grade

- Category values: **Good 100, Mixed 50, Poor 0.** A "not enough evidence" category is left out; it never counts as Mixed or zero.
- **Overall score** = the mean of the rated categories, rounded half up to a whole number: `round(50 × (2 × Good + Mixed) ÷ rated)`.
- An overall score needs **at least three rated categories**. With fewer, the company shows its category ratings and no score or grade.
- **Grade:** the legacy `scoreToGrade` thresholds (D-004): ≥ 95 A+, ≥ 90 A, ≥ 85 A-, ≥ 80 B+, ≥ 75 B, ≥ 70 B-, ≥ 60 C+, ≥ 50 C, ≥ 40 C-, ≥ 30 D+, ≥ 20 D, ≥ 10 D-, else F.
- The roll-up runs in code and in SQL (P7.7, P7.10) from the approved categories only, so the published number always matches the published categories.

| Rated | Example | Score | Grade |
|---|---|---|---|
| 5 | 5 Good | 100 | A+ |
| 5 | 4 Good, 1 Poor | 80 | B+ |
| 5 | 3 Good, 2 Mixed | 80 | B+ |
| 5 | 2 Good, 2 Mixed, 1 Poor | 60 | C+ |
| 5 | all Mixed | 50 | C |
| 4 | 3 Good, 1 Poor | 75 | B |
| 4 | 1 Good, 1 Mixed, 2 Poor | 38 | D+ |
| 3 | 1 Good, 2 Poor | 33 | D+ |
| 3 | all Poor | 0 | F |

## 5. Confidence

Computed in code from the evidence, never by the model. For one category:

`confidence = S + A + R`, rounded to 2 decimals, where:
- **S (how many):** 0.2 for each independent source with a signal or finding, at most 3 (so 0.2, 0.4 or 0.6).
- **A (do they agree):** 0.2 × the share of those sources whose signal matches the rating (G for Good; P or a finding for Poor; M for Mixed). A Mixed reached because G and P conflict scores 0 here.
- **R (how recent):** 0.2 if the newest of those sources is dated within 24 months of scoring, 0.1 within 48 months, else 0.

Range 0.2 to 1.0. Company claims add nothing. **Overall confidence** = the mean of the rated categories' confidence × (rated categories ÷ 5).

Examples: Walmart environment, two P sources from 2026: 0.4 + 0.2 + 0.2 = **0.80**. Nestlé environment, one G and one M: 0.4 + 0.1 + 0.2 = **0.70**. Mondelez human rights, CHRB alone: 0.2 + 0.2 + 0.2 = **0.60**.

## 6. How a score is made and checked

1. **One call per category** (D-170). The model gets this rubric's section for the category and the evidence as numbered, delimited blocks, and returns a rating or "not enough evidence", a rationale and citations (P7.7).
2. **Citations are checked in code:** each quote must be found in the stored text of the document it names. A citation that fails is dropped; a category left under the least evidence becomes "not enough evidence". A quote from Sarvis's own wording (§8) is stored with its label, so it can't read as the publisher's.
3. **Code applies the tables** where the evidence is structured (a WBA or CHRB score, a BBFAW tier, an SBTi status, a tax rate), and keeps the class, serious or lesser, of a finding Sarvis has read by hand (the Competition Bureau's releases). Evidence that counts but wasn't cited is flagged for the reviewer. If the model's rating differs from the rating the rule gives on its cited signals, the rule's rating is stored and the difference is flagged for the reviewer.
4. **Citation stance:** a G document is `supports_good`; a P document or a finding is `supports_poor`; M and C documents are `context`. The signal itself (G, M, P or C) is kept with the evidence so the rule can be re-run.
5. **Review:** every score goes to the queue, and only an admin's approval publishes it (D-006).

## 7. When a company is scored again, and what users see meanwhile

A company is **due** for re-scoring when:
- **a category's evidence changed:** a new document or a new edition from one of that category's sources was matched to it, or a cited document was removed or corrected;
- **the rubric version changed;**
- **its published score is 12 months old** (from the date it was reviewed).

While it is due, **the published rating stays**, with "Rated <month year>". The new event replaces it only when an admin approves it; a rejected re-score leaves the old rating. **From 24 months after review**, the rating reads **"Rated in <year>, being reviewed"**. A rubric change never hides a rating by itself, and neither does a new serious finding (it makes the company due at once; the reviewer sees it first).

## 8. Rationale wording

- At most 1,000 characters. **No claim without a citation**: every fact in the rationale has its citation number.
- **The cited fact sits in the citation; Sarvis's judgment sits in the rating.** The rationale names the signals and the rule ("Two independent sources point to Poor and none to Good"), not adjectives about the company.
- **Neutral verbs:** scored, lists, reported, filed, was fined, pleaded guilty, was ordered, states. Not: admits (unless the document says so), slammed, scandal, exploits, greenwashing, refuses, fails.
- A company claim is attributed: "<Company> states that …". Numbers keep the source's unit, scale and year ("53.2 of 100, WBA Food and Agriculture Benchmark 2026"). No comparison between companies unless the source makes it.
- **Sarvis's own words:** a passage that starts "Sarvis's summary of the release:" or "Entered by hand from the cited page:" is our wording of what the document says. The rationale names the document for the fact ("The Competition Bureau's release reports that …"), and never puts the passage in quotation marks or calls it the publisher's words.
- "Not enough evidence" says which sources were looked for and not found, never that the company's record is clean.

## 9. Versions

- A version is this document at the commit named in its `rubrics` row's `doc_url`.
- **`v2`** (2026-12-22, P7.42) changes no threshold, band, roll-up or confidence formula. It settles which record counts when one source has several (§1, Signal), counts a finding and the company's own filing about it once (§1, Source), keeps the class of a finding read by hand (§6.3), labels Sarvis's own wording (§6.2, §8), and takes in the partial-policy reading (§3.2, D-200).
- A change to a threshold, a signal table, a source, the rule, the roll-up or the confidence formula is a **new version**, approved by the owner and inserted as a new `rubrics` row. Published scores keep their version; §7 makes them due.
- A fix of wording that changes no rating is not a new version.

## 10. The tax-haven list (Exhibit 21 context)

D-173 asked for a list from the GAO report. The list is in **GAO-09-157** (December 2008, "International Taxation: Large U.S. Corporations and Federal Contractors with Subsidiaries in Jurisdictions Listed as Tax Havens or Financial Privacy Jurisdictions", Table 1). GAO-08-778, named in D-173, is a different report (Cayman Islands). GAO built Table 1 from three lists (OECD, NBER, and a US District Court "John Doe" summons order) and did not define tax havens itself.

**Terms:** "This is a work of the U.S. government and is not subject to copyright protection in the United States. It may be reproduced and distributed in its entirety without further permission from GAO." (https://www.gao.gov/assets/a284529.html, read 2026-12-15.)

**The 50 jurisdictions:** Andorra, Anguilla, Antigua and Barbuda, Aruba, Bahamas, Bahrain, Barbados, Belize, Bermuda, British Virgin Islands, Cayman Islands, Cook Islands, Costa Rica, Cyprus, Dominica, Gibraltar, Grenada, Guernsey, Hong Kong, Ireland, Isle of Man, Jersey, Jordan, Latvia, Lebanon, Liberia, Liechtenstein, Luxembourg, Macao, Maldives, Malta, Marshall Islands, Mauritius, Monaco, Montserrat, Nauru, Netherlands Antilles, Niue, Panama, Samoa, San Marino, Seychelles, Singapore, St. Kitts and Nevis, St. Lucia, St. Vincent and the Grenadines, Switzerland, Turks and Caicos Islands, U.S. Virgin Islands, Vanuatu.

**Proposed use:** the list as published, except "Netherlands Antilles" (dissolved in 2010) is read as Curaçao and Sint Maarten. The count of a company's Exhibit 21 subsidiaries in these places is **context only** and is shown with the GAO-09-157 reference; it is never a signal. Many such subsidiaries are real operations (Ireland, Switzerland, Singapore), and the list leaves out places often named today (the Netherlands, Delaware).

## 11. What the rubric gives the first ten (indicative, not scores)

From P7.3's hand lookups (SOURCES §8.6), some unverified. P7.16 collects the evidence properly and P7.19 measures the scorer.

| Company | Env | Animal | Labour | Human rights | Politics/tax | Overall |
|---|---|---|---|---|---|---|
| Nestlé | Good | Mixed (Tier 5: P; MFA 81.7%, both policies: G) | Good | Good | not enough | 88 A- |
| Mondelez | Mixed (38.2; SBTi M) | Poor (Tier 6) | Good | Good | Good (25.0%) | 70 B- |
| PepsiCo | Mixed | not enough | Mixed | Mixed (42.9) | Good (19.4%) | 63 C+ |
| Walmart | Poor | Poor | Mixed (21.3; 25) | not enough | Good (24.4%) | 38 D+ |
| Kraft Heinz | Mixed | Poor | Poor (42.1 M; 8 P) | not enough | not enough (no tax signal) | 17 D- |
| Empire | Poor | Poor | Poor (21.8 M; 7 P) | not enough | Poor (2026 consent agreement) | 0 F |
| Loblaw (P7.5: score the arm) | Poor (15.9; SBTi M) | Poor | Poor (29.6 M; 12 P) | not enough | Poor (bread) | 0 F |
| Saputo | Poor (18.0; SBTi M) | Poor | Poor | not enough | not enough | 0 F |
| Metro | not enough | Poor | Poor (KTC 7) | not enough | not enough | none (2 rated) |
| Maple Leaf | Mixed (SBTi M) | Mixed (Tier 4) | not enough | not enough | Poor (Canada Bread plea) | 33 D+ |

**Corrected 2026-12-22 (P7.41):** Nestlé's row first read "MFA 39%: M", Poor and 75 B. That percentage is Restaurant Brands' on the same page. No rule changed.

## 12. Owner decisions (2026-12-15)

The owner approved v1 as written, choosing the recommended option on each open point:
1. **One clear signal decides** a category (§2), not two agreeing sources.
2. **Good 100, Mixed 50, Poor 0** (§4), knowing that Empire, Loblaw and Saputo come out F on P7.3's lookups.
3. **Politics and tax is rated on findings too** for companies with no tax data (§3.5).
4. **BBFAW Tier 6 counts as P**, cited as "not disclosed" (§3.2).
5. **Benchmark bands 50 / 20** (§3), knowing they mostly measure disclosure.
6. **The admission clause** for cartel immunity applicants (§1).
7. **The GAO-09-157 list** as context only, Netherlands Antilles read as Curaçao and Sint Maarten (§10).

**Added 2026-12-22 (owner, D-200):** in §3.2's scorecard row, a **partial** policy (some components or brands only) is a policy for P, but not enough for G: it gives M. This says how v1 is read; no score had been made with it. v2 has it in §3.2.

**v2, 2026-12-22 (owner, D-201):** the changes in §9, all approved. And a company rated in its group's place (Whole Foods Market, not Amazon; D-188) is rated on itself and what it controls, not on the group's evidence.
