// `job catalog-evidence` (P7.16): what the catalog already holds about the scoring list's companies, as
// `company_evidence`. It fetches nothing; every row keeps the provenance of the document it cites.
//
//   Wikipedia summary     environment, context (RUBRIC §3.1 is the one category that lists it)
//   SEC Exhibit 21        politics and tax, context: the subsidiaries in GAO-09-157's jurisdictions (§10)
//   certifications        context, never a signal (§3.2, §3.4). The approved ones with a document
//   external ratings      KnowTheChain: labour; BBFAW and the Mercy For Animals Canada scorecard: animal
//                         welfare. Each with its table's signal; the newest edition of each
//   own statements        a sentence quoted from the company's own page: context in the category it was
//                         entered for (P7.52)
//   company events        approved, with a document: the categories their words name; the model
//                         classifies them (finding, allegation). A recall is not evidence (§1)
//
// The last four are entered by hand (P5.14) and have no stored page, so their passage is the entry as
// the admin wrote it, and says so; a statement's passage is the company's own sentence, so it doesn't. A row whose fact is no longer approved is removed.
import { BY_HAND_LABEL as BY_HAND, type RatedCategory, type Signal } from '@sarvis/core';

import { changedColumns } from '../../db/change.ts';
import type { ServiceClient } from '../../db/client.ts';
import { upsertKeyed } from '../../db/keyed.ts';
import { type AnyRow, selectIn } from '../../db/query.ts';
import { EVIDENCE_COLUMNS, type EvidencePayload, evidenceSpec } from '../../db/writers/evidence.ts';
import { DatabaseError } from '../../errors.ts';
import type { Job } from '../../jobs/job.ts';
import { readRaw } from '../../raw/store.ts';
import type { SourceEvent } from '../source.ts';
import { isEnvelope, nameKey, parseEnvelope, parseExhibit21 } from '../sec-edgar/map.ts';
import { type EvidenceCompany, loadEvidenceTargets } from './companies.ts';
import {
  type PolicyCover,
  bbfawSignal,
  benchmarkSignal,
  editionCounts,
  scorecardSignal,
} from './signals.ts';
import { PASSAGE_TARGET_CHARS, leadingSentences, textOfHtml } from './text.ts';

export const CATALOG_EVIDENCE_JOB_NAME = 'catalog-evidence';
export const CATALOG_EVIDENCE_JOB_VERSION = '1.2.0';
export const CATALOG_METHOD_VERSION = `${CATALOG_EVIDENCE_JOB_NAME}@${CATALOG_EVIDENCE_JOB_VERSION}`;

/** The +prov columns and the text a document brings to its evidence. */
export interface CatalogDocument {
  id: string;
  title: string | null;
  kind: string;
  summary: string | null;
  source_id: string;
  source_url: string | null;
  fetched_at: string;
  raw_object_id: string | null;
}

export interface CatalogFacts {
  company: EvidenceCompany;
  wikipedia: CatalogDocument | null;
  /** The company's 10-Ks, each with the HTML of its stored Exhibit 21. */
  filings: { document: CatalogDocument; exhibitHtml: string }[];
  /** Approved, with their document. `on` says how it belongs to the company. */
  certifications: {
    document: CatalogDocument;
    scheme: string;
    scheme_name: string | null;
    status: string;
    certified_on: string | null;
    expires_on: string | null;
    score: number | null;
    on: string;
  }[];
  ratings: {
    document: CatalogDocument;
    scheme: string;
    period: string;
    /** KnowTheChain: the score. BBFAW: the tier. The scorecard: the cage-free percentage, if reported. */
    score: number | null;
    max_score: number;
    cage_free_policy: PolicyCover | null;
    cage_free_deadline: number | null;
    better_chicken_policy: PolicyCover | null;
  }[];
  statements: { document: CatalogDocument; category: RatedCategory; quote: string }[];
  events: {
    document: CatalogDocument;
    kind: string;
    title: string;
    description: string | null;
    event_date: string | null;
    date_text: string | null;
  }[];
  /** This job's rows for the company as they are stored. */
  stored: AnyRow[];
}

