// Pure helpers for manual entry (P5.14, D-139): the forms' fields, how a form becomes the RPC's
// JSON values (checked first, so the admin sees the problem before the server does), and how a
// stored row reads in the list. No Supabase import, so it's unit-tested without a client.
import { isCitationUrl } from './reviewLogic';

export type EntryTable =
  'certifications' | 'external_ratings' | 'company_statements' | 'company_events';
export type SubjectTable = 'companies' | 'brands' | 'products';

export const CERT_SCHEMES = [
  'b_corp',
  'fairtrade',
  'canada_organic',
  'rainforest_alliance',
  'rspo',
  'other',
] as const;
export const CERT_STATUSES = ['certified', 'lapsed', 'revoked'] as const;
export const EVENT_KINDS = ['boycott', 'controversy', 'recall', 'lawsuit', 'award'] as const;
export const EVENT_STATUSES = ['active', 'resolved', 'paused'] as const;
export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export const PAGE_KINDS = ['news', 'report', 'company_site', 'other'] as const;

/** The rubric's categories, in its order. A statement is entered for one of them (P7.52). */
export const STATEMENT_CATEGORIES = [
  'environment',
  'animal_welfare',
  'labour',
  'human_rights',
  'politics_tax',
] as const;
export const STATEMENT_CATEGORY_LABELS: Record<string, string> = {
  environment: 'Environment',
  animal_welfare: 'Animal welfare',
  labour: 'Labour',
  human_rights: 'Human rights',
  politics_tax: 'Politics and tax',
};
/** A citation's quote is at most this long, and the table refuses a longer one. */
const MAX_STATEMENT_CHARS = 300;

export const SCHEME_LABELS: Record<string, string> = {
  b_corp: 'B Corp',
  fairtrade: 'Fairtrade',
  canada_organic: 'Canada Organic',
  rainforest_alliance: 'Rainforest Alliance',
  rspo: 'RSPO',
  other: 'Other',
};

/** The benchmarks a company's rating can come from. Each has its own fields (P7.41, D-200). */
export const RATING_SCHEMES = ['knowthechain', 'bbfaw', 'mfa_canada'] as const;
export const RATING_SCHEME_LABELS: Record<string, string> = {
  knowthechain: 'KnowTheChain',
  bbfaw: 'BBFAW',
  mfa_canada: 'Mercy For Animals Canada',
};
export const BBFAW_TIERS = ['1', '2', '3', '4', '5', '6'] as const;
export const BBFAW_TIER_LABELS: Record<string, string> = {
  '1': 'Tier 1 (best)',
  '2': 'Tier 2',
  '3': 'Tier 3',
  '4': 'Tier 4',
  '5': 'Tier 5',
  '6': 'Tier 6 (not disclosed)',
};
export const POLICY_COVERS = ['full', 'partial', 'none'] as const;
export const POLICY_COVER_LABELS: Record<string, string> = {
  full: 'policy',
  partial: 'partial policy',
  none: 'no policy',
};

/** The newest edition we know of a report that covers every company, so its page needn't be typed each time. */
const RATING_EDITIONS: Record<
  string,
  { period: string; published_on: string; source_url: string }
> = {
  bbfaw: {
    period: '2025',
    published_on: '2026-05-05',
    source_url: 'https://www.bbfaw.com/media/2209/bbfaw-benchmark-2025.pdf#page=21',
  },
  mfa_canada: {
    period: '2026',
    published_on: '2026-06-24',
    source_url:
      'https://file-cdn.mercyforanimals.org/mercy4animals.wpengine.com/sites/450/2026/06/CAWS-2026-Canada-Scorecard-PDF-Report-3.pdf',
  },
};

export type JsonObject = Record<string, string | number | null>;
export type Built = { ok: true; values: JsonObject } | { ok: false; error: string };

