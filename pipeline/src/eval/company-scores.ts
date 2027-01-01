// `eval company_scores` (P7.19): the scorer against the gold ratings, and against a second run of itself.
// The gold file's `rater` says who gave each rating. The first 31 are Claude's, which the owner asked for on 2026-12-22.
//
//   npm run pipeline -- eval company_scores --pack <file.html>       the page the owner rates on. Reads the
//                                                                     evidence only; asks no model
//   npm run pipeline -- job score-companies --company <the 10> --dry-run --out <dir>     once per run
//   npm run pipeline -- eval company_scores --runs <dir>,<dir>[,<dir>] [--save]          the report from the
//                                                                     saved answers
//   npm run pipeline -- eval company_scores                           the report again, from the saved results
//
// The page and the saved answers hold third-party text, so they stay in `.cache/`. `--save` keeps the results
// without any text (ratings, counts and flag codes) in docs/catalog/gold/company_scores_runs.json, so the
// report can be rebuilt on any checkout. Ten companies is a small sample: the report gives counts.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import {
  type CategoryOutcome,
  type EvidenceDocument,
  type FlagCode,
  RATED_CATEGORIES,
  RUBRIC_BANDS,
  RUBRIC_CATEGORIES,
  RUBRIC_RULE,
  RUBRIC_TERMS,
  RUBRIC_VERSION,
  type RatedCategory,
} from '@sarvis/core';

import { ConfigurationError } from '../errors.ts';
import {
  type Candidate,
  type CompanyResult,
  loadCandidates,
  offerEvidence,
} from '../jobs/score-companies.ts';
import type { EvalContext, EvalSet } from './eval-set.ts';
import { parseCsv } from './gold.ts';

/** SCORING_LIST, "First batch and gold set" (P7.5). */
export const GOLD_COMPANIES = [
  'empire-company',
  'metro',
  'costco',
  'mondelez-international',
  'the-coca-cola-company',
  'lindt-and-sprungli',
  'the-hershey-company',
  'saputo',
  'agropur',
  'natures-path',
] as const;

/** A category two runs rate differently on more than this many of the ten isn't published in this phase. */
export const MAX_DIFFERENT = 2;

const GOLD_FILE = new URL('../../../docs/catalog/gold/company_scores.csv', import.meta.url);
const RESULTS_FILE = new URL(
  '../../../docs/catalog/gold/company_scores_runs.json',
  import.meta.url,
);

const OUTCOMES: readonly CategoryOutcome[] = ['Good', 'Mixed', 'Poor', 'not_enough_evidence'];
const GOLD_COLUMNS = ['company', 'category', 'rating', 'note', 'date', 'rater'];

// ---------------------------------------------------------------------------------------------
// The gold ratings

export interface GoldRating {
  company: string;
  category: RatedCategory;
  rating: CategoryOutcome;
  note: string;
  /** `YYYY-MM-DD`: the day it was rated. */
  date: string;
  /** Who rated it: `owner`, or the model's name. */
  rater: string;
}

const isCategory = (s: string): s is RatedCategory =>
  (RATED_CATEGORIES as readonly string[]).includes(s);