/** GAO-09-157 Table 1 (RUBRIC §10); "Netherlands Antilles" is read as Curaçao and Sint Maarten. */
const LISTED_JURISDICTIONS = new Set(
  (
    'Andorra|Anguilla|Antigua and Barbuda|Aruba|Bahamas|Bahrain|Barbados|Belize|Bermuda|British Virgin Islands|' +
    'Cayman Islands|Cook Islands|Costa Rica|Cyprus|Dominica|Gibraltar|Grenada|Guernsey|Hong Kong|Ireland|' +
    'Isle of Man|Jersey|Jordan|Latvia|Lebanon|Liberia|Liechtenstein|Luxembourg|Macao|Maldives|Malta|' +
    'Marshall Islands|Mauritius|Monaco|Montserrat|Nauru|Curaçao|Sint Maarten|Niue|Panama|Samoa|San Marino|' +
    'Seychelles|Singapore|St. Kitts and Nevis|St. Lucia|St. Vincent and the Grenadines|Switzerland|' +
    'Turks and Caicos Islands|U.S. Virgin Islands|Vanuatu'
  )
    .split('|')
    .map(nameKey),
);

/** Whether a jurisdiction as a filing writes it is on the list ("Hong Kong", "Zug, Switzerland"). */
export function isListedJurisdiction(jurisdiction: string | null): boolean {
  if (!jurisdiction) return false;
  return [jurisdiction, ...jurisdiction.split(',')].some((p) =>
    LISTED_JURISDICTIONS.has(nameKey(p)),
  );
}

/**
 * The exhibit's lines for subsidiaries in listed jurisdictions, copied as they stand; neighbouring
 * lines are one passage. At most 5 passages of about 1,000 characters together. `listed` counts all.
 */
export function exhibitPassages(html: string): { passages: string[]; listed: number } {
  const text = textOfHtml(html);
  const rows = parseExhibit21(html).filter((r) => isListedJurisdiction(r.jurisdiction));
  const spans: { from: number; to: number }[] = [];
  let after = 0;
  let chars = 0;
  for (const r of rows) {
    const line = `${r.name} ${r.jurisdiction}`;
    // The list is read in the text's order, so a short name can't match inside an earlier line.
    const from = text.indexOf(line, after);
    if (from < 0) continue;
    const to = from + line.length;
    const last = spans[spans.length - 1];
    const joins = last !== undefined && from - last.to <= 1;
    if (chars + line.length > PASSAGE_TARGET_CHARS || (!joins && spans.length === 5)) break;
    if (joins) last.to = to;
    else spans.push({ from, to });
    chars += line.length + 1;
    after = to;
  }
  return { passages: spans.map((s) => text.slice(s.from, s.to)), listed: rows.length };
}

/** Words that name a rubric category. A word may stand in two; "competition" alone means price-fixing here. */
const CATEGORY_WORDS: readonly [RatedCategory, RegExp][] = [
  [
    'environment',
    /\b(pollut\w*|plastics?|emissions?|climate|deforest\w*|water (?:depletion|extraction|privati[sz]ation|use)|groundwater|oil spills?|waste|environment\w*|carbon|recycl\w*)\b/i,
  ],
  [
    'animal_welfare',
    /\b(animals?|cage-free|cages?|hens?|slaughter\w*|livestock|poultry|humane\w*|vegan)\b/i,
  ],
  [
    'labour',
    /\b(workers?|wages?|unions?|strikes?|lockout|child labou?r|forced labou?r|slavery|working conditions|workplace|overtime|employees?)\b/i,
  ],
  [
    'human_rights',
    /\b(human rights|indigenous|land rights|occupied territor\w*|displac\w*|fair ?trade|communit(?:y|ies))\b/i,
  ],
  [
    'politics_tax',
    /\b(price[- ]fixing|cartel|antitrust|competition (?:act|bureau|law|tribunal)|tax(?:es|ation)?|lobby\w*|political\w*|brib\w*|corruption|accounting)\b/i,
  ],
];