/** Everything a form holds is text; empty means "not given". */
export type Form = Record<string, string>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(v: string): boolean {
  if (!ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** The citation fields every entry needs: a page and the day it was seen. */
export function citationProblem(url: string, seenOn: string, today = todayIso()): string | null {
  if (!isCitationUrl(url.trim())) return 'A citation URL (http or https) is required.';
  if (!isIsoDate(seenOn.trim())) return 'The date you saw the page must be YYYY-MM-DD.';
  if (seenOn.trim() > today) return 'The date seen can’t be in the future.';
  if (seenOn.trim() < '2000-01-01') return 'The date seen must be 2000 or later.';
  return null;
}

function optionalNumber(v: string, label: string): number | null | string {
  const t = v.trim();
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return `${label} must be a number, 0 or more.`;
  return n;
}

function optionalDate(v: string): string | null | undefined {
  const t = v.trim();
  if (t === '') return null;
  return isIsoDate(t) ? t : undefined;
}

export function buildCertification(f: Form): Built {
  const scheme = f.scheme?.trim() ?? '';
  if (!(CERT_SCHEMES as readonly string[]).includes(scheme)) return fail('Pick a scheme.');
  const name = f.scheme_name?.trim() ?? '';
  if (scheme === 'other' && name === '') return fail('Name the scheme when it is “Other”.');
  if (name.length > 200) return fail('The scheme name is at most 200 characters.');
  if (!(CERT_STATUSES as readonly string[]).includes(f.status ?? '')) return fail('Pick a status.');
  const certified = optionalDate(f.certified_on ?? '');
  if (certified === undefined) return fail('Certified on must be YYYY-MM-DD.');
  const expires = optionalDate(f.expires_on ?? '');
  if (expires === undefined) return fail('Expires on must be YYYY-MM-DD.');
  if (certified && expires && expires < certified)
    return fail('Expires on can’t be before certified on.');
  const score = optionalNumber(f.score ?? '', 'The score');
  if (typeof score === 'string') return fail(score);
  return {
    ok: true,
    values: {
      scheme,
      scheme_name: name === '' ? null : name,
      status: f.status ?? '',
      certified_on: certified,
      expires_on: expires,
      score,
    },
  };
}

/** The form with another benchmark picked: its score starts empty, and an edition we filled in is replaced. */
export function withRatingScheme(f: Form, scheme: string): Form {
  if (scheme === f.scheme) return f;
  const filled = RATING_EDITIONS[f.scheme ?? ''];
  const next = RATING_EDITIONS[scheme];
  const swap = (key: 'period' | 'published_on' | 'source_url') => {
    const typed = f[key] ?? '';
    return typed === '' || typed === filled?.[key] ? (next?.[key] ?? '') : typed;
  };
  return {
    ...f,
    scheme,
    score: '',
    period: swap('period'),
    published_on: swap('published_on'),
    source_url: swap('source_url'),
  };
}

const NO_POLICIES = {
  cage_free_policy: null,
  cage_free_deadline: null,
  better_chicken_policy: null,
};

export function buildRating(f: Form): Built {
  const scheme = f.scheme?.trim() ?? '';
  if (!(RATING_SCHEMES as readonly string[]).includes(scheme)) return fail('Pick a benchmark.');
  const period = f.period?.trim() ?? '';
  if (!/^\d{4}(-\d{2})?$/.test(period)) return fail('The period is a year (2024) or YYYY-MM.');
  const published = optionalDate(f.published_on ?? '');
  if (published === undefined) return fail('The report’s own date must be YYYY-MM-DD.');
  if (published && published > (f.seen_on ?? '').trim())
    return fail('The report’s own date can’t be after the day you saw it.');
  const edition = { scheme, period, published_on: published };
  if (scheme === 'bbfaw') {
    const tier = (f.score ?? '').trim();
    if (!(BBFAW_TIERS as readonly string[]).includes(tier)) return fail('Pick a tier.');
    return {
      ok: true,
      values: { ...edition, score: Number(tier), max_score: 6, ...NO_POLICIES },
    };
  }
  if (scheme === 'mfa_canada') return buildScorecard(f, edition);
  const score = optionalNumber(f.score ?? '', 'The score');
  if (score === null || typeof score === 'string') return fail(score ?? 'A score is required.');
  const max = optionalNumber(f.max_score ?? '', 'The maximum score');
  if (max === null || typeof max === 'string') return fail(max ?? 'A maximum score is required.');
  if (max <= 0) return fail('The maximum score must be above 0.');
  if (score > max) return fail('The score can’t be above the maximum.');
  return { ok: true, values: { ...edition, score, max_score: max, ...NO_POLICIES } };
}

/** The scorecard's facts: two policies, the company's cage-free deadline and its cage-free percentage. */
function buildScorecard(f: Form, edition: JsonObject): Built {
  const covers = POLICY_COVERS as readonly string[];
  const cageFree = f.cage_free_policy ?? '';
  const chicken = f.better_chicken_policy ?? '';
  if (!covers.includes(cageFree)) return fail('Pick the cage-free egg policy.');
  if (!covers.includes(chicken)) return fail('Pick the Better Chicken Commitment policy.');
  const deadline = (f.cage_free_deadline ?? '').trim();
  if (deadline !== '' && !/^20\d{2}$/.test(deadline)) return fail('The deadline is a year (2025).');
  if (deadline !== '' && cageFree === 'none') return fail('A deadline needs a cage-free policy.');
  const percent = optionalNumber(f.score ?? '', 'The cage-free percentage');
  if (typeof percent === 'string') return fail(percent);
  if (percent !== null && percent > 100) return fail('The cage-free percentage is at most 100.');
  return {
    ok: true,
    values: {
      ...edition,
      score: percent,
      max_score: 100,
      cage_free_policy: cageFree,
      cage_free_deadline: deadline === '' ? null : Number(deadline),
      better_chicken_policy: chicken,
    },
  };
}

export function buildEvent(f: Form): Built {
  const kind = f.kind?.trim() ?? '';
  if (!(EVENT_KINDS as readonly string[]).includes(kind)) return fail('Pick a kind.');
  const title = (f.title ?? '').trim();
  if (title === '' || title.length > 300) return fail('The title is 1 to 300 characters.');
  const description = (f.description ?? '').trim();
  if (description.length > 2000) return fail('The description is at most 2000 characters.');
  if (!(EVENT_STATUSES as readonly string[]).includes(f.status ?? ''))
    return fail('Pick a status.');
  const sev = (f.severity ?? '').trim();
  if (sev !== '' && !(SEVERITIES as readonly string[]).includes(sev)) return fail('Bad severity.');
  const date = optionalDate(f.event_date ?? '');
  if (date === undefined) return fail('The event date must be YYYY-MM-DD.');
  return {
    ok: true,
    values: {
      kind,
      title,
      description: description === '' ? null : description,
      event_date: date,
      status: f.status ?? '',
      severity: sev === '' ? null : sev,
    },
  };
}

/** One sentence copied from the company's own page. It is context: it never moves a rating. */
export function buildStatement(f: Form): Built {
  const category = f.category ?? '';
  if (!(STATEMENT_CATEGORIES as readonly string[]).includes(category))
    return fail('Pick a category.');
  // The quote marks around a pasted sentence aren't the company's words.
  const quote = (f.quote ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["\u201C]([^"\u201C\u201D]*)["\u201D]$/, '$1')
    .trim();
  if (quote.length < 20 || quote.length > MAX_STATEMENT_CHARS)
    return fail(`The quoted sentence is 20 to ${MAX_STATEMENT_CHARS} characters.`);
  const title = (f.page_title ?? '').trim();
  if (title === '' || title.length > 300) return fail('The page’s title is 1 to 300 characters.');
  const published = optionalDate(f.published_on ?? '');
  if (published === undefined) return fail('The page’s own date must be YYYY-MM-DD.');
  if (published && published > (f.seen_on ?? '').trim())
    return fail('The page’s own date can’t be after the day you saw it.');
  return { ok: true, values: { category, quote, page_title: title, published_on: published } };
}

function fail(error: string): Built {
  return { ok: false, error };
}

// ---- reading stored rows ---------------------------------------------------------------------

export type EntryRow = Record<string, unknown> & { id: string; review_status: string };

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function formFromRow(table: EntryTable, row: EntryRow | null, today = todayIso()): Form {
  const seen = row ? str(row.fetched_at).slice(0, 10) : today;
  const base: Form = { source_url: row ? str(row.source_url) : '', seen_on: seen, note: '' };
  if (table === 'certifications')
    return {
      ...base,
      scheme: str(row?.scheme),
      scheme_name: str(row?.scheme_name),
      status: str(row?.status) || 'certified',
      certified_on: str(row?.certified_on),
      expires_on: str(row?.expires_on),
      score: str(row?.score),
    };
  if (table === 'external_ratings')
    return {
      ...base,
      scheme: str(row?.scheme) || 'knowthechain',
      period: str(row?.period),
      published_on: str(row?.published_on),
      score: str(row?.score),
      max_score: str(row?.max_score) || '100',
      cage_free_policy: str(row?.cage_free_policy),
      cage_free_deadline: str(row?.cage_free_deadline),
      better_chicken_policy: str(row?.better_chicken_policy),
    };
  if (table === 'company_statements')
    return {
      ...base,
      category: str(row?.category) || 'animal_welfare',
      quote: str(row?.quote),
      page_title: str(row?.page_title),
      published_on: str(row?.published_on),
    };
  return {
    ...base,
    kind: str(row?.kind),
    title: str(row?.title),
    description: str(row?.description),
    event_date: str(row?.event_date),
    status: str(row?.status) || 'active',
    severity: str(row?.severity),
    page_kind: 'news',
  };
}

export function entryTitle(table: EntryTable, r: EntryRow): string {
  if (table === 'certifications') {
    const scheme = str(r.scheme);
    const label =
      scheme === 'other' ? str(r.scheme_name) || 'Other' : (SCHEME_LABELS[scheme] ?? scheme);
    return r.score != null && r.score !== ''
      ? `${label} · ${str(r.status)} · score ${r.score}`
      : `${label} · ${str(r.status)}`;
  }
  if (table === 'external_ratings') {
    const scheme = str(r.scheme);
    const name = `${RATING_SCHEME_LABELS[scheme] ?? scheme} ${str(r.period)}`;
    if (scheme === 'bbfaw') return `${name} · ${BBFAW_TIER_LABELS[str(r.score)] ?? str(r.score)}`;
    if (scheme === 'mfa_canada')
      return `${name} · ${r.score == null ? 'no percentage reported' : `${str(r.score)}% cage-free`}`;
    return `${name} · ${str(r.score)} / ${str(r.max_score)}`;
  }
  if (table === 'company_statements') {
    const category = str(r.category);
    return `${STATEMENT_CATEGORY_LABELS[category] ?? category} · “${str(r.quote)}”`;
  }
  const sev = r.severity ? ` · ${str(r.severity)}` : '';
  return `${str(r.kind)}${sev} · ${str(r.title)}`;
}

export function entryDetail(table: EntryTable, r: EntryRow): string {
  const seen = str(r.fetched_at).slice(0, 10);
  const parts: string[] = [];
  if (table === 'certifications') {
    if (r.certified_on) parts.push(`certified ${str(r.certified_on)}`);
    if (r.expires_on) parts.push(`expires ${str(r.expires_on)}`);
  } else if (table === 'external_ratings') {
    if (r.scheme === 'mfa_canada') {
      const deadline = r.cage_free_deadline ? ` (${str(r.cage_free_deadline)})` : '';
      parts.push(
        `eggs: ${POLICY_COVER_LABELS[str(r.cage_free_policy)]}${deadline}`,
        `Better Chicken: ${POLICY_COVER_LABELS[str(r.better_chicken_policy)]}`,
      );
    }
    if (r.published_on) parts.push(`report dated ${str(r.published_on)}`);
  } else if (table === 'company_statements') {
    if (r.page_title) parts.push(str(r.page_title));
    if (r.published_on) parts.push(`dated ${str(r.published_on)}`);
  } else if (table === 'company_events') {
    if (r.event_date) parts.push(str(r.event_date));
    else if (r.date_text) parts.push(str(r.date_text));
    parts.push(str(r.status));
  }
  parts.push(`seen ${seen}`, `source ${str(r.source_key)}`);
  return parts.join(' · ');
}

export const ENTRY_LABEL: Record<EntryTable, string> = {
  certifications: 'certification',
  external_ratings: 'rating',
  company_statements: 'statement',
  company_events: 'event',
};

export interface Entries {
  certifications: EntryRow[];
  ratings: EntryRow[];
  statements: EntryRow[];
  events: EntryRow[];
}

export function parseEntries(data: unknown): Entries {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as EntryRow[]) : []);
  return {
    certifications: list(d.certifications),
    ratings: list(d.ratings),
    statements: list(d.statements),
    events: list(d.events),
  };
}

// --- The manual-entry page (P5.19) ---------------------------------------------------------------

/** Which entry tables each kind of subject has (only companies have ratings, statements and events). */
export const SUBJECT_ENTRY_TABLES: Record<SubjectTable, EntryTable[]> = {
  companies: ['certifications', 'external_ratings', 'company_statements', 'company_events'],
  brands: ['certifications'],
  products: ['certifications'],
};

export const SUBJECT_LABEL: Record<SubjectTable, string> = {
  companies: 'company',
  brands: 'brand',
  products: 'product',
};

/** The catalog browser's page for a subject. */
export function subjectDetailHref(table: SubjectTable, id: string): string {
  return `/admin/${table}/${encodeURIComponent(id)}`;
}

/** `manual`: entered by an admin; `legacy`: legacy-import rows; null: both. */
export type EntryOrigin = 'manual' | 'legacy' | null;

export interface RecentEntry {
  entryTable: EntryTable;
  subjectTable: SubjectTable;
  subjectId: string;
  subjectName: string | null;
  row: EntryRow;
}

export interface RecentEntries {
  rows: RecentEntry[];
  total: number;
}

const ENTRY_TABLES: readonly string[] = Object.keys(ENTRY_LABEL);
const SUBJECT_TABLES: readonly string[] = ['companies', 'brands', 'products'];

/** Reads `admin_recent_entries`; rows with an unknown table or no id are dropped. */
export function parseRecentEntries(data: unknown): RecentEntries {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const raw = Array.isArray(d.rows) ? (d.rows as Record<string, unknown>[]) : [];
  const rows: RecentEntry[] = [];
  for (const r of raw) {
    const entry = (r?.entry && typeof r.entry === 'object' ? r.entry : null) as EntryRow | null;
    const et = str(r?.entry_table);
    const st = str(r?.subject_table);
    const sid = str(r?.subject_id);
    if (!entry || !str(entry.id) || !ENTRY_TABLES.includes(et) || !SUBJECT_TABLES.includes(st))
      continue;
    if (!sid) continue;
    rows.push({
      entryTable: et as EntryTable,
      subjectTable: st as SubjectTable,
      subjectId: sid,
      subjectName: str(r.subject_name) || null,
      row: entry,
    });
  }
  const total = Number(d.total);
  return { rows, total: Number.isFinite(total) ? total : rows.length };
}