/** Parses `company_scores.csv`. Throws on a bad header, name, rating or date, or a rating given twice. */
export function parseCompanyGold(text: string): GoldRating[] {
  const [head, ...body] = parseCsv(text);
  if (!head || head.join() !== GOLD_COLUMNS.join()) {
    throw new Error(`gold CSV header must be: ${GOLD_COLUMNS.join(',')}`);
  }
  const seen = new Set<string>();
  return body.map((f, n) => {
    const [company = '', category = '', rating = '', note = '', date = '', rater = ''] = f;
    const where = `row ${n + 2} (${company}, ${category})`;
    if (f.length !== GOLD_COLUMNS.length) throw new Error(`${where}: ${f.length} fields`);
    if (!(GOLD_COMPANIES as readonly string[]).includes(company)) {
      throw new Error(`${where}: not a gold company`);
    }
    if (!isCategory(category)) throw new Error(`${where}: not a rated category`);
    if (!(OUTCOMES as readonly string[]).includes(rating)) {
      throw new Error(`${where}: rating "${rating}"`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${where}: date "${date}"`);
    if (!rater) throw new Error(`${where}: no rater`);
    const key = `${company}|${category}`;
    if (seen.has(key)) throw new Error(`${where}: rated twice`);
    seen.add(key);
    return { company, category, rating: rating as CategoryOutcome, note, date, rater };
  });
}

// ---------------------------------------------------------------------------------------------
// A run's results, without any text

export interface CategoryResultRow {
  outcome: CategoryOutcome;
  /** What the model said, before the rule. */
  modelOutcome: CategoryOutcome;
  confidence: number | null;
  /** Citations kept, and why the others were dropped. */
  kept: number;
  dropped: string[];
  flags: FlagCode[];
  reworded: boolean;
}

export interface RunResults {
  name: string;
  model: string;
  rubric: string;
  prompt: string;
  /** US dollars, from the calls' own figures. */
  costUsd: number;
  calls: number;
  /**
   * By company. A category that isn't there made no call: it had too little evidence. A company with
   * none at all has no saved file, so its times are null (`addUnasked`).
   */
  companies: Record<
    string,
    {
      scoredAt: string | null;
      evidenceSet: string | null;
      overall: number | null;
      categories: Partial<Record<RatedCategory, CategoryResultRow>>;
    }
  >;
}

/** One company's file, as `job score-companies --out` saves it. */
export type SavedAnswer = CompanyResult & { rubric: string; prompt: string };

/** The results of one run's saved files. Throws when they are not one run with one model and rubric. */
export function summarizeRun(name: string, saved: readonly SavedAnswer[]): RunResults {
  const [first] = saved;
  if (!first) throw new Error(`${name}: no saved answers`);
  const out: RunResults = {
    name,
    model: first.model,
    rubric: first.rubric,
    prompt: first.prompt,
    costUsd: 0,
    calls: 0,
    companies: {},
  };
  for (const s of [...saved].sort((a, b) => (a.company.slug < b.company.slug ? -1 : 1))) {
    if (s.model !== out.model || s.rubric !== out.rubric || s.prompt !== out.prompt) {
      throw new Error(`${name}: ${s.company.slug} has another model, rubric or prompt`);
    }
    out.costUsd += s.spent.costUsd;
    out.calls += s.spent.calls;
    out.companies[s.company.slug] = {
      scoredAt: s.scoredAt,
      evidenceSet: s.evidenceSet,
      overall: s.overall.score,
      categories: Object.fromEntries(
        s.categories.map(({ category, checked, firstAnswer }) => [
          category,
          {
            outcome: checked.outcome,
            // A reworded answer was told the rating: the first one is the model's own.
            modelOutcome: firstAnswer?.rating ?? checked.modelOutcome,
            confidence: checked.confidence,
            kept: checked.citations.length,
            dropped: checked.dropped.map((d) => d.reason),
            flags: checked.flags.map((f) => f.code),
            reworded: firstAnswer !== undefined,
          } satisfies CategoryResultRow,
        ]),
      ),
    };
  }
  out.costUsd = Math.round(out.costUsd * 1e6) / 1e6;
  return out;
}

/**
 * The run with the gold companies the job asked nothing about. `askable`: those with enough evidence for a call.
 * One of these without a saved answer is a company that failed, so the run can't be counted.
 */
export function addUnasked(run: RunResults, askable: ReadonlySet<string>): RunResults {
  const missing = GOLD_COMPANIES.filter((slug) => !run.companies[slug]);
  const failed = missing.filter((slug) => askable.has(slug));
  if (failed.length > 0) {
    throw new ConfigurationError(
      `${run.name} has no saved answer for ${failed.join(', ')}, which have evidence: run them again.`,
    );
  }
  const none = { scoredAt: null, evidenceSet: null, overall: null, categories: {} };
  return {
    ...run,
    companies: { ...run.companies, ...Object.fromEntries(missing.map((slug) => [slug, none])) },
  };
}

// ---------------------------------------------------------------------------------------------
// Agreement

const STEP: Partial<Record<CategoryOutcome, number>> = { Good: 2, Mixed: 1, Poor: 0 };

/** Rating steps between two outcomes; null when just one of them is "not enough evidence". */
export function stepsApart(a: CategoryOutcome, b: CategoryOutcome): number | null {
  if (a === b) return 0;
  const [x, y] = [STEP[a], STEP[b]];
  return x === undefined || y === undefined ? null : Math.abs(x - y);
}

/** What the job says about a category, asked or not. Undefined: the company isn't in the run. */
export function outcomeIn(
  run: RunResults,
  company: string,
  category: RatedCategory,
): CategoryOutcome | undefined {
  const c = run.companies[company];
  return c && (c.categories[category]?.outcome ?? 'not_enough_evidence');
}

export interface GoldAgreement {
  /** The gold ratings the run can be held against. */
  compared: number;
  exact: number;
  oneStep: number;
  twoSteps: number;
  /** Just one of the two says "not enough evidence". */
  evidence: number;
}

export function againstGold(
  run: RunResults,
  gold: readonly GoldRating[],
  category: RatedCategory,
): GoldAgreement {
  const out: GoldAgreement = { compared: 0, exact: 0, oneStep: 0, twoSteps: 0, evidence: 0 };
  for (const g of gold) {
    if (g.category !== category) continue;
    const said = outcomeIn(run, g.company, category);
    if (said === undefined) continue;
    out.compared++;
    const steps = stepsApart(g.rating, said);
    if (steps === null) out.evidence++;
    else if (steps === 0) out.exact++;
    else if (steps === 1) out.oneStep++;
    else out.twoSteps++;
  }
  return out;
}

export interface SelfAgreement {
  /** Companies in both runs. */
  companies: number;
  /** Asked in neither run: too little evidence. */
  skipped: number;
  same: number;
  different: string[];
  /** Asked in both, and the model's own rating, before the rule, was the same. */
  modelSame: number;
}

export function betweenRuns(a: RunResults, b: RunResults, category: RatedCategory): SelfAgreement {
  const out: SelfAgreement = { companies: 0, skipped: 0, same: 0, different: [], modelSame: 0 };
  for (const company of Object.keys(a.companies)) {
    const [x, y] = [outcomeIn(a, company, category), outcomeIn(b, company, category)];
    if (x === undefined || y === undefined) continue;
    out.companies++;
    const asked = [a, b].some((r) => r.companies[company]!.categories[category]);
    if (!asked) out.skipped++;
    else if (x === y) out.same++;
    else out.different.push(`${company} (${x} / ${y})`);
    const [p, q] = [a, b].map((r) => r.companies[company]!.categories[category]?.modelOutcome);
    if (p !== undefined && p === q) out.modelSame++;
  }
  return out;
}

const table = (rows: string[][]): string[] => {
  const width = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows.map((r) =>
    r
      .map((cell, i) => cell.padEnd(width[i]!))
      .join('  ')
      .trimEnd(),
  );
};
const label = (c: RatedCategory) => RUBRIC_CATEGORIES[c].label;

/** The report. The first two runs are the ones held against each other; the rule reads those. */
export function formatCompanyScores(
  runs: readonly RunResults[],
  gold: readonly GoldRating[],
): string {
  const out: string[] = [];
  for (const r of runs) {
    const n = Object.keys(r.companies).length;
    out.push(
      `${r.name}: ${r.model}, rubric ${r.rubric}, prompt ${r.prompt}; ${n} companies, ${r.calls} calls, US$${r.costUsd.toFixed(4)}`,
    );
  }

  const raters = [...new Set(gold.map((g) => g.rater))].sort().join(', ') || 'nobody yet';
  out.push(
    '',
    `Against the gold ratings (${gold.length}, by ${raters}), per run: exact, one step apart, two steps apart, one side "not enough evidence"`,
  );
  out.push(
    ...table([
      ['category', 'gold ratings', ...runs.map((r) => r.name)],
      ...RATED_CATEGORIES.map((c) => [
        label(c),
        String(gold.filter((g) => g.category === c).length),
        ...runs.map((r) => {
          const a = againstGold(r, gold, c);
          return `${a.exact} / ${a.oneStep} / ${a.twoSteps} / ${a.evidence}`;
        }),
      ]),
    ]),
  );

  out.push(
    '',
    'What each run did, per category: asked, citations dropped, rating overridden by the rule, counting evidence not cited',
  );
  out.push(
    ...table([
      ['category', ...runs.map((r) => r.name)],
      ...RATED_CATEGORIES.map((c) => [
        label(c),
        ...runs.map((r) => {
          const rows = Object.values(r.companies).flatMap((x) => x.categories[c] ?? []);
          const flagged = (code: FlagCode) => rows.filter((x) => x.flags.includes(code)).length;
          const dropped = rows.reduce((n, x) => n + x.dropped.length, 0);
          const overridden = rows.filter((x) => x.modelOutcome !== x.outcome).length;
          return `${rows.length} / ${dropped} / ${overridden} / ${flagged('counting_evidence_not_cited')}`;
        }),
      ]),
    ]),
  );

  const [a, b] = runs;
  if (a && b) {
    const self = RATED_CATEGORIES.map((c) => ({ c, s: betweenRuns(a, b, c) }));
    out.push('', `${a.name} against ${b.name}, of the companies in both`);
    out.push(
      ...table([
        [
          'category',
          'companies',
          'same',
          'different',
          "model's own rating same",
          'skipped for evidence',
          'the rule',
        ],
        ...self.map(({ c, s }) => [
          label(c),
          String(s.companies),
          String(s.same),
          String(s.different.length),
          String(s.modelSame),
          String(s.skipped),
          s.companies < GOLD_COMPANIES.length
            ? 'not all ten were run'
            : s.different.length > MAX_DIFFERENT
              ? 'not met: not published'
              : 'met',
        ]),
      ]),
    );
    for (const { c, s } of self) {
      for (const d of s.different) out.push(`  DIFFERENT ${label(c)}: ${d}`);
    }
    if (a.model !== b.model) out.push('  These two runs used different models.');
    for (const company of Object.keys(a.companies)) {
      const [x, y] = [a.companies[company]!.evidenceSet, b.companies[company]?.evidenceSet];
      if (y !== undefined && x !== y)
        out.push(`  ${company}: the evidence changed between the runs.`);
    }
  }

  const disagreed = gold.flatMap((g) => {
    const said = runs.map((r) => outcomeIn(r, g.company, g.category) ?? 'not run');
    return said.some((s) => s !== g.rating)
      ? [`  ${g.company}, ${label(g.category)}: gold ${g.rating}; ${said.join(' / ')}`]
      : [];
  });
  out.push('', `Where a run and the gold rating differ: ${disagreed.length}`, ...disagreed);
  return out.join('\n');
}

// ---------------------------------------------------------------------------------------------
// The page the owner rates on

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The rubric's own Markdown (tables, bullets, bold, code, links none), escaped first. */
function rubricHtml(md: string): string {
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  const html: string[] = [];
  let open: 'table' | 'ul' | null = null;
  const close = () => {
    if (open) html.push(`</${open}>`);
    open = null;
  };
  for (const line of md.split('\n')) {
    if (line.startsWith('|')) {
      const cells = line.split('|').slice(1, -1);
      if (cells.every((c) => /^-+$/.test(c.trim()))) continue;
      const tag = open === 'table' ? 'td' : 'th';
      if (open !== 'table') {
        close();
        html.push('<table>');
        open = 'table';
      }
      html.push(`<tr>${cells.map((c) => `<${tag}>${inline(c.trim())}</${tag}>`).join('')}</tr>`);
    } else if (/^\s*(-|\d+\.) /.test(line)) {
      if (open !== 'ul') {
        close();
        html.push('<ul>');
        open = 'ul';
      }
      html.push(`<li>${inline(line.replace(/^\s*- /, ''))}</li>`);
    } else {
      close();
      if (line.trim()) html.push(`<p>${inline(line)}</p>`);
    }
  }
  close();
  return html.join('\n');
}

/**
 * One document as the owner sees it. The signal or finding that code or a person already gave it is left out,
 * and nothing says it was: with it, the owner would only repeat the table's answer.
 */
function documentHtml(d: EvidenceDocument): string {
  const facts = [
    d.origin === 'company' ? "the company's own document" : 'independent',
    d.publisher,
    d.date ? `dated ${d.date}` : 'no date stored',
    d.about ? `about ${d.about}, which the company controls` : null,
    `source: ${d.source}`,
  ].filter((x): x is string => !!x);
  const link = /^https?:\/\//.test(d.url)
    ? `<a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">open the source</a>`
    : esc(d.url);
  return `<div class="doc"><h4>${esc(d.title)}</h4><p class="facts">${facts.map(esc).join(' · ')} · ${link}</p><div class="text">${esc(d.text)}</div></div>`;
}

/** Shown in an order that says nothing about which documents count: the job's own order would. */
const byTitle = (a: EvidenceDocument, b: EvidenceDocument) =>
  a.origin === b.origin ? (a.title < b.title ? -1 : 1) : a.origin === 'independent' ? -1 : 1;

const RATING_LABELS: Record<CategoryOutcome, string> = {
  Good: 'Good',
  Mixed: 'Mixed',
  Poor: 'Poor',
  not_enough_evidence: 'Not enough evidence',
};

/** The rating page: one HTML file, no network, the answers kept in the browser until they are exported. */
export function buildRatingPage(candidates: readonly Candidate[]): string {
  let asked = 0;
  const companies = candidates.map(({ company, evidence }) => {
    const offered = offerEvidence(evidence);
    const parts = RATED_CATEGORIES.map((category) => {
      const documents = offered[category];
      const name = label(category);
      if (!documents) {
        const found = [...(evidence[category] ?? [])].sort(byTitle);
        return `<details class="skipped"><summary>${name}: the job skips this one (${found.length} document${found.length === 1 ? '' : 's'}, under the least evidence). Nothing to rate.</summary>${found.map(documentHtml).join('')}</details>`;
      }
      asked++;
      const key = `${company.slug}|${category}`;
      const radios = OUTCOMES.map(
        (o) =>
          `<label><input type="radio" name="${esc(key)}" value="${o}" data-testid="rate-${esc(company.slug)}-${category}-${o}"> ${RATING_LABELS[o]}</label>`,
      ).join('');
      return `<section class="category" data-key="${esc(key)}"><h3>${name}</h3>
<details><summary>How ${name} is judged (rubric ${RUBRIC_VERSION})</summary>${rubricHtml(`${RUBRIC_BANDS}\n\n${RUBRIC_CATEGORIES[category].text}`)}</details>
${[...documents].sort(byTitle).map(documentHtml).join('\n')}
<div class="rate">${radios}<input type="text" class="note" maxlength="300" placeholder="Why, in a few words (optional; it is published in the public repository)" data-testid="note-${esc(company.slug)}-${category}"></div></section>`;
    });
    return `<article id="${esc(company.slug)}"><h2>${esc(company.name)}</h2>${parts.join('\n')}</article>`;
  });

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Sarvis: rate the gold companies</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:860px;margin:0 auto;padding:16px 16px 96px;color:#1f2933;background:#fafafa}
article{border-top:3px solid #2f6f4f;margin-top:40px}
.category{background:#fff;border:1px solid #d5dbe1;border-radius:8px;padding:4px 16px 16px;margin:16px 0}
.category.done{border-color:#2f6f4f}
.doc{border-left:3px solid #c3ccd5;padding:0 0 0 12px;margin:16px 0}
.doc h4{margin:0}.facts{margin:2px 0;color:#52606d;font-size:14px}.text{white-space:pre-wrap;overflow-wrap:anywhere}
.rate{background:#eef4f0;border-radius:6px;padding:12px;display:flex;flex-wrap:wrap;gap:8px 20px}
.note{flex:1 1 100%;font:inherit;padding:6px;box-sizing:border-box}
.skipped{margin:12px 0;color:#52606d}summary{cursor:pointer}
table{border-collapse:collapse;font-size:14px}td,th{border:1px solid #c3ccd5;padding:4px 8px;text-align:left;vertical-align:top}
nav a{margin-right:12px}
footer{position:fixed;left:0;right:0;bottom:0;background:#1f2933;color:#fff;padding:12px 16px;display:flex;gap:16px;align-items:center;justify-content:center}
button{font:inherit;padding:6px 14px}
</style></head><body>
<h1>Rate the ${candidates.length} gold companies</h1>
<p>Rate each category from the documents shown, by the rule below. These are the documents the scoring job reads. If something you know isn't in them, leave it out of the rating and say so in the note.</p>
<p>Please don't look at the examples or the first-ten table in RUBRIC.md, or at the review queue, until you are done: they name some of these companies.</p>
<p>"[…]" marks a gap between two passages of one document. Your answers stay in this browser until you export them.</p>
<h2>The rule</h2>
<p><b>G</b> points to Good, <b>M</b> is middling, <b>P</b> points to Poor, <b>C</b> is context that never counts. Each category's table says which is which.</p>
${rubricHtml(RUBRIC_RULE)}
<details><summary>The terms (source, independent, finding, window)</summary>${rubricHtml(RUBRIC_TERMS)}</details>
<nav>${candidates.map((c) => `<a href="#${esc(c.company.slug)}">${esc(c.company.name)}</a>`).join(' ')}</nav>
${companies.join('\n')}
<footer><span id="count" data-testid="count"></span><button id="copy" data-testid="copy">Copy the CSV</button><button id="download" data-testid="download">Download company_scores.csv</button></footer>
<script>
const STORE = 'sarvis-company-gold-v1';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch {}
const parts = [...document.querySelectorAll('.category')];
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
function count() {
  let done = 0;
  for (const p of parts) { const on = !!(saved[p.dataset.key] || {}).rating; p.classList.toggle('done', on); done += on; }
  document.getElementById('count').textContent = done + ' of ${asked} rated';
}
for (const p of parts) {
  const key = p.dataset.key, note = p.querySelector('.note');
  const put = (change) => { saved[key] = { ...saved[key], ...change, date: today() }; try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch {} count(); };
  for (const r of p.querySelectorAll('input[type=radio]')) { r.checked = (saved[key] || {}).rating === r.value; r.onchange = () => put({ rating: r.value }); }
  note.value = (saved[key] || {}).note || '';
  note.oninput = () => put({ note: note.value });
}
count();
const field = (s) => /[",\\r\\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
const csv = () => ['${GOLD_COLUMNS.join(',')}', ...parts.filter((p) => (saved[p.dataset.key] || {}).rating).map((p) => { const a = saved[p.dataset.key]; return [...p.dataset.key.split('|'), a.rating, (a.note || '').trim(), a.date, 'owner'].map(field).join(','); })].join('\\n') + '\\n';
document.getElementById('copy').onclick = async (e) => { try { await navigator.clipboard.writeText(csv()); e.target.textContent = 'Copied'; } catch { prompt('Copy this:', csv()); } };
document.getElementById('download').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv()], { type: 'text/csv' })); a.download = 'company_scores.csv'; a.click(); };
</script></body></html>
`;
}

// ---------------------------------------------------------------------------------------------

function readRun(dir: string, name: string): RunResults {
  if (!existsSync(dir)) throw new ConfigurationError(`--runs: ${dir} isn't there.`);
  const saved = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as SavedAnswer);
  return summarizeRun(name, saved);
}

async function run(ctx: EvalContext): Promise<string> {
  const { pack, runs, save } = ctx.options;
  if (typeof pack === 'string') {
    if (runs !== undefined || save) throw new ConfigurationError('--pack takes no other option.');
    const { candidates, missing } = await loadCandidates(ctx.db(), GOLD_COMPANIES);
    if (missing.length > 0) {
      throw new ConfigurationError(`Not active and approved: ${missing.join(', ')}.`);
    }
    const file = resolve(ctx.cwd, pack);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, buildRatingPage(candidates), 'utf8');
    return `The rating page: ${file}`;
  }

  let results: RunResults[];
  if (typeof runs === 'string') {
    const dirs = runs
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const { candidates } = await loadCandidates(ctx.db(), GOLD_COMPANIES);
    const askable = new Set(
      candidates
        .filter((c) => Object.keys(offerEvidence(c.evidence)).length > 0)
        .map((c) => c.company.slug),
    );
    results = dirs.map((dir, i) =>
      addUnasked(readRun(resolve(ctx.cwd, dir), `run ${i + 1}`), askable),
    );
    if (save) writeFileSync(RESULTS_FILE, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
  } else {
    if (save) throw new ConfigurationError('--save needs --runs.');
    if (!existsSync(RESULTS_FILE)) {
      throw new ConfigurationError('No saved results yet: give --runs <dir>,<dir>.');
    }
    results = JSON.parse(readFileSync(RESULTS_FILE, 'utf8')) as RunResults[];
  }
  const gold = existsSync(GOLD_FILE) ? parseCompanyGold(readFileSync(GOLD_FILE, 'utf8')) : [];
  return formatCompanyScores(results, gold);
}

export const COMPANY_SCORES_EVAL: EvalSet = {
  name: 'company_scores',
  options: {
    /** Write the owner's rating page here, and stop. */
    pack: { type: 'string' },
    /** The `--out` folders of the runs, with commas; the first two are held against each other. */
    runs: { type: 'string' },
    /** Keep the results, without text, for the next report. */
    save: { type: 'boolean' },
  },
  run,
};