export function categoriesOf(text: string): RatedCategory[] {
  return CATEGORY_WORDS.filter(([, words]) => words.test(text)).map(([category]) => category);
}

/** The categories where the rubric lists certifications as context (§3.2, §3.4), by scheme. */
function certificationCategories(scheme: string, name: string | null): RatedCategory[] {
  if (scheme === 'canada_organic') return ['animal_welfare'];
  if (scheme !== 'other') return ['human_rights'];
  return categoriesOf(name ?? '').filter((c) => c === 'animal_welfare' || c === 'human_rights');
}

/** A stable name for a matter, from its title: two entries with one title are one source (D-176). */
export const matterOf = (title: string): string =>
  `matter:${nameKey(title).replace(/[^\p{L}\p{N}]+/gu, '-')}`.slice(0, 100);

/** A rating's period (`2026` or `2026-03`) as the first day it can mean. */
const periodStart = (period: string): string =>
  `${period.length === 4 ? `${period}-01` : period}-01`;

/** BBFAW's words for its tiers (report 2025, figure 1.1). Tier 6 is ours: "not disclosed" (RUBRIC §3.2). */
const BBFAW_TIERS = [
  'leadership',
  'integral to business strategy',
  'established but work to be done',
  'making progress on implementation',
  'on the business agenda but limited evidence of implementation',
  'not disclosed (BBFAW Tier 6)',
];

const POLICY_WORDS: Record<PolicyCover, string> = {
  full: 'has a policy',
  partial: 'has a partial policy',
  none: 'no policy',
};

/** What a rating says and where it counts, or null when no category takes its scheme. */
function readRating(r: CatalogFacts['ratings'][number]): {
  category: RatedCategory;
  countedAs: string;
  signal: Signal;
  text: string;
} | null {
  if (r.scheme === 'knowthechain' && r.score !== null) {
    return {
      category: 'labour',
      countedAs: 'knowthechain',
      signal: benchmarkSignal((100 * r.score) / r.max_score),
      text: `KnowTheChain ${r.period}, score ${r.score} of ${r.max_score}.`,
    };
  }
  if (r.scheme === 'bbfaw' && r.score !== null) {
    const words = BBFAW_TIERS[r.score - 1];
    return {
      category: 'animal_welfare',
      countedAs: 'bbfaw',
      signal: bbfawSignal(r.score),
      text:
        `Business Benchmark on Farm Animal Welfare (BBFAW) ${r.period}, Tier ${r.score} ` +
        `(1 is the best, 6 the lowest): ${words}.`,
    };
  }
  if (r.scheme === 'mfa_canada' && r.cage_free_policy && r.better_chicken_policy) {
    const deadline = r.cage_free_deadline;
    return {
      category: 'animal_welfare',
      countedAs: 'mfa-canada-scorecard',
      signal: scorecardSignal(
        {
          cageFreePolicy: r.cage_free_policy,
          cageFreeDeadline: deadline,
          cageFreePercent: r.score,
          betterChickenPolicy: r.better_chicken_policy,
        },
        Number(r.period.slice(0, 4)),
      ),
      text:
        `Mercy For Animals Canada Animal Welfare Scorecard ${r.period}. ` +
        `Cage-free eggs: ${POLICY_WORDS[r.cage_free_policy]}${deadline ? ` with a ${deadline} deadline` : ''}, ` +
        `${r.score === null ? 'no percentage reported' : `${r.score}% cage-free`}. ` +
        `Better Chicken Commitment: ${POLICY_WORDS[r.better_chicken_policy]}.`,
    };
  }
  return null;
}

export interface CatalogEvidence {
  rows: EvidencePayload[];
  /** Approved facts no category fits, for the run's log. */
  unplaced: string[];
}

/** The evidence a company's facts give at `now`. */
export function evidenceOf(facts: CatalogFacts, now: Date): CatalogEvidence {
  const { company } = facts;
  const rows = new Map<string, EvidencePayload>();
  const unplaced: string[] = [];
  const add = (
    d: CatalogDocument,
    category: RatedCategory,
    e: {
      origin: 'independent' | 'company';
      counted_as: string;
      signal: Signal | null;
      passages: string[];
      matched_on: string;
    },
  ) => {
    const key = `${d.id}:${category}`;
    const same = rows.get(key);
    // One page cited by two entries is one row with both passages.
    if (same) {
      const passages = [...new Set([...same.passages, ...e.passages])].slice(0, 5);
      if (passages.join('').length <= 4000) same.passages = passages;
      return;
    }
    rows.set(key, {
      document_id: d.id,
      company_id: company.id,
      category,
      ...e,
      matched_on: e.matched_on.slice(0, 300),
      source_id: d.source_id,
      source_url: d.source_url,
      fetched_at: d.fetched_at,
      method: 'derived',
      method_version: CATALOG_METHOD_VERSION,
      raw_object_id: d.raw_object_id,
    });
  };

  if (facts.wikipedia?.summary) {
    add(facts.wikipedia, 'environment', {
      origin: 'independent',
      counted_as: 'wikipedia',
      signal: 'C',
      passages: [leadingSentences(facts.wikipedia.summary)],
      matched_on: `wikidata_qid: ${company.qid ?? 'none'}`,
    });
  }

  for (const f of facts.filings) {
    const { passages } = exhibitPassages(f.exhibitHtml);
    if (passages.length === 0) continue;
    add(f.document, 'politics_tax', {
      origin: 'company',
      counted_as: `company:${company.slug}`,
      signal: 'C',
      passages,
      matched_on: `cik: ${company.cik}`,
    });
  }

  for (const c of facts.certifications) {
    const name = c.scheme_name ?? c.scheme;
    const categories = certificationCategories(c.scheme, c.scheme_name);
    if (categories.length === 0) unplaced.push(`certification "${name}"`);
    const details = [
      `status ${c.status}`,
      c.certified_on && `certified on ${c.certified_on}`,
      c.expires_on && `expires on ${c.expires_on}`,
      c.score !== null && `score ${c.score}`,
    ].filter(Boolean);
    for (const category of categories) {
      add(c.document, category, {
        origin: 'company',
        counted_as: `company:${company.slug}`,
        signal: 'C',
        passages: [`${BY_HAND} ${name}, ${details.join(', ')}.`],
        matched_on: c.on,
      });
    }
  }

  for (const s of facts.statements) {
    add(s.document, s.category, {
      origin: 'company',
      counted_as: `company:${company.slug}`,
      signal: 'C',
      passages: [s.quote],
      matched_on: 'entered for this company',
    });
  }

  // Only a benchmark's newest edition counts (RUBRIC §1).
  const newest = new Map<string, CatalogFacts['ratings'][number]>();
  for (const r of facts.ratings) {
    const best = newest.get(r.scheme);
    if (!best || periodStart(r.period) > periodStart(best.period)) newest.set(r.scheme, r);
  }
  for (const r of newest.values()) {
    const read = readRating(r);
    if (!read) {
      unplaced.push(`rating ${r.scheme} ${r.period}`);
      continue;
    }
    add(r.document, read.category, {
      origin: 'independent',
      counted_as: read.countedAs,
      signal: editionCounts(periodStart(r.period), now.toISOString()) ? read.signal : 'C',
      passages: [`${BY_HAND} ${read.text}`],
      matched_on: 'entered for this company',
    });
  }

  for (const e of facts.events) {
    if (e.kind === 'recall') continue;
    const categories = categoriesOf(`${e.title}. ${e.description ?? ''}`);
    if (categories.length === 0) unplaced.push(`${e.kind} "${e.title}"`);
    const date = e.event_date ?? e.date_text;
    const text = [
      `${BY_HAND} ${e.title}${date ? ` (${date})` : ''}.`,
      ...(e.description ? [leadingSentences(e.description)] : []),
    ].join(' ');
    for (const category of categories) {
      add(e.document, category, {
        origin: e.document.kind === 'company_site' ? 'company' : 'independent',
        counted_as: matterOf(e.title),
        signal: null,
        passages: [text],
        matched_on: 'entered for this company',
      });
    }
  }
  return { rows: [...rows.values()], unplaced };
}

export type CatalogChange =
  { kind: 'write'; row: EvidencePayload; isNew: boolean } | { kind: 'remove'; id: number };

/** Columns that never make a stored row different (the writer ignores them too). */
const NOT_CONTENT = new Set(['fetched_at', 'ingestion_run_id', 'raw_object_id', 'source_url']);

/** What to write and remove so the company's rows are `rows`. */
export function changesOf(
  rows: readonly EvidencePayload[],
  stored: readonly AnyRow[],
): { changes: CatalogChange[]; unchanged: number } {
  const byKey = new Map(stored.map((s) => [evidenceSpec.keys(s)[0] as string, s]));
  const changes: CatalogChange[] = [];
  let unchanged = 0;
  for (const row of rows) {
    const key = evidenceSpec.keys(row)[0] as string;
    const old = byKey.get(key);
    byKey.delete(key);
    if (old && changedColumns(old, row, NOT_CONTENT).length === 0) unchanged++;
    else changes.push({ kind: 'write', row, isNew: !old });
  }
  for (const s of byKey.values()) changes.push({ kind: 'remove', id: s.id as number });
  return { changes, unchanged };
}

export interface CatalogEvidenceDeps {
  /** The facts of every company on the list, or of the first `limit` top parents alone. */
  load(limit: number | null): Promise<CatalogFacts[]>;
  write(rows: EvidencePayload[], runId: string): Promise<{ inserted: number; updated: number }>;
  remove(ids: number[]): Promise<void>;
  now?: () => Date;
}

export function createCatalogEvidenceJob(
  deps: CatalogEvidenceDeps,
): Job<CatalogFacts, CatalogChange> {
  const now = deps.now ?? (() => new Date());
  let facts: CatalogFacts[] = [];
  let companies = 0;
  let removed = 0;
  const written: Record<string, number> = {};
  return {
    name: CATALOG_EVIDENCE_JOB_NAME,
    version: CATALOG_EVIDENCE_JOB_VERSION,

    async prepare(ctx) {
      companies = 0;
      removed = 0;
      facts = (await deps.load(ctx.sampleSize)).sort((a, b) =>
        a.company.id < b.company.id ? -1 : a.company.id > b.company.id ? 1 : 0,
      );
    },
    read: async (after, limit) =>
      facts.filter((f) => after === null || f.company.id > after).slice(0, limit),
    idOf: (f) => f.company.id,

    work(items) {
      companies += items.length;
      const changes: CatalogChange[] = [];
      const unplaced: string[] = [];
      let unchanged = 0;
      for (const f of items) {
        const found = evidenceOf(f, now());
        const diff = changesOf(found.rows, f.stored);
        changes.push(...diff.changes);
        unchanged += diff.unchanged;
        unplaced.push(...found.unplaced.map((u) => `${f.company.slug}: ${u}`));
        for (const r of found.rows) written[r.category] = (written[r.category] ?? 0) + 1;
      }
      const events: SourceEvent[] =
        unplaced.length > 0
          ? [
              {
                severity: 'warn',
                eventType: 'catalog_evidence_unplaced',
                message: `${unplaced.length} approved facts fit no rubric category and are not evidence.`,
                details: { unplaced: unplaced.slice(0, 20) },
              },
            ]
          : [];
      return { changes, unchanged, events };
    },

    async write(changes, ctx) {
      const rows = changes.flatMap((c) => (c.kind === 'write' ? [c.row] : []));
      const gone = changes.flatMap((c) => (c.kind === 'remove' ? [c.id] : []));
      const counts = await deps.write(rows, ctx.runId);
      if (gone.length > 0) await deps.remove(gone);
      removed += gone.length;
      // The run has no count for a removed row; it is reported as updated and named in the summary.
      return { ...counts, updated: counts.updated + gone.length, unchanged: 0, skipped_locked: 0 };
    },

    finish: () => [
      {
        severity: 'info',
        eventType: 'catalog_evidence_summary',
        message: `${companies} companies: ${Object.entries(written)
          .map(([category, n]) => `${category} ${n}`)
          .join(', ')}; ${removed} rows removed.`,
        details: { companies, by_category: written, removed },
      } satisfies SourceEvent,
    ],
  };
}

const DOCUMENT_COLUMNS =
  'id, title, kind, summary, source_id, source_url, fetched_at, raw_object_id';

/** Reads the facts of `companies` from the database. */
export async function loadCatalogFacts(
  db: ServiceClient,
  companies: readonly EvidenceCompany[],
): Promise<CatalogFacts[]> {
  const ids = companies.map((c) => c.id);
  const approved = (
    table: 'certifications' | 'external_ratings' | 'company_statements' | 'company_events',
  ) =>
    selectIn(db, table, '*', 'review_status', ['approved'], (q) =>
      q.not('document_id', 'is', null),
    );
  const [certifications, ratings, statements, events, stored] = await Promise.all([
    approved('certifications'),
    approved('external_ratings'),
    approved('company_statements'),
    approved('company_events'),
    selectIn(db, 'company_evidence', EVIDENCE_COLUMNS, 'company_id', ids, (q) =>
      q.eq('method', 'derived'),
    ),
  ]);

  // A certification on a product or a brand belongs to the brand's owner today.
  const products = await selectIn(
    db,
    'products',
    'id, brand_id',
    'id',
    certifications.map((c) => c.product_id),
  );
  const brandOfProduct = new Map(products.map((p) => [p.id, p.brand_id]));
  const brandOf = (c: AnyRow) => c.brand_id ?? brandOfProduct.get(c.product_id) ?? null;
  const owners = new Map<unknown, { company: string; brand: string }>();
  const brandIds = [...new Set(certifications.map(brandOf).filter((b) => b !== null))] as string[];
  if (brandIds.length > 0) {
    const { data, error } = await db
      .from('brand_current_owner')
      .select('brand_id, brand_slug, company_id')
      .in('brand_id', brandIds);
    if (error) throw new DatabaseError(`Reading brand_current_owner: ${error.message}`, error);
    for (const o of data ?? [])
      owners.set(o.brand_id, { company: o.company_id as string, brand: o.brand_slug as string });
  }

  // A filing names its company by the CIK in its URL (/edgar/data/{cik}/). The Exhibit 21 import stores a
  // filing under its index page; the pages the SEC evidence sources cite are not its exhibits.
  const byCik = new Map(companies.filter((c) => c.cik).map((c) => [Number(c.cik), c.id]));
  const ours = (
    await selectIn(db, 'documents', `${DOCUMENT_COLUMNS}, url`, 'kind', ['sec_filing'])
  ).flatMap((d) => {
    const cik = Number(/\/edgar\/data\/(\d+)\/.*-index\.htm$/.exec(d.url as string)?.[1]);
    const company = byCik.get(cik);
    return company ? [{ company, document: d }] : [];
  });
  // An older filing's file may be gone (retention keeps the newest per company).
  const live = new Set(
    (
      await selectIn(
        db,
        'raw_objects',
        'id',
        'id',
        ours.map((f) => f.document.raw_object_id),
        (q) => q.is('deleted_at', null),
      )
    ).map((r) => r.id),
  );
  const filings = ours.filter((f) => live.has(f.document.raw_object_id));
  const exhibits = new Map<string, string>();
  for (const { document } of filings) {
    const { body } = await readRaw(db, document.raw_object_id as string);
    if (isEnvelope(body)) exhibits.set(document.id as string, parseEnvelope(body).html);
  }

  const facts = [...certifications, ...ratings, ...statements, ...events];
  const documents = new Map(
    (
      await selectIn(db, 'documents', DOCUMENT_COLUMNS, 'id', [
        ...companies.map((c) => c.wikipediaDocumentId),
        ...facts.map((f) => f.document_id),
      ])
    ).map((d) => [d.id as string, d as unknown as CatalogDocument]),
  );
  const withDocument = (rows: AnyRow[]) =>
    rows.flatMap((r) => {
      const document = documents.get(r.document_id as string);
      return document ? [{ ...r, document }] : [];
    });

  return companies.map((company) => ({
    company,
    wikipedia: documents.get(company.wikipediaDocumentId ?? '') ?? null,
    filings: filings.flatMap((f) => {
      const exhibitHtml = exhibits.get(f.document.id as string);
      return f.company === company.id && exhibitHtml !== undefined
        ? [{ document: f.document as unknown as CatalogDocument, exhibitHtml }]
        : [];
    }),
    certifications: withDocument(certifications).flatMap((c: AnyRow) => {
      const owner = owners.get(brandOf(c));
      if ((c.company_id ?? owner?.company) !== company.id) return [];
      const on = c.company_id ? 'entered for this company' : `brand: ${owner?.brand}`;
      const score = c.score === null ? null : Number(c.score);
      return [{ ...c, score, on } as unknown as CatalogFacts['certifications'][number]];
    }),
    ratings: withDocument(ratings)
      .filter((r: AnyRow) => r.company_id === company.id)
      .map(
        (r: AnyRow) =>
          ({
            ...r,
            score: r.score === null ? null : Number(r.score),
            max_score: Number(r.max_score),
          }) as unknown as CatalogFacts['ratings'][number],
      ),
    statements: withDocument(statements).filter(
      (s: AnyRow) => s.company_id === company.id,
    ) as unknown as CatalogFacts['statements'],
    events: withDocument(events).filter(
      (e: AnyRow) => e.company_id === company.id,
    ) as unknown as CatalogFacts['events'],
    stored: stored.filter(
      (s) =>
        s.company_id === company.id &&
        (s.method_version as string).startsWith(`${CATALOG_EVIDENCE_JOB_NAME}@`),
    ),
  }));
}

export function supabaseCatalogEvidenceDeps(db: ServiceClient): CatalogEvidenceDeps {
  return {
    async load(limit) {
      const { targets } = await loadEvidenceTargets(db, limit);
      // The runner's sample counts companies, so a sample is the first N top parents alone.
      const companies = targets.flatMap((t) =>
        limit === null ? t.companies : t.companies.slice(0, 1),
      );
      return loadCatalogFacts(db, companies);
    },
    async write(rows, runId) {
      const { result } = await upsertKeyed(
        db,
        evidenceSpec,
        rows.map((r) => ({ ...r, ingestion_run_id: runId })),
      );
      if (result.rejected.length > 0) {
        const [first] = result.rejected;
        throw new DatabaseError(
          `${result.rejected.length} evidence rows were refused, first ${first?.key}: ${first?.message}`,
        );
      }
      return { inserted: result.inserted, updated: result.updated };
    },
    async remove(ids) {
      const { error } = await db.from('company_evidence').delete().in('id', ids);
      if (error) throw new DatabaseError(`Removing evidence: ${error.message}`, error);
    },
  };
}
